// Warstwa dostępu do danych (Supabase).
// Wszystkie uprawnienia są egzekwowane po stronie bazy (Row Level Security),
// więc nawet zmodyfikowany kod w przeglądarce nie da dostępu do cudzych danych.

let sb = null;
let loginDomain = "studyapp.local";

const SET_LIST_COLUMNS = "id, owner_id, title, description, is_public, question_count, created_at, updated_at";
const SET_FULL_COLUMNS = `${SET_LIST_COLUMNS}, questions`;

function fail(error, fallback = "Operacja nie powiodła się.") {
  const e = new Error(fallback);
  e.cause = error;
  const msg = String(error?.message || "");
  if (/invalid login credentials/i.test(msg)) e.userMessage = "Nieprawidłowy login lub hasło.";
  else if (/rate limit|too many/i.test(msg)) e.userMessage = "Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.";
  else if (/failed to fetch|network/i.test(msg)) e.userMessage = "Brak połączenia z serwerem.";
  else if (/row-level security|permission denied/i.test(msg)) e.userMessage = "Brak uprawnień do tej operacji.";
  else if (/JWT|session/i.test(msg)) e.userMessage = "Sesja wygasła – zaloguj się ponownie.";
  else e.userMessage = fallback;
  console.error(fallback, error);
  return e;
}

export function init(config) {
  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    throw new Error("Nie udało się załadować biblioteki Supabase.");
  }
  loginDomain = String(config.loginDomain || "studyapp.local").trim().toLowerCase();
  sb = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

// ------------------------------------------------------------------ auth
export function loginToEmail(login) {
  const l = String(login || "").trim().toLowerCase();
  return l.includes("@") ? l : `${l}@${loginDomain}`;
}

export async function getSession() {
  const { data, error } = await sb.auth.getSession();
  if (error) throw fail(error, "Nie udało się odczytać sesji.");
  return data.session;
}

export function onAuthChange(callback) {
  return sb.auth.onAuthStateChange((event, session) => callback(event, session));
}

export async function signIn(login, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email: loginToEmail(login), password });
  if (error) throw fail(error, "Nie udało się zalogować.");
  return data.session;
}

export async function signOut() {
  await sb.auth.signOut();
}

export async function changePassword(currentPassword, newPassword, email) {
  // Weryfikacja obecnego hasła przed zmianą.
  const { error: e1 } = await sb.auth.signInWithPassword({ email, password: currentPassword });
  if (e1) {
    const err = fail(e1, "Nieprawidłowe obecne hasło.");
    if (/invalid login/i.test(e1.message || "")) err.userMessage = "Nieprawidłowe obecne hasło.";
    throw err;
  }
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) {
    const err = fail(error, "Nie udało się zmienić hasła.");
    if (/different from the old|same/i.test(error.message || "")) err.userMessage = "Nowe hasło musi różnić się od obecnego.";
    if (/weak|at least/i.test(error.message || "")) err.userMessage = "Hasło jest zbyt słabe.";
    throw err;
  }
}

export async function getMyProfile(userId) {
  const { data, error } = await sb.from("profiles").select("id, username, role").eq("id", userId).maybeSingle();
  if (error) throw fail(error, "Nie udało się pobrać profilu.");
  return data;
}

// ------------------------------------------------------------------ zestawy
export async function listSets() {
  const { data, error } = await sb.from("study_sets").select(SET_LIST_COLUMNS).order("updated_at", { ascending: false });
  if (error) throw fail(error, "Nie udało się pobrać zestawów.");
  return data;
}

export async function getSet(id) {
  const { data, error } = await sb.from("study_sets").select(SET_FULL_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw fail(error, "Nie udało się pobrać zestawu.");
  return data;
}

export async function createSet({ title, description, is_public, questions }) {
  const { data, error } = await sb
    .from("study_sets")
    .insert({ title, description, is_public: !!is_public, questions })
    .select(SET_LIST_COLUMNS)
    .single();
  if (error) throw fail(error, "Nie udało się zapisać zestawu.");
  return data;
}

export async function updateSet(id, { title, description, is_public, questions }) {
  const { data, error } = await sb
    .from("study_sets")
    .update({ title, description, is_public: !!is_public, questions })
    .eq("id", id)
    .select(SET_LIST_COLUMNS)
    .single();
  if (error) throw fail(error, "Nie udało się zapisać zmian.");
  return data;
}

export async function deleteSet(id) {
  const { error } = await sb.from("study_sets").delete().eq("id", id);
  if (error) throw fail(error, "Nie udało się usunąć zestawu.");
}

// ------------------------------------------------------------------ postępy
export async function listProgress(userId) {
  const { data, error } = await sb.from("progress").select("set_id, data, updated_at").eq("user_id", userId);
  if (error) throw fail(error, "Nie udało się pobrać postępów.");
  return data;
}

export async function getProgress(userId, setId) {
  const { data, error } = await sb.from("progress").select("data").eq("user_id", userId).eq("set_id", setId).maybeSingle();
  if (error) throw fail(error, "Nie udało się pobrać postępów.");
  return data ? data.data : null;
}

export async function saveProgress(userId, setId, progressData) {
  const { error } = await sb
    .from("progress")
    .upsert({ user_id: userId, set_id: setId, data: progressData }, { onConflict: "user_id,set_id" });
  if (error) throw fail(error, "Nie udało się zapisać postępów.");
}

export async function deleteProgress(userId, setId) {
  const { error } = await sb.from("progress").delete().eq("user_id", userId).eq("set_id", setId);
  if (error) throw fail(error, "Nie udało się zresetować postępów.");
}

// ------------------------------------------------------------------ admin
async function adminCall(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) {
    let message = "Operacja administracyjna nie powiodła się.";
    try {
      const payload = await error.context.json();
      if (payload && payload.error) message = payload.error;
    } catch { /* brak treści */ }
    const e = new Error(message);
    e.userMessage = message;
    console.error(message, error);
    throw e;
  }
  return data;
}

export async function adminListUsers() {
  const data = await adminCall({ action: "list" });
  return data.users || [];
}

export function adminCreateUser(username, password) {
  return adminCall({ action: "create", username, password });
}

export function adminSetPassword(userId, password) {
  return adminCall({ action: "set_password", userId, password });
}

export function adminDeleteUser(userId) {
  return adminCall({ action: "delete", userId });
}
