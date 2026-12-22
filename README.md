# ArkiPDF

**ArkiPDF** er en rask PDF-leser for tegninger, laget for arkitekter og
andre som jobber med tegningssett. Den er et lett alternativ til Adobe
Acrobat for det man faktisk gjør til daglig: lese, måle, slå sammen og
presentere tegninger.

Appen het tidligere Blad. Mål som er lagret i PDF-er med Blad, leses som før.

## Funksjoner

| Funksjon | Hvordan |
| --- | --- |
| Åpne PDF-er, store som små | **Ctrl+O** (du kan velge flere), dra filer inn i vinduet, dobbeltklikk en PDF i Utforsker, eller velg fra «Nylig åpnet» på startsiden. ArkiPDF husker hvilken side du var på |
| PDF fra bilder | Åpne eller dra inn et bilde (JPG, PNG, WebP, GIF, BMP), så blir det en PDF som vises før den lagres. Skannede tegninger med oppgitt oppløsning får sin virkelige arkstørrelse, så målestokken stemmer; foto og skjermbilder legges på A4. Mobilbilder står riktig vei. Flere bilder blir én PDF med **Slå sammen** |
| Faner | Hvert dokument åpnes i sin egen fane, i samme vindu, også når du dobbeltklikker flere PDF-er i Utforsker. Hver fane husker side, zoom, rotasjon og mål. **Ctrl+Tab** / **Ctrl+Shift+Tab** (eller Ctrl+PageDown/PageUp) bytter fane, **Ctrl+W** eller midtre musetast lukker. En prikk på fanen viser at noe ikke er lagret, og ArkiPDF spør før slike faner lukkes. Dra fanene for å endre rekkefølgen |
| Flere vinduer | Høyreklikk en fane og velg **Åpne i nytt vindu** for å flytte den til et eget vindu (fanen må være lagret først). Fra Utforsker: høyreklikk en PDF og velg **Åpne i nytt ArkiPDF-vindu** (i Windows 11 under «Vis flere alternativer»). Filer som åpnes vanlig, havner som faner i vinduet du sist brukte |
| Presentere i fullskjerm | **Ctrl+L** (eller F5). Se [Presentasjon](#presentasjon) |
| Slå sammen flere PDF-er | **Ctrl+M**. Velg filer (også bilder, som blir en side hver) og sett rekkefølgen. Resultatet vises før det lagres, så du kan se over sidene og justere med «Sorter sider» (knappen «Bruk» tar endringene i bruk); **Ctrl+S** lagrer. Hver fil får et bokmerke med filnavnet, og lag som er slått av, forblir av. Resultatet åpnes i en ny fane. Fra Utforsker: marker filene (PDF, bilder, Word, Excel og PowerPoint), høyreklikk og velg **Slå sammen med ArkiPDF** (i Windows 11 under «Vis flere alternativer»). Er det flere enn 15, bruk **Send til → ArkiPDF – slå sammen PDF-er** |
| Tegninger som eksporteres på nytt | Skriver et annet program fila på nytt mens den er åpen, lastes den nye utgaven inn når du går tilbake til ArkiPDF, på samme side og med samme zoom. Har du noe som ikke er lagret, beholdes det, og ArkiPDF spør før fila overskrives |
| Passordbeskyttede PDF-er | Kan leses, måles i og skrives ut. Mål, markeringer og andre endringer kan ikke lagres i dem; ArkiPDF sier fra når du åpner et verktøy |
| Endre rekkefølge på sider | Dra miniatyrene i sidepanelet dit du vil ha dem. Ctrl-klikk og Shift-klikk velger flere sider, som dras samlet. **Delete** sletter valgte sider, og **Ctrl+Z** angrer. Endringene gjelder med én gang, men skrives til fila først når du lagrer: fanen får en prikk, og stripa over dokumentet har **Lagre** (Ctrl+S), **Lagre som…** (Ctrl+Shift+S) og **Forkast**. Mål følger sidene sine |
| Sortere i rutenett | **Ctrl+K** (**Dokument › Sorter sider**) viser alle sidene i et rutenett med store miniatyrer, der du også kan rotere (Ctrl+R). **Bruk** tar endringene i bruk og går tilbake til vanlig visning; de lagres som over |
| Redusere filstørrelsen | **Dokument › Reduser filstørrelse…**. Dialogen viser først hva som tar plass i fila (bilder, tekst og vektorgrafikk, fonter, metadata), så du ser hva det er å hente. **Minst mulig** skalerer bildene ned til 100 dpi med hardere komprimering og fjerner metadata og programdata som ikke vises (f.eks. XMP som InDesign legger på hvert bilde, og miniatyrer); **Skjerm og e-post** skalerer bildene ned til 150 dpi slik de står på arket; **Utskrift** til 300 dpi. Linjer, tekst og mål er vektorer og røres ikke. Like bilder og fonter (vanlig i sammenslåtte sett) lagres bare én gang, og ubrukte objekter fjernes. Resultatet vises før det lagres, og Ctrl+Z angrer |
| Hente ut sider som egne PDF-er | **Ctrl+E** (**Dokument › Eksporter sider…**), eller høyreklikk valgte sider i sidepanelet. Velg alle sider, gjeldende side, sidene som er valgt i sidepanelet eller et utvalg («1-3, 7»). **Én fil per side** lagrer hver side i mappa du velger, som «tegning-side-01.pdf»; **samlet** åpner sidene som et nytt dokument i en egen fane. Ulagrede mål, markeringer og utfylte felt blir med, og ArkiPDF spør før filer overskrives |
| Eksportere til PNG | Samme dialog (**Ctrl+E**), med **PNG-bilder**: én fil per side i 96–600 DPI |
| Søke i teksten | **Ctrl+F**. Treffene markeres i dokumentet. Enter/F3 går til neste, Shift+Enter/Shift+F3 til forrige |
| Skrive ut | **Ctrl+P**. Se [Utskrift](#utskrift) |
| Markere med sky, pil og tekst | **K**. Se [Markering](#markering) |
| Gulmerke, understreke og streke gjennom tekst | Merk teksten, og velg farge eller strek i knappene som dukker opp ved teksten. Eller bruk verktøyene i **Merk**. Se [Gulmerking](#gulmerking-understreking-og-gjennomstreking) |
| Signere | I **Merk**, velg **Signatur** (**N**). Tegn signaturen eller hent den fra et bilde, og klikk der den skal stå. Se [Signatur](#signatur) |
| Redigere tekst | **E** (knappen **Rediger**). Se [Redigere tekst](#redigere-tekst) |
| Sladde | Verktøyet **Sladd**. Innholdet fjernes fra fila for godt når du låser sladdingen. Se [Sladding](#sladding) |
| Word, Excel og PowerPoint til PDF | Velg **Office til PDF…** på startsiden, åpne eller dra inn dokumentet (også i **Slå sammen**), eller høyreklikk det i Utforsker og velg **Gjør om til PDF med ArkiPDF** (i Windows 11 under «Vis flere alternativer»). Makroer kjøres ikke. Office på PC-en gjør det om i bakgrunnen, uten å vise vinduer; finnes ikke Office, brukes LibreOffice hvis det er installert. Resultatet vises før det lagres |
| Fylle ut skjemaer | Klikk i feltene og skriv. Se [Skjemaer](#skjemaer) |

### Verktøylinja

Verktøylinja har tre faste deler:

- **Til venstre:** **Åpne**, **Slå sammen** og menyen **Dokument** (Sorter
  sider, Eksporter sider, Reduser filstørrelse, Skriv ut), som virker på fila
  du har åpen.
- **I midten:** verktøyene **Mål** (M), **Merk** (K), **Rediger** (E) og
  **Sladd**. Bare ett er åpent om gangen, og det har sin egen linje under
  verktøylinja. Hjelpeteksten for verktøyet står nederst i dokumentvinduet.
- **Til høyre:** søk, sidenummer, zoom og **Presenter**. Zoommenyen (klikk på
  prosenttallet) har Tilpass, Tilpass bredde, Hel side og 100 %, og dessuten
  Roter visningen, Håndverktøy og Vis miniatyrer.

Ulagrede endringer, også mål og markeringer, vises i linja **Endret** over
dokumentet, med **Lagre**, **Lagre som…** og **Forkast**. I smale vinduer
forsvinner tekst på knappene før noe blir kuttet; verktøytipsene står igjen.

### Tegninger

- **Skarp zoom helt til 3200 %.** Ved kraftig zoom tegnes det synlige
  utsnittet på nytt i full oppløsning, så tynne linjer og små mål er skarpe
  også på A0.
- **Zoom mot musepekeren** med Ctrl+musehjul eller knip på styreflaten.
- **Dra tegningen rundt:** hold inne **mellomrom** og dra, dra med **midtre
  musetast**, eller velg **Håndverktøy** i zoommenyen (**H**; **V** tilbake
  til markering).
- **Roter visningen** med **R** (Shift+R mot klokka). Fila endres ikke.
- **Bokmerker** vises i sidepanelet (fanen «Bokmerker»), og **lenker** i
  PDF-en er klikkbare. Lenker til nettsider åpnes i nettleseren etter at du
  har bekreftet.
- Tilpasset zoom regnes ut fra det største arket, så alle arkene i et
  tegningssett har samme målestokk seg imellom.

### Måling

Trykk **M** (eller knappen **Mål**) for å måle på tegningen.

| Verktøy | Slik gjør du |
| --- | --- |
| **Avstand** (D) | Klikk start- og sluttpunkt |
| **Lengde** (L) | Klikk flere punkter; dobbeltklikk eller Enter avslutter. Gir summen av alle segmentene |
| **Areal** (A) | Klikk hjørnene; klikk startpunktet, dobbeltklikk eller Enter lukker. Viser også omkrets |
| **Rektangel** (R) | Klikk første side (to hjørner), og klikk så for bredden. Rektangelet kan ligge skrått, og blir et vanlig areal |
| **Sirkel** (S) | Klikk sentrum og et punkt på omkretsen. Viser areal og radius – f.eks. en sone 4 m fra et punkt |

- **Målestokk:** Har PDF-en innebygd målestokk (som Revit, ArchiCAD og
  AutoCAD legger inn), brukes den automatisk. Det vises som «Fra PDF: 1:100».
  Ellers velger du målestokk i lista (1:20, 1:50, 1:100 …), skriver inn en
  annen, eller velger **Kalibrer mot kjent mål**: klikk to punkter på et mål
  du kjenner, og skriv inn lengden. Valget gjelder siden du står på og alle
  sider uten egen målestokk. Uten målestokk vises mål på arket i mm.
- **Snapping:** Punktene festes til hjørner, skjæringspunkter, midtpunkter og
  linjer i tegningen (i den rekkefølgen) når du klikker nær dem. En blå
  markør viser hva punktet festes til. Hold **Alt** for å slå det av
  midlertidig, eller fjern haken ved «Fest til tegningen».
- **Shift** låser første side til 0°, 45° og 90° på arket, og de neste
  sidene til 90° på forrige side – også når bygget ligger skrått. For areal
  festes punktet der figuren kan lukkes rett.
- **Skriv inn mål:** mens du tegner, skriv lengden (f.eks. `12,5`) og trykk
  Enter. Neste punkt havner så langt unna i retningen musa peker. Det samme
  gjelder bredden på et rektangel og radien på en sirkel.
- Lengden på hver side vises mens du tegner, og når målet er valgt.
- Backspace fjerner siste punkt, Esc avbryter.
- **Endre et mål:** klikk etiketten (eller inne i et areal) for å velge målet.
  Dra i punktene for å flytte dem; de festes til tegningen som når du måler.
  Hold **Shift** for å holde hjørnene ved siden av på 90°. Dra i en kant for
  å flytte den parallelt; nabosidene beholder retningen (slik gjør du et
  rektangel større eller mindre). Klikk på lengden til en side for å skrive inn en ny lengde.
  Dobbeltklikk på kanten av et lengde- eller arealmål for å legge til et
  punkt. Dra etiketten for å flytte hele målet. Delete eller Backspace sletter det
  valgte målet, og Ctrl+Z angrer siste endring.
- **Navn og farge:** velg målet i lista for å gi det et navn (f.eks. «BYA»)
  og en farge. Fargeknappen i verktøylinja velger farge for nye mål. Areal
  med samme navn summeres i lista.
- **Forskyv kontur:** lager en kopi (eller flytter målet) et gitt mål utover
  eller innover, f.eks. byggegrense 4 m fra nabogrensen eller takutstikk.
  Forhåndsvisningen vises stiplet.
- **Kopiere, speile og rotere:** Ctrl+D dupliserer, Ctrl+C / Ctrl+V kopierer
  (også til en annen side, på samme sted), og **Kopier til andre sider**
  legger målet på flere sider samtidig, f.eks. samme fotavtrykk på alle
  etasjeplanene. Speil vannrett eller loddrett, roter 90° eller et valgfritt
  antall grader.
- Lista nederst til høyre viser alle målene med sum av areal og lengder.
  **Kopier som tabell** gir en tabell du kan lime rett inn i Excel.
- Mellomrom og midtre musetast flytter tegningen også mens du måler.
- **Lagre** (i linja «Endret» over dokumentet, eller Ctrl+S) skriver
  målene inn i PDF-en som vanlige målekommentarer, med linjer, farge, navn og tall
  (også lengden på hver side av lengde- og arealmål). De
  vises da også i Acrobat, Bluebeam og andre PDF-lesere, samlet i laget
  «Mål (ArkiPDF)» som kan slås av og på der. Neste gang fila åpnes i ArkiPDF,
  kan målene redigeres igjen, og målestokkvalgene er husket. ArkiPDF spør før
  ulagrede mål forkastes.

### Markering

Trykk **K** (eller knappen **Merk**) for å markere på tegningen.

| Verktøy | Slik gjør du |
| --- | --- |
| **Sky** (S) | Dra opp en revisjonssky rundt det som er endret |
| **Pil** (P) | Dra fra der pila starter til det den peker på |
| **Tekst** (T) | Klikk der teksten skal stå, og skriv. Enter er ferdig, Shift+Enter gir ny linje, Esc avbryter |
| **Gulmerk** (G) | Merk teksten som skal gulmerkes. Dra over et område uten tekst for å gulmerke et felt (f.eks. på en skannet tegning) |
| **Understrek** (U) | Merk teksten som skal understrekes |
| **Gjennomstrek** (X) | Merk teksten det skal strekes gjennom |

- Velg farge (rød, blå eller svart) før du tegner. Gulmerking har egne, lyse
  farger: gul, grønn, rosa og lyseblå. Er en markering valgt, får den fargen
  du klikker.
- **Endre:** klikk en markering for å velge den. Dra for å flytte, og dra i
  punktene for å endre størrelsen på skyen eller retningen på pila.
  Dobbeltklikk (eller Enter) på en tekst for å endre den. Delete sletter, og
  Ctrl+Z angrer.
- Strek, buer og skrift følger arkets størrelse, så markeringene ser like ut
  på A4 og A1.
- **Lagre** (i linja «Endret» over dokumentet, eller Ctrl+S) skriver markeringene inn i PDF-en
  som vanlige kommentarer: skyen som rektangel med skykant, pila som linje med
  pilspiss og teksten som tekstboks. De vises og kan endres i Acrobat,
  Bluebeam, Edge og andre PDF-lesere, og ligger i laget «Merknader (ArkiPDF)».
  Neste gang fila åpnes i ArkiPDF, kan de redigeres igjen. Mål og markeringer
  lagres sammen.
- Lista nederst til høyre viser alle markeringene; klikk for å gå til en.
- Kommentarer laget i andre programmer vises i ArkiPDF, men kan ikke endres
  her.
- Ulagrede mål og markeringer kommer med på utskrift og i presentasjonen.

#### Gulmerking, understreking og gjennomstreking

- **Uten å åpne Merk:** merk teksten som vanlig. Ved teksten dukker det opp
  knapper: de fire fargene gulmerker, og så kommer **understrek**,
  **gjennomstrek** (i fargen som er valgt i Merk, rød fra start) og **kopier**.
  Ctrl+Z angrer.
- **I Merk:** velg Gulmerk (G), Understrek (U) eller Gjennomstrek (X), og merk
  teksten. Den markeres når du slipper musa. Dobbeltklikk markerer ett ord.
- Markeringen følger tekstlinjene, også over flere linjer og på loddrett tekst.
- Merker du samme tekst på nytt, erstattes den gamle markeringen av samme
  slag, så du kan bytte farge på den måten. Du kan også klikke markeringen og
  velge en annen farge. Delete sletter.
- Lagres som vanlige PDF-kommentarer (utheving, understreking og
  gjennomstreking) med teksten som innhold. Andre PDF-lesere viser dem i
  kommentarlista.
- Det må finnes tekst i PDF-en. På skannede ark uten tekst kan du gulmerke et
  felt i stedet.
- Er PDF-en signert digitalt, spør ArkiPDF før den lagres over: mål,
  markeringer og sideendringer gjør signaturen ugyldig. Bruk «Lagre som…» for
  å beholde originalen. (Utfylte skjemafelt lagres som et tillegg og beholder
  signaturen.)

### Redigere tekst

Trykk **E** (eller **Rediger**), pek på en tekstlinje og klikk. Skriv den nye
teksten og trykk **Enter** (Esc avbryter). Egnet til å rette et tall, en dato,
et navn eller en linje i et tittelfelt.

- Den gamle teksten fjernes fra fila, og den nye skrives på samme sted, i samme
  størrelse, farge og retning.
- Samme font brukes når den finnes i Windows (Arial, Calibri, Times, Segoe,
  ISOCPEUR fra AutoCAD o.l., og fonter du har installert selv). Ellers brukes
  Arial i samme vekt, og ArkiPDF sier fra.
- Tittelfelt som deles av flere sider, endres bare på siden du redigerer.
- Tekst i skjulte lag og usynlig tekst (f.eks. fra OCR eller maler) kan ikke
  velges.
- Endringen gjøres i minnet: **Ctrl+Z** angrer, og den lagres med Ctrl+S.
- Begrensninger: én linje om gangen, og teksten flyter ikke om til nye linjer.
  Tekst som er tegnet som streker (vanlig i CAD-eksport), er ikke tekst og kan
  ikke redigeres.

### Sladding

Trykk **Sladd**, og velg det som skal bort: merk tekst som vanlig (den
velges linje for linje, og dobbeltklikk velger ett ord), dra opp områder fra
et sted uten tekst, eller skriv en tekst (f.eks. et beløp) i søkefeltet og trykk
**Finn og velg** for å velge alle steder den står. Se over områdene (klikk et
og trykk Delete for å fjerne det), og trykk **Lås sladding**.

- Alt under områdene fjernes fra selve fila, ikke bare dekket over: tekst tegn
  for tegn (også usynlig tekst, f.eks. fra OCR), pikslene i bilder, og
  kommentarer og skjemafelt som berører det. Områdene dekkes med svart.
- Figurer (streker og flater) som ligger helt inne i et område, fjernes. Ligger
  de delvis i området, skjæres delen inne i området bort, og resten står som
  før. Det gjelder også tekst som er tegnet som streker (vanlig i CAD-eksport).
- **Skjult informasjon:** før sladdingen låses, kan du velge å fjerne
  dokumentinfo og metadata (tittel, forfatter, programmet som laget fila),
  vedlegg, skript og automatiske handlinger, og bokmerker. Dialogen viser hva
  dokumentet faktisk har. Bokmerker er ikke valgt fra start, men fjern dem hvis
  titlene kan avsløre det du sladder. Valgene huskes til neste gang.
- Skjulte kopier fjernes også: miniatyrbilder av sidene, Illustrator-data,
  skjemadata i XFA, svar og popup-vinduer til kommentarer som fjernes, tekst for
  skjermlesere som beskriver det sladdede, og alt i fila som ikke lenger brukes.
- Skannede tegninger: bare området fjernes fra skanningen. Resten beholdes i
  samme oppløsning. Bilder ArkiPDF ikke kan lese (f.eks. JPEG i CMYK), fjernes
  helt når et område berører dem.
- Ctrl+Z angrer til du lagrer. Bruk **Lagre som…**, så beholder du originalen.
- Lagrer du mens områder er valgt, men ikke låst, advarer ArkiPDF: innholdet
  står da fortsatt i fila.
- **Sladding i to trinn (til vurdering):** trykk **Til vurdering…** i stedet
  for **Lås sladding**. Merkingene lagres da i en kopi av fila som forslag til
  sladding, uten at noe fjernes, slik «Merk for sladding» i Acrobat. Mottakeren
  (f.eks. et innkjøpskontor) ser områdene med rød ramme, og kan endre dem og
  låse sladdingen i Acrobat Pro med «Bruk» (Apply) i sladdeverktøyet, eller i
  ArkiPDF med **Lås sladding**. **Innholdet under står i fila til sladdingen er
  låst**, så send fila bare til dem som skal vurdere den.
- Åpner du en fil med forslag til sladding (fra ArkiPDF eller Acrobat), sier
  ArkiPDF fra, og områdene ligger klare i **Sladd**. Endrer du dem, lagrer
  **Til vurdering…** endringene; **Lås sladding** fjerner innholdet.
- Filnavnet endres ikke: gi den sladdede fila et nytt navn med **Lagre som…**
  hvis navnet avslører noe.

### Signatur

Åpne **Merk** og velg **Signatur** (**N**). Første gang tegner du
signaturen med musa, en penn eller fingeren, eller henter den fra et bilde
(**Fra bilde**): et foto eller en skanning av signaturen på hvitt papir.
Papiret blir gjennomsiktig, så bare blekket blir med. Signaturen huskes på
PC-en og brukes igjen neste gang; **Endre signatur…** lager en ny.

- Klikk der signaturen skal stå. Den settes inn i vanlig håndskriftstørrelse
  (5 cm bred) og står rett også på roterte ark.
- Dra for å flytte, og dra i hjørnene for å endre størrelsen. Delete sletter,
  og Ctrl+Z angrer.
- Velg blekkfarge (blå, svart eller rød) før du klikker, eller klikk en farge
  mens signaturen er valgt. Blekkfargen huskes for seg, uavhengig av fargen
  på markeringene.
- **Lagre** (Ctrl+S) skriver signaturen inn i PDF-en som et stempel, som vises
  i Acrobat, Edge, Bluebeam og andre PDF-lesere. Der kan den flyttes eller
  slettes, som andre kommentarer.
- **Lagre låst kopi…** lagrer en kopi der signaturene (og utfylte
  skjemafelt) er en del av selve siden og ikke kan flyttes eller slettes.
  Bruk den før du sender et signert dokument.
- Dette er en innsatt signatur, som når du signerer på papir og skanner.
  Det er ikke en digital signatur med sertifikat (som BankID), og PDF-en
  får ingen signaturkontroll.

### Skjemaer

PDF-skjemaer med felt (tekst, avkrysning, radioknapper og nedtrekkslister)
kan fylles ut rett i ArkiPDF. Feltene er lyseblå; Tab går til neste felt.

- Stripa over dokumentet viser at skjemaet er fylt ut. **Lagre** (Ctrl+S)
  skriver verdiene inn i fila, så de vises i Acrobat, Edge og andre
  PDF-lesere. Mål og markeringer lagres samtidig.
- **Lagre låst kopi…** lagrer en kopi der feltene (og signaturene) er gjort
  om til vanlig innhold, så mottakeren ikke kan endre dem. Skjemaet du fyller ut, er
  fortsatt åpent.
- Utskrift tar med verdiene, også før de er lagret.
- Skjemaer laget med Adobe LiveCycle (XFA) støttes ikke. Er skjemaet bare en
  flat PDF uten felt, kan du skrive på det med **Tekst** under
  [Markering](#markering).

### Presentasjon

| Tast | Virkning |
| --- | --- |
| → ↓ PgDn Mellomrom Enter, klikk | Neste side |
| ← ↑ PgUp Backspace, høyreklikk | Forrige side |
| Sidetall + Enter (f.eks. `12` Enter) | Gå til side 12 |
| Ctrl+musehjul, + / − | Zoom inn på et utsnitt (skarpt til 1600 %) |
| Dra med musa, piltaster | Flytt rundt når du har zoomet |
| 0 | Hele siden igjen |
| B / W | Svart / hvit skjerm |
| L | Laserpeker |
| ? | Vis alle snarveier |
| Esc | Avslutt |

Pilen ved siden av **Presenter** lar deg velge skjerm, for eksempel
projektoren. Valget huskes. Projektoren må være koblet til som «Utvid»
(Windows+P).

### Utskrift

Utskriften sender PDF-en direkte til PDF-motoren i Windows (WebView2), så
linjene skrives ut som vektorer, skarpt også på stort format. Velg
**«Faktisk størrelse»** (skala 100 %) i utskriftsdialogen for å få tegningen
i riktig målestokk, eller «Tilpass» for å få den på arket.

«Som bilder» er en reserve for skrivere som har problemer med vektorutskrift.
Da får hver side sitt eget arkformat, og du får beskjed hvis store ark må
skrives ut med lavere oppløsning.

### Andre snarveier

Ctrl+G gå til side · Ctrl+B vis/skjul sidepanel ·
Ctrl+pluss/minus for zoom · Ctrl+0 automatisk zoom ·
Ctrl+1 faktisk størrelse · Ctrl+2 hel side · Ctrl+3 tilpass bredde ·
Home/End første/siste side.

Tekst i PDF-en kan markeres og kopieres. Passordbeskyttede PDF-er kan åpnes
(du blir spurt om passordet).

## Installere på Windows

1. Last ned `ArkiPDF_…_x64-setup.exe` fra siste release:
   **https://github.com/tarjeiekelund/arkipdf/releases/latest**
2. Kjør den. Den installeres for din bruker, uten administratorrettigheter,
   og registrerer seg som et program som kan åpne PDF-filer. Windows kan
   advare fordi installeren ikke er signert: velg «Mer informasjon» →
   «Kjør likevel».

Installeren bygges av GitHub Actions (`.github/workflows/windows.yml`). Hver
PR får også et testbygg under **Actions → «Windows-bygg»** (artefakten
**ArkiPDF-installer**).

Vil du gjøre ArkiPDF til standardprogram for PDF: høyreklikk en PDF →
*Åpne med* → *Velg en annen app* → **ArkiPDF** → *Alltid*.

Hadde du installert appen mens den het Blad, installeres ArkiPDF ved siden
av. Avinstaller Blad under *Innstillinger → Apper*. Innstillinger som
«Nylig åpnet» blir med over.

Lager du en tagg som `v0.9.0` og pusher den, blir installeren i tillegg
lagt ut som en GitHub-release.

### Nye versjoner

ArkiPDF sjekker én gang i døgnet om det finnes en nyere release på GitHub.
Da vises en melding nede til høyre med **Last ned** (henter installeren),
**Hva er nytt?** (åpner release-siden) og **Hopp over** (ikke spør om denne
versjonen igjen). Installeren kjøres over den gamle versjonen. Sjekken krever
at repoet er offentlig; ellers skjer det ingenting. Uten nett merkes den ikke.

## Teknikk

- [Tauri 2](https://tauri.app): et lite Rust-skall rundt Windows' innebygde
  WebView2. Installeren blir noen få MB, og programmet starter raskt.
- [pdf.js](https://mozilla.github.io/pdf.js/) tegner sidene. Bare sidene
  som er synlige blir tegnet, så dokumenter med tusenvis av sider åpner
  umiddelbart. Miniatyrene lagres som små JPEG-er for å spare minne.
- [pdf-lib](https://pdf-lib.js.org) står for sammenslåing og
  omorganisering. Ved sortering bygges sidetreet om i den eksisterende fila,
  så bokmerker, skjemafelt og metadata blir med.
- Skrifta er [Hanken Grotesk](https://fonts.google.com/specimen/Hanken+Grotesk)
  (SIL Open Font License), som følger med appen og virker uten nett.
- Lagring skjer til en midlertidig fil som deretter bytter plass med
  originalen, så fila aldri blir stående halvskrevet.

```
.
├── src/             grensesnitt (TypeScript, uten rammeverk)
│   ├── main.ts      oppstart, åpning av dokumenter, faner, sideendringer, eksport
│   ├── app.ts       det delene deler: et åpent dokument, verktøy, hovedprogrammet
│   ├── toolbar.ts   verktøylinja: fil, verktøy og visning, Dokument- og zoommenyen
│   ├── tabs.ts      fanelinja: bytte, dra, lukke, åpne i nytt vindu
│   ├── sidebar.ts   sidepanelet: miniatyrer, dra sider, bokmerker
│   ├── saving.ts    lagring, linja «Endret», låst kopi og forkasting
│   ├── keyboard.ts  hurtigtaster
│   ├── recent.ts    nylig åpnede filer og startsiden
│   ├── redaction-flow.ts låsing av sladding og lagring til vurdering
│   ├── overlay.ts   lagene over sidene som verktøyene tegner i, og musa i PDF-punkter
│   ├── store.ts     innstillinger som huskes mellom øktene
│   ├── viewer.ts    kontinuerlig sidevisning, skarp dyp zoom, håndverktøy
│   ├── links.ts     lenker og bokmerkemål
│   ├── measure.ts   måling: verktøy, målestokk, liste
│   ├── measure-math.ts beregninger og innebygd målestokk i PDF
│   ├── measure-pdf.ts lagring av mål som PDF-kommentarer
│   ├── markup.ts    markering: sky, pil, tekst, signatur og gulmerking
│   ├── textselect.ts merket tekst som firkanter i PDF-koordinater
│   ├── markup-pdf.ts lagring av markeringer som PDF-kommentarer, låsing av signaturer
│   ├── signature.ts tegning av signaturen, eller fra et bilde
│   ├── snap.ts      snapping til streker i tegningen
│   ├── present.ts   fullskjerm-presentasjon
│   ├── organize.ts  «Sorter sider»
│   ├── merge.ts     «Slå sammen»
│   ├── compress.ts  reduksjon av filstørrelse (bilder, duplikater)
│   ├── shrink.ts    dialogen «Reduser filstørrelse»
│   ├── update.ts    varsel om nye versjoner
│   ├── export.ts    eksport av sider til PDF og PNG
│   ├── search.ts    tekstsøk med markering av treff
│   ├── print.ts     utskrift
│   ├── edit.ts      skriving av PDF (pdf-lib): sider, sammenslåing, bilder, låsing av skjema
│   ├── images.ts    bilder som må tegnes om (WebP, mobilbilder) før de legges i PDF
│   ├── textedit.ts  «Rediger tekst»: velg og skriv om en tekstlinje
│   ├── textedit-pdf.ts tolking av innholdsstrømmer og utskifting av tekst
│   ├── fonts.ts     fra fontnavn i PDF-en til fontfil i Windows
│   ├── redact.ts    «Sladd»: merking av områder og søk
│   ├── imagedecode.ts dekoding av skannede bilder (CCITT, JBIG2, JPEG 2000) ved sladding
│   ├── redact-pdf.ts fjerning av tekst, bilder, figurer og kommentarer i områdene, sladdemerker
│   ├── redact-geom.ts kutting av streker og flater ved kanten av et område
│   └── platform.ts  fil- og vindusfunksjoner (Tauri, med nettleser-reserve)
├── branding/        grafisk profil (BRAND.md) og kildefiler for ikonet
└── src-tauri/       Rust-skallet (lesing/skriving av filer, installer-oppsett)
```

## Utvikling

Krever Node 22 og Rust (stable).

```bash
npm install
npm run dev          # bare grensesnittet i nettleseren, http://localhost:1420
npx tauri dev        # hele appen i eget vindu
npm test             # selvtester: sortering, sammenslåing, måling, snapping, lagring
npm run test:ui      # røyktest av grensesnittet i Chromium (krever Playwright)
npm run icons        # lager programikonene på nytt fra branding/*.svg
npx tauri build      # installer i src-tauri/target/release/bundle/nsis/
```

I nettleseren (`npm run dev`) brukes en enkel reserve: filer velges med
nettleserens filvelger, og lagrede filer lastes ned.

Grafisk profil (farger, ordbilde og ikon) er beskrevet i `branding/BRAND.md`. Ikonet lages fra `branding/arkipdf-ikon.svg` med `npm run icons`; 16 og 24 px tegnes fra egne, pikseltilpassede filer i samme mappe, så ikonet er skarpt i Utforsker og oppgavelinja.
