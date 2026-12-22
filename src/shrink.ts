// Dialogen for «Reduser filstørrelse». Selve jobben gjøres i compress.ts.
import { analyzeSize, browserCodec, compressPdf, PRESETS, type SizeBreakdown } from "./compress";
import { busy, button, errorMessage, h, modal, nextFrame, toast } from "./ui";

export function formatSize(bytes: number): string {
  const nb = (n: number, d: number) => n.toLocaleString("nb-NO", { maximumFractionDigits: d });
  if (bytes >= 1e6) return `${nb(bytes / 1e6, 1)} MB`;
  return `${nb(Math.max(1, Math.round(bytes / 1e3)), 0)} kB`;
}

type Preset = keyof typeof PRESETS;
let lastPreset: Preset = "screen";

export function openShrinkDialog(bytes: Uint8Array, name: string, onDone: (out: Uint8Array) => Promise<void>): void {
  const breakdown = h("div", { class: "size-breakdown" }, h("span", { class: "muted" }, "Ser hva som tar plass…"));
  // Etter at dialogen er tegnet: å lese en stor fil tar et øyeblikk.
  void nextFrame()
    .then(() => analyzeSize(bytes))
    .then((s) => breakdown.replaceChildren(...sizeRows(s)))
    .catch(() => breakdown.remove());
  const option = (value: Preset, title: string, detail: string) =>
    h(
      "label",
      { class: "choice" },
      h("input", { type: "radio", name: "shrink-preset", value, checked: value === lastPreset }),
      h("span", {}, h("strong", {}, title), h("span", { class: "muted" }, detail)),
    );
  const body = h(
    "div",
    { class: "shrink" },
    h("p", {}, `${name} er ${formatSize(bytes.length)}.`),
    breakdown,
    option("smallest", "Minst mulig", "Bilder skaleres ned til 100 dpi og komprimeres hardere, og metadata og programdata som ikke vises, fjernes. For deling og e-post."),
    option("screen", "Skjerm og e-post", "Bilder skaleres ned til 150 dpi slik de står på arket."),
    option("print", "Utskrift", "Bilder skaleres ned til 300 dpi. Beholder full utskriftskvalitet."),
    h("p", { class: "muted" }, "Linjer, tekst og mål er vektorer og røres ikke. Du ser resultatet før du lagrer, og Ctrl+Z angrer."),
  );

  const run = async () => {
    const preset = (body.querySelector("input:checked") as HTMLInputElement).value as Preset;
    lastPreset = preset;
    close();
    const b = busy("Leser dokumentet…", true);
    await nextFrame();
    try {
      const { bytes: out, stats } = await compressPdf(bytes, PRESETS[preset], browserCodec, (done, total) => {
        if (total) b.update(`Behandler bilder (${done} av ${total})`, done / total);
      });
      if (b.cancelled()) return;
      const saved = 1 - stats.after / stats.before;
      if (saved < 0.02) {
        toast(`Fila er allerede kompakt (${formatSize(stats.before)}). Ingenting ble endret.`);
        return;
      }
      b.update("Åpner resultatet…");
      await onDone(out);
      const parts = [`${formatSize(stats.before)} → ${formatSize(stats.after)} (−${Math.round(saved * 100)} %)`];
      if (stats.images) parts.push(`${stats.images} ${stats.images === 1 ? "bilde" : "bilder"} komprimert`);
      if (stats.stripped) parts.push(`${formatSize(stats.stripped)} metadata fjernet`);
      if (stats.duplicates) parts.push(`${stats.duplicates} duplikater fjernet`);
      if (stats.skipped) parts.push(`${stats.skipped} ${stats.skipped === 1 ? "bilde" : "bilder"} i formater som ikke støttes, beholdt`);
      toast(`${parts.join(" · ")}. Lagre for å beholde endringen.`, "success");
    } catch (e) {
      toast(`Kunne ikke redusere filstørrelsen: ${errorMessage(e)}`, "error");
    } finally {
      b.done();
    }
  };

  const close = modal("Reduser filstørrelse", body, [button("Avbryt", null, () => close()), button("Reduser", "shrink", () => void run(), { primary: true })]);
}

/** «Hva tar plass»: én rad per del, med størrelse og en søyle. */
function sizeRows(s: SizeBreakdown): HTMLElement[] {
  const rows: Array<[string, number]> = [
    ["Bilder", s.images],
    ["Tekst og vektorgrafikk", s.content],
    ["Fonter", s.fonts],
    ["Metadata og programdata", s.hidden],
    ["Struktur og annet", s.other],
  ];
  const max = Math.max(...rows.map(([, n]) => n), 1);
  const out: HTMLElement[] = [h("strong", {}, "Hva tar plass")];
  for (const [label, n] of rows) {
    if (n < s.total * 0.005) continue;
    const bar = h("span", { class: "size-bar" }, h("span"));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.max(1, (n / max) * 100)}%`;
    const title = `${label}: ${formatSize(n)} (${Math.round((n / s.total) * 100)} % av fila)`;
    bar.title = title;
    out.push(h("div", { class: "size-row" }, h("span", { class: "size-label", title }, label), bar, h("span", { class: "size-value", title }, formatSize(n))));
  }
  const hint = sizeHint(s);
  if (hint) out.push(h("p", { class: "muted" }, hint));
  return out;
}

/** Hva lønner seg for akkurat denne fila? */
function sizeHint(s: SizeBreakdown): string {
  const share = (n: number) => n / s.total;
  const parts: string[] = [];
  if (share(s.hidden) >= 0.05) parts.push(`«Minst mulig» fjerner ${formatSize(s.hidden)} metadata og programdata uten at noe på sidene endres.`);
  if (share(s.images) < 0.2) parts.push("Bildene er en liten del av fila, så lavere bildeoppløsning gir lite her.");
  if (share(s.content) >= 0.4) parts.push(`Tekst og vektorgrafikk (${formatSize(s.content)}) beholdes uendret.`);
  return parts.join(" ");
}
