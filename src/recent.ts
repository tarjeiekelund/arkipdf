// Nylig åpnede filer (med siden man var på og et lite bilde av første side) og
// startsiden som viser dem. Huskes bare i Windows-appen.
import type { ThumbCache } from "./pdf";
import { dirName, isTauri } from "./platform";
import { store } from "./store";
import { button, h, icon, logo } from "./ui";

/** Startsiden: nylig åpnede filer først, eller en enkel velkomst. */
export function startPage(onOpenDialog: () => void, onOpenOffice: () => void, onOpenPath: (path: string) => void): HTMLElement {
  const shortcuts: Array<[string, string]> = [
    ["Ctrl+O", "Åpne"],
    ["Ctrl+M", "Slå sammen"],
    ["Ctrl+L", "Presenter"],
    ["M", "Mål"],
    ["K", "Merk"],
    ["E", "Rediger"],
    ["Ctrl+F", "Søk"],
  ];
  const keys = h("div", { class: "start-keys" }, ...shortcuts.map(([k, v]) => h("span", {}, h("kbd", {}, k), v)));
  const openBtn = button("Åpne PDF…", "open", onOpenDialog, { primary: true, className: "big" });
  const officeBtn = button("Office til PDF…", "file", onOpenOffice, { className: "big", title: "Gjør Word-, Excel- og PowerPoint-dokumenter om til PDF" });
  const recent = recentList(onOpenPath);
  // Med nylige filer står de først; ellers er startsiden en enkel velkomst.
  if (recent) {
    return h(
      "div",
      { class: "start" },
      h("div", { class: "start-head" }, h("span", { class: "start-logo", html: logo() }), h("span", { class: "wordmark start-wordmark", "aria-label": "ArkiPDF" }, "Arki", h("span", { class: "wordmark__pdf" }, "PDF")), h("span", { class: "spacer" }), officeBtn, openBtn),
      recent,
      h("p", { class: "muted start-drop" }, "Dra filer inn i vinduet for å åpne dem. Bilder og dokumenter fra Word, Excel og PowerPoint blir gjort om til PDF."),
      keys,
    );
  }
  return h(
    "div",
    { class: "empty" },
    h("div", { class: "empty-icon", html: logo() }),
    h("h1", { class: "wordmark", "aria-label": "ArkiPDF" }, "Arki", h("span", { class: "wordmark__pdf" }, "PDF")),
    h("p", { class: "muted" }, "Åpne en PDF, eller dra en fil inn i vinduet. Bilder og dokumenter fra Word, Excel og PowerPoint blir gjort om til PDF."),
    h("div", { class: "empty-actions" }, openBtn, officeBtn),
    keys,
  );
}

export interface Recent {
  path: string;
  name: string;
  page: number;
  time: number;
}

export function recentFiles(): Recent[] {
  try {
    const list = JSON.parse(store.get("recent") ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveRecent(list: Recent[]): void {
  const kept = list.slice(0, 12);
  for (const r of list.slice(12)) store.remove(thumbKey(r.path));
  store.set("recent", JSON.stringify(kept));
}

export function rememberFile(path: string, name: string, page: number): void {
  if (!isTauri) return;
  saveRecent([{ path, name, page, time: Date.now() }, ...recentFiles().filter((r) => r.path !== path)]);
}

export function forgetFile(path: string): void {
  saveRecent(recentFiles().filter((r) => r.path !== path));
}

let pageSaveTimer = 0;
/** Husker siden man står på (litt forsinket, så det ikke skrives for hver side man blar forbi). */
export function rememberPage(path: string, page: number): void {
  clearTimeout(pageSaveTimer);
  pageSaveTimer = window.setTimeout(() => {
    if (!isTauri) return;
    const list = recentFiles();
    const r = list.find((x) => x.path === path);
    if (r && r.page !== page) {
      r.page = page;
      saveRecent(list);
    }
  }, 400);
}

function recentList(onOpenPath: (path: string) => void): HTMLElement | null {
  const list = recentFiles().slice(0, 8);
  if (!list.length) return null;
  return h(
    "section",
    { class: "recent", "aria-label": "Nylig åpnet" },
    h("h2", {}, "Nylig åpnet"),
    h(
      "ul",
      {},
      ...list.map((r) => {
        const thumb = store.get(thumbKey(r.path));
        const b = h(
          "button",
          { type: "button", class: "recent-card", title: r.path },
          h("span", { class: "recent-thumb" }, thumb ? h("img", { src: thumb, alt: "" }) : h("span", { class: "file-icon", html: icon("file") })),
          h("span", { class: "recent-name" }, r.name),
          h("span", { class: "recent-dir muted" }, `${dirName(r.path).split(/[\\/]/).filter(Boolean).pop() ?? ""} · ${whenText(r.time)}`),
        );
        b.addEventListener("click", () => onOpenPath(r.path));
        return h("li", {}, b);
      }),
    ),
  );
}

/** «i dag», «i går» eller datoen. */
function whenText(time: number): string {
  const d = new Date(time);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86_400_000);
  if (diff <= 0) return "i dag";
  if (diff === 1) return "i går";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

const thumbKey = (path: string) => `thumb:${path}`;

/** Lagrer et lite bilde av første side, til kortet på startsiden. */
export async function rememberThumb(path: string, thumbs: ThumbCache): Promise<void> {
  if (!isTauri) return;
  try {
    const url = await thumbs.get(0);
    if (!url) return;
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = 240;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = Math.round((img.naturalHeight / img.naturalWidth) * w);
    c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
    store.set(thumbKey(path), c.toDataURL("image/jpeg", 0.75));
    c.width = c.height = 0;
  } catch {
    /* ikke kritisk */
  }
}

