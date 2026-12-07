import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, toast, confirmDialog, modal, errorMessage, questionsLabel } from "../ui.js";
import { emptyQuestion, sanitizeSet, validateSet, parseText, LIMITS, newId } from "../model.js";
import { loadSet, canEdit, backLink, beforeUnloadWhile } from "./common.js";

export async function renderEditor(container, { id }, ctx) {
  let original = null;
  if (id) {
    original = await loadSet(id);
    if (!ctx.isActive()) return;
    if (!canEdit(original)) {
      mount(container, h("div", { class: "empty" }, h("h2", {}, "Brak uprawnień do edycji tego zestawu."), h("a", { class: "btn", href: `#/set/${id}` }, "Wróć")));
      return;
    }
  }

  const draft = original
    ? { title: original.title, description: original.description, is_public: original.is_public, questions: structuredClone(original.questions) }
    : { title: "", description: "", is_public: false, questions: [emptyQuestion("closed")] };
  // puste wiersze, żeby było gdzie dopisać odpowiedź
  for (const q of draft.questions) {
    if (q.type === "closed" && q.options.length < 2) while (q.options.length < 2) q.options.push({ text: "", correct: false });
    if (q.type === "open" && !q.answers.length) q.answers.push("");
  }

  let dirty = false;
  let saving = false;
  const markDirty = () => { dirty = true; };

  ctx.setGuard(async () => !dirty || confirmDialog("Masz niezapisane zmiany. Czy na pewno chcesz opuścić edytor?", { title: "Niezapisane zmiany", okLabel: "Opuść", danger: true }));
  ctx.onCleanup(beforeUnloadWhile(() => dirty));

  const errorsBox = h("div", { class: "form-error", role: "alert", hidden: true });
  const questionsEl = h("div", { class: "editor-questions" });
  const countEl = h("span", { class: "muted" });

  const titleInput = h("input", { type: "text", value: draft.title, maxlength: LIMITS.title, placeholder: "np. Biologia – komórka", oninput: (e) => { draft.title = e.target.value; markDirty(); } });
  const descInput = h("textarea", { rows: 2, maxlength: LIMITS.description, placeholder: "Opcjonalny opis zestawu", oninput: (e) => { draft.description = e.target.value; markDirty(); } });
  descInput.value = draft.description;

  // ------------------------------------------------------------ pojedyncze pytanie
  function convertType(q, type) {
    if (q.type === type) return;
    if (type === "open") {
      const answers = q.options.filter((o) => o.correct && o.text.trim()).map((o) => o.text);
      q.type = "open";
      q.answers = answers.length ? answers : [""];
      delete q.options;
    } else {
      const options = q.answers.filter((a) => a.trim()).map((a) => ({ text: a, correct: true }));
      q.type = "closed";
      q.options = options.length ? options : [{ text: "", correct: true }];
      while (q.options.length < 2) q.options.push({ text: "", correct: false });
      delete q.answers;
    }
  }

  function questionCard(q, index) {
    const list = draft.questions;
    const typeBtn = (type, label) => h("button", {
      type: "button", class: `seg ${q.type === type ? "active" : ""}`, "aria-pressed": String(q.type === type),
      onclick: () => { convertType(q, type); markDirty(); renderQuestions(); },
    }, label);
    const move = (delta) => {
      const j = index + delta;
      if (j < 0 || j >= list.length) return;
      [list[index], list[j]] = [list[j], list[index]];
      markDirty();
      renderQuestions();
    };

    const qText = h("textarea", { rows: 2, maxlength: LIMITS.question, placeholder: "Treść pytania", oninput: (e) => { q.question = e.target.value; markDirty(); } });
    qText.value = q.question;

    let answersBlock;
    if (q.type === "closed") {
      answersBlock = h("div", { class: "answers" },
        h("div", { class: "muted small" }, "Zaznacz poprawne odpowiedzi (może być kilka):"),
        q.options.map((o, oi) => h("div", { class: "answer-row" },
          h("input", { type: "checkbox", class: "correct-box", checked: o.correct, title: "Poprawna odpowiedź", "aria-label": `Odpowiedź ${oi + 1} poprawna`, onchange: (e) => { o.correct = e.target.checked; markDirty(); } }),
          h("input", { type: "text", value: o.text, maxlength: LIMITS.option, placeholder: `Odpowiedź ${oi + 1}`, oninput: (e) => { o.text = e.target.value; markDirty(); } }),
          h("button", { type: "button", class: "icon-btn", title: "Usuń odpowiedź", "aria-label": "Usuń odpowiedź", disabled: q.options.length <= 2,
            onclick: () => { q.options.splice(oi, 1); markDirty(); renderQuestions(); } }, "✕"),
        )),
        q.options.length < LIMITS.options
          ? h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => { q.options.push({ text: "", correct: false }); markDirty(); renderQuestions(); focusLast(index, "answers"); } }, "+ Dodaj odpowiedź")
          : null,
      );
    } else {
      answersBlock = h("div", { class: "answers" },
        h("div", { class: "muted small" }, "Akceptowane odpowiedzi (wielkość liter i polskie znaki nie mają znaczenia):"),
        q.answers.map((a, ai) => h("div", { class: "answer-row" },
          h("input", { type: "text", value: a, maxlength: LIMITS.option, placeholder: ai === 0 ? "Poprawna odpowiedź" : "Inny akceptowany wariant", oninput: (e) => { q.answers[ai] = e.target.value; markDirty(); } }),
          h("button", { type: "button", class: "icon-btn", title: "Usuń wariant", "aria-label": "Usuń wariant", disabled: q.answers.length <= 1,
            onclick: () => { q.answers.splice(ai, 1); markDirty(); renderQuestions(); } }, "✕"),
        )),
        q.answers.length < LIMITS.answers
          ? h("button", { type: "button", class: "btn btn-ghost btn-sm", onclick: () => { q.answers.push(""); markDirty(); renderQuestions(); focusLast(index, "answers"); } }, "+ Dodaj wariant odpowiedzi")
          : null,
      );
    }

    const expl = h("textarea", { rows: 1, maxlength: LIMITS.explanation, placeholder: "Wyjaśnienie (opcjonalne) – pokaże się po udzieleniu odpowiedzi", oninput: (e) => { q.explanation = e.target.value; markDirty(); } });
    expl.value = q.explanation || "";

    return h("div", { class: "card qcard", dataset: { index: String(index) } },
      h("div", { class: "qcard-head" },
        h("strong", {}, `Pytanie ${index + 1}`),
        h("div", { class: "segmented" }, typeBtn("closed", "Zamknięte"), typeBtn("open", "Otwarte")),
        h("div", { class: "qcard-tools" },
          h("button", { type: "button", class: "icon-btn", title: "Przesuń w górę", "aria-label": "Przesuń w górę", disabled: index === 0, onclick: () => move(-1) }, "↑"),
          h("button", { type: "button", class: "icon-btn", title: "Przesuń w dół", "aria-label": "Przesuń w dół", disabled: index === list.length - 1, onclick: () => move(1) }, "↓"),
          h("button", { type: "button", class: "icon-btn", title: "Duplikuj", "aria-label": "Duplikuj pytanie", onclick: () => {
            const copy = structuredClone(q); copy.id = newId();
            list.splice(index + 1, 0, copy); markDirty(); renderQuestions();
          } }, "⧉"),
          h("button", { type: "button", class: "icon-btn danger", title: "Usuń pytanie", "aria-label": "Usuń pytanie", onclick: async () => {
            const hasContent = q.question.trim() || (q.options || q.answers || []).some((x) => (typeof x === "string" ? x : x.text).trim());
            if (hasContent && !(await confirmDialog(`Usunąć pytanie ${index + 1}?`, { okLabel: "Usuń", danger: true }))) return;
            list.splice(index, 1); markDirty(); renderQuestions();
          } }, "🗑"),
        ),
      ),
      qText,
      answersBlock,
      expl,
    );
  }

  function focusLast(index, cls) {
    const card = questionsEl.querySelector(`[data-index="${index}"]`);
    const inputs = card ? card.querySelectorAll(`.${cls} input[type=text]`) : [];
    if (inputs.length) inputs[inputs.length - 1].focus();
  }

  function renderQuestions() {
    mount(questionsEl, draft.questions.map(questionCard));
    countEl.textContent = questionsLabel(draft.questions.length);
  }

  function addQuestion(type) {
    if (draft.questions.length >= LIMITS.questions) return toast(`Maksymalnie ${LIMITS.questions} pytań w zestawie.`, "error");
    draft.questions.push(emptyQuestion(type));
    markDirty();
    renderQuestions();
    const cards = questionsEl.querySelectorAll(".qcard");
    const last = cards[cards.length - 1];
    last.scrollIntoView({ behavior: "smooth", block: "center" });
    last.querySelector("textarea").focus({ preventScroll: true });
  }

  async function pasteFromText() {
    const ta = h("textarea", { rows: 12, class: "mono", placeholder: "? Stolica Polski to:\n+ Warszawa\n- Kraków\n\n? Ile to 2 + 2?\n= 4\n= cztery" });
    const errBox = h("div", { class: "form-error", hidden: true });
    await modal({
      title: "Dodaj pytania z tekstu",
      wide: true,
      body: h("div", {},
        h("p", { class: "muted small" }, "„?” pytanie, „+” poprawna, „-” błędna, „=” odpowiedź otwarta, „!” wyjaśnienie. Szczegóły na stronie Importuj."),
        ta, errBox),
      actions: [
        { label: "Anuluj", class: "btn-ghost" },
        { label: "Dodaj pytania", class: "btn-primary", handler: () => {
          const res = parseText(ta.value);
          const qs = res.sets[0].questions;
          if (res.errors.length || !qs.length) {
            errBox.textContent = res.errors.length ? res.errors.slice(0, 5).join(" ") : "Nie znaleziono żadnych pytań.";
            errBox.hidden = false;
            return false;
          }
          // usuń puste startowe pytanie, jeśli istnieje
          if (draft.questions.length === 1 && !draft.questions[0].question.trim()) draft.questions = [];
          draft.questions.push(...qs.map((q) => {
            if (q.type === "closed") while (q.options.length < 2) q.options.push({ text: "", correct: false });
            return q;
          }));
          markDirty();
          renderQuestions();
          toast(`Dodano ${questionsLabel(qs.length)}.`, "success");
          return true;
        } },
      ],
    });
  }

  async function save() {
    if (saving) return;
    const clean = sanitizeSet(draft);
    const errors = validateSet(clean);
    if (errors.length) {
      mount(errorsBox, h("strong", {}, "Popraw błędy przed zapisem:"), h("ul", {}, errors.slice(0, 15).map((e) => h("li", {}, e))));
      errorsBox.hidden = false;
      errorsBox.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    errorsBox.hidden = true;
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Zapisywanie…";
    const payload = { ...clean, is_public: state.isAdmin ? !!draft.is_public : false };
    try {
      const saved = original ? await api.updateSet(original.id, payload) : await api.createSet(payload);
      dirty = false;
      toast("Zestaw zapisany.", "success");
      ctx.navigate(`/set/${saved.id}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = "Zapisz zestaw";
    }
  }

  const saveBtn = h("button", { type: "button", class: "btn btn-primary", onclick: save }, "Zapisz zestaw");
  const cancelHref = original ? `#/set/${original.id}` : "#/";

  renderQuestions();

  mount(container,
    backLink(cancelHref, original ? "Wróć do zestawu" : "Wszystkie zestawy"),
    h("h1", {}, original ? "Edycja zestawu" : "Nowy zestaw"),
    h("div", { class: "card" },
      h("label", { class: "field" }, h("span", {}, "Tytuł"), titleInput),
      h("label", { class: "field" }, h("span", {}, "Opis"), descInput),
      state.isAdmin
        ? h("label", { class: "toggle public-toggle" },
            h("input", { type: "checkbox", checked: draft.is_public, onchange: (e) => { draft.is_public = e.target.checked; markDirty(); } }),
            h("span", {}, h("strong", {}, " Zestaw publiczny"), h("span", { class: "muted" }, " – widoczny dla wszystkich użytkowników")))
        : null,
    ),
    h("div", { class: "section-title" }, h("h2", {}, "Pytania"), countEl),
    questionsEl,
    h("div", { class: "add-bar" },
      h("button", { type: "button", class: "btn", onclick: () => addQuestion("closed") }, "+ Pytanie zamknięte"),
      h("button", { type: "button", class: "btn", onclick: () => addQuestion("open") }, "+ Pytanie otwarte"),
      h("button", { type: "button", class: "btn btn-ghost", onclick: pasteFromText }, "Wklej pytania z tekstu"),
    ),
    errorsBox,
    h("div", { class: "save-bar" },
      h("a", { class: "btn btn-ghost", href: cancelHref }, "Anuluj"),
      saveBtn,
    ),
  );
  if (!original) titleInput.focus();
}
