/**
 * Kleine Bausteine für Einsatzbereitschaft und Meldungen (IDA-490) — ohne `"use client"` und ohne antd,
 * damit die Hallentafel (Server) und die Client-Inseln sie gleich benutzen (Falle 1, Falle 6).
 *
 * Farben: Werkstatt blau, einsatzbereit grün, eingeschränkt und ungeklärt orange, nicht einsatzbereit rot — immer mit Wort.
 * Rot ist hier eine Fachbedeutung auf einem Chip (das Fahrzeug darf nicht raus), keine Datenfläche und keine
 * Aktion (Falle 3).
 */
import Link from "next/link";
import { Statuschip, type Statuston } from "@/core/status/Statuschip";
import { zeitFormat } from "@/core/zeit";
import { ANZEIGE_WORT, einsatzAnzeige, MELDUNG_STATUS_WORT, type EinsatzAnzeige, type EinsatzStand, type MeldungStatus, type OffeneMeldung } from "../../_lib/technik/typen";
import s from "./technik.module.css";

export const EINSATZ_TON: Record<EinsatzAnzeige, Statuston> = {
  einsatzbereit: "ok",
  eingeschraenkt: "warnung",
  ungeklaert: "warnung",
  nicht_einsatzbereit: "fehler",
  werkstatt: "info",
};

export const MELDUNG_TON: Record<MeldungStatus, Statuston> = { offen: "warnung", in_bearbeitung: "info", erledigt: "ok" };

/** Der Chip der Einsatzbereitschaft; mit `mitText` steht der Text (Einsatzbereich, Begründung) im Chip. */
export function EinsatzChip({ einsatz, mitText = false, className }: { einsatz: EinsatzStand; mitText?: boolean; className?: string }) {
  const anzeige = einsatzAnzeige(einsatz);
  const wort = ANZEIGE_WORT[anzeige];
  // In der Werkstatt steht nur das: der Text gehört zum Status darunter.
  const text = anzeige === "werkstatt" ? null : einsatz.text;
  return (
    <Statuschip ton={EINSATZ_TON[anzeige]} className={className} title={text ?? undefined}>
      {mitText && text ? `${wort}: ${text}` : wort}
    </Statuschip>
  );
}

export function MeldungStatusChip({ status, className }: { status: MeldungStatus; className?: string }) {
  return <Statuschip ton={MELDUNG_TON[status]} className={className}>{MELDUNG_STATUS_WORT[status]}</Statuschip>;
}

/**
 * Offene und in Bearbeitung befindliche Meldungen eines Fahrzeugs als orange Stichpunkte (Kurzbeschreibung
 * und Status). Mit `verlinkt` führt jeder Stichpunkt zur Meldung (Tafel, Akte); auf der Hallentafel nicht.
 */
export function MeldungsPunkte({ meldungen, verlinkt = false, className }: { meldungen: readonly OffeneMeldung[]; verlinkt?: boolean; className?: string }) {
  if (meldungen.length === 0) return null;
  return (
    <ul className={`${s.punkte}${className ? ` ${className}` : ""}`} aria-label="Offene Meldungen" data-rolle="meldungen">
      {meldungen.map((m) => {
        const inhalt = <><span className={s.kurz}>{m.kurz}</span><span className={s.punktStatus}> · {MELDUNG_STATUS_WORT[m.status]}</span></>;
        return <li key={m.id}>{verlinkt ? <Link href={`/meldungen/${m.id}`} className={s.punktLink}>{inhalt}</Link> : inhalt}</li>;
      })}
    </ul>
  );
}

/** Angaben mit Punkt dazwischen; eine leere fällt weg (ein Check geht auch ohne Namen, IDA-533). */
export const mitPunkt = (...teile: string[]): string => teile.filter(Boolean).join(" · ");

const zeitpunkt = (mitZeit: boolean): Intl.DateTimeFormatOptions =>
  mitZeit ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", year: "numeric" };

/** Datum (und Uhrzeit) eines ISO-Zeitpunkts in der Suite-Zone. */
export function zeitText(iso: string, mitZeit = true): string {
  // `zeitFormat` je Aufruf, nie auf Modulebene (CLAUDE.md, „Zeitzone“).
  return zeitFormat("de-DE", zeitpunkt(mitZeit)).format(new Date(iso));
}
