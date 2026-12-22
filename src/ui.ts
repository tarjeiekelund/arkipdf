// Små byggeklosser for grensesnittet: ikoner, meldinger og dialoger.

const paths: Record<string, string> = {
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  merge: '<rect x="3" y="3" width="11" height="14" rx="1.5"/><path d="M10 7h9.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H10"/><path d="M14 14h4m-2-2v4"/>',
  organize: '<rect x="3" y="3" width="7" height="8" rx="1"/><rect x="14" y="3" width="7" height="8" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  present: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="m10 8 5 2.5-5 2.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fitWidth: '<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  fitPage: '<rect x="6" y="3" width="12" height="18" rx="1.5"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  rotateLeft: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  rotateRight: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v6h8V3M7 21v-7h10v7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  pointer: '<path d="M5 3l6.5 17 2.4-7.1L21 10.5z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  caret: '<path d="m7 10 5 5 5-5"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  polyline: '<path d="M3 18 9 8l6 7 6-10"/><circle cx="3" cy="18" r="1.3"/><circle cx="9" cy="8" r="1.3"/><circle cx="15" cy="15" r="1.3"/><circle cx="21" cy="5" r="1.3"/>',
  area: '<path d="M4 7 12 3l8 5-2 11H6z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  export: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 18v-7M9 14l3-3 3 3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  more: '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
  shrink: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 10v7M9 14l3 3 3-3"/>',
  markup: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.9-7.9A5.5 5.5 0 0 1 16.8 8 4.5 4.5 0 0 1 17 18z"/>',
  arrow: '<path d="M5 19 19 5"/><path d="M10 5h9v9"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  sign: '<path d="M3 17c2.5-4 4.5-9 6.5-9 1.6 0 .4 6.5 2 6.5s2.6-4 4-4c1.2 0 .8 3 2 3 .9 0 1.6-1 2.5-2"/><path d="M3 21h18"/>',
  editText: '<path d="M4 7V5h11v2M9.5 5v14M7 19h5"/><path d="m14 19 6-6 1.5 1.5-6 6H14z"/>',
  highlight: '<path d="m14.5 4 5.5 5.5-7.5 7.5H7v-5.5z"/><path d="m7 17-2.5 2.5"/><path d="M3 21h18" stroke-width="2.4"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4"/><path d="M5 20h14"/>',
  strike: '<path d="M16 7c-.6-1.8-2.2-3-4.2-3C9.6 4 8 5.3 8 7.1c0 1.7 1.4 2.5 3 2.9"/><path d="M8 17c.6 1.8 2.2 3 4.2 3 2.2 0 3.8-1.3 3.8-3.1 0-.7-.2-1.3-.6-1.9"/><path d="M4 12.5h16"/>',
  redact: '<path d="M4 6h16M4 18h10"/><rect x="4" y="10" width="16" height="4" rx="0.5" fill="currentColor"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="0.5"/>',
  circle: '<circle cx="12" cy="12" r="8"/><path d="M12 12h8"/><circle cx="12" cy="12" r="0.8"/>',
  offset: '<rect x="8" y="8" width="8" height="8" rx="0.5"/><rect x="3.5" y="3.5" width="17" height="17" rx="2" stroke-dasharray="3 2.5"/>',
  flipH: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7 3 17h6zM15 7l6 10h-6z"/>',
  flipV: '<path d="M3 12h18" stroke-dasharray="2 2"/><path d="M7 9 17 3v6zM7 15l10 6v-6z"/>',
  pages: '<rect x="7" y="3" width="13" height="16" rx="1.5"/><path d="M4 7v12.5A1.5 1.5 0 0 0 5.5 21H16"/><path d="M11 11h5m-2.5-2.5v5"/>',
  rotateFree: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/><path d="M12 12l4-3"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
};

export function icon(name: keyof typeof paths | string): string {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? ""}</svg>`;
}

/** Merket: huset i snitt (samme som programikonet, branding/arkipdf-ikon.svg). */
export function logo(): string {
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 58V24L32 8L50 24V46L38 58Z" fill="#1D5E4D"/><path d="M50 46H38V58Z" fill="#1D5E4D" fill-opacity="0.45"/><rect x="22" y="30" width="20" height="4.5" rx="1" fill="#FFFFFF"/><rect x="22" y="39" width="13" height="4.5" rx="1" fill="#FFFFFF"/></svg>`;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (k === "html") el.innerHTML = String(v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

export function button(label: string, iconName: string | null, onClick: () => void, opts: { title?: string; primary?: boolean; className?: string } = {}): HTMLButtonElement {
  const b = h("button", {
    class: ["btn", opts.primary ? "primary" : "", opts.className ?? ""].join(" ").trim(),
    title: opts.title,
    type: "button",
    html: `${iconName ? icon(iconName) : ""}${label ? `<span>${label}</span>` : ""}`,
  });
  b.addEventListener("click", onClick);
  if (!label && opts.title) b.setAttribute("aria-label", opts.title);
  return b;
}

let toastTimer: number | undefined;
export function toast(message: string, kind: "info" | "error" | "success" = "info"): void {
  let el = document.getElementById("toast");
  if (!el) {
    el = h("div", { id: "toast", role: "status" });
    document.body.append(el);
  }
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  // Lange meldinger står lenger, så de rekker å bli lest.
  const ms = Math.max(kind === "error" ? 6000 : 3000, message.length * 60);
  toastTimer = window.setTimeout(() => el!.classList.remove("show"), ms);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Modal dialog. Returnerer en funksjon som lukker den. */
export function modal(title: string, body: HTMLElement, actions: HTMLElement[], onClose?: () => void): () => void {
  const prevFocus = document.activeElement as HTMLElement | null;
  const close = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey, true);
    prevFocus?.focus?.();
    onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      close();
    }
  };
  const box = h(
    "div",
    { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("header", {}, h("h2", {}, title), button("", "close", close, { title: "Lukk (Esc)", className: "ghost" })),
    h("div", { class: "modal-body" }, body),
    h("footer", {}, ...actions),
  );
  const backdrop = h("div", { class: "backdrop" }, box);
  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener("keydown", onKey, true);
  document.body.append(backdrop);
  (box.querySelector("input, select, .btn.primary") as HTMLElement | null)?.focus();
  return close;
}

/** Heldekkende fremdriftsindikator for lengre jobber. «Avbryt» vises bare når jobben kan avbrytes (`cancellable`). */
export function busy(message: string, cancellable = false): { update: (msg: string, fraction?: number) => void; done: () => void; cancelled: () => boolean } {
  let cancelled = false;
  const text = h("div", { class: "busy-text" }, message);
  const bar = h("div", { class: "busy-bar" }, h("div"));
  const cancel = button("Avbryt", null, () => {
    cancelled = true;
    cancel.disabled = true;
  });
  const el = h("div", { class: "backdrop busy" }, h("div", { class: "modal small" }, text, bar, cancellable ? h("footer", {}, cancel) : null));
  document.body.append(el);
  return {
    update(msg, fraction) {
      text.textContent = msg;
      const inner = bar.firstElementChild as HTMLElement;
      bar.classList.toggle("indeterminate", fraction === undefined);
      if (fraction !== undefined) inner.style.width = `${Math.round(fraction * 100)}%`;
    },
    done: () => el.remove(),
    cancelled: () => cancelled,
  };
}

/** Venter én frame – lar nettleseren tegne fremdrift mellom tunge steg. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Viser en meny (`.popover`), og lukker den ved klikk utenfor eller Esc. Gir en funksjon som lukker den. */
export function showPopover(menu: HTMLElement): () => void {
  document.querySelector(".popover")?.remove();
  document.body.append(menu);
  const close = () => {
    menu.remove();
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", esc, true);
  };
  const outside = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const esc = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("keydown", esc, true);
  (menu.querySelector(".popover-item:not(:disabled)") as HTMLElement | null)?.focus();
  return close;
}

/**
 * Holder en verktøylinje på én rad: får ikke alt plass, skjules først teksten på
 * verktøyknappene (`compact`, ikonene og verktøytipsene står igjen), så
 * etikettene på feltene (`tight`). Kalles når linja eller innholdet endres.
 */
export function fitBar(bar: HTMLElement): void {
  if (bar.hidden) return;
  bar.classList.remove("compact", "tight");
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  if (!over()) return;
  bar.classList.add("compact");
  if (over()) bar.classList.add("tight");
}

/** Følger med på størrelsen og holder linja på én rad (se `fitBar`). */
export function keepOnOneRow(bar: HTMLElement): void {
  new ResizeObserver(() => fitBar(bar)).observe(bar);
}
