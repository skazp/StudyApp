// Sprawdzanie odpowiedzi.

export function normalize(s) {
  return String(s || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[„”“"«»]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:!?]+$/, "")
    .trim();
}

export function stripDiacritics(s) {
  return s.normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l").replace(/Ł/g, "L");
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Wynik: { correct, note } – note: "diacritics" | "typo" | null
export function checkOpen(input, answers) {
  const given = normalize(input);
  if (!given) return { correct: false, note: null };
  const norm = answers.map(normalize);
  if (norm.includes(given)) return { correct: true, note: null };
  const givenPlain = stripDiacritics(given);
  if (norm.some((a) => stripDiacritics(a) === givenPlain)) return { correct: true, note: "diacritics" };
  const close = norm.some((a) => {
    const plain = stripDiacritics(a);
    const max = plain.length >= 12 ? 2 : plain.length >= 5 ? 1 : 0;
    return max > 0 && levenshtein(plain, givenPlain) <= max;
  });
  return { correct: false, note: close ? "typo" : null };
}

// selected – zbiór indeksów (w oryginalnej kolejności odpowiedzi)
export function checkClosed(selected, options) {
  const sel = new Set(selected);
  if (!sel.size) return { correct: false };
  return { correct: options.every((o, i) => o.correct === sel.has(i)) };
}
