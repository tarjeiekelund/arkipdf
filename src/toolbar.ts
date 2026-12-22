// Verktøylinja: tre faste soner.
//
// - Venstre, fil: Åpne, Slå sammen og menyen Dokument (det som virker på den
//   åpne fila: sortere, eksportere, redusere og skrive ut).
// - Midten, verktøy: Mål, Merk, Rediger og Sladd som én gruppe, alltid med tekst.
//   Bare ett er aktivt om gangen.
// - Høyre, visning: søk, side, zoom (med meny for tilpasning, rotering,
//   håndverktøy og miniatyrer) og Presenter.
//
// Når vinduet blir smalt, forsvinner det minst viktige først (se styles.css,
// «Verktøylinje»), i stedet for at noe blir kuttet.
import { button, h, icon, showPopover } from "./ui";
import type { Tool, ZoomMode } from "./viewer";

export type ModeName = "measure" | "markup" | "textEdit" | "redact";

export interface ToolbarActions {
  open(): void;
  merge(): void;
  organize(): void;
  exportPages(): void;
  print(): void;
  shrink(): void;
  toggleMode(mode: ModeName): void;
  search(): void;
  toggleSidebar(): void;
  zoomIn(): void;
  zoomOut(): void;
  setZoom(mode: ZoomMode): void;
  rotate(): void;
  setTool(tool: Tool): void;
  present(): void;
  /** Menyen for valg av skjerm, plassert under knappen. */
  screenMenu(anchor: HTMLElement): void;
}

export interface ToolbarState {
  hasDoc: boolean;
  /** «Sorter sider» er åpen: alt som virker på dokumentet, er av. */
  busy: boolean;
  active: ModeName | null;
  tool: Tool;
  sidebarVisible: boolean;
  zoomPercent: number;
}

const MODES: Array<{ mode: ModeName; label: string; icon: string; title: string }> = [
  { mode: "measure", label: "Mål", icon: "ruler", title: "Mål avstand, lengde og areal (M)" },
  { mode: "markup", label: "Merk", icon: "markup", title: "Sky, pil, tekst, signatur og gulmerking (K)" },
  { mode: "textEdit", label: "Rediger", icon: "editText", title: "Rediger tekst i PDF-en (E)" },
  { mode: "redact", label: "Sladd", icon: "redact", title: "Sladd: fjern tekst, bilder og annet for godt" },
];

export class Toolbar {
  readonly el: HTMLElement;
  private docOnly: HTMLButtonElement[] = [];
  private modeButtons = new Map<ModeName, HTMLButtonElement>();
  private zoomBtn: HTMLButtonElement;
  private zoomText: HTMLSpanElement;
  private docBtn: HTMLButtonElement;
  private sidebarBtn: HTMLButtonElement;
  private pageTotal: HTMLSpanElement;
  private state: ToolbarState = { hasDoc: false, busy: false, active: null, tool: "select", sidebarVisible: true, zoomPercent: 100 };

  constructor(
    private readonly a: ToolbarActions,
    private readonly pageInput: HTMLInputElement,
  ) {
    const doc = <T extends HTMLButtonElement>(b: T) => (this.docOnly.push(b), b);

    this.docBtn = doc(button("Dokument", "file", () => this.documentMenu(), { title: "Sorter sider, eksporter, reduser eller skriv ut", className: "menu-btn tb-doc" }));
    this.docBtn.insertAdjacentHTML("beforeend", '<svg class="icon caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>');
    this.docBtn.setAttribute("aria-haspopup", "menu");
    this.sidebarBtn = doc(button("", "sidebar", () => a.toggleSidebar(), { title: "Vis/skjul sidene (Ctrl+B)", className: "ghost tb-sidebar" }));
    this.sidebarBtn.setAttribute("aria-pressed", "true");
    const fileZone = h(
      "div",
      { class: "tb-zone tb-file" },
      this.sidebarBtn,
      h("span", { class: "sep tb-sidebar" }),
      button("Åpne", "open", () => a.open(), { title: "Åpne PDF, eller gjør bilder, Word, Excel og PowerPoint om til PDF (Ctrl+O)", className: "tb-label" }),
      button("Slå sammen", "merge", () => a.merge(), { title: "Slå sammen PDF-er, bilder og Office-dokumenter (Ctrl+M)", className: "tb-label" }),
      this.docBtn,
    );

    const modes = h("div", { class: "tb-modes", role: "group", "aria-label": "Verktøy" });
    for (const m of MODES) {
      const b = doc(button(m.label, m.icon, () => a.toggleMode(m.mode), { title: m.title, className: "mode-btn" }));
      b.setAttribute("aria-pressed", "false");
      this.modeButtons.set(m.mode, b);
      modes.append(b);
    }

    this.pageTotal = h("span", { class: "page-total" });
    this.zoomText = h("span", {}, "–");
    this.zoomBtn = doc(h("button", { type: "button", class: "btn zoom-btn", title: "Zoom og visning", "aria-haspopup": "menu" }, this.zoomText));
    this.zoomBtn.insertAdjacentHTML("beforeend", '<svg class="icon caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>');
    this.zoomBtn.addEventListener("click", () => this.zoomMenu());
    const presentBtn = doc(button("Presenter", "present", () => a.present(), { title: "Fullskjerm-presentasjon (Ctrl+L)", className: "split-main" }));
    const screenBtn = doc(button("", "caret", () => a.screenMenu(screenBtn), { title: "Velg skjerm for presentasjonen", className: "split-caret" }));
    const viewZone = h(
      "div",
      { class: "tb-zone tb-view" },
      doc(button("", "search", () => a.search(), { title: "Søk i teksten (Ctrl+F)", className: "ghost" })),
      h("span", { class: "page-nav" }, pageInput, this.pageTotal),
      h("span", { class: "sep" }),
      doc(button("", "minus", () => a.zoomOut(), { title: "Zoom ut (Ctrl+−)", className: "ghost" })),
      this.zoomBtn,
      doc(button("", "plus", () => a.zoomIn(), { title: "Zoom inn (Ctrl++)", className: "ghost" })),
      doc(button("", "rotateRight", () => a.rotate(), { title: "Roter visningen (R, Shift+R mot klokka). Fila endres ikke.", className: "ghost tb-rotate" })),
      h("span", { class: "sep" }),
      h("span", { class: "split" }, presentBtn, screenBtn),
    );

    this.el = h("header", { class: "toolbar" }, fileZone, modes, viewZone);
  }

  update(s: ToolbarState): void {
    this.state = s;
    this.el.classList.toggle("no-doc", !s.hasDoc);
    for (const b of this.docOnly) b.disabled = !s.hasDoc || s.busy;
    this.pageInput.disabled = !s.hasDoc || s.busy;
    for (const [mode, b] of this.modeButtons) {
      b.classList.toggle("active", s.active === mode);
      b.setAttribute("aria-pressed", String(s.active === mode));
    }
    this.sidebarBtn.classList.toggle("active", s.hasDoc && s.sidebarVisible);
    this.sidebarBtn.setAttribute("aria-pressed", String(s.sidebarVisible));
    this.pageTotal.textContent = s.hasDoc ? `av ${this.pageCount}` : "";
    this.zoomText.textContent = s.hasDoc ? `${s.zoomPercent} %` : "–";
  }

  /** Antall sider (settes av hovedprogrammet før `update`). */
  pageCount = 0;

  private documentMenu(): void {
    const item = (label: string, iconName: string, key: string, run: () => void) => {
      const b = h("button", { type: "button", class: "popover-item with-key", role: "menuitem" }, h("span", { class: "pi-icon", html: icon(iconName) }), h("span", { class: "pi-label" }, label), h("kbd", {}, key));
      b.addEventListener("click", () => {
        close();
        run();
      });
      return b;
    };
    const menu = h(
      "div",
      { class: "popover", role: "menu", "aria-label": "Dokument" },
      item("Sorter sider", "organize", "Ctrl+K", () => this.a.organize()),
      item("Eksporter sider…", "export", "Ctrl+E", () => this.a.exportPages()),
      item("Reduser filstørrelse…", "shrink", "", () => this.a.shrink()),
      item("Skriv ut…", "print", "Ctrl+P", () => this.a.print()),
    );
    const r = this.docBtn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    menu.style.left = `${r.left}px`;
    const close = showPopover(menu);
  }

  private zoomMenu(): void {
    const s = this.state;
    const item = (label: string, key: string, run: () => void, checked?: boolean) => {
      const b = h("button", { type: "button", class: `popover-item with-key${checked ? " active" : ""}`, role: checked === undefined ? "menuitem" : "menuitemcheckbox" }, h("span", { class: "pi-label" }, label), h("kbd", {}, key));
      if (checked !== undefined) b.setAttribute("aria-checked", String(checked));
      b.addEventListener("click", () => {
        close();
        run();
      });
      return b;
    };
    const menu = h(
      "div",
      { class: "popover", role: "menu", "aria-label": "Zoom og visning" },
      item("Tilpass", "Ctrl+0", () => this.a.setZoom("auto")),
      item("Tilpass bredde", "Ctrl+3", () => this.a.setZoom("width")),
      item("Hel side", "Ctrl+2", () => this.a.setZoom("page")),
      item("Faktisk størrelse (100 %)", "Ctrl+1", () => this.a.setZoom(96 / 72)),
      h("div", { class: "popover-sep" }),
      item("Roter visningen", "R", () => this.a.rotate()),
      item("Håndverktøy", "H", () => this.a.setTool(s.tool === "hand" ? "select" : "hand"), s.tool === "hand"),
      item("Vis miniatyrer", "Ctrl+B", () => this.a.toggleSidebar(), s.sidebarVisible),
    );
    const r = this.zoomBtn.getBoundingClientRect();
    menu.style.top = `${r.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 300))}px`;
    const close = showPopover(menu);
  }
}
