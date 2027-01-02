# Design der iuk-Suite — verbindliche Querschnittsregeln

Hier liegt, was **modulübergreifend** gilt. Die ausführlichen Entwürfe einzelner Ansichten liegen
daneben:

| Dokument | Gegenstand |
|---|---|
| `feedback-oeffentliche-ansicht.md` | Der Entwurf „Der Abendzettel" — Referenz für **öffentliche, login-freie Ansichten** (mobile-first, eigenständig gestaltet, ohne antd) |
| `feedback-admin.md` | Der Entwurf „Die Lagekarte" — Referenz für **Admin-Arbeitsseiten** (antd, Suite-Chrome, Zustandsführung) |
| `feedback-live-quiz.md` | Live-Quiz „Schilderwald“ — Beamer und Handy, Variablen `--qz-*`, Mockup in `mockups/live-quiz.html` |
| `wortliste.md` | **Ein Wort je Sache** über alle Module, Anrede („du"/„Sie"), verbotene Technikwörter |

Beide entstanden aus Konkurrenzentwürfen mit unabhängiger Jury; sie enthalten Begründungen, nicht nur
Ergebnisse. Wer eine ähnliche Ansicht baut, liest den passenden Entwurf — nicht um ihn zu kopieren,
sondern weil dort steht, **warum** etwas so entschieden wurde.

## Zwei Design-Klassen, bewusst unterschiedlich

- **Öffentliche Ansichten** (kein Login, per Link/QR erreichbar, oft auf einem fremden Handy): dürfen
  eigenständig aussehen, eigene CSS-Module, **kein antd**. Damit ist die RSC-Compound-Falle strukturell
  ausgeschlossen, das Route-JS bleibt klein, und die Ansicht kann eine eigene Anmutung tragen.
- **Admin-Ansichten**: gehören sichtbar zur Suite, antd + Suite-Theme, Suite-Chrome. Eigenes Markup nur
  dort, wo antd im Weg steht — und dann mit eigenen CSS-Variablen (siehe unten).

## Die Regel für `src/core`

**Maßstab: ein zweiter, heute belegbarer Nutznießer.** Nicht „könnte man teilen", sondern „ein zweites
Modul braucht es jetzt". Alles andere bleibt beim Modul. Ein Muster mit einem Anwender ist eine
Konvention, keine Komponente — und ein Framework für einen Nutzer ist teurer als die Verdopplung, die
es verhindern soll.

Gegenprobe aus der Praxis: `core/charts` wurde bewusst **nicht** um eine invertierte Achse erweitert,
obwohl es naheliegt — alle vier Aufrufer lägen im Modul `feedback`. Umgekehrt wurde der QR-Baustein
nach `core/qr` gehoben, weil zwei Module ihn erzeugen. Und `payloadToSvg` durfte nicht quer aus einem
Modul in ein anderes importiert werden: Modul-Interna sind kein API.

## Fallen, die der Build nicht findet

Diese Fallen kosten je einen halben Tag, wenn man sie nicht kennt. Keine davon fällt in `pnpm build` auf.

Die Aufzählung trägt bewusst **keine Zahl** („diese sechs", „diese acht"): eine gepflegte Anzahl an
dieser Stelle ist ein Feld, das bei jeder Ergänzung an zwei Orten nachgezogen werden müsste — und
genau das ist hier zweimal auseinandergelaufen. Sie stand auf sechs, während `CLAUDE.md` bereits zehn
führte; nachgezogen auf acht, während `CLAUDE.md` inzwischen zwölf führt. Eine Aufzählung ohne Zahl kann
nicht falsch zählen. **Die vollständige, nummerierte Liste steht in `CLAUDE.md`**; diese Datei nennt
die Fallen, die die Querschnittsregeln unmittelbar betreffen.

**1. Compound-Zugriff auf antd in einer Server Component → HTTP 500.**
Verboten in RSC: `Typography.*`, `Form.Item`, `Descriptions.Item`, `List.Item`, `Card.Meta`,
`Collapse.Panel`, `Breadcrumb.Item`, `Input.Group`, `Input.TextArea`, `Space.Compact`,
`Statistic.Countdown`, `Table.Summary`, `Tag.CheckableTag`, `Badge.Ribbon`, `Layout.Header`,
`Grid.useBreakpoint`. Sicher sind `Card`, `Statistic`, `Result`, `Progress`, `Table`, `Tag`.
Interaktive Teile werden Client-Kinder, die Seite bleibt RSC.

**2. `--ant-*`-Variablen sind nicht global.**
antd deklariert sie auf seiner Scope-Klasse, die es an die Wurzelelemente **seiner eigenen
Komponenten** hängt — nicht an `:root`. Eigenes Markup außerhalb eines antd-Komponentenbaums sieht sie
**nicht**, und der Fehler ist still: `var(--ant-color-border-secondary)` löst ins Leere auf, die
Haarlinie verschwindet einfach. **Regel:** `--ant-*` nur in Props von antd-Komponenten; eigenes Markup
nutzt modul-eigene Variablen (`--fb-*` im Modul `feedback`).

**3. Rot ist Fehler und Marke, nie Primäraktion.**
Bis IDA-347 war `colorError === colorPrimary === #c8000f`; seit der Haarlinie ist die Primäraktion Tinte
(`FARBEN.tinte`, dunkel `tinteAufDunkel`). In der Halle (IDA-491, eigener Abschnitt unten) ist sie Blau. Wo Rot zusätzlich eine **fachliche** Bedeutung trägt (im Modul `feedback`: „Note 6 —
ungenügend"), darf Rot **niemals auf einer Datenfläche** erscheinen — kein rotes `Tag`, kein roter
`Progress`, kein roter Balken. Warnungen sind `type="warning"` oder Text plus 3px linke Kante.

**4. `size="large"` ist 72px, nicht 56.**
`controlHeight: TAP` (56) ist die Suite-Vorgabe und schon das richtige Touch-Maß;
`controlHeightLG` ist 72. **`size` auf Bedienelementen also gar nicht setzen.**

**⚠️ SEIT 2026-08-13 GIBT ES MEHR ALS EINE BEDIENDICHTE — seit dem 2026-08-28 sind es DREI —, und
die alte Ausnahme ist damit gefallen.** Hier stand: „Ausnahme: `size="small"` innerhalb von
Tabellenzeilen, weil eine 56px-Zeilenaktion die Zeile sprengt." Beides ist überholt:

- **Auf `FullShell`-Seiten (Arbeitsflächen) sind Bedienelemente 44px**, nicht 56 — `ARBEITSDICHTE`
  in `core/theme/theme.ts` legt sie über den Inhalt. 56/72 gilt weiter für `MinimalShell` (`qr`,
  `beta`) und für alles ohne Shell (`lagerbuch/helfer`, `feedback/f`, `files/(oeffentlich-*)`).
  44 ist WCAG 2.5.5 (Target Size, Enhanced — Stufe AAA, die Suite geht hier also über die
  AA-Untergrenze hinaus) und gilt **überall** — auf dem Telefon wie in der Seitenleiste (DRK-420).
- **Die dritte Dichte ist `SCHREIBTISCHDICHTE` (32/40) und gilt NUR, wo ein Modul sie ausdrücklich
  anlegt** — heute allein die Verwaltung des Moduls `radio` (Betreiberentscheidung 2026-08-28,
  Maus-und-Tastatur-Datenfläche im Maß der Alt-Anwendung): unter AAA, hält AA 24 (WCAG 2.5.8). Deren Update-Modus nimmt sie zurück und steht auf 56/72 — er wird am Telefon neben dem Gerät bedient (Betreiberentscheidung 2026-09-27, DRK-495).
- **Die `size="small"`-Ausnahme trägt nicht mehr.** Ihr Grund waren die 56px; eine 44px-Zeilenaktion
  sprengt keine Zeile. Was bliebe, wäre der Schaden: an einer ikonischen Zeilenaktion ergibt
  `size="small"` 24px. `e2e/lagerbuch-mobil.spec.ts:312` misst deshalb „44px breit UND hoch".

Wo eine Zeile mit 44px-Aktionen zu voll wird, ist das ein Entwurfsproblem der Zeile — kein Anlass, die Tapfläche zu unterbieten.

**5. Eigenes CSS und antd-CSS treffen sich, und die Spezifität entscheidet — meist gegen dich.**
Der Fehler ist immer still: im Quelltext steht alles richtig, die Regel matcht, sie greift nur nicht —
und in der vierten Ausprägung unten matcht sie nicht einmal mehr. Bisher passiert in diesen
Ausprägungen:

- **Gleichstand, antd gewinnt durch Reihenfolge.** `.nurMobil` ist (0,1,0) — genau so viel wie
  `.ant-btn`. Bei Gleichstand entscheidet die Dokumentreihenfolge, und **antds Stylesheet kommt
  später**: `.nurMobil { display: none }` in der 768px-Media-Query verlor gegen
  `.ant-btn { display: inline-flex }`, der Menü-Knopf stand sichtbar auf dem Desktop.
- **Kein Gleichstand, eigene Regel schlicht zu schwach.** `.ant-input-lg` (0,1,0) schlägt eine globale
  `input { font-size: 16px }` (0,0,1) regulär. Kein Reihenfolgeproblem — sie war nie im Rennen.
- **Eigene Regel zu stark, und trifft die falschen.** `:root textarea` (0,1,1) überstimmte
  `.textfeld` (0,1,0) im öffentlichen Abendzettel und hätte dessen bewusste 18px auf 16px
  heruntergezwungen. Wer gegen antd aufrüstet, überfährt dabei leicht das eigene Modul-CSS.

Merksatz: **so spezifisch wie nötig, nicht wie möglich** — und in welche Richtung „nötig" zeigt,
hängt davon ab, wer der Gegenspieler ist.

**Regel:** wo eigenes CSS auf einer antd-Komponente sitzt, eine Klasse mehr voranstellen
(`.rechts .nurMobil` = (0,2,0)) — nie `!important`, und nie mehr als nötig. Wo antd einen **Token**
anbietet, ist der Token der bessere Weg als jede Spezifität (`Input.inputFontSizeLG` statt CSS).
**Und die Erhöhung kommentieren**, sonst entfernt sie die nächste Aufräumrunde als vermeintlichen
Ballast. Prüfen kann das nur ein echter Browser: siehe „Tests für Responsives" unten.

⚠️ **Eine vierte Ausprägung, und sie ist die stillste: die Regel ist stark genug und trifft nichts
mehr.** `globals.css` trug `:root .ant-select-selector { font-size: 16px }` samt Warnung, ein
antd-Major könne die Klasse umbenennen. antd 6 hat genau das getan — das Auswahlfeld ist heute
`.ant-select > .ant-select-content > (.ant-select-placeholder, input.ant-select-input)`, und die
Regel lief ins Leere, während die 16px-Zusage der Suite für jedes Auswahlfeld erfüllt **aussah**.
Ein Test bewachte sie, aber er regexte über `globals.css` und fand dort den Regeltext: ein
Quelltext-Scan kann strukturell nicht sehen, ob der Baum, auf den ein Selektor zielt, überhaupt
existiert. Weil dort ein Test stand, hat die Regel über Monate niemand hinterfragt (DRK-190/DRK-191).

**Regel dazu:** wer eigenes CSS gegen einen `.ant-*`-Klassennamen schreibt, schuldet einen Test auf
die **Wirkung**, nicht auf den Regeltext — und der braucht keinen Browser: `renderToString` plus
`extractStyle` aus `@ant-design/cssinjs` geben Markup und das für das Suite-Theme tatsächlich
erzeugte CSS heraus, beides in Vitest (`core/theme/selektschrift.test.ts` als Vorbild). Die
Arbeitsteilung bleibt die von Falle 8: „die Regel steht da" gehört dem Quelltext-Scan, „sie wirkt"
dem gerenderten CSS, „sie wirkt auf dem Schirm" dem Browser.

**6. Ein WERT aus einem `"use client"`-Modul kommt in einer Server Component nicht an.**
Falle 1 verbietet den Compound-Zugriff. Das hier ist ihre Schwester und sieht harmloser aus: eine
Server Component importiert aus einem Client-Modul keine Komponente, sondern eine **Konstante** —
und bekommt eine Client-Referenz statt des Wertes. `MONATS_FENSTER.includes is not a function`,
HTTP 500 für die ganze Seite. **TypeScript ist zufrieden** (es sieht `readonly [6, 12, 24]`),
`pnpm build` findet nichts, und ein Vitest kann es strukturell nicht finden: unter Vitest sind beide
Module normale ES-Module, `"use client"` ist dort ein wirkungsloser String.

**Regel:** Werte, die eine Server Component liest, liegen in einem Modul ohne `"use client"` —
im Modul `feedback` heißt das `_lib/`. Die Komponente importiert von dort, nicht umgekehrt.

**So sucht man danach:** alle Module mit `"use client"` auflisten, darin die Exporte suchen, die
keine Komponente sind (`export const GROSSBUCHSTABEN`, `export function kleinbuchstabe`), und für
jeden prüfen, ob ihn eine Datei ohne `"use client"` importiert. Am 2026-07-27 ergab das vier
Kandidaten und genau einen Treffer (`MONATS_FENSTER`, behoben). Die drei anderen —
`MAX_SERIEN`, `AKTUALISIERUNGS_TAKT_MS`, `SPERRE_MS` — haben keinen Importeur jenseits ihrer eigenen
Client-Insel.

**7. `@ant-design/icons` in einer Server Component → HTTP 500, und `"use client"` behebt das nicht.**
Der nackte Spezifizierer löst über `exports["."].node.import` in den CJS-Zweig auf, der
`createContext` auf **Modulebene** ruft; in der RSC-Ebene gibt es das nicht →
`TypeError: (0, _react.createContext) is not a function`, **schon beim Import, nicht beim Rendern**.
`typecheck` und `build` bleiben grün, und **Vitest kann es strukturell nicht sehen**: dort lädt `react`
über die `default`-Bedingung, `createContext` IST eine Funktion, die Icons rendern klaglos. Nur ein
echter Abruf zeigt den 500.

**Regel:** kein Icon-Paket. Jedes Zeichen ist `Icons8Ikone` aus `core/ikonen` (Icons8, Satz
„Windows 11 Outline"); die Pfade stehen als Daten in `core/ikonen/katalog.ts`, die Komponente ist eine
reine Funktion ohne Context und ohne Direktive und damit in Server Components sicher. Ein fehlendes
Zeichen wird im Katalog ergänzt, nicht per Paket nachgeladen.

**Nicht mit Falle 6 zusammenlegen — die Ursachen sind gegenläufig.** Dort kommt ein Wert aus einem als
Client markierten Modul nicht an; hier wertet RSC ein Modul aus, das Client sein müsste. Wer `"use
client"` auf eine Icon-Sammelstelle setzt, verwandelt 7 in 6: HTTP 200 mit **leerer** Map, und der
Rückfall trägt still das falsche Icon. Laut ist besser als still.
`src/core/ikonen/ikonen.test.ts` verbietet jeden Icon-Paket-Import repo-weit — geht der Test rot,
liegt die Ursache in der Datei, die die Fehlermeldung nennt.

**8. Die geerbte Zeilenhöhe der Kopfzeile — sie steht in keiner Datei dieses Repos.**
`antd/es/layout/style/index.js:50` setzt auf `.ant-layout-header` ein `lineHeight` in
Kopfzeilenhöhe — in dieser Suite **64px**. Jedes DOM-Kind des `<Header>` erbt das.
**`position: absolute` ändert den enthaltenden Block, nicht die Vererbungskette** — genau die
Annahme, an der man hier vorbeiläuft.

Gemessen: das Panel des App-Umschalters hatte dadurch **82px je Eintrag** (8px Polster + 64px
Zeilenbox + 8px Polster) und der Auslöser **76px** — in einer 64px hohen Kopfzeile. Beschreibungstexte
brachen mit 64px Zeilenabstand um.

**Warum kein Gate es findet:** antd spritzt die Regel zur Laufzeit über cssinjs ein. Sie steht in
**keiner Datei des Repos** — ein Quelltext-Scan kann sie strukturell nicht sehen, und jsdom rechnet
keine Zeilenboxen. Nur `getComputedStyle` in einem echten Browser kennt die Zahl. Dieselbe
Aussagenteilung wie bei Falle 5: `core/shell/shell-css.test.ts` besitzt „die Regel steht da",
`e2e/shell-mobil.spec.ts` besitzt „sie wirkt".

**Regel:** `line-height: normal` am **gemeinsamen Vorfahren** (`core/shell/shell.module.css`,
`.umschalter`), nicht an jedem Kind einzeln — eine Ursache, eine Deklaration; zwei laufen beim
nächsten Anfassen auseinander. `normal` und keine Zahl: eine Zahl wäre eine erfundene Skala, die ein
späterer Leser für geprüft hält.

## Hell- und Dunkelmodus

Die Suite hat einen **Umschalter mit drei Zuständen** — `auto` (die Vorgabe), `light`, `dark`. Auf
`prefers-color-scheme` zu selektieren ist deshalb **falsch**: es bricht den Fall „System dunkel,
Umschalter hell".

Dahinter stehen **zwei** Cookies, und der Grund ist, dass der Server `prefers-color-scheme` nicht
sieht — die Medienabfrage existiert nur im Browser:

| Cookie | Werte | Bedeutung |
| --- | --- | --- |
| `iuk-theme-pref` | `auto \| light \| dark` | die Wahl. Fehlt → `auto` |
| `iuk-theme-system` | `light \| dark` | der zuletzt vom Client beobachtete OS-Wert |

`resolveThemeMode` in `core/theme/mode.ts` ist die einzige Stelle, an der daraus ein Modus wird.

`<html>` trägt `data-theme="light" | "dark"`. Eigenes CSS selektiert darauf:

```css
:root[data-theme="dark"] { --fb-ink: #ECE9E2; }
```

**Dort steht nie `auto`.** Ein gestempeltes `auto` besteht `typecheck`, `pnpm build` und Vitest und
kippt trotzdem jede eigene Fläche still auf helle Darstellung, während antd korrekt dunkel rendert —
dieselbe Bauart wie Falle 2 und 5 oben.

`AntdProvider` schreibt das Attribut beim Umschalten mit — ohne das bleiben eigene Variablen bis zur
nächsten Navigation auf dem alten Modus stehen. Im Zustand `auto` zieht ein `matchMedia`-Effekt dort
auch einen OS-Wechsel während der Sitzung nach.

## Farben und fachsemantische Paletten

`core/theme/tokens.ts` ist die Datei mit den **Suite**-Hex-Codes. **Ausnahme:** fachsemantische
Paletten eines einzelnen Moduls liegen beim Modul — sie tragen die Bedeutung eines Fachbereichs, nicht
den Farbeindruck der Suite. Beispiel: die Schulnoten-Ampel in `app/m/feedback/_lib/noten.ts`.

Drei Farbrollen, sauber getrennt:

1. **Suite-Rot** = Marke und Fehler. Die Primäraktion ist Tinte (Haarlinie, IDA-347), in der Halle Blau. Nie Datenfarbe.
2. **Fachsemantische Palette** = ausschließlich Werte ihrer Skala. Nie für Serien, Kategorien,
   Fortschritt oder Zustand.
3. **Neutral/Graphit** = alles andere, insbesondere Fortschritt und Mengen.

### Rot: Chrome ja, Datenfläche nein

Rot ist Fehlerfarbe und Marke (Falle 3) und braucht deshalb eine Linie, die anderswo nicht nötig
wäre:

- **Rot auf Chrome** — Markenstreifen, aktiver Navigationseintrag, Wortmarke, Gefahrenzone: ja.
- **Rot auf einer Datenfläche** in einem Modul, wo Rot fachlich etwas bedeutet: **nie**. Dort gilt
  eine eigene, getrennte Ampelfarbe.

`lagerbuch` trennt `--lb-ampel-rot-text` (`#8c0d16`) von `--lb-rot` (`#c8000f`); `feedback` hält Rot
ganz von der Notenskala fern. Die Trennung ist gelebte Praxis, hier nur aufgeschrieben.

### Eigenes Markup: `--iuk-*`, nie `--ant-*`

`app/globals.css` führt drei Suite-Variablen mit Dunkelzweig: `--iuk-marke`, `--iuk-gedaempft`,
`--iuk-linie`. Mehr steht dort bewusst nicht — der Maßstab für `core` ist ein zweiter, heute
belegbarer Nutznießer.

### Das Farbvokabular für Arbeitsflächen

Vorlage ist `app/m/lagerbuch/_ui/verwaltung.module.css`; es steht dort, weil es heute genau einen
Anwender hat. Wer als zweites Modul dasselbe braucht, baut es **so** nach — und dann darf es
umziehen:

| Baustein | Griff |
|---|---|
| KPI-Kachel | `border-inline-start: 4px` in der Ampelfarbe, sonst neutral |
| Chip | Fläche **und** Text als Paar (`…-flaeche` + `…-text`), nie antds `Tag`-Vorgabe |
| Journal-Delta | grün/rot **plus Vorzeichen** — Bedeutung nie allein über Farbe |
| Gefahrenzone | 1px Kontur in Markenrot, versaler Titel |

Hier stand eine fünfte Zeile, „Abschnittsstreifen in Karten | eigene Fläche, hell `#f6f8f9`, dunkel
`#1c2024`". **Sie ist am 2026-08-12 gestrichen, weil es den Baustein nicht gibt**: `#f6f8f9` kommt in
`src/` nirgends vor, und `#1c2024` existiert zwar, aber als `--lb-ampel-grau-flaeche` — die Fläche
eines *Chips*, nicht eines Abschnittsstreifens. Der Absatz darüber weist an, das Vokabular **so**
nachzubauen; ein Umsetzer hätte in `verwaltung.module.css` vergeblich gesucht. (Das `.streifen` in
`helfer.module.css` ist etwas anderes: der 5px hohe Markenstreifen in `--lb-rot`.) Wer einen
Abschnittsstreifen tatsächlich braucht, entwirft ihn und trägt ihn dann hier ein — mit einem
Fundort.

Jede dieser Farben braucht ein geprüftes Gegenstück für den Dunkelmodus. **Das Vorbild, aus dem sie
stammen, hatte keinen** — seine Palette ist durchgehend hell, und das ist der größte versteckte
Posten bei jeder Portierung daraus.

## Barrierefreiheit — zwei Regeln, die tragen

**Bedeutung nie allein über Farbe.** Eine Bewertung, ein Status, eine Warnung trägt immer zusätzlich
Text oder Ziffer. Farbe ist die verzichtbare letzte Schicht.

**Luminanz monoton führen.** Wenn eine Palette eine Rangfolge ausdrückt (gut → schlecht, wenig → viel),
muss die Helligkeit monoton fallen oder steigen. Dann bleibt die Rangfolge bei Rot-Grün-Blindheit — dem
häufigsten Fall — und in Graustufen erhalten. Ein Test darauf verhindert, dass ein späterer „schönerer"
Farbtausch den Kanal unbemerkt zerstört.

Dazu, ohne Ausnahme: Fokus immer sichtbar (`outline` mit `outline-offset`, nie `outline: none` ohne
Ersatz), echte Radiogruppen statt Knopfreihen (ein Tabstop pro Gruppe, Pfeiltasten wählen nativ),
Kontrast AA belegt statt geschätzt, `@media (prefers-reduced-motion: reduce)` behandelt.

## Typografie

Rollen statt Werte: eine Datei mit fertigen `CSSProperties` je Rolle (Kicker, Meta, Body, Überschrift),
statt Schriftgrößen im Markup zu verstreuen. In Admin-Ansichten sind die Werte antds eigene Leiter
(12/14/16/20/24/30) — eine dritte Skala im Produkt wäre der Fehler, nicht die Lösung. Öffentliche
Ansichten dürfen eine eigene Skala haben, weil sie eine eigene Anmutung tragen.

Ziffern, die verglichen werden, brauchen `font-variant-numeric: tabular-nums`. Eingabefelder nie unter
16px (Begründung: Abschnitt „Mobil" unten).

### Die drei Schrift-Rollen der Suite

`app/globals.css` deklariert auf `:root`:

| Variable | Rolle | heute |
|---|---|---|
| `--font-display` | Marke, Kicker, Überschriften, große Zahlen | Geist (Haarlinie, IDA-347; Barlow bleibt registriert) |
| `--font-body` | Fließtext, Formulare, Tabelleninhalt | Geist |
| `--font-mono` | Journal, Codes, IDs, Fachnummern | Geist Mono |

Es sind **Rollennamen, keine Schriftnamen** — ein Wechsel ist eine Zeile in `globals.css`.
Modul-CSS zieht daraus seine eigenen Variablen (`--lb-display` im Lagerbuch); TypeScript-Rollen
stehen in `core/theme/schrift.ts`, die beiden Module sind Adapter darüber.

**Damit dieser Satz stimmt, darf kein Konsument eine Familie direkt nennen** — und genau das war er
bis zum 2026-08-12 nicht: er galt nur für `--font-display`. `--font-body` hatte einen einzigen
Konsumenten, während `core/theme/theme.ts` antd — und damit den Fließtext der ganzen Suite —
`var(--font-geist-sans)` direkt gab; `--font-mono` hatte zwei, elf weitere Stellen schrieben die
Familie aus. Der Ausfall wäre in `lagerbuch` messbar gewesen: ein Tausch von `--font-mono` hätte
**zwei Monoschriften im selben Modul** ergeben, weil `SCHRIFT.mono` mitgewandert wäre und
`.fach`/`.footnote`/`.jts`/`.jdelta` nicht. Seither steht `--font-geist-*` nur noch in der
`next/font`-Registrierung (`app/layout.tsx`), in deren Test-Mocks und in der Auflösung in
`globals.css`. Wer eine neue Schriftstelle anlegt, nimmt die Rolle.

**Das war einmal ein toter Vertrag**, und das ist die Warnung, die bleibt: `helfer.module.css`
benutzte diese drei Namen, das Wurzel-Layout registrierte sie nicht, und der Helfer-Weg rendete
über Monate im Fallback „Arial Narrow". Ein Test nahm die drei Namen per Whitelist von seiner
Prüfung aus. **Eine unaufgelöste CSS-Variable meldet sich nie** — der Riegel ist
`core/theme/schriftstapel.test.ts` (prüft Deklaration *und* Registrierung), die Wirkung belegt
allein Playwright über `getComputedStyle(...).fontFamily`.

### Spaltenköpfe einer antd-`Table`: über `title`, nie über CSS

antd bietet für `Table` durchaus Schrift-Token an — `cellFontSize`, `cellFontSizeMD`,
`cellFontSizeSM`, `tableFontSize` und weitere (`node_modules/antd/es/table/style/index.d.ts`). Nur
gilt keiner davon **allein für den Kopf**: sie treffen die Zelle und damit Kopf *und* Rumpf. Was der
Kopf spezifisch bekommt, sind Flächen und Linien — `headerBg`, `headerColor`, `headerSplitColor`.
Eine Typo-Rolle nur für den Spaltenkopf gibt es dort also nicht.

Der naheliegende Griff wäre deshalb eine Regel gegen `.ant-table-thead th`, und der ist
**falsch**: er kostet eine Spezifitätserhöhung *und* eine Kopplung an einen antd-internen
Klassennamen, die ein Major still bricht.

**Der richtige Weg braucht gar keine Regel.** antd rendert als Spaltenkopf, was in `columns[].title`
steht — dort gehört die Rolle hin. Geschrieben wird sie aber **nicht mehr von Hand**: `Datentabelle`
aus `core/tabelle` wickelt jeden Titel, der eine **Zeichenkette** ist, selbst in den Kicker-`<span>`
(mit `data-rolle="spaltenkopf"` als Griff für Playwright). Der Aufrufer schreibt also nur noch:

```tsx
{ title: "Artikel", dataIndex: "name" }
```

Gemessen am 2026-08-12: ohne diesen Griff rendern Spaltenköpfe in Geist 14/600, ohne Versalien —
sie unterscheiden sich vom Zelleninhalt allein durch das Gewicht und lesen sich kaum als Kopf.

⚠️ **Hier stand bis zum 2026-09-15 `{ title: <span style={SCHRIFT.kicker}>Artikel</span> }`, und
genau das war die Ursache eines Defekts** (DRK-329, Falle 17 in `CLAUDE.md`): ein JSX-Element als
`title`, das in einer **Server Component** entsteht, kommt im Server-HTML in der Kopfzelle gar nicht
an — `@rc-component/table` rendert den Titel doppelt (Kopfzelle *und* verborgene Messzeile) und im
RSC-Fall sah ihn nur die Messzeile. Die Tabelle stand ohne Spaltenüberschriften da, und die
Konsole meldete einen Hydrationsfehler. Ein JSX-`title` ist deshalb **nur in einer Client-Insel**
erlaubt; `src/core/tabelle/spaltenkopf.test.ts` riegelt es repo-weit ab.

## Mobil — ein Breakpoint

**768px ist der einzige Breakpoint der Suite** (= antds `md`, festgehalten in
`core/shell/shell-css.test.ts`). Kein Modul erfindet einen zweiten; `Row`/`Col` bekommen `xs`/`md`,
keine festen Breiten.

**Die Umschaltung ist CSS, nie JavaScript.** `Grid.useBreakpoint` ist in Server Components ohnehin
verboten (Falle 1), und ein JS-Breakpoint zeigt beim ersten Render die falsche Variante. Beide
Ausprägungen rendern, CSS blendet eine aus.

**Zoom ist suiteweit gesperrt, und deshalb fallen Eingabefelder nirgends unter 16px.** Die beiden
Regeln sind eine Einheit: ohne Zoom kann niemand mehr heranholen, was zu klein ist. Die Begründung hat
sich damit umgedreht — früher war 16px die Abwehr gegen iOS' Auto-Zoom, heute ist es reine
Lesbarkeit. Wer eine der beiden anfasst, prüft die andere (`app/layout.tsx`, `app/globals.css`,
`core/theme/feldschrift.test.ts`).

**Die Bediendichte hängt an der Shell, nicht am Viewport.** Welche Höhe wo gilt, steht bei Falle 4
oben und wird hier nicht wiederholt. Für „mobil" zählt nur die Folge: **44px gelten auch auf 390px**,
weil `FullShell` dort genauso rendert — es gibt keine schmale Variante, die auf 56 zurückfiele. Eine
viewport-abhängige Dichte wäre auch kein kleiner Zusatz: antds Höhen kommen aus Scope-Variablen, die
man per Media Query überschreiben müsste, und damit stünde man mitten in Falle 5. Die 44 ist
gleichzeitig die WCAG-2.5.5-Untergrenze (Target Size, Enhanced, Stufe AAA) — nach unten ist also
ohnehin kein Spielraum.

**antd-`Table` scrollt auf schmalen Geräten (`scroll={{ x: … }}`), sie bricht nicht um.** Eine
umgebrochene Tabellenzeile ist unlesbarer als eine gescrollte.

**`scroll={{ x: … }}` braucht den richtigen Wert, und der hängt an den Spaltenbreiten.** Tragen die
Spalten `width`, ist die Summe die Zahl. Tragen sie keine, ist `"max-content"` die einzige ehrliche
Angabe — jede Pixelzahl wäre erfunden. **Eine Bedingung dazu:** rc-table schaltet auf
`table-layout: fixed`, sobald eine Spalte `ellipsis` trägt, `scroll.y` gesetzt ist oder `fixed` bei
`scroll.x` als Zahl (`lib/Table.js`, `mergedTableLayout`); dann verteilt es die Spalten gleichmäßig und **das Desktop-Bild ändert sich**,
ohne dass irgendwo etwas überläuft. Wer `scroll` ergänzt, misst die Spaltenbreiten bei 1280px vorher
und nachher — `documentElement.scrollWidth` allein würde den Unterschied nicht sehen.

**Eine Spalte mit Freitext braucht eine Lesebreite — `Zellentext` aus `core/tabelle`.** `max-content`
heißt: die Tabelle ist so breit, wie es die breiteste Zelle verlangt. Ein Kommentar, eine Bemerkung,
eine Notiz sind Nachweisfelder ohne Längengrenze, und EIN langer Satz aus dem Altbestand schiebt damit
alle Spalten dahinter aus dem Bild. **Das Symptom führt in die Irre:** die Zeile sieht richtig aus,
sie steht nur sehr weit rechts. `ellipsis: true` an der Spalte ist die falsche Abhilfe (s. o.: es
kippt die ganze Tabelle auf `table-layout: fixed`); gedeckelt wird die ZELLE. **Und `max-width`
allein reicht dafür nicht:** es gilt nicht für nicht-ersetzte Inline-Elemente (CSS 2.1 §10.4) — an
einem nackten `<span>` steht die Deklaration richtig da und der Browser verwirft sie, still.
`Zellentext` bringt sein `display` deshalb selbst mit. **Die Höhe zu deckeln (`zeilen`) ist eine
ZWEITE Entscheidung** und gehört nur in eine Übersicht, hinter der die Nachweisfläche einen Klick
entfernt liegt: `overflow: hidden` schneidet für das Auge ab, und `title` braucht einen Zeiger, den
ein Telefon nicht hat. Auf Logbuch, Journal und Messungsverlauf deckelt allein die Breite (DRK-372).

**Bei 1280px scrollt keine Tabelle waagerecht (IDA-393).** Ein Laptop ist kein schmales Gerät: der
Inhalt hat dort 984px, und jede Tabelle der Verwaltung passt hinein (`e2e/tabellen-desktop.spec.ts`).
Die Werkzeuge stehen in `core/tabelle`, in dieser Reihenfolge:

- **Zeilenaktionen.** Eine Aktion ist ein Knopf mit Text, ab zwei liegen sie im Menü hinter einem
  Knopf „Aktionen für …" (`Zeilenaktionen`). Ausgeschriebene Knöpfe nebeneinander waren der größte
  Einzelposten (bis 528px in einer Spalte). Bestätigt wird im Dialog (`bestaetigen`), nicht per
  `Popconfirm` — ein Menüeintrag verschwindet beim Klick mitsamt seinem Anker.
- **Die Aktionsspalte haftet rechts.** `Datentabelle` heftet jede Spalte mit dem Schlüssel `aktion`
  oder `aktionen` an (`fixed: "right"`); bei `scroll.x: "max-content"` bleibt das Layout dabei `auto`.
- **Führt die Zeile zu einem Eintrag, bekommt die Tabelle `zeileOeffnet`** (IDA-552): ein Klick irgendwo in die
  Zeile öffnet ihn, rechts steht ein Pfeil, am Telefon ebenso an der Karte. Ein Link nur auf dem Text einer Zelle
  reicht nicht. Der erste Link oder Knopf der Zeile muss dorthin führen; er bleibt der Weg für die Tastatur.
- **Status nach vorn**, direkt hinter die Spalte, die die Zeile benennt.
- **Lange Kennungen gekürzt** (`Kurzkennung`: Anfang, „…", Kopierknopf), Freitext mit Lesebreite
  (`Zellentext`).
- **Zeilenhöhe:** Zellen haben 5px oben und unten (Theme, `Table.cellPaddingBlock`), eine Zeile mit
  44px-Knopf ist damit 55px hoch statt 77px.

**Eine Tabelle, die auf schmalen Geräten gar nicht sichtbar ist, braucht kein `scroll`.**
`feedback/_ui/Verlauf.tsx` rendert beide Darstellungen ins HTML und blendet per CSS eine aus; die
breite Tabelle steht unter 768px auf `display: none`. Sie ist das Vorbild, nicht der Mangel — und der
Grund, warum „keine `scroll`-Prop" allein noch kein Befund ist.

**Und seit DRK-451 ist das der NORMALFALL, nicht die Ausnahme: eine Liste von Datensätzen nimmt
`Kartentabelle` aus `core/tabelle`.** Sie rendert dieselben Spalten unter 768px als Karten — der
Spaltentitel wird die Beschriftung, `render` liefert den Wert — und bringt mit, was sonst je Tabelle
abgeschrieben würde: Filter- und Sortierzustand, die beiden Leertexte („nichts angelegt" ≠ „nichts
passt") und die Leiste über den Karten. Umgestellt sind damit rund vierzig Tabellen; der Aufruf
kostet `aria-label`, `rowKey` und `leer`.

⚠️ **Die Leiste ist der Teil, den man weglassen möchte und nicht darf.** Filter und Sortierung sitzen
in dieser Suite ausschließlich im Spaltenkopf — und den gibt es auf einer Karte nicht. Eine
Umstellung ohne Leiste **nimmt** dem Telefon also den Filter weg, statt ihm etwas zu geben: vorher kam
man über die waagerecht gescrollte Zeile noch an den Trichter, danach gar nicht mehr. Bei DRK-421 ist
genau das zweimal passiert und wurde zweimal einzeln nachgebessert; deshalb steckt sie jetzt im
Bauteil und nicht im Aufrufer.

⚠️ **Die Karte trägt ihren Schlüssel als `data-karte-key`, die Tabellenzeile als `data-row-key`** —
und der getrennte Name ist der Grund, warum die Umstellung von vierzig Tabellen die e2e-Suite nicht
umgeschrieben hat. Beide Darstellungen stehen gleichzeitig im DOM; hießen die Schlüssel gleich, träfe
jeder `[data-row-key]`-Greifer (rund fünfzehn in `e2e/`) plötzlich zwei Knoten. **Für Greifer gilt
weiter die Tabelle aus `Schmalkarten.tsx`:** `getByRole` löst über den Zugänglichkeitsbaum auf und
lässt Verborgenes aus; `getByLabel`, `getByText` und `getByTestId` lösen über das DOM auf und sehen
beide. Gemessen im echten Chromium an einem verborgenen und einem sichtbaren Knoten desselben
Namens: `getByLabel` → 2, `getByRole(…, { name })` → 1. Wer eine Zusicherung auf „genau eine so
benannte Tabelle" schreibt, nimmt deshalb die ROLLE.

**Eine Karte ist nicht die Zeile hochkant.** Acht Spalten untereinander sind kein Fortschritt
gegenüber acht Spalten nebeneinander. `karte={{ titel, kennzeichen, aus }}` entscheidet, was auf 390px
zählt; leergelassene Felder fallen von selbst weg. Wo die Karte mehr sein muss als ihre Zeile — ein
Zähl-Stepper über die volle Breite, einzeln aufklappende Chargen —, bleibt `Schmalkarten` mit einem
eigenen Rendervertrag der Weg (Vorbilder: `inventur/InventurKarte.tsx`, `radio/GeraeteTabelle.tsx`).

⚠️ **`TabellenVollhoehe` deckelt nicht mehr, sobald eine Kartenliste danebensteht**, und das ist kein
Sonderfall, sondern die Auflösung eines Widerspruchs: die Deckelung existiert allein wegen des
zweiten Scrollers einer virtualisierten Tabelle (Falle 16) — ersetzt eine Kartenliste die Tabelle,
gibt es diesen Scroller gar nicht, und ein `overflow: hidden` schnitte die Liste bei der Fensterhöhe
ab. Erkannt wird es am DOM, nicht an einer Prop: `display: none` nimmt die Tabelle aus dem Bild,
nicht aus dem DOM, ihr virtueller Körper bleibt also messbar und meldet lauter Nullen.

**Eine virtualisierte Tabelle ist unter 768px ein zweiter Scroller — und das Dokument ist der erste.**
Auf einer Modulseite scrollt das Dokument (die ganze Vorfahrenkette steht auf `overflow: visible`, die
Seitenleiste bekommt ihren eigenen Scroller erst ab 768px). Eine Tabelle mit `virtuell` bringt einen
zweiten mit, und beide reagieren auf dieselbe Geste. `TabellenVollhoehe` aus `core/tabelle` löst das
an einer Stelle: die Seite hört unter 768px auf zu scrollen, die Werkzeugleiste bleibt stehen, die
Tabelle bekommt den Rest — und die Deckelung fällt weg, sobald für den Tabellenkörper zu wenig bliebe,
denn ein abgeschnittener Knopf ist schlimmer als zwei Scrollbalken. Die Falle dahinter steht als
Falle 16 in `CLAUDE.md`; sie ist nicht theoretisch, sondern die Ursache eines gemeldeten Defekts
(DRK-334). **`virtuell` ist dabei die Höhe des KÖRPERS**, nicht der Tabelle — der Spaltenkopf kommt
oben drauf, und wer ihn vergisst, baut genau die ~50px Scrollweg, die das Symptom erzeugen.

**Handlungsknöpfe unter 768px sind volle Breite und stehen untereinander, nie nebeneinander.** Ein
630px breiter Knopf liest sich als Fläche, nicht als Ziel.

**Ein Modul, das seine Knopfregel bei einer anderen Breite schaltet als die Suite, ist bei 390px nicht
zu unterscheiden — und dazwischen kaputt.** `feedback.css` schaltete bis 2026-07-27 bei 600px. Bei
700px war der Menü-Knopf der Shell sichtbar und der Verlauf zeigte die Schmalliste (beides „mobil"),
während „Kopieren" 88px und „PNG" 61px breit nebeneinander standen. In `max-width`-Abfragen heißt der
Suite-Breakpoint **767.98px**, nicht 768 — sonst gelten bei exakt 768px beide Seiten und die
Reihenfolge im Stylesheet entscheidet.

### Tests für Responsives — wer welche Aussage besitzt

**jsdom wertet Media Queries nicht aus.** Ein Vitest, der „auf 390px ist X unsichtbar" behauptet und
dafür im DOM sucht, geht **immer** durch — er misst nichts, und der grüne Balken ist eine Lüge. Die
Aufteilung, die trägt:

- **Quelltext-Scan (Vitest)** besitzt die Regel: „die Klasse trägt die richtige Media Query".
- **Playwright bei 390×844** besitzt das Ergebnis: „man sieht es mobil".
- **Playwright bei 1280×720** besitzt die andere Hälfte: „man sieht es auf dem Desktop **nicht**".
- **Playwright dazwischen** besitzt, was an keinem der beiden Enden sichtbar ist. Zwei Defekte auf
  Teilprojekt C waren von dieser Art: die Knopfregel bei 600 statt 768 (unsichtbar bei 390 **und** bei
  1280) und die Kopfzeile, die zwischen 768 und 903px eine Mindestbreite von 904px hatte (unsichtbar
  bei 390, weil die Modulnavigation dort ausgeblendet ist, und bei 1280, weil dort Platz ist). **Wer
  nur die Enden misst, prüft die Mitte nicht** — und die Mitte ist jedes Tablet im Hochformat.

**Ein e2e-Test darf seinen Zustand nicht vom Seed erben.** Die Playwright-Datenbank wird einmal je
Lauf gelöscht (`rm -rf ./.data/e2e`), aber alle Dateien teilen sie sich, `workers: 1`, in
Pfadreihenfolge. `e2e/feedback.spec.ts` beendet die Umfrage der Gruppe 2 — jede später laufende Datei
sieht dieselbe Seite in einer **anderen** Belegung als beim Einzelaufruf. Ein Test, der „hier läuft
eine Umfrage" voraussetzt, ist deshalb entweder allein grün oder in der Suite grün, nie beides. Die
Regel: **den benötigten Zustand im Test selbst herstellen** (idempotent, oder über eine eigens
angelegte Gruppe) — ein Kommentar „läuft an Position 3" ist eine Zeitbombe, keine Lösung.

**Der Desktop-Lauf ist keine Zugabe.** Ein Test, der nur bei 390px misst, kann eine
`display:none`-Regel gar nicht widerlegen: dort sagen die richtige und die kaputte Fassung beide
„sichtbar". Genau so ist Falle 5 durchgekommen — die Media-Query-Regel war da, der Quelltext-Scan war
grün, und der Knopf stand trotzdem auf dem Desktop. **Ein Quelltext-Scan findet eine
Kaskadenkollision strukturell nicht**, weil er Reihenfolge und Fremd-Stylesheets nicht kennt. Was er
festhalten kann, ist die Gegenmaßnahme (der Selektor trägt den Präfix); ob sie wirkt, weiß nur der
Browser. Jede `nurMobil`/`nurDesktop`-Zusage braucht deshalb **beide** Viewports.

## Formulare — sechs Regeln (IDA-394, IDA-537)

Aus dem UX-Durchgang vom 10.11.2026: vier Muster, die jedes Modul anders gelöst hatte. Was zentral
geht, ist gebaut; der Rest ist Regel für jedes neue Formular.

**1. Der Hauptknopf bleibt aktiv.** Ein gesperrter „Speichern“, der nicht sagt warum, ist eine
Sackgasse — erst recht, wenn der Grund nur im Maus-Tooltip steht (am Telefon gibt es keinen). Der
Knopf lässt absenden; die Meldung steht **am Feld**, und die Seite springt hin. Jedes antd-`Form`
tut das von selbst (`scrollToFirstError` in `core/formular/vorgaben.ts`); ein Formular ohne antd-Form
setzt den Fokus selbst auf das erste fehlerhafte Feld. Wo ein Knopf wirklich gesperrt sein muss
(etwa während der Speicherung oder bis eine Prüfliste durch ist), steht der Grund **sichtbar daneben**,
nie nur im `title` oder Tooltip. Vorbild: Fahrzeuge („Typ fehlt“ am Feld nach dem Absenden), und
für den gesperrten Fall die Wartung am Gerät in der Gerätewartung (der Knopf selbst sagt „Noch 5 Schritte“
und springt beim Antippen dorthin).

**2. Pflichtfelder tragen das Pflichtzeichen, und nur sie.** antd setzt das `*` selbst aus der Regel
`required` — Zeichen und Prüfung kommen aus derselben Quelle und können nicht auseinanderlaufen. Kein
„(optional)“ an den übrigen Feldern, kein `requiredMark={false}`, kein selbst gemaltes Sternchen.
Ein Formular ohne antd-Form setzt das Zeichen am Label wie antd. Meldungen sagen in Du-Form und mit
Umlauten, was fehlt („Typ fehlt.“); antds `de_DE` siezt, deshalb stehen die Suite-Meldungen in
`PRUEFMELDUNGEN` (`core/formular/vorgaben.ts`) und gelten für jedes antd-Form. Keine Browserblase
(`required`/`pattern` am rohen `<input>` ohne eigene Meldung): ein Formular ohne antd-Form setzt
`noValidate`, prüft beim Absenden selbst und zeigt die Suite-Meldung am Feld. Vorbild: Funk (`* ISSI`).

**3. Zahlenfelder öffnen die Zifferntastatur, und das Komma ist der Dezimaltrenner.** Für jedes
antds `InputNumber` erledigt das der Patch an `@rc-component/input-number` (`pnpm-workspace.yaml`):
ganze Zahlen (`precision={0}` oder ganzzahliger `step`) bekommen `inputMode="numeric"`, alles andere
`decimal`; darf das Feld negativ werden (`min` unter 0), bleibt die volle Tastatur, denn beide
Ziffernblöcke haben kein Minus. „231,5“ ist 231,5 und nicht 2315. Ein rohes `type="number"`
(oder antds `Input` damit) kennt den Patch nicht und trägt `inputMode` selbst;
`core/formular/zahlenfelder.test.tsx` meldet jedes `<input>`/`<Input>` mit `type="number"` ohne
`inputMode` (ausgenommen Felder mit Spread) und misst die Wirkung des Patches. Ein Code aus Buchstaben und Ziffern ist kein Zahlenfeld. Vorbild: Betriebsstunden der
Gerätewartung am Gerät.

**4. Umkehrbares wirkt sofort und bietet „Rückgängig“; Unumkehrbares fragt nach und nennt die Folge.**
Kein Klick, der Daten löscht, abschließt oder sperrt, ohne eins von beidem. Die Rückfrage ist ein
Dialog der Suite (`Popconfirm` oder `Modal`), nie `window.confirm`; ihr Text nennt in einem Satz,
was danach anders ist („Es fällt aus Listen und Fristen, der Verlauf bleibt.“). Wo das Rückgängig
billig ist, ist es der Rückfrage vorzuziehen — eine Rückfrage vor jedem Schritt wird weggeklickt.
Zerstörende Knöpfe stehen nicht direkt neben harmlosen und nicht als roter Knopf in jeder
Tabellenzeile (Falle 3). Das „Rückgängig“ ist überall dieselbe Meldung: `melde(text, zurueck)` aus
`useRueckgaengig` (`core/rueckgaengig`), unten in der Mitte, acht Sekunden, über den Seitenwechsel
hinweg; nie ein selbst gebauter Knopf in `message` (`rueckgaengig.test.tsx` riegelt ab). Wo mehrere
Schritte einzeln umkehrbar sind, bekommt jeder Gegenstand seinen `schluessel`; schreibt „Rückgängig“ den
ganzen vorigen Stand zurück, bleibt er weg. Verschwindet mit der Aktion das Element unter dem Fokus,
`fokus: true`. Eigene Wege behalten, was keine Meldung ist: der Verlauf der Editoren
(Kommunikationspläne, Hallenplan), die Entnahme im Lagerbuch (zehn Minuten, am Vorgang) und die
Gerätekarte im Update-Modus der Funkgeräte. Vorbilder: Wartungsplan der Gerätewartung (speichert beim
Tun), dort „Akte endgültig löschen“ für die Rückfrage mit Folge, Lagerbuch für den schweren Fall
(Artikel löschen erst nach Abtippen des Namens).

**5. Jede Fehlermeldung sagt selbst, was fehlt und was zu tun ist.** „Bitte die markierten Felder
prüfen.“ stand über Formularen, die nichts markierten. Eine Server Action antwortet auf eine
Prüfung mit `pruefFehler(…)` aus `core/formular/fehler.ts`: die Zusammenfassung besteht aus den
Sätzen der Felder, und jede Insel zeigt den Satz zusätzlich am Feld (`form.setFields`, sonst
`status="error"`, `aria-invalid` und der Satz darunter). Weil der Satz auch ohne sein Feld gelesen
wird, nennt er es: „Das Fach fehlt.“, nicht „Pflichtfeld“ oder „Höchstens 80 Zeichen“. zod-Prüfungen
ohne eigenen Satz bekommen dort deutsche Vorgaben, aber sie kennen das Feld nicht. Eine kaputte
Anfrage heißt `SEITE_VERALTET`, ein gescheiterter Aufruf „Das Speichern hat nicht geklappt. Versuch
es bitte noch einmal.“ Kein „Ungültige Eingabe“, kein Fachwort; `core/formular/fehler.test.ts`
riegelt die bekannten Wendungen ab.

**6. In Auswahlfeldern kann man tippen.** Jedes antd-`Select` filtert beim Tippen in der
Beschriftung, Treffer am Anfang stehen oben. Das kommt aus dem `ConfigProvider`
(`core/formular/auswahl.ts`), am Feld steht nichts dazu; zusätzliche Suchwörter trägt die Option als
`keywords` oder `suche`. Ein `AutoComplete` erbt die Vorgabe mit und braucht deshalb immer ein eigenes
`showSearch`: `vorschlagSuche(liste)` bei fester Liste, `OHNE_FILTER`, wenn der Server filtert.

## Was eine Oberfläche zeigen muss, damit sie benutzbar ist

Aus der Fehleranalyse des `feedback`-Ports, die sich auf jede Admin-Ansicht übertragen lässt: Das
Modul war nicht schlecht gestaltet, es war **unfertig** — sechs von acht Server-Actions und drei Seiten
hatten keinen Einstiegspunkt. Daraus die Prüffragen für jede neue Ansicht:

- Hat **jede** Action einen Weg in der Oberfläche? Eine Action ohne Aufrufer ist kein Feature.
- Und die Gegenprobe: führt **kein** Weg dorthin, wo die aufrufende Person nicht hindarf? Mehrere
  Riegel der Suite werfen absichtlich `notFound()` statt eines 403, damit die Existenz einer Seite
  nicht verraten wird — ein Navigationseintrag oder Knopf davor hebt genau das wieder auf und ist für
  alle anderen eine Sackgasse. Oberfläche und Riegel müssen **dasselbe Prädikat auf denselben Viewer**
  anwenden (Vorbild: `isFeedbackAdmin` in `(admin)/layout.tsx` und `(admin)/vergleich/page.tsx`); zwei
  verschiedene Quellen laufen spätestens im Verzugsfenster veralteter JWT-Gruppen auseinander.
- Ist der **Zustand** ablesbar, ohne zu klicken? Und der nächste Schritt benannt?
- Führt jede Seite **zurück** (Breadcrumb, klickbarer Modultitel) — oder ist sie eine Sackgasse?
- Kommen Fehler aus Server-Actions **am Feld** an (`useActionState`), oder auf einer technischen
  Fehlerseite mit Datenverlust? (Die 404-Seite der Suite ist `src/app/not-found.tsx` — eine für alle
  Module, ohne Shell, weil die Not-Found-Grenze an der Wurzel liegt und alle Modul-Layouts ersetzt.)
- Gibt es **Leerzustände** — auch für Diagramme (ein leeres Achsenkreuz sieht kaputt aus)?
- Zeigt die Liste, was sie zeigen soll (Status, Menge, Datum) — oder nur einen Link?

## Halle (Wege am Telefon, IDA-491)

Seit 2026-12-29 gilt für die Wege am Telefon die Designsprache **Halle**: Helferweg im Lagerbuch samt Gate,
Scannern und Auffüllen, dazu „Technik prüfen“ und „Mangel melden“ im Modul `fahrzeuge`, seit 2026-12-30 auch die
Verpflegung am Telefon (`/h`, IDA-499). Die Verwaltung bleibt Haarlinie, auch auf Dauer (Ruben, 2026-12-30, IDA-528). Beide werden auf einer Seite nie gemischt; ein geteilter Baustein liest Rollen und bekommt die Farben
seines Trägers (`.rahmen` in `helfer.module.css`, `.modul` in `verwaltung.module.css`).

- **Ein Weg, ein Rahmen** (IDA-534): „Mangel melden“ und „Technik prüfen“ liegen auf dem Host der Fahrzeugverwaltung,
  tragen aber den Kopf und die Reiter des Lagerbuchs (`fahrzeuge/_ui/check/CheckRahmen.tsx`), nie die Suite-Kopfzeile.
  Fahrzeug und Ausrüstung teilen Umschalter, Ort und Liste (`lagerbuch/_ui/MangelBausteine.tsx`).
- **Fragen passen zur Antwort davor** (IDA-534): je Punkt eigene Fragen in `fahrzeuge/_lib/technik/fragen.ts`. Was der
  Punkt schon sagt, wird nicht gefragt. Ein neuer Punkt im Katalog braucht dort einen Eintrag.
- **Balken mit der Schlussaktion** liegt bündig über den Reitern, von Kante zu Kante, und trägt nur Knöpfe und Fehler.
- **Werte:** Lagerbuch als `--lb-*` in `helfer.module.css`, `.rahmen`; Fahrzeuge als `--fz-*` in
  `check.module.css`, `.telefon`; antd dort über `HalleThema` (`core/theme/HalleThema.tsx`); die Gerätewartung am
  Gerät trägt dieselben Werte in `_ui/wartung.module.css`, `.halle`; Verpflegung als `--vt-*` in
  `telefon.module.css`, `.rahmen`. Hell und dunkel immer zusammen ändern.
- **Blau bedient:** `--lb-prim` für die Primäraktion, Auswahl und Fokus, je Bildschirm eine gefüllte Aktion.
  Gewählt, aber nicht zu drücken (Reiter, Segment, Zeile) ist `--lb-aktiv` mit `--lb-aktiv-text`.
- **Rot bedient nie:** nur Fehler und der Schriftzug im Kopf.
- **Zustände** tragen die Ampelpalette (`_lib/ampel.ts`), dieselbe wie in der Verwaltung, und immer ein Wort dazu.
- **Listen ohne Etiketten:** je Zeile höchstens ein Hinweis, der dringendste, als Text rechts am Rand. Farbe nur, wo
  etwas überschritten oder gesperrt ist; was in wenigen Tagen fällig wird, ist kräftig, alles andere ohne Hinweis. Kategorie,
  Menge und Ort sind Text (Ruben, 2026-12-30).
- **Kopfleiste** dunkel in beiden Modi (`--lb-kopf`), ebenso der Balken mit der Schlussaktion (`--lb-balken`).
- **Flächen:** weiße Karten auf hellem Grund, Radius 18, Bedienelemente 14, die eine große Kachel 28, Pillen rund.
- **Auswahl aus wenigen Werten** (Wofür, Warum, Einheit): festes Raster mit gleich hohen Feldern, Radius 14, jede Zeile
  füllt die Breite. Keine umbrechenden Pillen, das wirkt ungewollt (Ruben, 2026-12-30).
  Keine farbige Kante an einer runden Karte; ein Hinweis bekommt eine getönte Fläche. Felder und Zähler haben die
  kräftigere Kontur `--lb-kontur`, Karten die leise `--lb-linie`.
- **Schrift:** Archivo für alles, große Titel 720 bei Weite 110 %. Keine Versalien, keine Sperrung. Zahlen tabellarisch,
  Codes in Plex Mono.
- **Bedienhöhen** bleiben 56, reduzierte Bewegung und Hell/Dunkel wie überall.

## Haarlinie (Verwaltung, IDA-347)

Seit 2026-11-04 tragen die Verwaltungsflächen die Designsprache **Haarlinie**; Einsatzansichten bekommen
später eine eigene (Instrumententafel), die Wege am Telefon tragen die Halle (oben). Sie bleiben getrennt.

- **Farbe:** Graustufen aus `core/theme/tokens.ts` (`tinte`, `stahl`, `linie`, `papier`, `nacht` …). Die
  Primäraktion ist Tinte, dunkel ein heller Knopf mit dunkler Schrift. Rot nur für Fehler und Marke.
- **Linien statt Flächen:** Ränder und Trenner sind halbtransparente Haarlinien (`colorBorderSecondary`,
  `colorSplit`); erhobene Flächen bekommen `SCHATTEN_ERHOBEN` (1px-Kontur plus weicher Schatten).
- **Schrift:** eine Familie (Geist). Rangfolge über Gewicht und enge Laufweite, keine Versalien —
  Ausnahme ist `feedback`, dessen eigener Entwurf (§4.7) den versalen Kicker verlangt.
- **Bewegung:** eine Feder (`BEWEGUNG` in `core/theme/bewegung.ts`, als CSS `--iuk-feder` und
  `--iuk-feder-dauer` in `globals.css`), antds Motion-Tokens laufen darauf. Knöpfe geben beim Drücken
  nach (`scale(0.97)`), klickbare Karten schwächer (`scale(0.985)`). Unter `FullShell` blendet der Inhalt
  beim Pfadwechsel in 180ms über (`core/shell/Seitenwechsel.tsx`, View Transitions); das Menü steht
  still, Suchparameter und `router.refresh()` bewegen nichts, `MinimalShell` und Kiosk wechseln ohne
  Bewegung. `prefers-reduced-motion: reduce` schaltet jede Bewegung suiteweit ab;
  `bewegung.test.ts` und `seitenwechsel.test.tsx` halten Kurve, Token und CSS zusammen.
- **Haarlinie-Figuren** (`@lucasmarkes/hairline`) nur in Ruhezuständen: leere Listen, Anmeldung, 403/404,
  leeres Portal, Fertig-Momente. Nie in Tabellen, Formularen oder Flyins. **Etappe 3:** `Ruhezustand`
  aus `core/ruhe` (serversicher): Figur, eine kurze Zeile, höchstens **eine** Aktion — kein Erklärtext.
  Er steht **immer mittig in seiner Fläche** (Betreiberentscheidung 2026-11-29: die Figuren sind verschieden
  breit und sitzen mittig in ihrem Rahmen, links ausgerichtet sprangen sie gegen den Titel); die Seite bleibt links.
  Die Figur kommt als **Schlüssel** (`figur="lagerbuch"`, `"erledigt"`, `"fehlt"` …), nie als Komponente
  (Falle 6); die Zuordnung Modul/Lage → Figur steht allein in `core/ruhe/figuren.ts`, jede Figur ist ein
  eigener nachgeladener Chunk. Eine Liste bekommt ihn über `Kartentabelle` mit `leer.figur`: nur wenn die
  **ganze** Liste leer und nichts gefiltert ist — ein leerer Filter bleibt der Satz in der Tabelle. Die
  Fläche ist im Server-HTML reserviert (5:4), die Platten nehmen die Farbe des abgelesenen Untergrunds,
  und bei reduzierter Bewegung steht die Figur still (kein Spiel, `pointer-events: none`).
- **Navigation (Etappe 2):** `FullShell` trägt ein Menü mit zwei Ebenen statt Kopfzeile und Seitenleiste
  (`core/shell/MenueRahmen.tsx`, `Navigator.tsx`): oben die App, darunter ihre Seiten; ein Tipp auf die App
  schiebt „Alle Apps" herein. Desktop dauerhaft links, Telefon als Blatt von unten hinter dem Ort-Knopf.
  Aktiv ist `--iuk-flaeche-aktiv` mit Tinte und 600, keine rote Kante. `MinimalShell` behält die Kopfzeile.
- **Seitentypen (Etappe 2, Betreiberentscheidung 2026-11-04):** unter `FullShell` steht Inhalt **immer links
  an der Menükante, nie mittig**. Jede Seite nimmt einen der vier Typen aus `core/seite/Seite.tsx`
  (`<Seite typ="…">`, serversicher):

  | Typ | Breite | wofür |
  |---|---|---|
  | `liste` | volle Spalte | Tabellen |
  | `uebersicht` | volle Spalte | Karten, Kennzahlen, Diagramme |
  | `formular` | links, höchstens 960px | Formular und Detail |
  | `werkzeug` | volle Spalte, am Desktop volle Höhe | Editoren |

  - Formularzeilen ordnet `Felder`: zwei Spalten, wo Platz ist, eine am Telefon, ohne Media Query.
    `Form.Item` steht direkt darin; lange Felder (Textbereich, Anschrift, Tabelle) per `<Feld breit>`
    oder `className={FELD_BREIT}`. Den Zeilenabstand trägt `Form.Item`; ohne antd-Form `rowGap` setzen.
  - Keine eigene Höchstbreite mit `margin: 0 auto`/`marginInline: "auto"` auf Seitenebene;
    `core/seite/zentrierung.test.ts` riegelt ab. Ausgenommen (mit Grund in der Liste) sind Flächen
    außerhalb von `FullShell`: Telefon, Kiosk, öffentliche Zettel und Druckblätter.
  - Die Polsterung (16px) trägt `MenueRahmen`, nicht der Typ.
- **Bausteine (Etappe 3):** drei serversichere Teile in `core`, je mit eigener Tonpalette über `--sc-ton`
  statt `--ant-*` (Falle 2):
  - `Statuschip` (`core/status`) — Pille mit Haarlinie, weicher Fläche und Punkt (oder Zeichen); Töne
    `neutral`, `info`, `ok`, `warnung`, `fehler`. **`fehler` ist der einzige rote Ton** und gilt nur
    echten Missständen (abgelaufen, defekt), nie einer fachlichen Wertung (Falle 3). Taugt in RSC und in
    `render` einer `Datentabelle`. Modul-Chips sind Adapter darauf (`lagerbuch/_ui/Chip.tsx`).
  - `Filterchips` (`core/filterchips`, Client) — Pillenreihe über Listen statt `Segmented`; Einfachwahl
    als `radiogroup` mit Pfeiltasten, Mehrfachwahl als Umschaltknöpfe, optional mit Zahl. 44px
    Tippfläche, am Telefon scrollt die Reihe in sich. Setzt eine Pille einen Spaltenfilter, dann
    **denselben** Zustand, den der Spaltenkopf zeigt (Vorbild Lagerbuch, Geräte).
  - `Kennzahlen`/`Kennzahl` (`core/kennzahl`) — freistehende Zahl (`SCHRIFT.zahl`) mit Beschriftung,
    keine Karte; zwischen den Zahlen eine Haarlinie, die am Anfang jeder umbrochenen Zeile wegfällt. Die
    Zahl trägt Tinte, der Befund steht als Punkt vor der Beschriftung. Textwerte mit `text` (20px).
