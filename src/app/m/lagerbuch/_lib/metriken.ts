/**
 * FACHLICHE KENNZAHLEN DES LAGERBUCHS für Grafana (IDA-483, Vertrag `core/metriken`). Kein "use client".
 *
 * Alles hier ist aus Tabellen abgeleitet, die nur wachsen (`checks`, `buchungen` und `maengel` sind
 * append-only bzw. werden nur erledigt): ein Zähler ist eine Zeilenzahl, kein Prozesszustand.
 *
 * Labels sind Namen von Einheiten, Orten und Artikeln — nie `quelle_id`, Melder, Bemerkung oder Kommentar.
 */
import { isNotNull } from "drizzle-orm";
import { zaehle, type Messreihe } from "@/core/metriken";
import { artikel as artikelTabelle, checks, maengel } from "../_db/schema";
import { getDb } from "../_db/client";
import { checkArtUndPlomben } from "./checkErgebnis";
import { summiereCheckErgebnis } from "./domain/check";
import type { Leser } from "./lesepfade/bestand";
import { wechselGrenzeNachschlag } from "./lesepfade/o2";
import { ortStamm } from "./lesepfade/orte";
import { verbrauchImZeitraum } from "./lesepfade/verbrauch";

/** Was ein abgeschlossener Check gefunden hat; ein Check ändert sich nach dem Abschluss nicht mehr. */
type CheckBild = {
  art: string;
  offen: number;
  geraete: number;
  flaschen: number;
  plomben: number;
};

/**
 * Zwischenspeicher je Check-ID: Prometheus fragt jede Minute, und das JSON jedes Checks erneut zu lesen
 * wäre die teuerste Zeile des Abrufs. Ein Check ist nach dem Abschluss unveränderlich (§4.4, kein
 * UPDATE-Trigger, weil nie aktualisiert), also verfällt nichts.
 */
const bilder = new Map<string, CheckBild>();

const BEFUNDE = ["fehlbestand", "geraet", "sauerstoff", "plombe", "mangel"] as const;

export function lagerbuchMetriken(db: Leser = getDb()): Messreihe[] {
  const stamm = ortStamm(db);
  // Der blanke Name („RTW 1“), nicht `ortZeile` mit angehängter Art: die Art steht als eigenes Label daneben.
  const ortName = (id: string) => stamm.get(id)?.name ?? "unbekannt";
  const einheitenart = (id: string) => stamm.get(id)?.einheitenart ?? (stamm.get(id)?.typ === "lager" ? "lager" : "unbekannt");
  const wechselGrenze = wechselGrenzeNachschlag(db);

  const alle = db
    .select({ id: checks.id, fahrzeugId: checks.fahrzeugId, completedAt: checks.completedAt, ergebnis: checks.ergebnis })
    .from(checks)
    .where(isNotNull(checks.completedAt))
    .all();
  const mitMangel = new Set(
    db.select({ checkId: maengel.checkId }).from(maengel).where(isNotNull(maengel.checkId)).all().map((m) => m.checkId!),
  );

  const zeilen = alle.map((c) => {
    let b = bilder.get(c.id);
    if (!b) {
      const s = summiereCheckErgebnis(c.ergebnis, wechselGrenze);
      const a = checkArtUndPlomben(c.ergebnis);
      b = {
        art: a.art,
        offen: s.offen,
        geraete: s.geraeteAuffaellig,
        flaschen: s.flaschenAuffaellig + s.flaschenAbgelaufen,
        plomben: a.plombenOffen,
      };
      bilder.set(c.id, b);
    }
    const mangel = mitMangel.has(c.id);
    const ohneBefund = b.offen === 0 && b.geraete === 0 && b.flaschen === 0 && b.plomben === 0 && !mangel;
    return { c, b, mangel, ergebnis: ohneBefund ? "ohne_befund" : "mit_befund" };
  });

  const einheit = (fahrzeugId: string) => ({ einheit: ortName(fahrzeugId), einheitenart: einheitenart(fahrzeugId) });

  const letzter = new Map<string, number>();
  for (const { c } of zeilen) {
    const t = Math.floor(c.completedAt!.getTime() / 1000);
    if (t > (letzter.get(c.fahrzeugId) ?? 0)) letzter.set(c.fahrzeugId, t);
  }

  const befunde: { labels: { einheit: string; einheitenart: string; befund: string }; wert: number }[] = [];
  for (const { c, b, mangel } of zeilen) {
    const e = einheit(c.fahrzeugId);
    if (b.offen > 0) befunde.push({ labels: { ...e, befund: "fehlbestand" }, wert: b.offen });
    if (b.geraete > 0) befunde.push({ labels: { ...e, befund: "geraet" }, wert: b.geraete });
    if (b.flaschen > 0) befunde.push({ labels: { ...e, befund: "sauerstoff" }, wert: b.flaschen });
    if (b.plomben > 0) befunde.push({ labels: { ...e, befund: "plombe" }, wert: b.plomben });
    if (mangel) befunde.push({ labels: { ...e, befund: "mangel" }, wert: 1 });
  }

  const alleMaengel = db
    .select({ lagerortId: maengel.lagerortId, erledigtAt: maengel.erledigtAt, checkId: maengel.checkId })
    .from(maengel)
    .all();

  const artikelName = new Map(db.select({ id: artikelTabelle.id, name: artikelTabelle.name }).from(artikelTabelle).all().map((a) => [a.id, a.name]));
  const verbrauch = verbrauchImZeitraum(db, {});

  /*
   * NULLREIHEN für jede Einheit im Dienst: `increase()` zählt den ersten Wert einer neuen Reihe nicht mit.
   * Ohne sie fehlte in Grafana genau der erste Check mit Befund eines Fahrzeugs (die Reihe entstünde erst
   * mit ihm). Mit ihnen steht jede Kombination schon vorher auf 0.
   */
  const einheiten = [...stamm.values()].filter((o) => o.aktiv && o.typ === "fahrzeug");
  const nullen = <L extends Record<string, string>>(liste: L[]) => liste.map((labels) => ({ labels, wert: 0 }));
  const checkNullen = nullen(einheiten.flatMap((o) => (["kurz", "voll", "verwaltung"] as const).flatMap((art) =>
    (["ohne_befund", "mit_befund"] as const).map((ergebnis) => ({ ...einheit(o.id), art, ergebnis })))));
  const befundNullen = nullen(einheiten.flatMap((o) => BEFUNDE.map((befund) => ({ ...einheit(o.id), befund }))));
  const orte = [...stamm.values()].filter((o) => o.aktiv);
  const ortNullen = nullen(orte.map((o) => ({ ort: o.name })));
  const meldungNullen = nullen(orte.flatMap((o) => (["check", "meldung"] as const).map((herkunft) => ({ ort: o.name, herkunft }))));

  return [
    {
      name: "lagerbuch_checks_total",
      hilfe: "Abgeschlossene Checks je Einheit, Art und Ergebnis (mit_befund: Fehlbestand, Gerät, Sauerstoff, Plombe oder Mangel).",
      typ: "counter",
      werte: [...checkNullen, ...zaehle(zeilen, ({ c, b, ergebnis }) => ({ ...einheit(c.fahrzeugId), art: b.art, ergebnis }))],
    },
    {
      name: "lagerbuch_check_befunde_total",
      hilfe: "Befunde aus abgeschlossenen Checks je Einheit und Art des Befunds (Fehlbestand: fehlende Menge nach dem Check; Gerät, Sauerstoff, Plombe: Anzahl; Mangel: 1 je Check).",
      typ: "counter",
      werte: [...befundNullen, ...zaehle(befunde, (x) => x.labels, (x) => x.wert)],
    },
    {
      name: "lagerbuch_letzter_check_zeitstempel_sekunden",
      hilfe: "Abschluss des letzten Checks je Einheit (Unix-Sekunden).",
      typ: "gauge",
      werte: [...letzter].map(([id, t]) => ({ labels: einheit(id), wert: t })),
    },
    {
      name: "lagerbuch_maengel_gemeldet_total",
      hilfe: "Gemeldete Mängel je Ort und Herkunft (check oder meldung).",
      typ: "counter",
      werte: [...meldungNullen, ...zaehle(alleMaengel, (m) => ({ ort: ortName(m.lagerortId), herkunft: m.checkId ? "check" : "meldung" }))],
    },
    {
      name: "lagerbuch_maengel_erledigt_total",
      hilfe: "Erledigte Mängel je Ort.",
      typ: "counter",
      werte: [...ortNullen, ...zaehle(alleMaengel.filter((m) => m.erledigtAt), (m) => ({ ort: ortName(m.lagerortId) }))],
    },
    {
      name: "lagerbuch_maengel_offen",
      hilfe: "Offene Mängel je Ort.",
      typ: "gauge",
      werte: [...ortNullen, ...zaehle(alleMaengel.filter((m) => !m.erledigtAt), (m) => ({ ort: ortName(m.lagerortId) }))],
    },
    {
      name: "lagerbuch_verbrauch_total",
      hilfe: "Verbrauch je Ort und Artikel (Fehlmenge im Check an einer Einheit, Entnahme aus dem Regal), in der Einheit des Artikels.",
      typ: "counter",
      werte: zaehle(verbrauch, (v) => ({ ort: ortName(v.ortId), art: v.art, artikel: artikelName.get(v.artikelId) ?? v.artikelName }), (v) => v.menge),
    },
  ];
}
