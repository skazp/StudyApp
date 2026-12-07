// Śledzenie postępów w nauce.
//
// Dane postępu dla zestawu:
//   { v: 1,
//     q: { [idPytania]: { c: liczbaPoprawnych, w: liczbaBłędnych, s: seriaPoprawnychZRzędu, t: znacznikCzasu } },
//     tests: [ { d: dataISO, score, total } ],    // ostatnie testy (max 30)
//     last: dataISO }                              // ostatnia nauka
//
// Status pytania (jak w Quizlecie):
//   nowe        – jeszcze nie odpowiadano,
//   w trakcie   – odpowiadano, ale brak 2 poprawnych odpowiedzi z rzędu,
//   opanowane   – co najmniej 2 poprawne odpowiedzi z rzędu.

import * as api from "./api.js";
import { state } from "./state.js";
import { toast } from "./ui.js";

export const MASTERY_STREAK = 2;
const MAX_TESTS = 30;

export function emptyProgress() {
  return { v: 1, q: {}, tests: [], last: null };
}

export function normalizeProgress(data) {
  const d = data && typeof data === "object" ? data : {};
  return {
    v: 1,
    q: d.q && typeof d.q === "object" ? d.q : {},
    tests: Array.isArray(d.tests) ? d.tests.slice(-MAX_TESTS) : [],
    last: d.last || null,
  };
}

export function questionStatus(entry) {
  if (!entry || (!entry.c && !entry.w)) return "new";
  return entry.s >= MASTERY_STREAK ? "mastered" : "learning";
}

export const STATUS_LABEL = { new: "Nowe", learning: "W trakcie", mastered: "Opanowane" };

export function summarize(questions, data) {
  const res = { total: questions.length, new: 0, learning: 0, mastered: 0, pct: 0 };
  const q = data?.q || {};
  for (const question of questions) res[questionStatus(q[question.id])]++;
  res.pct = res.total ? Math.round((res.mastered / res.total) * 100) : 0;
  return res;
}

// Podsumowanie bez pełnej listy pytań (lista zestawów) – liczymy wpisy w postępie.
export function summarizeCount(total, data) {
  const res = { total, new: 0, learning: 0, mastered: 0, pct: 0 };
  const entries = Object.values(data?.q || {});
  for (const e of entries) {
    const st = questionStatus(e);
    if (st !== "new") res[st]++;
  }
  res.mastered = Math.min(res.mastered, total);
  res.learning = Math.min(res.learning, total - res.mastered);
  res.new = Math.max(0, total - res.mastered - res.learning);
  res.pct = total ? Math.round((res.mastered / total) * 100) : 0;
  return res;
}

// Tracker: zapisuje odpowiedzi lokalnie i z opóźnieniem wysyła do bazy.
export function createTracker(set, initialData) {
  const data = normalizeProgress(initialData);
  const validIds = new Set(set.questions.map((q) => q.id));
  // usuń wpisy dla pytań, które już nie istnieją
  for (const id of Object.keys(data.q)) if (!validIds.has(id)) delete data.q[id];

  let timer = null;
  let saving = Promise.resolve();
  let dirty = false;

  const save = () => {
    timer = null;
    if (!dirty) return saving;
    dirty = false;
    const snapshot = JSON.parse(JSON.stringify(data));
    saving = saving
      .then(() => api.saveProgress(state.user.id, set.id, snapshot))
      .catch((e) => {
        dirty = true;
        console.error(e);
        toast("Nie udało się zapisać postępów – spróbuję ponownie.", "error");
        if (!timer) timer = setTimeout(save, 8000);
      });
    return saving;
  };

  const schedule = () => {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 1500);
  };

  return {
    data,
    entry(qid) {
      return data.q[qid] || null;
    },
    status(qid) {
      return questionStatus(data.q[qid]);
    },
    // Zwraca poprzedni stan wpisu (do ewentualnego cofnięcia przy „uznaj odpowiedź”).
    record(qid, correct) {
      const prev = data.q[qid] ? { ...data.q[qid] } : null;
      const e = data.q[qid] ? { ...data.q[qid] } : { c: 0, w: 0, s: 0, t: 0 };
      if (correct) { e.c++; e.s++; } else { e.w++; e.s = 0; }
      e.t = Date.now();
      data.q[qid] = e;
      data.last = new Date().toISOString();
      schedule();
      return prev;
    },
    // Zastępuje błędną odpowiedź poprawną (przycisk „Moja odpowiedź była poprawna”).
    override(qid, prev) {
      if (prev) data.q[qid] = { ...prev };
      else delete data.q[qid];
      return this.record(qid, true);
    },
    addTest(result) {
      const entry = { d: new Date().toISOString(), score: result.score, total: result.total };
      data.tests.push(entry);
      if (data.tests.length > MAX_TESTS) data.tests.splice(0, data.tests.length - MAX_TESTS);
      schedule();
      return entry;
    },
    touch() {
      schedule();
    },
    summary() {
      return summarize(set.questions, data);
    },
    async flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (dirty) await save();
      else await saving;
    },
    hasPending() {
      return dirty;
    },
  };
}
