// Dekoding av bildeformatene i skannede PDF-er, som verken pdf-lib eller nettleseren
// kan lese: CCITT (faks/TIF), JBIG2 og JPEG 2000. Bruker dekoderne til pdf.js, så
// pikslene blir de samme som vises på skjermen.

/** Et kodet bilde slik det ligger i PDF-en. */
export type EncodedImage =
  | { kind: "ccitt"; data: Uint8Array; width: number; height: number; k: number; endOfLine: boolean; byteAlign: boolean; blackIs1: boolean; rows: number }
  | { kind: "jbig2"; data: Uint8Array; width: number; height: number; globals: Uint8Array | null }
  | { kind: "jpx"; data: Uint8Array; width: number; height: number; channels: number };

/** Gir de rå verdiene slik PDF-en definerer dem: pakkede biter for CCITT og JBIG2, én byte per kanal for JPEG 2000. */
export type ImageDecoder = (src: EncodedImage) => Promise<Uint8Array | null>;

interface Decoders {
  Jbig2Image: {
    setOptions(o: { useWasm: boolean; useWorkerFetch: boolean; wasmUrl: string }): void;
    instance: { decode(data: Uint8Array, width: number, height: number, globals: Uint8Array | null, ccitt?: object): Promise<Uint8Array> };
  };
  JpxImage: {
    instance: { decode(data: Uint8Array, o: { numComponents: number }): Promise<Uint8Array> };
    parseImageProperties(data: Uint8Array): { width: number; height: number; componentsCount: number };
  };
}

/** `wasmUrl` er den fulle adressen til mappa med dekoderne. De hentes først når de trengs. */
export function imageDecoder(wasmUrl: string): ImageDecoder {
  let loading: Promise<Decoders> | null = null;
  const load = async () => {
    // Pakken har ingen typer for denne delen.
    // @ts-expect-error
    const m = (await import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs")) as Decoders;
    m.Jbig2Image.setOptions({ useWasm: true, useWorkerFetch: true, wasmUrl });
    return m;
  };
  return async (src) => {
    const { Jbig2Image, JpxImage } = await (loading ??= load());
    if (src.kind === "jpx") {
      const p = JpxImage.parseImageProperties(src.data);
      if (p.width !== src.width || p.height !== src.height || p.componentsCount !== src.channels) return null;
      return JpxImage.instance.decode(src.data, { numComponents: src.channels });
    }
    if (src.kind === "jbig2") return Jbig2Image.instance.decode(src.data, src.width, src.height, src.globals);
    return Jbig2Image.instance.decode(src.data, src.width, src.height, null, {
      K: src.k,
      EndOfLine: src.endOfLine,
      EncodedByteAlign: src.byteAlign,
      BlackIs1: src.blackIs1,
      Columns: src.width,
      Rows: src.rows,
    });
  };
}
