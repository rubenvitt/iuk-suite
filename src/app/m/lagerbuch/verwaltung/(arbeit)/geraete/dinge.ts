import type { DingZeile } from "./DingListe";
import { fmtVerfall, o2VerfallText } from "../../../_lib/format";
import type { BzGeraetZeile } from "../../../_lib/lesepfade/bz";
import type { GeraetZeile } from "../../../_lib/lesepfade/geraete";
import type { O2FlascheZeile } from "../../../_lib/lesepfade/o2";
import type { StandortAngabe } from "../../../_lib/konstanten";
import { UNBESTAETIGT } from "../../../_lib/wartungsgeraete";
import { fmtTs } from "../../../_lib/zeit";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { faelligText } from "../bz/bzAnzeige";

/**
 * IDA-538 — Geräte, Flaschen und BZ-Geräte als dieselbe Zeile: was es ist, wo es liegt, was ansteht.
 * Reine Aufbereitung ohne `"use client"`, damit die Seiten sie auf dem Server rechnen (Falle 6).
 */
function ort(standort: StandortAngabe, fach: string | null | undefined, aktiv: boolean) {
  const imLager = standort.typ === "lager";
  const fachName = fach?.trim() || null;
  return {
    wo: [standort.name, imLager ? fachName : fachName ?? "ohne Fach", aktiv ? null : "außer Dienst"].filter(Boolean).join(", "),
    imLager, ohneFach: !imLager && !fachName,
  };
}

/** `offen`: Geräte, die die Gerätewartung noch bestätigen muss (IDA-559). */
export function geraetDinge(zeilen: GeraetZeile[], offen?: ReadonlySet<string>): DingZeile[] {
  return zeilen.map((z) => ({
    id: z.id, name: z.name, nummer: z.barcode, hiorgId: z.hiorgId, aktiv: z.aktiv, href: verwaltungDetailPfad("geraete", z.id),
    ...ort(z.lagerortStandort, z.fachLabel, z.aktiv),
    faellig: !z.faelligkeit.keinDatum && z.faelligkeit.ampel !== "gruen", rot: !z.faelligkeit.keinDatum && z.faelligkeit.ampel === "rot",
    rang: z.faelligkeit.tageBisFaellig ?? 99_999, termin: z.chip?.text ?? null, hinweis: offen?.has(z.id) ? UNBESTAETIGT : null,
  }));
}

export function o2Dinge(zeilen: O2FlascheZeile[], offen?: ReadonlySet<string>): DingZeile[] {
  return zeilen.map((z) => {
    const wechseln = z.status?.wechseln === true;
    const abgelaufen = z.verfallStatus?.abgelaufen === true;
    const bald = z.verfallStatus?.ampel === "gelb";
    return {
      id: z.id, name: z.name, nummer: z.groesseLiter === null ? null : `${z.groesseLiter} l`, aktiv: z.aktiv,
      href: verwaltungDetailPfad("sauerstoff", z.id), ...ort(z.lagerortStandort, z.fachLabel, z.aktiv),
      faellig: wechseln || abgelaufen || bald, rot: abgelaufen, rang: z.status?.prozent ?? -1,
      termin: z.verfall === null || z.verfallStatus === null ? "ohne Verfall" : z.verfallStatus.ampel === "gruen" ? `bis ${fmtVerfall(z.verfall)}` : o2VerfallText(z.verfallStatus, z.verfall),
      hinweis: offen?.has(z.id) ? UNBESTAETIGT : null,
      druck: { bar: z.letzterDruck, prozent: z.status?.prozent ?? 0, wechseln, abBar: z.status?.wechselAbBar ?? null },
    };
  });
}

export function bzDinge(zeilen: BzGeraetZeile[], offen?: ReadonlySet<string>): DingZeile[] {
  return zeilen.map((z) => ({
    id: z.id, name: z.name, nummer: z.barcode, hiorgId: z.hiorgId, aktiv: z.aktiv, href: verwaltungDetailPfad("bz", z.id),
    ...ort(z.lagerortStandort, z.fachLabel, z.aktiv),
    faellig: z.faelligkeit.ampel !== "gruen", rot: z.faelligkeit.ampel === "rot",
    rang: z.faelligkeit.tageBisFaellig ?? -99_999, termin: faelligText(z.faelligkeit),
    zuletzt: z.letzteKontrolle === null ? null : `zuletzt ${fmtTs(z.letzteKontrolle)} ${z.letztesBestanden ? "bestanden" : "nicht bestanden"}`,
    hinweis: [z.beachtung.hinweis ?? z.letzteBemerkung, offen?.has(z.id) ? UNBESTAETIGT : null].filter(Boolean).join(", ") || null,
    kontrolle: verwaltungDetailPfad("bz", z.id, "kontrolle"),
  }));
}
