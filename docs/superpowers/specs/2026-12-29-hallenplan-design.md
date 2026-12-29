# Hallenplan mit Stellplätzen (IDA-492)

Von Ruben am 29.12.2026 anhand des Entwurfs freigegeben. Je Standort ein Grundriss der Fahrzeughalle, darauf
Stellplätze mit Fahrzeugen. Kein Wachbuch.

## Daten

Tabelle `hallenplan`, eine Zeile je Standort (`standort` ist der Freitext aus dem Stammfahrzeug), gespeichert als
Ganzes: Fläche, Teile (`_lib/halle/regeln.ts`, `PlanTeil`) und `stand`. Maße in Zentimetern. Teile sind
Hallenteil, Raum, Tor und Stellplatz, nur Rechtecke, gedreht um 90 Grad.

- Wer auf einem alten Stand speichert, bekommt einen Fehler statt den anderen zu überschreiben.
- Ein Grundriss ohne Teile ist keiner: Speichern löscht die Zeile.
- Ein Plan zeigt nur Fahrzeuge seines Standorts. Damit steht jedes Fahrzeug höchstens auf einem Platz. Zieht es um
  oder wird es gelöscht, ist sein Platz frei.

## Passt das Fahrzeug?

Länge gegen die lange, Breite gegen die kurze Seite des Platzes, Höhe gegen seine lichte Höhe (freiwillig). Der
Überstand steht am Platz („0,4 m zu lang“), sperrt aber nichts. Die Auswahl gliedert in „Passt“, „Passt nicht“ (mit
Grund) und „Maße fehlen“.

## Flächen

- `/hallenplan`: ansehen mit Zugang, bearbeiten mit Verwaltungsrecht. Ziehen und Pfeiltasten rasten auf 0,5 m, die
  Felder nehmen genaue Maße.
- `/halle` und `/hallentafel?k=`: ohne weitere Angabe die Termine wie bisher, mit `?standort=` der Grundriss. Den
  Wechsel zeigt die Kopfzeile, sobald es einen Grundriss gibt; bestehende Hallenlinks gelten für beides.
