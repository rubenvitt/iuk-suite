/**
 * DIE FAHRZEUGE IM MCP-SERVER DER SUITE (IDA-488). Nur lesend: Fahrzeugliste, Akte eines Fahrzeugs und was ansteht.
 * Sehen darf, wer das Modul nutzen darf — dieselbe Grenze wie Liste, Tafel und Akte in der App
 * (`hatFahrzeugeZugang`). Gelesen wird über dieselben Wege wie die Seiten (`ladeAkten`, `auswerten`), nichts wird
 * neu gerechnet.
 *
 * Ohne Personenbezug (Grundregel Ruben 2026-11-06, `docs/runbooks/mcp-inbetriebnahme.md`): Ausgaben nennen nur die
 * Felder unten (Liste der erlaubten Felder). Der Erstimport mit seinem „entschieden von“ bleibt draußen.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DRINGLICHKEITEN } from "@/core/faelligkeiten";
import { alsViewer, antwortFehler, antwortJson, mitRiegel, type McpModul } from "@/app/m/mcp/_lib/modul";
import { getDb } from "../_db/client";
import { ladeAkte, ladeAkten } from "../_lib/akte/daten";
import { heute } from "../_lib/akte/heute";
import { auswerten } from "../_lib/akte/regeln";
import { STUFE_WORT, type AkteDTO, type Auswertung, type PruefStand } from "../_lib/akte/typen";
import { ausAkten, ausFuhrpark } from "../_lib/faelligkeiten";
import { fuhrparkStaende } from "../_lib/technik/fuhrpark";
import { alsPs, naechsterTermin } from "../_lib/export";
import type { FahrzeugDTO } from "../_lib/daten";
import { hatFahrzeugeZugang } from "../_lib/zugang";

const LESEN = { readOnlyHint: true, openWorldHint: false } as const;

function stammOhnePerson(f: FahrzeugDTO) {
  return {
    id: f.id, art: f.art, typ: f.typ, funkrufname: f.funkrufname, funkkenner: f.funkkenner, kennzeichen: f.kennzeichen,
    standort: f.standort, bemerkung: f.bemerkung, imDienst: f.aktiv,
  };
}

function kurz(akte: AkteDTO, stand: Auswertung) {
  const t = akte.technik;
  return {
    ...stammOhnePerson(akte.fahrzeug),
    modell: t.modell, baujahr: t.baujahr, sitze: t.sitze, leistungKw: t.leistungKw, leistungPs: t.leistungKw == null ? null : alsPs(t.leistungKw),
    zggKg: t.zggKg, fuehrerschein: t.fuehrerschein, km: akte.km,
    zustand: STUFE_WORT[stand.stufe], huFaellig: naechsterTermin(stand, "HU"), uvvFaellig: naechsterTermin(stand, "UVV"),
    serviceFaellig: naechsterTermin(stand, "Service"),
  };
}

function pruefStand(s: PruefStand) {
  const p = s.pruefung;
  return {
    art: p.art, name: p.name, abstandMonate: p.monate, abstandKm: p.kmAbstand, zuletzt: p.zuletzt, zuletztKm: p.zuletztKm,
    terminVonHand: p.vonHand, bemerkung: p.bemerkung, zustand: STUFE_WORT[s.stufe], stand: s.text, faelligAm: s.faelligAm,
    faelligBeiKm: s.kmGrenze, kmRest: s.kmRest,
  };
}

export const fahrzeugeMcp: McpModul = {
  key: "fahrzeuge",
  registriere(server: McpServer, person) {
    const viewer = alsViewer(person);
    if (!hatFahrzeugeZugang(viewer.groups)) return;
    /** Riegel beim Aufruf, wie in der App. */
    const mit = (arbeit: () => CallToolResult) => mitRiegel(() => {
      if (!hatFahrzeugeZugang(viewer.groups)) throw new Error("Forbidden");
      return arbeit();
    });

    server.registerTool("fahrzeuge_liste", {
      title: "Fahrzeuge auflisten",
      description: "Die Fahrzeuge und Anhänger der Bereitschaft mit Funkrufname, Funkkenner, Kennzeichen, Typ, Standort, wichtigen technischen Daten und den nächsten Terminen für HU, UVV und Service. zustand ist der schlimmste Stand aus Prüfungen und Reifen.",
      inputSchema: {
        status: z.enum(["im_dienst", "ausser_dienst", "alle"]).optional().describe("Ohne Angabe nur Fahrzeuge im Dienst"),
        suche: z.string().max(80).optional().describe("Teil von Funkrufname, Funkkenner, Kennzeichen, Typ, Standort oder Modell"),
      },
      annotations: LESEN,
    }, ({ status = "im_dienst", suche }) => mit(() => {
      const tag = heute();
      const q = suche?.trim().toLocaleLowerCase("de");
      const zeilen = ladeAkten(getDb(), { mitInaktiven: status !== "im_dienst" })
        .filter((a) => status !== "ausser_dienst" || !a.fahrzeug.aktiv)
        .filter((a) => !q || [a.fahrzeug.funkrufname, a.fahrzeug.funkkenner, a.fahrzeug.kennzeichen, a.fahrzeug.typ, a.fahrzeug.standort, a.technik.modell]
          .some((t) => t?.toLocaleLowerCase("de").includes(q)));
      return antwortJson(zeilen.map((a) => kurz(a, auswerten(a, tag))));
    }));

    server.registerTool("fahrzeuge_akte", {
      title: "Fahrzeugakte ansehen",
      description: "Die Akte eines Fahrzeugs: Stammdaten, Technik (Maße in cm, Gewichte in kg, Leistung in kW), Kilometerstand, Reifensätze mit dem aufgezogenen, und jede Prüfung mit Abstand, letzter Erledigung und Stand.",
      inputSchema: { fahrzeug_id: z.string().min(1).max(100).describe("Kennung des Fahrzeugs (id aus fahrzeuge_liste)") },
      annotations: LESEN,
    }, ({ fahrzeug_id }) => mit(() => {
      const akte = ladeAkte(getDb(), fahrzeug_id);
      if (!akte) return antwortFehler("Dieses Fahrzeug gibt es nicht (mehr).");
      const stand = auswerten(akte, heute());
      const t = akte.technik;
      return antwortJson({
        fahrzeug: stammOhnePerson(akte.fahrzeug),
        technik: {
          modell: t.modell, baujahr: t.baujahr, laengeCm: t.laengeCm, breiteCm: t.breiteCm, hoeheCm: t.hoeheCm, zggKg: t.zggKg, leerKg: t.leerKg,
          staerke: t.staerke ? { fuehrer: t.staerke[0], unterfuehrer: t.staerke[1], mannschaft: t.staerke[2] } : null,
          sitze: t.sitze, tragen: t.tragen, motorArt: t.motorArt, tueren: t.tueren, leistungKw: t.leistungKw,
          leistungPs: t.leistungKw == null ? null : alsPs(t.leistungKw), reifenJeAchse: t.reifenJeAchse, fuehrerschein: t.fuehrerschein,
          besonderheiten: t.besonderheiten,
        },
        km: akte.km, kmAm: akte.kmAm,
        reifen: {
          aufgezogen: akte.aufgezogen,
          saetze: akte.reifensaetze.map((r) => ({ art: r.art, dot: r.dot, lager: r.lager })),
          stand: stand.reifen ? { zustand: STUFE_WORT[stand.reifen.stufe], alterJahre: stand.reifen.alterJahre, alter: stand.reifen.alter.text, saison: stand.reifen.saison.text } : null,
        },
        zustand: STUFE_WORT[stand.stufe],
        pruefungen: stand.pruefungen.map(pruefStand),
      });
    }));

    server.registerTool("fahrzeuge_faellig", {
      title: "Was steht an (Fahrzeuge)",
      description: "Prüfungen (HU, UVV, Service, weitere), Reifen und Fuhrparkchecks der Fahrzeuge im Dienst, die überfällig sind oder in den nächsten 30 Tagen bzw. 1.000 km anstehen, überfällige zuerst.",
      inputSchema: {},
      annotations: LESEN,
    }, () => mit(() => {
      const tag = heute();
      const akten = ladeAkten(getDb());
      const eintraege = [...ausAkten(akten, tag), ...ausFuhrpark(akten, fuhrparkStaende(getDb(), tag), tag)]
        .sort((a, b) => DRINGLICHKEITEN.indexOf(a.dringlichkeit) - DRINGLICHKEITEN.indexOf(b.dringlichkeit) || a.sortierung.localeCompare(b.sortierung))
        // `pfad` ist `/fahrzeug/<id>` (`_lib/faelligkeiten.ts`): die Kennung für fahrzeuge_akte.
        .map((e) => ({ fahrzeugId: e.pfad.replace(/^\/fahrzeug\//, ""), fahrzeug: e.titel, standort: e.wo, art: e.art, zustand: e.zustand, dringlichkeit: e.dringlichkeit, termin: e.sortierung || null }));
      return antwortJson(eintraege);
    }));
  },
};
