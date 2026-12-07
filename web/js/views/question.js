// Wspólny komponent wyświetlania pytania (tryb Ucz się i Test).
import { h, mount, shuffle } from "../ui.js";
import { isMulti, correctAnswerText } from "../model.js";
import { checkOpen, checkClosed } from "../answer.js";

export function evaluate(q, response) {
  if (q.type === "open") return checkOpen(response.text, q.answers);
  return checkClosed(response.selected, q.options);
}

export function responseIsEmpty(q, response) {
  return q.type === "open" ? !String(response.text || "").trim() : !response.selected.length;
}

// opts: { instant: boolean – pojedynczy wybór wysyła odpowiedź od razu,
//         onSubmit(response), onChange(response), number }
export function createQuestionView(q, opts = {}) {
  const multi = isMulti(q);
  const order = q.type === "closed" ? shuffle(q.options.map((_, i) => i)) : [];
  const selected = new Set();
  let locked = false;
  let input = null;
  const optionButtons = [];

  const response = () => (q.type === "open" ? { text: input.value } : { selected: [...selected] });
  const changed = () => opts.onChange && opts.onChange(response());

  const body = h("div", { class: "qview-body" });
  if (q.type === "closed") {
    order.forEach((origIdx, pos) => {
      const btn = h("button", {
        type: "button",
        class: `option ${multi ? "option-multi" : ""}`,
        "aria-pressed": "false",
        onclick: () => toggle(origIdx),
      }, h("span", { class: "option-key" }, String(pos + 1)), h("span", { class: "option-text" }, q.options[origIdx].text));
      btn.dataset.idx = String(origIdx);
      optionButtons.push(btn);
    });
    mount(body,
      multi ? h("div", { class: "muted small hint" }, "Zaznacz wszystkie poprawne odpowiedzi.") : null,
      h("div", { class: "options" }, optionButtons),
    );
  } else {
    input = h("input", {
      type: "text", class: "open-input", placeholder: "Wpisz odpowiedź…", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: 1000,
      oninput: changed,
      onkeydown: (e) => {
        if (e.key === "Enter" && opts.onSubmit && !locked) { e.preventDefault(); e.stopPropagation(); submit(); }
      },
    });
    mount(body, input);
  }

  function toggle(origIdx) {
    if (locked) return;
    if (multi) {
      if (selected.has(origIdx)) selected.delete(origIdx); else selected.add(origIdx);
    } else {
      selected.clear();
      selected.add(origIdx);
    }
    for (const b of optionButtons) {
      const on = selected.has(Number(b.dataset.idx));
      b.classList.toggle("selected", on);
      b.setAttribute("aria-pressed", String(on));
    }
    changed();
    if (!multi && opts.instant && opts.onSubmit) submit();
  }

  function submit() {
    if (locked || !opts.onSubmit) return;
    const r = response();
    if (responseIsEmpty(q, r)) {
      if (input) input.focus();
      return;
    }
    opts.onSubmit(r);
  }

  const el = h("div", { class: "qview" },
    h("div", { class: "qview-question" },
      opts.number ? h("span", { class: "qnum" }, `${opts.number}.`) : null,
      h("span", {}, q.question)),
    body,
  );

  return {
    el,
    response,
    submit,
    needsSubmitButton: q.type === "open" || multi || !opts.instant,
    focus() { if (input) input.focus(); },
    // klawisze 1–9 wybierają odpowiedź
    pressKey(key) {
      if (q.type !== "closed" || locked) return false;
      const n = Number(key);
      if (n >= 1 && n <= optionButtons.length) { optionButtons[n - 1].click(); return true; }
      return false;
    },
    lock() {
      locked = true;
      if (input) input.readOnly = true;
      for (const b of optionButtons) b.disabled = true;
    },
    // Podświetla poprawne/błędne odpowiedzi (pytania zamknięte).
    markOptions() {
      for (const b of optionButtons) {
        const idx = Number(b.dataset.idx);
        const correct = q.options[idx].correct;
        b.classList.toggle("opt-correct", correct);
        b.classList.toggle("opt-wrong", !correct && selected.has(idx));
        b.classList.toggle("opt-missed", correct && !selected.has(idx));
      }
    },
  };
}

// Blok informacji zwrotnej po odpowiedzi.
// onOverride – jeśli podane, przy błędnej odpowiedzi otwartej pokazuje przycisk „Moja odpowiedź była poprawna”.
export function feedbackBlock(q, response, result, { onOverride, overridden = false } = {}) {
  const correct = result.correct || overridden;
  const wrap = h("div", { class: `feedback ${correct ? "feedback-ok" : "feedback-bad"}` });
  const render = (isCorrect, wasOverridden) => {
    const parts = [h("div", { class: "feedback-title" }, isCorrect ? (wasOverridden ? "✓ Uznano za poprawną" : "✓ Dobrze!") : "✗ Niepoprawnie")];
    if (q.type === "open") {
      if (!isCorrect || result.note === "diacritics") {
        parts.push(h("div", {}, h("span", { class: "muted" }, "Twoja odpowiedź: "), response.text.trim() || "—"));
      }
      if (!isCorrect || wasOverridden || result.note) {
        parts.push(h("div", {}, h("span", { class: "muted" }, q.answers.length > 1 ? "Poprawne odpowiedzi: " : "Poprawna odpowiedź: "), h("strong", {}, correctAnswerText(q).join("  |  "))));
      }
      if (result.note === "diacritics") parts.push(h("div", { class: "muted small" }, "Zaliczone – zwróć uwagę na polskie znaki."));
      if (!isCorrect && result.note === "typo") parts.push(h("div", { class: "muted small" }, "Prawie! Wygląda na literówkę."));
    } else if (!isCorrect) {
      parts.push(h("div", {}, h("span", { class: "muted" }, "Poprawna odpowiedź: "), h("strong", {}, correctAnswerText(q).join("; "))));
    }
    if (q.explanation) parts.push(h("div", { class: "explanation" }, q.explanation));
    if (!isCorrect && onOverride && q.type === "open") {
      parts.push(h("button", {
        type: "button", class: "btn btn-ghost btn-sm",
        onclick: () => {
          onOverride();
          wrap.classList.remove("feedback-bad");
          wrap.classList.add("feedback-ok");
          render(true, true);
        },
      }, "Moja odpowiedź była poprawna"));
    }
    mount(wrap, parts);
  };
  render(correct, overridden);
  return wrap;
}
