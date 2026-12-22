// Selvtest av redact-pdf.ts: node scripts/test-redact.mjs
// Sjekker at det som sladdes, faktisk er borte fra fila (ikke bare dekket over).
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream, rgb } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { readRedactMarks, redactPdf, writeRedactMarks } from "../src/redact-pdf.ts";
import { ccw, cutPolyline, insideInterval, joinArea, subtractQuad } from "../src/redact-geom.ts";
import { pageContent, parseContent } from "../src/textedit-pdf.ts";

const ttf = readFileSync(new URL("../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf", import.meta.url));
const noCodec = { resize: async () => { throw new Error("ikke brukt"); }, jpeg: async () => { throw new Error("ikke brukt"); } };

const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(ttf, { subset: true });
const ctx = doc.context;
const page = doc.addPage([595, 842]);
const label = "Tilbudssum: ";
page.drawText(`${label}1 250 000 kr`, { x: 50, y: 700, size: 14, font });
page.drawText("Prosjekt: Hasle", { x: 50, y: 660, size: 14, font });
// Figur helt inne i området, og en som stikker utenfor.
page.drawRectangle({ x: 310, y: 520, width: 20, height: 20, color: rgb(0, 0, 1) });
page.drawRectangle({ x: 200, y: 520, width: 200, height: 20, color: rgb(0, 1, 0) });
// Bilde 100 × 50 (hvitt), halvveis under området.
const img = ctx.register(ctx.flateStream(new Uint8Array(100 * 50 * 3).fill(255), { Type: "XObject", Subtype: "Image", Width: 100, Height: 50, BitsPerComponent: 8, ColorSpace: "DeviceRGB" }));
page.node.setXObject(PDFName.of("Img"), img);
const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = await import("pdf-lib");
page.pushOperators(pushGraphicsState(), concatTransformationMatrix(200, 0, 0, 100, 250, 400), drawObject("Img"), popGraphicsState());
// Kommentar i området, og Illustrator-data.
page.node.addAnnot(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [320, 690, 340, 710], Contents: "Hemmelig" })));
doc.catalog.set(PDFName.of("PieceInfo"), ctx.obj({ Illustrator: { Private: "kopi" } }));
const bytes = await doc.save();

// Områdene: beløpet etter «Tilbudssum: », og et område over figuren og hele bildet.
const x0 = 50 + font.widthOfTextAtSize(label, 14) - 1;
const areas = [{ page: 0, rect: [x0, 695, 500, 720] }, { page: 0, rect: [240, 395, 500, 560] }];
const { bytes: out, stats } = await redactPdf(bytes, areas, noCodec);

const pdf = await getDocument({ data: out.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" }).promise;
const p = await pdf.getPage(1);
const text = (await p.getTextContent()).items.map((i) => i.str).join("|");
assert.ok(text.includes("Tilbudssum:"), text);
assert.ok(text.includes("Prosjekt: Hasle"), text);
assert.ok(!/[0-9]/.test(text.replace("Prosjekt", "")), `tallene skal være borte: ${text}`);
assert.equal(stats.glyphs, "1 250 000 kr".length);
assert.equal(stats.paths, 2, "figuren helt inne fjernes, og den som stikker utenfor, skjæres til");
assert.equal(stats.images, 1);
assert.equal(stats.annotations, 1);

// Ingen strømmer i fila inneholder de gamle tegnene (heller ikke rester som ingen peker på).
const out2 = await PDFDocument.load(out);
const secret = font.encodeText("250").toString().slice(1, -1).toLowerCase();
for (const [, obj] of out2.context.enumerateIndirectObjects()) {
  if (!(obj instanceof PDFRawStream)) continue;
  let data;
  try {
    data = obj.dict.has(PDFName.of("Filter")) ? decodePDFRawStream(obj).decode() : obj.contents;
  } catch {
    continue;
  }
  const s = Buffer.from(data).toString("latin1").toLowerCase();
  assert.ok(!s.includes(secret), "gammel tekst ligger igjen i en strøm");
}

// Bildet lå helt inne i området: det er borte fra fila, ikke bare fra siden.
const images = out2.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
assert.equal(images.length, 0);
assert.equal(out2.getPage(0).node.Annots()?.size() ?? 0, 0);
assert.equal(out2.catalog.get(PDFName.of("PieceInfo")), undefined);

// Delvis dekket bilde: bare den delen som er i området, blir svart.
{
  const r2 = await redactPdf(bytes, [{ page: 0, rect: [240, 380, 350, 520] }], noCodec);
  const d2 = await PDFDocument.load(r2.bytes);
  const xs = d2.getPage(0).node.Resources().lookup(PDFName.of("XObject"));
  const im = xs.entries().map(([, r]) => d2.context.lookup(r)).find((o) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  const pix = decodePDFRawStream(im).decode();
  const at = (x, y) => pix[(y * 100 + x) * 3];
  assert.equal(at(10, 25), 0, "venstre del (x 250–350) er svart");
  assert.equal(at(90, 25), 255, "høyre del er urørt");
}

// Standardfont som ikke er bygd inn (ingen /Widths): tegnene finnes der de faktisk står.
{
  const sd = await PDFDocument.create();
  const helv = await sd.embedFont("Helvetica");
  const t = "Dør D12 er endret fra 900 til 1000 mm bredde.";
  sd.addPage([595, 842]).drawText(t, { x: 60, y: 700, size: 14, font: helv });
  const start = 60 + helv.widthOfTextAtSize("Dør D12 er", 14) + 1;
  const end = 60 + helv.widthOfTextAtSize(t, 14) + 1;
  const r = await redactPdf(await sd.save(), [{ page: 0, rect: [start, 695, end, 712] }], noCodec);
  const rp = await (await getDocument({ data: r.bytes.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" }).promise).getPage(1);
  const left = (await rp.getTextContent()).items.map((i) => i.str).join("").trim();
  assert.equal(left, "Dør D12 er", "alt i området er fjernet, og resten står der det stod");
}

// Geometri: flater får området skåret ut, streker kuttes ved kanten.
{
  const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
  const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const sq = (x0, y0, x1, y1) => ccw([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  // Hull midt i en flate.
  const holed = subtractQuad(sq(0, 0, 10, 10), sq(4, 4, 6, 6));
  assert.ok(Math.abs(holed.reduce((s, p) => s + area(p), 0) - 96) < 1e-9);
  assert.ok(!holed.some((p) => inPoly([5, 5], p)), "hullet er tomt");
  assert.ok(holed.some((p) => inPoly([1, 1], p)) && holed.some((p) => inPoly([9, 5], p)));
  // Konkav flate (L) delvis i området: 64 − 20 = 44 igjen.
  const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.ok(Math.abs(subtractQuad(L, sq(2, 2, 8, 8)).reduce((s, p) => s + area(p), 0) - 44) < 1e-9);
  // Skrått område (rotert side): flaten utenfor står igjen.
  const diamond = ccw([[5, 2], [8, 5], [5, 8], [2, 5]]);
  assert.ok(Math.abs(subtractQuad(sq(0, 0, 10, 10), diamond).reduce((s, p) => s + area(p), 0) - (100 - 18)) < 1e-9);
  // Strek gjennom området: to biter, kuttet ved kanten.
  assert.deepEqual(insideInterval([0, 5], [10, 5], sq(4, 4, 6, 6)), [0.4, 0.6]);
  assert.deepEqual(cutPolyline([[0, 5], [10, 5]], [sq(4, 4, 6, 6)]), [[[0, 5], [4, 5]], [[6, 5], [10, 5]]]);
  // Brutt linje som går inn og ut: hjørnet utenfor beholdes i samme bit.
  assert.deepEqual(cutPolyline([[0, 0], [5, 0], [5, 10]], [sq(4, 4, 6, 6)]), [[[0, 0], [5, 0], [5, 4]], [[5, 6], [5, 10]]]);
}

// Figurer delvis i området (også rotert, med kurver og fyll + strek): ingenting av dem står igjen inne i området.
{
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, PDFOperator } = await import("pdf-lib");
  const gd = await PDFDocument.create();
  const gp = gd.addPage([595, 842]);
  const raw = (s) => PDFOperator.of(s);
  // Strek (linje + kurve) og flate med hull (even-odd), tegnet rotert 90° og skalert.
  gp.pushOperators(
    pushGraphicsState(), concatTransformationMatrix(0, 2, -2, 0, 400, 100),
    raw("10 80 m"), raw("150 80 l"), raw("200 80 250 60 250 120 c"), raw("S"),
    raw("0 50 m"), raw("200 50 l"), raw("200 150 l"), raw("0 150 l"), raw("h"),
    raw("60 80 m"), raw("120 80 l"), raw("120 120 l"), raw("60 120 l"), raw("h"), raw("B*"),
    popGraphicsState(),
  );
  const area = [150, 250, 260, 380];
  const r = await redactPdf(await gd.save(), [{ page: 0, rect: area }], noCodec);
  assert.equal(r.stats.paths, 2);
  // Gå gjennom innholdet og regn ut punktene i hver tegnet figur på siden.
  const od = await PDFDocument.load(r.bytes);
  const ops = parseContent(pageContent(od.getPage(0)));
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  let pts = [];
  let painted = 0;
  const strictlyInside = (p) => p[0] > area[0] + 0.01 && p[0] < area[2] - 0.01 && p[1] > area[1] + 0.01 && p[1] < area[3] - 0.01;
  for (const op of ops) {
    const n = op.args.filter((t) => t.t === "num").map((t) => t.v);
    if (op.op === "q") stack.push(ctm);
    else if (op.op === "Q") ctm = stack.pop();
    else if (op.op === "cm") ctm = mul(n, ctm);
    else if (["m", "l", "c"].includes(op.op)) for (let i = 0; i < n.length; i += 2) pts.push(ap(ctm, n[i], n[i + 1]));
    else if (["S", "f", "f*", "B*"].includes(op.op)) {
      // Den svarte boksen er det eneste som får ligge i området.
      const box = pts.length === 4 && pts.every((p) => p[0] >= area[0] - 0.01 && p[0] <= area[2] + 0.01 && p[1] >= area[1] - 0.01 && p[1] <= area[3] + 0.01);
      if (!box) {
        painted++;
        assert.ok(!pts.some(strictlyInside), `figur (${op.op}) har punkter inne i området`);
      }
      pts = [];
    }
  }
  assert.ok(painted >= 2, "resten av figurene står igjen");
}

// Skjult informasjon: metadata, vedlegg, skript og bokmerker fjernes når det er valgt.
{
  const hd = await PDFDocument.create({ updateMetadata: false });
  hd.setTitle("Tilbud Hasle – 1 250 000 kr");
  hd.setAuthor("Ola Nordmann");
  const hp = hd.addPage([595, 842]);
  hp.drawText("Tilbudssum", { x: 50, y: 700, size: 14, font: await hd.embedFont("Helvetica") });
  await hd.attach(new TextEncoder().encode("kalkyle"), "kalkyle.xlsx", { mimeType: "application/vnd.ms-excel" });
  hd.addJavaScript("hilsen", "app.alert('hei');");
  const hctx = hd.context;
  hd.catalog.set(PDFName.of("OpenAction"), hctx.obj({ S: "JavaScript", JS: "app.alert('åpnet')" }));
  hd.catalog.set(PDFName.of("Metadata"), hctx.register(hctx.stream("<x:xmpmeta>Ola Nordmann</x:xmpmeta>", { Type: "Metadata", Subtype: "XML" })));
  // Ett bokmerke, og en vanlig lenke som skal bli stående.
  const outlines = hctx.nextRef();
  const item = hctx.register(hctx.obj({ Title: "Tilbudssum 1 250 000", Parent: outlines, Dest: [hp.ref, "Fit"] }));
  hctx.assign(outlines, hctx.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
  hd.catalog.set(PDFName.of("Outlines"), outlines);
  hp.node.addAnnot(hctx.register(hctx.obj({ Type: "Annot", Subtype: "Link", Rect: [50, 50, 100, 60], A: { S: "URI", URI: PDFString.of("https://example.com") } })));
  hp.node.set(PDFName.of("AA"), hctx.obj({ O: { S: "JavaScript", JS: "app.alert('side')" } }));
  const hb = await hd.save();
  const open = async (b) => getDocument({ data: b.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" }).promise;
  const before = await open(hb);
  assert.equal((await before.getMetadata()).info.Author, "Ola Nordmann");
  assert.ok(await before.getAttachments());
  assert.ok((await before.getOutline())?.length);
  const all = { metadata: true, attachments: true, scripts: true, bookmarks: true };
  const r = await redactPdf(hb, [{ page: 0, rect: [40, 690, 200, 720] }], noCodec, all);
  assert.deepEqual({ ...r.hidden, scripts: r.hidden.scripts > 0 }, { metadata: true, attachments: 1, scripts: true, bookmarks: true });
  const after = await open(r.bytes);
  const info = (await after.getMetadata()).info;
  assert.equal(info.Title, undefined);
  assert.equal(info.Author, undefined);
  assert.equal((await after.getMetadata()).metadata, null);
  assert.equal(await after.getAttachments(), null);
  assert.equal(await after.getOutline(), null);
  assert.equal(await after.getJSActions(), null);
  const ap = await after.getPage(1);
  assert.equal(await ap.getJSActions(), null);
  assert.ok((await ap.getAnnotations()).some((a) => a.subtype === "Link" && a.url), "vanlige lenker beholdes");
  // Ingen strøm eller streng i fila inneholder forfatteren eller vedlegget lenger.
  const dump = async (b) => {
    const d = await PDFDocument.load(b);
    const t = d.context.trailerInfo.Info ? d.context.lookup(d.context.trailerInfo.Info).toString() : "";
    return t + d.context.enumerateIndirectObjects().map(([, o]) => {
      if (!(o instanceof PDFRawStream)) return o.toString();
      try { return o.dict.toString() + Buffer.from(o.dict.has(PDFName.of("Filter")) ? decodePDFRawStream(o).decode() : o.contents).toString("latin1"); } catch { return ""; }
    }).join("\n").replace(/<([0-9A-Fa-f]{4,})>/g, (m, hx) => { try { return PDFHexString.of(hx).decodeText(); } catch { return m; } });
  };
  for (const secret of ["Ola Nordmann", "kalkyle", "Tilbud Hasle", "app.alert"]) assert.ok((await dump(hb)).includes(secret), `testen finner «${secret}» i originalen`);
  const left = await dump(r.bytes);
  for (const secret of ["Ola Nordmann", "kalkyle", "Tilbud Hasle", "app.alert"]) assert.ok(!left.includes(secret), `«${secret}» ligger igjen i fila`);
  // Uten valg blir alt stående.
  const none = await redactPdf(hb, [{ page: 0, rect: [40, 690, 200, 720] }], noCodec, { metadata: false, attachments: false, scripts: false, bookmarks: false });
  const kept = await open(none.bytes);
  assert.equal((await kept.getMetadata()).info.Author, "Ola Nordmann");
  assert.ok(await kept.getAttachments());
  assert.ok((await kept.getOutline())?.length);
}

// Sladding i to trinn: merkene lagres som Redact-kommentarer, og ingenting fjernes.
{
  const marked = await writeRedactMarks(bytes, areas);
  const md = await getDocument({ data: marked.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" }).promise;
  const mp = await md.getPage(1);
  const text = (await mp.getTextContent()).items.map((i) => i.str).join("");
  assert.ok(text.includes("1 250 000"), "teksten står i fila til sladdingen låses");
  const redacts = (await mp.getAnnotations()).filter((a) => a.subtype === "Redact");
  assert.equal(redacts.length, 2);
  for (const [i, a] of redacts.entries()) {
    assert.deepEqual(Array.from(a.rect).map((v) => Math.round(v)), areas[i].rect.map((v) => Math.round(v)));
    assert.equal(a.contentsObj?.str, "Foreslått sladding");
  }
  // Det Acrobat trenger: Subtype Redact, Rect, QuadPoints innenfor Rect, svart fyll (IC) og et utseende.
  const ld = await PDFDocument.load(marked);
  const annot = ld.getPage(0).node.Annots().asArray().map((r) => ld.context.lookup(r)).find((d) => d.get(PDFName.of("Subtype"))?.toString() === "/Redact");
  assert.deepEqual(annot.lookup(PDFName.of("IC")).asArray().map((n) => n.asNumber()), [0, 0, 0]);
  const rect = annot.lookup(PDFName.of("Rect")).asArray().map((n) => n.asNumber());
  const quad = annot.lookup(PDFName.of("QuadPoints")).asArray().map((n) => n.asNumber());
  assert.equal(quad.length, 8);
  for (let i = 0; i < 8; i += 2) assert.ok(quad[i] >= rect[0] && quad[i] <= rect[2] && quad[i + 1] >= rect[1] && quad[i + 1] <= rect[3]);
  assert.ok(annot.lookup(PDFName.of("AP")).get(PDFName.of("N")), "utseende (rød ramme)");
  // Kommentaren som stod der fra før, er urørt.
  assert.ok((await mp.getAnnotations()).some((a) => a.subtype === "Text"));

  // Merkene leses inn igjen (også fra andre programmer, med QuadPoints over flere linjer).
  assert.deepEqual((await readRedactMarks(marked)).map((a) => a.rect.map(Math.round)), areas.map((a) => a.rect.map(Math.round)));
  const acro = await PDFDocument.load(bytes);
  acro.getPage(0).node.addAnnot(acro.context.register(acro.context.obj({
    Type: "Annot", Subtype: "Redact", Rect: [50, 600, 300, 640],
    QuadPoints: [50, 640, 300, 640, 50, 625, 300, 625, 50, 615, 120, 615, 50, 600, 120, 600],
  })));
  assert.deepEqual((await readRedactMarks(await acro.save())).map((a) => a.rect), [[50, 625, 300, 640], [50, 600, 120, 615]]);

  // Lagres på nytt: merkene erstattes, ikke dobbelt.
  const again = await writeRedactMarks(marked, areas.slice(0, 1));
  assert.equal((await readRedactMarks(again)).length, 1);
  assert.equal((await readRedactMarks(await writeRedactMarks(again, []))).length, 0);

  // Andre trinn: sladdingen låses. Teksten er borte, og merkene er brukt opp.
  const locked = await redactPdf(marked, await readRedactMarks(marked), noCodec);
  assert.equal((await readRedactMarks(locked.bytes)).length, 0);
  const lp = await (await getDocument({ data: locked.bytes.slice(), standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" }).promise).getPage(1);
  assert.ok(!(await lp.getTextContent()).items.map((i) => i.str).join("").includes("1 250 000"));
  assert.equal((await lp.getAnnotations()).filter((a) => a.subtype === "Redact").length, 0);
}

// Områder som overlapper på samme tekstlinje, blir ett; andre linjer og frie områder holdes for seg.
{
  const box = (...rect) => ({ rect });
  const rects = (m) => m.map((x) => x.rect);
  const line = [box(50, 100, 100, 120)];
  assert.deepEqual(rects(joinArea(line, box(30, 101, 200, 121), "horizontal")), [[30, 100, 200, 121]]);
  assert.equal(joinArea(line, box(60, 100, 80, 120), "horizontal"), line, "dekket fra før");
  assert.equal(joinArea(line, box(50, 82, 100, 102), "horizontal").length, 2, "linja under");
  assert.equal(joinArea(line, box(110, 100, 150, 120), "horizontal").length, 2, "samme linje, uten overlapp");
  assert.deepEqual(rects(joinArea([box(0, 0, 40, 20), box(60, 0, 99, 20)], box(30, 0, 70, 20), "horizontal")), [[0, 0, 99, 20]], "binder sammen to");
  assert.deepEqual(rects(joinArea([box(0, 0, 20, 50)], box(1, 40, 21, 90), "vertical")), [[0, 0, 21, 90]]);
  assert.equal(joinArea(line, box(90, 100, 150, 120)).length, 2, "fritt område");
  assert.deepEqual(rects(joinArea(line, box(0, 0, 300, 300))), [[0, 0, 300, 300]], "dekker det gamle");
}

console.log("sladding: OK");
