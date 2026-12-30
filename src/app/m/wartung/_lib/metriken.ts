/**
 * FACHLICHE KENNZAHLEN DER GERÄTEWARTUNG für Grafana (IDA-483, Vertrag `core/metriken`). Kein "use client".
 *
 * Labels sind Wartungsplan, Prüfung („Wartung“ ohne ihre Takte) und feste Wörter — nie Gerätename, Seriennummer, `wer`, Notiz oder
 * Mangeltext. Die Fristen selbst gibt „Was steht an" heraus (`faelligkeiten.ts`); das Portal zählt sie.
 */
import { zaehle, type Messreihe } from "@/core/metriken";
import { art, eintrag, geraet, mangel, pruefart } from "../_db/schema";
import { getDb, type WartungDb } from "../_db/client";
import { zustandAus } from "./fristen";

export function wartungMetriken(db: WartungDb = getDb()): Messreihe[] {
  const artName = new Map(db.select({ id: art.id, name: art.name }).from(art).all().map((a) => [a.id, a.name]));
  const pruefartName = new Map(db.select({ id: pruefart.id, name: pruefart.name }).from(pruefart).all().map((p) => [p.id, p.name]));
  const geraete = db.select({ id: geraet.id, artId: geraet.artId, aktiv: geraet.aktiv }).from(geraet).all();
  const artVon = new Map(geraete.map((g) => [g.id, artName.get(g.artId) ?? "unbekannt"]));

  const maengel = db.select({ geraetId: mangel.geraetId, einsatzbereit: mangel.einsatzbereit, behobenAm: mangel.behobenAm, fehlt: mangel.fehlt }).from(mangel).all();
  const offenJeGeraet = new Map<string, { einsatzbereit: boolean }[]>();
  for (const m of maengel) {
    if (m.behobenAm !== null) continue;
    const liste = offenJeGeraet.get(m.geraetId) ?? [];
    liste.push({ einsatzbereit: m.einsatzbereit });
    offenJeGeraet.set(m.geraetId, liste);
  }

  const eintraege = db.select({ geraetId: eintrag.geraetId, typ: eintrag.typ, pruefartId: eintrag.pruefartId, titel: eintrag.titel, ergebnis: eintrag.ergebnis }).from(eintrag).all();
  const pruefungen = eintraege.filter((e) => e.typ === "pruefung" || e.typ === "erledigt");

  // Nullreihen je Art (siehe `lagerbuch/_lib/metriken.ts`): sonst fehlte in `increase()` der erste Mangel einer Art.
  const arten = [...artName.values()];
  const meldungNullen = arten.flatMap((a) => ["ja", "nein"].map((fehlt) => ({ labels: { art: a, fehlt }, wert: 0 })));

  return [
    {
      name: "wartung_geraete",
      hilfe: "Geräte im Dienst je Art und Zustand (ok, mangel, defekt = nicht einsatzbereit).",
      typ: "gauge",
      werte: [
        ...arten.flatMap((a) => ["ok", "mangel", "defekt"].map((zustand) => ({ labels: { art: a, zustand }, wert: 0 }))),
        ...zaehle(geraete.filter((g) => g.aktiv), (g) => ({ art: artVon.get(g.id)!, zustand: zustandAus(offenJeGeraet.get(g.id) ?? []) })),
      ],
    },
    {
      name: "wartung_pruefungen_total",
      hilfe: "Eingetragene Prüfungen je Geräteart, Prüfart und Ergebnis.",
      typ: "counter",
      werte: zaehle(pruefungen, (e) => ({
        art: artVon.get(e.geraetId) ?? "unbekannt",
        pruefart: (e.pruefartId && pruefartName.get(e.pruefartId)) || e.titel.split(":")[0],
        ergebnis: e.ergebnis ?? "ohne",
      })),
    },
    {
      name: "wartung_einsaetze_total",
      hilfe: "Vermerkte Einsätze und Rückkehr je Geräteart.",
      typ: "counter",
      werte: zaehle(eintraege.filter((e) => e.typ === "einsatz" || e.typ === "rueckkehr"), (e) => ({ art: artVon.get(e.geraetId) ?? "unbekannt", typ: e.typ })),
    },
    {
      name: "wartung_maengel_gemeldet_total",
      hilfe: "Gemeldete Mängel je Geräteart und Art (fehlt = Position einer Kiste fehlt).",
      typ: "counter",
      werte: [...meldungNullen, ...zaehle(maengel, (m) => ({ art: artVon.get(m.geraetId) ?? "unbekannt", fehlt: m.fehlt ? "ja" : "nein" }))],
    },
    {
      name: "wartung_maengel_offen",
      hilfe: "Offene Mängel je Geräteart, einsatzbereit oder nicht.",
      typ: "gauge",
      werte: [
        ...arten.flatMap((a) => ["ja", "nein"].map((einsatzbereit) => ({ labels: { art: a, einsatzbereit }, wert: 0 }))),
        ...zaehle(maengel.filter((m) => m.behobenAm === null), (m) => ({ art: artVon.get(m.geraetId) ?? "unbekannt", einsatzbereit: m.einsatzbereit ? "ja" : "nein" })),
      ],
    },
  ];
}
