-- Schema v5 (IDA-482): der öffentliche ML-KEM-768-Teil des Suite-Schlüssels für den Umschlag v2
-- (hybrid P-256 + ML-KEM-768). Die Suite reicht ihn unter `GET /api/schluessel/quantensicher`
-- aus, sobald ihr Paar nachgerüstet ist. Er gehört zu genau einer `schluessel_id`: Passt sie nicht
-- mehr zur Einrichtung, versiegelt der Rechner wieder v1. Fehlt die Zeile, ebenso.
CREATE TABLE quantenteil (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  schluessel_id     TEXT    NOT NULL CHECK (length(schluessel_id) = 16),
  mlkem_oeffentlich TEXT    NOT NULL
);
