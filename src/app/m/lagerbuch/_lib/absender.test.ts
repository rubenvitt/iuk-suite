import { describe, it, expect } from "vitest";
import { absenderAus } from "./absender";

const kopf = (h: Record<string, string>) => new Headers(h);

describe("absenderAus", () => {
  it("nimmt cf-connecting-ip und traegt den cf:-Praefix", () => {
    expect(absenderAus(kopf({ "cf-connecting-ip": "203.0.113.7" }))).toBe("cf:203.0.113.7");
  });

  it("liest x-forwarded-for in KEINER Richtung — weder erster noch letzter Eintrag", () => {
    /**
     * DIE ZEILE, WEGEN DER ES DIESE DATEI GIBT. Sie ersetzt
     * `lagerbuch/src/lib/auth/rateLimit.test.ts:33-38`.
     *
     * Der Suite-Container war direkt erreichbar (Betreiber, 03.08.2026). Wer ihn
     * direkt erreicht, setzt den Header VOLLSTAENDIG selbst — den ersten Eintrag
     * zu nehmen (`clientIpAus` bis 2026-08-21) oder den letzten
     * (lagerbuch/rateLimit.ts:29-35) macht dabei keinen Unterschied: beide
     * ergeben einen FRISCHEN Eimer je Versuch.
     *
     * Die Mutation, die ohne diesen Test gruen bliebe: „x-forwarded-for als
     * Rueckfall einbauen". Sie sieht wie eine Verbesserung aus und ist der ganze
     * Fehler.
     */
    expect(absenderAus(kopf({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" }))).toBe("direkt");
    expect(absenderAus(kopf({ "x-forwarded-for": "198.51.100.1" }))).toBe("direkt");
  });

  it("liest x-forwarded-for auch NEBEN cf-connecting-ip nicht mit", () => {
    // Kein zusammengesetzter Schluessel, keine Verkettung: der Wert traegt genau
    // eine Herkunft, sonst rotiert ein Angreifer die zweite Haelfte.
    expect(absenderAus(kopf({
      "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1",
    }))).toBe("cf:203.0.113.7");
  });

  it("faellt ohne beide Koepfe auf EINEN konstanten Sammelschluessel", () => {
    // Der sichere Ausfallmodus: alle kopflosen Aufrufer teilen sich EINEN Eimer.
    // Er kann nur zu STRENG sein, nie zu lasch — und es
    // buchen nur Fehlversuche; ein bekanntes Geraet zaehlt getrennt (§3.5.3a).
    expect(absenderAus(kopf({}))).toBe("direkt");
    expect(absenderAus(kopf({ "cf-connecting-ip": "" }))).toBe("direkt");
    expect(absenderAus(kopf({ "cf-connecting-ip": "   " }))).toBe("direkt");
  });

  it("was keine IP-Adresse ist, bekommt keinen eigenen Eimer", () => {
    // Seit IDA-510: ein erfundener Wert faellt in den Sammel-Eimer. Ein eigener
    // Eimer je erfundenem Wert waere genau die Umgehung.
    for (const wert of ["direkt", "modul:minute", "irgendwas-1", "irgendwas-2"]) {
      expect(absenderAus(kopf({ "cf-connecting-ip": wert }))).toBe("direkt");
    }
  });

  it("zaehlt IPv6 je Netz und IPv4-gemappt wie IPv4", () => {
    expect(absenderAus(kopf({ "cf-connecting-ip": "2001:db8:1:200::1" }))).toBe("cf:2001:db8:1:200::");
    expect(absenderAus(kopf({ "cf-connecting-ip": "2001:db8:1:2ff:9::7" }))).toBe("cf:2001:db8:1:200::");
    expect(absenderAus(kopf({ "cf-connecting-ip": "::ffff:203.0.113.7" }))).toBe("cf:203.0.113.7");
  });

  it("trimmt den Wert, damit ein Leerzeichen keinen zweiten Eimer oeffnet", () => {
    expect(absenderAus(kopf({ "cf-connecting-ip": " 203.0.113.7 " }))).toBe("cf:203.0.113.7");
  });
});
