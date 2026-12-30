# Hallenplan mit Stellplätzen (IDA-492, IDA-497)

Von Ruben am 29.12.2026 anhand des Entwurfs freigegeben. Je Halle ein Grundriss, darauf Stellplätze mit Fahrzeugen.
Kein Wachbuch. Am selben Tag mit IDA-497 umgebaut: Zuordnen durch Ziehen statt im Editor, mehrere Hallen je Standort,
Zoom, neues Zeichnen.

## Daten

Tabelle `hallenplan`, eine Zeile je Halle (`id`, `standort` ist der Freitext aus dem Stammfahrzeug, `name` je Standort
einmal), gespeichert als Ganzes: Teile (`_lib/halle/regeln.ts`, `PlanTeil`) und `stand`. Maße in Zentimetern. Teile sind
Halle, Raum, Säule, Einrichtung, Stellplatz, Fenster, Tor und Tür, nur Rechtecke, gedreht um 90 Grad. Die Fläche stellt
niemand ein, sie folgt den Teilen (`schneideZu`).

- Wer auf einem alten Stand speichert, bekommt einen Fehler statt den anderen zu überschreiben.
- Ein Grundriss ohne Teile ist keiner: Speichern löscht die Zeile.
- Ein Plan zeigt nur Fahrzeuge seines Standorts. Ein Fahrzeug steht höchstens einmal, auch über mehrere Hallen: Abstellen
  nimmt es woanders herunter und zählt dort den Stand hoch. Zieht es um oder wird es gelöscht, ist sein Platz frei.
- Vorhandene Grundrisse heißen seit der Migration `0011` „Halle 1“.

## Zuordnen

Ohne Editor, sofort gespeichert, nur mit Verwaltungsrecht. Ziehen aus der Liste, von Platz zu Platz und zurück in die Liste
(Maus sofort, Finger nach kurzem Halten). Ohne Ziehen: Fahrzeug antippen, dann den Platz; oder den Platz antippen und wählen;
oder in der Fahrzeugakte. Wer dort stand, steht danach ohne Stellplatz da.

## Zeichnen

Auf dem ganzen Schirm (`PlanEditor.tsx`), die Rechnungen stehen in `_lib/halle/zeichnen.ts`. Werkzeug wählen, dann aufziehen
oder antippen. Kanten rasten an Kanten und Mitten ein (Hilfslinie), sonst auf 10 cm. Tor, Tür und Fenster setzen sich auf die
nächste Wand und ziehen mit ihr um; der Name eines Tors steht am Tor, „Drehen“ schaltet eine Tür durch ihre vier Stellungen; eine Halle nimmt ihren Inhalt mit. Jede Geste ist ein Schritt zum Zurücknehmen. Eine
neue Halle beginnt mit der Startvorlage.

## Passt das Fahrzeug?

Länge gegen die lange, Breite gegen die kurze Seite des Platzes, Höhe gegen seine lichte Höhe (freiwillig). Der
Überstand steht am Platz („0,4 m zu lang“), sperrt aber nichts. Die Auswahl gliedert in „Passt“, „Passt nicht“ (mit
Grund) und „Maße fehlen“.

## Flächen

- `/hallenplan`: ansehen mit Zugang, zuordnen und zeichnen mit Verwaltungsrecht. `&halle=` wählt unter mehreren Hallen.
- `/halle`: ohne weitere Angabe die Termine, mit `?standort=` der Grundriss (mit mehreren Hallen `&halle=`, ohne die erste).
- `/hallentafel?k=`: was der Bildschirm zeigt, steht am Hallenlink (`hallenlink.anzeige`, eingestellt unter Fahrzeugtafel);
  mehrere Ansichten wechseln sich ab. Links ohne Einstellung lesen weiter die Adresse wie `/halle`.
- Auf der Tafel gibt es nichts zu bedienen und nichts zu rollen (IDA-502). Nach einem Update lädt sie selbst neu, und sie
  wechselt ihr Bild nur gegen eines, das sie vorher geprüft hat (`HallenSchirm.tsx`).
