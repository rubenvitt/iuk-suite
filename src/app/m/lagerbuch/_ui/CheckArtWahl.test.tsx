// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { mount, query, unmount } from "@/app/m/qr/_lib/test-dom";
import { CheckArtWahl } from "./CheckArtWahl";

/**
 * IDA-447 — die Zeile unter „Kurzcheck“ nennt die Geräte mit ihrer Zahl: sie sagt, dass der Kurzcheck
 * auch dort nur einen Teil nimmt. Die übrigen Sätze (Plomben, Positionen) stehen seit IDA-222 da.
 */
const FZ = { id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" as const };

afterEach(async () => { await unmount(); });

const zeige = (p: {
  positionen?: number; gesamt?: number; geraete?: number; geraeteGesamt?: number; sauerstoff?: boolean;
}) => mount(
  <CheckArtWahl
    fahrzeug={FZ}
    gescannt={undefined}
    kurz={{ positionen: p.positionen ?? 0, plomben: 0, abgedeckt: 0, gesamt: p.gesamt ?? 0, geraete: p.geraete }}
    plombenGesamt={0}
    geraeteGesamt={p.geraeteGesamt}
    sauerstoff={p.sauerstoff}
    letzterCheckText={null}
  />,
);
const kurzText = () => query("[data-rolle='check-art-kurz'] p").textContent;
const vollText = () => query("[data-rolle='check-art-voll'] p").textContent;

describe("CheckArtWahl — Geräte im Kurzcheck (IDA-447)", () => {
  it("nennt „N von M Geräten“, wenn der Kurzcheck nicht alle nimmt", async () => {
    await zeige({ positionen: 3, gesamt: 20, geraete: 5, geraeteGesamt: 9, sauerstoff: true });
    expect(kurzText()).toBe("3 Positionen zählen · 5 von 9 Geräten prüfen · Sauerstoff");
  });

  it("nennt „alle N Geräte“, wenn er alle nimmt — und Sauerstoff nur, wenn es welchen gibt", async () => {
    await zeige({ positionen: 3, gesamt: 20, geraete: 4, geraeteGesamt: 4, sauerstoff: false });
    expect(kurzText()).toBe("3 Positionen zählen · alle 4 Geräte prüfen");
  });

  it("eine Einheit nur mit Geräten: der Vollcheck nennt alle Geräte statt null Positionen", async () => {
    await zeige({ geraete: 5, geraeteGesamt: 6, sauerstoff: false });
    expect(kurzText()).toBe("5 von 6 Geräten prüfen");
    expect(vollText()).toBe("Alle 6 Geräte prüfen");
  });

  it("ohne Gerätezahl (Aufruf von vorher) bleibt der alte Satz", async () => {
    await zeige({ positionen: 2, gesamt: 10 });
    expect(kurzText()).toBe("2 Positionen zählen · Geräte und Sauerstoff");
  });
});
