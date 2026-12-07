// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, exists, click, clickElement } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
const zuCode = vi.fn();
vi.mock("../_actions/check", () => ({
  checkAbschluss: (...a: unknown[]) => abschluss(...a),
  checkGeraetZuCode: (...a: unknown[]) => zuCode(...a),
}));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

/**
 * Die Kamera gibt es in jsdom nicht: der Ersatz ruft `zuBarcode` mit dem Code aus `scanCode` und
 * meldet den Treffer wie der echte Scanner — so läuft die Hülle in `CheckGeraetScan` mit.
 */
let scanCode = "";
vi.mock("./BarcodeScanner", () => ({
  BarcodeScanner: ({ zuBarcode, onTreffer }: {
    zuBarcode: (c: string) => Promise<{ id: string } | null>; onTreffer?: (id: string) => void;
  }) => (
    <button
      type="button"
      data-rolle="scan-ersatz"
      onClick={async () => { const r = await zuBarcode(scanCode); if (r) onTreffer?.(r.id); }}
    >
      Scan
    </button>
  ),
}));

import { CheckFlow, type CheckGeraet } from "./CheckFlow";

/**
 * IDA-447 — der Geräteschritt im Kurzcheck: nur die gezogenen Geräte, je mit Grund, ein Hinweis auf
 * die übrigen, und der freiwillige Scan (eigenes Gerät, eigenes nicht gezogenes, fremdes).
 */
const FZ = { id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const AED: CheckGeraet = { id: "g-aed", typ: "medizin", name: "AED", grund: "Wird jedes Mal geprüft" };
const PUMPE: CheckGeraet = { id: "g-pumpe", typ: "medizin", name: "Absaugpumpe", grund: "Noch nie geprüft" };

const WERT = {
  checkId: "c1", nachgefuellt: 0, nachfuellBestaetigt: 0, offen: 0, geraeteAuffaellig: 0,
  flaschenAuffaellig: 0, flaschenNichtBewertbar: 0, verfallAuffaellig: 0, plombenOffen: 0, plombenGesetzt: 0,
  geraeteGemeldet: 0,
};

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  abschluss.mockReset();
  abschluss.mockResolvedValue({ ok: true, wert: WERT });
  zuCode.mockReset();
});
afterEach(async () => { await unmount(); });

const kurz = (geraeteUebrig = 3) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="kurz"
    fahrzeug={FZ}
    soll={[]}
    stichprobe={{}}
    versiegelt={{}}
    plomben={[]}
    geraete={[AED, PUMPE]}
    geraeteUebrig={geraeteUebrig}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

const zeile = (name: string) => queryAll("[data-rolle='geraet']").find((z) => z.textContent?.includes(name))!;
const allesOk = async () => {
  for (const z of queryAll("[data-rolle='geraet']")) {
    const knopf = [...z.querySelectorAll<HTMLElement>("[data-rolle='geraet-zustand']")]
      .find((b) => b.textContent === "In Ordnung");
    if (knopf && knopf.getAttribute("aria-pressed") !== "true") await clickElement(knopf);
  }
};
const scanne = async (code: string, treffer: unknown) => {
  scanCode = code;
  zuCode.mockResolvedValueOnce({ ok: true, wert: treffer });
  await click("[data-rolle='geraet-scannen']");
  await click("[data-rolle='scan-ersatz']");
};

describe("Kurzcheck — Geräte im Wechsel (IDA-447)", () => {
  it("zeigt nur die gezogenen Geräte, je mit Grund, und sagt, dass der Rest später kommt", async () => {
    await kurz();
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
    expect(queryAll("[data-rolle='geraet-grund']").map((g) => g.textContent))
      .toEqual(["Wird jedes Mal geprüft", "Noch nie geprüft"]);
    expect(query("[data-rolle='geraete-uebrig']").textContent?.replace(/\s+/g, " ").trim())
      .toBe("Heute sind 2 Geräte dran. Die übrigen 3 kommen bei den nächsten Kurzchecks an die Reihe.");
  });

  it("ohne übrige Geräte steht kein Hinweis da", async () => {
    await kurz(0);
    expect(exists("[data-rolle='geraete-uebrig']")).toBe(false);
  });

  it("ein gescanntes gezogenes Gerät bekommt „Nummer passt“ — und sonst ändert sich nichts", async () => {
    await kurz();
    await scanne("SN-AED", { art: "hier", geraet: { id: "g-aed", typ: "medizin", name: "AED", selbsttest: false, fachLabel: null } });
    expect(zuCode).toHaveBeenCalledWith({ fahrzeugId: "fz-1", code: "SN-AED" });
    expect(zeile("AED").textContent).toContain("Nummer passt");
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
    expect(query("[data-rolle='geraet-scan-meldung']").textContent).toBe("Nummer passt: AED.");
    // Der Scanner ist nach dem Treffer zu.
    expect(exists("[data-rolle='geraet-scanner']")).toBe(false);
  });

  it("ein eigenes, heute nicht gezogenes Gerät kommt dazu und will geprüft sein", async () => {
    await kurz();
    await scanne("SN-LAMPE", { art: "hier", geraet: { id: "g-lampe", typ: "objekt", name: "Handlampe 1", selbsttest: false, fachLabel: "Heck" } });
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(3);
    expect(zeile("Handlampe 1").querySelector("[data-rolle='geraet-grund']")?.textContent)
      .toBe("Gescannt, heute nicht dran");
    await allesOk();
    await click("[data-rolle='abschliessen']");
    const gesendet = abschluss.mock.calls[0][0] as { geraete: { geraetId: string }[]; fremdeGeraete?: unknown };
    expect(gesendet.geraete.map((g) => g.geraetId)).toEqual(["g-aed", "g-pumpe", "g-lampe"]);
    expect(gesendet).not.toHaveProperty("fremdeGeraete");
  });

  it("ein Gerät einer anderen Einheit wird ein Hinweis und beim Abschluss gemeldet — nicht umgebucht", async () => {
    await kurz();
    await scanne("SN-FREMD", { art: "fremd", geraet: { id: "g-fremd", name: "corpuls C3", ort: "KTW 2" } });
    const karte = query("[data-rolle='geraet-fremd']");
    expect(karte.textContent).toContain("corpuls C3 gehört zu KTW 2");
    expect(karte.textContent).toContain("umgebucht wird es nicht");
    // In die Prüfliste kommt es nicht.
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
    await allesOk();
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0]).toMatchObject({ fremdeGeraete: [{ geraetId: "g-fremd" }] });
  });

  it("„Nicht melden“ nimmt einen falschen Scan zurück", async () => {
    await kurz();
    await scanne("SN-FREMD", { art: "fremd", geraet: { id: "g-fremd", name: "corpuls C3", ort: "KTW 2" } });
    await click("[data-rolle='geraet-fremd-entfernen']");
    expect(exists("[data-rolle='geraet-fremd']")).toBe(false);
    await allesOk();
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0]).not.toHaveProperty("fremdeGeraete");
  });

  it("ein unbekannter Code ändert nichts an der Liste", async () => {
    await kurz();
    await scanne("SN-NIX", null);
    expect(queryAll("[data-rolle='geraet']")).toHaveLength(2);
    expect(exists("[data-rolle='geraet-fremd']")).toBe(false);
    expect(exists("[data-rolle='geraet-scan-meldung']")).toBe(false);
  });
});
