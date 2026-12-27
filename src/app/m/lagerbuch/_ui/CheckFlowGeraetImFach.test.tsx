// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, click, clickElement } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckGeraet, type CheckPos } from "./CheckFlow";

/**
 * IDA-484 — Geräte mit Fach stehen im Zählschritt in ihrem Fach (Ruben 27.12.2026), wie die
 * BZ-Geräte. Der Schritt „Geräte“ bleibt nur für Geräte ohne Fach.
 */
const FZ = { id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const POS: CheckPos = {
  id: "sp-a", fachLabel: "Fach 1", artikelId: "a", artikelName: "Mullbinde", einheit: "Stk",
  handlagerFach: "A", soll: 2, sollMax: null, fahrzeugBestand: 2, handlagerBestand: 10,
};
const AED: CheckGeraet = { id: "g-aed", typ: "medizin", name: "AED", selbsttest: false, fachLabel: "Fach 1" };
const PUMPE: CheckGeraet = { id: "g-pumpe", typ: "medizin", name: "Spritzenpumpe", fachLabel: "Heck" };
const LAMPE: CheckGeraet = { id: "g-lampe", typ: "objekt", name: "Handlampe", fachLabel: null };
const WERT = {
  checkId: "c1", nachgefuellt: 0, nachfuellBestaetigt: 0, offen: 0, geraeteAuffaellig: 0,
  flaschenAuffaellig: 0, flaschenNichtBewertbar: 0, verfallAuffaellig: 0, plombenOffen: 0, plombenGesetzt: 0,
};

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  abschluss.mockReset();
  abschluss.mockResolvedValue({ ok: true, wert: WERT });
});
afterEach(async () => { await unmount(); });

const flow = (geraete: CheckGeraet[]) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="voll"
    fahrzeug={FZ}
    soll={[POS]}
    stichprobe={null}
    plomben={[]}
    geraete={geraete}
    bz={[]}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

const schritte = () => queryAll("[data-rolle='schritt']").map((s) => s.textContent ?? "");
const inOrdnung = async (name: string) => {
  const zeile = queryAll("[data-rolle='geraet']").find((z) => z.textContent?.includes(name))!;
  await clickElement(zeile.querySelector("[data-rolle='geraet-zustand']")!);
};
const nullZaehlen = async () => {
  for (const el of queryAll("[data-rolle='zaehlliste'] button[aria-label$='verringern']")) await clickElement(el);
};

describe("Geräte im Fach (IDA-484)", () => {
  it("stellt Geräte mit Fach in ihr Fach, ohne Schritt „Geräte“", async () => {
    await flow([AED, PUMPE]);
    expect(schritte().some((t) => t.includes("Geräte"))).toBe(false);
    expect(queryAll("[data-rolle='fach']").map((f) => f.getAttribute("data-fach"))).toEqual(["Fach 1", "Heck"]);
    const aed = queryAll("[data-rolle='geraet']").find((z) => z.textContent?.includes("AED"))!;
    expect(aed.closest("[data-rolle='fach']")?.getAttribute("data-fach")).toBe("Fach 1");
    // Im Fach keine zweite Fach-Angabe.
    expect(aed.querySelector("[data-rolle='fach-angabe']")).toBeNull();
  });

  it("hält das Fach offen, bis das Gerät beantwortet ist, und sendet die Antworten", async () => {
    await flow([AED, PUMPE]);
    await nullZaehlen();
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 1 in diesem Fach");
    await inOrdnung("AED");
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='fach-fertig']"); // → Heck
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 1 in diesem Fach");
    await inOrdnung("Spritzenpumpe");
    expect(query("[data-rolle='fach-gezaehlt']").textContent).toBe("Fach fertig");
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='abschliessen']");
    expect(abschluss).toHaveBeenCalledTimes(1);
    expect(abschluss.mock.calls[0][0].geraete.map((g: { geraetId: string }) => g.geraetId).sort())
      .toEqual(["g-aed", "g-pumpe"]);
  });

  it("Geräte ohne Fach bleiben im Schritt „Geräte“", async () => {
    await flow([AED, LAMPE]);
    expect(schritte().some((t) => t.includes("Geräte"))).toBe(true);
    const imZaehlschritt = queryAll("[data-rolle='geraet']").map((z) => z.textContent ?? "");
    expect(imZaehlschritt.some((t) => t.includes("AED"))).toBe(true);
    expect(imZaehlschritt.some((t) => t.includes("Handlampe"))).toBe(false);
  });
});
