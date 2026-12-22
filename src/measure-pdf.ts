// Lagring av mål i PDF-fila, og innlesing igjen.
//
// Målene skrives som vanlige PDF-målekommentarer (Line/PolyLine/Polygon med
// «Measure»), slik Acrobat og Bluebeam også gjør, med ferdig tegnet utseende
// og tall. De legges i et eget lag, «Mål (ArkiPDF)», så de kan slås av og på i
// andre programmer. ArkiPDF skjuler selve laget i sin visning og tegner målene
// som redigerbare i stedet; dataene leses fra en egen «BladMeasure»-nøkkel
// (navnet er fra da appen het Blad, og beholdes så eldre filer kan leses).
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
  beginText,
  closePath,
  endText,
  fill,
  lineTo,
  moveText,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  showText,
  stroke,
  type PDFFont,
  type PDFOperator,
} from "pdf-lib";
import { centroid, circlePoints, distance, insidePolygon, pathLength, readPdfScales, type PdfScaleRegion, type Pt } from "./measure-math.ts";

export const LAYER_NAME = "Mål (ArkiPDF)";
/** Laget het dette før appen fikk navnet ArkiPDF. */
const OLD_LAYER_NAMES = ["Mål (Blad)"];

/** Om et lag i PDF-en er laget med våre mål (også fra tidligere versjoner). */
export function isMeasureLayer(name: string | null | undefined): boolean {
  return name === LAYER_NAME || OLD_LAYER_NAMES.includes(name ?? "");
}
const KEY = "BladMeasure";
/** Standardfargen på mål (oransje). */
export const DEFAULT_COLOR = "#d9480f";

export type Kind = "distance" | "length" | "area" | "circle";
const KINDS: Kind[] = ["distance", "length", "area", "circle"];

export interface ScaleData {
  metersPerPoint: number;
  label: string;
}

export interface StoredMeasurement {
  page: number;
  kind: Kind;
  /** Sirkel: sentrum og et punkt på omkretsen. Ellers hjørnene. */
  points: Pt[];
  fixed: ScaleData | null;
  name?: string;
  /** Farge som «#rrggbb» (mangler: standardfargen). */
  color?: string;
}

export interface MeasureFileData {
  scales: Map<number, PdfScaleRegion[]>;
  /** Sider med `UserUnit` (én enhet er så mange punkter på arket). */
  userUnits: Map<number, number>;
  measurements: StoredMeasurement[];
  pageScales: Map<number, ScaleData>;
  defaultScale: ScaleData | null;
}

/** Et mål som skal skrives, med ferdig formaterte etiketter. */
export interface WritableMeasurement extends StoredMeasurement {
  /** Målestokken som gjaldt da målet ble lagret (for «Measure»-oppføringen). */
  metersPerPoint: number | null;
  scaleLabel: string | null;
  text: string;
  subText?: string;
  /** Lengden på hver side (lengde og areal), i samme rekkefølge som sidene. */
  sideTexts?: string[];
}

export function textOf(obj: unknown): string | null {
  if (obj instanceof PDFString || obj instanceof PDFHexString) return obj.decodeText();
  return null;
}

function isBladAnnot(dict: PDFDict | undefined): boolean {
  return !!dict && dict.has(PDFName.of(KEY));
}

/** Leser innebygd målestokk, lagrede mål og målestokkvalg. */
export async function readMeasureData(bytes: Uint8Array): Promise<MeasureFileData> {
  const scales = await readPdfScales(bytes);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const measurements: StoredMeasurement[] = [];
  const userUnits = new Map<number, number>();
  doc.getPages().forEach((page, index) => {
    const unit = page.node.lookup(PDFName.of("UserUnit"));
    if (unit instanceof PDFNumber && unit.asNumber() > 0 && unit.asNumber() !== 1) userUnits.set(index, unit.asNumber());
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const dict = annots.lookupMaybe(i, PDFDict);
      const raw = textOf(dict?.lookup(PDFName.of(KEY)));
      if (!raw) continue;
      try {
        const d = JSON.parse(raw);
        if (!KINDS.includes(d.kind) || !Array.isArray(d.points)) continue;
        const points = (d.points as unknown[]).filter((p): p is Pt => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
        if (points.length < 2) continue;
        const m: StoredMeasurement = { page: index, kind: d.kind, points: d.kind === "circle" ? points.slice(0, 2) : points, fixed: validScale(d.fixed) };
        if (typeof d.name === "string" && d.name.trim()) m.name = d.name.trim().slice(0, 200);
        if (typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color)) m.color = d.color.toLowerCase();
        measurements.push(m);
      } catch {
        /* Ødelagt oppføring hoppes over. */
      }
    }
  });

  const pageScales = new Map<number, ScaleData>();
  let defaultScale: ScaleData | null = null;
  const settings = textOf(doc.catalog.lookup(PDFName.of(KEY)));
  if (settings) {
    try {
      const s = JSON.parse(settings);
      for (const [page, scale] of Array.isArray(s.pageScales) ? s.pageScales : []) {
        const v = validScale(scale);
        if (v && Number.isInteger(page)) pageScales.set(page, v);
      }
      defaultScale = validScale(s.defaultScale);
    } catch {
      /* ignorer */
    }
  }
  return { scales, userUnits, measurements, pageScales, defaultScale };
}

function validScale(s: unknown): ScaleData | null {
  const v = s as ScaleData | null;
  return v && typeof v.metersPerPoint === "number" && v.metersPerPoint > 0 && typeof v.label === "string" ? { metersPerPoint: v.metersPerPoint, label: v.label } : null;
}

/** Skriver målene inn i PDF-en (erstatter mål som er lagret tidligere). */
export async function writeMeasurements(
  bytes: Uint8Array,
  items: WritableMeasurement[],
  pageScales: Map<number, ScaleData>,
  defaultScale: ScaleData | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error("Fila er kryptert og kan ikke endres.");
  const ctx = doc.context;
  const pages = doc.getPages();

  // Fjern mål som er lagret tidligere (og utseendet deres) før de nye legges inn.
  for (const page of pages) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep: Array<PDFRef | PDFDict> = [];
    let removed = false;
    for (let i = 0; i < annots.size(); i++) {
      const raw = annots.get(i);
      const dict = annots.lookupMaybe(i, PDFDict);
      if (!isBladAnnot(dict)) {
        keep.push(raw as PDFRef);
        continue;
      }
      removed = true;
      const ap = dict!.lookupMaybe(PDFName.of("AP"), PDFDict)?.get(PDFName.of("N"));
      if (ap instanceof PDFRef) ctx.delete(ap);
      if (raw instanceof PDFRef) ctx.delete(raw);
    }
    if (removed) {
      if (keep.length) page.node.set(PDFName.of("Annots"), ctx.obj(keep));
      else page.node.delete(PDFName.of("Annots"));
    }
  }

  const layer = items.length ? ensureLayer(doc, LAYER_NAME, isMeasureLayer) : null;
  const font = items.length ? await doc.embedFont(StandardFonts.Helvetica) : null;

  items.forEach((m, n) => {
    const page = pages[m.page];
    if (!page || !layer || !font) return;
    const { width, height } = page.getSize();
    const size = Math.max(7, Math.min(20, Math.hypot(width, height) / 220));
    const ap = appearance(m, font, size);
    const [x1, y1, x2, y2] = ap.bbox;
    const stream = ctx.formXObject(ap.ops, {
      BBox: [x1, y1, x2, y2],
      Matrix: [1, 0, 0, 1, 0, 0],
      Resources: { Font: { Helv: font.ref }, ExtGState: { GSa: { Type: "ExtGState", ca: 0.14 } } },
    });
    const apRef = ctx.register(stream);
    const subtype = m.kind === "distance" ? "Line" : m.kind === "length" ? "PolyLine" : "Polygon";
    const flat = outline(m).flat();
    const contents = (m.name ? `${m.name}: ` : "") + (m.subText ? `${m.text} (${m.subText})` : m.text);
    const dict: Record<string, unknown> = {
      Type: "Annot",
      Subtype: subtype,
      Rect: [x1, y1, x2, y2],
      Contents: PDFHexString.fromText(contents),
      NM: PDFString.of(`arkipdf-mal-${Date.now().toString(36)}-${n}`),
      T: PDFHexString.fromText("ArkiPDF"),
      F: 4,
      C: rgb(m.color),
      BS: { W: 1.5, S: "S" },
      IT: m.kind === "distance" ? "LineDimension" : m.kind === "length" ? "PolyLineDimension" : "PolygonDimension",
      OC: layer,
      AP: { N: apRef },
      [KEY]: PDFHexString.fromText(JSON.stringify({ v: 1, kind: m.kind, points: m.points, fixed: m.fixed, name: m.name || undefined, color: m.color || undefined })),
    };
    if (m.name) dict.Subj = PDFHexString.fromText(m.name);
    if (m.kind === "distance") dict.L = flat;
    else dict.Vertices = flat;
    if (m.metersPerPoint) {
      dict.Measure = {
        Type: "Measure",
        Subtype: "RL",
        R: PDFHexString.fromText(m.scaleLabel ?? ""),
        X: [{ Type: "NumberFormat", U: PDFString.of("m"), C: m.metersPerPoint, D: 100 }],
        D: [{ Type: "NumberFormat", U: PDFString.of("m"), C: 1, D: 100 }],
        A: [{ Type: "NumberFormat", U: PDFString.of("m2"), C: 1, D: 100 }],
      };
    }
    page.node.addAnnot(ctx.register(ctx.obj(dict as never)));
  });

  // Målestokkvalg per side, så de er på plass neste gang fila åpnes.
  const settings = { v: 1, pageScales: [...pageScales], defaultScale };
  doc.catalog.set(PDFName.of(KEY), PDFHexString.fromText(JSON.stringify(settings)));
  return doc.save();
}

/**
 * Finner eller lager et lag (f.eks. «Mål (ArkiPDF)») og returnerer referansen.
 * Et lag som `isOurs` kjenner igjen under et gammelt navn, får det nye.
 */
export function ensureLayer(doc: PDFDocument, name: string, isOurs: (name: string | null) => boolean): PDFRef {
  const ctx = doc.context;
  let props = doc.catalog.lookupMaybe(PDFName.of("OCProperties"), PDFDict);
  if (!props) {
    props = ctx.obj({ OCGs: [], D: { Name: PDFString.of("Standard"), Order: [], ON: [] } }) as PDFDict;
    doc.catalog.set(PDFName.of("OCProperties"), props);
  }
  let ocgs = props.lookupMaybe(PDFName.of("OCGs"), PDFArray);
  if (!ocgs) {
    ocgs = ctx.obj([]) as PDFArray;
    props.set(PDFName.of("OCGs"), ocgs);
  }
  for (let i = 0; i < ocgs.size(); i++) {
    const ref = ocgs.get(i);
    const g = ocgs.lookupMaybe(i, PDFDict);
    if (ref instanceof PDFRef && g && isOurs(textOf(g.lookup(PDFName.of("Name"))))) {
      g.set(PDFName.of("Name"), PDFHexString.fromText(name));
      return ref;
    }
  }
  const ref = ctx.register(ctx.obj({ Type: "OCG", Name: PDFHexString.fromText(name) }));
  ocgs.push(ref);
  let d = props.lookupMaybe(PDFName.of("D"), PDFDict);
  if (!d) {
    d = ctx.obj({ Order: [], ON: [] }) as PDFDict;
    props.set(PDFName.of("D"), d);
  }
  for (const k of ["Order", "ON"]) {
    let arr = d.lookupMaybe(PDFName.of(k), PDFArray);
    if (!arr) {
      arr = ctx.obj([]) as PDFArray;
      d.set(PDFName.of(k), arr);
    }
    arr.push(ref);
  }
  return ref;
}

/** Tegner linjer, flate og etikett som PDF-operatorer (sidens koordinater). */
function appearance(m: WritableMeasurement, font: PDFFont, size: number): { ops: PDFOperator[]; bbox: [number, number, number, number] } {
  const pts = outline(m);
  const COLOR = rgb(m.color);
  const ops: PDFOperator[] = [pushGraphicsState(), setLineJoin(1)];
  const path = () => {
    ops.push(moveTo(pts[0][0], pts[0][1]));
    for (let i = 1; i < pts.length; i++) ops.push(lineTo(pts[i][0], pts[i][1]));
    if (m.kind !== "distance" && m.kind !== "length") ops.push(closePath());
  };
  if (m.kind !== "distance" && m.kind !== "length") {
    ops.push(pushGraphicsState(), setGraphicsState("GSa"), setFillingRgbColor(...COLOR));
    path();
    ops.push(fill(), popGraphicsState());
  }
  ops.push(setStrokingRgbColor(...COLOR), setLineWidth(Math.max(0.75, size / 10)));
  path();
  ops.push(stroke());

  // Sidemål: små bokser rett utenfor hver side (utenfor figuren for areal).
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const sideSize = size * 0.7;
  const sidePad = sideSize * 0.3;
  (m.sideTexts ?? []).forEach((text, i) => {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = distance(a, b);
    const w = font.widthOfTextAtSize(text, sideSize) + sidePad * 2;
    const hgt = sideSize * 1.2 + sidePad;
    // Korte sider får ingen etikett (den ville dekket siden).
    if (!text || len < w + sideSize) return;
    let nx = -(b[1] - a[1]) / len;
    let ny = (b[0] - a[0]) / len;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (m.kind === "area" && insidePolygon([mid[0] + nx * 0.01, mid[1] + ny * 0.01], pts)) [nx, ny] = [-nx, -ny];
    const off = sideSize * 0.3 + Math.abs(nx) * (w / 2) + Math.abs(ny) * (hgt / 2);
    const cx = mid[0] + nx * off;
    const cy = mid[1] + ny * off;
    const sx = cx - w / 2;
    const sy = cy - hgt / 2;
    ops.push(setFillingRgbColor(1, 1, 1), rectangle(sx, sy, w, hgt), fill());
    ops.push(setStrokingRgbColor(...COLOR), setLineWidth(sideSize / 16), rectangle(sx, sy, w, hgt), stroke());
    ops.push(setFillingRgbColor(0.1, 0.12, 0.12), beginText(), setFontAndSize("Helv", sideSize));
    ops.push(moveText(sx + sidePad, sy + sidePad / 2 + sideSize * 0.25), showText(font.encodeText(text)), endText());
    xs.push(sx, sx + w);
    ys.push(sy, sy + hgt);
  });

  // Etikett: hvit boks med kant, eventuelt navn, verdien og omkrets under.
  const at = m.kind === "area" ? centroid(pts) : m.kind === "circle" ? m.points[0] : midpointOf(pts);
  const small = size * 0.8;
  const lines: Array<{ text: string; size: number; color: [number, number, number] }> = [];
  const name = m.name ? encodable(font, m.name) : "";
  if (name) lines.push({ text: name, size: small, color: COLOR });
  lines.push({ text: m.text, size, color: [0.1, 0.12, 0.12] });
  if (m.subText) lines.push({ text: m.subText, size: small, color: [0.36, 0.4, 0.39] });
  const pad = size * 0.35;
  const bw = Math.max(...lines.map((l) => font.widthOfTextAtSize(l.text, l.size))) + pad * 2;
  const bh = lines.reduce((s, l) => s + l.size * 1.2, 0) + pad;
  const bx = at[0] - bw / 2;
  const by = at[1] - bh / 2;
  ops.push(setFillingRgbColor(1, 1, 1), rectangle(bx, by, bw, bh), fill());
  ops.push(setStrokingRgbColor(...COLOR), setLineWidth(size / 14), rectangle(bx, by, bw, bh), stroke());
  let y = by + bh - pad / 2;
  for (const l of lines) {
    y -= l.size * 1.2;
    const w = font.widthOfTextAtSize(l.text, l.size);
    ops.push(setFillingRgbColor(...l.color), beginText(), setFontAndSize("Helv", l.size));
    ops.push(moveText(at[0] - w / 2, y + l.size * 0.25), showText(font.encodeText(l.text)), endText());
  }
  ops.push(popGraphicsState());

  xs.push(bx, bx + bw);
  ys.push(by, by + bh);
  const margin = size / 4 + 2;
  return { ops, bbox: [Math.min(...xs) - margin, Math.min(...ys) - margin, Math.max(...xs) + margin, Math.max(...ys) + margin] };
}

function midpointOf(points: Pt[]): Pt {
  const total = pathLength(points);
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = distance(points[i - 1], points[i]);
    if (acc + seg >= total / 2) {
      const t = seg ? (total / 2 - acc) / seg : 0;
      return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
    }
    acc += seg;
  }
  return points[0];
}

/** Linjene som tegnes: hjørnene, eller punkter rundt sirkelen. */
function outline(m: StoredMeasurement): Pt[] {
  return m.kind === "circle" ? circlePoints(m.points[0], distance(m.points[0], m.points[1]), 72) : m.points;
}

function rgb(hex: string | undefined): [number, number, number] {
  const v = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : DEFAULT_COLOR;
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** Bytter ut tegn standardfonten ikke har (f.eks. emoji) med «?». */
function encodable(font: PDFFont, s: string): string {
  const ok = new Set(font.getCharacterSet());
  return [...s].map((c) => (ok.has(c.codePointAt(0)!) ? c : "?")).join("");
}
