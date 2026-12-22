// Hurtigtaster for hele vinduet. Verktøyene (Mål, Merk, Rediger, Sladd) og
// «Sorter sider» får tastene først når de er åpne.
import type { Mode, OpenDoc } from "./app";
import type { Markup } from "./markup";
import type { Organizer } from "./organize";
import { isTauri } from "./platform";
import type { Search } from "./search";
import type { Sidebar } from "./sidebar";
import type { ModeName } from "./toolbar";
import { CSS_UNITS, type Tool, type Viewer, type ZoomMode } from "./viewer";

export interface KeyContext {
  viewer: Viewer;
  search: Search;
  sidebar: Sidebar;
  markup: Markup;
  pageInput: HTMLInputElement;
  current(): OpenDoc | null;
  organizer(): Organizer | null;
  presenting(): boolean;
  activeMode(): Mode | undefined;
  open(): void;
  merge(): void;
  present(): void;
  print(): void;
  closeTab(tab: OpenDoc): void;
  cycleTab(dir: number): void;
  save(saveAs: boolean): void;
  undoPages(): void;
  deletePages(): void;
  organize(): void;
  exportPages(): void;
  toggleSidebar(): void;
  setZoom(mode: ZoomMode): void;
  toggleMode(mode: ModeName): void;
  setTool(tool: Tool): void;
  refresh(): void;
}

const scrollKeys: Record<string, number> = { PageDown: 1, PageUp: -1, ArrowDown: 1, ArrowUp: -1 };

const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

/**
 * Nettleserdelen i Windows har egne taster. Ctrl+R og F5 laster programmet på nytt, og
 * da er alt som ikke er lagret borte; de andre åpner nettleserens egne vinduer.
 */
function browserKey(e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) return ["r", "p", "f", "g", "j", "u", "h", "n", "t", "o", "s"].includes(k) && !(e.altKey && k.length === 1);
  return ["f3", "f5", "f7", "browserback", "browserforward", "browserrefresh"].includes(k) || (e.altKey && (k === "arrowleft" || k === "arrowright"));
}

export function installKeyboard(c: KeyContext): void {
  const { viewer, search, sidebar, markup, pageInput } = c;
  window.addEventListener("keydown", (e) => {
    const current = c.current();
    const organizer = c.organizer();
    if (browserKey(e)) e.preventDefault();
    if (c.presenting() || document.querySelector(".backdrop")) return;
    if (organizer) {
      if (organizer.handleKey(e)) e.preventDefault();
      return;
    }
    // Sidepanelet: Delete sletter valgte sider, Ctrl+Z angrer sideendringer.
    const ctrlKey = e.ctrlKey || e.metaKey;
    if (current && sidebar.list.contains(document.activeElement)) {
      if (e.key === "Delete" && sidebar.selected.size) {
        e.preventDefault();
        return c.deletePages();
      }
      if (ctrlKey && e.key.toLowerCase() === "z" && current.pageHistory.length) {
        e.preventDefault();
        return c.undoPages();
      }
    }
    // Verktøyet som er åpent, har egne taster (verktøyvalg, Enter, Esc, Delete, Ctrl+Z …).
    const mode = c.activeMode();
    if (mode && current && !typing(e.target) && mode.handleKey(e)) {
      e.preventDefault();
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    let handled = true;
    if (ctrl && k === "o") c.open();
    else if (ctrl && k === "m") c.merge();
    else if ((ctrl && k === "l") || e.key === "F5") c.present();
    // Ctrl+P fanges alltid, ellers ville nettleserdelen skrevet ut selve programvinduet.
    else if (ctrl && k === "p") c.print();
    else if (!current) handled = false;
    else if (ctrl && k === "w") c.closeTab(current);
    else if (ctrl && (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp")) c.cycleTab(e.key === "PageUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1);
    else if (ctrl && k === "s") c.save(e.shiftKey);
    // I et skjemafelt angrer Ctrl+Z skrivingen, ikke sideendringer.
    // Markeringer laget etter siste sideendring (f.eks. gulmerking fra knappene ved teksten) angres først.
    else if (ctrl && k === "z" && !typing(e.target) && markup.undoLast()) c.refresh();
    else if (ctrl && k === "z" && !typing(e.target) && current.pageHistory.length) c.undoPages();
    else if (ctrl && k === "f") search.open();
    else if (e.key === "F3") search.step(e.shiftKey ? -1 : 1);
    else if (e.key === "Escape" && search.isOpen) search.close();
    else if (ctrl && k === "k") c.organize();
    else if (ctrl && k === "e") c.exportPages();
    else if (ctrl && k === "b") c.toggleSidebar();
    else if (ctrl && k === "g") pageInput.focus();
    else if (ctrl && (k === "+" || k === "=" || e.code === "NumpadAdd")) viewer.zoomIn();
    else if (ctrl && (k === "-" || e.code === "NumpadSubtract")) viewer.zoomOut();
    else if (ctrl && k === "0") c.setZoom("auto");
    else if (ctrl && k === "3") c.setZoom("width");
    else if (ctrl && k === "1") c.setZoom(CSS_UNITS);
    else if (ctrl && k === "2") c.setZoom("page");
    else if (typing(e.target) || ctrl || e.altKey) handled = false;
    else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) viewer.handleSpace(e);
    else if (e.key === "Home") viewer.goToPage(0);
    else if (e.key === "End") viewer.goToPage(viewer.pageCount - 1);
    // Etter et klikk på en knapp eller en miniatyr er fokus der, men tastene gjelder fortsatt dokumentet.
    else if (scrollKeys[e.key] && !viewer.el.contains(document.activeElement)) viewer.el.scrollBy({ top: scrollKeys[e.key] * (e.key.startsWith("Page") ? viewer.el.clientHeight * 0.9 : 40) });
    // Piltaster blar side, men ruller sidelengs når tegningen er bredere enn vinduet.
    else if (e.key === "ArrowRight" && !scrollsSideways()) viewer.goToPage(viewer.current + 1);
    else if (e.key === "ArrowLeft" && !scrollsSideways()) viewer.goToPage(viewer.current - 1);
    else if (k === "m") c.toggleMode("measure");
    else if (k === "k") c.toggleMode("markup");
    else if (k === "e") c.toggleMode("textEdit");
    else if (k === "h") c.setTool("hand");
    else if (k === "v") c.setTool("select");
    else if (e.key === "r") viewer.rotate(90);
    else if (e.key === "R") viewer.rotate(-90);
    else handled = false;
    if (handled) e.preventDefault();
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === " " && c.current() && !c.organizer() && !c.presenting()) viewer.handleSpace(e);
  });

  function scrollsSideways(): boolean {
    return viewer.el.scrollWidth > viewer.el.clientWidth + 1;
  }

  // Hindre nettleserens egen kontekstmeny og utskriftsdialog i appen.
  if (isTauri) {
    window.addEventListener("contextmenu", (e) => {
      if (!typing(e.target) && !window.getSelection()?.toString()) e.preventDefault();
    });
  }
}

