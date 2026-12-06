// «Eksporter»: sider som egne PDF-er, som ett nytt dokument, eller som PNG-bilder.
import { splitPages, extractPages } from "./edit";
import { parsePageRange, renderPageToCanvas, type PDFDocumentProxy } from "./pdf";
import { baseName, confirmDialog, dirName, existingFiles, joinPath, pickFolder, writeFile } from "./platform";
import { busy, button, errorMessage, h, modal, nextFrame, toast } from "./ui";

/** Største bilde per side (piksler); ca. 480 MB minne under tegning. */
const EXPORT_MAX_PIXELS = 120_000_000;

export type ExportFormat = "pdf-split" | "pdf-one" | "png";

export interface ExportOptions {
  /** Dokumentet slik det blir når det lagres (med ulagrede mål, markeringer og felt). */
  doc: PDFDocumentProxy;
  bytes: Uint8Array;
  filePath: string;
  currentPage: number;
  /** Sider som er valgt i sidepanelet (0-baserte). */
  selected: number[];
  /** Start med de valgte sidene (når dialogen åpnes fra sidepanelet). */
  useSelection?: boolean;
  format?: ExportFormat;
  /** Åpner en ny, ulagret PDF i en fane. */
  openPdf: (bytes: Uint8Array, suggestedPath: string) => void;
  /** Når dialogen er lukket og eksporten (om noen) er ferdig. */
  onDone?: () => void;
}

const FORMAT_KEY = "exportFormat";

function rememberedFormat(): ExportFormat {
  try {
    const f = localStorage.getItem(FORMAT_KEY);
    if (f === "pdf-split" || f === "pdf-one" || f === "png") return f;
  } catch {
    /* ikke kritisk */
  }
  return "pdf-split";
}

export function openExportDialog(o: ExportOptions): void {
  const n = o.doc.numPages;
  const selected = [...new Set(o.selected)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
  const radio = (name: string, value: string, label: string | Node, checked = false) =>
    h("label", { class: "radio" }, h("input", { type: "radio", name, value, checked }), label);

  const rangeInput = h("input", { type: "text", placeholder: `f.eks. 1-3, 7`, class: "range" });
  const startWith = o.useSelection && selected.length ? "selected" : "all";
  const rangeRadio = radio("pages", "range", "Sider:");
  rangeRadio.append(rangeInput);
  rangeInput.addEventListener("focus", () => ((rangeRadio.querySelector("input") as HTMLInputElement).checked = true));

  const dpi = h(
    "select",
    {},
    h("option", { value: "96" }, "96 DPI – skjerm, små filer"),
    h("option", { value: "150", selected: true }, "150 DPI – god kvalitet"),
    h("option", { value: "300" }, "300 DPI – utskrift"),
    h("option", { value: "600" }, "600 DPI – svært høy"),
  );
  const dpiField = h("label", { class: "field" }, h("span", {}, "Oppløsning"), dpi);
  const hint = h("p", { class: "muted" });
  const stem = baseName(o.filePath).replace(/\.pdf$/i, "") || "dokument";
  const digits = Math.max(2, String(n).length);

  const body = h(
    "div",
    { class: "form" },
    h(
      "fieldset",
      {},
      h("legend", {}, "Hvilke sider?"),
      radio("pages", "all", `Alle (${n})`, startWith === "all"),
      radio("pages", "current", `Denne siden (${o.currentPage + 1})`),
      selected.length ? radio("pages", "selected", `Valgt i sidepanelet (${pageList(selected)})`, startWith === "selected") : null,
      rangeRadio,
    ),
    h(
      "fieldset",
      {},
      h("legend", {}, "Lagre som"),
      radio("format", "pdf-split", "PDF – én fil per side"),
      radio("format", "pdf-one", "PDF – sidene samlet i ett nytt dokument"),
      radio("format", "png", "PNG-bilder – ett per side"),
    ),
    dpiField,
    hint,
  );
  const format = () => (body.querySelector("input[name=format]:checked") as HTMLInputElement).value as ExportFormat;
  (body.querySelector(`input[name=format][value=${o.format ?? rememberedFormat()}]`) as HTMLInputElement).checked = true;

  const goBtn = button("Velg mappe og eksporter…", null, () => void go(), { primary: true });
  const update = () => {
    const f = format();
    dpiField.hidden = f !== "png";
    hint.textContent =
      f === "pdf-split"
        ? `Du velger mappe i neste steg. Filene får navn som «${stem}-side-${"1".padStart(digits, "0")}.pdf».`
        : f === "pdf-one"
          ? "Sidene åpnes som et nytt dokument i en egen fane. Lagre det med Ctrl+S."
          : `Du velger mappe i neste steg. Filene får navn som «${stem}-side-${"1".padStart(digits, "0")}.png».`;
    goBtn.querySelector("span")!.textContent = f === "pdf-one" ? "Åpne som nytt dokument" : "Velg mappe og eksporter…";
  };
  body.addEventListener("change", update);
  update();

  const go = async () => {
    const choice = (body.querySelector("input[name=pages]:checked") as HTMLInputElement).value;
    let pages: number[];
    try {
      pages =
        choice === "all" ? [...Array(n).keys()] : choice === "current" ? [o.currentPage] : choice === "selected" ? selected : parsePageRange(rangeInput.value, n);
      if (!pages.length) throw new Error("Skriv hvilke sider, f.eks. 1-3, 7");
    } catch (e) {
      toast(errorMessage(e), "error");
      rangeInput.focus();
      return;
    }
    const f = format();
    try {
      localStorage.setItem(FORMAT_KEY, f);
    } catch {
      /* ikke kritisk */
    }
    if (f === "pdf-one") {
      started = true;
      close();
      await openAsNew(o, pages, stem);
      o.onDone?.();
      return;
    }
    const folder = await pickFolder(f === "png" ? "Velg mappe for PNG-filene" : "Velg mappe for PDF-filene", dirName(o.filePath) || undefined);
    if (folder === null) return;
    const ext = f === "png" ? "png" : "pdf";
    const target = (idx: number) => joinPath(folder, `${stem}-side-${String(idx + 1).padStart(digits, "0")}.${ext}`);
    if (!(await confirmOverwrite(pages.map(target)))) return;
    started = true;
    close();
    if (f === "png") await exportPng(o.doc, pages, Number(dpi.value), target, folder);
    else await exportPdfs(o.bytes, baseName(o.filePath), pages, target, folder);
    o.onDone?.();
  };

  // Dokumentet trengs til eksporten er ferdig, også etter at dialogen er lukket.
  let started = false;
  const close = modal("Eksporter sider", body, [button("Avbryt", null, () => close()), goBtn], () => {
    if (!started) o.onDone?.();
  });
}

/** «1–3, 7» for en sortert liste med 0-baserte sider. */
export function pageList(pages: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    parts.push(j > i ? `${pages[i] + 1}–${pages[j] + 1}` : String(pages[i] + 1));
    i = j;
  }
  return parts.join(", ");
}

async function confirmOverwrite(paths: string[]): Promise<boolean> {
  let existing: string[];
  try {
    existing = await existingFiles(paths);
  } catch {
    return true;
  }
  if (!existing.length) return true;
  const what = existing.length === 1 ? `«${baseName(existing[0])}» finnes` : `${existing.length} av filene (f.eks. «${baseName(existing[0])}») finnes`;
  return confirmDialog(`${what} fra før i mappa. Vil du erstatte ${existing.length === 1 ? "den" : "dem"}?`);
}

async function openAsNew(o: ExportOptions, pages: number[], stem: string): Promise<void> {
  const b = busy("Henter ut sider…");
  try {
    const bytes = await extractPages(o.bytes, pages, baseName(o.filePath));
    const label = pageList([...pages].sort((a, b) => a - b)).replace(/–/g, "-");
    o.openPdf(bytes, joinPath(dirName(o.filePath), `${stem} (${pages.length === 1 ? "side" : "sider"} ${label}).pdf`));
  } catch (e) {
    toast(`Kunne ikke hente ut sidene: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

async function exportPdfs(bytes: Uint8Array, name: string, pages: number[], target: (idx: number) => string, folder: string): Promise<void> {
  const b = busy("Lagrer sider…");
  let written = 0;
  try {
    for await (const page of splitPages(bytes, pages, name)) {
      if (b.cancelled()) break;
      b.update(`Lagrer side ${page.index + 1} (${written + 1} av ${pages.length})`, written / pages.length);
      await writeFile(target(page.index), page.bytes);
      written++;
      await nextFrame();
    }
    toast(`${written} ${written === 1 ? "PDF" : "PDF-er"} lagret${folder ? ` i ${folder}` : ""}`, "success");
  } catch (e) {
    toast(`Eksport feilet${written ? ` etter ${written} filer` : ""}: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

async function exportPng(doc: PDFDocumentProxy, pages: number[], dpi: number, target: (idx: number) => string, folder: string): Promise<void> {
  const b = busy("Eksporterer…");
  let written = 0;
  let lowestDpi = dpi;
  try {
    for (const idx of pages) {
      if (b.cancelled()) break;
      b.update(`Eksporterer side ${idx + 1} (${written + 1} av ${pages.length})`, written / pages.length);
      await nextFrame();
      const page = await doc.getPage(idx + 1);
      const vp = page.getViewport({ scale: 1 });
      const pixels = ((vp.width * dpi) / 72) * ((vp.height * dpi) / 72);
      if (pixels > EXPORT_MAX_PIXELS) lowestDpi = Math.min(lowestDpi, Math.floor(dpi * Math.sqrt(EXPORT_MAX_PIXELS / pixels)));
      const canvas = document.createElement("canvas");
      const job = await renderPageToCanvas(page, canvas, dpi / 72, 1, 0, EXPORT_MAX_PIXELS);
      await job.done;
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error("Klarte ikke å lage bildet");
      await writeFile(target(idx), new Uint8Array(await blob.arrayBuffer()));
      written++;
    }
    const saved = `${written} ${written === 1 ? "bilde" : "bilder"} lagret${folder ? ` i ${folder}` : ""}`;
    if (lowestDpi < dpi) toast(`${saved}. Store ark ble lagret med ca. ${lowestDpi} DPI – større bilder blir for tunge å lage.`, "info");
    else toast(saved, "success");
  } catch (e) {
    toast(`Eksport feilet: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}
