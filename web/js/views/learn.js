// Tryb „Ucz się” – adaptacyjna nauka w rundach (jak w Quizlecie).
import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, shuffle, progressBar, confirmDialog, toast, errorMessage } from "../ui.js";
import { createTracker } from "../progress.js";
import { loadSetWithProgress, backLink } from "./common.js";
import { createQuestionView, feedbackBlock, evaluate } from "./question.js";

const ROUND_SIZE = 7;

export async function renderLearn(container, { id }, ctx) {
  const { set, progress } = await loadSetWithProgress(id);
  if (!ctx.isActive()) return;
  const tracker = createTracker(set, progress);
  let keyHandler = null;
  const setKeys = (fn) => { keyHandler = fn; };
  const onKey = (e) => {
    if (!keyHandler || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector(".overlay")) return;
    keyHandler(e);
  };
  document.addEventListener("keydown", onKey);
  ctx.onCleanup(async () => {
    document.removeEventListener("keydown", onKey);
    await tracker.flush();
  });

  let reviewMode = false; // powtórka wszystkiego, gdy wszystko opanowane
  const reviewedOk = new Set();
  let round = 0;

  const header = h("div", { class: "study-head" });
  const stage = h("div", { class: "stage" });

  mount(container,
    backLink(`#/set/${set.id}`, set.title),
    header,
    stage,
  );

  const remaining = () => set.questions.filter((q) =>
    reviewMode ? !reviewedOk.has(q.id) : tracker.status(q.id) !== "mastered");

  function renderHeader(extra) {
    const sum = tracker.summary();
    const done = reviewMode ? reviewedOk.size : sum.mastered;
    mount(header,
      h("div", { class: "study-head-row" },
        h("h1", {}, reviewMode ? "Powtórka" : "Ucz się"),
        h("span", { class: "muted" }, `${reviewMode ? "Powtórzone" : "Opanowane"}: ${done} / ${sum.total}`),
      ),
      reviewMode
        ? progressBar({ total: sum.total, mastered: reviewedOk.size, learning: 0 })
        : progressBar(sum),
      extra ? h("div", { class: "muted small" }, extra) : null,
    );
  }

  function pickRound() {
    const rem = remaining();
    // najpierw pytania w trakcie nauki (bliższe opanowania), potem nowe
    const learning = shuffle(rem.filter((q) => tracker.status(q.id) === "learning"))
      .sort((a, b) => (tracker.entry(b.id)?.s || 0) - (tracker.entry(a.id)?.s || 0));
    const fresh = rem.filter((q) => tracker.status(q.id) === "new");
    const mastered = rem.filter((q) => tracker.status(q.id) === "mastered");
    return shuffle([...learning, ...fresh, ...mastered].slice(0, ROUND_SIZE));
  }

  function startRound() {
    const items = pickRound();
    if (!items.length) return finished();
    round++;
    let i = 0;
    let correctCount = 0;

    const next = () => {
      if (i >= items.length) return roundSummary(items.length, correctCount);
      showQuestion(items[i], i, items.length, (ok) => {
        if (ok) correctCount++;
        i++;
        next();
      });
    };
    next();
  }

  function showQuestion(q, idx, total, done) {
    renderHeader(`Runda ${round} · pytanie ${idx + 1} z ${total}`);
    let answered = false;
    let resultCorrect = false;
    const feedbackSlot = h("div");
    const nextBtn = h("button", { type: "button", class: "btn btn-primary", hidden: true, onclick: () => done(resultCorrect) }, "Dalej →");
    const checkBtn = h("button", { type: "button", class: "btn btn-primary" }, "Sprawdź");

    const view = createQuestionView(q, {
      instant: true,
      onSubmit: (response) => {
        if (answered) return;
        answered = true;
        view.lock();
        const result = evaluate(q, response);
        resultCorrect = result.correct;
        const prev = tracker.record(q.id, result.correct);
        if (reviewMode && result.correct) reviewedOk.add(q.id);
        if (q.type === "closed") view.markOptions();
        feedbackSlot.appendChild(feedbackBlock(q, response, result, {
          onOverride: () => {
            tracker.override(q.id, prev);
            resultCorrect = true;
            if (reviewMode) reviewedOk.add(q.id);
            renderHeader(`Runda ${round} · pytanie ${idx + 1} z ${total}`);
            nextBtn.focus();
          },
        }));
        renderHeader(`Runda ${round} · pytanie ${idx + 1} z ${total}`);
        checkBtn.hidden = true;
        nextBtn.hidden = false;
        nextBtn.focus();
      },
    });
    checkBtn.addEventListener("click", () => view.submit());
    if (!view.needsSubmitButton) checkBtn.hidden = true;

    setKeys((e) => {
      if (answered) {
        if (e.key === "Enter" && document.activeElement !== nextBtn && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); nextBtn.click(); }
        return;
      }
      if (e.target instanceof HTMLInputElement) return;
      if (view.pressKey(e.key)) e.preventDefault();
      else if (e.key === "Enter" && view.needsSubmitButton && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); view.submit(); }
    });

    mount(stage, h("div", { class: "card study-card" },
      view.el,
      feedbackSlot,
      h("div", { class: "study-actions" }, checkBtn, nextBtn),
    ));
    view.focus();
  }

  function roundSummary(total, correct) {
    setKeys(null);
    renderHeader();
    if (!remaining().length) return finished();
    const sum = tracker.summary();
    const cont = h("button", { type: "button", class: "btn btn-primary", onclick: startRound }, "Kontynuuj →");
    setKeys((e) => { if (e.key === "Enter") { e.preventDefault(); cont.click(); } });
    mount(stage, h("div", { class: "card study-card center" },
      h("h2", {}, `Koniec rundy ${round}`),
      h("p", { class: "big-pct" }, `${correct} / ${total}`),
      h("p", { class: "muted" }, reviewMode
        ? `Powtórzone: ${reviewedOk.size} z ${sum.total}.`
        : `Opanowane: ${sum.mastered} · w trakcie: ${sum.learning} · nowe: ${sum.new}`),
      h("div", { class: "study-actions center" },
        h("a", { class: "btn btn-ghost", href: `#/set/${set.id}` }, "Zakończ"),
        cont),
    ));
    cont.focus();
  }

  function finished() {
    setKeys(null);
    renderHeader();
    const resetAll = async () => {
      if (!(await confirmDialog("Wyzerować postępy w tym zestawie i zacząć naukę od nowa?", { okLabel: "Zacznij od nowa", danger: true }))) return;
      try {
        await tracker.flush();
        await api.deleteProgress(state.user.id, set.id);
        ctx.navigate(`/set/${set.id}`);
        toast("Postępy wyzerowane.", "success");
      } catch (e) { toast(errorMessage(e), "error"); }
    };
    mount(stage, h("div", { class: "card study-card center" },
      h("div", { class: "celebrate", "aria-hidden": "true" }, "🎉"),
      h("h2", {}, reviewMode ? "Powtórka zakończona!" : "Wszystko opanowane!"),
      h("p", { class: "muted" }, "Świetna robota. Sprawdź się w teście albo zrób powtórkę."),
      h("div", { class: "study-actions center wrap" },
        h("a", { class: "btn", href: `#/set/${set.id}` }, "Wróć do zestawu"),
        h("button", { type: "button", class: "btn", onclick: () => { reviewMode = true; reviewedOk.clear(); round = 0; startRound(); } }, "Powtórz wszystko"),
        h("a", { class: "btn btn-primary", href: `#/set/${set.id}/test` }, "Rozwiąż test"),
        h("button", { type: "button", class: "btn btn-ghost", onclick: resetAll }, "Zacznij od nowa"),
      ),
    ));
  }

  if (!set.questions.length) {
    mount(stage, h("div", { class: "card empty" }, "Ten zestaw nie ma pytań."));
    return;
  }
  renderHeader();
  if (!remaining().length) finished();
  else startRound();
}
