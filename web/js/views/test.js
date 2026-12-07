// Tryb „Test” – wszystkie pytania na jednej stronie, wynik i omówienie na końcu.
import { h, mount, shuffle, confirmDialog, plural } from "../ui.js";
import { createTracker } from "../progress.js";
import { loadSetWithProgress, backLink, beforeUnloadWhile } from "./common.js";
import { createQuestionView, feedbackBlock, evaluate, responseIsEmpty } from "./question.js";

export async function renderTest(container, { id }, ctx) {
  const { set, progress } = await loadSetWithProgress(id);
  if (!ctx.isActive()) return;
  const tracker = createTracker(set, progress);
  let inProgress = false;

  ctx.setGuard(async () => !inProgress || confirmDialog("Test nie został zakończony – odpowiedzi zostaną utracone. Wyjść?", { title: "Przerwać test?", okLabel: "Wyjdź", danger: true }));
  const removeUnload = beforeUnloadWhile(() => inProgress);
  ctx.onCleanup(async () => { removeUnload(); await tracker.flush(); });

  const stage = h("div", { class: "stage" });
  mount(container,
    backLink(`#/set/${set.id}`, set.title),
    h("div", { class: "study-head" }, h("div", { class: "study-head-row" }, h("h1", {}, "Test"))),
    stage,
  );

  const closedQs = set.questions.filter((q) => q.type === "closed");
  const openQs = set.questions.filter((q) => q.type === "open");
  const opts = { count: Math.min(20, set.questions.length), closed: closedQs.length > 0, open: openQs.length > 0, onlyUnmastered: false, shuffle: true };

  function available() {
    return set.questions.filter((q) =>
      ((q.type === "closed" && opts.closed) || (q.type === "open" && opts.open)) &&
      (!opts.onlyUnmastered || tracker.status(q.id) !== "mastered"));
  }

  function setup() {
    inProgress = false;
    const info = h("p", { class: "muted small" });
    const countInput = h("input", { type: "number", min: 1, value: opts.count, class: "num-input", oninput: (e) => { opts.count = Number(e.target.value) || 1; } });
    const startBtn = h("button", { type: "button", class: "btn btn-primary", onclick: start }, "Rozpocznij test");
    const refresh = () => {
      const n = available().length;
      countInput.max = String(Math.max(n, 1));
      if (opts.count > n) { opts.count = n; countInput.value = String(n); }
      if (opts.count < 1 && n) { opts.count = Math.min(20, n); countInput.value = String(opts.count); }
      info.textContent = `Dostępne pytania: ${n}`;
      startBtn.disabled = n === 0;
    };
    const check = (label, key, disabled) => h("label", { class: "toggle" },
      h("input", { type: "checkbox", checked: opts[key], disabled, onchange: (e) => { opts[key] = e.target.checked; refresh(); } }), ` ${label}`);

    mount(stage, h("div", { class: "card study-card" },
      h("h2", {}, "Ustawienia testu"),
      h("label", { class: "field inline" }, h("span", {}, "Liczba pytań"), countInput),
      check(`Pytania zamknięte (${closedQs.length})`, "closed", !closedQs.length),
      check(`Pytania otwarte (${openQs.length})`, "open", !openQs.length),
      check("Tylko pytania jeszcze nieopanowane", "onlyUnmastered"),
      check("Losowa kolejność", "shuffle"),
      info,
      h("div", { class: "study-actions" }, startBtn),
    ));
    refresh();
  }

  function start() {
    let pool = available();
    if (!pool.length) return;
    if (opts.shuffle) pool = shuffle(pool);
    const items = pool.slice(0, Math.max(1, Math.min(opts.count, pool.length)));
    inProgress = true;
    const startedAt = Date.now();

    const answered = h("span", { class: "muted" });
    const views = items.map((q, i) => createQuestionView(q, { number: i + 1, instant: false, onChange: updateCount }));
    function updateCount() {
      const n = views.filter((v, i) => !responseIsEmpty(items[i], v.response())).length;
      answered.textContent = `Odpowiedziano: ${n} / ${items.length}`;
      return n;
    }
    const finishBtn = h("button", { type: "button", class: "btn btn-primary", onclick: async () => {
      const n = updateCount();
      if (n < items.length) {
        const missing = items.length - n;
        const ok = await confirmDialog(`Bez odpowiedzi: ${plural(missing, "pytanie", "pytania", "pytań")}. Zakończyć test? Brak odpowiedzi liczy się jako błąd.`, { title: "Zakończyć test?", okLabel: "Zakończ" });
        if (!ok) return;
      }
      finish(items, views, Date.now() - startedAt);
    } }, "Zakończ test");

    mount(stage,
      h("div", { class: "test-list" }, views.map((v) => h("div", { class: "card study-card" }, v.el))),
      h("div", { class: "save-bar" }, answered, finishBtn),
    );
    updateCount();
    views[0].focus();
  }

  function finish(items, views, ms) {
    inProgress = false;
    const results = items.map((q, i) => {
      const response = views[i].response();
      const result = evaluate(q, response);
      const prev = tracker.record(q.id, result.correct);
      return { q, response, result, prev, overridden: false, view: views[i] };
    });
    const score = () => results.filter((r) => r.result.correct || r.overridden).length;
    const testEntry = tracker.addTest({ score: score(), total: items.length });

    const scoreEl = h("div", { class: "big-pct" });
    const scoreSub = h("p", { class: "muted" });
    const updateScore = () => {
      const s = score();
      const pct = Math.round((s / items.length) * 100);
      scoreEl.textContent = `${pct}%`;
      scoreEl.className = `big-pct ${pct >= 80 ? "good" : pct >= 50 ? "mid" : "bad"}`;
      const mins = Math.floor(ms / 60000), secs = Math.round((ms % 60000) / 1000);
      scoreSub.textContent = `Poprawne odpowiedzi: ${s} z ${items.length} · czas: ${mins ? `${mins} min ` : ""}${secs} s`;
      testEntry.score = s;
    };
    updateScore();

    const review = results.map((r) => {
      r.view.lock();
      if (r.q.type === "closed") r.view.markOptions();
      let cardEl = null;
      cardEl = h("div", { class: `card study-card review ${r.result.correct ? "review-ok" : "review-bad"}` },
        r.view.el,
        feedbackBlock(r.q, r.response, r.result, {
          onOverride: () => {
            r.overridden = true;
            cardEl.classList.replace("review-bad", "review-ok");
            tracker.override(r.q.id, r.prev);
            updateScore();
            tracker.touch();
          },
        }),
      );
      return cardEl;
    });

    mount(stage,
      h("div", { class: "card study-card center" },
        h("h2", {}, "Wynik testu"),
        scoreEl,
        scoreSub,
        h("div", { class: "study-actions center wrap" },
          h("a", { class: "btn btn-ghost", href: `#/set/${set.id}` }, "Wróć do zestawu"),
          h("button", { type: "button", class: "btn", onclick: setup }, "Nowy test"),
          h("a", { class: "btn btn-primary", href: `#/set/${set.id}/learn` }, "Ucz się"),
        ),
      ),
      h("h2", { class: "section-title" }, "Omówienie"),
      h("div", { class: "test-list" }, review),
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (!set.questions.length) mount(stage, h("div", { class: "card empty" }, "Ten zestaw nie ma pytań."));
  else setup();
}
