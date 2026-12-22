// Geometri for sladding av figurer (streker og flater) som bare delvis ligger i
// et område: delen inne i området skjæres bort, resten blir stående.
//
// Områdene regnes om til figurens egne koordinater, der de er konvekse
// firkanter (et rektangel på siden kan bli rotert eller skjevt der).
// - Streker kuttes ved kanten av området (Cyrus–Beck).
// - Flater får området skåret ut: P minus C deles i biter P ∩ (utenfor kant i,
//   innenfor kant 1 … i−1), hver klippet med Sutherland–Hodgman. Bitene ligger
//   i hvert sitt område og overlapper ikke, så fyllregelen (nonzero eller
//   even-odd) gir samme flate som før utenfor området.
import type { Pt } from "./measure-math.ts";

export type Seg = { kind: "l"; p: Pt } | { kind: "c"; c1: Pt; c2: Pt; p: Pt };

export interface Subpath {
  start: Pt;
  segs: Seg[];
  closed: boolean;
}

const EPS = 1e-9;
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Firkanten mot klokka (så «innenfor» er til venstre for hver kant). */
export function ccw(quad: Pt[]): Pt[] {
  return signedArea(quad) < 0 ? [...quad].reverse() : quad;
}

function cubic(p0: Pt, c1: Pt, c2: Pt, p: Pt, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p0[0] + b * c1[0] + c * c2[0] + d * p[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p[1]];
}

/**
 * Delbanen som brutt linje. Kurver deles i biter etter lengden (`steps` gir antall
 * biter for en kurve med gitt kontrollpolygon-lengde). Lukkede delbaner slutter i startpunktet.
 */
export function flatten(sp: Subpath, steps: (len: number) => number): Pt[] {
  const pts: Pt[] = [sp.start];
  let cur = sp.start;
  for (const s of sp.segs) {
    if (s.kind === "l") pts.push(s.p);
    else {
      const len = Math.hypot(s.c1[0] - cur[0], s.c1[1] - cur[1]) + Math.hypot(s.c2[0] - s.c1[0], s.c2[1] - s.c1[1]) + Math.hypot(s.p[0] - s.c2[0], s.p[1] - s.c2[1]);
      const n = Math.max(1, Math.round(steps(len)));
      for (let i = 1; i <= n; i++) pts.push(i === n ? s.p : cubic(cur, s.c1, s.c2, s.p, i / n));
    }
    cur = s.p;
  }
  if (sp.closed && (cur[0] !== sp.start[0] || cur[1] !== sp.start[1])) pts.push(sp.start);
  return pts;
}

/** Delen [t0, t1] av linjestykket a–b som ligger i den konvekse firkanten (mot klokka), eller null. */
export function insideInterval(a: Pt, b: Pt, quad: Pt[]): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const d: Pt = [b[0] - a[0], b[1] - a[1]];
  for (let i = 0; i < quad.length; i++) {
    const p = quad[i];
    const q = quad[(i + 1) % quad.length];
    // Innenfor: cross(p, q, x) >= 0, dvs. num + t·den >= 0.
    const num = cross(p, q, a);
    const den = (q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0];
    if (Math.abs(den) < EPS) {
      if (num < 0) return null;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return t1 - t0 > EPS ? [t0, t1] : null;
}

function pointInQuad(p: Pt, quad: Pt[]): boolean {
  for (let i = 0; i < quad.length; i++) if (cross(quad[i], quad[(i + 1) % quad.length], p) < 0) return false;
  return true;
}

/** Om punktet ligger i polygonet (oddetallsregel; godt nok til å se om et område ligger inne i en flate). */
function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Om den brutte linja går inn i firkanten. */
export function lineTouches(pts: Pt[], quad: Pt[]): boolean {
  if (pts.length === 1) return pointInQuad(pts[0], quad);
  for (let i = 0; i + 1 < pts.length; i++) if (insideInterval(pts[i], pts[i + 1], quad)) return true;
  return false;
}

/** Om flaten (lukket polygon) og firkanten overlapper. */
export function areaTouches(poly: Pt[], quad: Pt[]): boolean {
  const closed = [...poly, poly[0]];
  return lineTouches(closed, quad) || pointInPolygon(quad[0], poly);
}

/** Sutherland–Hodgman mot én halvplan: venstre for p→q (`keepLeft`) eller høyre. */
function clipHalf(poly: Pt[], p: Pt, q: Pt, keepLeft: boolean): Pt[] {
  const side = (x: Pt) => (keepLeft ? 1 : -1) * cross(p, q, x);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) out.push(lerp(a, b, sa / (sa - sb)));
  }
  return out;
}

/** Flaten minus firkanten (mot klokka): bitene som er igjen. */
export function subtractQuad(poly: Pt[], quad: Pt[]): Pt[][] {
  const pieces: Pt[][] = [];
  let rest = poly;
  for (let i = 0; i < quad.length && rest.length >= 3; i++) {
    const p = quad[i];
    const q = quad[(i + 1) % quad.length];
    const piece = clipHalf(rest, p, q, false);
    if (piece.length >= 3 && Math.abs(signedArea(piece)) > EPS) pieces.push(piece);
    rest = clipHalf(rest, p, q, true);
  }
  return pieces;
}

/** Den brutte linja med delene inne i firkantene fjernet: bitene som er igjen. */
export function cutPolyline(pts: Pt[], quads: Pt[][]): Pt[][] {
  // Linjestykker utenfor alle firkantene.
  let segs: Array<[Pt, Pt]> = [];
  for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
  for (const quad of quads) {
    const next: Array<[Pt, Pt]> = [];
    for (const [a, b] of segs) {
      const iv = insideInterval(a, b, quad);
      if (!iv) {
        next.push([a, b]);
        continue;
      }
      if (iv[0] > EPS) next.push([a, lerp(a, b, iv[0])]);
      if (iv[1] < 1 - EPS) next.push([lerp(a, b, iv[1]), b]);
    }
    segs = next;
  }
  // Sammenhengende stykker blir én linje igjen, så hjørnene tegnes som før.
  const lines: Pt[][] = [];
  for (const [a, b] of segs) {
    const last = lines[lines.length - 1];
    const end = last?.[last.length - 1];
    if (end && end[0] === a[0] && end[1] === a[1]) last.push(b);
    else lines.push([a, b]);
  }
  return lines;
}

type Box = [number, number, number, number];

/**
 * Legger et nytt område til de som er valgt på siden, uten å stable dem oppå
 * hverandre: ligger det helt inne i et annet, trengs det ikke, og områder som
 * ligger helt inne i det nye, går ut.
 *
 * For tekst (`text` er retningen på linja) slås det også sammen med områder det
 * overlapper på samme linje. Linjene over og under holdes utenfor, selv om
 * kantene overlapper litt. Områder som er dradd fritt, slås ikke sammen, for da
 * ville noe som ikke er valgt, blitt sladdet.
 */
export function joinArea<T extends { rect: Box }>(marks: T[], added: T, text?: "horizontal" | "vertical"): T[] {
  const inside = (a: Box, b: Box) => a[0] >= b[0] - 0.01 && a[1] >= b[1] - 0.01 && a[2] <= b[2] + 0.01 && a[3] <= b[3] + 0.01;
  // `u` er langs linja, `v` på tvers.
  const [u, v] = text === "vertical" ? [1, 0] : [0, 1];
  const sameLine = (a: Box, b: Box) => {
    const tol = 0.3 * Math.min(a[v + 2] - a[v], b[v + 2] - b[v]);
    return Math.abs(a[v] - b[v]) <= tol && Math.abs(a[v + 2] - b[v + 2]) <= tol && a[u] <= b[u + 2] && b[u] <= a[u + 2];
  };
  let rest = marks;
  let area = added;
  for (;;) {
    if (rest.some((m) => inside(area.rect, m.rect))) return rest;
    rest = rest.filter((m) => !inside(m.rect, area.rect));
    const hit = text && rest.find((m) => sameLine(m.rect, area.rect));
    if (!hit) return [...rest, area];
    const [a, b] = [hit.rect, area.rect];
    // Det større området kan nå et nytt på samme linje, så det sjekkes på nytt.
    area = { ...hit, rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] };
    rest = rest.filter((m) => m !== hit);
  }
}
