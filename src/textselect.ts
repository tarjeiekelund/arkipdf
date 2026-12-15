// Merket tekst i dokumentet (tekstlaget fra pdf.js) som firkanter i PDF-koordinater.
// Brukes av gulmerking (Merk) og av sladding.
import type { Pt } from "./measure-math";
import type { PageGeometry } from "./viewer";

/** Et element som dekker siden (samme størrelse som siden på skjermen), og sidens geometri. */
export interface PageLayer {
  el: HTMLElement;
  geom: PageGeometry;
}

/** En bit av merket tekst på skjermen, med tekstens retning (0, 90, 180 eller 270 grader). */
interface Frag {
  l: number;
  t: number;
  r: number;
  b: number;
  angle: number;
}

/**
 * Teksten som er merket i dokumentet (vanlig tekstutvalg i tekstlaget fra pdf.js):
 * én firkant per tekstlinje i PDF-koordinater (øvre venstre, øvre høyre, nedre
 * venstre, nedre høyre slik teksten leses), og teksten, per side. `layerFor` gir
 * et element som dekker siden og sidens geometri.
 */
export function selectionQuads(container: HTMLElement, layerFor: (page: number) => PageLayer | null): Array<{ page: number; points: Pt[]; text: string }> {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
  const pages = new Map<number, { frags: Frag[]; parts: string[]; span: Element | null }>();
  for (let r = 0; r < sel.rangeCount; r++) {
    const range = sel.getRangeAt(r);
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root.nodeType === Node.TEXT_NODE ? root.parentNode ?? root : root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      const span = n.parentElement;
      const tl = span?.closest(".textLayer");
      if (!span || !tl || !container.contains(tl)) continue;
      const page = Number((tl.closest(".page") as HTMLElement | null)?.dataset.index);
      if (!Number.isInteger(page) || !layerFor(page)) continue;
      const len = n.textContent?.length ?? 0;
      const start = n === range.startContainer ? range.startOffset : 0;
      const end = n === range.endContainer ? range.endOffset : len;
      if (end <= start) continue;
      const sub = document.createRange();
      sub.setStart(n, start);
      sub.setEnd(n, end);
      let entry = pages.get(page);
      if (!entry) pages.set(page, (entry = { frags: [], parts: [], span: null }));
      const angle = textAngle(span, tl);
      for (const c of sub.getClientRects()) {
        if (c.width >= 0.5 && c.height >= 0.5) entry.frags.push({ l: c.left, t: c.top, r: c.right, b: c.bottom, angle });
      }
      const piece = (n.textContent ?? "").slice(start, end);
      // Nye tekstbiter (span) er som regel et nytt ord eller en ny linje.
      entry.parts.push(entry.span && entry.span !== span ? ` ${piece}` : piece);
      entry.span = span;
    }
  }
  const out: Array<{ page: number; points: Pt[]; text: string }> = [];
  for (const [page, { frags, parts }] of pages) {
    const layer = layerFor(page)!;
    const box = layer.el.isConnected ? layer.el.getBoundingClientRect() : null;
    if (!box || !box.width || !box.height) continue;
    const g = layer.geom;
    const toPdf = (x: number, y: number): Pt => {
      const [px, py] = g.convertToPdfPoint(((x - box.left) / box.width) * g.width, ((y - box.top) / box.height) * g.height) as number[];
      return [Math.round(px * 100) / 100, Math.round(py * 100) / 100];
    };
    const points: Pt[] = [];
    for (const f of mergeFrags(frags)) {
      // Hjørnene slik teksten leses: øvre venstre, øvre høyre, nedre venstre, nedre høyre.
      const corners: Record<number, [number, number][]> = {
        0: [[f.l, f.t], [f.r, f.t], [f.l, f.b], [f.r, f.b]],
        90: [[f.r, f.t], [f.r, f.b], [f.l, f.t], [f.l, f.b]],
        180: [[f.r, f.b], [f.l, f.b], [f.r, f.t], [f.l, f.t]],
        270: [[f.l, f.b], [f.l, f.t], [f.r, f.b], [f.r, f.t]],
      };
      for (const [x, y] of corners[f.angle]) points.push(toPdf(x, y));
    }
    if (points.length) out.push({ page, points, text: parts.join("").replace(/\s+/g, " ").trim() });
  }
  return out;
}

/** Tekstens retning på skjermen (0, 90, 180 eller 270 grader med klokka). */
function textAngle(span: Element, layer: Element): number {
  let deg = Number((layer as HTMLElement).dataset.mainRotation) || 0;
  const t = getComputedStyle(span).transform;
  const m = /^matrix\(([^,]+),([^,]+)/.exec(t);
  if (m) deg += (Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI;
  return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
}

/** Slår sammen bitene av merket tekst som står på samme linje, til én firkant per linje. */
function mergeFrags(frags: Frag[]): Frag[] {
  const out: Frag[] = [];
  for (const f of frags) {
    const vertical = f.angle % 180 !== 0;
    // Tykkelsen er linjehøyden; «langs» er leseretningen.
    const cross = (x: Frag): [number, number] => (vertical ? [x.l, x.r] : [x.t, x.b]);
    const along = (x: Frag): [number, number] => (vertical ? [x.t, x.b] : [x.l, x.r]);
    const [c0, c1] = cross(f);
    const [a0, a1] = along(f);
    const line = out.find((o) => {
      if (o.angle !== f.angle) return false;
      const [o0, o1] = cross(o);
      const overlap = Math.min(o1, c1) - Math.max(o0, c0);
      const thick = Math.min(o1 - o0, c1 - c0);
      if (overlap < thick * 0.5) return false;
      const [p0, p1] = along(o);
      return Math.max(p0, a0) - Math.min(p1, a1) <= Math.max(o1 - o0, c1 - c0);
    });
    if (line) {
      line.l = Math.min(line.l, f.l);
      line.t = Math.min(line.t, f.t);
      line.r = Math.max(line.r, f.r);
      line.b = Math.max(line.b, f.b);
    } else out.push({ ...f });
  }
  return out;
}
