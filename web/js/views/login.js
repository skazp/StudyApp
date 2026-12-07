import * as api from "../api.js";
import { h, mount, errorMessage } from "../ui.js";

export function renderLogin(container, { onLoggedIn }) {
  const errorBox = h("div", { class: "form-error", role: "alert", hidden: true });
  const loginInput = h("input", { type: "text", name: "username", autocomplete: "username", required: true, autocapitalize: "none", spellcheck: "false", maxlength: 254 });
  const passInput = h("input", { type: "password", name: "password", autocomplete: "current-password", required: true, maxlength: 128 });
  const submit = h("button", { class: "btn btn-primary btn-block", type: "submit" }, "Zaloguj się");

  const form = h("form", {
    class: "login-form",
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      errorBox.hidden = true;
      const login = loginInput.value.trim();
      const password = passInput.value;
      if (!login || !password) {
        errorBox.textContent = "Podaj login i hasło.";
        errorBox.hidden = false;
        return;
      }
      submit.disabled = true;
      submit.textContent = "Logowanie…";
      try {
        const session = await api.signIn(login, password);
        passInput.value = "";
        await onLoggedIn(session);
      } catch (err) {
        errorBox.textContent = errorMessage(err);
        errorBox.hidden = false;
        submit.disabled = false;
        submit.textContent = "Zaloguj się";
        passInput.value = "";
        passInput.focus();
      }
    },
  },
    h("label", { class: "field" }, h("span", {}, "Login"), loginInput),
    h("label", { class: "field" }, h("span", {}, "Hasło"), passInput),
    errorBox,
    submit,
  );

  mount(container,
    h("div", { class: "login-wrap" },
      h("div", { class: "card login-card" },
        h("div", { class: "login-logo", "aria-hidden": "true" }, "✓"),
        h("h1", {}, "StudyApp"),
        h("p", { class: "muted" }, "Zaloguj się, aby kontynuować naukę."),
        form,
        h("p", { class: "muted small center" }, "Nie masz konta? Konta zakłada administrator."),
      ),
    ),
  );
  loginInput.focus();
}
