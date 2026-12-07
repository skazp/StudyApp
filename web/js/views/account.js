// Ustawienia konta – zmiana hasła.
import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, toast, errorMessage } from "../ui.js";

export function renderAccount(container) {
  const cur = h("input", { type: "password", autocomplete: "current-password", maxlength: 128 });
  const pw1 = h("input", { type: "password", autocomplete: "new-password", maxlength: 72 });
  const pw2 = h("input", { type: "password", autocomplete: "new-password", maxlength: 72 });
  const err = h("div", { class: "form-error", role: "alert", hidden: true });
  const btn = h("button", { type: "submit", class: "btn btn-primary" }, "Zmień hasło");

  const form = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    err.hidden = true;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!cur.value) return fail("Podaj obecne hasło.");
    if (pw1.value.length < 8) return fail("Nowe hasło musi mieć co najmniej 8 znaków.");
    if (pw1.value !== pw2.value) return fail("Nowe hasła nie są identyczne.");
    btn.disabled = true;
    try {
      await api.changePassword(cur.value, pw1.value, state.user.email);
      cur.value = pw1.value = pw2.value = "";
      toast("Hasło zostało zmienione.", "success");
    } catch (ex) {
      fail(errorMessage(ex));
    } finally {
      btn.disabled = false;
    }
  } },
    h("label", { class: "field" }, h("span", {}, "Obecne hasło"), cur),
    h("label", { class: "field" }, h("span", {}, "Nowe hasło"), pw1),
    h("label", { class: "field" }, h("span", {}, "Powtórz nowe hasło"), pw2),
    err,
    btn,
  );

  mount(container,
    h("h1", {}, "Moje konto"),
    h("div", { class: "card narrow" },
      h("p", {}, h("span", { class: "muted" }, "Login: "), h("strong", {}, state.profile.username)),
      h("p", {}, h("span", { class: "muted" }, "Rola: "), state.isAdmin ? "Administrator" : "Użytkownik"),
      h("h2", { class: "mt" }, "Zmiana hasła"),
      form,
    ),
  );
}
