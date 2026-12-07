import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, toast, confirmDialog, errorMessage, questionsLabel, progressBar, formatDate, downloadFile, safeFilename } from "../ui.js";
import { summarize, questionStatus, STATUS_LABEL, normalizeProgress } from "../progress.js";
import { toText, toJSON, correctAnswerText } from "../model.js";
import { loadSetWithProgress, canEdit, backLink } from "./common.js";

export async function renderSet(container, { id }, ctx) {
  const { set, progress } = await loadSetWithProgress(id);
  if (!ctx.isActive()) return;
  const data = normalizeProgress(progress);
  const sum = summarize(set.questions, data);
  const editable = canEdit(set);
  const isOwner = set.owner_id === state.user.id;
  const closedCount = set.questions.filter((q) => q.type === "closed").length;
  const openCount = set.questions.length - closedCount;

  // ------------------------------------------------------------ akcje
  const copyToMine = async () => {
    try {
      const created = await api.createSet({ title: `${set.title} (kopia)`.slice(0, 200), description: set.description, is_public: false, questions: set.questions });
      toast("Skopiowano zestaw do Twoich zestawów.", "success");
      ctx.navigate(`/set/${created.id}`);
    } catch (e) { toast(errorMessage(e), "error"); }
  };
  const resetProgress = async () => {
    if (!(await confirmDialog("Czy na pewno chcesz wyzerować swoje postępy i historię testów w tym zestawie?", { title: "Resetuj postępy", okLabel: "Resetuj", danger: true }))) return;
    try {
      await api.deleteProgress(state.user.id, set.id);
      toast("Postępy zostały wyzerowane.", "success");
      ctx.navigate(`/set/${set.id}`);
    } catch (e) { toast(errorMessage(e), "error"); }
  };
  const deleteSet = async () => {
    const msg = set.is_public
      ? `Usunąć publiczny zestaw „${set.title}”? Zniknie on dla wszystkich użytkowników razem z ich postępami. Tej operacji nie można cofnąć.`
      : `Usunąć zestaw „${set.title}” wraz z postępami? Tej operacji nie można cofnąć.`;
    if (!(await confirmDialog(msg, { title: "Usuń zestaw", okLabel: "Usuń", danger: true }))) return;
    try {
      await api.deleteSet(set.id);
      toast("Zestaw został usunięty.", "success");
      ctx.navigate("/");
    } catch (e) { toast(errorMessage(e), "error"); }
  };

  // ------------------------------------------------------------ tryby nauki
  const mode = (href, title, desc, primary) =>
    h("a", { class: `mode-card ${primary ? "mode-primary" : ""}`, href },
      h("strong", {}, title), h("span", {}, desc));

  const noQuestions = set.questions.length === 0;

  // ------------------------------------------------------------ historia testów
  const tests = data.tests.slice(-10).reverse();
  const history = tests.length
    ? h("div", { class: "history" },
        tests.map((t) => {
          const pct = t.total ? Math.round((t.score / t.total) * 100) : 0;
          const bar = h("div", { class: `history-fill ${pct >= 80 ? "good" : pct >= 50 ? "mid" : "bad"}` });
          bar.style.width = `${pct}%`;
          return h("div", { class: "history-row" },
            h("span", { class: "history-date" }, formatDate(t.d)),
            h("div", { class: "history-bar" }, bar),
            h("span", { class: "history-score" }, `${t.score}/${t.total} (${pct}%)`));
        }))
    : h("p", { class: "muted" }, "Nie rozwiązano jeszcze żadnego testu.");

  // ------------------------------------------------------------ lista pytań
  let filter = "all";
  let showAnswers = false;
  const listEl = h("ol", { class: "qlist" });
  const renderList = () => {
    const items = set.questions
      .map((q, i) => ({ q, i, st: questionStatus(data.q[q.id]) }))
      .filter((x) => filter === "all" || x.st === filter);
    mount(listEl, items.length ? items.map(({ q, i, st }) => {
      const e = data.q[q.id];
      return h("li", { class: "qitem" },
        h("div", { class: "qitem-head" },
          h("span", { class: "qnum" }, `${i + 1}.`),
          h("span", { class: `status status-${st}` }, STATUS_LABEL[st]),
          h("span", { class: "badge" }, q.type === "open" ? "otwarte" : "zamknięte"),
          e ? h("span", { class: "muted small" }, `✓ ${e.c}  ✗ ${e.w}`) : null,
        ),
        h("div", { class: "qitem-text" }, q.question),
        showAnswers ? h("div", { class: "qitem-answer" },
          q.type === "closed"
            ? h("ul", { class: "opt-preview" }, q.options.map((o) => h("li", { class: o.correct ? "correct" : "" }, `${o.correct ? "✓" : "✗"} ${o.text}`)))
            : h("div", {}, h("span", { class: "muted" }, "Odpowiedź: "), correctAnswerText(q).join("  |  ")),
          q.explanation ? h("div", { class: "explanation" }, q.explanation) : null,
        ) : null,
      );
    }) : h("li", { class: "muted" }, "Brak pytań w tej kategorii."));
  };
  const chips = h("div", { class: "chips" });
  const renderChips = () => {
    const chip = (key, label, n) => h("button", {
      type: "button", class: `chip ${filter === key ? "active" : ""}`,
      onclick: () => { filter = key; renderChips(); renderList(); },
    }, `${label} (${n})`);
    mount(chips,
      chip("all", "Wszystkie", sum.total),
      chip("new", "Nowe", sum.new),
      chip("learning", "W trakcie", sum.learning),
      chip("mastered", "Opanowane", sum.mastered),
      h("label", { class: "toggle" },
        h("input", { type: "checkbox", checked: showAnswers, onchange: (e) => { showAnswers = e.target.checked; renderList(); } }),
        " Pokaż odpowiedzi"),
    );
  };
  renderChips();
  renderList();

  const fname = safeFilename(set.title);

  mount(container,
    backLink("#/", "Wszystkie zestawy"),
    h("div", { class: "page-head" },
      h("div", {},
        h("h1", {}, set.title, set.is_public ? h("span", { class: "badge badge-public" }, "Publiczny") : null),
        set.description ? h("p", { class: "description" }, set.description) : null,
        h("p", { class: "muted small" }, `${questionsLabel(set.questions.length)} · zamknięte: ${closedCount} · otwarte: ${openCount} · aktualizacja: ${formatDate(set.updated_at)}`),
      ),
      h("div", { class: "actions" },
        editable ? h("a", { class: "btn", href: `#/set/${set.id}/edit` }, "Edytuj") : null,
        !isOwner ? h("button", { class: "btn", type: "button", onclick: copyToMine }, "Kopiuj do moich") : null,
      ),
    ),

    noQuestions
      ? h("div", { class: "card empty" }, h("p", {}, "Ten zestaw nie ma jeszcze pytań."), editable ? h("a", { class: "btn btn-primary", href: `#/set/${set.id}/edit` }, "Dodaj pytania") : null)
      : h("div", { class: "modes" },
          mode(`#/set/${set.id}/learn`, "Ucz się", "Adaptacyjna nauka – pytania wracają, dopóki ich nie opanujesz.", true),
          mode(`#/set/${set.id}/flashcards`, "Fiszki", "Przeglądaj pytania i odpowiedzi, oceniaj, co już umiesz."),
          mode(`#/set/${set.id}/test`, "Test", "Sprawdź się – wynik i omówienie na końcu."),
        ),

    h("div", { class: "two-col" },
      h("section", { class: "card" },
        h("h2", {}, "Twój postęp"),
        h("div", { class: "big-pct" }, `${sum.pct}%`, h("span", { class: "muted" }, " opanowane")),
        progressBar(sum, { large: true }),
        h("div", { class: "legend" },
          h("span", {}, h("i", { class: "dot dot-mastered" }), `Opanowane: ${sum.mastered}`),
          h("span", {}, h("i", { class: "dot dot-learning" }), `W trakcie: ${sum.learning}`),
          h("span", {}, h("i", { class: "dot dot-new" }), `Nowe: ${sum.new}`),
        ),
        h("p", { class: "muted small" }, "Pytanie jest opanowane po 2 poprawnych odpowiedziach z rzędu."),
        data.last ? h("p", { class: "muted small" }, `Ostatnia nauka: ${formatDate(data.last)}`) : null,
      ),
      h("section", { class: "card" },
        h("h2", {}, "Ostatnie testy"),
        history,
      ),
    ),

    h("section", { class: "card" },
      h("div", { class: "card-head" }, h("h2", {}, "Pytania"), chips),
      listEl,
    ),

    h("div", { class: "footer-actions" },
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => downloadFile(`${fname}.txt`, toText(set), "text/plain;charset=utf-8") }, "Eksportuj .txt"),
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => downloadFile(`${fname}.json`, toJSON(set), "application/json") }, "Eksportuj .json"),
      progress ? h("button", { class: "btn btn-ghost", type: "button", onclick: resetProgress }, "Resetuj postępy") : null,
      editable ? h("button", { class: "btn btn-ghost btn-danger-text", type: "button", onclick: deleteSet }, "Usuń zestaw") : null,
    ),
  );
}
