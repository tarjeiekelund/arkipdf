// Sladding fra hovedprogrammet: låse sladdingen (med valg av skjult
// informasjon som også fjernes) og lagre forslag til sladding til vurdering.
import type { App, OpenDoc } from "./app";
import { browserCodec } from "./compress";
import { imageDecoder } from "./imagedecode";
import { asset } from "./pdf";
import { confirmDialog } from "./platform";
import { redactPdf, writeRedactMarks, type HiddenInfoOptions, type RedactArea } from "./redact-pdf";
import { bakeForms, saveDoc } from "./saving";
import { store } from "./store";
import { busy, button, errorMessage, h, modal, toast } from "./ui";

let c: App;
/** Bildebehandling som også kan lese skannede bilder. */
const codec = { ...browserCodec, decode: imageDecoder(asset("wasm")) };

/** Kobler sladdingen til hovedprogrammet (kalles én gang ved oppstart). */
export function initRedactionFlow(app: App): void {
  c = app;
}

/**
 * Sladder områdene: innholdet under fjernes fra dokumentet (i minnet, så
 * Ctrl+Z angrer til man lagrer). Mål og markeringer i områdene fjernes også.
 */
export async function applyRedaction(areas: RedactArea[]): Promise<boolean> {
  const tab = c.current;
  if (!tab) return false;
  const hidden = await redactionDialog(tab, areas.length);
  if (!hidden || c.current !== tab) return false;
  const b = busy("Sladder…");
  try {
    await bakeForms(tab);
    const { bytes, stats, hidden: removed } = await redactPdf(tab.bytes, areas, codec, hidden);
    if (c.current !== tab) return false;
    await c.replaceContent(tab, bytes, Array.from({ length: tab.doc.numPages }, (_, i) => i), c.viewer.current);
    c.redactor.forget(tab.doc);
    const own = c.measure.removeInAreas(areas) + c.markup.removeInAreas(areas);
    c.showCurrent();
    const parts: string[] = [];
    if (stats.glyphs) parts.push(`${stats.glyphs} tegn fjernet`);
    if (stats.images) parts.push(`${stats.images} ${stats.images === 1 ? "bilde" : "bilder"} svertet`);
    if (stats.paths) parts.push(`${stats.paths} ${stats.paths === 1 ? "figur" : "figurer"} fjernet eller skåret til`);
    if (stats.annotations + own) parts.push(`${stats.annotations + own} ${stats.annotations + own === 1 ? "kommentar" : "kommentarer"} fjernet`);
    if (removed?.metadata) parts.push("metadata fjernet");
    if (removed?.attachments) parts.push(`${removed.attachments} vedlegg fjernet`);
    if (removed?.scripts) parts.push("skript fjernet");
    if (removed?.bookmarks) parts.push("bokmerker fjernet");
    toast(`Sladdet${parts.length ? `: ${parts.join(", ")}` : ""}. Lagre med «Lagre som…» for å beholde originalen. Ctrl+Z angrer.`, "success");
    return true;
  } catch (e) {
    toast(`Kunne ikke sladde: ${errorMessage(e)}`, "error");
    return false;
  } finally {
    b.done();
  }
}

const HIDDEN_KEY = "redactHidden";

/**
 * Spør før sladdingen låses, og hva som skal fjernes i tillegg (skjult informasjon
 * i hele dokumentet). Viser hva dokumentet faktisk har, så valget er lett å ta.
 */
async function redactionDialog(tab: OpenDoc, n: number): Promise<HiddenInfoOptions | null> {
  const doc = tab.doc;
  const [meta, attachments, outline] = await Promise.all([
    doc.getMetadata().catch(() => null),
    doc.getAttachments().catch(() => null),
    doc.getOutline().catch(() => null),
  ]);
  const info = (meta?.info ?? {}) as Record<string, unknown>;
  const labels: Array<[string, string]> = [["Title", "Tittel"], ["Author", "Forfatter"], ["Subject", "Emne"], ["Keywords", "Stikkord"], ["Creator", "Laget med"], ["Producer", "PDF fra"]];
  const metaText = labels
    .map(([k, label]) => (typeof info[k] === "string" && (info[k] as string).trim() ? `${label}: ${(info[k] as string).trim()}` : null))
    .filter((x): x is string => !!x);
  const hasMeta = metaText.length > 0 || !!meta?.metadata;
  const files = attachments ? [...attachments.values()].map((a) => (a as { filename?: string }).filename ?? "fil") : [];
  const marks = outline?.length ?? 0;
  const saved = store.json<Partial<HiddenInfoOptions>>(HIDDEN_KEY, {});
  const box = (key: keyof HiddenInfoOptions, title: string, detail: string, present: boolean, def: boolean) => {
    const input = h("input", { type: "checkbox", name: key });
    input.checked = present && (saved[key] ?? def);
    input.disabled = !present;
    return h("label", { class: "choice" }, input, h("span", {}, h("strong", {}, title), h("small", { class: "muted" }, present ? detail : "Finnes ikke i dokumentet")));
  };
  const body = h(
    "div",
    { class: "form" },
    h("p", {}, `Alt under ${n === 1 ? "området" : `de ${n} områdene`} – tekst, bilder, figurer og kommentarer – fjernes fra dokumentet og dekkes med svart. Figurer som bare delvis ligger i et område, skjæres til ved kanten.`),
    h("p", { class: "muted" }, "Ctrl+Z angrer til du lagrer. Etter at fila er lagret, kan innholdet ikke hentes tilbake. Bruk «Lagre som…», så beholder du originalen."),
    h(
      "fieldset",
      {},
      h("legend", {}, "Fjern også skjult informasjon"),
      box("metadata", "Dokumentinfo og metadata", metaText.length ? metaText.join(" · ") : "Metadata fra programmet som laget fila", hasMeta, true),
      box("attachments", "Vedlegg", `${files.length} ${files.length === 1 ? "fil" : "filer"}: ${files.slice(0, 4).join(", ")}${files.length > 4 ? " …" : ""}`, files.length > 0, true),
      box("scripts", "Skript og automatiske handlinger", "JavaScript og handlinger som kjøres når fila åpnes, skrives ut o.l. Vanlige lenker beholdes.", true, true),
      box("bookmarks", "Bokmerker", `${marks} ${marks === 1 ? "bokmerke" : "bokmerker"} på øverste nivå. Fjern dem hvis titlene kan avsløre det du sladder.`, marks > 0, false),
    ),
  );
  return new Promise((resolve) => {
    let result: HiddenInfoOptions | null = null;
    const ok = () => {
      const get = (k: keyof HiddenInfoOptions) => (body.querySelector(`input[name=${k}]`) as HTMLInputElement).checked;
      result = { metadata: get("metadata"), attachments: get("attachments"), scripts: get("scripts"), bookmarks: get("bookmarks") };
      // Valgene huskes, men bare for det dokumentet faktisk hadde.
      const remember = { ...saved };
      for (const k of Object.keys(result) as Array<keyof HiddenInfoOptions>) {
        if (!(body.querySelector(`input[name=${k}]`) as HTMLInputElement).disabled) remember[k] = result[k];
      }
      store.set(HIDDEN_KEY, JSON.stringify(remember));
      close();
    };
    const close = modal(`Låse sladding av ${n} ${n === 1 ? "område" : "områder"}?`, body, [button("Avbryt", null, () => close()), button("Lås sladding", "lock", ok, { primary: true, className: "danger" })], () =>
      resolve(result),
    );
  });
}

/**
 * Sladding i to trinn: lagrer områdene som sladdemerker i fila uten å fjerne noe,
 * så mottakeren kan se over sladdingen og låse den (f.eks. i Acrobat Pro).
 *
 * Første gang spør den og lagrer som en kopi, så originalen ikke endres. Har
 * dokumentet forslag til sladding fra før, lagres endringene i forslaget rett i
 * fila uten flere spørsmål (det samme gjør Ctrl+S).
 */
export async function markRedactionForReview(areas: RedactArea[]): Promise<boolean> {
  const tab = c.current;
  if (!tab) return false;
  if (c.redactor.inReview(tab.doc)) {
    await saveDoc();
    return true;
  }
  const n = areas.length;
  if (!n) return false;
  const ok = await confirmDialog(
    `Lagre ${n} ${n === 1 ? "område" : "områder"} som forslag til sladding?\n\nInnholdet under blir IKKE fjernet: alle som åpner fila, kan lese det. Send fila bare til dem som skal vurdere sladdingen.\n\nFila lagres som en kopi. Etterpå lagres nye og endrede områder i kopien med Ctrl+S.\n\nI Acrobat Pro vises områdene med rød ramme. Mottakeren kan endre dem og låse sladdingen med «Bruk» (Apply) i sladdeverktøyet. I ArkiPDF låses den med «Lås sladding».`,
  );
  if (!ok || c.current !== tab) return false;
  const b = busy("Merker for sladding…");
  try {
    await bakeForms(tab);
    const bytes = await writeRedactMarks(tab.bytes, areas);
    if (c.current !== tab) return false;
    await c.replaceContent(tab, bytes, Array.from({ length: tab.doc.numPages }, (_, i) => i), c.viewer.current);
    c.redactor.seed(tab.doc, areas);
    c.showCurrent();
  } catch (e) {
    toast(`Kunne ikke merke for sladding: ${errorMessage(e)}`, "error");
    return false;
  } finally {
    b.done();
  }
  await saveDoc(true, " (sladding til vurdering)");
  return true;
}
