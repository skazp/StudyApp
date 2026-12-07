// Model pytań, walidacja oraz import/eksport (format tekstowy i JSON).

export const LIMITS = {
  title: 200,
  description: 2000,
  question: 4000,
  option: 1000,
  explanation: 4000,
  options: 12,
  answers: 20,
  questions: 2000,
};

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "q" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function emptyQuestion(type = "closed") {
  return type === "open"
    ? { id: newId(), type: "open", question: "", answers: [""], explanation: "" }
    : { id: newId(), type: "closed", question: "", options: [{ text: "", correct: true }, { text: "", correct: false }], explanation: "" };
}

const str = (v, max) => (typeof v === "string" ? v : v == null ? "" : String(v)).replace(/\r\n?/g, "\n").trim().slice(0, max);

// Sprowadza dowolny obiekt do poprawnego kształtu pytania (bez walidacji treści).
export function sanitizeQuestion(raw) {
  const q = raw && typeof raw === "object" ? raw : {};
  const id = typeof q.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(q.id) ? q.id : newId();
  const type = q.type === "open" ? "open" : "closed";
  const base = { id, type, question: str(q.question, LIMITS.question), explanation: str(q.explanation, LIMITS.explanation) };
  if (type === "open") {
    const answers = (Array.isArray(q.answers) ? q.answers : [q.answer ?? q.answers])
      .map((a) => str(a, LIMITS.option)).filter(Boolean).slice(0, LIMITS.answers);
    return { ...base, answers };
  }
  const options = (Array.isArray(q.options) ? q.options : [])
    .map((o) => (typeof o === "string" ? { text: str(o, LIMITS.option), correct: false } : { text: str(o?.text, LIMITS.option), correct: !!o?.correct }))
    .filter((o) => o.text)
    .slice(0, LIMITS.options);
  return { ...base, options };
}

// Zwraca listę błędów dla pytania (pustą, jeśli pytanie jest poprawne).
export function validateQuestion(q) {
  const errors = [];
  if (!q.question) errors.push("brak treści pytania");
  if (q.type === "open") {
    if (!q.answers.length) errors.push("brak poprawnej odpowiedzi");
  } else {
    if (q.options.length < 2) errors.push("potrzebne są co najmniej 2 odpowiedzi");
    if (!q.options.some((o) => o.correct)) errors.push("zaznacz co najmniej jedną poprawną odpowiedź");
  }
  return errors;
}

export function sanitizeSet(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const questions = (Array.isArray(s.questions) ? s.questions : []).slice(0, LIMITS.questions).map(sanitizeQuestion);
  // unikalne id pytań
  const seen = new Set();
  for (const q of questions) {
    if (seen.has(q.id)) q.id = newId();
    seen.add(q.id);
  }
  return {
    title: str(s.title, LIMITS.title),
    description: str(s.description, LIMITS.description),
    questions,
  };
}

export function validateSet(set) {
  const errors = [];
  if (!set.title) errors.push("Podaj tytuł zestawu.");
  if (!set.questions.length) errors.push("Zestaw musi zawierać co najmniej jedno pytanie.");
  set.questions.forEach((q, i) => {
    const e = validateQuestion(q);
    if (e.length) errors.push(`Pytanie ${i + 1}: ${e.join(", ")}.`);
  });
  return errors;
}

export function isMulti(q) {
  return q.type === "closed" && q.options.filter((o) => o.correct).length > 1;
}

export function correctAnswerText(q) {
  return q.type === "open" ? q.answers : q.options.filter((o) => o.correct).map((o) => o.text);
}

// =====================================================================
//  Format tekstowy (.txt)
//
//    # Tytuł zestawu
//    > Opis zestawu (opcjonalny)
//
//    ? Treść pytania zamkniętego
//    + poprawna odpowiedź
//    - błędna odpowiedź
//    ! wyjaśnienie (opcjonalne)
//
//    ? Treść pytania otwartego
//    = poprawna odpowiedź
//    = inny akceptowany wariant
//
//  Linie bez znacznika są doklejane do poprzedniego elementu (wiele linii).
//  Linie zaczynające się od // to komentarze.
// =====================================================================
export function parseText(text, fallbackTitle = "") {
  const lines = String(text || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  let title = "";
  const descLines = [];
  const questions = [];
  const errors = [];
  let cur = null; // bieżące pytanie (wewnętrzna reprezentacja)
  let last = null; // ostatni element, do którego doklejamy kolejne linie: {obj, key}

  const finish = () => {
    if (!cur) return;
    const hasChoice = cur.options.length > 0;
    const hasOpen = cur.answers.length > 0;
    if (hasChoice && hasOpen) {
      errors.push(`Linia ${cur.line}: pytanie ma jednocześnie odpowiedzi „+/-” i „=” – użyj jednego rodzaju.`);
      cur = null;
      return;
    }
    const q = sanitizeQuestion(hasOpen
      ? { type: "open", question: cur.question, answers: cur.answers.map((a) => a.text), explanation: cur.explanation }
      : { type: "closed", question: cur.question, options: cur.options, explanation: cur.explanation });
    const qErr = validateQuestion(q);
    if (qErr.length) errors.push(`Linia ${cur.line} („${q.question.slice(0, 40) || "…"}”): ${qErr.join(", ")}.`);
    else questions.push(q);
    cur = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.replace(/\s+$/, "");
    const trimmed = line.trim();
    const lineNo = idx + 1;
    if (!trimmed) { last = null; return; }
    if (trimmed.startsWith("//")) return;

    const marker = trimmed[0];
    const content = trimmed.slice(1).replace(/^ /, "").trim();

    switch (marker) {
      case "#":
        if (!cur && !title && !questions.length) { title = content; last = null; return; }
        break;
      case ">":
        if (!cur && !questions.length) { descLines.push(content); last = { target: "desc" }; return; }
        break;
      case "?":
        finish();
        cur = { line: lineNo, question: content, options: [], answers: [], explanation: "" };
        last = { obj: cur, key: "question" };
        return;
      case "+":
      case "-":
      case "=":
      case "!":
        if (!cur) { errors.push(`Linia ${lineNo}: odpowiedź poza pytaniem (pytanie zaczyna się od „?”).`); return; }
        if (marker === "!") {
          cur.explanation = cur.explanation ? `${cur.explanation}\n${content}` : content;
          last = { obj: cur, key: "explanation" };
        } else if (marker === "=") {
          const a = { text: content };
          cur.answers.push(a);
          last = { obj: a, key: "text" };
        } else {
          const o = { text: content, correct: marker === "+" };
          cur.options.push(o);
          last = { obj: o, key: "text" };
        }
        return;
      default:
        break;
    }

    // linia kontynuacji
    if (last && last.target === "desc") { descLines.push(trimmed); return; }
    if (last && last.obj) { last.obj[last.key] = last.obj[last.key] ? `${last.obj[last.key]}\n${trimmed}` : trimmed; return; }
    errors.push(`Linia ${lineNo}: nierozpoznana linia „${trimmed.slice(0, 40)}”.`);
  });
  finish();

  return {
    sets: [{ title: (title || fallbackTitle || "Nowy zestaw").slice(0, LIMITS.title), description: descLines.join("\n").slice(0, LIMITS.description), questions }],
    errors,
  };
}

export function toText(set) {
  const out = [];
  const multi = (s) => String(s || "").split("\n").map((l) => l.trim()).filter(Boolean);
  // Linie kontynuacji nie mogą zaczynać się od znacznika – w razie potrzeby łączymy je spacją.
  const safeJoin = (s) => {
    const parts = multi(s);
    const res = [parts.shift() || ""];
    for (const p of parts) {
      if (/^[#>?+\-=!]|^\/\//.test(p)) res[res.length - 1] += " " + p;
      else res.push(p);
    }
    return res.join("\n");
  };
  out.push(`# ${set.title}`);
  if (set.description) for (const l of multi(set.description)) out.push(`> ${l}`);
  out.push("");
  for (const q of set.questions) {
    out.push(`? ${safeJoin(q.question)}`);
    if (q.type === "open") for (const a of q.answers) out.push(`= ${safeJoin(a)}`);
    else for (const o of q.options) out.push(`${o.correct ? "+" : "-"} ${safeJoin(o.text)}`);
    if (q.explanation) out.push(`! ${safeJoin(q.explanation)}`);
    out.push("");
  }
  return out.join("\n");
}

// =====================================================================
//  Format JSON
//  { "title": "...", "description": "...", "questions": [
//      { "type": "closed", "question": "...", "options": [ {"text": "...", "correct": true}, ... ], "explanation": "..." },
//      { "type": "open",   "question": "...", "answers": ["...", "..."] } ] }
//  Dopuszczalna jest też tablica takich zestawów.
// =====================================================================
export function parseJSON(text, fallbackTitle = "") {
  let data;
  try {
    data = JSON.parse(String(text || "").replace(/^﻿/, ""));
  } catch (e) {
    return { sets: [], errors: [`Nieprawidłowy JSON: ${e.message}`] };
  }
  const list = Array.isArray(data) ? data : [data];
  const sets = [];
  const errors = [];
  list.forEach((raw, si) => {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.questions)) {
      errors.push(`Zestaw ${si + 1}: brak tablicy "questions".`);
      return;
    }
    const s = sanitizeSet({ ...raw, title: raw.title || fallbackTitle || `Zestaw ${si + 1}` });
    const valid = [];
    s.questions.forEach((q, qi) => {
      const e = validateQuestion(q);
      if (e.length) errors.push(`${list.length > 1 ? `Zestaw ${si + 1}, ` : ""}pytanie ${qi + 1}: ${e.join(", ")}.`);
      else valid.push(q);
    });
    s.questions = valid;
    sets.push(s);
  });
  return { sets, errors };
}

export function toJSON(set) {
  return JSON.stringify({
    title: set.title,
    description: set.description || "",
    questions: set.questions.map((q) => q.type === "open"
      ? { type: "open", question: q.question, answers: q.answers, ...(q.explanation ? { explanation: q.explanation } : {}) }
      : { type: "closed", question: q.question, options: q.options.map((o) => ({ text: o.text, correct: o.correct })), ...(q.explanation ? { explanation: q.explanation } : {}) }),
  }, null, 2);
}

export function parseAuto(text, filename = "") {
  const base = filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  const t = String(text || "").replace(/^﻿/, "").trimStart();
  if (/\.json$/i.test(filename) || t.startsWith("{") || t.startsWith("[")) return parseJSON(text, base);
  return parseText(text, base);
}
