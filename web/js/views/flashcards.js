// Tryb „Fiszki”.
import { h, mount, shuffle } from "../ui.js";
import { createTracker } from "../progress.js";
import { correctAnswerText } from "../model.js";
import { loadSetWithProgress, backLink } from "./common.js";

export async function renderFlashcards(container, { id }, ctx) {
  const { set, progress } = await loadSetWithProgress(id);
  if (!ctx.isActive()) return;
  const tracker = createTracker(set, progress);

  let keyHandler = null;
  const onKey = (e) => {
    if (!keyHandler || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".overlay")) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    keyHandler(e);
  };
  document.addEventListener("keydown", onKey);
  ctx.onCleanup(async () => {
    document.removeEventListener("keydown", onKey);
    await tracker.flush();
  });

  const options = { shuffle: true, onlyUnmastered: false };
  const stage = h("div", { class: "stage" });

  mount(container,
    backLink(`#/set/${set.id}`, set.title),
    h("div", { class: "study-head" }, h("div", { class: "study-head-row" }, h("h1", {}, "Fiszki"))),
    stage,
  );

  function setup() {
    keyHandler = null;
    const unmastered = set.questions.filter((q) => tracker.status(q.id) !== "mastered").length;
    const start = h("button", { type: "button", class: "btn btn-primary", onclick: () => {
      let deck = options.onlyUnmastered ? set.questions.filter((q) => tracker.status(q.id) !== "mastered") : set.questions.slice();
      if (!deck.length) deck = set.questions.slice();
      if (options.shuffle) deck = shuffle(deck);
      run(deck);
    } }, "Rozpocznij");
    mount(stage, h("div", { class: "card study-card" },
      h("p", { class: "muted" }, "Kliknij kartę (lub spację), aby ją odwrócić. Oceń, czy znasz odpowiedź – „Wiem” (→) lub „Nie wiem” (←). Oceny wpływają na Twój postęp."),
      h("label", { class: "toggle" }, h("input", { type: "checkbox", checked: options.shuffle, onchange: (e) => { options.shuffle = e.target.checked; } }), " Losowa kolejność"),
      h("label", { class: "toggle" }, h("input", { type: "checkbox", checked: options.onlyUnmastered, disabled: !unmastered, onchange: (e) => { options.onlyUnmastered = e.target.checked; } }), ` Tylko nieopanowane (${unmastered})`),
      h("div", { class: "study-actions" }, start),
    ));
    start.focus();
  }

  function run(deck) {
    let i = 0;
    let flipped = false;
    const unknown = [];
    let known = 0;

    const counter = h("div", { class: "muted center" });
    const front = h("div", { class: "flash-face flash-front" });
    const back = h("div", { class: "flash-face flash-back" });
    const card = h("button", { type: "button", class: "flashcard", "aria-live": "polite", onclick: () => flip() }, front, back);
    const knowBtn = h("button", { type: "button", class: "btn btn-success", onclick: () => rate(true) }, "Wiem →");
    const dontBtn = h("button", { type: "button", class: "btn btn-danger", onclick: () => rate(false) }, "← Nie wiem");

    function show() {
      const q = deck[i];
      flipped = false;
      card.classList.remove("flipped");
      counter.textContent = `Karta ${i + 1} z ${deck.length}`;
      mount(front, h("div", { class: "flash-label" }, "Pytanie"), h("div", { class: "flash-text" }, q.question),
        q.type === "closed" ? h("ul", { class: "flash-opts" }, q.options.map((o) => h("li", {}, o.text))) : null);
      mount(back, h("div", { class: "flash-label" }, "Odpowiedź"),
        h("div", { class: "flash-text" }, correctAnswerText(q).join(q.type === "open" ? "  |  " : "\n")),
        q.explanation ? h("div", { class: "explanation" }, q.explanation) : null);
      card.focus({ preventScroll: true });
    }
    function flip() {
      flipped = !flipped;
      card.classList.toggle("flipped", flipped);
    }
    function rate(ok) {
      const q = deck[i];
      tracker.record(q.id, ok);
      if (ok) known++; else unknown.push(q);
      i++;
      if (i >= deck.length) return summary();
      show();
    }
    function summary() {
      keyHandler = null;
      const again = unknown.length
        ? h("button", { type: "button", class: "btn btn-primary", onclick: () => run(shuffle(unknown)) }, `Powtórz nieznane (${unknown.length})`)
        : null;
      mount(stage, h("div", { class: "card study-card center" },
        h("h2", {}, "Koniec talii"),
        h("p", { class: "big-pct" }, `${known} / ${deck.length}`),
        h("p", { class: "muted" }, "kart oznaczonych jako znane"),
        h("div", { class: "study-actions center wrap" },
          h("a", { class: "btn btn-ghost", href: `#/set/${set.id}` }, "Wróć do zestawu"),
          h("button", { type: "button", class: "btn", onclick: setup }, "Od początku"),
          again),
      ));
      (again || stage.querySelector(".btn")).focus();
    }

    keyHandler = (e) => {
      if (e.key === " " && e.target instanceof HTMLButtonElement) return; // przycisk obsłuży spację sam
      if (e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); flip(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); rate(true); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); rate(false); }
    };

    mount(stage, h("div", { class: "flash-wrap" },
      counter,
      card,
      h("div", { class: "study-actions center" }, dontBtn, knowBtn),
    ));
    show();
  }

  if (!set.questions.length) mount(stage, h("div", { class: "card empty" }, "Ten zestaw nie ma pytań."));
  else setup();
}
