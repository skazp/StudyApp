// Panel administratora – zarządzanie kontami użytkowników.
import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, toast, confirmDialog, modal, errorMessage, formatDate } from "../ui.js";

function generatePassword(len = 14) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return [...arr].map((n) => chars[n % chars.length]).join("");
}

function showCredentials(username, password) {
  return modal({
    title: "Dane logowania",
    body: h("div", {},
      h("p", {}, "Przekaż użytkownikowi poniższe dane. Hasło nie będzie później widoczne."),
      h("div", { class: "cred" }, h("span", { class: "muted" }, "Login: "), h("code", {}, username)),
      h("div", { class: "cred" }, h("span", { class: "muted" }, "Hasło: "), h("code", {}, password)),
    ),
    actions: [
      { label: "Kopiuj", class: "btn-ghost", handler: async () => {
        try { await navigator.clipboard.writeText(`Login: ${username}\nHasło: ${password}`); toast("Skopiowano.", "success"); } catch { toast("Nie udało się skopiować.", "error"); }
        return false;
      } },
      { label: "Gotowe", class: "btn-primary" },
    ],
  });
}

export async function renderAdmin(container, _params, ctx) {
  if (!state.isAdmin) throw new Error("Brak uprawnień.");

  const tableWrap = h("div", { class: "table-wrap" }, h("div", { class: "loading" }, "Ładowanie użytkowników…"));

  const userIn = h("input", { type: "text", maxlength: 32, autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: "np. jan.kowalski" });
  const passIn = h("input", { type: "text", maxlength: 72, autocomplete: "new-password", spellcheck: "false", placeholder: "min. 8 znaków" });
  const formErr = h("div", { class: "form-error", hidden: true });
  const createBtn = h("button", { type: "submit", class: "btn btn-primary" }, "Utwórz konto");

  const form = h("form", { class: "admin-form", novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    formErr.hidden = true;
    const username = userIn.value.trim().toLowerCase();
    const password = passIn.value;
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
      formErr.textContent = "Login: 3–32 znaki – małe litery, cyfry oraz . _ - (zaczyna się literą lub cyfrą).";
      formErr.hidden = false; return;
    }
    if (password.length < 8) { formErr.textContent = "Hasło musi mieć co najmniej 8 znaków."; formErr.hidden = false; return; }
    createBtn.disabled = true;
    try {
      await api.adminCreateUser(username, password);
      userIn.value = ""; passIn.value = "";
      await showCredentials(username, password);
      load();
    } catch (err) {
      formErr.textContent = errorMessage(err);
      formErr.hidden = false;
    } finally {
      createBtn.disabled = false;
    }
  } },
    h("label", { class: "field" }, h("span", {}, "Login"), userIn),
    h("label", { class: "field" }, h("span", {}, "Hasło"),
      h("div", { class: "input-group" }, passIn,
        h("button", { type: "button", class: "btn btn-ghost", onclick: () => { passIn.value = generatePassword(); } }, "Generuj"))),
    formErr,
    createBtn,
  );

  async function setPassword(u) {
    const pw = h("input", { type: "text", maxlength: 72, value: generatePassword(), spellcheck: "false" });
    const err = h("div", { class: "form-error", hidden: true });
    const result = await modal({
      title: `Nowe hasło: ${u.username}`,
      body: h("div", {}, h("label", { class: "field" }, h("span", {}, "Nowe hasło"), pw), err),
      actions: [
        { label: "Anuluj", class: "btn-ghost" },
        { label: "Ustaw hasło", class: "btn-primary", handler: async () => {
          if (pw.value.length < 8) { err.textContent = "Hasło musi mieć co najmniej 8 znaków."; err.hidden = false; return false; }
          try { await api.adminSetPassword(u.id, pw.value); return pw.value; } catch (e) { err.textContent = errorMessage(e); err.hidden = false; return false; }
        } },
      ],
    });
    if (typeof result === "string") await showCredentials(u.username, result);
  }

  async function removeUser(u) {
    const ok = await confirmDialog(`Usunąć konto „${u.username}” wraz z jego prywatnymi zestawami i postępami? Tej operacji nie można cofnąć.`, { title: "Usuń użytkownika", okLabel: "Usuń", danger: true });
    if (!ok) return;
    try {
      await api.adminDeleteUser(u.id);
      toast("Użytkownik usunięty.", "success");
      load();
    } catch (e) { toast(errorMessage(e), "error"); }
  }

  async function load() {
    try {
      const users = await api.adminListUsers();
      if (!ctx.isActive()) return;
      users.sort((a, b) => (a.role === "admin" ? -1 : 0) - (b.role === "admin" ? -1 : 0) || a.username.localeCompare(b.username));
      const roleLabel = { admin: "Administrator", user: "Użytkownik", pending: "Nieaktywne" };
      mount(tableWrap, users.length ? h("table", { class: "table" },
        h("thead", {}, h("tr", {}, ["Login", "Rola", "Utworzono", "Ostatnie logowanie", ""].map((t) => h("th", {}, t)))),
        h("tbody", {}, users.map((u) => h("tr", {},
          h("td", { "data-label": "Login" }, h("strong", {}, u.username), u.is_self ? h("span", { class: "muted" }, " (Ty)") : null),
          h("td", { "data-label": "Rola" }, h("span", { class: `badge ${u.role === "admin" ? "badge-public" : u.role === "pending" ? "badge-warn" : ""}` }, roleLabel[u.role] || u.role)),
          h("td", { "data-label": "Utworzono" }, formatDate(u.created_at, false)),
          h("td", { "data-label": "Ostatnie logowanie" }, formatDate(u.last_sign_in_at)),
          h("td", { class: "row-actions" },
            u.role !== "admin" ? h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => setPassword(u) }, "Zmień hasło") : null,
            u.role !== "admin" ? h("button", { type: "button", class: "btn btn-ghost btn-sm btn-danger-text", onclick: () => removeUser(u) }, "Usuń") : null,
          ),
        ))),
      ) : h("p", { class: "muted" }, "Brak użytkowników."));
    } catch (e) {
      if (!ctx.isActive()) return;
      mount(tableWrap, h("div", { class: "form-error" },
        h("strong", {}, errorMessage(e)),
        h("p", { class: "small" }, "Upewnij się, że funkcja „admin-users” została wdrożona w Supabase (Edge Functions) – patrz README.md.")));
    }
  }

  mount(container,
    h("h1", {}, "Użytkownicy"),
    h("div", { class: "two-col admin-cols" },
      h("section", { class: "card" },
        h("h2", {}, "Nowe konto"),
        h("p", { class: "muted small" }, "Użytkownik loguje się podanym loginem i hasłem. Rejestracja samodzielna jest wyłączona."),
        form),
      h("section", { class: "card" },
        h("div", { class: "card-head" }, h("h2", {}, "Lista kont"), h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: load }, "Odśwież")),
        tableWrap),
    ),
  );
  load();
}
