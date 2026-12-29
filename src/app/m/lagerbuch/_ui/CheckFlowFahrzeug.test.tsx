// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, click, clickElement, fill, exists } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckGeraet } from "./CheckFlow";

/**
 * IDA-449/IDA-490 — der frühere Schritt „Fahrzeug". Seit IDA-490 prüft die Fahrzeugverwaltung das
 * Fahrzeug selbst; der Erste-Hilfe-Kasten steht wieder im Schritt „Geräte", mit seinem Ablaufmonat.
 * Die Einheit hat hier nur Geräte, damit der Weg kurz bleibt.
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
  geraete?: CheckGeraet[]; einheitenart?: "fahrzeug" | "tasche";
} = {}) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="kurz"
    fahrzeug={{ ...FZ, einheitenart: p.einheitenart ?? "fahrzeug" }}
    soll={[]}
    stichprobe={null}
    plomben={[]}
    geraete={p.geraete ?? [AED]}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

const geraeteOk = async () => {
  for (const g of queryAll("[data-rolle='geraet']")) {
    await clickElement(g.querySelector<HTMLElement>("[data-rolle='geraet-zustand']")!);
  }
};

describe("ohne Schritt „Fahrzeug“ (IDA-490)", () => {
  it("ein Fahrzeug hat nur noch seine Schritte — der technische Check ist in der Fahrzeugverwaltung", async () => {
    await flow();
    expect(queryAll("[data-rolle='schritt']").map((s) => s.textContent)).toEqual(["1 Geräte"]);
    expect(exists("[data-rolle='fahrzeug-punkt']")).toBe(false);
    await geraeteOk();
    await click("[data-rolle='abschliessen']");
    expect(abschluss).toHaveBeenCalledTimes(1);
    expect(abschluss.mock.calls[0][0].fahrzeugPruefung).toBeUndefined();
  });

  it("der Erste-Hilfe-Kasten steht im Schritt „Geräte“ und meldet wie ein Gerät", async () => {
    await flow({ geraete: [AED, EH] });
    expect(queryAll("[data-rolle='geraet']").map((g) => g.textContent)).toEqual([
      expect.stringContaining("AED"), expect.stringContaining("KFZ-Verbandkasten"),
    ]);
    await clickElement(queryAll("[data-rolle='geraet']")[0].querySelector<HTMLElement>("[data-rolle='geraet-zustand']")!);
    expect(query("[data-rolle='abschlussleiste']").textContent).toContain("Noch 1 von 2 offen");
    await clickElement(queryAll("[data-rolle='geraet']")[1].querySelector<HTMLElement>("[data-rolle='geraet-fehlt']")!);
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].geraete).toEqual([
      { geraetId: "g-aed", vorhanden: true, zustand: "In Ordnung" },
      { geraetId: "g-eh", vorhanden: false },
    ]);
  });

  it("am Anhänger und in der Tasche steht der Kasten ebenso bei den Geräten", async () => {
    await flow({ geraete: [AED, EH], einheitenart: "tasche" });
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
    expect(exists("[data-rolle='geraet-ablauf']")).toBe(true);
  });

  describe("der Erste-Hilfe-Kasten im Schritt „Geräte“", () => {
    const kasten = () => queryAll("[data-rolle='geraet']")[1];
    const tippe = async (rolle: string) => clickElement(kasten().querySelector<HTMLElement>(`[data-rolle='${rolle}']`)!);
    const zumKasten = async (k: CheckGeraet = EH) => {
      await flow({ geraete: [AED, k] });
      await clickElement(queryAll("[data-rolle='geraet']")[0].querySelector<HTMLElement>("[data-rolle='geraet-zustand']")!);
    };
    const fertig = async () => {
      await click("[data-rolle='abschliessen']");
      return abschluss.mock.calls[0][0].geraete[1];
    };

    // IDA-459: ein Fehltipp auf „fehlt“ ist kein Zustand ohne Ausweg.
    it("„fehlt“ geht mit dem zweiten Tipp zurück, und ein Zustand korrigiert es", async () => {
      await zumKasten();
      await tippe("geraet-fehlt");
      expect(kasten().querySelector("[data-rolle='geraet-fehlt']")!.getAttribute("aria-pressed")).toBe("true");
      await tippe("geraet-fehlt");
      expect(kasten().querySelector("[data-rolle='geraet-fehlt']")!.getAttribute("aria-pressed")).toBe("false");
      await tippe("geraet-fehlt");
      await tippe("geraet-zustand");
      expect(await fertig()).toEqual({ geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung" });
    });

    // IDA-461
    it("ohne erfasstes Datum sagt die Zeile das und bietet den Monat an — Pflicht ist er nicht", async () => {
      await zumKasten();
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("kein Datum erfasst");
      expect(query<HTMLInputElement>("[data-rolle='geraet-ablauf'] input").value).toBe("");
      await tippe("geraet-zustand");
      expect(await fertig()).toEqual({ geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung" });
    });

    it("der abgelesene Monat geht mit dem Check an die Verwaltung", async () => {
      await zumKasten();
      await fill("[data-rolle='geraet-ablauf'] input", "2099-05");
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("gültig bis 05/2099");
      await tippe("geraet-zustand");
      expect(await fertig()).toEqual({
        geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung", ablauf: "2099-05",
      });
    });

    it("ein gespeichertes Datum steht schon da und wird nicht noch einmal gesendet", async () => {
      await zumKasten({ ...EH, ablaufdatum: "2099-05-31" });
      expect(query<HTMLInputElement>("[data-rolle='geraet-ablauf'] input").value).toBe("2099-05");
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("gültig bis 05/2099");
      expect(exists("[data-rolle='geraet-ablauf-verwerfen']")).toBe(false);
      await tippe("geraet-zustand");
      expect(await fertig()).toEqual({ geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung" });
    });

    it("ein abgelaufener Kasten steht rot da; ein neuer Monat räumt das aus, „verwerfen“ nimmt ihn zurück", async () => {
      await zumKasten({ ...EH, ablaufdatum: "2020-03-31" });
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("abgelaufen, galt bis 03/2020");
      await fill("[data-rolle='geraet-ablauf'] input", "2099-05");
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("gültig bis 05/2099");
      await click("[data-rolle='geraet-ablauf-verwerfen']");
      expect(query<HTMLInputElement>("[data-rolle='geraet-ablauf'] input").value).toBe("2020-03");
      expect(query("[data-rolle='geraet-ablauf-stand']").textContent).toBe("abgelaufen, galt bis 03/2020");
      await tippe("geraet-zustand");
      expect(await fertig()).toEqual({ geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung" });
    });

    it("ein fehlender Kasten fragt nicht nach dem Datum", async () => {
      await zumKasten();
      expect(exists("[data-rolle='geraet-ablauf']")).toBe(true);
      await tippe("geraet-fehlt");
      expect(exists("[data-rolle='geraet-ablauf']")).toBe(false);
    });

    it("ein Kasten, der als Medizingerät geführt ist, hat kein Ablauffeld", async () => {
      await zumKasten({ ...EH, typ: "medizin" });
      expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
      expect(exists("[data-rolle='geraet-ablauf']")).toBe(false);
    });
  });

  it("der Fertig-Schirm nennt keinen Fahrzeugteil mehr, auch wenn ein alter Server ihn schickt", async () => {
    abschluss.mockResolvedValue({
      ok: true,
      wert: { ...WERT, fahrzeug: { maengel: 1, nachgefuellt: ["Öl nachgefüllt"], tankGelb: true, km: 84_210, kmAkte: "uebernommen" } },
    });
    await flow();
    await geraeteOk();
    await click("[data-rolle='abschliessen']");
    const text = query("[data-rolle='check-ergebnis']").textContent;
    expect(text).not.toContain("Öl nachgefüllt");
    expect(text).toContain("Alles in Ordnung");
    expect(exists("[data-rolle='fahrzeug-km-ergebnis']")).toBe(false);
  });
});
