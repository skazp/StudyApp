import * as api from "../api.js";
import { state } from "../state.js";
import { h } from "../ui.js";
import { sanitizeSet } from "../model.js";

export async function loadSet(id) {
  const raw = await api.getSet(id);
  if (!raw) {
    const e = new Error("Nie znaleziono zestawu.");
    e.userMessage = "Nie znaleziono zestawu albo nie masz do niego dostępu.";
    throw e;
  }
  const clean = sanitizeSet(raw);
  return { ...raw, title: clean.title || raw.title, description: clean.description, questions: clean.questions };
}

export async function loadSetWithProgress(id) {
  const [set, progress] = await Promise.all([loadSet(id), api.getProgress(state.user.id, id)]);
  return { set, progress };
}

export function canEdit(set) {
  return set.owner_id === state.user.id || (set.is_public && state.isAdmin);
}

export function backLink(href, label) {
  return h("a", { class: "back-link", href }, `← ${label}`);
}

// Ostrzeżenie przy zamykaniu karty, gdy są niezapisane dane.
export function beforeUnloadWhile(predicate) {
  const handler = (e) => {
    if (predicate()) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", handler);
  return () => window.removeEventListener("beforeunload", handler);
}
