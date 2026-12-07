// Punkt wejścia aplikacji: konfiguracja, logowanie, routing.
import * as api from "./api.js";
import { state } from "./state.js";
import { h, mount, toast, errorMessage, spinner } from "./ui.js";

import { renderLogin } from "./views/login.js";
import { renderHome } from "./views/home.js";
import { renderSet } from "./views/set.js";
import { renderEditor } from "./views/editor.js";
import { renderImport } from "./views/import.js";
import { renderLearn } from "./views/learn.js";
import { renderFlashcards } from "./views/flashcards.js";
import { renderTest } from "./views/test.js";
import { renderAdmin } from "./views/admin.js";
import { renderAccount } from "./views/account.js";

const appEl = document.getElementById("app");
const topbarEl = document.getElementById("topbar");

const ID = "([0-9a-fA-F-]{36})";
const routes = [
  { re: /^\/?$/, view: renderHome },
  { re: /^\/new$/, view: renderEditor, params: () => ({ id: null }) },
  { re: /^\/import$/, view: renderImport },
  { re: /^\/account$/, view: renderAccount },
  { re: /^\/admin$/, view: renderAdmin, admin: true },
  { re: new RegExp(`^/set/${ID}$`), view: renderSet },
  { re: new RegExp(`^/set/${ID}/edit$`), view: renderEditor },
  { re: new RegExp(`^/set/${ID}/learn$`), view: renderLearn },
  { re: new RegExp(`^/set/${ID}/flashcards$`), view: renderFlashcards },
  { re: new RegExp(`^/set/${ID}/test$`), view: renderTest },
];

let current = { token: 0, cleanup: null, guard: null, hash: "" };

export function navigate(path) {
  const target = `#${path}`;
  if (location.hash === target) route();
  else location.hash = target;
}

function currentPath() {
  return decodeURI(location.hash.replace(/^#/, "")) || "/";
}

async function route() {
  // Ochrona przed utratą niezapisanych zmian.
  if (current.guard) {
    let ok = true;
    try { ok = await current.guard(); } catch { ok = true; }
    if (!ok) {
      // przywróć poprzedni adres (replaceState nie wywołuje zdarzenia hashchange)
      history.replaceState(null, "", current.hash || "#/");
      return;
    }
  }
  if (current.cleanup) {
    try { await current.cleanup(); } catch (e) { console.error(e); }
  }
  const token = ++current.token;
  current.cleanup = null;
  current.guard = null;
  current.hash = location.hash || "#/";

  if (!state.user) {
    renderTopbar();
    renderLogin(appEl, { onLoggedIn: afterLogin });
    return;
  }

  const path = currentPath();
  const match = routes.find((r) => r.re.test(path));
  renderTopbar(path);
  window.scrollTo(0, 0);
  if (!match || (match.admin && !state.isAdmin)) {
    mount(appEl, h("div", { class: "empty" },
      h("h2", {}, "Nie znaleziono strony"),
      h("a", { class: "btn btn-primary", href: "#/" }, "Wróć do zestawów")));
    return;
  }
  const m = path.match(match.re);
  const params = match.params ? match.params(m) : { id: m[1] || null };
  const ctx = {
    isActive: () => token === current.token,
    onCleanup: (fn) => { if (token === current.token) current.cleanup = fn; },
    setGuard: (fn) => { if (token === current.token) current.guard = fn; },
    navigate,
  };
  mount(appEl, spinner());
  try {
    await match.view(appEl, params, ctx);
  } catch (e) {
    console.error(e);
    if (!ctx.isActive()) return;
    mount(appEl, h("div", { class: "empty" },
      h("h2", {}, "Wystąpił błąd"),
      h("p", { class: "muted" }, errorMessage(e)),
      h("a", { class: "btn", href: "#/" }, "Wróć do zestawów")));
  }
}

function renderTopbar(path = "") {
  if (!state.user) {
    topbarEl.hidden = true;
    return;
  }
  topbarEl.hidden = false;
  const link = (href, label, active) => h("a", { href, class: `nav-link ${active ? "active" : ""}` }, label);
  mount(topbarEl,
    h("div", { class: "topbar-inner" },
      h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-logo", "aria-hidden": "true" }, "✓"), "StudyApp"),
      h("nav", { class: "nav" },
        link("#/", "Zestawy", path === "/" || path.startsWith("/set")),
        link("#/import", "Importuj", path === "/import"),
        state.isAdmin ? link("#/admin", "Użytkownicy", path === "/admin") : null,
      ),
      h("div", { class: "nav-user" },
        link("#/account", state.profile.username + (state.isAdmin ? " (admin)" : ""), path === "/account"),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: logout }, "Wyloguj"),
      ),
    ),
  );
}

async function logout() {
  if (current.guard) {
    const ok = await current.guard();
    if (!ok) return;
    current.guard = null;
  }
  if (current.cleanup) {
    try { await current.cleanup(); } catch { /* ignoruj */ }
    current.cleanup = null;
  }
  await api.signOut();
  resetState();
  location.hash = "#/";
  route();
}

function resetState() {
  state.session = null;
  state.user = null;
  state.profile = null;
}

// Ładuje profil i sprawdza, czy konto ma dostęp.
async function loadUser(session) {
  const profile = await api.getMyProfile(session.user.id);
  if (!profile || (profile.role !== "user" && profile.role !== "admin")) {
    await api.signOut();
    resetState();
    const e = new Error("Konto nie jest aktywne.");
    e.userMessage = "To konto nie ma dostępu do aplikacji. Skontaktuj się z administratorem.";
    throw e;
  }
  state.session = session;
  state.user = { id: session.user.id, email: session.user.email };
  state.profile = profile;
}

async function afterLogin(session) {
  await loadUser(session);
  route();
}

function renderConfigMissing() {
  mount(appEl, h("div", { class: "card setup" },
    h("h1", {}, "Brak konfiguracji"),
    h("p", {}, "Aplikacja nie znalazła pliku config.js z danymi projektu Supabase."),
    h("ul", {},
      h("li", {}, "Na GitHub Pages: dodaj sekrety repozytorium SUPABASE_URL i SUPABASE_KEY i uruchom ponownie workflow „Deploy to GitHub Pages”."),
      h("li", {}, "Lokalnie: skopiuj web/config.example.js jako web/config.js i uzupełnij dane."),
    ),
    h("p", { class: "muted" }, "Szczegóły znajdziesz w pliku README.md."),
  ));
}

async function boot() {
  const cfg = window.STUDYAPP_CONFIG;
  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseKey || /TWOJ/.test(cfg.supabaseUrl + cfg.supabaseKey)) {
    renderConfigMissing();
    return;
  }
  try {
    api.init(cfg);
  } catch (e) {
    mount(appEl, h("div", { class: "empty" }, h("h2", {}, "Błąd"), h("p", {}, errorMessage(e))));
    return;
  }

  try {
    const session = await api.getSession();
    if (session) await loadUser(session);
  } catch (e) {
    resetState();
    toast(errorMessage(e), "error", 6000);
  }

  api.onAuthChange((event, session) => {
    if (event === "SIGNED_OUT" && state.user) {
      resetState();
      current.guard = null;
      route();
    } else if (session && state.user && session.user.id === state.user.id) {
      state.session = session;
    }
  });

  window.addEventListener("hashchange", route);
  route();
}

boot();
