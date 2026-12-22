// Lagring: linja «Endret» over dokumentet (det eneste stedet å lagre fra, i
// tillegg til Ctrl+S), lagring av mål, markeringer og utfylte skjema, «Lagre
// som…», låst kopi og forkasting. Endringer i sidene ligger i minnet til de lagres.
import type { App, OpenDoc } from "./app";
import { flattenForm } from "./edit";
import { flattenSignatures } from "./markup-pdf";
import { loadPdf, type PDFDocumentProxy } from "./pdf";
import { baseName, confirmDialog, fileStamp, pickSavePath, writeFile } from "./platform";
import { rememberFile } from "./recent";
import { writeRedactMarks } from "./redact-pdf";
import { busy, button, errorMessage, h, toast } from "./ui";

let c: App;

/** Kobler lagringen til hovedprogrammet (kalles én gang ved oppstart). */
export function initSaving(app: App): void {
  c = app;
}

// Stripe over et dokument med endringer som bare finnes i minnet: et
// sammenslått dokument som ikke er lagret ennå, eller flyttede/slettede sider.
const barTitle = h("strong", {});
const barHint = h("span", { class: "muted hint" });
const barDiscard = button("Forkast", null, () => void discardChanges());
const barSaveAs = button("Lagre som…", null, () => void saveDoc(true), { title: "Lagre som ny fil (Ctrl+Shift+S)" });
const barSave = button("Lagre", "save", () => void saveDoc(), { primary: true, title: "Lagre (Ctrl+S)" });
const barFlatten = button("Lagre låst kopi…", null, () => void saveFlattened(), { title: "Lagre en kopi der de utfylte feltene og signaturene ikke kan endres (f.eks. før skjemaet sendes)" });
export const unsavedBar = h("div", { class: "subbar unsaved-bar" }, barTitle, barHint, h("span", { class: "spacer" }), barDiscard, barFlatten, barSaveAs, barSave);

export function updateDocBar(): void {
  const t = c.current;
  // Det eneste stedet å lagre fra (i tillegg til Ctrl+S): også mål og markeringer.
  const notes = !!t && (c.measure.dirty || c.markup.dirty);
  const review = !!t && !!c.redactor.reviewChanges(t.doc);
  unsavedBar.hidden = !t || !(t.unsaved || t.modified || t.formsDirty || notes || review);
  if (!t || unsavedBar.hidden) return;
  const onlyForms = t.formsDirty && !t.unsaved && !t.modified && !notes && !review;
  const onlyNotes = notes && !t.unsaved && !t.modified && !t.formsDirty && !review;
  const onlyReview = review && !t.unsaved && !t.modified && !t.formsDirty && !notes;
  barTitle.textContent = t.unsaved ? "Ikke lagret" : onlyForms ? "Skjema" : "Endret";
  barHint.textContent = t.unsaved
    ? "Dokumentet finnes ikke som fil ennå. Dra sidene i sidepanelet for å endre rekkefølgen, og lagre når det er klart."
    : onlyForms
      ? "Skjemaet er fylt ut. Verdiene skrives til fila først når du lagrer."
      : onlyReview
        ? "Forslaget til sladding er endret. Endringene skrives til fila når du lagrer (Ctrl+S)."
        : onlyNotes
        ? `${[c.measure.dirty && "Målene", c.markup.dirty && "Markeringene"].filter(Boolean).join(" og ")} skrives til fila når du lagrer.`
        : "Dokumentet er endret. Endringene skrives til fila først når du lagrer. Ctrl+Z angrer.";
  barFlatten.hidden = !c.viewer.hasForms;
  barDiscard.title = t.unsaved ? "Lukk uten å lagre" : "Forkast endringene og last fila på nytt";
  barSaveAs.hidden = t.unsaved;
  barSave.querySelector("span")!.textContent = t.unsaved ? "Lagre…" : "Lagre";
}

/**
 * Lagrer mål og markeringer i fila, sammen med sideendringer som bare finnes
 * i minnet, og åpner den på nytt på samme side (med verktøyet fortsatt på).
 */
export async function saveAnnotations(saveAs = false, suffix = " (endret)"): Promise<boolean> {
  const tab = c.current;
  if (!tab) return false;
  if (!(await confirmUnlocked(c.redactor.unlockedFor(tab.doc)))) return false;
  if (!(await writeReviewChanges(tab))) return false;
  let path = tab.path;
  if (tab.unsaved || saveAs) {
    const target = await pickTarget(tab, saveAs ? tab.path.replace(/\.pdf$/i, `${suffix}.pdf`) : path, tab.unsaved ? "Lagre PDF" : "Lagre som");
    if (!target) return false;
    path = target;
  } else if (!(await confirmChangedOnDisk(tab))) return false;
  else if ((c.measure.dirty || c.markup.dirty || tab.modified) && !(await confirmSigned(tab))) return false;
  const page = c.viewer.current;
  const wasMeasuring = c.measure.active;
  const wasMarking = c.markup.active;
  const parts = [c.measure.dirty && "målene", c.markup.dirty && "markeringene", tab.formsDirty && "skjemaet"].filter((x): x is string => !!x);
  const what = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} og ${parts.at(-1)}` : (parts[0] ?? "dokumentet");
  const b = busy(`Lagrer ${what}…`);
  try {
    let bytes = await bytesWithForms(tab);
    if (c.measure.dirty) bytes = await c.measure.writeTo(bytes);
    if (c.markup.dirty) bytes = await c.markup.writeTo(bytes);
    await writeFile(path, bytes);
    // Områder som er valgt for sladding, men ikke låst, følger med over i den nye utgaven.
    const redact = c.redactor.snapshot(tab.doc);
    await c.openPath(path, { page, bytes, replace: true });
    if (!redact.file && c.current) c.redactor.restore(c.current.doc, redact);
    if (wasMeasuring) c.measure.open();
    if (wasMarking) c.markup.open();
    toast(`${what[0].toUpperCase()}${what.slice(1)} er lagret i fila`, "success");
    return true;
  } catch (e) {
    toast(`Kunne ikke lagre: ${errorMessage(e)}`, "error");
    return false;
  } finally {
    b.done();
  }
}

/**
 * Områder valgt for sladding fjerner ingenting før sladdingen låses. Si fra før fila
 * lagres, så ingen sender den fra seg i den tro at den er sladdet.
 */
async function confirmUnlocked(n: number): Promise<boolean> {
  if (!n) return true;
  return confirmDialog(
    `${n} ${n === 1 ? "område er valgt" : "områder er valgt"} for sladding, men sladdingen er ikke låst. Innholdet under står fortsatt i dokumentet, og alle som åpner fila, kan lese det.\n\nLagre uten å sladde?\n\n(Velg «Nei» og trykk «Lås sladding» i sladdeverktøyet først.)`,
  );
}

/** Dokumentet med de utfylte skjemaverdiene (pdf.js skriver dem og utseendet deres inn i fila). */
export async function bytesWithForms(tab: OpenDoc): Promise<Uint8Array> {
  return tab.formsDirty ? tab.doc.saveDocument() : tab.bytes;
}

/**
 * Før sidene endres eller fila komprimeres: skriv de utfylte verdiene inn i
 * bytene i minnet, så de følger med over i det nye dokumentet.
 */
export async function bakeForms(tab: OpenDoc): Promise<void> {
  if (!tab.formsDirty) return;
  tab.bytes = await tab.doc.saveDocument();
  tab.formsDirty = false;
  tab.modified = !tab.unsaved;
}

/**
 * Lagrer en kopi der skjemafeltene og signaturene er gjort om til vanlig
 * innhold, så mottakeren ikke kan endre, flytte eller slette dem.
 */
export async function saveFlattened(): Promise<void> {
  const tab = c.current;
  if (!tab) return;
  // Også forslag til sladding: en låst kopi er ofte den som sendes ut.
  if (!(await confirmUnlocked(c.redactor.pendingFor(tab.doc)))) return;
  const target = await pickTarget(tab, tab.path.replace(/\.pdf$/i, " (låst).pdf"), "Lagre låst kopi");
  if (!target) return;
  const b = busy("Lagrer låst kopi…");
  try {
    let bytes = await bytesWithForms(tab);
    if (c.measure.dirty) bytes = await c.measure.writeTo(bytes);
    if (c.markup.dirty) bytes = await c.markup.writeTo(bytes);
    if (c.viewer.hasForms) bytes = await flattenForm(bytes);
    const signed = await flattenSignatures(bytes);
    await writeFile(target, signed.bytes);
    const what = [c.viewer.hasForms && "skjemafeltene", signed.count && (signed.count === 1 ? "signaturen" : "signaturene")].filter(Boolean).join(" og ") || "innholdet";
    toast(`Låst kopi lagret: ${baseName(target)}. I kopien kan ${what} ikke endres. Dokumentet her er fortsatt åpent for endringer.`, "success");
  } catch (e) {
    toast(`Kunne ikke lagre låst kopi: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

/**
 * Før en signert PDF overskrives: mål, markeringer og sideendringer skriver
 * fila på nytt, og da blir den digitale signaturen ugyldig. (Utfylte skjema
 * lagres som et tillegg til fila og beholder signaturen.)
 */
export async function confirmSigned(tab: OpenDoc): Promise<boolean> {
  if (!tab.signed) return true;
  return confirmDialog(
    `«${tab.name}» er signert digitalt. Lagrer du endringene i denne fila, blir signaturen ugyldig.\n\nLagre likevel?\n\n(Velg «Nei» og bruk «Lagre som…» for å beholde originalen med gyldig signatur.)`,
  );
}

/** Lagrer dokumentet (Ctrl+S), eller som ny fil (Ctrl+Shift+S). Mål som ikke er lagret, blir med. */
export async function saveDoc(saveAs = false, suffix = " (endret)"): Promise<void> {
  const tab = c.current;
  if (!tab) return;
  if (!(await writeReviewChanges(tab))) return;
  // Mål og markeringer skrives inn i hele dokumentet, med sideendringene, som så åpnes på nytt.
  if (c.measure.dirty || c.markup.dirty || tab.formsDirty) return void (await saveAnnotations(saveAs, suffix));
  const unlocked = c.redactor.unlockedFor(tab.doc);
  if (!tab.unsaved && !tab.modified && !saveAs) {
    if (unlocked) toast("Ingenting er lagret eller fjernet ennå. Trykk «Lås sladding» for å fjerne innholdet i områdene, og lagre etterpå.", "info");
    return;
  }
  if (!(await confirmUnlocked(unlocked))) return;
  if (tab.unsaved) return saveUnsaved();
  if (!saveAs && !((await confirmChangedOnDisk(tab)) && (await confirmSigned(tab)))) return;
  let target = tab.path;
  if (saveAs) {
    const picked = await pickTarget(tab, tab.path.replace(/\.pdf$/i, `${suffix}.pdf`), "Lagre som");
    if (!picked) return;
    target = picked;
  }
  const b = busy("Lagrer…");
  try {
    const bytes = tab.bytes;
    await writeFile(target, bytes);
    tab.stamp = await fileStamp(target);
    tab.path = target;
    tab.name = baseName(target);
    // Er dokumentet endret mens det ble skrevet, er den endringen ikke lagret.
    if (tab.bytes === bytes) tab.modified = false;
    rememberFile(target, tab.name, c.viewer.current);
    await c.updateTitle();
    c.refresh();
    toast(`Lagret ${tab.name}`, "success");
  } catch (e) {
    toast(`Kunne ikke lagre: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

/**
 * Sladding i to trinn: når dokumentet har forslag til sladding i fila og
 * merkingene er endret siden, skrives de inn i dokumentet før det lagres, så
 * endringene i forslaget lagres med Ctrl+S som alt annet. False hvis det feilet.
 */
export async function writeReviewChanges(tab: OpenDoc): Promise<boolean> {
  const areas = c.redactor.reviewChanges(tab.doc);
  if (!areas) return true;
  const b = busy("Oppdaterer forslaget til sladding…");
  try {
    await bakeForms(tab);
    const bytes = await writeRedactMarks(tab.bytes, areas);
    if (c.current !== tab) return false;
    await c.replaceContent(tab, bytes, Array.from({ length: tab.doc.numPages }, (_, i) => i), c.viewer.current);
    c.redactor.seed(tab.doc, areas);
    c.showCurrent();
    return true;
  } catch (e) {
    toast(`Kunne ikke lagre forslaget til sladding: ${errorMessage(e)}`, "error");
    return false;
  } finally {
    b.done();
  }
}

/**
 * Velger hvor dokumentet skal lagres. En fil som er åpen i en annen fane, kan ikke
 * velges: da ville den fanen vist noe annet enn det som ligger i fila.
 */
async function pickTarget(tab: OpenDoc, suggestion: string, title: string): Promise<string | null> {
  const target = await pickSavePath(suggestion, title);
  if (!target || c.current !== tab) return null;
  const other = c.tabFor(target);
  if (!other || other === tab) return target;
  toast(`«${other.name}» er åpen i en annen fane. Lukk den først, eller velg et annet navn.`, "error");
  return null;
}

/** Før fila overskrives: spør hvis et annet program har endret den siden den ble åpnet her. */
async function confirmChangedOnDisk(tab: OpenDoc): Promise<boolean> {
  const now = tab.stamp ? await fileStamp(tab.path) : null;
  if (!now || now === tab.stamp) return true;
  return confirmDialog(
    `«${tab.name}» er endret av et annet program eller en annen person siden du åpnet den. Lagrer du nå, går de endringene tapt.\n\nOverskrive fila?\n\n(Velg «Nei» og bruk «Lagre som…» for å beholde begge.)`,
  );
}

/** Forkaster endringene: lukker et ulagret dokument, eller laster fila på nytt. */
export async function discardChanges(): Promise<void> {
  const tab = c.current;
  if (!tab) return;
  if (tab.unsaved) return c.closeTab(tab);
  if (!(await confirmDialog(`Forkaste endringene i «${tab.name}» og laste fila på nytt?`))) return;
  await c.openPath(tab.path, { page: c.viewer.current, replace: true });
}

/** Lagrer et nytt dokument (sammenslått eller laget av bilder) som ikke er lagret ennå. */
export async function saveUnsaved(): Promise<void> {
  const doc = c.current;
  if (!doc?.unsaved) return;
  const target = await pickTarget(doc, doc.path, "Lagre PDF");
  if (!target) return;
  const b = busy("Lagrer…");
  try {
    await writeFile(target, doc.bytes);
    doc.stamp = await fileStamp(target);
    doc.path = target;
    doc.name = baseName(target);
    doc.unsaved = false;
    doc.modified = false;
    rememberFile(target, doc.name, c.viewer.current);
    await c.updateTitle();
    c.refresh();
    toast(`Lagret ${doc.name}`, "success");
  } catch (e) {
    toast(`Kunne ikke lagre: ${errorMessage(e)}`, "error");
  } finally {
    b.done();
  }
}

/**
 * Dokumentet slik det blir når det lagres (for utskrift og presentasjon).
 * Uten ulagrede mål eller markeringer er det fanens eget dokument.
 */
export async function withPending(tab: OpenDoc): Promise<{ doc: PDFDocumentProxy; bytes: Uint8Array; temporary: boolean }> {
  const bytes = await bytesWithForms(tab);
  if (!c.measure.dirty && !c.markup.dirty) return { doc: tab.doc, bytes, temporary: false };
  const b = busy("Gjør klar…");
  try {
    let out = bytes;
    if (c.measure.dirty) out = await c.measure.writeTo(out);
    if (c.markup.dirty) out = await c.markup.writeTo(out);
    return { doc: await loadPdf(out), bytes: out, temporary: true };
  } catch {
    return { doc: tab.doc, bytes, temporary: false };
  } finally {
    b.done();
  }
}
