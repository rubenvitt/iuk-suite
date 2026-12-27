# Website

Die öffentliche Seite des Projekts unter https://bereitstand.de. Eine einzelne,
statische Seite ohne Framework und ohne Abhängigkeiten, getrennt von der Suite:
nichts hier wird von `src/` importiert, und das Suite-Image enthält den Ordner nicht.

```bash
cd website
node build.mjs                       # baut nach dist/
python3 -m http.server -d dist 5190  # ansehen unter http://localhost:5190
```

## Name, Zeichen und Farben tauschen

Alles, was die Marke ausmacht, steht in `marke.json`: Name, Unterzeile, Domain,
Repository, Lizenz und die Farben für hell und dunkel. `build.mjs` setzt die Werte
als `{{name}}`, `{{farbe.tinte}}` usw. in jede Textdatei unter `src/` ein. Das
Zeichen (Funkmast mit Signal) steht als SVG im Kopf und Fuß von `src/index.html`
und in `src/favicon.svg`.

## Bilder

Die Bildschirmfotos unter `src/bilder/` stammen aus den lokalen Demodaten
(`pnpm seed:lokal`, `pnpm dev`, Dev-Login mit allen Verwaltungsgruppen), je hell und
dunkel bei 1280 × 800 bzw. 390 × 844 Pixeln und doppelter Auflösung. Keine echten
Personennamen. `vorschau.png` ist das Vorschaubild für geteilte Links (1200 × 630).

Die Bilder liegen wie alle Medien des Repos in Git LFS. Findet der Build eine
Zeigerdatei statt des Bildes, lädt er es für den gebauten Commit von GitHub nach.

## Ausliefern

Cloudflare Pages, Projekt `bereitstand`, verbunden mit diesem Repository:
Root-Verzeichnis `website`, Build-Befehl `node build.mjs`, Ausgabe `dist`. Gebaut wird
nur bei Änderungen unter `website/`. `main` geht auf bereitstand.de, jeder andere Branch
bekommt eine Vorschau unter `<branch>.bereitstand.pages.dev`. Header stehen in
`src/_headers`, die Fehlerseite in `src/404.html`.
