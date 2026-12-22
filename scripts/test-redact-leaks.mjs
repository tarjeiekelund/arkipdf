// Lekkasjetest av sladdingen: node --experimental-strip-types scripts/test-redact-leaks.mjs
// Hver test legger en hemmelighet et sted i fila der den ikke synes på siden, eller der
// posisjonen er lett å regne feil, sladder området og leter etter den i hele fila.
import { PDFDocument, PDFHexString, PDFName, PDFOperator, PDFRawStream, PDFString, decodePDFRawStream } from "pdf-lib";
import assert from "node:assert/strict";
import { redactPdf } from "../src/redact-pdf.ts";

const N = (s) => PDFName.of(s);
const noCodec = { resize: async () => { throw new Error("ikke brukt"); }, jpeg: async () => { throw new Error("ikke brukt"); } };
const raw = (s) => PDFOperator.of(s);
const AREA = [90, 690, 310, 730];

/** Alt i fila som tekst: ordbøker, strenger og utpakkede strømmer. */
async function dump(bytes) {
  const d = await PDFDocument.load(bytes, { updateMetadata: false });
  const unhex = (t) => t.replace(/<([0-9A-Fa-f\s]{4,})>/g, (m, hx) => { try { return `(${PDFHexString.of(hx).decodeText()})`; } catch { return m; } });
  return d.context.enumerateIndirectObjects().map(([, o]) => {
    if (!(o instanceof PDFRawStream)) return unhex(o.toString());
    let s;
    try { s = Buffer.from(o.dict.has(N("Filter")) ? decodePDFRawStream(o).decode() : o.contents).toString("latin1"); } catch { s = Buffer.from(o.contents).toString("latin1"); }
    return unhex(o.dict.toString()) + unhex(s);
  }).join("\n");
}

const failures = [];
/** `build` lager siden; `gone` skal være borte etter sladding, og `kept` skal stå igjen. */
async function leak(name, build, { gone = ["HEMMELIG"], kept = [], check } = {}) {
  try {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([595, 842]);
    page.node.setFontDictionary(N("F1"), doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Courier" }));
    await build(doc, page, doc.context);
    const bytes = await doc.save();
    const before = await dump(bytes);
    for (const s of [...gone, ...kept]) assert.ok(before.includes(s), `testen finner «${s}» i originalen`);
    const r = await redactPdf(bytes, [{ page: 0, rect: AREA }], noCodec);
    const after = await dump(r.bytes);
    for (const s of gone) assert.ok(!after.includes(s), `«${s}» ligger igjen i fila`);
    for (const s of kept) assert.ok(after.includes(s), `«${s}» skulle vært beholdt`);
    if (check) await check(await PDFDocument.load(r.bytes), r);
  } catch (e) {
    failures.push(`${name}: ${e.message.split("\n")[0]}`);
  }
}

await leak("skriften gjenopprettes med Q", (_d, p) => {
  // Uten gjenoppretting regnes teksten som 1 pt høy og havner utenfor området.
  p.pushOperators(raw("/F1 20 Tf 0 Tc"), raw("q /F1 1 Tf 90 Tc 10 Ts Q"), raw("BT 100 700 Td (HEMMELIG) Tj ET"));
}, { check: (_d, r) => assert.equal(r.stats.glyphs, 8) });

await leak("innebygd bilde", (_d, p) => {
  p.pushOperators(raw("q 100 0 0 20 100 700 cm BI /W 8 /H 1 /BPC 8 /CS /G ID HEMMELIG EI Q"), raw("q 100 0 0 20 100 100 cm BI /W 8 /H 1 /BPC 8 /CS /G ID SYNLIG12 EI Q"));
}, { kept: ["SYNLIG12"] });

await leak("ActualText i innholdet", (_d, p) => {
  p.pushOperators(raw("/Span <</MCID 4 /ActualText (HEMMELIG)>> BDC BT /F1 12 Tf 100 700 Td (xxxxxxxx) Tj ET EMC"), raw("/Span <</ActualText (SYNLIG)>> BDC BT /F1 12 Tf 100 100 Td (yy) Tj ET EMC"));
}, { kept: ["SYNLIG", "MCID 4"] });

await leak("ActualText i ressursene", (_d, p, ctx) => {
  p.node.Resources().set(N("Properties"), ctx.obj({ P1: { ActualText: PDFString.of("HEMMELIG") } }));
  p.pushOperators(raw("/Span /P1 BDC BT /F1 12 Tf 100 700 Td (xxxxxxxx) Tj ET EMC"));
});

await leak("alternativ tekst i strukturtreet", (d, p, ctx) => {
  const other = d.addPage([595, 842]);
  const root = ctx.nextRef();
  const a = ctx.register(ctx.obj({ Type: "StructElem", S: "Figure", P: root, Pg: p.ref, K: 0, Alt: PDFString.of("HEMMELIG"), ActualText: PDFString.of("HEMMELIG") }));
  const b = ctx.register(ctx.obj({ Type: "StructElem", S: "Figure", P: root, Pg: other.ref, K: 0, Alt: PDFString.of("SYNLIG") }));
  ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: [a, b] }));
  d.catalog.set(N("StructTreeRoot"), root);
  p.pushOperators(raw("/Figure <</MCID 0>> BDC BT /F1 12 Tf 100 700 Td (xx) Tj ET EMC"));
}, { kept: ["SYNLIG"] });

await leak("gjennomsiktighet i bilde", (_d, p, ctx) => {
  const secret = new TextEncoder().encode("HEMMELIG".repeat(8) + "SYNLIG12".repeat(8));
  // 8 × 16: øverste halvdel dekkes av området.
  const mask = ctx.register(ctx.flateStream(secret, { Type: "XObject", Subtype: "Image", Width: 8, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const img = ctx.register(ctx.flateStream(new Uint8Array(8 * 16 * 3), { Type: "XObject", Subtype: "Image", Width: 8, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", SMask: mask }));
  p.node.setXObject(N("Im"), img);
  p.pushOperators(raw("q 100 0 0 80 100 650 cm /Im Do Q"));
}, { kept: ["SYNLIG12"] });

await leak("popup og svar til en kommentar", (_d, p, ctx) => {
  const note = ctx.nextRef();
  const popup = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [400, 100, 500, 200], Parent: note }));
  ctx.assign(note, ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [100, 700, 120, 720], Contents: PDFString.of("HEMMELIG"), Popup: popup }));
  const reply = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [400, 300, 420, 320], IRT: note, Contents: PDFString.of("SVAR") }));
  const other = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [400, 400, 420, 420], Contents: PDFString.of("SYNLIG") }));
  for (const r of [note, popup, reply, other]) p.node.addAnnot(r);
}, { gone: ["HEMMELIG", "SVAR"], kept: ["SYNLIG"] });

await leak("skjemaverdier i XFA", (d, p, ctx) => {
  const field = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("sum"), V: PDFString.of("HEMMELIG"), Rect: [100, 700, 200, 720] }));
  p.node.addAnnot(field);
  d.catalog.set(N("AcroForm"), ctx.obj({ Fields: [field], XFA: ctx.register(ctx.stream("<xfa><sum>HEMMELIG</sum></xfa>")) }));
});

await leak("bilde i et mønster", (_d, p, ctx) => {
  const img = ctx.register(ctx.stream("HEMMELIG", { Type: "XObject", Subtype: "Image", Width: 8, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const pat = ctx.register(ctx.stream("q 200 0 0 40 0 0 cm /Im Do Q", { Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 40], XStep: 200, YStep: 40, Matrix: [1, 0, 0, 1, 100, 680], Resources: { XObject: { Im: img } } }));
  p.node.Resources().set(N("Pattern"), ctx.obj({ P1: pat }));
  p.pushOperators(raw("/Pattern cs /P1 scn 100 680 200 100 re f"));
});

await leak("dypt nøstede skjemaer", (_d, p, ctx) => {
  let ref = ctx.register(ctx.stream("BT /F1 12 Tf 100 700 Td (HEMMELIG) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 595, 842], Resources: { Font: { F1: { Type: "Font", Subtype: "Type1", BaseFont: "Courier" } } } }));
  for (let i = 0; i < 12; i++) ref = ctx.register(ctx.stream("/Fm Do", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 595, 842], Resources: { XObject: { Fm: ref } } }));
  p.node.setXObject(N("Fm"), ref);
  p.pushOperators(raw("/Fm Do"));
});

await leak("myk maske i grafikktilstanden", (_d, p, ctx) => {
  const g = ctx.register(ctx.stream("BT /F1 12 Tf 100 700 Td (HEMMELIG) Tj ET BT /F1 12 Tf 100 100 Td (SYNLIG) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 595, 842], Group: { S: "Transparency", CS: "DeviceGray" }, Resources: { Font: { F1: { Type: "Font", Subtype: "Type1", BaseFont: "Courier" } } } }));
  p.node.Resources().set(N("ExtGState"), ctx.obj({ G1: { SMask: { Type: "Mask", S: "Luminosity", G: g } } }));
  p.pushOperators(raw("q /G1 gs 0 0 595 842 re f Q"));
}, { kept: ["SYNLIG"] });

await leak("skjemafelt som strukturtreet peker til", (d, p, ctx) => {
  const field = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("sum"), V: PDFString.of("HEMMELIG"), Rect: [100, 700, 200, 720] }));
  p.node.addAnnot(field);
  d.catalog.set(N("AcroForm"), ctx.obj({ Fields: [field], CO: [field] }));
  const root = ctx.nextRef();
  ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: { Type: "StructElem", S: "Form", P: root, Pg: p.ref, K: { Type: "OBJR", Obj: field }, Alt: PDFString.of("HEMMELIG") } }));
  d.catalog.set(N("StructTreeRoot"), root);
});

await leak("loddrett tekst", (_d, p, ctx) => {
  const f = ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: "X", Encoding: "Identity-V", DescendantFonts: [{ Type: "Font", Subtype: "CIDFontType2", BaseFont: "X", CIDSystemInfo: { Registry: "Adobe", Ordering: "Identity", Supplement: 0 } }] });
  p.node.setFontDictionary(N("F2"), f);
  // Åtte tegn à 20 pt nedover fra y = 800: midten av tegn n er 789,4 − 20n, så nr. 3 og 4 (729 og 709) er i området (690–730).
  p.pushOperators(raw("BT /F2 20 Tf 200 800 Td <00410042004300440045004600470048> Tj ET"));
}, { gone: [], check: (_d, r) => assert.equal(r.stats.glyphs, 2) });

await leak("skravur i et mønster beholdes", (_d, p, ctx) => {
  const pat = ctx.register(ctx.stream("0 0 m 5 5 l S % SKRAVUR", { Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 5, 5], XStep: 5, YStep: 5, Resources: {} }));
  p.node.Resources().set(N("Pattern"), ctx.obj({ P1: pat }));
  p.pushOperators(raw("/Pattern cs /P1 scn 50 600 400 200 re f"));
}, { gone: [], kept: ["SKRAVUR"] });

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("sladding, lekkasjer: OK");
