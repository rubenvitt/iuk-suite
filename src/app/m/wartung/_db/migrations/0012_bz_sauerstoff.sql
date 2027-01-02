-- IDA-559: Wartungspläne für die BZ-Geräte und Sauerstoffflaschen aus dem Lagerbuch. Bewusst ohne Schritte, Prüfungen
-- und Takte: Kontrollen, Messungen und Verfall führt das Lagerbuch, alles Weitere trägt die Wartung selbst ein.
INSERT INTO art (id, name, einzahl, ikone, stunden_pflicht, position, angelegt_am, aktualisiert_am, kiste) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e20', 'BZ-Geräte', 'BZ-Gerät', 'water', 0, (SELECT coalesce(max(position), -1) + 1 FROM art), 1798848000000, 1798848000000, 0);
--> statement-breakpoint
INSERT INTO art (id, name, einzahl, ikone, stunden_pflicht, position, angelegt_am, aktualisiert_am, kiste) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e21', 'Sauerstoffflaschen', 'Sauerstoffflasche', 'wind', 0, (SELECT coalesce(max(position), -1) + 1 FROM art), 1798848000000, 1798848000000, 0);
