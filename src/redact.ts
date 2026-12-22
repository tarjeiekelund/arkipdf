// «Sladd»: merk områder (dra, eller søk etter tekst), se over, og sladd.
// Selve fjerningen gjøres i redact-pdf.ts når man trykker «Sladd».
//
// Merkingene kan også lagres i fila uten å sladde («Til vurdering…»), som
// sladdemerker som Acrobat Pro kan låse. Sladdemerker i fila (også fra Acrobat)
// leses inn som merkinger når dokumentet åpnes.
import type { Pt } from "./measure-math";
import { hideRedactAnnotations, type PDFDocumentProxy } from "./pdf";
import { joinArea } from "./redact-geom";
import { readRedactMarks, type Rect, type RedactArea } from "./redact-pdf";
import { selectionQuads } from "./textselect";
import { PageOverlays } from "./overlay";
import { button, h, toast } from "./ui";
import type { PageGeometry, Viewer } from "./viewer";

interface Mark extends RedactArea {
  id: number;
}

/** Merkingene i et dokument, og områdene slik de står i fila (null: ingen forslag i fila). */
export interface RedactState {
  marks: RedactArea[];
  file: RedactArea[] | null;
}

const copyArea = (a: RedactArea): RedactArea => ({ page: a.page, rect: [...a.rect] as Rect });

interface Layer {
  el: HTMLDivElement;
  svg: SVGSVGElement;
  geom: PageGeometry;
}

const SVG = "http://www.w3.org/2000/svg";

export class Redactor {
  readonly bar: HTMLDivElement;
  active = false;
  private doc: PDFDocumentProxy | null = null;
  /** Merkingene per dokument (de er midlertidige til man trykker «Sladd»). */
  private marksByDoc = new WeakMap<PDFDocumentProxy, Mark[]>();
  private nextId = 1;
  private selected: number | null = null;
  private readonly ov: PageOverlays<Layer>;
  private get layers(): Map<number, Layer> {
    return this.ov.layers;
  }
  private drawing: { page: number; a: Pt; b: Pt; x: number; y: number } | null = null;
  /** Musa er trykket ned på tekst (tekst merkes). */
  private textPress = false;
  private toolBefore: "select" | "hand" = "select";
  /** Merkingene slik de står i fila som sladdemerker (for å se om de er endret). */
  private fileMarks = new WeakMap<PDFDocumentProxy, RedactArea[]>();
  private applyBtn: HTMLButtonElement;
  private reviewBtn: HTMLButtonElement;
  private status: HTMLSpanElement;
  private hint: HTMLSpanElement;
  private search: HTMLInputElement;

  onChange: () => void = () => {};
  /** Sladder områdene (hovedprogrammet skriver endringen inn i dokumentet). */
  onApply: (areas: RedactArea[]) => Promise<boolean> = async () => false;
  /** Lagrer områdene som sladdemerker uten å sladde (sladding i to trinn). */
  onMarkForReview: (areas: RedactArea[]) => Promise<boolean> = async () => false;
  /** Merkingene i dokumentet er endret (sidepanelet viser dem på miniatyrene). */
  onMarks: (doc: PDFDocumentProxy | null, areas: RedactArea[]) => void = () => {};
  /** Sladdemerkene i fila er skjult i visningen; miniatyrene må tegnes på nytt. */
  onFileMarksHidden: (doc: PDFDocumentProxy) => void = () => {};
  /** Dokumentet som ble åpnet, har sladdemerker (forslag til sladding). */
  onMarksInFile: (doc: PDFDocumentProxy, count: number) => void = () => {};

  constructor(private readonly viewer: Viewer) {
    // Laget over hver side (se overlay.ts).
    this.ov = new PageOverlays<Layer>(viewer, { create: (_page, geom) => this.createLayer(geom), attach: (page, layer, pageEl) => this.placeLayer(page, layer, pageEl) });
    this.search = h("input", { type: "search", class: "redact-search", placeholder: "Finn tekst, f.eks. et beløp", "aria-label": "Finn tekst som skal sladdes" });
    this.search.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") void this.markMatches();
      if (e.key === "Escape") this.search.blur();
    });
    this.applyBtn = button("Lås sladding", "lock", () => void this.apply(), { primary: true, className: "danger", title: "Fjern innholdet under de valgte områdene for godt" });
    this.reviewBtn = button("Til vurdering…", null, () => void this.markForReview(), {
      title: "Lagre de valgte områdene i fila som forslag til sladding, uten å fjerne noe, så mottakeren kan se over og låse sladdingen (f.eks. i Acrobat Pro)",
    });
    this.status = h("span", { class: "redact-status muted" });
    this.hint = h("span", { class: "mode-hint" }, "Velg tekst, eller dra over et område · klikk et område og trykk Delete for å fjerne det · Esc avslutter");
    this.bar = h(
      "div",
      { class: "subbar redact-bar", hidden: true },
      h("strong", {}, "Sladd"),
      this.search,
      button("Finn og velg", null, () => void this.markMatches(), { title: "Velg alle steder teksten står, i hele dokumentet" }),
      h("span", { class: "sep" }),
      this.hint,
      button("Fjern alle", null, () => this.clear(), { className: "ghost", title: "Fjern alle valgte områder" }),
      this.status,
      this.reviewBtn,
      this.applyBtn,
      button("", "close", () => this.close(), { title: "Avslutt sladding (Esc)", className: "ghost" }),
    );
    this.setupPointer();
    this.refreshBar();
  }

  private get marks(): Mark[] {
    if (!this.doc) return [];
    let m = this.marksByDoc.get(this.doc);
    if (!m) this.marksByDoc.set(this.doc, (m = []));
    return m;
  }

  private set marks(v: Mark[]) {
    if (this.doc) this.marksByDoc.set(this.doc, v);
  }

  /** Dokumentet har forslag til sladding i fila (sladding i to trinn er i gang). */
  inReview(doc: PDFDocumentProxy): boolean {
    return this.fileMarks.has(doc);
  }

  /**
   * Merkingene, når dokumentet har forslag til sladding i fila og de er endret
   * siden (de skrives inn i fila neste gang den lagres); ellers null.
   */
  reviewChanges(doc: PDFDocumentProxy): RedactArea[] | null {
    const inFile = this.fileMarks.get(doc);
    const marks = this.marksByDoc.get(doc) ?? [];
    if (inFile === undefined || signature(inFile) === signature(marks)) return null;
    return marks.map(copyArea);
  }

  /** Antall områder der sladdingen ikke er låst: innholdet under står fortsatt i dokumentet. */
  pendingFor(doc: PDFDocumentProxy): number {
    return this.marksByDoc.get(doc)?.length ?? 0;
  }

  /** Områder som bare er valgt her, og ikke står som forslag i fila. */
  unlockedFor(doc: PDFDocumentProxy): number {
    return this.inReview(doc) ? 0 : this.pendingFor(doc);
  }

  /** Merkingene i dokumentet, for å ta dem med til en ny utgave av det (se `restore`). */
  snapshot(doc: PDFDocumentProxy): RedactState {
    return { marks: (this.marksByDoc.get(doc) ?? []).map(copyArea), file: this.fileMarks.get(doc)?.map(copyArea) ?? null };
  }

  /**
   * Setter merkingene i en ny utgave av dokumentet. `order` er den gamle indeksen til
   * hver side i den nye utgaven, når sidene er flyttet eller slettet.
   */
  restore(doc: PDFDocumentProxy, state: RedactState, order?: number[]): void {
    const move = (areas: RedactArea[]) => (order ? order.flatMap((src, page) => areas.filter((a) => a.page === src).map((a) => ({ ...copyArea(a), page }))) : areas.map(copyArea));
    const marks = move(state.marks);
    // Uten noe å ta med leses merkene i fila på vanlig måte.
    if (!marks.length && !state.file) return;
    if (state.file) return this.seed(doc, marks, move(state.file));
    this.marksByDoc.set(doc, marks.map((a) => ({ ...a, id: this.nextId++ })));
    this.shown(doc);
  }

  /** Sladdingen er låst: merkingene er brukt opp. */
  forget(doc: PDFDocumentProxy): void {
    this.marksByDoc.set(doc, []);
    this.fileMarks.delete(doc);
    this.shown(doc);
  }

  private shown(doc: PDFDocumentProxy): void {
    if (this.doc !== doc) return;
    this.selected = null;
    this.redrawAll();
    this.refreshBar();
  }

  /**
   * Nytt dokument. Første gang et dokument vises, leses sladdemerkene i fila
   * (`bytes`) inn som merkinger.
   */
  setDocument(doc: PDFDocumentProxy | null, bytes: Uint8Array | null = null): void {
    this.drawing = null;
    this.selected = null;
    this.doc = doc;
    this.layers.clear();
    const fresh = !!doc && !!bytes && !this.marksByDoc.has(doc);
    this.refreshBar();
    if (!doc || !bytes || !fresh) return;
    readRedactMarks(bytes)
      .then((areas) => {
        // Har man rukket å merke selv, blir merkingene stående.
        if (!areas.length || this.marksByDoc.get(doc)?.length) return;
        this.seed(doc, areas);
        this.onMarksInFile(doc, areas.length);
      })
      .catch(() => {
        /* Uleselig eller kryptert: ingen merker. */
      });
  }

  /** Merkingene til et dokument med sladdemerker i fila (`inFile`, når merkingene er endret siden). */
  seed(doc: PDFDocumentProxy, areas: RedactArea[], inFile = areas): void {
    this.marksByDoc.set(doc, areas.map((a) => ({ ...copyArea(a), id: this.nextId++ })));
    this.fileMarks.set(doc, inFile.map(copyArea));
    // Merkene i fila tegnes ikke; merkingene her viser dem (og endringer i dem) i stedet.
    void hideRedactAnnotations(doc)
      .then((hidden) => {
        if (!hidden) return;
        if (this.doc === doc) this.viewer.redrawPages();
        this.onFileMarksHidden(doc);
      })
      .catch(() => {});
    this.shown(doc);
  }

  toggle(): void {
    if (this.active) this.close();
    else this.open();
  }

  open(): void {
    if (this.active) return;
    this.active = true;
    this.toolBefore = this.viewer.tool;
    this.viewer.tool = "select";
    this.viewer.el.classList.add("redacting");
    this.bar.hidden = false;
    this.refreshBar();
    this.onChange();
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    this.drawing = null;
    this.selected = null;
    this.viewer.el.classList.remove("redacting");
    this.viewer.tool = this.toolBefore;
    this.bar.hidden = true;
    this.redrawAll();
    this.onChange();
  }

  handleKey(e: KeyboardEvent): boolean {
    if (!this.active) return false;
    if (e.key === "Escape") {
      if (this.drawing) this.drawing = null;
      else if (this.selected !== null) this.selected = null;
      else return this.close(), true;
      this.redrawAll();
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.selected !== null) {
      this.marks = this.marks.filter((m) => m.id !== this.selected);
      this.selected = null;
      this.redrawAll();
      this.refreshBar();
    } else return false;
    return true;
  }

  /** Om forslaget i fila var endret sist linja ble oppdatert (for å si fra når det endres). */
  private reviewDirty = false;

  private refreshBar(): void {
    const n = this.marks.length;
    this.onMarks(this.doc, this.marks);
    this.applyBtn.disabled = !n;
    this.applyBtn.querySelector("span")!.textContent = n ? `Lås sladding (${n})` : "Lås sladding";
    const inFile = this.doc ? this.fileMarks.get(this.doc) : undefined;
    const changed = inFile !== undefined && signature(inFile) !== signature(this.marks);
    // Til vurdering: når det er noe å lagre, eller merkene i fila skal endres.
    this.reviewBtn.disabled = inFile === undefined ? !n : !changed;
    this.reviewBtn.querySelector("span")!.textContent = inFile === undefined ? "Til vurdering…" : "Lagre forslaget";
    this.reviewBtn.title =
      inFile === undefined
        ? "Lagre de valgte områdene i fila som forslag til sladding, uten å fjerne noe, så mottakeren kan se over og låse sladdingen (f.eks. i Acrobat Pro)"
        : "Lagre endringene i forslaget til sladding (Ctrl+S)";
    this.status.textContent = inFile === undefined ? "" : changed ? "Endret fra forslaget i fila" : "Forslag fra fila";
    // Linja har ikke plass til begge: forslag fra fila er viktigere enn hjelpeteksten.
    this.status.hidden = inFile === undefined;
    this.hint.hidden = inFile !== undefined;
    this.status.title = inFile === undefined ? "" : "Fila har forslag til sladding som ikke er låst. «Lås sladding» fjerner innholdet. Endringer i forslaget lagres med Ctrl+S.";
    // Fanen viser om noe ikke er lagret; si fra når forslaget blir endret eller lagret.
    if (changed !== this.reviewDirty) {
      this.reviewDirty = changed;
      this.onChange();
    }
  }

  private async markForReview(): Promise<void> {
    await this.onMarkForReview(this.marks.map((m) => ({ page: m.page, rect: m.rect })));
  }

  private clear(): void {
    this.marks = [];
    this.selected = null;
    this.redrawAll();
    this.refreshBar();
  }

  /** Legger til et område uten å stable det oppå andre (se `joinArea`). False hvis det var dekket fra før. */
  private join(page: number, rect: Rect, text?: "horizontal" | "vertical"): boolean {
    const before = this.marks.filter((m) => m.page === page);
    const after = joinArea(before, { id: this.nextId++, page, rect }, text);
    if (after === before) return false;
    this.marks = [...this.marks.filter((m) => m.page !== page), ...after];
    if (!this.marks.some((m) => m.id === this.selected)) this.selected = null;
    return true;
  }

  private add(page: number, rect: Rect): void {
    this.join(page, rect);
    this.redraw(page);
    this.refreshBar();
  }

  private async apply(): Promise<void> {
    const marks = this.marks;
    if (!marks.length) return;
    if (await this.onApply(marks.map((m) => ({ page: m.page, rect: m.rect })))) {
      // Dokumentet er byttet ut; merkingene hørte til det gamle.
      this.selected = null;
      this.refreshBar();
    }
  }

  /** Merker alle steder teksten i søkefeltet står. */
  private async markMatches(): Promise<void> {
    const term = this.search.value.trim().toLowerCase().replace(/\s+/g, " ");
    const doc = this.doc;
    if (!term || !doc) return;
    let count = 0;
    let found = 0;
    for (let i = 0; i < doc.numPages; i++) {
      const page = await doc.getPage(i + 1);
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        if (!("str" in it) || !it.str) continue;
        const str = it.str.toLowerCase().replace(/\s/g, " ");
        const t = it.transform;
        const size = Math.hypot(t[2], t[3]) || it.height || 10;
        const len = Math.hypot(t[0], t[1]) || 1;
        const d: Pt = [t[0] / len, t[1] / len];
        const n: Pt = [-d[1], d[0]];
        for (let at = str.indexOf(term); at >= 0; at = str.indexOf(term, at + 1)) {
          // Tegnenes plass anslås ut fra andelen av teksten, med litt margin.
          const u0 = (at / str.length) * it.width - size * 0.25;
          const u1 = ((at + term.length) / str.length) * it.width + size * 0.25;
          const pts: Pt[] = [
            [t[4] + d[0] * u0 + n[0] * -size * 0.3, t[5] + d[1] * u0 + n[1] * -size * 0.3],
            [t[4] + d[0] * u1 + n[0] * -size * 0.3, t[5] + d[1] * u1 + n[1] * -size * 0.3],
            [t[4] + d[0] * u1 + n[0] * size * 1.05, t[5] + d[1] * u1 + n[1] * size * 1.05],
            [t[4] + d[0] * u0 + n[0] * size * 1.05, t[5] + d[1] * u0 + n[1] * size * 1.05],
          ];
          const rect: Rect = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
          found++;
          if (this.join(i, rect, Math.abs(d[0]) < Math.abs(d[1]) ? "vertical" : "horizontal")) count++;
        }
      }
      if (this.doc !== doc) return;
    }
    this.redrawAll();
    this.refreshBar();
    toast(
      count
        ? `${count} treff valgt. Se over områdene før du låser sladdingen.`
        : found
          ? `Alle treff på «${this.search.value.trim()}» er allerede valgt.`
          : `Fant ikke «${this.search.value.trim()}».`,
      count ? "success" : "info",
    );
  }

  // ---------- Mus ----------

  private setupPointer(): void {
    const el = this.viewer.el;
    el.addEventListener("pointerdown", (e) => {
      if (!this.active || e.button !== 0 || this.viewer.panKeyHeld || this.viewer.tool === "hand") return;
      if (!(e.target as HTMLElement).closest(".page")) return;
      const hit = this.hitPage(e);
      if (!hit) return;
      const mark = [...this.marks].reverse().find((m) => m.page === hit.page && hit.p[0] >= m.rect[0] && hit.p[0] <= m.rect[2] && hit.p[1] >= m.rect[1] && hit.p[1] <= m.rect[3]);
      // På tekst: la nettleseren merke teksten; den merkes for sladding når musa slippes.
      const onText = !mark && !!(e.target as HTMLElement).closest(".textLayer span");
      if (!onText) e.preventDefault();
      el.focus({ preventScroll: true });
      if (mark) {
        this.selected = mark.id;
        this.redrawAll();
        return;
      }
      this.selected = null;
      if (onText) {
        this.redrawAll();
        this.textPress = true;
        return;
      }
      window.getSelection()?.removeAllRanges();
      this.drawing = { page: hit.page, a: hit.p, b: hit.p, x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.active || !this.drawing) return;
      const hit = this.hitPage(e, this.drawing.page);
      if (!hit) return;
      this.drawing.b = hit.p;
      this.redraw(this.drawing.page);
    });
    el.addEventListener("pointerup", (e) => {
      const d = this.drawing;
      this.drawing = null;
      if (this.active && this.textPress) {
        this.textPress = false;
        // Utvalget er ferdig når musa slippes (også ved dobbeltklikk på et ord).
        setTimeout(() => this.markSelection());
      }
      if (!this.active || !d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) {
        this.add(d.page, [Math.min(d.a[0], d.b[0]), Math.min(d.a[1], d.b[1]), Math.max(d.a[0], d.b[0]), Math.max(d.a[1], d.b[1])]);
      } else this.redraw(d.page);
    });
  }

  /** Merker teksten som er merket i dokumentet for sladding, én merking per linje. */
  private markSelection(): void {
    if (!this.active) return;
    const found = selectionQuads(this.viewer.el, (page) => this.layers.get(page) ?? null);
    if (!found.length) return;
    window.getSelection()?.removeAllRanges();
    for (const { page, points } of found) {
      for (let i = 0; i + 3 < points.length; i += 4) {
        const q = points.slice(i, i + 4);
        const xs = q.map((p) => p[0]);
        const ys = q.map((p) => p[1]);
        const r: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        // Litt luft over og under linja, så aksenter og descendere dekkes av den svarte boksen.
        // Tegnene fjernes etter midtpunktet sitt, så nabotegnene på linja blir ikke tatt med.
        const vertical = Math.abs(q[1][0] - q[0][0]) < Math.abs(q[1][1] - q[0][1]);
        const pad = 0.12 * (vertical ? r[2] - r[0] : r[3] - r[1]);
        const rect: Rect = vertical ? [r[0] - pad, r[1], r[2] + pad, r[3]] : [r[0], r[1] - pad, r[2], r[3] + pad];
        this.join(page, rect, vertical ? "vertical" : "horizontal");
      }
    }
    this.redrawAll();
    this.refreshBar();
  }

  private hitPage(e: MouseEvent, onPage?: number): { page: number; p: Pt } | null {
    return this.ov.hit(e, onPage);
  }

  // ---------- Tegning ----------

  private createLayer(geom: PageGeometry): Layer {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("preserveAspectRatio", "none");
    const el = h("div", { class: "redactLayer" });
    el.append(svg);
    return { el, svg, geom };
  }

  private placeLayer(page: number, layer: Layer, pageEl: HTMLDivElement): void {
    pageEl.append(layer.el);
    this.redraw(page);
  }

  private redrawAll(): void {
    for (const p of this.layers.keys()) this.redraw(p);
  }

  private redraw(page: number): void {
    const layer = this.layers.get(page);
    if (!layer) return;
    const g = layer.geom;
    const poly = (r: Rect, cls: string) => {
      const el = document.createElementNS(SVG, "polygon");
      const pts: Pt[] = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
      el.setAttribute("points", pts.map((p) => g.convertToViewportPoint(p[0], p[1]).join(",")).join(" "));
      el.setAttribute("class", cls);
      return el;
    };
    const nodes = this.marks.filter((m) => m.page === page).map((m) => poly(m.rect, `redact-mark${m.id === this.selected ? " selected" : ""}`));
    const d = this.drawing?.page === page ? this.drawing : null;
    if (d) nodes.push(poly([Math.min(d.a[0], d.b[0]), Math.min(d.a[1], d.b[1]), Math.max(d.a[0], d.b[0]), Math.max(d.a[1], d.b[1])], "redact-mark drawing"));
    layer.svg.replaceChildren(...nodes);
  }
}

/** Sammenligner merkinger uavhengig av rekkefølge (avrundet, så små tallforskjeller ikke teller). */
function signature(areas: RedactArea[]): string {
  return areas
    .map((a) => `${a.page}:${a.rect.map((v) => v.toFixed(1)).join(",")}`)
    .sort()
    .join("|");
}
