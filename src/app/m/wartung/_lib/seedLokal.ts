import type { WartungDb } from "../_db/client";
import { checkpunkt, eintrag, eintragSchritt, geraet, geraetPruefart, inhalt, mangel } from "../_db/schema";
import { eq, ne } from "drizzle-orm";
import { tagInZone } from "./heute";
import { ANLASS_NAME, type Anlass } from "./fristen";
import { ANLASS_TITEL, neueAdresse, neueId, planAusVorlage, planSpeichern } from "./schreiben";
import { START } from "./startbestand";
import { umfang, type WartungArt } from "./wartungsplan";

/**
 * Lokale Demodaten — bewusst NICHT am Boot. Zehn Geräte mit Verlauf und zwei offenen Mängeln; Tage relativ zu
 * heute, damit die Termine immer gleich aussehen (eine Wartung überfällig, an einem Rechner Vierteljahr, Halbjahr
 * und Jahr zusammen). Gruppen und die meisten Wartungspläne bringt die Migration mit, „Computer“ die Vorlage. Idempotent: gibt es schon ein Gerät (außer Kisten),
 * bleibt alles; die Materialkisten legt `seedKisten` getrennt an.
 */
export async function seedLokalWartung(db: WartungDb, jetzt = Date.now()): Promise<string[]> {
  const kisten = seedKisten(db, jetzt);
  if (db.select({ id: geraet.id }).from(geraet).where(ne(geraet.artId, START.art.kiste)).limit(1).get()) {
    return ["wartung: Geräte vorhanden, nichts geändert", ...kisten];
  }
  const tag = tagRechner(jetzt);
  const { gruppe: G, art: A, pruefart: P } = START;
  const computer = neueId();

  /** `was`: die eigene Wartung (IDA-520) oder die Kennung einer fremden Prüfung; `bis` nimmt nur Schritte bis zu diesem Abstand mit. */
  type E = [vorTagen: number, was: WartungArt | (string & {}), titel: string, wer: string, rest?: { bis?: number; ergebnis?: "ok" | "mangel" | "defekt"; stunden?: number; notiz?: string; maengel?: number }];
  const geraete: {
    gruppe: string; art: string; name: string; hersteller: string; typ: string; seriennr: string; hiorgId?: string;
    ortArt: "lager" | "fahrzeug"; ort: string; stunden: number | null; hinweise?: string; verlauf: E[];
    /** Wo das Gerät von seiner Art abweicht (IDA-368). */
    abweichungen?: { pruefart: string; an: boolean; monate?: number }[];
    /** Eingesetzt bzw. zurück, vor so vielen Tagen (IDA-369). */
    anlaesse?: [vorTagen: number, anlass: "einsatz" | "rueckkehr"][];
    maengel?: { text: string; einsatzbereit: boolean; vorTagen: number }[];
  }[] = [
    { gruppe: G.technik, art: A.stromerzeuger, name: "Stromerzeuger 8 kVA", hersteller: "Endress", typ: "ESE 808 DBG ES DIN", seriennr: "808-19-04472", hiorgId: "123K00101",
      ortArt: "fahrzeug", ort: "GW-Technik", stunden: 425,
      hinweise: "Nur im Freien betreiben, Abgas nicht in Zelte leiten.\nVor dem Start Erdungsspieß setzen. Tankinhalt 25 l Diesel.", verlauf: [
        [42, "wartung", "", "Helfer A", { ergebnis: "ok", stunden: 418 }],
        [133, "wartung", "", "Helfer B", { ergebnis: "ok", stunden: 371 }],
        [232, P.wartung, "Wartung", "Fachfirma", { stunden: 340, notiz: "Öl und Zündkerze gewechselt, Luftfilter neu." }],
        [295, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb", { notiz: "Bestanden." }],
      ] },
    { gruppe: G.iuk, art: A.stromerzeuger, name: "Stromerzeuger 2,8 kVA", hersteller: "Honda", typ: "EU 30is", seriennr: "EAMJ-1102231",
      ortArt: "lager", ort: "Lager I&K, Regal 2", stunden: 156, verlauf: [
        [112, "wartung", "", "Helfer B", { ergebnis: "ok", stunden: 151 }],
        [213, P.wartung, "Wartung", "Fachfirma", { stunden: 120 }],
        [346, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ] },
    { gruppe: G.technik, art: A.stromerzeuger, name: "Stromerzeuger 5 kVA", hersteller: "Endress", typ: "ESE 506 HS-GT", seriennr: "506-21-11873",
      ortArt: "fahrzeug", ort: "Anhänger Licht", stunden: 88, verlauf: [
        [14, "wartung", "", "Helfer A", { ergebnis: "mangel", stunden: 88, maengel: 1 }],
        [176, P.wartung, "Wartung", "Fachfirma", { stunden: 61 }],
        [176, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ], maengel: [{ text: "Sichtprüfung: Dichtung am Tankdeckel porös, riecht nach Benzin. Läuft sonst einwandfrei.", einsatzbereit: true, vorTagen: 14 }] },
    { gruppe: G.technik, art: A.heizung, name: "Zeltheizung 1", hersteller: "Thermobile", typ: "IMA 111 (Diesel, indirekt)", seriennr: "IMA111-0457", hiorgId: "123K00102",
      ortArt: "lager", ort: "Lager Technik, Stellplatz 3", stunden: 231, verlauf: [
        [63, "wartung", "", "Helfer B", { ergebnis: "ok", stunden: 229 }],
        [392, P.heizsaison, "Wartung vor der Heizsaison", "Fachfirma"],
      ] },
    { gruppe: G.technik, art: A.heizung, name: "Zeltheizung 2", hersteller: "Thermobile", typ: "IMA 111 (Diesel, indirekt)", seriennr: "IMA111-0458",
      ortArt: "lager", ort: "Lager Technik, Stellplatz 4", stunden: null, verlauf: [
        [7, "wartung", "", "Helfer A", { ergebnis: "defekt", maengel: 1 }],
        [392, P.heizsaison, "Wartung vor der Heizsaison", "Fachfirma"],
      ], maengel: [{ text: "Probelauf: Zündet nicht, Störungslampe leuchtet nach drei Versuchen. Diesel ist drin.", einsatzbereit: false, vorTagen: 7 }] },
    { gruppe: G.technik, art: A.heizung, name: "Heizlüfter 9 kW", hersteller: "Trotec", typ: "TDS 75 R", seriennr: "TDS75-22-3310",
      abweichungen: [{ pruefart: P.dguv, an: true }],
      ortArt: "fahrzeug", ort: "GW-San", stunden: null, verlauf: [
        [30, "wartung", "", "Helfer B", { ergebnis: "ok" }],
        [260, P.heizsaison, "Wartung vor der Heizsaison", "Fachfirma"],
      ] },
    { gruppe: G.iuk, art: A.akku, name: "Powerstation 1", hersteller: "EcoFlow", typ: "River 2 Pro", seriennr: "R2P-0091-2231",
      ortArt: "fahrzeug", ort: "ELW 1", stunden: null, verlauf: [
        [85, "wartung", "", "Helfer C", { ergebnis: "ok" }],
        [254, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ] },
    { gruppe: G.iuk, art: A.it, name: "Einsatz-Laptop 1", hersteller: "Lenovo", typ: "ThinkPad T14", seriennr: "PF-3KX19A",
      abweichungen: [{ pruefart: P.dguv, an: true, monate: 24 }],
      anlaesse: [[3, "einsatz"], [1, "rueckkehr"]],
      ortArt: "fahrzeug", ort: "ELW 1", stunden: null, verlauf: [
        [3, "einsatz", "", "Helfer C", { ergebnis: "ok" }],
        [20, "wartung", "", "Helfer C", { ergebnis: "ok" }],
        [610, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ] },
    { gruppe: G.iuk, art: computer, name: "Einsatz-PC 1", hersteller: "Dell", typ: "OptiPlex Micro", seriennr: "OPX-71120",
      ortArt: "fahrzeug", ort: "ELW 1", stunden: null, verlauf: [
        [95, "wartung", "", "Helfer C", { ergebnis: "ok", bis: 3 }],
        [186, "wartung", "", "Helfer C", { ergebnis: "ok", bis: 6 }],
        [360, "wartung", "", "Helfer C", { ergebnis: "ok" }],
        [120, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ] },
    { gruppe: G.iuk, art: computer, name: "Einsatz-PC 2", hersteller: "Dell", typ: "OptiPlex Micro", seriennr: "OPX-71121",
      ortArt: "fahrzeug", ort: "ELW 1", stunden: null, verlauf: [
        [12, "wartung", "", "Helfer C", { ergebnis: "ok" }],
        [120, P.dguv, "Elektroprüfung (DGUV V3)", "Elektrofachbetrieb"],
      ] },
  ];

  // Der Plan steht schon länger, sonst zählte jeder Schritt erst ab heute.
  planSpeichern(db, computer, planAusVorlage("computer"), null, { jetzt, heute: tag(-400) });
  db.transaction((tx) => {
    // IDA-369: IT bekommt einen Kurzcheck vor und Schritte nach dem Einsatz.
    const letzte = tx.select({ id: checkpunkt.id }).from(checkpunkt).where(eq(checkpunkt.artId, A.it)).all().length;
    tx.insert(checkpunkt).values(([
      ["Startet und ist geladen", "einsatz"], ["Netzteil und Tasche dabei", "einsatz"], ["Alles wieder da", "rueckkehr"], ["Akku geladen", "rueckkehr"],
    ] as const).map(([text, anlass], i) => ({ id: neueId(), artId: A.it, text, anlass, position: letzte + i }))).run();

    for (const g of geraete) {
      const id = neueId();
      tx.insert(geraet).values({
        id, gruppeId: g.gruppe, artId: g.art, name: g.name, hersteller: g.hersteller, typ: g.typ, seriennr: g.seriennr, hiorgId: g.hiorgId ?? "",
        ortArt: g.ortArt, ort: g.ort, stunden: g.stunden, hinweise: g.hinweise ?? "", kurz: neueAdresse(tx, g.name), aktiv: true, angelegtAm: jetzt, aktualisiertAm: jetzt,
      }).run();
      const plan = tx.select().from(checkpunkt).where(eq(checkpunkt.artId, g.art)).orderBy(checkpunkt.position).all();
      for (const [vor, was, titel, wer, rest = {}] of g.verlauf) {
        const pruefung = was === "wartung" || was === "einsatz" || was === "rueckkehr";
        const schritte = !pruefung ? [] : plan.filter((s) => (was === "wartung" ? !s.anlass && (s.monate ?? 0) <= (rest.bis ?? Infinity) : s.anlass === was));
        const eintragId = neueId();
        tx.insert(eintrag).values({
          id: eintragId, geraetId: id, typ: pruefung ? "pruefung" : "erledigt", pruefartId: pruefung ? null : was,
          titel: !pruefung ? titel : was === "wartung" ? `Wartung: ${umfang(schritte)}` : ANLASS_NAME[was as Anlass], am: tag(-vor),
          stunden: rest.stunden ?? null, wer, notiz: rest.notiz ?? "", ergebnis: rest.ergebnis ?? null,
          antworten: pruefung ? JSON.stringify(schritte.map((p, i) => ({ text: p.text, ok: rest.ergebnis === "ok" || i > 0 }))) : null,
          maengel: rest.maengel ?? 0, angelegtAm: jetzt - vor * 86_400_000,
        }).run();
        if (schritte.length) tx.insert(eintragSchritt).values(schritte.map((s) => ({ eintragId, checkpunktId: s.id }))).run();
      }
      for (const [vor, anlass] of g.anlaesse ?? []) {
        tx.insert(eintrag).values({
          id: neueId(), geraetId: id, typ: anlass, titel: ANLASS_TITEL[anlass], am: tag(-vor), wer: "Helfer C",
          // Eingesetzt vor dem Kurzcheck desselben Tages.
          angelegtAm: jetzt - vor * 86_400_000 - (anlass === "einsatz" ? 3_600_000 : 0),
        }).run();
      }
      for (const a of g.abweichungen ?? []) {
        tx.insert(geraetPruefart).values({ geraetId: id, pruefartId: a.pruefart, an: a.an, monate: a.monate ?? null, stunden: null }).run();
      }
      for (const m of g.maengel ?? []) {
        const am = jetzt - m.vorTagen * 86_400_000;
        // Schon „gepusht“: Demodaten sollen keinen Sofort-Push auslösen.
        tx.insert(mangel).values({ id: neueId(), geraetId: id, text: m.text, foto: false, einsatzbereit: m.einsatzbereit, gemeldetAm: am, gemeldetVon: "Helfer A", gepushtAm: am }).run();
      }
    }
  });
  return [`wartung: ${geraete.length} Geräte mit Verlauf und 2 offenen Mängeln angelegt`, ...kisten];
}

function tagRechner(jetzt: number) {
  const heute = tagInZone(jetzt);
  return (n: number) => {
    const [j, m, t] = heute.split("-").map(Number);
    return new Date(Date.UTC(j, m - 1, t + n)).toISOString().slice(0, 10);
  };
}

/**
 * Zwei Materialkisten der I&K mit Inhaltsliste (IDA-335), eine davon mit einer fehlenden Position. Eigener
 * Schritt, damit auch eine Datenbank von vor den Kisten sie bekommt; gibt es schon eine Kiste, bleibt alles.
 */
function seedKisten(db: WartungDb, jetzt: number): string[] {
  if (db.select({ id: geraet.id }).from(geraet).where(eq(geraet.artId, START.art.kiste)).limit(1).get()) return [];
  const tag = tagRechner(jetzt);
  type Position = [text: string, soll: number, bemerkung?: string];
  const kisten: { name: string; ortArt: "lager" | "fahrzeug"; ort: string; inhalt: Position[]; vorTagen: number; fehlt?: { index: number; notiz: string } }[] = [
    { name: "I&K-Kiste 1 – Kabel", ortArt: "lager", ort: "Lager I&K, Regal 1", vorTagen: 50, inhalt: [
      ["Netzwerkkabel 5 m", 6, "Cat 6, grau"], ["Netzwerkkabel 20 m", 2], ["HDMI-Kabel 2 m", 3], ["USB-C-Ladekabel", 4],
      ["Steckdosenleiste 5-fach", 3], ["Kabeltrommel 25 m", 1],
    ] },
    { name: "I&K-Kiste 2 – Adapter", ortArt: "fahrzeug", ort: "ELW 1", vorTagen: 10, fehlt: { index: 1, notiz: "nur einer da" }, inhalt: [
      ["HDMI-auf-VGA-Adapter", 2], ["USB-C-Hub", 2], ["Kaltgerätekabel", 4], ["Gewebeband", 2, "schwarz"], ["Kabelbinder", 1, "Beutel mit 100 Stück"],
    ] },
  ];
  db.transaction((tx) => {
    const zaehlen = tx.select({ id: checkpunkt.id }).from(checkpunkt).where(eq(checkpunkt.artId, START.art.kiste)).all();
    for (const k of kisten) {
      const id = neueId();
      tx.insert(geraet).values({
        id, gruppeId: START.gruppe.iuk, artId: START.art.kiste, name: k.name, ortArt: k.ortArt, ort: k.ort,
        kurz: neueAdresse(tx, k.name), stunden: null, aktiv: true, angelegtAm: jetzt, aktualisiertAm: jetzt,
      }).run();
      const inhaltIds = k.inhalt.map(([text, soll, bemerkung = ""], position) => {
        const inhaltId = neueId();
        tx.insert(inhalt).values({ id: inhaltId, geraetId: id, text, soll, bemerkung, position }).run();
        return inhaltId;
      });
      const am = jetzt - k.vorTagen * 86_400_000;
      const eintragId = neueId();
      tx.insert(eintrag).values({
        id: eintragId, geraetId: id, typ: "pruefung", titel: "Durchzählen", am: tag(-k.vorTagen),
        wer: "Helfer C", ergebnis: k.fehlt ? "mangel" : "ok", maengel: k.fehlt ? 1 : 0, angelegtAm: am,
        antworten: JSON.stringify(k.inhalt.map(([text, soll], i) => ({ text: `${soll} × ${text}`, ok: i !== k.fehlt?.index }))),
      }).run();
      tx.insert(eintragSchritt).values(zaehlen.map((s) => ({ eintragId, checkpunktId: s.id }))).run();
      if (k.fehlt) {
        const [text, soll] = k.inhalt[k.fehlt.index];
        tx.insert(mangel).values({
          id: neueId(), geraetId: id, text: `Fehlt: ${text} (Soll ${soll}) – ${k.fehlt.notiz}`, foto: false, einsatzbereit: true,
          gemeldetAm: am, gemeldetVon: "Helfer C", gepushtAm: am, fehlt: true, inhaltId: inhaltIds[k.fehlt.index],
        }).run();
      }
    }
  });
  return [`wartung: ${kisten.length} Materialkisten mit Inhaltsliste angelegt`];
}
