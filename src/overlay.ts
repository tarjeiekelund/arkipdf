// Lag over sidene for et verktøy (Mål, Merk, Sladd, Rediger): ett lag per
// tegnet side, med et SVG i sidens koordinater, og omregning mellom musa og
// PDF-punkter. Verktøyene lager sitt eget innhold i laget; dette er felles.
import type { Pt } from "./measure-math";
import type { PageGeometry, Viewer } from "./viewer";

/** Det alle lagene har: elementet over siden, et SVG og sidens geometri. */
export interface OverlayLayer {
  el: HTMLElement;
  svg: SVGSVGElement;
  geom: PageGeometry;
}

export interface OverlayOptions<L extends OverlayLayer> {
  /** Lager laget for en side (første gang siden tegnes). */
  create(page: number, geom: PageGeometry): L;
  /** Setter laget inn på siden (som nettopp er tegnet på nytt) og tegner innholdet. */
  attach(page: number, layer: L, pageEl: HTMLDivElement): void;
}

export class PageOverlays<L extends OverlayLayer> {
  readonly layers = new Map<number, L>();

  constructor(viewer: Viewer, o: OverlayOptions<L>) {
    viewer.addPageListener((page, pageEl, geom) => {
      let layer = this.layers.get(page);
      if (!layer) {
        layer = o.create(page, geom);
        this.layers.set(page, layer);
      }
      layer.geom = geom;
      layer.svg.setAttribute("viewBox", `0 0 ${geom.width} ${geom.height}`);
      o.attach(page, layer, pageEl);
    });
  }

  /** Nytt dokument: lagene hørte til det gamle. */
  clear(): void {
    this.layers.clear();
  }

  /**
   * Siden og PDF-punktet under musa. Med `onPage` regnes punktet på den siden
   * også når musa er utenfor (f.eks. mens man drar).
   */
  hit(e: MouseEvent, onPage?: number): { page: number; p: Pt } | null {
    let page: number;
    let box: Element;
    if (onPage !== undefined) {
      const l = this.layers.get(onPage);
      if (!l || !l.el.isConnected) return null;
      page = onPage;
      box = l.el;
    } else {
      const pageEl = (e.target as HTMLElement).closest(".page") as HTMLElement | null;
      if (!pageEl) return null;
      page = Number(pageEl.dataset.index);
      box = pageEl;
    }
    const layer = this.layers.get(page);
    if (!layer) return null;
    const r = box.getBoundingClientRect();
    const g = layer.geom;
    const [x, y] = g.convertToPdfPoint(((e.clientX - r.left) / r.width) * g.width, ((e.clientY - r.top) / r.height) * g.height) as number[];
    return { page, p: [x, y] };
  }

  /** PDF-punkter per skjermpiksel på siden (for treffsoner og håndtak). */
  pointsPerPixel(page: number): number {
    const layer = this.layers.get(page);
    if (!layer || !layer.el.isConnected) return 1;
    return layer.geom.width / (layer.el.getBoundingClientRect().width || 1);
  }

  /** PDF-punkt → punkt i lagets SVG. */
  toView(layer: L, p: Pt): Pt {
    return layer.geom.convertToViewportPoint(p[0], p[1]) as Pt;
  }
}
