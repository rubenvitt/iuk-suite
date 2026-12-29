/**
 * TECHNIK, MELDUNGEN, EINSATZBEREITSCHAFT (IDA-490) — was Datenbank, Regeln, Seiten und Server Actions
 * austauschen. Vertrag: `docs/superpowers/specs/2026-12-29-fahrzeuge-technik-design.md`. Serialisierbar
 * (Falle 9), kein `"use client"` (Falle 6). Die Werte stehen so in der Datenbank; der Text daneben auf dem
 * Bildschirm.
 */

/* ---------- Einsatzbereitschaft ---------- */

export const EINSATZ_STATUS = ["einsatzbereit", "eingeschraenkt", "ungeklaert", "nicht_einsatzbereit"] as const;
export type EinsatzStatus = (typeof EINSATZ_STATUS)[number];

export const EINSATZ_WORT: Record<EinsatzStatus, string> = {
  einsatzbereit: "einsatzbereit",
  eingeschraenkt: "eingeschränkt",
  ungeklaert: "ungeklärt",
  nicht_einsatzbereit: "nicht einsatzbereit",
};

/** Wie das Textfeld zum Status heißt; `null` = kein Text. */
export const EINSATZ_TEXT_FELD: Record<EinsatzStatus, { titel: string; pflicht: boolean } | null> = {
  einsatzbereit: null,
  eingeschraenkt: { titel: "Einsatzbereich", pflicht: true },
  ungeklaert: { titel: "Offene Frage", pflicht: false },
  nicht_einsatzbereit: { titel: "Begründung", pflicht: true },
};

export const istEinsatzStatus = (s: unknown): s is EinsatzStatus => (EINSATZ_STATUS as readonly unknown[]).includes(s);

/** Der Stand am Fahrzeug (`stammfahrzeug.einsatz_*`). `seit` als ISO-Zeitpunkt, `null` = nie gewechselt. */
export interface EinsatzStand {
  status: EinsatzStatus;
  text: string | null;
  seit: string | null;
  /** ISO-Zeitpunkt, seit dem es in der Werkstatt steht; fehlt sonst. Verdeckt den Status in der Anzeige, ändert ihn nicht. */
  werkstattSeit?: string;
}

/** Was Tafeln und Ansagen zeigen: die Werkstatt geht vor dem Status darunter. */
export type EinsatzAnzeige = EinsatzStatus | "werkstatt";
export const einsatzAnzeige = (e: EinsatzStand): EinsatzAnzeige => (e.werkstattSeit ? "werkstatt" : e.status);
export const ANZEIGE_WORT: Record<EinsatzAnzeige, string> = { ...EINSATZ_WORT, werkstatt: "Werkstatt" };

export const EINSATZBEREIT: EinsatzStand = { status: "einsatzbereit", text: null, seit: null };

export interface EinsatzEingabe {
  status: EinsatzStatus;
  text: string;
  /** Wer wechselt; vorbelegt mit dem Namen aus der Anmeldung. */
  name: string;
  /** Ausdrückliche Bestätigung einer Freigabe aus `nicht_einsatzbereit`. */
  bestaetigt: boolean;
}

/* ---------- Meldungen ---------- */

export const EINSCHAETZUNGEN = ["einsatzbereit", "unklar", "nicht_einsatzbereit"] as const;
export type Einschaetzung = (typeof EINSCHAETZUNGEN)[number];
export const EINSCHAETZUNG_WORT: Record<Einschaetzung, string> = {
  einsatzbereit: "einsatzbereit",
  unklar: "unklar",
  nicht_einsatzbereit: "nicht einsatzbereit",
};

export const MELDUNG_STATUS = ["offen", "in_bearbeitung", "erledigt"] as const;
export type MeldungStatus = (typeof MELDUNG_STATUS)[number];
export const MELDUNG_STATUS_WORT: Record<MeldungStatus, string> = { offen: "offen", in_bearbeitung: "in Bearbeitung", erledigt: "erledigt" };

export const HERKUENFTE = ["technikcheck", "fuhrparkcheck", "direkt"] as const;
export type Herkunft = (typeof HERKUENFTE)[number];
export const HERKUNFT_WORT: Record<Herkunft, string> = { technikcheck: "Technischer Check", fuhrparkcheck: "Fuhrparkcheck", direkt: "Direktmeldung" };

/** Eine Zeile der Meldungsliste. */
export interface MeldungZeile {
  id: string;
  stammId: string;
  /** „RTW 11-83-1“ (`fahrzeugTitel`). */
  fahrzeug: string;
  /** ISO-Zeitpunkt der Meldung. */
  gemeldetAm: string;
  herkunft: Herkunft;
  /** Titel des Prüfpunkts zum Zeitpunkt der Meldung; `null` = freier Eintrag. */
  punktTitel: string | null;
  /** Erste Zeile der Beschreibung, gekürzt (`kurzText`). */
  kurz: string;
  status: MeldungStatus;
  einschaetzung: Einschaetzung;
  zustaendig: string | null;
}

/** Offen oder in Bearbeitung — die orangen Stichpunkte in Tafel, Akte und Hallentafel. */
export interface OffeneMeldung {
  id: string;
  kurz: string;
  status: Exclude<MeldungStatus, "erledigt">;
}

export interface Ergaenzung {
  id: string;
  name: string;
  am: string;
  beobachtung: string;
  fotos: number;
  checkId: string | null;
}

export interface Verknuepfung {
  checkId: string;
  art: "neu" | "erneut";
  checkArt: CheckArt;
  abgeschlossenAm: string;
  name: string;
}

export interface Verlaufseintrag {
  id: string;
  am: string;
  name: string;
  was: string;
}

export interface MeldungDetail extends MeldungZeile {
  kategorie: string | null;
  punkt: string | null;
  beschreibung: string;
  schadensstelle: string | null;
  notizen: string | null;
  massnahme: string | null;
  /** Kalendertag `JJJJ-MM-TT`. */
  erledigtAm: string | null;
  /** Wer gemeldet hat. */
  name: string;
  fotos: number;
  /** Ob das Fahrzeug noch in der Verwaltung steht (nicht gelöscht). */
  fahrzeugDa: boolean;
  /** Einsatzbereitschaft des Fahrzeugs jetzt; `null`, wenn es gelöscht ist. */
  einsatz: EinsatzStand | null;
  /** Vorschlag für die Freigabe, wenn kein Mangel mehr offen ist und der Status noch steht; sonst `null`. */
  freigabe: { status: EinsatzStatus; text: string | null } | null;
  ergaenzungen: Ergaenzung[];
  verknuepfungen: Verknuepfung[];
  verlauf: Verlaufseintrag[];
}

/** Bearbeiten in der Verwaltung. `massnahme` und `erledigtAm` sind bei `erledigt` Pflicht. */
export interface MeldungEingabe {
  status: MeldungStatus;
  zustaendig: string;
  notizen: string;
  massnahme: string;
  erledigtAm: string | null;
}

/** Ein neuer Mangel für `speichereMeldungen` (Check, Direktmeldung). */
export interface NeueMeldung {
  /** Stelle in der Sendung; mit `vorgangId` eindeutig. */
  position: number;
  /** Vorab vergebene Kennung (der Check legt die Fotos vor der Transaktion ab); fehlt sie, vergibt `speichereMeldungen` eine. */
  id?: string;
  /** Schlüssel aus `katalog.ts`; `null` = freier Eintrag. */
  kategorie: string | null;
  punkt: string | null;
  /** Titel zum Zeitpunkt der Meldung; fehlt er, nimmt `speichereMeldungen` den aus dem Katalog. */
  punktTitel?: string | null;
  beschreibung: string;
  schadensstelle: string | null;
  einschaetzung: Einschaetzung;
  fotos: number;
}

/* ---------- Checks ---------- */

export const CHECK_ARTEN = ["technisch", "fuhrpark"] as const;
export type CheckArt = (typeof CHECK_ARTEN)[number];
export const CHECK_ART_WORT: Record<CheckArt, string> = { technisch: "Technischer Check", fuhrpark: "Fuhrparkcheck" };

export const ERGEBNISSE = ["ok", "mangel", "fehlt", "nicht_geprueft"] as const;
export type Ergebnis = (typeof ERGEBNISSE)[number];
export const ERGEBNIS_WORT: Record<Ergebnis, string> = { ok: "in Ordnung", mangel: "Mangel", fehlt: "fehlt", nicht_geprueft: "nicht geprüft" };

export const FUELLSTUFEN = ["voll", "dreiviertel", "halb", "viertel"] as const;
export type Fuellstufe = (typeof FUELLSTUFEN)[number];
export const FUELLSTUFE_WORT: Record<Fuellstufe, string> = { voll: "voll", dreiviertel: "¾", halb: "½", viertel: "¼" };

export type KmHinweis = "uebernommen" | "gleich" | "niedriger" | "anhaenger";

/** Ergebnis je Punkt (`technikcheck.ergebnisse`). „Nicht geprüft“ verlangt `begruendung`. */
export interface PunktErgebnis {
  punkt: string;
  ergebnis: Ergebnis;
  begruendung?: string;
  stufe?: Fuellstufe;
  meldungen?: string[];
}

/** Die Fassung der Prüfpunkte, mit der geprüft wurde (`technikcheck.vorlage`). */
export interface VorlagePunkt {
  schluessel: string;
  titel: string;
  /** Punkt mit Füllstand (`stufe`). */
  stufe: boolean;
}
export interface VorlageKategorie {
  schluessel: string;
  titel: string;
  punkte: VorlagePunkt[];
}

export interface CheckZeile {
  id: string;
  stammId: string;
  fahrzeug: string;
  art: CheckArt;
  name: string;
  abgeschlossenAm: string;
  km: number | null;
  /** Punkte mit Mangel oder „fehlt“. */
  maengel: number;
}

export interface CheckDetail extends CheckZeile {
  kmVorher: number | null;
  kmHinweis: KmHinweis | null;
  bemerkung: string | null;
  vorlage: VorlageKategorie[];
  ergebnisse: PunktErgebnis[];
  /** Die Meldungen, die der Check angelegt (`neu`) oder bestätigt (`erneut`) hat. */
  meldungen: (Pick<MeldungZeile, "id" | "kurz" | "status" | "punktTitel"> & { art: "neu" | "erneut" })[];
}

/** Filter der beiden Listen; Tage `JJJJ-MM-TT` in der Suite-Zone, beide Grenzen eingeschlossen. */
export interface Zeitraum {
  von?: string | null;
  bis?: string | null;
}
export interface MeldungFilter extends Zeitraum {
  fahrzeug?: string | null;
  status?: MeldungStatus | null;
}
export interface CheckFilter extends Zeitraum {
  fahrzeug?: string | null;
  art?: CheckArt | null;
}

/* ---------- Erfassung des technischen Checks (Etappe 2) ---------- */

/**
 * Ein Mangel im Check. `schluessel` vergibt das Telefon (eindeutig in der Sendung); daran hängen die Fotos
 * der Sendung (`foto:<schluessel>:<n>`).
 * - `neu`: ein neuer Mangel, wird eine Meldung (Verknüpfung `neu`).
 * - `bekannt`: „Bereits gemeldet“ — eine Ergänzung an der gewählten Meldung (Verknüpfung `erneut`), ihr Status bleibt.
 * - `gesperrt`: schon während des Checks gemeldet und gesperrt („Mangel melden und Fahrzeug sperren“); beim
 *   Abschluss nur verknüpft (`neu`).
 */
export type MangelEintrag =
  | { art: "neu"; schluessel: string; beschreibung: string; schadensstelle: string; einschaetzung: Einschaetzung; fotos: number }
  | { art: "bekannt"; schluessel: string; meldungId: string; beobachtung: string; fotos: number }
  | { art: "gesperrt"; schluessel: string; meldungId: string };

export interface PunktEingabe {
  punkt: string;
  ergebnis: Ergebnis;
  begruendung?: string;
  stufe?: Fuellstufe;
  maengel: MangelEintrag[];
}

export interface CheckEingabe {
  art: CheckArt;
  stammId: string;
  /** Die Sendungs-ID vom Telefon: dieselbe Sendung zweimal legt nichts Neues an. */
  vorgangId: string;
  name: string;
  /** Pflicht beim Fahrzeug, `null` beim Anhänger. */
  km: number | null;
  /** Ein Stand unter dem der Akte ist bestätigt („Stimmt so“). */
  kmNiedrigerBestaetigt: boolean;
  bemerkung: string;
  punkte: PunktEingabe[];
  /** Mängel ohne Prüfpunkt. */
  frei: MangelEintrag[];
}

/** Sofort melden und sperren, während der Check noch offen ist. Einschätzung immer `nicht_einsatzbereit`. */
export interface SperrEingabe {
  /** Der Check, in dem gesperrt wird. */
  art: CheckArt;
  stammId: string;
  vorgangId: string;
  name: string;
  /** `null` = freier Eintrag. */
  punkt: string | null;
  beschreibung: string;
  schadensstelle: string;
  fotos: number;
}

/** Eine offene Meldung, wie der Check sie zeigt („Bekannte Mängel“). */
export interface BekannteMeldung extends OffeneMeldung {
  kategorie: string | null;
  punkt: string | null;
  punktTitel: string | null;
  beschreibung: string;
  schadensstelle: string | null;
  einschaetzung: Einschaetzung;
  gemeldetAm: string;
  fotos: number;
}

/** Was die Check-Seite an das Formular reicht (serialisierbar, Falle 9). */
export interface CheckKontext {
  art: CheckArt;
  stammId: string;
  /** „RTW 11-83-1“. */
  titel: string;
  kennzeichen: string | null;
  anhaenger: boolean;
  einsatz: EinsatzStand;
  /** Kilometerstand der Akte; `null` = nicht erfasst oder Anhänger. */
  kmAkte: number | null;
  vorlage: VorlageKategorie[];
  bekannt: BekannteMeldung[];
}

/* ---------- Mangel direkt melden (Etappe 3) ---------- */

/** Ein Punkt der Direktmeldung: neuer Mangel oder Ergänzung einer offenen Meldung. `punkt: null` = anderer Schaden. */
export interface DirektEintrag {
  punkt: string | null;
  mangel: Exclude<MangelEintrag, { art: "gesperrt" }>;
}

export interface DirektEingabe {
  stammId: string;
  vorgangId: string;
  name: string;
  eintraege: DirektEintrag[];
}

/** Was die Meldeseite an das Formular reicht (serialisierbar, Falle 9). */
export interface MeldeKontext {
  stammId: string;
  titel: string;
  kennzeichen: string | null;
  einsatz: EinsatzStand;
  /** `titel` ist der Name als Mangel (`mangelTitel`). */
  kategorien: { schluessel: string; titel: string; punkte: { schluessel: string; titel: string }[] }[];
  bekannt: BekannteMeldung[];
}
