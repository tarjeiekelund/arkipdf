// Sladding av skannede bilder: node --experimental-strip-types scripts/test-redact-scan.mjs
// Bare området skal bort; resten av skanningen skal være lik piksel for piksel.
import { PDFDocument, PDFName, PDFOperator, PDFRawStream } from "pdf-lib";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { pixels } from "../src/compress.ts";
import { imageDecoder } from "../src/imagedecode.ts";
import { redactPdf } from "../src/redact-pdf.ts";

// Dekoderen hentes med fetch i appen; her leses den fra disken.
const wasm = "http://test/";
globalThis.fetch = async (url) => new Response(readFileSync(fileURLToPath(new URL(`../node_modules/pdfjs-dist/wasm/${String(url).slice(wasm.length)}`, import.meta.url))));
const codec = { resize: async () => { throw 0; }, jpeg: async () => { throw 0; }, decode: imageDecoder(wasm) };
const N = (s) => PDFName.of(s);

// 16 × 16: venstre halvdel hvit, høyre svart (CCITT gruppe 4).
const bits = "001" + "10011" + "000101" + "11".repeat(15) + "000000000001".repeat(2);
const g4 = Uint8Array.from(bits.match(/.{1,8}/g), (b) => parseInt(b.padEnd(8, "0"), 2));

/** Legger bildet på siden (160 × 160 fra 100, 100), sladder og gir bildet som er igjen. */
async function run(data, dict, rect, withCodec = codec) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  page.node.setXObject(N("Im"), doc.context.register(doc.context.stream(data, { Type: "XObject", Subtype: "Image", Width: 16, Height: 16, ...dict })));
  page.pushOperators(PDFOperator.of("q 160 0 0 160 100 100 cm /Im Do Q"));
  const r = await redactPdf(await doc.save(), [{ page: 0, rect }], withCodec);
  const out = await PDFDocument.load(r.bytes);
  const img = out.context.enumerateIndirectObjects().map(([, o]) => o).find((o) => o instanceof PDFRawStream && o.dict.get(N("Subtype")) === N("Image"));
  return img ? { dict: img.dict, rows: pixels(img, 2, 16, 1) } : null;
}
const ccitt = { BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: { K: -1, Columns: 16 } };
const rows = (r) => Array.from({ length: 16 }, (_, y) => (r.rows[y * 2] << 8) | r.rows[y * 2 + 1]);

{
  // Området dekker øverste halvdel, x fra 4 til 12.
  const r = await run(g4, ccitt, [140, 180, 220, 280]);
  assert.ok(r, "bildet skal fortsatt være på siden");
  assert.equal(r.dict.get(N("BitsPerComponent")).asNumber(), 1, "fortsatt svart-hvitt");
  assert.deepEqual(rows(r), [...Array(8).fill(0xf000), ...Array(8).fill(0xff00)]);
}
{
  // Omvendt Decode: svart er 1.
  const r = await run(g4, { ...ccitt, Decode: [1, 0] }, [140, 180, 220, 280]);
  assert.deepEqual(rows(r), [...Array(8).fill(0xfff0), ...Array(8).fill(0xff00)]);
  assert.ok(r.dict.get(N("Decode")), "Decode følger med");
}
{
  // Sjablong (bare de svarte pikslene tegnes): området blir gjennomsiktig.
  const { ColorSpace: _, ...mask } = ccitt;
  const r = await run(g4, { ...mask, ImageMask: true }, [140, 180, 220, 280]);
  assert.deepEqual(rows(r), [...Array(8).fill(0xfff0), ...Array(8).fill(0xff00)]);
}
// Ukomprimert 1-bit, og ødelagte eller ukjente data: fjernes heller enn å stå.
assert.deepEqual(rows(await run(new Uint8Array(32).fill(0xff), { BitsPerComponent: 1, ColorSpace: "DeviceGray" }, [140, 180, 220, 280])), [...Array(8).fill(0xf00f), ...Array(8).fill(0xffff)]);
assert.equal(await run(g4, ccitt, [140, 180, 220, 280], { ...codec, decode: undefined }), null);
assert.equal(await run(g4, { ...ccitt, DecodeParms: { K: -1, Columns: 99 } }, [140, 180, 220, 280]), null);
{
  // JPEG pakket én gang til med Flate (noen skannere): JPEG-en pakkes ut før den dekodes.
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  let seen = null;
  const fake = { resize: async (s, w, h) => ((seen = s.jpeg), new Uint8ClampedArray(w * h * 4)), jpeg: async () => jpeg };
  const flate = (await PDFDocument.create()).context.flateStream(jpeg).contents;
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  page.node.setXObject(N("Im"), doc.context.register(doc.context.stream(flate, { Type: "XObject", Subtype: "Image", Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: ["FlateDecode", "DCTDecode"] })));
  page.pushOperators(PDFOperator.of("q 160 0 0 160 100 100 cm /Im Do Q"));
  await redactPdf(await doc.save(), [{ page: 0, rect: [140, 180, 220, 280] }], fake);
  assert.deepEqual(seen && [...seen], [...jpeg]);
}

console.log("sladding, skanninger: OK");
