// Det delene av hovedprogrammet deler: et åpent dokument (en fane), og det
// lagring, sladding, faner og tastatur trenger fra hovedprogrammet.
import type { MarkupDoc } from "./markup";
import type { Markup } from "./markup";
import type { MeasureDoc } from "./measure";
import type { Measure } from "./measure";
import type { PDFDocumentProxy, ThumbCache } from "./pdf";
import type { RedactState, Redactor } from "./redact";
import type { Viewer, ZoomMode } from "./viewer";

/** Et åpent dokument, med egen fane. */
export interface OpenDoc {
  path: string;
  name: string;
  bytes: Uint8Array;
  doc: PDFDocumentProxy;
  /** Miniatyrene; tømmes når fanen ikke vises, og lages igjen ved behov. */
  thumbs: ThumbCache;
  /** Finnes ikke som fil ennå (resultat av «Slå sammen»); `path` er forslaget til filnavn. */
  unsaved: boolean;
  /** Siden, zoomen og rotasjonen fanen hadde sist den ble vist. */
  view: { page: number; zoom: ZoomMode; rotation: number };
  /** Målene i dokumentet (settes første gang fanen vises). */
  measure: MeasureDoc | null;
  /** Markeringene i dokumentet (settes første gang fanen vises). */
  markup: MarkupDoc | null;
  /** Skjemafelt er fylt ut, men ikke lagret (verdiene ligger i `doc.annotationStorage`). */
  formsDirty: boolean;
  /** Fila er signert digitalt (se `confirmSigned`). */
  signed: boolean;
  /** Sidene er flyttet eller slettet siden fila ble lagret; endringen finnes bare i minnet. */
  modified: boolean;
  /** Utgaven av fila på disken som er lest eller skrevet (se `fileStamp`); null når den er ukjent. */
  stamp: string | null;
  /** Tidligere versjoner av dokumentet, for å angre sideendringer (Ctrl+Z). */
  pageHistory: Array<{ bytes: Uint8Array; measure: MeasureDoc | null; markup: MarkupDoc | null; redact: RedactState; modified: boolean }>;
}

/** Valg når et dokument åpnes (se `openPath` i main.ts). */
export interface OpenOptions {
  /** Side å starte på (ellers den som er husket). */
  page?: number;
  /** Innholdet, når det allerede er i minnet. */
  bytes?: Uint8Array;
  /** Dokumentet finnes ikke som fil ennå; `path` er forslaget til filnavn. */
  unsaved?: boolean;
  /** Erstatter dokumentet i fanen som vises med en ny versjon av det (etter lagring). */
  replace?: boolean;
}

/** Hovedprogrammet, slik delene ser det. */
export interface App {
  readonly viewer: Viewer;
  readonly measure: Measure;
  readonly markup: Markup;
  readonly redactor: Redactor;
  /** Fanen som vises. */
  readonly current: OpenDoc | null;
  openPath(path: string, opts?: OpenOptions): Promise<void>;
  closeTab(tab: OpenDoc): Promise<void>;
  /** Fanen som har fila åpen, hvis noen. */
  tabFor(path: string): OpenDoc | undefined;
  /** Bytter ut innholdet i fanen (sideendringer, sladding …); Ctrl+Z angrer. */
  replaceContent(tab: OpenDoc, bytes: Uint8Array, order: number[], focus: number): Promise<void>;
  showCurrent(): void;
  updateTitle(): Promise<void>;
  refresh(): void;
}

/** Om fanen har endringer i et forslag til sladding som ikke er lagret (settes av hovedprogrammet). */
let reviewPending: (t: OpenDoc) => boolean = () => false;
export function setReviewPending(fn: (t: OpenDoc) => boolean): void {
  reviewPending = fn;
}

/** Hva i fanen som ikke er lagret i fila (tomt: alt er lagret). */
export function unsavedReasons(t: OpenDoc): string[] {
  const r: string[] = [];
  if (t.unsaved) r.push("nytt dokument som ikke er lagret");
  else if (t.modified) r.push("sidene er endret");
  const pending = [t.measure?.dirty && "mål", t.markup?.dirty && "markeringer"].filter(Boolean).join(" og ");
  if (pending) r.push(`${pending} som ikke er lagret i fila`);
  if (t.formsDirty) r.push("utfylte skjemafelt som ikke er lagret");
  if (reviewPending(t)) r.push("endringer i forslaget til sladding som ikke er lagret");
  return r;
}

export function hasUnsaved(t: OpenDoc): boolean {
  return unsavedReasons(t).length > 0;
}

let unlockedAreas: (t: OpenDoc) => number = () => 0;
export function setUnlockedAreas(fn: (t: OpenDoc) => number): void {
  unlockedAreas = fn;
}

/** Det som går tapt når fanen lukkes: det som ikke er lagret, og områder valgt for sladding. */
export function closeReasons(t: OpenDoc): string[] {
  const n = unlockedAreas(t);
  return [...unsavedReasons(t), ...(n ? [`${n} ${n === 1 ? "område" : "områder"} valgt for sladding som ikke er sladdet`] : [])];
}

/** Det verktøyene (Mål, Merk, Rediger, Sladd) har felles. Bare ett er åpent om gangen. */
export interface Mode {
  readonly active: boolean;
  readonly bar: HTMLElement;
  close(): void;
  handleKey(e: KeyboardEvent): boolean;
}
