import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, questionsLabel, progressBar, formatDate } from "../ui.js";
import { summarizeCount } from "../progress.js";

export async function renderHome(container, _params, ctx) {
  const [sets, progressRows] = await Promise.all([api.listSets(), api.listProgress(state.user.id)]);
  if (!ctx.isActive()) return;

  const progressBySet = new Map(progressRows.map((r) => [r.set_id, r]));
  const mine = sets.filter((s) => s.owner_id === state.user.id);
  const publicSets = sets.filter((s) => s.is_public && s.owner_id !== state.user.id);

  const search = h("input", { type: "search", class: "search", placeholder: "Szukaj zestawu…", "aria-label": "Szukaj zestawu" });
  const lists = h("div");

  // Statystyki ogólne
  let totalQ = 0, totalMastered = 0, studiedSets = 0;
  for (const s of sets) {
    const p = progressBySet.get(s.id);
    if (!p) continue;
    const sum = summarizeCount(s.question_count, p.data);
    if (sum.mastered + sum.learning > 0) studiedSets++;
    totalQ += s.question_count;
    totalMastered += sum.mastered;
  }

  const card = (s) => {
    const p = progressBySet.get(s.id);
    const sum = summarizeCount(s.question_count, p?.data);
    return h("a", { class: "set-card", href: `#/set/${s.id}` },
      h("div", { class: "set-card-head" },
        h("h3", {}, s.title),
        s.is_public ? h("span", { class: "badge badge-public" }, "Publiczny") : null,
      ),
      s.description ? h("p", { class: "set-card-desc" }, s.description) : null,
      h("div", { class: "set-card-meta" },
        h("span", {}, questionsLabel(s.question_count)),
        h("span", {}, p ? `Opanowane: ${sum.pct}%` : "Nie rozpoczęto"),
      ),
      progressBar(sum),
      p?.data?.last ? h("div", { class: "muted small" }, `Ostatnia nauka: ${formatDate(p.data.last)}`) : null,
    );
  };

  const section = (title, items, emptyMsg) =>
    h("section", { class: "section" },
      h("h2", { class: "section-title" }, title, h("span", { class: "count" }, String(items.length))),
      items.length ? h("div", { class: "grid" }, items.map(card)) : h("p", { class: "muted empty-inline" }, emptyMsg),
    );

  const renderLists = () => {
    const q = search.value.trim().toLowerCase();
    const f = (s) => !q || s.title.toLowerCase().includes(q) || (s.description || "").toLowerCase().includes(q);
    mount(lists,
      section("Moje zestawy", mine.filter(f), q ? "Brak wyników." : "Nie masz jeszcze żadnych zestawów. Utwórz nowy lub zaimportuj z pliku."),
      section("Zestawy publiczne", publicSets.filter(f), q ? "Brak wyników." : "Brak zestawów publicznych."),
    );
  };
  search.addEventListener("input", renderLists);
  renderLists();

  mount(container,
    h("div", { class: "page-head" },
      h("div", {},
        h("h1", {}, `Cześć, ${state.profile.username}!`),
        h("p", { class: "muted" }, !sets.length
          ? "Zacznij od utworzenia pierwszego zestawu pytań."
          : studiedSets
            ? `Opanowane pytania: ${totalMastered} z ${totalQ} (rozpoczęte zestawy: ${studiedSets}).`
            : "Wybierz zestaw i zacznij naukę."),
      ),
      h("div", { class: "actions" },
        h("a", { class: "btn", href: "#/import" }, "Importuj z pliku"),
        h("a", { class: "btn btn-primary", href: "#/new" }, "+ Nowy zestaw"),
      ),
    ),
    sets.length > 3 ? search : null,
    lists,
  );
}
