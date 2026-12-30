/**
 * FERTIGE WARTUNGSPLÄNE (IDA-520). Aus einer Vorlage entsteht ein eigener Plan, der danach nichts mehr mit ihr zu tun
 * hat. Einen Speicher für eigene Vorlagen gibt es nicht: jeder eigene Plan lässt sich kopieren.
 *
 * Intervalle der Elektroprüfung nach DGUV Vorschrift 3 sind Richtwerte und im Plan änderbar. Kein `"use client"` (Falle 6).
 */
import type { Icons8Name } from "@/core/ikonen/katalog";
import type { Anlass } from "./fristen";
import type { Fremd } from "./pruefplan";

export interface VorlageSchritt { text: string; hinweis: string; monate: number | null; stunden: number | null; anlass: Anlass | null }
export interface VorlagePruefung { name: string; wer: Fremd; monate: number }
export interface Vorlage {
  id: string;
  bereich: string;
  name: string;
  ikone: Icons8Name;
  stundenPflicht: boolean;
  kiste: boolean;
  schritte: VorlageSchritt[];
  pruefungen: VorlagePruefung[];
}

type S = string | [text: string, hinweis: string];
const alle = (monate: number, ...l: S[]): VorlageSchritt[] =>
  l.map((s) => ({ text: typeof s === "string" ? s : s[0], hinweis: typeof s === "string" ? "" : s[1], monate, stunden: null, anlass: null }));

const DGUV: VorlagePruefung = { name: "Elektroprüfung (DGUV V3)", wer: "elektrofachkraft", monate: 12 };
const FACHFIRMA: VorlagePruefung = { name: "Wartung", wer: "fachfirma", monate: 12 };

const COMPUTER = [
  ...alle(3, ["Windows-Updates", "So lange suchen, bis nichts mehr ansteht. Danach neu starten."], "Fireboard aktualisieren", "LARDIS aktualisieren",
    ["Anmeldung und Netz", "Mit dem Einsatzkonto anmelden, Internet und Drucker prüfen."], ["Alte Einsatzdateien entfernen", "Downloads, Desktop, Papierkorb."]),
  ...alle(6, ["Virenschutz und Verschlüsselung", "Schutz aktiv, Laufwerk verschlüsselt."], ["Kabel und Lüftung", "Stecker fest, Lüftung frei von Staub."]),
  ...alle(12, ["Konten und Zugänge", "Wer hat noch Zugriff? Alte Konten entfernen."], ["Betriebssystem noch unterstützt", "Ende der Sicherheitsupdates nachsehen."]),
];

export const BEREICHE = ["Computer und Software", "Technik ohne Computer", "Strom und Wärme", "Medizinprodukte", "Brandschutz und Sonstiges"] as const;
const [PC, TECHNIK, STROM, MEDIZIN, SONST] = BEREICHE;

const V = (id: string, bereich: string, name: string, ikone: Icons8Name, schritte: VorlageSchritt[], pruefungen: VorlagePruefung[] = [], rest: Partial<Vorlage> = {}): Vorlage =>
  ({ id, bereich, name, ikone, stundenPflicht: false, kiste: false, schritte, pruefungen, ...rest });

export const VORLAGEN: readonly Vorlage[] = [
  V("computer", PC, "Computer", "computer", COMPUTER, [DGUV]),
  V("laptop", PC, "Laptop", "monitor", [...COMPUTER, ...alle(3, "Netzteil und Tasche vollständig"),
    ...alle(6, ["Akkulaufzeit", "Ohne Netzteil starten, nach 30 Minuten Ladestand ablesen."])], [DGUV]),
  V("tablet", PC, "Tablet und Telefon", "phone", [...alle(3, "System-Updates", "Apps aktualisieren", ["Akku und Ladekabel", "Keine Wölbung, lädt zuverlässig."]),
    ...alle(12, "Konten und Zugänge")]),
  V("drohne", PC, "Drohne", "drone", [...alle(3, "Sichtprüfung Gehäuse und Propeller", "Akkus ohne Schaden oder Wölbung", "Fernsteuerungen und Kamera",
    "Updates für Drohne und Fernsteuerung", "Kontrollflug"), ...alle(12, "Verschleißteile nach Handbuch")]),
  V("netzwerk", TECHNIK, "Netzwerktechnik", "server", [...alle(6, "Sichtprüfung", "Startet ohne Fehler-LED", "Firmware aktuell"),
    ...alle(12, "Konfiguration gesichert", "Port-Stichprobe", "Inhalt vollständig")], [DGUV]),
  V("drucker", TECHNIK, "Drucker", "print", [...alle(3, "Testseite vom Einsatzrechner", "Papier und Toner"), ...alle(12, "Reinigen und Firmware")], [DGUV]),
  V("richtfunk", TECHNIK, "Richtfunk und WLAN", "walkie-talkie", alle(12, "Sichtprüfung", "Verbindungstest", "Firmware aktuell", "Zubehör vollständig")),
  V("stromerzeuger", STROM, "Stromerzeuger", "engine", [...alle(6, "Sichtprüfung und Zubehör", "Öl, Kraftstoff, Kühlung", "Starterbatterie", "Not-Aus und FI",
    "Probelauf unter Last"), ...alle(12, "Reservekanister erneuern")], [FACHFIRMA, DGUV], { stundenPflicht: true }),
  V("zeltheizung", STROM, "Zeltheizung", "fire", alle(6, "Sichtprüfung", "CO-Warner testen", "Probelauf im Heizbetrieb", "Nachkühlen und verstauen"), [FACHFIRMA, DGUV]),
  V("powerstation", STROM, "Powerstation", "charging-battery", alle(3, "Sichtprüfung", "Ladestand", "Kurz unter Last", "Ladegerät und Kabel"), [DGUV]),
  V("mtk", MEDIZIN, "Medizinprodukt mit MTK", "heart-pulse", [], [{ name: "Messtechnische Kontrolle (MTK)", wer: "fachfirma", monate: 24 }]),
  V("stk", MEDIZIN, "Medizinprodukt mit STK", "heart-pulse", [], [{ name: "Sicherheitstechnische Kontrolle (STK)", wer: "fachfirma", monate: 24 }]),
  V("feuerloescher", SONST, "Feuerlöscher", "fire", alle(12, ["Sichtprüfung", "Plombe, Druckanzeige, Schlauch, Prüfplakette."]),
    [{ name: "Prüfung nach DIN 14406-4", wer: "fachfirma", monate: 24 }]),
  V("trinkwasserschlauch", SONST, "Trinkwasserschlauch", "water", alle(6, "Sichtprüfung", "Desinfizieren", "Spülen", "Trocken verschließen")),
  V("materialkiste", SONST, "Materialkiste", "package", alle(3, "Durchzählen"), [], { kiste: true }),
];
