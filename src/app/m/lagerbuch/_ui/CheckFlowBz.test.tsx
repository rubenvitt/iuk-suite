// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import {
  mount, unmount, query, queryAll, click, clickElement, fill,
} from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckBz, type CheckPlombe, type CheckPos } from "./CheckFlow";

/**
 * IDA-433 — BZ-Geräte stehen im Zählschritt in ihrem Fach und werden nur auf „vorhanden" geprüft.
 */
const FZ = { id: "fz-1", name: "KTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const POS = (id: string, artikelId: string, fachLabel: string): CheckPos => ({
  id, fachLabel, artikelId, artikelName: `Artikel ${artikelId}`, einheit: "Stk",
  handlagerFach: "A", soll: 2, sollMax: null, fahrzeugBestand: 2, handlagerBestand: 10,
});
const SOLL = [POS("sp-a", "a", "Fach 1"), POS("sp-k", "k", "Medizinkoffer")];
const BZ: CheckBz[] = [
  { id: "g1", name: "BZ-Gerät Koffer", fachLabel: "Medizinkoffer" },
  { id: "g2", name: "BZ-Gerät lose", fachLabel: null },
];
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

const flow = (p: {
  art?: "kurz" | "voll"; soll?: CheckPos[]; bz?: CheckBz[];
  stichprobe?: Record<string, string> | null; plomben?: CheckPlombe[]; versiegelt?: Record<string, string[]>;
} = {}) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art={p.art ?? "voll"}
    fahrzeug={FZ}
    soll={p.soll ?? SOLL}
    stichprobe={p.stichprobe ?? null}
    versiegelt={p.versiegelt ?? {}}
    plomben={p.plomben ?? []}
    geraete={[]}
    bz={p.bz ?? BZ}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

const fachVon = (name: string) => {
  const zeile = queryAll("[data-rolle='bz-zeile']").find((z) => z.textContent?.includes(name))!;
  return zeile.closest("[data-rolle='fach']")!.querySelector("[data-rolle='fach-kopf']")!
    .textContent;
};
/** Klappt ein Fach per Kopf auf, wenn es zu ist (IDA-442: je ein Fach offen). */
const fachOeffnen = async (fach: string) => {
  const kopf = query(`[data-rolle='fach'][data-fach='${fach}'] [data-rolle='fach-kopf']`);
  if (kopf.getAttribute("aria-expanded") !== "true") await clickElement(kopf);
};
const nullZaehlen = async () => {
  for (const el of queryAll("[data-rolle='zaehlliste'] button[aria-label$='verringern']")) {
    await clickElement(el);
  }
};

describe("Vollcheck — BZ-Geräte im Fach", () => {
  it("stellt jedes BZ-Gerät in sein Fach, eines ohne Fach unter „Ohne Fach“ zuletzt", async () => {
    await flow();
    const koepfe = queryAll("[data-rolle='fach-kopf']").map((k) => k.textContent ?? "");
    expect(koepfe[koepfe.length - 1]).toContain("Ohne Fach");
    expect(query("[data-rolle='zaehl-stand']").textContent).toContain("Noch 3 von 3 Fächern offen");
    await fachOeffnen("Medizinkoffer");
    expect(queryAll("[data-rolle='bz-zeile']")).toHaveLength(1);
    expect(fachVon("BZ-Gerät Koffer")).toContain("Medizinkoffer");
    await fachOeffnen("Ohne Fach");
    expect(fachVon("BZ-Gerät lose")).toContain("Ohne Fach");
  });

  it("hält das Fach offen, bis jedes BZ-Gerät beantwortet ist, und sendet die Antworten", async () => {
    await flow();
    await nullZaehlen();
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='fach-fertig']"); // → Medizinkoffer
    await nullZaehlen();
    expect(query("[data-rolle='fach-rest']").textContent).toBe("Noch 1 in diesem Fach");
    await click("[aria-label='BZ-Gerät Koffer vorhanden']");
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='fach-fertig']"); // → Ohne Fach
    expect(queryAll("[data-rolle='abschliessen']")).toHaveLength(0);
    await click("[aria-label='BZ-Gerät lose fehlt']");
    // Nur ein Gerät im Fach, nichts aufzudecken: gleich „Fach fertig".
    expect(query("[data-rolle='fach-gezaehlt']").textContent).toBe("Fach fertig");
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='abschliessen']");
    expect(abschluss).toHaveBeenCalledTimes(1);
    expect(abschluss.mock.calls[0][0].bzGeraete).toEqual([
      { bzGeraetId: "g1", vorhanden: true }, { bzGeraetId: "g2", vorhanden: false },
    ]);
  });

  it("ohne Material schließt der Zählschritt den Check direkt ab", async () => {
    await flow({ soll: [], bz: [BZ[0]] });
    expect(queryAll("[data-rolle='schritt']").map((s) => s.textContent)).toHaveLength(1);
    await click("[aria-label='BZ-Gerät Koffer vorhanden']");
    await click("[data-rolle='fach-gezaehlt']");
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].bzGeraete).toEqual([{ bzGeraetId: "g1", vorhanden: true }]);
  });
});

describe("Kurzcheck — BZ-Geräte aus Stichprobe und Plombe", () => {
  const KOFFER: CheckPlombe = { id: "pl-k", bezeichnung: "Medizinkoffer", fachLabel: "Medizinkoffer", erwartet: "1" };

  it("zeigt nur das gezogene BZ-Gerät, mit Grund", async () => {
    await flow({ art: "kurz", stichprobe: { "sp-a": "Zufällig gezogen", "bz:g2": "Noch nie gezählt" } });
    expect(queryAll("[data-rolle='fach']").map((f) => f.getAttribute("data-fach"))).toEqual(["Fach 1", "Ohne Fach"]);
    await fachOeffnen("Ohne Fach");
    expect(queryAll("[data-rolle='bz-zeile']").map((z) => z.textContent))
      .toEqual([expect.stringContaining("BZ-Gerät lose")]);
    expect(query("[data-rolle='bz-zeile'] [data-rolle='stichprobe-grund']").textContent).toBe("Noch nie gezählt");
  });

  it("eine offene Plombe holt das BZ-Gerät in ihrem Fach dazu", async () => {
    await flow({
      art: "kurz", stichprobe: { "sp-a": "Zufällig gezogen" },
      plomben: [KOFFER], versiegelt: { "pl-k": ["sp-k", "bz:g1"] },
    });
    // IDA-441: die Plombe steht im Zählschritt; das Gerät erscheint ohne Schrittwechsel darunter.
    await fachOeffnen("Medizinkoffer");
    await fill("[data-rolle='plombe-nummer']", "9");
    const zeile = query("[data-rolle='bz-zeile']");
    expect(zeile.textContent).toContain("BZ-Gerät Koffer");
    expect(zeile.textContent).toContain("Plombe offen: Medizinkoffer");
  });
});
