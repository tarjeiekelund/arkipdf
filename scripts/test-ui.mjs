// Røyktest av grensesnittet i en ekte nettleser: npm run test:ui
//
// Starter Vite, åpner appen i Chromium (Playwright) og sjekker at verktøylinja og
// linjene til verktøyene får plass på én rad i vanlige vindusbredder, at menyene
// virker, og at gulmerking og sladding fungerer fra start til slutt.
// Krever Playwright med Chromium (npx playwright install chromium).
import { createServer } from "vite";
import { PDFDocument, PDFName, PDFOperator, StandardFonts } from "pdf-lib";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Playwright i prosjektet, ellers en som er installert globalt (NODE_PATH).
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  try {
    ({ chromium } = createRequire(import.meta.url)("playwright"));
  } catch {
    console.error("test:ui trenger Playwright: npm i -D playwright && npx playwright install chromium");
    process.exit(1);
  }
}

// Et lite dokument med tekst å gulmerke og sladde.
const dir = mkdtempSync(join(tmpdir(), "arkipdf-ui-"));
const file = join(dir, "test.pdf");
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  ["Beskrivelse av endringer i tegningssettet", "Tilbudssum 1 250 000 kr eks. mva.", "Dør D12 er endret fra 900 til 1000 mm."].forEach((t, i) =>
    page.drawText(t, { x: 60, y: 760 - i * 24, size: 14, font }),
  );
  writeFileSync(file, await doc.save());
}

// Det samme med et skjemafelt på siden (skjemasider tegnes på en annen måte).
const formFile = join(dir, "skjema.pdf");
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  ["Beskrivelse av endringer i tegningssettet", "Tilbudssum 1 250 000 kr eks. mva.", "Dør D12 er endret fra 900 til 1000 mm."].forEach((t, i) =>
    page.drawText(t, { x: 60, y: 760 - i * 24, size: 14, font }),
  );
  doc.getForm().createTextField("navn").addToPage(page, { x: 60, y: 600, width: 200, height: 24 });
  writeFileSync(formFile, await doc.save());
}

// Skannet tegning: et svart bilde på 16 × 16 piksler, TIF-komprimert (CCITT gruppe 4).
const scanFile = join(dir, "skannet.pdf");
{
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  page.drawText("Skannet", { x: 20, y: 370, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  // Første rad: 0 hvite og 16 svarte. De neste er like (V0 V0), og så slutt på bildet (EOFB).
  const bits = "001" + "00110101" + "0000010111" + "11".repeat(15) + "000000000001".repeat(2);
  const data = Uint8Array.from(bits.match(/.{1,8}/g), (b) => parseInt(b.padEnd(8, "0"), 2));
  const image = doc.context.stream(data, { Type: "XObject", Subtype: "Image", Width: 16, Height: 16, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: { K: -1, Columns: 16, Rows: 16 } });
  page.node.setXObject(PDFName.of("Im"), doc.context.register(image));
  page.pushOperators(PDFOperator.of("q 200 0 0 200 100 100 cm /Im Do Q"));
  writeFileSync(scanFile, await doc.save());
}

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const errors = [];
const failures = [];
const check = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
  }
};

async function openApp(width, path = file) {
  const page = await browser.newPage({ viewport: { width, height: 820 } });
  page.on("pageerror", (e) => errors.push(`${width}: ${e.message}`));
  await page.goto(url);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('.empty button:has-text("Åpne PDF")')]);
  await chooser.setFiles(path);
  await page.waitForSelector(".textLayer span");
  await page.waitForTimeout(300);
  return page;
}

const spans = (page) =>
  page.$$eval(".textLayer span", (els) => els.map((e) => ({ t: e.textContent, ...e.getBoundingClientRect().toJSON() })).filter((s) => s.t.trim()));

try {
  for (const width of [1440, 1366, 1100]) {
    const page = await openApp(width);
    await check(`${width}: verktøylinja får plass`, async () => {
      const outside = await page.evaluate(() =>
        [...document.querySelectorAll(".toolbar button, .toolbar input")].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.title || e.textContent),
      );
      assert.deepEqual(outside, []);
    });
    for (const [key, name] of [["m", "Mål"], ["k", "Merk"], ["e", "Rediger"]]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(200);
      await check(`${width}: ${name} står på én rad`, async () => {
        const bar = await page.evaluate(() => {
          const b = [...document.querySelectorAll(".subbar:not([hidden])")].find((x) => !x.classList.contains("unsaved-bar"));
          return b && { h: b.getBoundingClientRect().height, over: b.scrollWidth > b.clientWidth + 1 };
        });
        assert.ok(bar, "linja vises");
        assert.ok(bar.h < 60 && !bar.over, JSON.stringify(bar));
      });
      await check(`${width}: ${name} har hjelpetekst nederst`, async () => {
        assert.ok(await page.isVisible(".subbar:not([hidden]) .mode-hint"));
      });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
    await page.close();
  }

  // Kort drag over tekst ved lav zoom: Chromium startet ikke noe utvalg (se setupTextSelection i viewer.ts).
  {
    const low = await openApp(1366);
    for (let i = 0; i < 5; i++) {
      await low.keyboard.press("Control+-");
      await low.waitForTimeout(150);
    }
    await low.waitForTimeout(500);
    await check("Merke tekst ved lav zoom", async () => {
      const s = (await spans(low)).find((x) => x.t.startsWith("Tilbudssum"));
      const y = s.top + s.height / 2;
      await low.mouse.move(s.left + s.width * 0.42, y);
      await low.mouse.down();
      await low.mouse.move(s.left + s.width * 0.7, y, { steps: 6 });
      await low.mouse.up();
      const sel = await low.evaluate(() => getSelection().toString());
      assert.ok(sel.includes("50 000"), `utvalget er «${sel}» (zoom ${await low.textContent(".zoom-btn")})`);
    });
    await low.close();
  }

  const page = await openApp(1366);
  await check("Dokument-menyen", async () => {
    await page.click(".tb-doc");
    const items = await page.$$eval(".popover .pi-label", (els) => els.map((e) => e.textContent));
    assert.deepEqual(items, ["Sorter sider", "Eksporter sider…", "Reduser filstørrelse…", "Skriv ut…"]);
    await page.keyboard.press("Escape");
  });
  await check("Zoommenyen: hel side", async () => {
    await page.click(".zoom-btn");
    await page.click('.popover .popover-item:has-text("Hel side")');
    await page.waitForTimeout(300);
    assert.ok(!(await page.isVisible(".popover")));
  });
  await check("Gulmerking fra knappene ved merket tekst", async () => {
    const s = (await spans(page)).find((x) => x.t.startsWith("Beskrivelse"));
    await page.mouse.move(s.left + 2, s.top + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.right - 2, s.top + s.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForSelector(".text-popup:not([hidden])");
    await page.click(".text-popup .swatch >> nth=0");
    await page.waitForTimeout(200);
    assert.equal(await page.$$eval(".highlightLayer path", (e) => e.length), 1);
    assert.ok(await page.isVisible(".unsaved-bar"), "linja «Endret» viser at noe er ulagret");
  });
  await check("Sladding av merket tekst", async () => {
    await page.click('.tb-modes button:has-text("Sladd")');
    // Linja gjør dokumentvinduet lavere, og «Hel side» tegner siden på nytt.
    await page.waitForTimeout(900);
    const s = (await spans(page)).find((x) => x.t.startsWith("Tilbudssum"));
    // Dra over beløpet.
    await page.mouse.move(s.left + s.width * 0.36, s.top + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.right - 2, s.top + s.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert.ok((await page.$$eval(".redact-mark", (e) => e.length)) >= 1, "området er valgt");
    await page.click(".redact-bar .danger");
    await page.waitForSelector(".modal");
    await page.click('.modal footer button:has-text("Lås sladding")');
    await page.waitForTimeout(1200);
    const text = (await spans(page)).map((x) => x.t).join(" ");
    assert.ok(!text.includes("250"), text);
    assert.ok(text.includes("Tilbudssum"), text);
  });
  await page.close();

  // Som i Windows-appen: Utforsker starter ArkiPDF én gang per markert fil.
  {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    p.on("pageerror", (e) => errors.push(`sammenslåing: ${e.message}`));
    await p.addInitScript(() => {
      const callbacks = {};
      let n = 0;
      window.__launch = (merge, files) => callbacks[window.__openFiles]({ event: "open-files", id: 1, payload: [merge, files] });
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
        transformCallback: (cb) => ((callbacks[++n] = cb), n),
        invoke: async (cmd, args) => {
          if (cmd === "startup_files") {
            window.__listeningFirst = !!window.__openFiles;
            return [true, ["C:\\p\\tegning 10.pdf"]];
          }
          if (cmd === "plugin:event|listen" && args.event === "open-files") window.__openFiles = args.handler;
          return null;
        },
      };
    });
    await p.goto(url);
    const names = () => p.$$eval(".file-list .file-name", (els) => els.map((e) => e.textContent));
    await check("Filer fra Utforsker samles i én sammenslåing", async () => {
      await p.waitForFunction(() => window.__listeningFirst !== undefined);
      assert.ok(await p.evaluate(() => window.__listeningFirst), "lytter før oppstartsfilene hentes");
      await p.evaluate(() => {
        window.__launch(true, ["C:\\p\\tegning 2.pdf"]);
        window.__launch(true, ["C:\\p\\Beskrivelse.docx"]);
      });
      await p.waitForSelector(".file-list li");
      assert.deepEqual(await names(), ["Beskrivelse.docx", "tegning 2.pdf", "tegning 10.pdf"]);
      await p.evaluate(() => window.__launch(true, ["C:\\p\\vedlegg.png"]));
      await p.waitForFunction(() => document.querySelectorAll(".file-list li").length === 4);
      assert.equal(await p.$$eval(".backdrop", (e) => e.length), 1, "én dialog");
      await p.click('.modal footer button:has-text("Avbryt")');
      await p.evaluate(() => window.__launch(true, ["C:\\p\\ny.pdf"]));
      await p.waitForSelector(".file-list li");
      assert.deepEqual(await names(), ["ny.pdf"], "ny dialog etter at den forrige er lukket");
    });
    await p.close();
  }

  // Startsiden forteller om Office, og knappene får plass i et smalt vindu.
  {
    const p = await browser.newPage({ viewport: { width: 640, height: 600 } });
    p.on("pageerror", (e) => errors.push(`startside: ${e.message}`));
    await p.goto(url);
    await check("Startsiden: Office til PDF", async () => {
      const b = await p.locator('.empty button:has-text("Office til PDF")').boundingBox();
      assert.ok(b && b.x >= 0 && b.x + b.width <= 640, JSON.stringify(b));
      await p.click('.empty button:has-text("Office til PDF")');
      await p.waitForSelector('#toast:has-text("Windows-appen")');
    });
    await p.close();
  }

  // Sidepanelet vises når appen starter, og knappen ytterst til venstre skjuler og viser det.
  {
    const p = await openApp(1366);
    await check("Sidepanelet vises og kan skjules med knappen", async () => {
      assert.ok(await p.isVisible(".sidebar .thumb-list"), "panelet vises ved start");
      await p.click(".toolbar .tb-sidebar.btn");
      assert.ok(!(await p.isVisible(".sidebar")), "skjult etter klikk");
      await p.click(".toolbar .tb-sidebar.btn");
      assert.ok(await p.isVisible(".sidebar .thumb-list"), "vist igjen");
    });
    await p.close();
  }

  // To drag over samme tekst gir ett område, ikke to oppå hverandre.
  {
    const p = await openApp(1366);
    await check("Overlappende sladding på samme linje slås sammen", async () => {
      await p.click('.tb-modes button:has-text("Sladd")');
      await p.waitForTimeout(900);
      const s = (await spans(p)).find((x) => x.t.startsWith("Tilbudssum"));
      const y = s.top + s.height / 2;
      const drag = async (from, to) => {
        await p.mouse.move(s.left + s.width * from, y);
        await p.mouse.down();
        await p.mouse.move(s.left + s.width * to, y, { steps: 8 });
        await p.mouse.up();
        await p.waitForTimeout(200);
      };
      const boxes = () => p.$$eval(".redact-mark", (els) => els.map((e) => e.getBoundingClientRect().width));
      await drag(0.4, 0.6);
      const [first] = await boxes();
      await drag(0.1, 0.8);
      const after = await boxes();
      assert.equal(after.length, 1, "ett område");
      assert.ok(after[0] > first * 2, `området er utvidet (${first} → ${after[0]})`);
      await drag(0.9, 0.5);
      const last = await boxes();
      assert.equal(last.length, 1, "fortsatt ett område");
      assert.ok(last[0] > after[0], "utvidet mot høyre");
    });
    await p.close();
  }

  // Sladding til vurdering: spør og lagrer som kopi første gang; etterpå lagres
  // nye områder med Ctrl+S uten spørsmål.
  for (const [path, kind] of [[file, ""], [formFile, " (skjema)"]]) {
    const p = await openApp(1366, path);
    const dialogs = [];
    p.on("dialog", (d) => (dialogs.push(d.message()), void d.accept()));
    const downloads = [];
    p.on("download", (d) => downloads.push(d.suggestedFilename()));
    const markWord = async (start) => {
      const s = (await spans(p)).find((x) => x.t.startsWith(start));
      await p.mouse.move(s.left + 2, s.top + s.height / 2);
      await p.mouse.down();
      await p.mouse.move(s.left + s.width * 0.4, s.top + s.height / 2, { steps: 6 });
      await p.mouse.up();
      await p.waitForTimeout(200);
    };
    // Røde piksler på siden og på miniatyren. Windows gir tekst fargede kanter (ClearType), så
    // siden måles først uten merker. En ramme gir flere hundre piksler til.
    // Merkene i fila tegnes ikke på siden; det er merkingene i verktøyet som vises.
    const redPixels = () =>
      p.$eval(".page canvas", (c) => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90) n++;
        return n;
      });
    const thumbRed = () =>
      p.$eval(".thumb-item img", async (img) => {
        await img.decode().catch(() => {});
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] < 110 && d[i + 2] < 110) n++;
        return n;
      });
    const clean = { page: await redPixels(), thumb: await thumbRed() };
    const noFrame = (n, before, msg) => assert.ok(Math.abs(n - before) <= 20, `${msg} (${n} røde piksler, ${before} før merking)`);
    await check(`Sladding til vurdering spør bare første gang${kind}`, async () => {
      await p.click('.tb-modes button:has-text("Sladd")');
      await p.waitForTimeout(900);
      await markWord("Tilbudssum");
      await p.click('.redact-bar button:has-text("Til vurdering")');
      await p.waitForTimeout(1500);
      assert.equal(dialogs.length, 1, "spør første gang");
      assert.equal(downloads.length, 1, "lagret som kopi");
      assert.ok(downloads[0].includes("sladding til vurdering"), downloads[0]);
      assert.ok(await p.isVisible('.redact-status:has-text("Forslag fra fila")'));
      // Et nytt område: ingen spørsmål, bare «Endret» til det lagres.
      await markWord("Dør");
      assert.equal(dialogs.length, 1, "ingen nye spørsmål");
      assert.equal(downloads.length, 1, "ingen ny lagring");
      assert.ok(await p.isVisible(".unsaved-bar"), "linja «Endret» vises");
      assert.ok(await p.isVisible('.redact-bar button:has-text("Lagre forslaget"):not([disabled])'));
      await p.keyboard.press("Control+s");
      await p.waitForTimeout(1500);
      assert.equal(dialogs.length, 1, "Ctrl+S spør ikke");
      assert.equal(downloads.length, 2, "lagret");
      assert.ok(!(await p.isVisible(".unsaved-bar")), "alt er lagret");
      assert.equal(await p.$$eval(".redact-mark", (e) => e.length), 2, "begge områdene står i forslaget");
    });
    await check(`Fjernet forslag forsvinner med en gang${kind}`, async () => {
      await p.waitForTimeout(800);
      noFrame(await redPixels(), clean.page, "ingen røde rammer tegnet fra fila");
      // Miniatyren: tegnet uten merkene fra fila, med merkingene som rammer over.
      await p.waitForTimeout(800);
      noFrame(await thumbRed(), clean.thumb, "miniatyren har ingen rammer fra fila");
      assert.equal(await p.$$eval(".thumb-item .thumb-mark", (e) => e.length), 2, "to rammer på miniatyren");
      await p.click('.redact-bar button:has-text("Fjern alle")');
      await p.waitForTimeout(200);
      assert.equal(await p.$$eval(".redact-mark", (e) => e.length), 0);
      noFrame(await redPixels(), clean.page, "ingen røde rammer igjen");
      assert.equal(await p.$$eval(".thumb-item .thumb-mark", (e) => e.length), 0, "ingen rammer igjen på miniatyren");
      assert.ok(await p.isVisible(".unsaved-bar"), "fjerningen må lagres");
    });
    await p.close();
  }
  await check("Skannet tegning (TIF-komprimert) vises", async () => {
    const p = await openApp(1280, scanFile);
    await p.waitForTimeout(1000);
    const [r] = await p.$eval(".page canvas", (c) => [...c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data]);
    assert.ok(r < 50, `midt i bildet skal være svart (${r})`);
    // Sladd et område øverst til venstre i bildet: resten av skanningen skal stå igjen.
    await p.click('.tb-modes button:has-text("Sladd")');
    await p.waitForTimeout(900);
    const box = await p.locator(".page canvas").first().boundingBox();
    const at = (x, y) => [box.x + (x / 400) * box.width, box.y + (y / 400) * box.height];
    await p.mouse.move(...at(80, 80));
    await p.mouse.down();
    await p.mouse.move(...at(150, 150), { steps: 5 });
    await p.mouse.up();
    await p.click(".redact-bar .danger");
    await p.click('.modal footer button:has-text("Lås sladding")');
    await p.waitForTimeout(1500);
    const [left] = await p.$eval(".page canvas", (c) => [...c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data]);
    assert.ok(left < 50, `resten av skanningen skal stå igjen etter sladding (${left})`);
    await p.close();
  });
  // Sladding som ikke er låst: valgte områder går ikke tapt i det stille, og ingen får
  // en usladdet fil uten å bli advart.
  {
    const p = await openApp(1280);
    const dialogs = [];
    let answer = false;
    p.on("dialog", (d) => {
      dialogs.push(d.message());
      void (answer ? d.accept() : d.dismiss());
    });
    const downloads = [];
    p.on("download", (d) => downloads.push(d.suggestedFilename()));
    const marks = () => p.$$eval(".redact-mark", (e) => e.length);
    await check("Ulåst sladding: advarer ved lagring og lukking", async () => {
      await p.click('.tb-modes button:has-text("Sladd")');
      await p.waitForTimeout(900);
      await p.fill(".redact-search", "Tilbudssum");
      await p.press(".redact-search", "Enter");
      await p.waitForTimeout(400);
      assert.equal(await marks(), 1);
      await p.click(".viewer", { position: { x: 5, y: 5 } }).catch(() => {});
      await p.keyboard.press("Control+Shift+S");
      await p.waitForTimeout(500);
      assert.equal(dialogs.length, 1, "«Lagre som» advarer");
      assert.ok(dialogs[0].includes("ikke låst"), dialogs[0]);
      assert.equal(downloads.length, 0, "«Nei» lagrer ikke");
      await p.evaluate(() => document.activeElement?.blur());
      await p.keyboard.press("Control+w");
      await p.waitForTimeout(300);
      assert.equal(dialogs.length, 2, "lukking spør");
      assert.ok(dialogs[1].includes("valgt for sladding"), dialogs[1]);
      assert.equal(await marks(), 1, "fanen er fortsatt åpen");
    });
    await check("Låst sladding kan angres, og områdene kommer tilbake", async () => {
      await p.click(".redact-bar .danger");
      await p.click('.modal footer button:has-text("Lås sladding")');
      await p.waitForTimeout(1500);
      assert.equal(await marks(), 0, "områdene er brukt opp");
      assert.ok(!(await spans(p)).some((x) => x.t.includes("Tilbudssum")), "teksten er borte");
      await p.keyboard.press("Control+z");
      await p.waitForTimeout(1500);
      assert.ok((await spans(p)).some((x) => x.t.includes("Tilbudssum")), "teksten er tilbake");
      assert.equal(await marks(), 1, "området er tilbake");
    });
    await p.close();
  }
  // Endret forslag til sladding: lukking spør først.
  {
    const p = await openApp(1280);
    const dialogs = [];
    let answer = true;
    p.on("dialog", (d) => {
      dialogs.push(d.message());
      void (answer ? d.accept() : d.dismiss());
    });
    await check("Endret forslag: spør før fanen lukkes", async () => {
      await p.click('.tb-modes button:has-text("Sladd")');
      await p.waitForTimeout(900);
      for (const word of ["Tilbudssum", "Beskrivelse"]) {
        await p.fill(".redact-search", word);
        await p.press(".redact-search", "Enter");
        await p.waitForTimeout(400);
        if (word === "Tilbudssum") {
          await p.click('.redact-bar button:has-text("Til vurdering")');
          await p.waitForTimeout(1500);
        }
      }
      assert.equal(dialogs.length, 1);
      answer = false;
      await p.evaluate(() => document.activeElement?.blur());
      await p.keyboard.press("Control+w");
      await p.waitForTimeout(300);
      assert.equal(dialogs.length, 2, "lukking spør");
      assert.ok(dialogs[1].includes("forslaget til sladding"), dialogs[1]);
    });
    await p.close();
  }
  // Tastene, filslipp og filer som endres av andre programmer.
  {
    const p = await openApp(1366);
    const dialogs = [];
    let answer = false;
    p.on("dialog", (d) => {
      dialogs.push(d.message());
      void (answer ? d.accept() : d.dismiss());
    });
    const make = async (texts) => {
      const d = await PDFDocument.create();
      for (const t of texts) d.addPage([595, 842]).drawText(t, { x: 60, y: 760, size: 14 });
      return [...(await d.save())];
    };
    const drop = (name, bytes) =>
      p.evaluate(
        ([n, b]) => {
          const t = new DataTransfer();
          t.items.add(new File([new Uint8Array(b)], n));
          window.dispatchEvent(new DragEvent("drop", { dataTransfer: t, bubbles: true, cancelable: true }));
        },
        [name, bytes],
      );
    const text = async () => (await spans(p)).map((x) => x.t).join(" ");
    await check("Ctrl+R og de andre nettlesertastene laster ikke appen på nytt", async () => {
      await p.evaluate(() => {
        window.__keys = {};
        window.addEventListener("keydown", (e) => setTimeout(() => (window.__keys[e.key] = e.defaultPrevented)));
      });
      for (const k of ["Control+r", "Control+j", "F7", "Alt+ArrowLeft"]) await p.keyboard.press(k);
      await p.waitForTimeout(100);
      const keys = await p.evaluate(() => window.__keys);
      assert.deepEqual([keys.r, keys.j, keys.F7, keys.ArrowLeft], [true, true, true, true]);
    });
    await drop("tegning.pdf", await make(["Gammel utgave", "Side to", "Side tre"]));
    await p.waitForTimeout(1200);
    await check("PageDown virker etter klikk på en knapp og en miniatyr", async () => {
      const top = () => p.$eval(".viewer", (e) => e.scrollTop);
      await p.click('.toolbar button[title*="Zoom inn"]');
      await p.waitForTimeout(300);
      const a = await top();
      await p.keyboard.press("PageDown");
      await p.waitForTimeout(300);
      assert.ok((await top()) > a + 200, "etter knapp");
      await p.click(".thumb-item");
      await p.waitForTimeout(300);
      const b = await top();
      await p.keyboard.press("PageDown");
      await p.waitForTimeout(300);
      assert.ok((await top()) > b + 200, "etter miniatyr");
      await p.click(".thumb-item");
      await p.waitForTimeout(500);
    });
    await check("Fil som er skrevet på nytt av et annet program, lastes inn", async () => {
      await drop("tegning.pdf", await make(["Ny utgave", "Side to", "Side tre"]));
      await p.waitForTimeout(2500);
      const t = await text();
      assert.ok(t.includes("Ny utgave") && !t.includes("Gammel"), t);
      assert.equal(await p.locator(".doc-tab").count(), 2, "samme fane");
    });
    await check("… men ikke over noe som ikke er lagret, og lagring spør først", async () => {
      await p.click(".thumb-item:nth-of-type(3)");
      await p.keyboard.press("Delete");
      await p.waitForTimeout(1200);
      await drop("tegning.pdf", await make(["Tredje utgave", "Side to", "Side tre"]));
      await p.waitForTimeout(2000);
      assert.ok(!(await text()).includes("Tredje utgave"));
      assert.equal(await p.locator(".thumb-item").count(), 2, "endringen er i behold");
      await p.keyboard.press("Control+s");
      await p.waitForTimeout(500);
      assert.ok(dialogs.at(-1)?.includes("endret av et annet program"), String(dialogs.at(-1)));
      assert.ok(await p.isVisible(".unsaved-bar"), "ikke lagret");
    });
    await check("Slippe filer på sammenslåingen legger dem til der", async () => {
      const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.keyboard.press("Control+m")]);
      await chooser.setFiles(file);
      await p.waitForSelector(".file-list li");
      await drop("b.pdf", await make(["B"]));
      await p.waitForTimeout(400);
      assert.equal(await p.locator(".backdrop").count(), 1, "én dialog");
      assert.equal(await p.locator(".file-list li").count(), 2);
      await p.keyboard.press("Escape");
    });
    await check("Åpne en fil mens siderekkefølgen er endret: spør først", async () => {
      await p.keyboard.press("Control+k");
      await p.waitForSelector(".organizer .card");
      await p.click(".organizer .card");
      await p.keyboard.press("Delete");
      const n = dialogs.length;
      await drop("c.pdf", await make(["C"]));
      await p.waitForTimeout(500);
      assert.equal(dialogs.length, n + 1);
      assert.ok(await p.isVisible(".organizer"), "sorteringen er i behold");
    });
    await p.close();
  }
  // Store ark kan ha UserUnit: én enhet i PDF-en er da mer enn 1/72" på arket.
  {
    const doc = await PDFDocument.create();
    const pg = doc.addPage([400, 300]);
    pg.drawText("Stort ark", { x: 10, y: 280, size: 10 });
    pg.node.set(PDFName.of("UserUnit"), doc.context.obj(2));
    const big = join(dir, "userunit.pdf");
    writeFileSync(big, await doc.save());
    const p = await openApp(1366, big);
    await check("Mål på ark med UserUnit", async () => {
      await p.keyboard.press("m");
      await p.selectOption(".measure-bar select", "100");
      const b = await p.locator(".page canvas").first().boundingBox();
      // Halve bredden: 200 enheter = 400 punkter = 141,1 mm på arket = 14,11 m i 1:100.
      await p.mouse.click(b.x + b.width * 0.25, b.y + b.height / 2);
      await p.mouse.click(b.x + b.width * 0.75, b.y + b.height / 2);
      await p.waitForSelector(".measure-list li");
      const t = await p.textContent(".measure-list .measure-value");
      assert.ok(Math.abs(parseFloat(t.replace(",", ".")) - 14.11) < 0.15, t);
    });
    await p.close();
  }
  // Låst PDF (kryptert, uten passord for å åpne): si fra når målingen starter, og bare da.
  {
    const locked = "JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPDQxM2NmZjRjYTc+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMwovS2lkcyBbIDQgMCBSIDUgMCBSIDYgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAzMDAgNDAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovVHlwZSAvUGFnZQovUmVzb3VyY2VzIDw8Cj4+Ci9NZWRpYUJveCBbIDAuMCAwLjAgMzAwIDQwMCBdCi9QYXJlbnQgMiAwIFIKPj4KZW5kb2JqCjYgMCBvYmoKPDwKL1R5cGUgL1BhZ2UKL1Jlc291cmNlcyA8PAo+PgovTWVkaWFCb3ggWyAwLjAgMC4wIDMwMCA0MDAgXQovUGFyZW50IDIgMCBSCj4+CmVuZG9iago3IDAgb2JqCjw8Ci9WIDIKL1IgMwovTGVuZ3RoIDEyOAovUCA0Mjk0OTY3MjkyCi9GaWx0ZXIgL1N0YW5kYXJkCi9PIDwyM2Q1MWJiODA4MWFiZGU0MTJkNTFkYmY5MDE3Y2NhYTMxZTc3NjJkNDU3MGRhYmUyNGIzMmUyNzRlNmJlMTA4PgovVSA8MmQ2MTU3MzQxYzk2NzMzOGZhYzQ4ZTkwMTNhMmRmOTIyOGJmNGU1ZTRlNzU4YTQxNjQwMDRlNTZmZmZhMDEwOD4KPj4KZW5kb2JqCnhyZWYKMCA4CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAxNSAwMDAwMCBuIAowMDAwMDAwMDU5IDAwMDAwIG4gCjAwMDAwMDAxMzAgMDAwMDAgbiAKMDAwMDAwMDE3OSAwMDAwMCBuIAowMDAwMDAwMjczIDAwMDAwIG4gCjAwMDAwMDAzNjcgMDAwMDAgbiAKMDAwMDAwMDQ2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDgKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDM4MzMzNTY0MzQ2NDMxMzczMTM0NjEzNTM2MzM2MjM5Mzk2NDYxNjEzNzMwMzkzNTYyMzk2NjYzMzEzNDMxMzg+IDwzODMzMzU2NDM0NjQzMTM3MzEzNDYxMzUzNjMzNjIzOTM5NjQ2MTYxMzczMDM5MzU2MjM5NjY2MzMxMzQzMTM4PiBdCi9FbmNyeXB0IDcgMCBSCj4+CnN0YXJ0eHJlZgo2NzYKJSVFT0YK";
    const p = await openApp(1366);
    await check("Låst PDF: varsel når et verktøy åpnes", async () => {
      await p.keyboard.press("m");
      await p.waitForTimeout(400);
      assert.equal(await p.locator('#toast.show:has-text("låst for endring")').count(), 0, "ikke for vanlige filer");
      await p.keyboard.press("m");
      await p.evaluate((b64) => {
        const t = new DataTransfer();
        t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "last.pdf"));
        window.dispatchEvent(new DragEvent("drop", { dataTransfer: t, bubbles: true, cancelable: true }));
      }, locked);
      await p.waitForTimeout(1000);
      await p.keyboard.press("m");
      await p.waitForSelector('#toast.show:has-text("låst for endring")', { timeout: 3000 });
    });
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}

if (errors.length) failures.push(...errors.map((e) => `feil på siden: ${e}`));
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("grensesnitt: OK");
