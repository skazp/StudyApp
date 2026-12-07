// =====================================================================
//  StudyApp – Edge Function "admin-users"
//  Zarządzanie kontami użytkowników (tylko dla admina).
//
//  Funkcja działa na serwerach Supabase. Klucz service_role jest dostępny
//  wyłącznie tutaj, jako zmienna środowiskowa ustawiana automatycznie przez
//  Supabase – NIGDY nie trafia do przeglądarki ani do repozytorium.
//
//  Opcjonalne zmienne (Edge Functions → Secrets):
//    LOGIN_DOMAIN     – domena "technicznych" adresów e-mail (domyślnie studyapp.local);
//                       musi być taka sama jak loginDomain w konfiguracji strony.
//    ALLOWED_ORIGINS  – lista dozwolonych adresów strony, rozdzielona przecinkami,
//                       np. https://twojlogin.github.io (domyślnie: dowolny).
// =====================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const LOGIN_DOMAIN = (Deno.env.get("LOGIN_DOMAIN") ?? "studyapp.local").trim().toLowerCase();
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  let allow = "*";
  if (ALLOWED_ORIGINS.length > 0) {
    allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  }
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function validPassword(pw: unknown): pw is string {
  return typeof pw === "string" && pw.length >= 8 && pw.length <= 72;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Niedozwolona metoda." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json(req, { error: "Błędna konfiguracja serwera." }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // --- 1. Kto wywołuje? Weryfikacja tokenu sesji ---------------------------
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(req, { error: "Brak autoryzacji." }, 401);

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  const caller = userData?.user;
  if (userErr || !caller) return json(req, { error: "Sesja wygasła – zaloguj się ponownie." }, 401);

  // --- 2. Czy wywołujący jest adminem? ------------------------------------
  const { data: callerProfile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", caller.id)
    .maybeSingle();
  if (callerProfile?.role !== "admin") return json(req, { error: "Brak uprawnień administratora." }, 403);

  // --- 3. Akcja -------------------------------------------------------------
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "Nieprawidłowe dane." }, 400);
  }

  try {
    switch (body.action) {
      case "list": {
        const users: Array<Record<string, unknown>> = [];
        for (let page = 1; page <= 50; page++) {
          const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw error;
          users.push(...data.users);
          if (data.users.length < 1000) break;
        }
        const { data: profiles, error: pErr } = await admin.from("profiles").select("id, username, role");
        if (pErr) throw pErr;
        const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
        const result = users.map((u) => {
          const p = byId.get(u.id as string);
          return {
            id: u.id,
            username: p?.username ?? String(u.email ?? "").split("@")[0],
            email: u.email ?? "",
            role: p?.role ?? "pending",
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            is_self: u.id === caller.id,
          };
        });
        return json(req, { users: result });
      }

      case "create": {
        const username = String(body.username ?? "").trim().toLowerCase();
        if (!USERNAME_RE.test(username)) {
          return json(req, {
            error: "Login: 3–32 znaki, małe litery, cyfry oraz . _ - (zaczyna się literą lub cyfrą).",
          }, 400);
        }
        if (!validPassword(body.password)) {
          return json(req, { error: "Hasło musi mieć od 8 do 72 znaków." }, 400);
        }
        const email = `${username}@${LOGIN_DOMAIN}`;
        const { data, error } = await admin.auth.admin.createUser({
          email,
          password: body.password,
          email_confirm: true,
          user_metadata: { username },
        });
        if (error || !data.user) {
          const msg = /already|exists|registered/i.test(error?.message ?? "")
            ? "Użytkownik o takim loginie już istnieje."
            : "Nie udało się utworzyć użytkownika.";
          return json(req, { error: msg }, 400);
        }
        const { error: upErr } = await admin
          .from("profiles")
          .upsert({ id: data.user.id, username, role: "user" }, { onConflict: "id" });
        if (upErr) {
          await admin.auth.admin.deleteUser(data.user.id);
          throw upErr;
        }
        return json(req, { ok: true, id: data.user.id, username });
      }

      case "set_password": {
        const userId = String(body.userId ?? "");
        if (!UUID_RE.test(userId)) return json(req, { error: "Nieprawidłowy użytkownik." }, 400);
        if (!validPassword(body.password)) {
          return json(req, { error: "Hasło musi mieć od 8 do 72 znaków." }, 400);
        }
        const { error } = await admin.auth.admin.updateUserById(userId, { password: body.password });
        if (error) throw error;
        return json(req, { ok: true });
      }

      case "delete": {
        const userId = String(body.userId ?? "");
        if (!UUID_RE.test(userId)) return json(req, { error: "Nieprawidłowy użytkownik." }, 400);
        if (userId === caller.id) return json(req, { error: "Nie możesz usunąć własnego konta." }, 400);
        const { data: target } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
        if (target?.role === "admin") {
          return json(req, { error: "Nie można usunąć konta administratora z poziomu aplikacji." }, 400);
        }
        const { error } = await admin.auth.admin.deleteUser(userId);
        if (error) throw error;
        return json(req, { ok: true });
      }

      default:
        return json(req, { error: "Nieznana akcja." }, 400);
    }
  } catch (e) {
    console.error("admin-users error:", e);
    return json(req, { error: "Wystąpił błąd serwera." }, 500);
  }
});
