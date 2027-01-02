import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FristStand, Stufe, Zustand } from "../_lib/fristen";
import type { GeraetZeile } from "../_lib/typen";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../_db/client", () => ({ getDb: () => ({}) }));
vi.mock("../_lib/zugang", () => ({
  requireZugang: async () => ({ rechte: { admin: true, gruppen: ["g1"] } }),
  istVerwalter: () => true,
}));

const stand = (id: string, name: string, stufe: Stufe, rest: Partial<FristStand> = {}): FristStand => ({
  vorlage: { id, name, wer: id === "wartung" ? "intern" : "elektrofachkraft", monate: null, stunden: null, anlass: null },
  letzte: null, faelligAm: "2026-12-01", faelligBeiStunden: null, reststunden: null, stufe, text: "seit 29 Tagen überfällig", schritte: ["s"], umfang: "", ...rest,
});
const geraet = (id: string, ort: string, staende: FristStand[], zustand: Zustand) => ({
  id, name: `Gerät ${id}`, ortArt: "lager", ort, fach: "", ikone: "computer", artEinzahl: "Computer", gruppeName: "IuK", zustand, staende, schritte: [], kiste: false, unterwegs: false, imEinsatz: false,
  naechste: [...staende].sort((a, b) => (a.stufe === "ueberfaellig" ? -1 : b.stufe === "ueberfaellig" ? 1 : 0))[0] ?? null,
}) as unknown as GeraetZeile;

let GERAETE: GeraetZeile[] = [];
let WARTEND: unknown[] = [];
vi.mock("../_lib/lagerbuchLauf", () => ({ wartendeGeraete: () => WARTEND }));
vi.mock("../_actions/verwaltung", () => ({ lagerbuchUebernehmenAction: vi.fn() }));

vi.mock("../_lib/daten", async (orig) => ({
  ...(await orig<typeof import("../_lib/daten")>()),
  ladeGruppen: () => [],
  ladeArten: () => [],
  ladeGeraete: () => GERAETE,
}));

import Uebersicht from "./page";

const html = async () => renderToString(await Uebersicht({ searchParams: Promise.resolve({}) })).replaceAll("<!-- -->", "");
const abschnitt = (h: string, name: string) => new RegExp(`<section[^>]*aria-label="${name}"[\\s\\S]*?</section>`).exec(h)?.[0] ?? "";

/** IDA-520: was ich selbst mache, je Ort, dann was jemand anderes macht, dann was nicht in Ordnung ist. */
describe("Übersicht der Gerätewartung", () => {
  it("ordnet nach Ort und trennt Selbstmachen, Termin vereinbaren und Mängel", async () => {
    GERAETE = [
      geraet("a", "ELW 1", [stand("wartung", "Wartung", "ueberfaellig"), stand("dguv", "Elektroprüfung", "ueberfaellig")], "ok"),
      geraet("b", "Lager 1", [stand("wartung", "Wartung", "bald")], "ok"),
      geraet("c", "Lager 1", [stand("wartung", "Wartung", "ok")], "defekt"),
      geraet("d", "Lager 1", [stand("wartung", "Wartung", "ok")], "ok"),
    ];
    const h = await html();
    expect(h).toContain("2 Geräte sind dran");
    expect(abschnitt(h, "ELW 1")).toContain("Gerät a");
    expect(abschnitt(h, "ELW 1")).toContain("/g/a/pruefung");
    expect(abschnitt(h, "Lager 1")).toContain("Gerät b");
    expect(abschnitt(h, "Lager 1")).not.toContain("Gerät c");
    expect(abschnitt(h, "Termin vereinbaren")).toContain("Elektroprüfung");
    expect(abschnitt(h, "Mit Mangel")).toContain("Gerät c");
    expect(h).not.toContain("Gerät d");
  });

  it("ist nichts dran, sagt es der Titel", async () => {
    GERAETE = [geraet("d", "Lager 1", [stand("wartung", "Wartung", "ok")], "ok")];
    expect(await html()).toContain("Alles gewartet");
  });

  it("IDA-559: was im Lagerbuch auf Bestätigung wartet, steht da, und dann ist nicht „alles gewartet“", async () => {
    WARTEND = [{ id: "lb", name: "Spineboard", medizin: false, mtkFaellig: null, ortArt: "lager", ort: "Lager 1", fach: "", hiorgId: "" }];
    const h = await html();
    expect(h).toContain("1 Gerät aus dem Lagerbuch bestätigen");
    expect(h).toContain("Spineboard");
    expect(h).not.toContain("Alles gewartet");
  });
});
