// Sladding: alt innhold under de merkede områdene fjernes fra fila for godt,
// og områdene dekkes med svart.
//
// - Tekst fjernes tegn for tegn: tegn som står i et område, byttes ut med en
//   ren forflytning, så resten av linjen står der den stod. Også usynlig tekst
//   (OCR, skjulte lag) fjernes.
// - Bilder får pikslene i området svertet i selve bildet. Bilder vi ikke kan
//   lese, og bilder som ligger helt inne i et område, fjernes.
// - Figurer (streker og flater) som ligger helt inne i et område, fjernes. Ligger
//   de delvis i området, skjæres delen inne i området bort (se redact-geom.ts).
// - Kommentarer og skjemafelt som berører et område, fjernes.
//   Svar og popup-vinduer til dem følger med.
// - Skjulte kopier av innholdet fjernes: miniatyrbilder av sidene,
//   Illustrator-data (PieceInfo), skjemadata i XFA, tekst for skjermlesere og
//   kopiering (ActualText, Alt) som hører til det som er fjernet, og alt som ikke
//   lenger brukes.
//
// Sladding i to trinn: merkingene kan også lagres som sladdemerker (Redact-
// kommentarer, PDF 1.7 12.5.6.23) uten at noe fjernes. Mottakeren ser da hva som
// er foreslått sladdet, og kan endre og låse sladdingen i Acrobat Pro («Bruk
// sladding») eller i ArkiPDF. Innholdet under står i fila til sladdingen låses.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
} from "pdf-lib";
import { collectGarbage, stripHidden, colorSpace, defaultDecode, filterNames, flateImage, jpegStream, pixels, type ImageCodec } from "./compress.ts";
import type { Pt } from "./measure-math.ts";
import { areaTouches, ccw, cutPolyline, flatten, lineTouches, subtractQuad, type Seg, type Subpath } from "./redact-geom.ts";
import { IDENTITY, applyEdits, apply, fmt, fontInfo, mul, pageContent, parseContent, type FontInfo, type Matrix, type Op } from "./textedit-pdf.ts";

/** Område i PDF-koordinater: [x0, y0, x1, y1] med x0 < x1 og y0 < y1. */
export type Rect = [number, number, number, number];

export interface RedactArea {
  page: number;
  rect: Rect;
}

export interface RedactStats {
  /** Tegn som er fjernet. */
  glyphs: number;
  /** Bilder som er svertet eller fjernet. */
  images: number;
  /** Figurer som er fjernet, eller der delen i et område er skåret bort. */
  paths: number;
  /** Kommentarer og skjemafelt som er fjernet. */
  annotations: number;
}

const N = (s: string) => PDFName.of(s);
type Edit = { start: number; end: number; text: string };

const inside = (p: Pt, r: Rect, tol = 0.01) => p[0] >= r[0] - tol && p[0] <= r[2] + tol && p[1] >= r[1] - tol && p[1] <= r[3] + tol;
const bbox = (pts: Pt[]): Rect => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return null;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

const hex = (bytes: number[]) => `<${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}>`;

interface Ctx {
  doc: PDFDocument;
  rects: Rect[];
  stats: RedactStats;
  codec: ImageCodec;
  /** Merket innhold (MCID) på siden der noe er fjernet, for å finne beskrivelsene i strukturtreet. */
  mcids: Set<number>;
}

/** Teksttilstand og mønster som gjelder; q lagrer dem og Q henter dem tilbake. */
interface GState {
  font: FontInfo | null;
  fs: number;
  tc: number;
  tw: number;
  th: number;
  tl: number;
  rise: number;
  fill: string | null;
  stroke: string | null;
}
const START: GState = { font: null, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, fill: null, stroke: null };

/** Så dypt kan skjemaer ligge i hverandre. Dypere (eller i ring) fjernes det i stedet. */
const MAX_DEPTH = 32;

interface Result {
  edits: Edit[];
  /** Nye ressurser når skjemaer eller bilder måtte kopieres (så bare denne siden endres). */
  resources: PDFDict | null;
}

const PATH_OPS = new Set(["m", "l", "c", "v", "y", "re", "h", "W", "W*", "S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);

const pathText = (sp: Subpath): string =>
  [`${fmt(sp.start[0])} ${fmt(sp.start[1])} m`, ...sp.segs.map((s) => (s.kind === "l" ? `${fmt(s.p[0])} ${fmt(s.p[1])} l` : `${[...s.c1, ...s.c2, ...s.p].map(fmt).join(" ")} c`)), ...(sp.closed ? ["h"] : [])].join(" ");
const polyText = (pts: Pt[], closed: boolean): string => [`${fmt(pts[0][0])} ${fmt(pts[0][1])} m`, ...pts.slice(1).map((p) => `${fmt(p[0])} ${fmt(p[1])} l`), ...(closed ? ["h"] : [])].join(" ");

/**
 * Figuren med delene inne i områdene skåret bort, som nytt innhold (bane og
 * tegneoperator), eller null når figuren ikke berører noe område likevel.
 */
function cutPath(subpaths: Subpath[], paint: string, ctm: Matrix, rects: Rect[]): string | null {
  const inv = invert(ctm);
  if (!inv || !subpaths.length) return null;
  // Områdene i figurens egne koordinater.
  const quads = rects.map((r) => ccw([apply(inv, r[0], r[1]), apply(inv, r[2], r[1]), apply(inv, r[2], r[3]), apply(inv, r[0], r[3])]));
  // Kurver deles i biter på omtrent 1 pt på siden (maks 64 per kurve).
  const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) || 1;
  const steps = (len: number) => Math.min(64, Math.max(4, Math.ceil(len * scale)));
  const fill = ["f", "F", "f*", "B", "B*", "b", "b*"].includes(paint);
  const strokes = ["S", "s", "B", "B*", "b", "b*"].includes(paint);
  const closeStroke = paint === "s" || paint === "b" || paint === "b*";
  let touched = false;

  const fillParts: string[] = [];
  if (fill) {
    for (const sp of subpaths) {
      const poly = flatten({ ...sp, closed: true }, steps);
      if (poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1]) poly.pop();
      const hit = poly.length >= 3 && quads.some((q) => areaTouches(poly, q));
      if (!hit) {
        fillParts.push(pathText(sp));
        continue;
      }
      touched = true;
      let pieces = [poly];
      for (const q of quads) pieces = pieces.flatMap((p) => (areaTouches(p, q) ? subtractQuad(p, q) : [p]));
      for (const p of pieces) fillParts.push(polyText(p, true));
    }
  }
  const strokeParts: string[] = [];
  if (strokes) {
    for (const sp of subpaths) {
      const closed = sp.closed || closeStroke;
      const line = flatten({ ...sp, closed }, steps);
      if (!quads.some((q) => lineTouches(line, q))) {
        strokeParts.push(pathText({ ...sp, closed }));
        continue;
      }
      touched = true;
      for (const piece of cutPolyline(line, quads)) strokeParts.push(polyText(piece, false));
    }
  }
  if (!touched) return null;
  const fillOp = paint === "F" || paint === "f" || paint === "B" || paint === "b" ? "f" : "f*";
  const out: string[] = [];
  if (fill && fillParts.length) out.push(`${fillParts.join(" ")} ${fillOp}`);
  if (strokes && strokeParts.length) out.push(`${strokeParts.join(" ")} S`);
  return out.join("\n");
}

/** Tekst som gjengir innholdet for skjermlesere og kopiering. */
const TEXT_KEYS = ["ActualText", "Alt", "E"];

const streamData = (s: PDFRawStream) => (s.dict.has(N("Filter")) ? decodePDFRawStream(s).decode() : s.contents);
const numbers = (a: PDFArray | undefined): number[] => a?.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0)) ?? [];

/** Kopi av et skjema eller mønster med nytt innhold. */
function copyStream(ctx: PDFDocument["context"], from: PDFRawStream, content: Uint8Array, resources: PDFDict | null): PDFRef {
  const copy = ctx.flateStream(content);
  for (const [k, v] of from.dict.entries()) if (!["/Filter", "/DecodeParms", "/Length", "/PieceInfo", "/Metadata"].includes(k.toString())) copy.dict.set(k, v);
  if (resources) copy.dict.set(N("Resources"), resources);
  return ctx.register(copy);
}

/** Skjemaet uten innholdet i områdene: "keep" (urørt), "gone" (alt er fjernet) eller en ny kopi. */
async function cutForm(c: Ctx, xo: PDFRawStream, res: PDFDict | undefined, ctm: Matrix, depth: number, g: GState): Promise<"keep" | "gone" | PDFRef> {
  const m = numbers(xo.dict.lookupMaybe(N("Matrix"), PDFArray));
  const formCtm = mul((m.length === 6 ? m : IDENTITY) as Matrix, ctm);
  const b = numbers(xo.dict.lookupMaybe(N("BBox"), PDFArray));
  if (b.length === 4) {
    const box = bbox([apply(formCtm, b[0], b[1]), apply(formCtm, b[2], b[1]), apply(formCtm, b[2], b[3]), apply(formCtm, b[0], b[3])]);
    if (!c.rects.some((r) => overlaps(box, r))) return "keep";
    if (c.rects.some((r) => inside([box[0], box[1]], r) && inside([box[2], box[3]], r))) return "gone";
  }
  if (depth >= MAX_DEPTH) return "gone";
  let content: Uint8Array;
  try {
    content = streamData(xo);
  } catch {
    // Uleselig skjema i området: fjern det heller enn å la innholdet stå.
    return "gone";
  }
  const inner = await processStream(c, content, xo.dict.lookupMaybe(N("Resources"), PDFDict) ?? res, formCtm, depth + 1, g);
  if (!inner.edits.length && !inner.resources) return "keep";
  return copyStream(c.doc.context, xo, applyEdits(content, inner.edits), inner.resources);
}

async function processStream(c: Ctx, data: Uint8Array, resources: PDFDict | undefined, start: Matrix, depth: number, g0: GState = START): Promise<Result> {
  const ctx = c.doc.context;
  const ops = parseContent(data);
  const edits: Edit[] = [];
  let res = resources;
  let resCopied = false;
  const fonts = res?.lookupMaybe(N("Font"), PDFDict);
  const fontCache = new Map<string, FontInfo | null>();
  const getFont = (name: string) => {
    if (!fontCache.has(name)) {
      const d = fonts?.lookupMaybe(N(name), PDFDict);
      fontCache.set(name, d ? fontInfo(d) : null);
    }
    return fontCache.get(name) ?? null;
  };
  /** Egen kopi av en ressursordbok (XObject, Pattern …), så bare dette innholdet endres. */
  const copiedKinds = new Set<string>();
  const ownResources = (kind: string): PDFDict => {
    if (!resCopied || !res) {
      res = res ? res.clone(ctx) : ctx.obj({});
      resCopied = true;
    }
    if (!copiedKinds.has(kind)) {
      res.set(N(kind), (res.lookupMaybe(N(kind), PDFDict) ?? ctx.obj({})).clone(ctx));
      copiedKinds.add(kind);
    }
    return res.lookupMaybe(N(kind), PDFDict)!;
  };
  /** Legger en endret kopi i ressursene og gir navnet. */
  const addResource = (kind: string, base: string, obj: PDFRef): string => {
    const own = ownResources(kind);
    let k = 1;
    while (own.has(N(`${base}_s${k}`))) k++;
    own.set(N(`${base}_s${k}`), obj);
    return `${base}_s${k}`;
  };

  /** Merket innhold (BDC … EMC) vi er inne i, og om noe i det er fjernet. */
  const marked: Array<{ op: Op; hit: boolean }> = [];
  const edit = (e: Edit) => {
    edits.push(e);
    for (const m of marked) m.hit = true;
  };
  /** Er noe fjernet i merket innhold, fjernes også teksten som gjengir det. */
  const endMarked = (m: { op: Op; hit: boolean } | undefined) => {
    const props = m?.hit && m.op.op === "BDC" ? m.op.args[1] : undefined;
    if (props?.t === "other") {
      const id = /\/MCID\s+(\d+)/.exec(latin1.decode(data.subarray(props.s, props.e)))?.[1];
      if (id) c.mcids.add(Number(id));
      edits.push({ start: props.s, end: props.e, text: id ? `<</MCID ${id}>>` : "<<>>" });
    } else if (props?.t === "name") {
      const d = res?.lookupMaybe(N("Properties"), PDFDict)?.lookupMaybe(N(props.v), PDFDict);
      const id = d?.lookup(N("MCID"));
      if (id instanceof PDFNumber) c.mcids.add(id.asNumber());
      if (d && TEXT_KEYS.some((k) => d.has(N(k)))) {
        const clean = d.clone(ctx);
        for (const k of TEXT_KEYS) clean.delete(N(k));
        ownResources("Properties").set(N(props.v), clean);
      }
    }
  };

  /** XObject-navnene innholdet fortsatt bruker (resten fjernes fra ressursene). */
  const usedX = new Set<string>();
  let ctm = start;
  const stack: Array<{ ctm: Matrix; g: GState }> = [];
  let tm: Matrix = IDENTITY;
  let tlm: Matrix = IDENTITY;
  let { font, fs, tc, tw, th, tl, rise, fill, stroke: line } = g0;
  const gstate = (): GState => ({ font, fs, tc, tw, th, tl, rise, fill, stroke: line });
  /** Mønstrene i figurer som er fjernet eller skåret til, med utstrekningen av figurene. */
  const patterns = new Map<string, Rect[]>();
  const pathCut = (paint: string) => {
    const names = [/[fFbB]/.test(paint) && fill, /[sSbB]/.test(paint) && line];
    for (const name of names) if (name) patterns.set(name, [...(patterns.get(name) ?? []), bbox(pathPts)]);
  };
  /** Grafikktilstander (gs) som er byttet ut, og de som fortsatt brukes. */
  const replacedGs = new Set<string>();
  const usedGs = new Set<string>();
  // Figuren som bygges: byte-posisjon der den starter, punktene, og om den er en klippebane.
  let pathStart: number | null = null;
  let pathPts: Pt[] = [];
  let pathClip = false;
  // Den samme figuren i egne koordinater, delbane for delbane (for å skjære bort deler av den).
  let subpaths: Subpath[] = [];
  let cur: Subpath | null = null;
  // Andre operatorer midt i figuren (f.eks. linjeavslutning, J): beholdes når figuren skrives om.
  let between: string[] = [];
  const latin1 = new TextDecoder("latin1");
  const curPoint = (): Pt => (cur ? (cur.segs.length ? cur.segs[cur.segs.length - 1].p : cur.start) : [0, 0]);
  const addSeg = (seg: Seg) => {
    // Etter h (eller uten m) fortsetter figuren fra startpunktet i en ny delbane.
    if (!cur || cur.closed) {
      cur = { start: cur ? cur.start : [0, 0], segs: [], closed: false };
      subpaths.push(cur);
    }
    cur.segs.push(seg);
  };

  const nextLine = () => {
    tlm = mul([1, 0, 0, 1, 0, -tl], tlm);
    tm = tlm;
  };

  /** Viser tekst; tegn i et område byttes ut med en forflytning. */
  const show = (op: Op, parts: Array<Uint8Array | number>, prefix: string) => {
    const trm = mul(tm, ctm);
    const out: Array<number[] | number> = [];
    let changed = false;
    // Avstanden langs teksten: bortover, eller nedover i loddrett skrift.
    let x = 0;
    const vertical = !!font?.vertical;
    const along = vertical ? 1 : th;
    const pushNum = (n: number) => {
      const last = out[out.length - 1];
      if (typeof last === "number") out[out.length - 1] = last + n;
      else out.push(n);
    };
    const pushGlyph = (bytes: number[]) => {
      const last = out[out.length - 1];
      if (Array.isArray(last)) last.push(...bytes);
      else out.push([...bytes]);
    };
    for (const p of parts) {
      if (typeof p === "number") {
        pushNum(p);
        x += (-p / 1000) * fs * along;
        continue;
      }
      const step = font?.twoByte ? 2 : 1;
      for (let k = 0; k + step - 1 < p.length; k += step) {
        const code = step === 2 ? (p[k] << 8) | p[k + 1] : p[k];
        const w = font ? font.width(code) : 0.5;
        const adv = ((vertical ? -1 : w) * fs + tc + (step === 1 && code === 32 ? tw : 0)) * along;
        // Midt i tegnet, litt over grunnlinjen.
        const center = vertical ? apply(trm, 0, rise + x - fs * 0.53) : apply(trm, x + (w * fs * th) / 2, rise + fs * 0.35);
        if (c.rects.some((r) => inside(center, r))) {
          changed = true;
          c.stats.glyphs++;
          if (fs * along) pushNum((-adv * 1000) / (fs * along));
        } else pushGlyph(Array.from(p.subarray(k, k + step)));
        x += adv;
      }
    }
    if (changed) {
      const arr = out.map((o) => (typeof o === "number" ? fmt(o) : hex(o))).join(" ");
      edit({ start: op.start, end: op.end, text: `${prefix}[${arr}] TJ` });
    }
    tm = mul(vertical ? [1, 0, 0, 1, 0, x] : [1, 0, 0, 1, x, 0], tm);
  };

  for (const op of ops) {
    if (pathStart !== null && !PATH_OPS.has(op.op)) between.push(latin1.decode(data.subarray(op.start, op.end)));
    const a = op.args;
    const nums = a.map((t) => (t.t === "num" ? t.v : NaN));
    const pt = (i: number): Pt => apply(ctm, nums[i], nums[i + 1]);
    switch (op.op) {
      case "q":
        stack.push({ ctm, g: gstate() });
        break;
      case "Q": {
        const s = stack.pop();
        if (s) {
          ctm = s.ctm;
          ({ font, fs, tc, tw, th, tl, rise, fill, stroke: line } = s.g);
        }
        break;
      }
      // Farge eller mønster
      case "scn":
      case "sc":
      case "cs":
      case "g":
      case "rg":
      case "k": {
        const last = a[a.length - 1];
        fill = op.op === "scn" && last?.t === "name" ? last.v : null;
        break;
      }
      case "SCN":
      case "SC":
      case "CS":
      case "G":
      case "RG":
      case "K": {
        const last = a[a.length - 1];
        line = op.op === "SCN" && last?.t === "name" ? last.v : null;
        break;
      }
      // Merket innhold
      case "BMC":
      case "BDC":
        marked.push({ op, hit: false });
        break;
      case "EMC":
        endMarked(marked.pop());
        break;
      // Grafikktilstand: kan sette skriften, og en myk maske tegnet av et skjema.
      case "gs": {
        if (a[0]?.t !== "name") break;
        const name = a[0].v;
        const gs = res?.lookupMaybe(N("ExtGState"), PDFDict)?.lookupMaybe(N(name), PDFDict);
        const f = gs?.lookupMaybe(N("Font"), PDFArray);
        const fd = f?.lookupMaybe(0, PDFDict);
        if (f && fd) {
          font = fontInfo(fd);
          fs = numbers(f)[1] ?? fs;
        }
        const mask = gs?.lookup(N("SMask"));
        const group = mask instanceof PDFDict ? mask.lookup(N("G")) : undefined;
        const cut = group instanceof PDFRawStream ? await cutForm(c, group, res, ctm, depth, START) : "keep";
        if (cut === "keep") {
          usedGs.add(name);
          break;
        }
        const newMask = (mask as PDFDict).clone(ctx);
        newMask.set(N("G"), cut === "gone" ? copyStream(ctx, group as PDFRawStream, new Uint8Array(), ctx.obj({})) : cut);
        const newGs = gs!.clone(ctx);
        newGs.set(N("SMask"), newMask);
        const newName = addResource("ExtGState", name, ctx.register(newGs));
        edits.push({ start: op.start, end: op.end, text: `/${newName} gs` });
        replacedGs.add(name);
        usedGs.add(newName);
        break;
      }
      // Innebygd bilde: dekker enhetskvadratet, som andre bilder. Berører det et område, fjernes hele.
      case "BI": {
        const box = bbox([apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 1, 1), apply(ctm, 0, 1)]);
        if (!c.rects.some((r) => overlaps(box, r))) break;
        edit({ start: op.start, end: op.end, text: "" });
        c.stats.images++;
        break;
      }
      case "cm":
        if (nums.length >= 6 && nums.slice(-6).every(Number.isFinite)) ctm = mul(nums.slice(-6) as Matrix, ctm);
        break;
      // Figurer
      case "m":
      case "l":
      case "c":
      case "v":
      case "y":
      case "re":
        if (pathStart === null) {
          pathStart = op.start;
          pathPts = [];
          pathClip = false;
          subpaths = [];
          cur = null;
          between = [];
        }
        if (op.op === "re" && nums.length >= 4) {
          const [x0, y0, w, h] = nums;
          pathPts.push(apply(ctm, x0, y0), apply(ctm, x0 + w, y0), apply(ctm, x0 + w, y0 + h), apply(ctm, x0, y0 + h));
          cur = { start: [x0, y0], segs: [{ kind: "l", p: [x0 + w, y0] }, { kind: "l", p: [x0 + w, y0 + h] }, { kind: "l", p: [x0, y0 + h] }], closed: true };
          subpaths.push(cur);
        } else {
          for (let i = 0; i + 1 < nums.length; i += 2) if (Number.isFinite(nums[i])) pathPts.push(pt(i));
          const P = (i: number): Pt => [nums[i], nums[i + 1]];
          if (nums.some((n) => !Number.isFinite(n))) subpaths = [];
          else if (op.op === "m" && nums.length >= 2) {
            cur = { start: P(0), segs: [], closed: false };
            subpaths.push(cur);
          } else if (op.op === "l" && nums.length >= 2) addSeg({ kind: "l", p: P(0) });
          else if (op.op === "c" && nums.length >= 6) addSeg({ kind: "c", c1: P(0), c2: P(2), p: P(4) });
          else if (op.op === "v" && nums.length >= 4) addSeg({ kind: "c", c1: curPoint(), c2: P(0), p: P(2) });
          else if (op.op === "y" && nums.length >= 4) addSeg({ kind: "c", c1: P(0), c2: P(2), p: P(2) });
        }
        break;
      case "h":
        if (cur) cur.closed = true;
        break;
      case "W":
      case "W*":
        pathClip = true;
        break;
      case "S":
      case "s":
      case "f":
      case "F":
      case "f*":
      case "B":
      case "B*":
      case "b":
      case "b*":
      case "n": {
        // En tegnet figur som ligger helt inne i et område, fjernes (ikke klippebaner).
        if (pathStart !== null && op.op !== "n" && !pathClip && pathPts.length) {
          const keep = between.length ? `${between.join("\n")}\n` : "";
          if (c.rects.some((r) => pathPts.every((p) => inside(p, r)))) {
            edit({ start: pathStart, end: op.end, text: keep });
            pathCut(op.op);
            c.stats.paths++;
          } else if (c.rects.some((r) => overlaps(bbox(pathPts), r))) {
            // Delvis i et område: skjær bort delen inne i området.
            const text = cutPath(subpaths, op.op, ctm, c.rects);
            if (text !== null) {
              edit({ start: pathStart, end: op.end, text: keep + text });
              pathCut(op.op);
              c.stats.paths++;
            }
          }
        }
        pathStart = null;
        pathPts = [];
        pathClip = false;
        subpaths = [];
        cur = null;
        between = [];
        break;
      }
      // Tekst
      case "BT":
        tm = tlm = IDENTITY;
        break;
      case "Tf":
        if (a[0]?.t === "name") font = getFont(a[0].v);
        if (Number.isFinite(nums[1])) fs = nums[1];
        break;
      case "Tc":
        if (Number.isFinite(nums[0])) tc = nums[0];
        break;
      case "Tw":
        if (Number.isFinite(nums[0])) tw = nums[0];
        break;
      case "Tz":
        if (Number.isFinite(nums[0])) th = nums[0] / 100;
        break;
      case "TL":
        if (Number.isFinite(nums[0])) tl = nums[0];
        break;
      case "Ts":
        if (Number.isFinite(nums[0])) rise = nums[0];
        break;
      case "Td":
      case "TD":
        if (Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
          if (op.op === "TD") tl = -nums[1];
          tlm = mul([1, 0, 0, 1, nums[0], nums[1]], tlm);
          tm = tlm;
        }
        break;
      case "Tm":
        if (nums.length >= 6 && nums.slice(-6).every(Number.isFinite)) tm = tlm = nums.slice(-6) as Matrix;
        break;
      case "T*":
        nextLine();
        break;
      case "Tj":
        if (a[0]?.t === "str") show(op, [a[0].v], "");
        break;
      case "TJ":
        if (a[0]?.t === "arr") show(op, a[0].v.flatMap((t): Array<Uint8Array | number> => (t.t === "str" ? [t.v] : t.t === "num" ? [t.v] : [])), "");
        break;
      case "'":
        nextLine();
        if (a[0]?.t === "str") show(op, [a[0].v], "T* ");
        break;
      case '"':
        if (Number.isFinite(nums[0])) tw = nums[0];
        if (Number.isFinite(nums[1])) tc = nums[1];
        nextLine();
        if (a[2]?.t === "str") show(op, [a[2].v], `${fmt(tw)} Tw ${fmt(tc)} Tc T* `);
        break;
      // Skjemaer og bilder
      case "Do": {
        if (a[0]?.t !== "name") break;
        const name = a[0].v;
        usedX.add(name);
        const ref = res?.lookupMaybe(N("XObject"), PDFDict)?.get(N(name));
        const xo = ref instanceof PDFRef ? ctx.lookup(ref) : null;
        if (!(xo instanceof PDFRawStream) || !(ref instanceof PDFRef)) break;
        const sub = xo.dict.get(N("Subtype"));
        if (sub === N("Form")) {
          const cut = await cutForm(c, xo, res, ctm, depth, gstate());
          if (cut === "keep") break;
          usedX.delete(name);
          if (cut === "gone") {
            edit({ start: op.start, end: op.end, text: "" });
            c.stats.paths++;
            break;
          }
          const copyName = addResource("XObject", name, cut);
          edit({ start: op.start, end: op.end, text: `/${copyName} Do` });
          usedX.add(copyName);
        } else if (sub === N("Image")) {
          const quad = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 1, 1), apply(ctm, 0, 1)];
          const box = bbox(quad);
          const hit = c.rects.filter((r) => overlaps(box, r));
          if (!hit.length) break;
          c.stats.images++;
          usedX.delete(name);
          if (hit.some((r) => quad.every((p) => inside(p, r)))) {
            edit({ start: op.start, end: op.end, text: "" });
            break;
          }
          const copy = await blackenImage(c, xo, ctm, hit);
          const copyName = copy ? addResource("XObject", name, copy) : null;
          if (copyName) usedX.add(copyName);
          edit({ start: op.start, end: op.end, text: copyName ? `/${copyName} Do` : "" });
        }
        break;
      }
    }
  }
  while (marked.length) endMarked(marked.pop());
  for (const [name, boxes] of patterns) {
    const copy = await cutPattern(c, res, name, start, boxes, depth);
    if (copy) ownResources("Pattern").set(N(name), copy);
  }
  if ([...replacedGs].some((k) => !usedGs.has(k))) {
    const own = ownResources("ExtGState");
    for (const k of replacedGs) if (!usedGs.has(k)) own.delete(N(k));
  }
  // Bilder og skjemaer som ikke lenger tegnes her, skal ikke henge igjen i
  // ressursene (da ville de fortsatt ligget i fila).
  const xs = res?.lookupMaybe(N("XObject"), PDFDict);
  if (edits.length && xs && xs.keys().some((k) => !usedX.has(k.decodeText()))) {
    const own = ownResources("XObject");
    for (const k of own.keys()) if (!usedX.has(k.decodeText())) own.delete(k);
  }
  return { edits, resources: resCopied ? res! : null };
}

/**
 * Mønsteret i en figur som berører et område, uten innholdet i områdene. Noen
 * programmer legger bilder og tekst i et mønster som dekker hele figuren. Null når
 * mønsteret kan stå: skravur (bare streker), eller en liten rute som gjentas
 * (det samme innholdet står da også utenfor området).
 */
async function cutPattern(c: Ctx, res: PDFDict | undefined, name: string, start: Matrix, boxes: Rect[], depth: number): Promise<PDFRef | null> {
  const p = res?.lookupMaybe(N("Pattern"), PDFDict)?.lookup(N(name));
  if (!(p instanceof PDFRawStream)) return null;
  const num = (k: string) => numbers(c.doc.context.obj([p.dict.lookup(N(k)) ?? 0]) as PDFArray)[0];
  const m = numbers(p.dict.lookupMaybe(N("Matrix"), PDFArray));
  const matrix = mul((m.length === 6 ? m : IDENTITY) as Matrix, start);
  const inv = invert(matrix);
  const b = numbers(p.dict.lookupMaybe(N("BBox"), PDFArray));
  const xs = Math.abs(num("XStep"));
  const ys = Math.abs(num("YStep"));
  if (!inv || b.length !== 4 || !xs || !ys) return null;
  let content: Uint8Array;
  try {
    content = streamData(p);
  } catch {
    return copyStream(c.doc.context, p, new Uint8Array(), null);
  }
  if (!parseContent(content).some((o) => ["Do", "BI", "Tj", "TJ", "'", '"'].includes(o.op))) return null;
  // Rutene som synes i figurene.
  const tiles = new Map<string, Matrix>();
  const range = (lo: number, hi: number, b0: number, b1: number, step: number) => [Math.ceil((lo - b1) / step + 0.01), Math.floor((hi - b0) / step - 0.01)];
  for (const r of boxes) {
    const [x0, y0, x1, y1] = bbox([apply(inv, r[0], r[1]), apply(inv, r[2], r[1]), apply(inv, r[2], r[3]), apply(inv, r[0], r[3])]);
    const [i0, i1] = range(x0, x1, Math.min(b[0], b[2]), Math.max(b[0], b[2]), xs);
    const [j0, j1] = range(y0, y1, Math.min(b[1], b[3]), Math.max(b[1], b[3]), ys);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4) return null;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) tiles.set(`${i},${j}`, mul([1, 0, 0, 1, i * xs, j * ys], matrix));
  }
  if (tiles.size > 4) return null;
  let own = p.dict.lookupMaybe(N("Resources"), PDFDict);
  let changed = false;
  for (const tile of tiles.values()) {
    const r = depth >= MAX_DEPTH ? null : await processStream(c, content, own, tile, depth + 1);
    content = r ? applyEdits(content, r.edits) : new Uint8Array();
    if (r?.resources) own = r.resources;
    changed ||= !r || r.edits.length > 0;
  }
  return changed ? copyStream(c.doc.context, p, content, own ?? null) : null;
}

/** Boksene (x0, y0, x1, y1) i piksler som områdene dekker i et bilde på w × h. */
type Regions = (w: number, h: number) => number[][];
const LOSSLESS = ["FlateDecode", "LZWDecode"];

function dictNumber(d: PDFDict | undefined, k: string, or = 0): number {
  const v = d?.lookup(N(k));
  return v instanceof PDFNumber ? v.asNumber() : or;
}

/** Dataene i et bilde som er pakket flere ganger (f.eks. Flate utenpå en JPEG), uten det ytterste. */
function innerData(c: Ctx, img: PDFRawStream, names: string[]): Uint8Array {
  if (names.length < 2) return img.contents;
  const ctx = c.doc.context;
  const all = img.dict.lookup(N("DecodeParms"));
  const outer = img.dict.clone(ctx);
  outer.set(N("Filter"), ctx.obj(names.slice(0, -1).map((f) => N(f))));
  if (all instanceof PDFArray) outer.set(N("DecodeParms"), ctx.obj(all.asArray().slice(0, -1)));
  else outer.delete(N("DecodeParms"));
  return decodePDFRawStream(PDFRawStream.of(outer, img.contents)).decode();
}

/**
 * De rå verdiene i et bilde uten tap (Flate, LZW, CCITT, JBIG2, JPEG 2000): `row` byte per
 * rad. Null når det ikke kan leses.
 */
async function samples(c: Ctx, img: PDFRawStream, w: number, h: number, channels: number, row: number): Promise<Uint8Array | null> {
  const d = img.dict;
  const names = filterNames(d);
  const last = names[names.length - 1];
  if (names.every((f) => LOSSLESS.includes(f))) {
    const px = row === w * channels ? pixels(img, w, h, channels) : pixels(img, row, h, 1);
    return px && new Uint8Array(px);
  }
  if (!c.codec.decode || !["CCITTFaxDecode", "JBIG2Decode", "JPXDecode"].includes(last)) return null;
  const all = d.lookup(N("DecodeParms"));
  const parms = all instanceof PDFArray ? all.lookup(names.length - 1) : all;
  const p = parms instanceof PDFDict ? parms : undefined;
  const data = innerData(c, img, names);
  const flag = (k: string) => p?.lookup(N(k))?.toString() === "true";
  let out: Uint8Array | null = null;
  if (last === "CCITTFaxDecode") {
    if (dictNumber(p, "Columns", 1728) !== w) return null;
    out = await c.codec.decode({ kind: "ccitt", data, width: w, height: h, k: dictNumber(p, "K"), endOfLine: flag("EndOfLine"), byteAlign: flag("EncodedByteAlign"), blackIs1: flag("BlackIs1"), rows: dictNumber(p, "Rows") });
  } else if (last === "JBIG2Decode") {
    const g = p?.lookup(N("JBIG2Globals"));
    out = await c.codec.decode({ kind: "jbig2", data, width: w, height: h, globals: g instanceof PDFRawStream ? streamData(g) : null });
  } else out = await c.codec.decode({ kind: "jpx", data, width: w, height: h, channels });
  return out && out.length >= row * h ? new Uint8Array(out.subarray(0, row * h)) : null;
}

/**
 * Bilder med færre enn 8 biter per kanal (svart-hvite skanninger, sjablonger og masker)
 * med områdene fylt. `fill` er verdien som gir svart (for sjablonger: gjennomsiktig).
 * Resten av bildet beholdes piksel for piksel, i samme oppløsning.
 */
async function fillPacked(c: Ctx, img: PDFRawStream, regions: Regions, channels: number, fill: 0 | 1): Promise<PDFRawStream | null> {
  const ctx = c.doc.context;
  const d = img.dict;
  const w = dictNumber(d, "Width");
  const h = dictNumber(d, "Height");
  const stencil = d.lookup(N("ImageMask"))?.toString() === "true";
  const jbig = filterNames(d).some((f) => f === "CCITTFaxDecode" || f === "JBIG2Decode");
  const bpc = stencil || jbig ? 1 : dictNumber(d, "BitsPerComponent");
  const bits = bpc * channels;
  if (!w || !h || ![1, 2, 4].includes(bpc) || bits > 8 || (jbig && channels !== 1)) return null;
  const row = Math.ceil((w * bits) / 8);
  const px = await samples(c, img, w, h, channels, row);
  if (!px) return null;
  // Omvendt Decode ([1 0]) bytter om på verdiene.
  const decode = d.lookupMaybe(N("Decode"), PDFArray);
  const dec = numbers(decode);
  const ones = dec.length >= 2 && dec[0] > dec[1] ? !fill : !!fill;
  for (const [x0, y0, x1, y1] of regions(w, h)) {
    const from = x0 * bits;
    const to = x1 * bits;
    if (to <= from) continue;
    const a = from >> 3;
    const b = (to - 1) >> 3;
    const first = 0xff >> (from & 7);
    const end = (0xff << (7 - ((to - 1) & 7))) & 0xff;
    for (let y = y0; y < y1; y++) {
      for (let i = a; i <= b; i++) {
        const m = (i === a ? first : 0xff) & (i === b ? end : 0xff);
        px[y * row + i] = ones ? px[y * row + i] | m : px[y * row + i] & ~m;
      }
    }
  }
  // Forskjellen fra raden over (PNG «Up») pakkes mye tettere enn pikslene selv.
  const up = new Uint8Array((row + 1) * h);
  for (let y = 0; y < h; y++) {
    up[y * (row + 1)] = 2;
    for (let i = 0; i < row; i++) up[y * (row + 1) + 1 + i] = px[y * row + i] - (y ? px[(y - 1) * row + i] : 0);
  }
  const out = ctx.flateStream(up, { DecodeParms: { Predictor: 15, Colors: channels, BitsPerComponent: bpc, Columns: w } });
  for (const k of ["Type", "Subtype", "Width", "Height", "ColorSpace", "ImageMask", "Decode", "Mask", "SMask", "Matte", "Intent", "Interpolate", "OC", "Name", "StructParent"]) {
    const v = d.get(N(k));
    if (v !== undefined) out.dict.set(N(k), v);
  }
  out.dict.set(N("BitsPerComponent"), PDFNumber.of(bpc));
  return out;
}

/**
 * Sverter områdene i en kopi av bildet. Null hvis bildet ikke kan leses
 * (da fjernes det i stedet).
 */
async function blackenImage(c: Ctx, img: PDFRawStream, ctm: Matrix, rects: Rect[]): Promise<PDFRef | null> {
  const ctx = c.doc.context;
  const d = img.dict;
  const w = dictNumber(d, "Width");
  const h = dictNumber(d, "Height");
  const inv = invert(ctm);
  if (!w || !h || !inv) return null;
  // Områdene i bildets piksler (bildet dekker enhetskvadratet, med y oppover).
  const regions: Regions = (w, h) =>
    rects.map((r) => {
      const uv = [apply(inv, r[0], r[1]), apply(inv, r[2], r[1]), apply(inv, r[2], r[3]), apply(inv, r[0], r[3])];
      const [u0, v0, u1, v1] = bbox(uv);
      return [Math.max(0, Math.floor(u0 * w)), Math.max(0, Math.floor((1 - v1) * h)), Math.min(w, Math.ceil(u1 * w)), Math.min(h, Math.ceil((1 - v0) * h))];
    });
  const paint = (px: Uint8Array | Uint8ClampedArray, ch: number, value: number) => {
    for (const [x0, y0, x1, y1] of regions(w, h))
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let k = 0; k < ch; k++) px[(y * w + x) * ch + k] = k === 3 ? 255 : value;
  };
  // Gjennomsiktigheten er et eget bilde, som kan vise det samme (f.eks. tekst uten bakgrunn).
  const cutMask = async (mask: PDFRawStream): Promise<PDFRawStream | null> => {
    const md = mask.dict;
    const mw = dictNumber(md, "Width");
    const mh = dictNumber(md, "Height");
    const packed = await fillPacked(c, mask, regions, 1, 1);
    if (packed) return packed;
    if (!mw || !mh || dictNumber(md, "BitsPerComponent", 8) !== 8 || !defaultDecode(md, { kind: "gray", channels: 1 })) return null;
    const f = filterNames(md);
    let gray: Uint8Array;
    if (f[f.length - 1] === "DCTDecode") {
      const rgba = await c.codec.resize({ jpeg: innerData(c, mask, f), width: mw, height: mh }, mw, mh);
      gray = Uint8Array.from({ length: mw * mh }, (_, i) => rgba[i * 4]);
    } else {
      const raw = await samples(c, mask, mw, mh, 1, mw);
      if (!raw) return null;
      gray = raw;
    }
    for (const [x0, y0, x1, y1] of regions(mw, mh)) for (let y = y0; y < y1; y++) if (x1 > x0) gray.fill(255, y * mw + x0, y * mw + x1);
    const out = flateImage(ctx, md, gray, mw, mh);
    const matte = md.get(N("Matte"));
    if (matte) out.dict.set(N("Matte"), matte);
    return out;
  };
  /** Ferdig bilde, uten andre utgaver av det og uten metadata. */
  const finish = (out: PDFRawStream, mask: PDFRawStream | null): PDFRef => {
    for (const k of ["Alternates", "OPI", "Metadata", "ID"]) out.dict.delete(N(k));
    if (mask) out.dict.set(N("SMask"), ctx.register(mask));
    if (stencil) out.dict.set(N("Mask"), ctx.register(stencil));
    return ctx.register(out);
  };
  let stencil: PDFRawStream | null = null;
  const filters = filterNames(d);
  try {
    // Sjablong: 1 er gjennomsiktig. Den svarte boksen legges over uansett.
    if (d.lookup(N("ImageMask"))?.toString() === "true") {
      const out = await fillPacked(c, img, regions, 1, 1);
      return out && finish(out, null);
    }
    // Egen maske: en sjablong, eller farger som er gjennomsiktige (kan ikke følge med over i en ny JPEG).
    const m = d.lookup(N("Mask"));
    if (m instanceof PDFRawStream) {
      stencil = await fillPacked(c, m, regions, 1, 0);
      if (!stencil) return null;
    } else if (m && filters.includes("DCTDecode")) return null;
    const sm = d.lookup(N("SMask"));
    const mask = sm instanceof PDFRawStream ? await cutMask(sm) : null;
    if (sm instanceof PDFRawStream && !mask) return null;
    const space = d.lookup(N("ColorSpace"));
    const jpx = filters[filters.length - 1] === "JPXDecode";
    // JPEG 2000 kan ha fargene og gjennomsiktigheten i seg selv. Uten fargerom i PDF-en prøves grå og RGB.
    if (jpx && (dictNumber(d, "SMaskInData") || d.has(N("Decode")))) return null;
    if (jpx && !space) {
      for (const ch of [3, 1]) {
        const px = await samples(c, img, w, h, ch, w * ch);
        if (!px) continue;
        paint(px, ch, 0);
        const out = flateImage(ctx, d, px, w, h);
        out.dict.set(N("ColorSpace"), N(ch === 3 ? "DeviceRGB" : "DeviceGray"));
        return finish(out, mask);
      }
      return null;
    }
    const cs = colorSpace(ctx, space);
    if (!cs) return null;
    const packed = jpx ? null : await fillPacked(c, img, regions, cs.kind === "indexed" ? 1 : cs.channels, 0);
    if (packed) return finish(packed, mask);
    if ((!jpx && dictNumber(d, "BitsPerComponent") !== 8) || !defaultDecode(d, cs)) return null;
    if (filters[filters.length - 1] === "DCTDecode" && cs.kind !== "indexed") {
      const rgba = await c.codec.resize({ jpeg: innerData(c, img, filters), width: w, height: h }, w, h);
      paint(rgba, 4, 0);
      return finish(jpegStream(ctx, d, cs, await c.codec.jpeg(rgba, w, h, 0.9), w, h), mask);
    }
    if (jpx || filters.every((f) => LOSSLESS.includes(f))) {
      const ch = cs.kind === "indexed" ? 1 : cs.channels;
      const px = await samples(c, img, w, h, ch, w * ch);
      if (!px) return null;
      // Fargetabell: bruk den mørkeste fargen i tabellen.
      let value = 0;
      if (cs.kind === "indexed") {
        const arr = d.lookup(N("ColorSpace")) as PDFArray;
        const table = arr.lookup(3);
        const bytes = table instanceof PDFRawStream ? decodePDFRawStream(table).decode() : table instanceof PDFString || table instanceof PDFHexString ? table.asBytes() : null;
        if (!bytes) return null;
        const n = bytes.length >= 3 ? 3 : 1;
        let best = Infinity;
        for (let i = 0; i * n < bytes.length; i++) {
          const sum = bytes[i * n] + (n === 3 ? bytes[i * n + 1] + bytes[i * n + 2] : 0);
          if (sum < best) {
            best = sum;
            value = i;
          }
        }
      }
      paint(px, ch, value);
      const out = flateImage(ctx, d, px, w, h);
      // Fargene som er gjennomsiktige (fargenøkkel).
      if (m instanceof PDFArray) out.dict.set(N("Mask"), m);
      return finish(out, mask);
    }
  } catch {
    return null;
  }
  return null;
}

/** Sladder områdene. Returnerer det nye dokumentet og hva som ble fjernet. */
export async function redactPdf(
  bytes: Uint8Array,
  areas: RedactArea[],
  codec: ImageCodec,
  hidden: HiddenInfoOptions | null = null,
): Promise<{ bytes: Uint8Array; stats: RedactStats; hidden: HiddenInfoRemoved | null }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error("Dokumentet er kryptert og kan ikke sladdes.");
  const ctx = doc.context;
  const stats: RedactStats = { glyphs: 0, images: 0, paths: 0, annotations: 0 };
  const pages = doc.getPages();
  const removedAnnots = new Set<PDFRef>();
  /** Merket innhold der noe er fjernet, per side. */
  const mcids = new Map<PDFRef, Set<number>>();
  // Sladdemerkene er brukt (eller fjernet av den som sladder), og skal ikke stå igjen.
  removeRedactMarks(doc);

  for (const [index, page] of pages.entries()) {
    const rects = areas.filter((a) => a.page === index).map((a) => a.rect);
    if (!rects.length) continue;
    const content = pageContent(page);
    if (!content) throw new Error(`Innholdet på side ${index + 1} kan ikke leses, så det kan ikke sladdes trygt.`);
    const c: Ctx = { doc, rects, stats, codec, mcids: new Set() };
    mcids.set(page.ref, c.mcids);
    const r = await processStream(c, content, page.node.Resources(), IDENTITY, 0);
    if (r.resources) page.node.set(N("Resources"), r.resources);
    const edited = applyEdits(content, r.edits);
    const enc = new TextEncoder();
    const wrapped = new Uint8Array(edited.length + 5);
    wrapped.set(enc.encode("q\n"), 0);
    wrapped.set(edited, 2);
    wrapped.set(enc.encode("\nQ\n"), edited.length + 2);
    page.node.set(N("Contents"), ctx.register(ctx.flateStream(wrapped)));

    // Kommentarer og skjemafelt i området.
    const annots = page.node.Annots();
    if (annots) {
      const keep: PDFObject[] = [];
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i);
        const a = annots.lookupMaybe(i, PDFDict);
        const box = a?.lookupMaybe(N("Rect"), PDFArray)?.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0));
        const rect: Rect | null = box && box.length === 4 ? [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])] : null;
        if (rect && rects.some((x) => overlaps(rect, x))) {
          stats.annotations++;
          if (ref instanceof PDFRef) removedAnnots.add(ref);
        } else keep.push(ref);
      }
      if (keep.length) page.node.set(N("Annots"), ctx.obj(keep));
      else page.node.delete(N("Annots"));
    }
    // Miniatyrbildet av siden viser innholdet.
    page.node.delete(N("Thumb"));
    for (const r of rects) page.drawRectangle({ x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], color: rgb(0, 0, 0) });
  }

  stats.annotations += removeRelated(doc, removedAnnots);
  // Skjemafelt som er fjernet, skal ikke stå igjen i skjemaet.
  const form = doc.catalog.lookupMaybe(N("AcroForm"), PDFDict);
  // XFA er en egen kopi av hele skjemaet, med verdiene. Feltene på sidene virker uten.
  form?.delete(N("XFA"));
  doc.catalog.delete(N("NeedsRendering"));
  const emptied: PDFRef[] = [];
  const fields = form?.lookupMaybe(N("Fields"), PDFArray);
  if (form && fields && removedAnnots.size) {
    const prune = (arr: PDFArray): PDFRef[] =>
      arr.asArray().filter((x): x is PDFRef => {
        if (!(x instanceof PDFRef)) return false;
        if (removedAnnots.has(x)) return false;
        const f = ctx.lookup(x);
        const kids = f instanceof PDFDict ? f.lookupMaybe(N("Kids"), PDFArray) : undefined;
        if (!kids) return true;
        const left = prune(kids);
        (f as PDFDict).set(N("Kids"), ctx.obj(left));
        if (!left.length) emptied.push(x);
        return left.length > 0;
      });
    form.set(N("Fields"), ctx.obj(prune(fields)));
  }
  cleanStructure(doc, mcids, removedAnnots);
  // Slettes helt: andre deler av fila (strukturtreet, beregningsrekkefølgen) kan fortsatt peke til dem.
  for (const ref of [...removedAnnots, ...emptied]) ctx.delete(ref);
  // Illustrator o.l. legger en full, redigerbar kopi av innholdet i PieceInfo.
  doc.catalog.delete(N("PieceInfo"));
  for (const page of pages) page.node.delete(N("PieceInfo"));
  const removed = hidden ? removeHiddenInfo(doc, hidden) : null;
  // Alt som ikke lenger brukes (gamle innholdsstrømmer, bilder, kommentarer) fjernes fra fila.
  collectGarbage(ctx);
  return { bytes: await doc.save(), stats, hidden: removed };
}

/** Fjerner popup-vinduene og svarene til kommentarer som er fjernet. Gir antallet svar. */
function removeRelated(doc: PDFDocument, removed: Set<PDFRef>): number {
  if (!removed.size) return 0;
  const ctx = doc.context;
  const all = new Map<PDFRef, PDFDict>();
  for (const page of doc.getPages()) {
    for (const ref of page.node.Annots()?.asArray() ?? []) {
      const d = ctx.lookup(ref);
      if (ref instanceof PDFRef && d instanceof PDFDict) all.set(ref, d);
    }
  }
  const gone = (v: unknown) => v instanceof PDFRef && removed.has(v);
  let replies = 0;
  // Svar på svar: gå gjennom til ingen flere faller bort.
  for (let more = true; more; ) {
    more = false;
    for (const [ref, d] of all) {
      if (removed.has(ref)) continue;
      const popup = d.get(N("Subtype")) === N("Popup");
      if (!gone(popup ? d.get(N("Parent")) : d.get(N("IRT")))) continue;
      removed.add(ref);
      if (!popup) replies++;
      more = true;
    }
  }
  // En popup kan også mangle Parent og bare være pekt til fra kommentaren.
  for (const ref of [...removed]) {
    const popup = ctx.lookupMaybe(ref, PDFDict)?.get(N("Popup"));
    if (popup instanceof PDFRef) removed.add(popup);
  }
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots?.asArray().some(gone)) continue;
    const keep = annots.asArray().filter((r) => !gone(r));
    if (keep.length) page.node.set(N("Annots"), ctx.obj(keep));
    else page.node.delete(N("Annots"));
  }
  return replies;
}

/**
 * Strukturtreet (merkede PDF-er) har egne tekster for skjermlesere. De fjernes der
 * innholdet de beskriver, er sladdet, også på nivåene over (f.eks. en hel figur).
 */
function cleanStructure(doc: PDFDocument, mcids: Map<PDFRef, Set<number>>, removed: Set<PDFRef>): void {
  const ctx = doc.context;
  const root = doc.catalog.lookupMaybe(N("StructTreeRoot"), PDFDict);
  if (!root) return;
  const seen = new Set<PDFDict>();
  const visit = (v: PDFObject | undefined, page: PDFRef | null): boolean => {
    const o = v instanceof PDFRef ? ctx.lookup(v) : v;
    if (o instanceof PDFNumber) return !!page && !!mcids.get(page)?.has(o.asNumber());
    // Alle delene må besøkes, så ikke stopp ved første treff.
    if (o instanceof PDFArray) return o.asArray().map((x) => visit(x, page)).some(Boolean);
    if (!(o instanceof PDFDict) || seen.has(o)) return false;
    seen.add(o);
    const pg = o.get(N("Pg"));
    const own = pg instanceof PDFRef ? pg : page;
    const obj = o.get(N("Obj"));
    if (obj instanceof PDFRef) return removed.has(obj);
    if (o.has(N("MCID"))) return visit(o.get(N("MCID")), own);
    const hit = visit(o.get(N("K")), own);
    if (hit) for (const k of [...TEXT_KEYS, "T"]) o.delete(N(k));
    return hit;
  };
  visit(root, null);
}

// ---------- Skjult informasjon ----------

/** Det som kan fjernes i tillegg når sladdingen låses (som «Fjern skjult informasjon» i Acrobat). */
export interface HiddenInfoOptions {
  /** Dokumentinfo (tittel, forfatter, program …), XMP-metadata og programdata. */
  metadata: boolean;
  /** Vedlagte filer, også som kommentarer. */
  attachments: boolean;
  /** JavaScript og handlinger som kjøres av seg selv (åpne, lukke, skrive ut …). */
  scripts: boolean;
  /** Bokmerkene (titlene kan inneholde det som er sladdet). */
  bookmarks: boolean;
}

export interface HiddenInfoRemoved {
  metadata: boolean;
  attachments: number;
  scripts: number;
  bookmarks: boolean;
}

const RISKY_ACTIONS = new Set(["/JavaScript", "/Launch", "/ImportData", "/SubmitForm", "/Rendition"]);

/** Fjerner skjult informasjon fra hele dokumentet. */
export function removeHiddenInfo(doc: PDFDocument, o: HiddenInfoOptions): HiddenInfoRemoved {
  const ctx = doc.context;
  const catalog = doc.catalog;
  const out: HiddenInfoRemoved = { metadata: false, attachments: 0, scripts: 0, bookmarks: false };
  const names = catalog.lookupMaybe(N("Names"), PDFDict);
  if (o.metadata) {
    const trailer = ctx.trailerInfo as { Info?: unknown };
    out.metadata = !!trailer.Info || catalog.has(N("Metadata"));
    trailer.Info = undefined;
    catalog.delete(N("Metadata"));
    // XMP på bilder og grafikk, programdata (PieceInfo) og miniatyrer.
    stripHidden(doc);
  }
  if (o.attachments) {
    const files = names?.lookupMaybe(N("EmbeddedFiles"), PDFDict);
    if (files) {
      out.attachments += countNameTree(files);
      names!.delete(N("EmbeddedFiles"));
    }
    catalog.delete(N("AF"));
    catalog.delete(N("Collection"));
    for (const page of doc.getPages()) {
      page.node.delete(N("AF"));
      const annots = page.node.Annots();
      if (!annots) continue;
      const keep = annots.asArray().filter((ref) => {
        const a = ctx.lookup(ref);
        const attachment = a instanceof PDFDict && a.get(N("Subtype"))?.toString() === "/FileAttachment";
        if (attachment) out.attachments++;
        return !attachment;
      });
      if (keep.length !== annots.size()) {
        if (keep.length) page.node.set(N("Annots"), ctx.obj(keep));
        else page.node.delete(N("Annots"));
      }
    }
  }
  if (o.scripts) {
    if (names?.has(N("JavaScript"))) {
      out.scripts += countNameTree(names.lookupMaybe(N("JavaScript"), PDFDict)) || 1;
      names.delete(N("JavaScript"));
    }
    for (const [, obj] of ctx.enumerateIndirectObjects()) {
      const d = obj instanceof PDFDict ? obj : null;
      if (!d) continue;
      // Handlinger som kjøres av seg selv (åpne, lukke, lagre, skrive ut, felt endres …).
      if (d.has(N("AA"))) {
        d.delete(N("AA"));
        out.scripts++;
      }
      // Skript og programstart bak lenker, knapper og ved åpning. Vanlige lenker beholdes.
      for (const k of ["A", "OpenAction"]) {
        const action = d.lookup(N(k));
        const type = action instanceof PDFDict ? action.get(N("S"))?.toString() : undefined;
        if (type && RISKY_ACTIONS.has(type)) {
          d.delete(N(k));
          out.scripts++;
        }
      }
    }
  }
  if (o.bookmarks && catalog.has(N("Outlines"))) {
    catalog.delete(N("Outlines"));
    if (catalog.get(N("PageMode"))?.toString() === "/UseOutlines") catalog.set(N("PageMode"), N("UseNone"));
    out.bookmarks = true;
  }
  if (names && !names.keys().length) catalog.delete(N("Names"));
  return out;
}

/** Antall oppføringer i et navnetre (/Names-par, også i /Kids). */
function countNameTree(node: PDFDict | undefined, depth = 0): number {
  if (!node || depth > 32) return 0;
  const list = node.lookupMaybe(N("Names"), PDFArray);
  let n = list ? Math.floor(list.size() / 2) : 0;
  const kids = node.lookupMaybe(N("Kids"), PDFArray);
  for (let i = 0; i < (kids?.size() ?? 0); i++) n += countNameTree(kids!.lookupMaybe(i, PDFDict), depth + 1);
  return n;
}

// ---------- Sladding i to trinn: sladdemerker (Redact) ----------

/** Fargen på merket før sladdingen er låst (som i Acrobat), og fargen sladdingen får. */
const MARK_RGB: [number, number, number] = [0.85, 0.16, 0.12];
const FILL_RGB: [number, number, number] = [0, 0, 0];

function isRedactMark(d: PDFDict | undefined): boolean {
  return d?.get(N("Subtype"))?.toString() === "/Redact";
}

/** Fjerner alle sladdemerker i dokumentet. Gir antallet. */
function removeRedactMarks(doc: PDFDocument): number {
  const ctx = doc.context;
  let n = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep: PDFRef[] = [];
    let removed = false;
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const dict = annots.lookupMaybe(i, PDFDict);
      if (!isRedactMark(dict)) {
        if (ref instanceof PDFRef) keep.push(ref);
        continue;
      }
      removed = true;
      n++;
      const ap = dict!.lookupMaybe(N("AP"), PDFDict)?.get(N("N"));
      if (ap instanceof PDFRef) ctx.delete(ap);
      if (ref instanceof PDFRef) ctx.delete(ref);
    }
    if (!removed) continue;
    if (keep.length) page.node.set(N("Annots"), ctx.obj(keep));
    else page.node.delete(N("Annots"));
  }
  return n;
}

/** Dato på PDF-formatet D:ÅÅÅÅMMDDttmmssZ. */
function pdfDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/**
 * Lagrer områdene som sladdemerker uten å fjerne noe (første trinn). Merker som
 * står i fila fra før, erstattes. Merkene vises med rød ramme, og blir svarte når
 * sladdingen låses i Acrobat Pro eller ArkiPDF.
 */
export async function writeRedactMarks(bytes: Uint8Array, areas: RedactArea[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error("Dokumentet er kryptert og kan ikke endres.");
  const ctx = doc.context;
  removeRedactMarks(doc);
  const pages = doc.getPages();
  const now = PDFString.of(pdfDate(new Date()));
  const stamp = Date.now().toString(36);
  areas.forEach((a, i) => {
    const page = pages[a.page];
    if (!page) return;
    const r: Rect = [Math.min(a.rect[0], a.rect[2]), Math.min(a.rect[1], a.rect[3]), Math.max(a.rect[0], a.rect[2]), Math.max(a.rect[1], a.rect[3])];
    const w = r[2] - r[0];
    const h = r[3] - r[1];
    if (w <= 0 || h <= 0) return;
    // Utseendet før sladdingen låses: rød ramme langs kanten av området.
    const lw = Math.min(1.5, w / 4, h / 4);
    const ap = ctx.formXObject(
      [pushGraphicsState(), setStrokingRgbColor(...MARK_RGB), setLineWidth(lw), rectangle(r[0] + lw / 2, r[1] + lw / 2, w - lw, h - lw), stroke(), popGraphicsState()],
      { BBox: r, Matrix: [1, 0, 0, 1, 0, 0] },
    );
    const annot = ctx.obj({
      Type: "Annot",
      Subtype: "Redact",
      Rect: r,
      // Ett område: QuadPoints som Acrobat skriver dem (øvre venstre, øvre høyre, nedre venstre, nedre høyre).
      QuadPoints: [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]],
      C: MARK_RGB,
      IC: FILL_RGB,
      F: 4,
      NM: PDFString.of(`arkipdf-sladd-${stamp}-${i}`),
      T: PDFHexString.fromText("ArkiPDF"),
      Contents: PDFHexString.fromText("Foreslått sladding"),
      M: now,
      CreationDate: now,
      AP: { N: ctx.register(ap) },
    } as never);
    page.node.addAnnot(ctx.register(annot));
  });
  return doc.save();
}

/**
 * Leser sladdemerkene i fila (fra ArkiPDF, Acrobat eller andre): ett område per
 * firkant i QuadPoints (merket tekst over flere linjer), ellers Rect.
 */
export async function readRedactMarks(bytes: Uint8Array): Promise<RedactArea[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const out: RedactArea[] = [];
  const nums = (a: PDFArray | undefined) => a?.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : NaN)) ?? [];
  doc.getPages().forEach((page, index) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const dict = annots.lookupMaybe(i, PDFDict);
      if (!dict || !isRedactMark(dict)) continue;
      const rect = nums(dict.lookupMaybe(N("Rect"), PDFArray));
      const q = nums(dict.lookupMaybe(N("QuadPoints"), PDFArray));
      const rects: Rect[] = [];
      if (q.length >= 8 && q.length % 8 === 0 && q.every(Number.isFinite)) {
        for (let k = 0; k < q.length; k += 8) {
          const xs = [q[k], q[k + 2], q[k + 4], q[k + 6]];
          const ys = [q[k + 1], q[k + 3], q[k + 5], q[k + 7]];
          rects.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        }
      } else if (rect.length === 4 && rect.every(Number.isFinite)) {
        rects.push([Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])]);
      }
      for (const r of rects) if (r[2] - r[0] > 0.1 && r[3] - r[1] > 0.1) out.push({ page: index, rect: r });
    }
  });
  return out;
}
