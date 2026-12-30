# Runbook — Vorgaben an Pocket ID

Pocket ID (`https://id.iuk-ue.de`) entscheidet, wer jemand ist. Die Suite übernimmt von dort Kennung
(`sub`), Name, E-Mail und Gruppen. Verlässlich ist nur die Kennung.

## Mitglieder ändern Name und E-Mail nicht selbst

**Vorgabe:** „Selbstbearbeitung des Kontos“ (`allowOwnAccountEdit`) ist **aus**. Zu finden unter
`https://id.iuk-ue.de/settings/admin/application-configuration`. Namen und E-Mail-Adressen ändert
dann nur noch, wer Pocket ID verwaltet.

**Warum:** Anzeigenamen sind frei wählbar und nicht eindeutig. Wer seinen Namen ändern kann, steht in
Listen und Protokollen unter fremdem Namen oder als „System“. Der Name aus der Anmeldung bleibt bis zu
30 Tage in der Sitzung. Die Zuordnung einer Gruppe per E-Mail verlässt sich auf die Adresse.

**Prüfen** (öffentliche Einstellungen, ohne Anmeldung):

```bash
curl -s https://id.iuk-ue.de/api/application-configuration \
  | jq -r '.[] | select(.key == "allowOwnAccountEdit") | .value'
```

Erwartet: `false`.

## Was das Audit-Log unabhängig davon leistet

Die Liste unter Portal → Verwaltung → Audit-Log zeigt neben jedem Namen die Art („Person“ oder
„Zugang“) und die Kennung, bei Konten aus Pocket ID deren erste acht Zeichen. Nur die echten Einträge
„System“ und „Anonym“ stehen ohne beides da. Der Name kommt beim Lesen frisch aus Pocket ID
(`POCKET_ID_API_KEY`, bis zu fünf Minuten alt). Für gelöschte oder gesperrte Konten und bei einem
Ausfall gilt der Name aus dem Eintrag; weicht er ab, stehen in den Details beide.
