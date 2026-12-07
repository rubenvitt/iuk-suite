// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, click, clickElement, fill, exists } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckGeraet } from "./CheckFlow";

/**
 * IDA-449 — der Schritt „Fahrzeug" (WOLKE) als letzter Schritt des Checks. Die Einheit hat hier nur
 * Geräte, damit der Weg kurz bleibt: Geräte → Fahrzeug.
 */
const FZ = { id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const AED: CheckGeraet = { id: "g-aed", typ: "medizin", name: "AED" };
const EH: CheckGeraet = { id: "g-eh", typ: "objekt", name: "KFZ-Verbandkasten" };
const WERT = {
  checkId: "c1", nachgefuellt: 0, nachfuellBestaetigt: 0, inBox: 0, offen: 0, geraeteAuffaellig: 0,
  flaschenAuffaellig: 0, flaschenNichtBewertbar: 0, verfallAuffaellig: 0, plombenOffen: 0, plombenGesetzt: 0,
  geraeteGemeldet: 0,
};

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  abschluss.mockReset();
  abschluss.mockResolvedValue({ ok: true, wert: WERT });
});
afterEach(async () => { await unmount(); });

const flow = (p: {
  geraete?: CheckGeraet[]; pruefung?: { art: "fahrzeug" | "anhaenger"; kmAkte: number | null } | null;
  einheitenart?: "fahrzeug" | "tasche";
} = {}) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="kurz"
    fahrzeug={{ ...FZ, einheitenart: p.einheitenart ?? "fahrzeug" }}
    soll={[]}
    stichprobe={null}
    versiegelt={{}}
    plomben={[]}
    geraete={p.geraete ?? [AED]}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
    fahrzeugPruefung={p.pruefung === undefined ? { art: "fahrzeug", kmAkte: 84_000 } : p.pruefung}
  />,
);

const punkt = (p: string) => `[data-rolle='fahrzeug-punkt'][data-punkt='${p}']`;
const antworte = async (p: string, a: string) => click(`${punkt(p)} [data-antwort='${a}']`);
const alleOk = async (art: "fahrzeug" | "anhaenger" = "fahrzeug") => {
  for (const p of art === "anhaenger" ? ["licht", "kupplung", "reifen"] : ["wasser", "oel", "licht", "elektrik", "erstehilfe", "reifen"]) {
    await antworte(p, "ok");
  }
  if (art === "fahrzeug") await click(`${punkt("kraftstoff")} [data-stufe='voll']`);
};
const geraeteOk = async () => {
  for (const g of queryAll("[data-rolle='geraet']")) {
    await clickElement(g.querySelector<HTMLElement>("[data-rolle='geraet-zustand']")!);
  }
};

describe("Schritt „Fahrzeug“ (IDA-449)", () => {
  it("steht als letzter Schritt, auch im Kurzcheck", async () => {
    await flow();
    expect(queryAll("[data-rolle='schritt']").map((s) => s.textContent)).toEqual(["1 Geräte", "2 Fahrzeug"]);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Danach: Fahrzeug");
    await geraeteOk();
    await click("[data-rolle='weiter']");
    expect(query("[data-rolle='check-einheit']").textContent).toContain("Fahrzeug");
    expect(queryAll("[data-rolle='fahrzeug-punkt']").map((z) => z.getAttribute("data-punkt")))
      .toEqual(["wasser", "oel", "licht", "kraftstoff", "elektrik", "erstehilfe", "reifen"]);
  });

  it("eine Tasche hat den Schritt nicht", async () => {
    await flow({ pruefung: null, einheitenart: "tasche" });
    expect(queryAll("[data-rolle='schritt']").map((s) => s.textContent)).toEqual(["1 Geräte"]);
  });

  it("keine Vorbelegung: ohne jede Antwort und Kilometerstand geht der Check nicht zu Ende", async () => {
    await flow();
    await geraeteOk();
    await click("[data-rolle='weiter']");
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 8 offen");
    expect(query<HTMLButtonElement>("[data-rolle='abschliessen']").disabled).toBe(true);
    await alleOk();
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 offen");
    await fill("[data-rolle='fahrzeug-km']", "84.210");
    expect(query<HTMLButtonElement>("[data-rolle='abschliessen']").disabled).toBe(false);
  });

  it("sendet jeden Punkt, die Tankstufe, die Bemerkung beim Mangel und den Kilometerstand", async () => {
    await flow();
    await geraeteOk();
    await click("[data-rolle='weiter']");
    await alleOk();
    await antworte("oel", "nachgefuellt");
    await antworte("licht", "mangel");
    await fill("[data-rolle='fahrzeug-bemerkung']", "Blinker hinten links");
    await click(`${punkt("kraftstoff")} [data-stufe='halb']`);
    expect(query(punkt("kraftstoff")).textContent).toContain("bald tanken");
    await fill("[data-rolle='fahrzeug-km']", "84210");
    await click("[data-rolle='abschliessen']");
    expect(abschluss).toHaveBeenCalledTimes(1);
    expect(abschluss.mock.calls[0][0].fahrzeugPruefung).toEqual({
      punkte: [
        { punkt: "wasser", antwort: "ok" },
        { punkt: "oel", antwort: "nachgefuellt" },
        { punkt: "licht", antwort: "mangel", bemerkung: "Blinker hinten links" },
        { punkt: "kraftstoff", stufe: "halb" },
        { punkt: "elektrik", antwort: "ok" },
        { punkt: "erstehilfe", antwort: "ok" },
        { punkt: "reifen", antwort: "ok" },
      ],
      km: 84_210,
    });
  });

  it("„nachgefüllt“ nur, wo es das gibt", async () => {
    await flow();
    await geraeteOk();
    await click("[data-rolle='weiter']");
    expect(exists(`${punkt("oel")} [data-antwort='nachgefuellt']`)).toBe(true);
    expect(query(`${punkt("reifen")} [data-antwort='nachgefuellt']`).textContent).toBe("Luft aufgefüllt");
    expect(exists(`${punkt("licht")} [data-antwort='nachgefuellt']`)).toBe(false);
    expect(exists(`${punkt("elektrik")} [data-antwort='nachgefuellt']`)).toBe(false);
  });

  it("ein Kilometerstand unter der Akte fragt nach, bis „Stimmt so“", async () => {
    await flow();
    await geraeteOk();
    await click("[data-rolle='weiter']");
    await alleOk();
    await fill("[data-rolle='fahrzeug-km']", "8421");
    expect(query("[data-rolle='fahrzeug-km-nachfrage']").textContent).toContain("weniger als zuletzt erfasst (84.000 km)");
    expect(query<HTMLButtonElement>("[data-rolle='abschliessen']").disabled).toBe(true);
    await click("[data-rolle='fahrzeug-km-stimmt']");
    expect(exists("[data-rolle='fahrzeug-km-nachfrage']")).toBe(false);
    expect(query<HTMLButtonElement>("[data-rolle='abschliessen']").disabled).toBe(false);
  });

  it("Anhänger: Licht, Kupplung, Reifen, kein Kilometerstand", async () => {
    await flow({ pruefung: { art: "anhaenger", kmAkte: null } });
    await geraeteOk();
    await click("[data-rolle='weiter']");
    expect(queryAll("[data-rolle='fahrzeug-punkt']").map((z) => z.getAttribute("data-punkt"))).toEqual(["licht", "kupplung", "reifen"]);
    expect(exists("[data-rolle='fahrzeug-km']")).toBe(false);
    await alleOk("anhaenger");
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].fahrzeugPruefung.km).toBeNull();
  });

  it("ein Erste-Hilfe-Kasten als Gerät steht im Schritt „Fahrzeug“, nicht bei den Geräten", async () => {
    await flow({ geraete: [AED, EH] });
    expect(queryAll("[data-rolle='geraet']").map((g) => g.textContent)).toEqual([expect.stringContaining("AED")]);
    await geraeteOk();
    await click("[data-rolle='weiter']");
    expect(query(punkt("erstehilfe")).textContent).toContain("Warndreieck und Warnwesten");
    expect(query(punkt("erstehilfe")).textContent).not.toContain("Erste-Hilfe-Kasten");
    expect(query("[data-rolle='geraet']").textContent).toContain("KFZ-Verbandkasten");
    await alleOk();
    await fill("[data-rolle='fahrzeug-km']", "90000");
    // Der Kasten ist noch offen.
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 offen");
    await click("[data-rolle='geraet'] [data-rolle='geraet-fehlt']");
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].geraete).toEqual([
      { geraetId: "g-aed", vorhanden: true, zustand: "In Ordnung" },
      { geraetId: "g-eh", vorhanden: false },
    ]);
  });

  it("der Fertig-Schirm nennt Nachgefülltes, Tank, Mängel und wohin der Kilometerstand ging", async () => {
    abschluss.mockResolvedValue({
      ok: true,
      wert: { ...WERT, fahrzeug: { maengel: 1, nachgefuellt: ["Öl nachgefüllt"], tankGelb: true, km: 84_210, kmAkte: "uebernommen" } },
    });
    await flow();
    await geraeteOk();
    await click("[data-rolle='weiter']");
    await alleOk();
    await fill("[data-rolle='fahrzeug-km']", "84210");
    await click("[data-rolle='abschliessen']");
    const text = query("[data-rolle='check-ergebnis']").textContent;
    expect(text).toContain("Öl nachgefüllt");
    expect(text).toContain("Tank halb voll");
    expect(text).toContain("1 Mangel am Fahrzeug");
    expect(text).not.toContain("Alles in Ordnung");
    expect(query("[data-rolle='fahrzeug-km-ergebnis']").textContent).toBe("Kilometerstand 84.210 km steht jetzt in der Fahrzeugakte.");
  });
});
