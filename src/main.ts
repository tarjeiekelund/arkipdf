import "@fontsource-variable/hanken-grotesk";
import "./styles.css";
import { IMAGE_FILE, imagesToPdf, isSigned, rearrangePages, type PageItem } from "./edit";
import { fontFiles } from "./fonts";
import { normalizeImage } from "./images";
import { openExportDialog, type ExportFormat } from "./export";
import { copyMarkupDoc, Markup, reorderMarkupDoc } from "./markup";
import { copyMeasureDoc, Measure, reorderMeasureDoc } from "./measure";
import { addToMerge, gatherMerge, openMergeDialog } from "./merge";
import { Organizer } from "./organize";
import { loadPdf, pdfjs, ThumbCache, type PDFDocumentProxy } from "./pdf";
import {
  baseName,
  confirmDialog,
  fileStamp,
  isTauri,
  listScreens,
  onCloseRequested,
  onFilesDropped,
  convertOffice,
  pickOffice,
  OFFICE_FILE,
  onLaunchFiles,
  onWindowFocus,
  openFile,
  readSystemFont,
  openUrl,
  pickDocuments,
  setTitle,
  startupFiles,
} from "./platform";
import { Presentation } from "./present";
import { openPrintDialog } from "./print";
import { openShrinkDialog } from "./shrink";
import { checkForUpdates } from "./update";
import { Redactor } from "./redact";
import { Search } from "./search";
import { TextEditor } from "./textedit";
import { loadForRuns, replaceLine, textRuns, type TextLine } from "./textedit-pdf";
import { busy, button, errorMessage, fitBar, h, keepOnOneRow, modal, showPopover, toast } from "./ui";
import { Toolbar, type ModeName } from "./toolbar";
import { store } from "./store";
import { Sidebar } from "./sidebar";
import { TabBar } from "./tabs";
import { installKeyboard } from "./keyboard";
import { closeReasons, hasUnsaved, setReviewPending, setUnlockedAreas, type App, type Mode, type OpenDoc, type OpenOptions } from "./app";
import { applyRedaction, initRedactionFlow, markRedactionForReview } from "./redaction-flow";
import { bakeForms, initSaving, saveAnnotations, saveDoc, saveFlattened, unsavedBar, updateDocBar, withPending } from "./saving";
import { forgetFile, recentFiles, rememberFile, rememberPage, rememberThumb, startPage } from "./recent";
import { Viewer, type Tool, type ZoomMode } from "./viewer";

/** Fanene, i rekkefølge; `current` er den som vises. */
const tabs: OpenDoc[] = [];
let current: OpenDoc | null = null;
let organizer: Organizer | null = null;
let presentation: Presentation | null = null;


// ---------- Oppsett av grensesnittet ----------

const viewer = new Viewer();
const search = new Search(viewer);
const measure = new Measure(viewer);
const markup = new Markup(viewer);
const textEdit = new TextEditor(viewer);
const redactor = new Redactor(viewer);


const modes: Mode[] = [measure, markup, textEdit, redactor];

/** Hovedprogrammet slik delene (lagring, sladding, faner, tastatur) ser det. */
const app: App = {
  viewer,
  measure,
  markup,
  redactor,
  get current() {
    return current;
  },
  openPath: (path, opts) => openPath(path, opts),
  closeTab: (tab) => closeTab(tab),
  tabFor: (path) => tabs.find((t) => !t.unsaved && samePath(t.path, path)),
  replaceContent: (tab, bytes, order, focus) => replaceContent(tab, bytes, order, focus),
  showCurrent: () => showCurrent(),
  updateTitle: () => updateTitle(),
  refresh: () => refresh(),
};
initSaving(app);
initRedactionFlow(app);
const root = document.getElementById("app")!;

const pageInput = h("input", { type: "text", class: "page-input", inputmode: "numeric", "aria-label": "Sidenummer", title: "Gå til side (Ctrl+G)" });
for (const m of modes) keepOnOneRow(m.bar);
measure.onChange = () => refresh();
markup.onChange = () => refresh();
textEdit.onChange = () => refresh();
redactor.onChange = () => refresh();
redactor.onApply = (areas) => applyRedaction(areas);
redactor.onMarkForReview = (areas) => markRedactionForReview(areas);
setReviewPending((t) => !!redactor.reviewChanges(t.doc));
setUnlockedAreas((t) => redactor.unlockedFor(t.doc));
redactor.onMarks = (doc, areas) => {
  if (current?.doc === doc) sidebar.showMarks(areas);
};
redactor.onFileMarksHidden = (doc) => {
  const tab = tabs.find((t) => t.doc === doc);
  if (!tab) return;
  tab.thumbs.reset();
  if (tab === current) sidebar.reloadImages();
};
redactor.onMarksInFile = (doc, n) => {
  if (current?.doc !== doc) return;
  toast(`Dokumentet har forslag til sladding (${n} ${n === 1 ? "område" : "områder"}) som ikke er låst. Åpne «Sladd» for å se over og låse sladdingen.`);
};
textEdit.onEdit = (line, text) => applyTextEdit(line, text);
// Tekstkommandoene leses med pdf-lib fra fanens bytes (én gang per versjon av dokumentet).
let runsDoc: { bytes: Uint8Array; doc: ReturnType<typeof loadForRuns> } | null = null;
textEdit.runsFor = async (page) => {
  const tab = current;
  if (!tab) return [];
  if (runsDoc?.bytes !== tab.bytes) runsDoc = { bytes: tab.bytes, doc: loadForRuns(tab.bytes) };
  return textRuns(await runsDoc.doc, page);
};
measure.onSave = () => saveAnnotations();
markup.onSave = () => saveAnnotations();
markup.onSaveLocked = () => saveFlattened();

/** Måling, markering og tekstredigering er hver sin modus; bare én er på om gangen. */
function toggleMeasure(): void {
  closeModes(measure);
  measure.toggle();
  if (measure.active) void warnProtected();
}

function toggleMarkup(): void {
  closeModes(markup);
  markup.toggle();
  if (markup.active) void warnProtected();
}

function toggleTextEdit(): void {
  closeModes(textEdit);
  textEdit.toggle();
  if (textEdit.active) void warnProtected();
}

function toggleRedact(): void {
  closeModes(redactor);
  redactor.toggle();
  if (redactor.active) void warnProtected();
}


/** Dokumenter det er sagt fra om (se `warnProtected`). */
const warnedProtected = new WeakSet<PDFDocumentProxy>();
/** En kryptert PDF kan ikke skrives med endringer. Si fra når et verktøy åpnes, ikke først når det lagres. */
async function warnProtected(): Promise<void> {
  const doc = current?.doc;
  if (!doc || warnedProtected.has(doc) || !(await doc.getPermissions().catch(() => null))) return;
  warnedProtected.add(doc);
  if (current?.doc === doc) toast("Denne PDF-en er passordbeskyttet eller låst for endring. Du kan måle og merke i den, men det kan ikke lagres i fila.", "error");
}

/** Lukker de andre verktøyene (bare ett er på om gangen). */
function closeModes(keep?: Mode): void {
  for (const m of modes) if (m !== keep) m.close();
}

/** Finner Windows-fonten for en font i PDF-en (se fonts.ts). */
async function loadSystemFont(name: string): Promise<Uint8Array | null> {
  for (const file of fontFiles(name)) {
    const bytes = await readSystemFont(file);
    if (bytes) return bytes;
  }
  return null;
}

/** Bytter ut en tekstlinje i dokumentet (i minnet, som sideendringer: Ctrl+Z angrer). */
async function applyTextEdit(line: TextLine, text: string): Promise<void> {
  const tab = current;
  if (!tab) return;
  const b = busy("Endrer teksten…");
  try {
    await bakeForms(tab);
    const r = await replaceLine(tab.bytes, line, text, loadSystemFont);
    if (current !== tab) return;
    await replaceContent(tab, r.bytes, Array.from({ length: tab.doc.numPages }, (_, i) => i), viewer.current);
    showCurrent();
    const parts = [text ? "Teksten er endret." : "Teksten er slettet."];
    if (!r.removed) parts.push("Den gamle teksten kunne ikke fjernes fra fila og er dekket over med hvitt.");
    else if (text && r.originalFont && r.font !== r.originalFont) parts.push(`Fonten «${r.originalFont}» finnes ikke på PC-en, så den nye teksten er skrevet med ${r.font}.`);
    parts.push("Ctrl+Z angrer.");
    toast(parts.join(" "), r.removed ? "success" : "info");
  } catch (e) {
    toast(`Kunne ikke endre teksten: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}



const toolbar = new Toolbar(
  {
    open: () => void openDialog(),
    merge: () => startMerge(),
    organize: () => startOrganize(),
    exportPages: () => void startExport(),
    print: () => void startPrint(),
    shrink: () => void startShrink(),
    toggleMode: (m) => ({ measure: toggleMeasure, markup: toggleMarkup, textEdit: toggleTextEdit, redact: toggleRedact })[m](),
    search: () => search.open(),
    toggleSidebar: () => toggleSidebar(),
    zoomIn: () => viewer.zoomIn(),
    zoomOut: () => viewer.zoomOut(),
    setZoom: (m) => setZoom(m),
    rotate: () => viewer.rotate(90),
    setTool: (t) => setTool(t),
    present: () => void startPresentation(),
    screenMenu: (anchor) => void openScreenMenu(anchor),
  },
  pageInput,
);

const tabBar = new TabBar({
  tabs,
  current: () => current,
  locked: () => !!organizer,
  currentPage: () => viewer.current,
  activate: (tab) => activate(tab),
  close: (tab) => closeTab(tab),
  openDialog: () => void openDialog(),
});
const sidebar = new Sidebar({
  viewer,
  canDrag: () => !!current && !organizer,
  changePages: (items, focus, select) => changePages(items, focus, select),
  openMenu: (x, y) => openThumbMenu(x, y),
  onChange: () => refresh(),
});
const content = h("section", { class: "content" });
const dropOverlay = h("div", { class: "drop-overlay" }, h("div", {}, "Slipp PDF, bilde eller Office-fil her"));
root.append(tabBar.el, toolbar.el, h("main", {}, sidebar.el, content), dropOverlay);

// ---------- Oppdatering av tilstand ----------

function toggleSidebar(): void {
  sidebar.toggle();
  refresh();
}

function setTool(t: Tool): void {
  viewer.tool = t;
  store.set("tool", t);
  refresh();
}
viewer.tool = store.get("tool") === "hand" ? "hand" : "select";

function setZoom(mode: ZoomMode): void {
  viewer.setZoom(mode);
  store.set("zoom", typeof mode === "string" ? mode : "auto");
}

function refresh(): void {
  const hasDoc = !!current;
  const active: ModeName | null = measure.active ? "measure" : markup.active ? "markup" : textEdit.active ? "textEdit" : redactor.active ? "redact" : null;
  toolbar.pageCount = viewer.pageCount;
  toolbar.update({ hasDoc, busy: !!organizer, active, tool: viewer.tool, sidebarVisible: sidebar.visible, zoomPercent: viewer.zoomPercent });
  sidebar.update(hasDoc, !!organizer);
  updateDocBar();
  for (const m of modes) fitBar(m.bar);
  tabBar.render();
  if (hasDoc) {
    if (document.activeElement !== pageInput) pageInput.value = String(viewer.current + 1);
  } else pageInput.value = "";
}

viewer.onChange = () => {
  refresh();
  if (current) rememberPage(current.path, viewer.current);
  measure.pageChanged();
};
viewer.onOpenUrl = (url) => {
  void confirmDialog(`Åpne lenken i nettleseren?\n\n${url}`).then((ok) => {
    if (ok) void openUrl(url);
  });
};

pageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const n = parseInt(pageInput.value, 10);
    if (!Number.isNaN(n)) viewer.goToPage(n - 1);
    viewer.el.focus();
  } else if (e.key === "Escape") {
    pageInput.value = String(viewer.current + 1);
    viewer.el.focus();
  }
});
pageInput.addEventListener("focus", () => pageInput.select());
pageInput.addEventListener("blur", () => refresh());

// ---------- Åpne dokumenter ----------

async function askPassword(name: string, wrong: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const input = h("input", { type: "password", "aria-label": "Passord" });
    const ok = () => {
      result = input.value;
      close();
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && ok());
    const body = h("div", { class: "form" }, h("p", {}, wrong ? "Feil passord. Prøv igjen:" : `«${name}» er passordbeskyttet.`), h("label", { class: "field" }, h("span", {}, "Passord"), input));
    const close = modal("Passord", body, [button("Avbryt", null, () => close()), button("Åpne", null, ok, { primary: true })], () => resolve(result));
  });
}

async function loadWithPassword(bytes: Uint8Array, name: string): Promise<PDFDocumentProxy | null> {
  let password: string | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      return await loadPdf(bytes, password);
    } catch (e) {
      if (!(e instanceof pdfjs.PasswordException)) throw e;
      const p = await askPassword(name, attempt > 0);
      if (p === null) return null;
      password = p;
    }
  }
}

/** Før vinduet lukkes: spør hvis noen faner har noe som ikke er lagret. */
async function confirmQuit(): Promise<boolean> {
  const names = tabs.filter((t) => closeReasons(t).length).map((t) => `• ${t.name}: ${closeReasons(t).join(" og ")}`);
  if (organizer?.dirty && current && !hasUnsaved(current)) names.push(`• ${current.name} (siderekkefølge)`);
  if (!names.length) return true;
  return confirmDialog(`Dette er ikke lagret:\n\n${names.join("\n")}\n\nLukke ArkiPDF likevel?`);
}

async function openDialog(): Promise<void> {
  await openPaths(await pickDocuments(true));
}

/** Åpner flere filer, hver i sin fane (én om gangen, så den siste vises til slutt). Bilder blir PDF-er. */
async function openPaths(paths: string[]): Promise<void> {
  // Flere filer valgt i Utforsker kommer hver for seg; de venter på tur.
  const run = opening.then(async () => {
    for (const p of paths) await (IMAGE_FILE.test(p) ? openImage(p) : OFFICE_FILE.test(p) ? openOffice(p) : openPath(p));
  });
  opening = run.catch(() => {});
  await run;
}
let opening: Promise<void> = Promise.resolve();

/** «Office til PDF…» på startsiden. */
async function openOfficeDialog(): Promise<void> {
  try {
    await openPaths(await pickOffice());
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

/** Gjør et Word-, Excel- eller PowerPoint-dokument om til PDF (med Office på PC-en) og åpner resultatet. */
async function openOffice(path: string): Promise<void> {
  const b = busy(`Gjør ${baseName(path)} om til PDF med Office…`);
  try {
    const pdf = await convertOffice(path);
    b.done();
    await openPath(path.replace(OFFICE_FILE, ".pdf"), { page: 0, bytes: pdf, unsaved: true });
  } catch (e) {
    toast(`Kunne ikke gjøre ${baseName(path)} om til PDF: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

/** Gjør et bilde om til en PDF og åpner den som et nytt, ulagret dokument ved siden av bildet. */
async function openImage(path: string): Promise<void> {
  const b = busy(`Gjør ${baseName(path)} om til PDF…`);
  try {
    const name = baseName(path);
    const pdf = await imagesToPdf([{ name, bytes: (await openFile(path)).bytes }], normalizeImage);
    b.done();
    await openPath(path.replace(IMAGE_FILE, ".pdf"), { page: 0, bytes: pdf, unsaved: true });
  } catch (e) {
    toast(`Kunne ikke gjøre ${baseName(path)} om til PDF: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

const samePath = (a: string, b: string) => (isTauri ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Åpner en PDF i en ny fane, eller går til fanen hvis fila allerede er åpen. */
async function openPath(path: string, opts: OpenOptions = {}): Promise<void> {
  const { page: startPage, bytes: preloaded, unsaved = false, replace = false } = opts;
  if (!replace && !unsaved) {
    const open = app.tabFor(path);
    if (open) {
      activate(open);
      await checkDisk();
      if (startPage !== undefined) viewer.goToPage(startPage);
      return;
    }
  }
  if (organizer?.dirty && !(await confirmDialog(`Du har endringer i siderekkefølgen som ikke er tatt i bruk. Forkaste dem og åpne ${baseName(path)}?`))) return;
  closeOrganizer();
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), `Åpner ${baseName(path)}…`);
  content.replaceChildren(loading);
  try {
    const stamp = unsaved ? null : await fileStamp(path);
    const file = preloaded ? { path, name: baseName(path), bytes: preloaded } : await openFile(path);
    const doc = await loadWithPassword(file.bytes, file.name);
    if (!doc) {
      showCurrent();
      return;
    }
    const remembered = unsaved ? 0 : (recentFiles().find((r) => r.path === path)?.page ?? 0);
    const page = Math.min(startPage ?? remembered, doc.numPages - 1);
    const old = replace ? current : null;
    // En ny versjon av samme dokument beholder zoom og rotasjon; en ny fil får standard zoom.
    const z = store.get("zoom");
    const view = old ? { page, zoom: viewer.zoomMode, rotation: viewer.rotation } : { page, zoom: (z === "width" || z === "page" ? z : "auto") as ZoomMode, rotation: 0 };
    const tab: OpenDoc = { ...file, doc, thumbs: new ThumbCache(doc, 320), unsaved, view, measure: null, markup: null, formsDirty: false, signed: !unsaved && isSigned(file.bytes), modified: false, stamp, pageHistory: [] };
    if (old && tabs.includes(old)) {
      tabs[tabs.indexOf(old)] = tab;
      old.thumbs.dispose();
      void old.doc.loadingTask.destroy();
    } else {
      tabs.push(tab);
      leaveCurrent();
    }
    current = tab;
    watchForms(tab);
    if (!unsaved) {
      rememberFile(path, file.name, page);
      void rememberThumb(path, tab.thumbs);
    }
    await updateTitle();
    showCurrent();
  } catch (e) {
    toast(`Kunne ikke åpne ${baseName(path)}: ${errorMessage(e)}`, "error");
    if (!preloaded) forgetFile(path);
    showCurrent();
  }
}

/** Husker hvor man var i fanen som vises, og frigjør miniatyrene før en annen fane vises. */
function leaveCurrent(): void {
  if (!current) return;
  sidebar.clearSelection();
  if (viewer.document === current.doc) current.view = { page: viewer.current, zoom: viewer.zoomMode, rotation: viewer.rotation };
  current.thumbs.dispose();
  // Feiler hvis en side fortsatt tegnes; da ryddes den neste gang.
  current.doc.cleanup().catch(() => {});
}

let checking = false;
/** Fila som er endret på disken mens fanen har noe ulagret, og som det er sagt fra om. */
let warned = "";
/**
 * Er fila skrevet på nytt av et annet program (f.eks. en tegning som er eksportert igjen),
 * lastes den nye utgaven inn. Har fanen noe som ikke er lagret, sies det bare fra.
 */
async function checkDisk(): Promise<void> {
  const tab = current;
  const idle = () => current === tab && !organizer && !presentation?.active && !document.querySelector(".backdrop");
  if (checking || !tab?.stamp || tab.unsaved || !idle()) return;
  checking = true;
  try {
    let stamp = await fileStamp(tab.path);
    if (!stamp || stamp === tab.stamp) return;
    // Vent til programmet er ferdig med å skrive den.
    for (let i = 0; ; i++) {
      await new Promise((r) => setTimeout(r, 400));
      const now = await fileStamp(tab.path);
      if (now === stamp) break;
      if (!now || i > 10) return;
      stamp = now;
    }
    if (!idle() || stamp === tab.stamp) return;
    if (closeReasons(tab).length) {
      if (warned === stamp) return;
      warned = stamp;
      toast(`«${tab.name}» er endret av et annet program. Du har endringer her som ikke er lagret, så den nye utgaven er ikke lastet inn. «Forkast» henter den.`, "info");
      return;
    }
    const { bytes } = await openFile(tab.path);
    // Halvferdig eller ødelagt: behold den som vises. (En kryptert fil spør om passordet igjen.)
    const test = await loadPdf(bytes).catch((e) => e);
    if (test instanceof Error && !(test instanceof pdfjs.PasswordException)) return;
    if (!(test instanceof Error)) void test.loadingTask.destroy();
    if (!idle() || closeReasons(tab).length) return;
    const mode = modes.find((m) => m.active);
    // Ingen kan bytte fane mens den nye utgaven settes inn.
    const b = busy(`Laster inn ny utgave av ${tab.name}…`);
    await openPath(tab.path, { page: viewer.current, bytes, replace: true }).finally(b.done);
    if (mode && !mode.active) ({ measure: toggleMeasure, markup: toggleMarkup, textEdit: toggleTextEdit, redact: toggleRedact })[mode === measure ? "measure" : mode === markup ? "markup" : mode === textEdit ? "textEdit" : "redact"]();
    toast(`«${tab.name}» er endret av et annet program. Den nye utgaven er lastet inn.`, "info");
  } catch {
    /* Ikke tilgjengelig nå (f.eks. nettverk): behold den som vises. */
  } finally {
    checking = false;
  }
}

/** Viser en annen fane. */
function activate(tab: OpenDoc): void {
  if (tab === current || organizer || presentation?.active) return;
  leaveCurrent();
  current = tab;
  void updateTitle();
  showCurrent();
  void checkDisk();
}

/** Lukker en fane (spør først hvis noe ikke er lagret). */
async function closeTab(tab: OpenDoc): Promise<void> {
  if (organizer) return;
  const lost = closeReasons(tab);
  if (lost.length && !(await confirmDialog(`Dette er ikke lagret i «${tab.name}»:\n\n${lost.map((r) => `• ${r}`).join("\n")}\n\nLukke uten å lagre?\n\n(Velg «Nei» og trykk Ctrl+S for å lagre.)`))) return;
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  if (tab === current) {
    current = tabs[Math.min(i, tabs.length - 1)] ?? null;
    if (!current) {
      measure.close();
      measure.setDocument(null, null);
      markup.close();
      markup.setDocument(null);
      textEdit.close();
      textEdit.setDocument(null);
      redactor.close();
      redactor.setDocument(null);
      search.setDocument(null);
      void viewer.setDocument(null);
    }
    void updateTitle();
    showCurrent();
  } else refresh();
  tab.thumbs.dispose();
  void tab.doc.loadingTask.destroy();
}

/** Neste (1) eller forrige (-1) fane, med omløp. */
function cycleTab(dir: number): void {
  if (!current || tabs.length < 2) return;
  activate(tabs[(tabs.indexOf(current) + dir + tabs.length) % tabs.length]);
}

function updateTitle(): Promise<void> {
  if (!current) return setTitle("ArkiPDF");
  return setTitle(`${current.name}${current.unsaved ? " (ikke lagret)" : current.modified ? " (endret)" : ""} – ArkiPDF`);
}

/** Viser fanen som er valgt (eller startsiden) i innholdsfeltet. */
function showCurrent(): void {
  if (!current) {
    content.replaceChildren(startPage(() => void openDialog(), () => void openOfficeDialog(), (path) => void openPath(path)));
    refresh();
    return;
  }
  content.replaceChildren(unsavedBar, measure.bar, markup.bar, textEdit.bar, redactor.bar, viewer.el, search.el, measure.panel, markup.panel);
  if (viewer.document !== current.doc) {
    const tab = current;
    search.setDocument(tab.doc);
    // Mål følger fanen: første gang leses de fra fila, siden brukes de som de var.
    if (tab.measure) measure.useDocument(tab.measure);
    else {
      measure.close();
      measure.setDocument(tab.bytes, tab.doc);
      tab.measure = measure.state;
    }
    textEdit.setDocument(tab.doc);
    redactor.setDocument(tab.doc, tab.bytes);
    if (tab.markup) markup.useDocument(tab.markup);
    else {
      markup.close();
      markup.setDocument(tab.bytes);
      tab.markup = markup.state;
    }
    viewer.setZoom(tab.view.zoom, null);
    void viewer.setDocument(tab.doc, tab.view.page, tab.view.rotation).then(() => viewer.el.focus());
    sidebar.build(tab.doc, tab.thumbs);
    void sidebar.buildOutline(tab.doc);
  }
  refresh();
}

// ---------- Presentasjon ----------

async function startPresentation(): Promise<void> {
  if (!current || organizer) return;
  if (presentation?.active) return presentation.stop();
  // Mål og markeringer som ikke er lagret ennå, vises også.
  const { doc, temporary } = await withPending(current);
  presentation = new Presentation(doc, viewer.rotation);
  const shown = current;
  presentation.onExit = (page) => {
    // Åpnes en ny fil under presentasjonen, er det den som vises etterpå.
    if (current === shown) viewer.goToPage(page);
    viewer.el.focus();
    if (temporary) void doc.loadingTask.destroy();
  };
  // Husket skjerm (f.eks. projektoren) brukes hvis den fortsatt er tilkoblet.
  const wanted = store.get("presentScreen");
  const screens = wanted ? await listScreens().catch(() => []) : [];
  const screen = screens.find((x) => x.id === wanted) ? wanted : null;
  await presentation.start(viewer.current, screen);
}

/** Liten meny under pilen ved «Presenter»: velg hvilken skjerm det skal vises på. */
async function openScreenMenu(anchor: HTMLElement): Promise<void> {
  document.querySelector(".popover")?.remove();
  const screens = await listScreens().catch(() => []);
  const wanted = store.get("presentScreen");
  const chosen = screens.find((x) => x.id === wanted)?.id ?? null;
  const item = (label: string, id: string | null, active: boolean) => {
    const b = h("button", { type: "button", class: `popover-item${active ? " active" : ""}` }, label);
    b.addEventListener("click", () => {
      if (id) store.set("presentScreen", id);
      else store.set("presentScreen", "");
      close();
      void startPresentation();
    });
    return b;
  };
  const menu = h(
    "div",
    { class: "popover", role: "menu" },
    h("div", { class: "popover-title" }, "Presenter på"),
    item("Skjermen ArkiPDF står på", null, !chosen),
    ...screens.filter((x) => !x.current).map((x) => item(x.label, x.id, x.id === chosen)),
    screens.length <= 1 ? h("div", { class: "popover-note muted" }, isTauri ? "Bare én skjerm er tilkoblet. Koble til projektoren som «Utvid skjerm» (Windows+P) for å velge den her." : "Skjermvalg finnes i Windows-appen.") : null,
  );
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.right = `${window.innerWidth - r.right}px`;
  const close = showPopover(menu);
}

/** Viser en liten meny som lukkes ved klikk utenfor eller Esc. Gir tilbake funksjonen som lukker den. */

// ---------- Sorter sider ----------

function startOrganize(): void {
  if (!current || organizer) return;
  const doc = current;
  // «Bruk» endrer dokumentet i minnet og går tilbake til vanlig visning; det lagres som vanlig etterpå.
  organizer = new Organizer(doc.doc.numPages, doc.thumbs, {
    save: async (items) => {
      await changePages(items, 0);
    },
    saveAs: async (items) => {
      if (await changePages(items, 0)) await saveDoc(true);
    },
    close: async () => {
      if (organizer?.dirty && !(await confirmDialog("Du har endringer i siderekkefølgen som ikke er tatt i bruk. Forkaste dem?"))) return;
      closeOrganizer();
      showCurrent();
    },
  }, true);
  if (search.isOpen) search.close();
  closeModes();
  content.replaceChildren(organizer.el);
  refresh();
  (organizer.el.querySelector(".grid") as HTMLElement).focus();
}

// ---------- Endre sider (sidepanelet og «Sorter sider») ----------

/**
 * Ny siderekkefølge (eller slettede/roterte sider) for dokumentet som vises.
 * Endringen gjøres i minnet og lagres først når man lagrer; målene følger sidene.
 */
async function changePages(items: PageItem[], focus: number, select: number[] = []): Promise<boolean> {
  const tab = current;
  if (!tab) return false;
  const b = busy("Oppdaterer sidene…");
  try {
    await bakeForms(tab);
    const out = await rearrangePages(tab.bytes, items, tab.name);
    await replaceContent(tab, out, items.map((it) => it.src), focus);
    sidebar.select(select);
    organizer = null;
    showCurrent();
    return true;
  } catch (e) {
    toast(`Kunne ikke endre sidene: ${errorMessage(e)}`, "error");
    return false;
  } finally {
    b.done();
  }
}

/**
 * Gir fanen nytt innhold i minnet (kan angres med Ctrl+Z). `order` er den
 * opprinnelige indeksen til hver side i det nye dokumentet; målene følger med.
 */
async function replaceContent(tab: OpenDoc, bytes: Uint8Array, order: number[], focus: number): Promise<void> {
  const doc = await loadPdf(bytes);
  tab.pageHistory.push({ bytes: tab.bytes, measure: tab.measure ? copyMeasureDoc(tab.measure) : null, markup: tab.markup ? copyMarkupDoc(tab.markup) : null, redact: redactor.snapshot(tab.doc), modified: tab.modified });
  if (tab.pageHistory.length > 30) tab.pageHistory.shift();
  if (tab.measure) reorderMeasureDoc(tab.measure, order, doc);
  if (tab.markup) reorderMarkupDoc(tab.markup, order);
  redactor.restore(doc, redactor.snapshot(tab.doc), order);
  const old = swapDoc(tab, bytes, doc, focus);
  tab.modified = !tab.unsaved;
  void updateTitle();
  void old.loadingTask.destroy();
}

/** «Reduser filstørrelse»: resultatet vises før det lagres, som andre endringer. */
async function startShrink(): Promise<void> {
  const tab = current;
  if (!tab) return;
  await bakeForms(tab);
  openShrinkDialog(tab.bytes, tab.name, async (out) => {
    if (current !== tab) return;
    const n = tab.doc.numPages;
    await replaceContent(tab, out, Array.from({ length: n }, (_, i) => i), viewer.current);
    sidebar.clearSelection();
    showCurrent();
  });
}

/** Angrer siste sideendring. */
async function undoPages(): Promise<void> {
  const tab = current;
  const prev = tab?.pageHistory.pop();
  if (!tab || !prev) return;
  try {
    const doc = await loadPdf(prev.bytes);
    if (prev.measure) prev.measure.doc = doc;
    tab.measure = prev.measure;
    tab.markup = prev.markup;
    redactor.restore(doc, prev.redact);
    const old = swapDoc(tab, prev.bytes, doc, viewer.current);
    tab.modified = prev.modified;
    sidebar.clearSelection();
    showCurrent();
    void updateTitle();
    void old.loadingTask.destroy();
  } catch (e) {
    toast(`Kunne ikke angre: ${errorMessage(e)}`, "error");
  }
}

/** Bytter innholdet i en fane (siden visningen skal stå på, beholder zoom og rotasjon). Returnerer det gamle dokumentet. */
function swapDoc(tab: OpenDoc, bytes: Uint8Array, doc: PDFDocumentProxy, page: number): PDFDocumentProxy {
  const old = tab.doc;
  tab.view = viewer.document === old ? { page, zoom: viewer.zoomMode, rotation: viewer.rotation } : { ...tab.view, page };
  tab.thumbs.dispose();
  tab.thumbs = new ThumbCache(doc, 320);
  tab.bytes = bytes;
  tab.doc = doc;
  watchForms(tab);
  return old;
}

// ---------- Skjemautfylling ----------

/** Følger med på om skjemafeltene i fanens dokument blir fylt ut. */
function watchForms(tab: OpenDoc): void {
  // Typene til pdf.js sier null, men feltene er ment å settes.
  const storage = tab.doc.annotationStorage as unknown as { onSetModified: (() => void) | null; onResetModified: (() => void) | null };
  tab.formsDirty = false;
  storage.onSetModified = () => {
    tab.formsDirty = true;
    if (tab === current) void updateTitle();
    refresh();
  };
  // pdf.js nullstiller «endret» når den skriver dokumentet (også for utskrift og
  // låst kopi), men verdiene er ikke lagret i fila før vi selv lagrer den.
  storage.onResetModified = null;
}




/** Sletter sidene som er valgt i sidepanelet. */
function deleteSelectedPages(): void {
  if (!current || !sidebar.selected.size) return;
  const n = current.doc.numPages;
  if (sidebar.selected.size >= n) {
    toast("Dokumentet må ha minst én side.", "error");
    return;
  }
  const keep = Array.from({ length: n }, (_, i) => i).filter((i) => !sidebar.selected.has(i));
  const first = Math.min(...sidebar.selected);
  void changePages(
    keep.map((src) => ({ src, rot: 0 })),
    Math.min(first, keep.length - 1),
  );
}




function closeOrganizer(): void {
  organizer = null;
}

// ---------- Slå sammen og eksport ----------

function startMerge(): void {
  if (organizer) return;
  // Sammenslåingen leser fila fra disken.
  if (current && isTauri && !current.unsaved && hasUnsaved(current)) toast(`«${current.name}» har endringer som ikke er lagret. Det er den lagrede utgaven som slås sammen.`, "info");
  openMergeDialog(current && isTauri && !current.unsaved ? [current.path] : [], showMerged);
}

/** Viser resultatet av «Slå sammen» uten å lagre det, så det kan ses over først. */
function showMerged(bytes: Uint8Array, suggestedPath: string): void {
  void openPath(suggestedPath, { page: 0, bytes, unsaved: true });
}



async function startPrint(): Promise<void> {
  const tab = current;
  if (!tab || organizer) return;
  // Utskriften tar med det som ikke er lagret ennå: utfylte felt, mål og markeringer.
  const { doc, bytes } = await withPending(tab);
  openPrintDialog(doc, bytes, tab.name, viewer.current);
}


/** «Eksporter»: fra verktøylinja, eller fra høyreklikk på valgte sider i sidepanelet. */
async function startExport(fromSidebar?: ExportFormat): Promise<void> {
  const tab = current;
  if (!tab || organizer) return;
  // Eksporten tar med det som ikke er lagret ennå: utfylte felt, mål og markeringer.
  const { doc, bytes, temporary } = await withPending(tab);
  if (current !== tab) return;
  openExportDialog({
    doc,
    bytes,
    filePath: tab.path,
    currentPage: viewer.current,
    selected: [...sidebar.selected],
    useSelection: !!fromSidebar,
    format: fromSidebar,
    openPdf: showMerged,
    onDone: () => {
      if (temporary) void doc.loadingTask.destroy();
    },
  });
}

/** Høyreklikk på sider i sidepanelet. */
function openThumbMenu(x: number, y: number): void {
  if (!current || organizer || !sidebar.selected.size) return;
  const n = sidebar.selected.size;
  const item = (label: string, action: () => void) => {
    const b = h("button", { type: "button", class: "popover-item" }, label);
    b.addEventListener("click", () => {
      close();
      action();
    });
    return b;
  };
  const menu = h(
    "div",
    { class: "popover", role: "menu" },
    item(n === 1 ? "Lagre siden som egen PDF…" : `Lagre ${n} sider som egne PDF-er…`, () => void startExport("pdf-split")),
    item(n === 1 ? "Åpne siden som nytt dokument…" : `Åpne ${n} sider som nytt dokument…`, () => void startExport("pdf-one")),
    item(n === 1 ? "Slett siden" : `Slett ${n} sider`, () => deleteSelectedPages()),
  );
  const close = showPopover(menu);
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
}

// ---------- Tastatur ----------

installKeyboard({
  viewer,
  search,
  sidebar,
  markup,
  pageInput,
  current: () => current,
  organizer: () => organizer,
  presenting: () => !!presentation?.active,
  activeMode: () => modes.find((m) => m.active),
  open: () => void openDialog(),
  merge: () => startMerge(),
  present: () => void startPresentation(),
  print: () => void startPrint(),
  closeTab: (tab) => void closeTab(tab),
  cycleTab: (dir) => cycleTab(dir),
  save: (saveAs) => void saveDoc(saveAs),
  undoPages: () => void undoPages(),
  deletePages: () => deleteSelectedPages(),
  organize: () => startOrganize(),
  exportPages: () => void startExport(),
  toggleSidebar: () => toggleSidebar(),
  setZoom: (mode) => setZoom(mode),
  toggleMode: (mode) => ({ measure: toggleMeasure, markup: toggleMarkup, textEdit: toggleTextEdit, redact: toggleRedact })[mode](),
  setTool: (tool) => setTool(tool),
  refresh: () => refresh(),
});

// ---------- Dra og slipp ----------

onFilesDropped(
  (paths) => {
    if (!paths.length) return toast("ArkiPDF kan ikke åpne denne filtypen. Den åpner PDF, bilder (JPG, PNG, WebP, GIF, BMP) og dokumenter fra Word, Excel og PowerPoint.", "error");
    // Er sammenslåingen åpen, legges filene til der. Ellers åpnes de i hver sin fane.
    if (!addToMerge(paths)) void openPaths(paths);
  },
  (on) => dropOverlay.classList.toggle("show", on),
);

// ---------- Oppstart ----------

// Spør før vinduet lukkes med noe som ikke er lagret.
onCloseRequested(confirmQuit);

/** Filer fra Utforsker (dobbeltklikk, «Åpne med», «Send til»): åpnes i faner, eller i sammenslåingen. */
function openLaunched({ files, merge }: { files: string[]; merge: boolean }): void {
  if (merge && files.length) gatherMerge(files, showMerged);
  else void openPaths(files);
}

onWindowFocus(() => void checkDisk());

showCurrent();
// ArkiPDF kjører i ett vindu: filer som åpnes mens det er åpent, kommer via
// onLaunchFiles. Den må lytte før oppstartsfilene hentes, så ingen faller mellom.
void onLaunchFiles(openLaunched)
  .then(startupFiles)
  .then(openLaunched);
// Litt etter oppstart, så det ikke konkurrerer med å åpne filer.
setTimeout(() => void checkForUpdates(), 5000);
