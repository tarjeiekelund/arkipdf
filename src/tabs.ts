// Fanelinja: én fane per åpent dokument. Klikk bytter, dra endrer rekkefølgen,
// midtre musetast eller krysset lukker, og høyreklikk gir en meny (lukk, eller
// åpne i nytt vindu).
import { hasUnsaved, unsavedReasons, type OpenDoc } from "./app";
import { isTauri, openInNewWindow } from "./platform";
import { rememberFile } from "./recent";
import { button, errorMessage, h, icon, showPopover, toast } from "./ui";

export interface TabBarOptions {
  /** Fanene, i rekkefølge (lista endres når fanene dras). */
  tabs: OpenDoc[];
  current(): OpenDoc | null;
  /** «Sorter sider» er åpen: fanene kan ikke byttes eller lukkes. */
  locked(): boolean;
  /** Siden som vises i fanen som er åpen (for et nytt vindu). */
  currentPage(): number;
  activate(tab: OpenDoc): void;
  close(tab: OpenDoc): Promise<void>;
  openDialog(): void;
}

export class TabBar {
  readonly el: HTMLDivElement;
  /** Fanen som dras: der pekeren og fanen var da draingen startet. */
  private drag: { tab: OpenDoc; pointer: number; startX: number; startLeft: number; moved: boolean } | null = null;
  private key = "";

  constructor(private readonly o: TabBarOptions) {
    this.el = h("div", { class: "tabbar", role: "tablist", "aria-label": "Åpne dokumenter" });
    this.el.addEventListener("pointermove", (e) => this.moveDrag(e));
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) this.el.addEventListener(ev, () => this.endDrag());
  }

  private tabEls(): HTMLElement[] {
    return Array.from(this.el.querySelectorAll<HTMLElement>(".doc-tab"));
  }

  private startDrag(tab: OpenDoc, el: HTMLElement, e: PointerEvent): void {
    if (this.o.locked()) return;
    this.drag = { tab, pointer: e.pointerId, startX: e.clientX, startLeft: el.offsetLeft, moved: false };
    // Fanelinja (som ikke tegnes på nytt) holder på pekeren, også utenfor vinduet.
    this.el.setPointerCapture(e.pointerId);
  }

  /** Fanen følger pekeren og bytter plass med naboen når den passerer midten av den. */
  private moveDrag(e: PointerEvent): void {
    const d = this.drag;
    const tabs = this.o.tabs;
    if (!d || e.pointerId !== d.pointer || !tabs.includes(d.tab)) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 5) return;
    d.moved = true;
    for (;;) {
      const els = this.tabEls();
      const i = tabs.indexOf(d.tab);
      const el = els[i];
      el.classList.add("dragging");
      const center = d.startLeft + dx + el.offsetWidth / 2;
      const next = els[i + 1];
      const prev = els[i - 1];
      const to = next && center > next.offsetLeft + next.offsetWidth / 2 ? i + 1 : prev && center < prev.offsetLeft + prev.offsetWidth / 2 ? i - 1 : i;
      if (to === i) {
        el.style.transform = `translateX(${d.startLeft + dx - el.offsetLeft}px)`;
        return;
      }
      if (to > i) next.after(el);
      else prev.before(el);
      tabs.splice(i, 1);
      tabs.splice(to, 0, d.tab);
    }
  }

  private endDrag(): void {
    const moved = this.drag?.moved;
    this.drag = null;
    if (!moved) return;
    this.key = "";
    this.render();
  }

  /** Høyreklikk på en fane. */
  private openMenu(tab: OpenDoc, x: number, y: number): void {
    if (this.o.locked()) return;
    const item = (label: string, action: () => void, disabled = false) => {
      const b = h("button", { type: "button", class: "popover-item", disabled }, label);
      b.addEventListener("click", () => {
        close();
        action();
      });
      return b;
    };
    const canMove = isTauri && this.o.tabs.length > 1;
    const blocked = hasUnsaved(tab);
    const menu = h(
      "div",
      { class: "popover", role: "menu" },
      canMove ? item("Åpne i nytt vindu", () => void this.moveToNewWindow(tab), blocked) : null,
      canMove && blocked ? h("div", { class: "popover-note muted" }, "Lagre fanen først (Ctrl+S) for å åpne den i et nytt vindu.") : null,
      item("Lukk fane", () => void this.o.close(tab)),
    );
    const close = showPopover(menu);
    // Ved pekeren, men innenfor vinduet.
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  }

  /** Flytter en fane til et nytt vindu. Bare når alt i fanen er lagret, så ingenting går tapt. */
  private async moveToNewWindow(tab: OpenDoc): Promise<void> {
    if (this.o.locked() || hasUnsaved(tab) || !this.o.tabs.includes(tab)) return;
    // Det nye vinduet åpner fila på siden som er husket.
    rememberFile(tab.path, tab.name, tab === this.o.current() ? this.o.currentPage() : tab.view.page);
    try {
      await openInNewWindow([tab.path]);
    } catch (e) {
      toast(`Kunne ikke åpne et nytt vindu: ${errorMessage(e)}`, "error");
      return;
    }
    await this.o.close(tab);
  }

  /** Tegner fanelinja på nytt når noe i den er endret. */
  render(): void {
    if (this.drag?.moved) return;
    const { tabs } = this.o;
    const current = this.o.current();
    const locked = this.o.locked();
    const key = [locked ? 1 : 0, current ? tabs.indexOf(current) : -1, ...tabs.map((t) => `${t.name}|${t.path}|${unsavedReasons(t).join()}`)].join("/");
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = tabs.length === 0;
    this.el.classList.toggle("locked", locked);
    this.el.replaceChildren(
      ...tabs.map((t) => {
        const reasons = unsavedReasons(t);
        const tip = `${t.unsaved ? t.name : t.path}${reasons.length ? `\nIkke lagret: ${reasons.join(" og ")}` : ""}`;
        const close = h("span", { class: "tab-close", role: "button", "aria-label": `Lukk ${t.name}`, title: "Lukk (Ctrl+W)", html: icon("close") });
        const el = h(
          "div",
          { class: `doc-tab${t === current ? " active" : ""}${reasons.length ? " dirty" : ""}`, role: "tab", "aria-selected": String(t === current), title: tip },
          h("span", { class: "doc-tab-name" }, t.name),
          h("span", { class: "doc-tab-dot" }),
          close,
        );
        el.addEventListener("pointerdown", (e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest(".tab-close")) return;
          this.startDrag(t, el, e);
          this.o.activate(t);
        });
        el.addEventListener("mousedown", (e) => {
          if (e.button === 1) e.preventDefault();
        });
        el.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          this.openMenu(t, e.clientX, e.clientY);
        });
        el.addEventListener("auxclick", (e) => {
          if (e.button === 1) void this.o.close(t);
        });
        close.addEventListener("click", () => void this.o.close(t));
        return el;
      }),
      button("", "plus", () => this.o.openDialog(), { title: "Åpne PDF i ny fane (Ctrl+O)", className: "ghost tab-new" }),
    );
    this.el.querySelector(".doc-tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
