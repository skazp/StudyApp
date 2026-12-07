// Import zestawów z pliku (.txt / .json) lub wklejonego tekstu.
import * as api from "../api.js";
import { state } from "../state.js";
import { h, mount, toast, errorMessage, questionsLabel } from "../ui.js";
import { parseAuto, LIMITS } from "../model.js";
import { backLink } from "./common.js";

const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB

const EXAMPLE = `# Geografia – stolice
> Przykładowy zestaw pytań

? Stolicą Polski jest:
+ Warszawa
- Kraków
- Gdańsk
! Warszawa jest stolicą od 1596 roku.

? Które z miast leżą nad Wisłą?
+ Kraków
+ Warszawa
- Poznań

? Podaj stolicę Francji.
= Paryż
= Paris`;

export function renderImport(container, _params, ctx) {
  let parsed = []; // [{ set, source }]
  let parseErrors = [];
  let makePublic = false;

  const fileInput = h("input", { type: "file", accept: ".txt,.md,.json,text/plain,application/json", multiple: true, class: "visually-hidden", id: "import-file", onchange: (e) => handleFiles(e.target.files) });
  const drop = h("label", { class: "dropzone", for: "import-file" },
    h("strong", {}, "Przeciągnij plik tutaj lub kliknij, aby wybrać"),
    h("span", { class: "muted small" }, "Obsługiwane: .txt (format poniżej) i .json · maks. 2 MB"),
    fileInput,
  );
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragging"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("dragging"); handleFiles(e.dataTransfer.files); });

  const textArea = h("textarea", { rows: 10, class: "mono", placeholder: EXAMPLE });
  const preview = h("div", { class: "import-preview" });

  async function handleFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    parsed = [];
    parseErrors = [];
    for (const f of files) {
      if (f.size > MAX_FILE_SIZE) { parseErrors.push(`${f.name}: plik jest za duży (maks. 2 MB).`); continue; }
      if (!/\.(txt|md|json)$/i.test(f.name)) { parseErrors.push(`${f.name}: nieobsługiwany typ pliku (dozwolone .txt, .md, .json).`); continue; }
      try {
        const text = await f.text();
        const res = parseAuto(text, f.name);
        res.sets.forEach((s) => parsed.push({ set: s, source: f.name }));
        res.errors.forEach((e) => parseErrors.push(`${f.name}: ${e}`));
      } catch (e) {
        parseErrors.push(`${f.name}: nie udało się odczytać pliku.`);
      }
    }
    fileInput.value = "";
    renderPreview();
  }

  function parsePasted() {
    const text = textArea.value;
    if (!text.trim()) return toast("Wklej najpierw treść pytań.", "error");
    const res = parseAuto(text, "");
    parsed = res.sets.map((s) => ({ set: s, source: "wklejony tekst" }));
    parseErrors = res.errors;
    renderPreview();
  }

  function renderPreview() {
    const valid = parsed.filter((p) => p.set.questions.length);
    const importBtn = h("button", { type: "button", class: "btn btn-primary", disabled: !valid.length, onclick: () => doImport(importBtn) },
      valid.length > 1 ? `Importuj ${valid.length} zestawy` : "Importuj zestaw");
    mount(preview,
      h("h2", {}, "Podgląd"),
      parseErrors.length ? h("div", { class: "form-error" },
        h("strong", {}, `Pominięto błędne fragmenty (${parseErrors.length}):`),
        h("ul", {}, parseErrors.slice(0, 20).map((e) => h("li", {}, e))),
        parseErrors.length > 20 ? h("div", {}, `…i ${parseErrors.length - 20} więcej`) : null) : null,
      parsed.length ? parsed.map((p) => {
        const closed = p.set.questions.filter((q) => q.type === "closed").length;
        const titleIn = h("input", { type: "text", value: p.set.title, maxlength: LIMITS.title, oninput: (e) => { p.set.title = e.target.value; } });
        return h("div", { class: "card import-item" },
          h("label", { class: "field" }, h("span", {}, `Tytuł (${p.source})`), titleIn),
          h("p", { class: p.set.questions.length ? "muted" : "form-error" },
            p.set.questions.length
              ? `${questionsLabel(p.set.questions.length)} · zamknięte: ${closed} · otwarte: ${p.set.questions.length - closed}`
              : "Brak poprawnych pytań – ten zestaw zostanie pominięty."),
          p.set.questions.length ? h("details", {},
            h("summary", {}, "Pokaż pytania"),
            h("ol", { class: "mini-list" }, p.set.questions.slice(0, 200).map((q) => h("li", {}, q.question)))) : null,
        );
      }) : h("p", { class: "muted" }, "Nie znaleziono żadnych zestawów."),
      state.isAdmin && valid.length ? h("label", { class: "toggle public-toggle" },
        h("input", { type: "checkbox", checked: makePublic, onchange: (e) => { makePublic = e.target.checked; } }),
        h("span", {}, h("strong", {}, " Importuj jako publiczne"), h("span", { class: "muted" }, " – widoczne dla wszystkich"))) : null,
      h("div", { class: "study-actions" }, importBtn),
    );
    preview.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function doImport(btn) {
    const valid = parsed.filter((p) => p.set.questions.length);
    for (const p of valid) {
      p.set.title = p.set.title.trim();
      if (!p.set.title) return toast("Każdy zestaw musi mieć tytuł.", "error");
    }
    btn.disabled = true;
    btn.textContent = "Importowanie…";
    let lastId = null;
    let ok = 0;
    for (const p of valid) {
      try {
        const created = await api.createSet({ ...p.set, is_public: state.isAdmin && makePublic });
        lastId = created.id;
        ok++;
      } catch (e) {
        toast(`„${p.set.title}”: ${errorMessage(e)}`, "error", 6000);
      }
    }
    btn.disabled = false;
    btn.textContent = "Importuj";
    if (!ok) return;
    toast(ok > 1 ? `Zaimportowano ${ok} zestawy.` : "Zaimportowano zestaw.", "success");
    ctx.navigate(ok === 1 ? `/set/${lastId}` : "/");
  }

  mount(container,
    backLink("#/", "Wszystkie zestawy"),
    h("h1", {}, "Importuj zestaw"),
    h("div", { class: "two-col" },
      h("section", { class: "card" },
        h("h2", {}, "Z pliku"),
        drop,
        h("h2", { class: "mt" }, "Lub wklej tekst"),
        textArea,
        h("div", { class: "study-actions" }, h("button", { type: "button", class: "btn", onclick: parsePasted }, "Wczytaj tekst")),
      ),
      h("section", { class: "card format-help" },
        h("h2", {}, "Format pliku .txt"),
        h("p", {}, "Każda linia zaczyna się od znaku określającego jej znaczenie:"),
        h("table", { class: "format-table" },
          h("tbody", {},
            [["#", "tytuł zestawu (opcjonalny, pierwsza linia)"],
             [">", "opis zestawu (opcjonalny)"],
             ["?", "treść pytania"],
             ["+", "poprawna odpowiedź (pytanie zamknięte)"],
             ["-", "błędna odpowiedź (pytanie zamknięte)"],
             ["=", "poprawna odpowiedź (pytanie otwarte; może być kilka wariantów)"],
             ["!", "wyjaśnienie wyświetlane po odpowiedzi (opcjonalne)"],
             ["//", "komentarz (ignorowany)"]].map(([m, d]) => h("tr", {}, h("td", {}, h("code", {}, m)), h("td", {}, d))))),
        h("p", { class: "muted small" }, "Linia bez znaku na początku jest dopisywana do poprzedniej (pytania wielolinijkowe). Kilka odpowiedzi „+” = pytanie wielokrotnego wyboru."),
        h("pre", { class: "example" }, EXAMPLE),
        h("p", { class: "small" },
          "Przykładowe pliki: ",
          h("a", { href: "examples/przyklad.txt", download: "przyklad.txt" }, "przyklad.txt"), " · ",
          h("a", { href: "examples/przyklad.json", download: "przyklad.json" }, "przyklad.json")),
        h("p", { class: "muted small" }, "Format JSON jest taki sam jak przy eksporcie zestawu (przycisk „Eksportuj .json”)."),
      ),
    ),
    preview,
  );
}
