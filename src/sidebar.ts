// Sidepanelet: miniatyrer av sidene (klikk for å gå dit, Ctrl/Shift-klikk for å
// velge flere, dra for å flytte) og bokmerkene i dokumentet.
import type { PageItem } from "./edit";
import type { PDFDocumentProxy, ThumbCache } from "./pdf";
import type { RedactArea } from "./redact-pdf";
import { store } from "./store";
import { h, icon } from "./ui";
import type { Viewer } from "./viewer";

export interface SidebarOptions {
  viewer: Viewer;
  /** Om sidene kan dras nå (et dokument er åpent, og «Sorter sider» er ikke åpen). */
  canDrag(): boolean;
  /** Ny rekkefølge på sidene; `select` er sidene som skal være valgt etterpå. */
  changePages(items: PageItem[], focus: number, select: number[]): Promise<boolean>;
  /** Menyen for valgte sider (høyreklikk). */
  openMenu(x: number, y: number): void;
  /** Noe i panelet er endret (f.eks. om dokumentet har bokmerker). */
  onChange(): void;
}

interface OutlineItem {
  title: string;
  dest: unknown;
  url: string | null;
  items: OutlineItem[];
}

type Tab = "pages" | "outline";

export class Sidebar {
  readonly el: HTMLElement;
  /** Lista med miniatyrer (rulles; brukes også til å se om fokus er i panelet). */
  readonly list: HTMLDivElement;
  private outline: HTMLDivElement;
  private tabs: HTMLDivElement;
  private tabPages: HTMLButtonElement;
  private tabOutline: HTMLButtonElement;
  private drop: HTMLDivElement;

  /** Vist eller skjult (Ctrl+B). Vises alltid når programmet starter. */
  visible = true;
  private tab: Tab = store.get("sidebarTab") === "outline" ? "outline" : "pages";
  private hasOutline = false;

  private observer: IntersectionObserver | null = null;
  private items: HTMLElement[] = [];
  private highlighted = -1;
  /** Valgte sider (Ctrl/Shift-klikk), som kan dras, slettes eller eksporteres. */
  selected = new Set<number>();
  private anchor = -1;
  private dragged = false;
  private doc: PDFDocumentProxy | null = null;
  /** Forslag til sladding per side, vist som rammer på miniatyrene. */
  private marks = new Map<number, RedactArea["rect"][]>();
  private marksKey = "";

  constructor(private readonly o: SidebarOptions) {
    this.list = h("div", { class: "thumb-list" });
    this.outline = h("div", { class: "outline", role: "tree", "aria-label": "Bokmerker" });
    this.tabPages = h("button", { class: "tab", type: "button" }, "Sider");
    this.tabOutline = h("button", { class: "tab", type: "button" }, "Bokmerker");
    this.tabs = h("div", { class: "sidebar-tabs", role: "tablist" }, this.tabPages, this.tabOutline);
    this.el = h("aside", { class: "sidebar", "aria-label": "Sidepanel" }, this.tabs, this.list, this.outline);
    this.drop = h("div", { class: "thumb-drop", hidden: true });
    this.tabPages.addEventListener("click", () => this.setTab("pages"));
    this.tabOutline.addEventListener("click", () => this.setTab("outline"));
  }

  toggle(): void {
    this.visible = !this.visible;
  }

  private setTab(tab: Tab): void {
    this.tab = tab;
    store.set("sidebarTab", tab);
    this.o.onChange();
  }

  /** Viser panelet og riktig fane; markerer siden man står på. */
  update(hasDoc: boolean, busy: boolean): void {
    this.el.hidden = !hasDoc || !this.visible || busy;
    const tab = this.hasOutline ? this.tab : "pages";
    this.tabs.hidden = !this.hasOutline;
    this.list.hidden = tab !== "pages";
    this.outline.hidden = tab !== "outline";
    this.tabPages.classList.toggle("active", tab === "pages");
    this.tabOutline.classList.toggle("active", tab === "outline");
    this.highlight(hasDoc ? this.o.viewer.current : -1);
  }

  /** Velger sidene (f.eks. etter at de er flyttet). */
  select(pages: number[]): void {
    this.selected = new Set(pages);
    this.anchor = pages[0] ?? -1;
    this.paintSelection();
  }

  clearSelection(): void {
    this.selected.clear();
    this.paintSelection();
  }

  // ---------- Miniatyrer ----------

  private paintSelection(): void {
    this.items.forEach((el, i) => el.classList.toggle("selected", this.selected.has(i)));
  }

  /**
   * Viser områdene som er valgt for sladding som rammer på miniatyrene, så de
   * følger merkingene i verktøyet (også før fila er lagret).
   */
  showMarks(areas: RedactArea[]): void {
    const key = areas.map((a) => `${a.page}:${a.rect.map((v) => v.toFixed(1)).join(",")}`).join("|");
    if (key === this.marksKey) return;
    this.marksKey = key;
    const old = new Set(this.marks.keys());
    this.marks = new Map();
    for (const a of areas) {
      const list = this.marks.get(a.page) ?? [];
      list.push(a.rect);
      this.marks.set(a.page, list);
    }
    for (const i of new Set([...old, ...this.marks.keys()])) void this.paintMarks(i);
  }

  private async paintMarks(i: number): Promise<void> {
    const item = this.items[i];
    const doc = this.doc;
    if (!item || !doc) return;
    const frame = item.querySelector(".thumb-page")!;
    const rects = this.marks.get(i) ?? [];
    let layer = frame.querySelector<HTMLElement>(".thumb-marks");
    if (!rects.length) return void layer?.remove();
    const vp = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
    if (this.doc !== doc || this.items[i] !== item) return;
    if (!layer) frame.append((layer = h("span", { class: "thumb-marks" })));
    layer.replaceChildren(
      ...(this.marks.get(i) ?? []).map((r) => {
        const [x0, y0] = vp.convertToViewportPoint(r[0], r[1]);
        const [x1, y1] = vp.convertToViewportPoint(r[2], r[3]);
        const el = h("span", { class: "thumb-mark" });
        el.style.left = `${(Math.min(x0, x1) / vp.width) * 100}%`;
        el.style.top = `${(Math.min(y0, y1) / vp.height) * 100}%`;
        el.style.width = `${(Math.abs(x1 - x0) / vp.width) * 100}%`;
        el.style.height = `${(Math.abs(y1 - y0) / vp.height) * 100}%`;
        return el;
      }),
    );
  }

  /** Tegner miniatyrene på nytt (etter `ThumbCache.reset`); de gamle står til de nye er klare. */
  reloadImages(): void {
    for (const item of this.items) this.observer?.observe(item);
  }

  /** Miniatyrene for et dokument (lages etter hvert som de rulles fram). */
  build(doc: PDFDocumentProxy | null, thumbs: ThumbCache | null): void {
    this.observer?.disconnect();
    this.items = [];
    this.highlighted = -1;
    this.list.replaceChildren(this.drop);
    this.doc = doc;
    if (!doc || !thumbs) return;
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          this.observer!.unobserve(el);
          const i = Number(el.dataset.index);
          void thumbs.get(i).then((u) => (el.querySelector("img")!.src = u));
        }
      },
      { root: this.list, rootMargin: "300px 0px" },
    );
    const frag = document.createDocumentFragment();
    for (let i = 0; i < doc.numPages; i++) {
      const item = h(
        "button",
        { class: "thumb-item", "data-index": String(i), type: "button", title: `Side ${i + 1} · dra for å flytte, Ctrl/Shift-klikk for å velge flere, høyreklikk for å lagre som egen PDF, Delete sletter` },
        h("span", { class: "thumb-img" }, h("span", { class: "thumb-page" }, h("img", { alt: "", draggable: "false" }))),
        h("span", { class: "thumb-num" }, String(i + 1)),
      );
      item.addEventListener("click", (e) => {
        if (this.dragged) {
          this.dragged = false;
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          if (this.selected.has(i)) this.selected.delete(i);
          else this.selected.add(i);
          this.anchor = i;
        } else if (e.shiftKey && this.anchor >= 0) {
          this.selected = new Set();
          for (let j = Math.min(this.anchor, i); j <= Math.max(this.anchor, i); j++) this.selected.add(j);
        } else {
          this.selected = new Set([i]);
          this.anchor = i;
          this.o.viewer.goToPage(i);
        }
        this.paintSelection();
      });
      item.addEventListener("pointerdown", (e) => this.startDrag(e, i));
      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        // Høyreklikk utenfor utvalget velger bare den siden, som i Utforsker.
        if (!this.selected.has(i)) this.select([i]);
        this.o.openMenu(e.clientX, e.clientY);
      });
      this.items.push(item);
      this.observer.observe(item);
      frag.append(item);
    }
    this.list.append(frag);
    this.paintSelection();
    for (const p of this.marks.keys()) void this.paintMarks(p);
  }

  private highlight(i: number): void {
    if (i === this.highlighted) return;
    this.items[this.highlighted]?.classList.remove("active");
    this.highlighted = i;
    const el = this.items[i];
    if (el) {
      el.classList.add("active");
      if (!this.el.hidden && !this.list.hidden) el.scrollIntoView({ block: "center" });
    }
  }

  // ---------- Dra sider ----------

  /** Hvilket mellomrom (0..antall sider) musa er ved: før siden hvis den er over midten. */
  private gapAt(y: number): number {
    for (let i = 0; i < this.items.length; i++) {
      const r = this.items[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return this.items.length;
  }

  private startDrag(e: PointerEvent, index: number): void {
    if (e.button !== 0 || !this.o.canDrag()) return;
    this.dragged = false;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let dragging = false;
    let gap = -1;
    let lastY = y0;
    let scroller = 0;
    const move = (ev: PointerEvent) => {
      lastY = ev.clientY;
      if (!dragging) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        dragging = true;
        if (!this.selected.has(index)) this.select([index]);
        this.el.classList.add("dragging-pages");
        // Rull lista når musa er nær kanten.
        scroller = window.setInterval(() => {
          const r = this.list.getBoundingClientRect();
          if (lastY < r.top + 40) this.list.scrollTop -= 14;
          else if (lastY > r.bottom - 40) this.list.scrollTop += 14;
        }, 30);
      }
      gap = this.gapAt(ev.clientY);
      const ref = this.items[gap] ?? this.items[this.items.length - 1];
      this.drop.style.top = `${gap < this.items.length ? ref.offsetTop - 3 : ref.offsetTop + ref.offsetHeight + 1}px`;
      this.drop.hidden = false;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      clearInterval(scroller);
      this.drop.hidden = true;
      this.el.classList.remove("dragging-pages");
      if (!dragging || gap < 0 || !this.o.canDrag()) return;
      this.dragged = true;
      setTimeout(() => (this.dragged = false), 0);
      const n = this.items.length;
      const sel = [...this.selected].sort((a, b) => a - b);
      const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !this.selected.has(i));
      const at = rest.filter((i) => i < gap).length;
      const order = [...rest.slice(0, at), ...sel, ...rest.slice(at)];
      if (order.every((src, i) => src === i)) return;
      void this.o.changePages(
        order.map((src) => ({ src, rot: 0 })),
        at,
        sel.map((_, k) => at + k),
      );
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // ---------- Bokmerker ----------

  /** Leser bokmerkene i dokumentet (fanen «Bokmerker» vises bare når det finnes noen). */
  async buildOutline(doc: PDFDocumentProxy | null): Promise<void> {
    this.doc = doc;
    this.outline.replaceChildren();
    this.hasOutline = false;
    if (!doc) return;
    const outline = (await doc.getOutline().catch(() => null)) as OutlineItem[] | null;
    if (this.doc !== doc) return;
    this.hasOutline = !!outline?.length;
    if (outline?.length) this.outline.append(this.branch(outline, 0));
    this.o.onChange();
  }

  private branch(items: OutlineItem[], depth: number): HTMLElement {
    const ul = h("ul", { role: depth ? "group" : undefined });
    for (const item of items) {
      const hasChildren = item.items?.length > 0;
      const li = h("li", { role: "treeitem" });
      const toggle = h("button", { type: "button", class: "outline-toggle", "aria-label": "Vis/skjul", html: icon("chevron") });
      toggle.style.visibility = hasChildren ? "visible" : "hidden";
      const link = h("button", { type: "button", class: "outline-link", title: item.title }, item.title);
      link.addEventListener("click", () => {
        if (item.dest) void this.o.viewer.navigate(item.dest);
        else if (item.url) this.o.viewer.onOpenUrl(item.url);
      });
      li.append(h("div", { class: "outline-row" }, toggle, link));
      if (hasChildren) {
        const child = this.branch(item.items, depth + 1);
        // Første nivå vises utfoldet; dypere nivåer brettes sammen.
        const open = depth === 0 && items.length < 40;
        child.hidden = !open;
        li.classList.toggle("open", open);
        li.setAttribute("aria-expanded", String(open));
        toggle.addEventListener("click", () => {
          child.hidden = !child.hidden;
          li.classList.toggle("open", !child.hidden);
          li.setAttribute("aria-expanded", String(!child.hidden));
        });
        li.append(child);
      }
      ul.append(li);
    }
    return ul;
  }
}
