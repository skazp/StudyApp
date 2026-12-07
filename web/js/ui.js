// Pomocnicze funkcje interfejsu.
// ZASADA BEZPIECZEŃSTWA: treści użytkownika wstawiamy wyłącznie jako tekst
// (textContent / węzły tekstowe) – nigdy przez innerHTML.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "text") el.textContent = value;
      else if (key === "style" && typeof value === "object") Object.assign(el.style, value);
      else if (key === "dataset") Object.assign(el.dataset, value);
      else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === "value") el.value = value;
      else if (key === "checked" || key === "disabled" || key === "selected" || key === "hidden" || key === "multiple") el[key] = !!value;
      else if (key === "href" && typeof value === "string" && /^\s*javascript:/i.test(value)) continue;
      else el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function mount(el, ...children) {
  clear(el);
  append(el, children);
  return el;
}

// ---------------------------------------------------------------- toasty
export function toast(message, type = "info", timeout = 3500) {
  const box = document.getElementById("toasts");
  const t = h("div", { class: `toast toast-${type}`, role: type === "error" ? "alert" : "status" }, message);
  box.appendChild(t);
  setTimeout(() => {
    t.classList.add("toast-hide");
    setTimeout(() => t.remove(), 300);
  }, timeout);
}

// ---------------------------------------------------------------- modale
export function modal({ title, body, actions = [], wide = false, onClose }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const close = (value) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      if (onClose) onClose(value);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(undefined); }
    };
    const buttons = actions.map((a) =>
      h("button", {
        class: `btn ${a.class || ""}`,
        type: "button",
        onclick: async () => {
          if (a.handler) {
            const r = await a.handler();
            if (r === false) return; // walidacja nie przeszła – zostaw okno
            close(r === undefined ? a.value : r);
          } else close(a.value);
        },
      }, a.label)
    );
    const dialog = h("div", { class: `modal ${wide ? "modal-wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title || "Okno" },
      title ? h("h2", { class: "modal-title" }, title) : null,
      h("div", { class: "modal-body" }, body),
      buttons.length ? h("div", { class: "modal-actions" }, buttons) : null
    );
    const overlay = h("div", { class: "overlay", onmousedown: (e) => { if (e.target === overlay) close(undefined); } }, dialog);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    const focusable = dialog.querySelector("input, textarea, select") || dialog.querySelector(".btn-primary") || buttons[0];
    if (focusable) setTimeout(() => focusable.focus(), 0);
  });
}

export function confirmDialog(message, { title = "Potwierdź", okLabel = "OK", danger = false } = {}) {
  return modal({
    title,
    body: h("p", {}, message),
    actions: [
      { label: "Anuluj", value: false, class: "btn-ghost" },
      { label: okLabel, value: true, class: danger ? "btn-danger" : "btn-primary" },
    ],
  }).then((v) => v === true);
}

// ---------------------------------------------------------------- różne
export function formatDate(iso, withTime = true) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pl-PL", withTime
    ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function plural(n, one, few, many) {
  const n10 = n % 10, n100 = n % 100;
  if (n === 1) return `${n} ${one}`;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function questionsLabel(n) {
  return plural(n, "pytanie", "pytania", "pytań");
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(name) {
  return (name || "zestaw").replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").replace(/\s+/g, "_").slice(0, 80) || "zestaw";
}

// Pasek postępu z trzema segmentami: opanowane / w trakcie / nowe.
export function progressBar(summary, { large = false } = {}) {
  const total = Math.max(summary.total, 1);
  const seg = (cls, n, label) => {
    const el = h("div", { class: `pb-seg ${cls}`, title: `${label}: ${n}` });
    el.style.width = `${(n / total) * 100}%`;
    return el;
  };
  return h("div", { class: `progressbar ${large ? "progressbar-lg" : ""}`, role: "img", "aria-label": `Opanowane ${summary.mastered} z ${summary.total}` },
    seg("pb-mastered", summary.mastered, "Opanowane"),
    seg("pb-learning", summary.learning, "W trakcie nauki"),
  );
}

export function errorMessage(err) {
  if (!err) return "Nieznany błąd.";
  if (typeof err === "string") return err;
  return err.userMessage || err.message || "Nieznany błąd.";
}

export function spinner(text = "Ładowanie…") {
  return h("div", { class: "loading" }, text);
}
