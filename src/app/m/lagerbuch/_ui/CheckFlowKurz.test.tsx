// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import {
  mount, unmount, query, queryAll, exists, click, clickElement, fill,
} from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckPlombe, type CheckPos } from "./CheckFlow";

/**
 * IDA-222 — Kurzcheck und Plomben in der Check-Insel. Die Faelle des
 * Vollchecks ohne Plomben stehen in `CheckFlow.test.tsx`.
 */
const FZ = { id: "fz-1", name: "KTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const POS = (id: string, artikelId: string, fachLabel: string): CheckPos => ({
  id, fachLabel, artikelId, artikelName: `Artikel ${artikelId}`, einheit: "Stk",
  handlagerFach: "A", soll: 2, sollMax: null, fahrzeugBestand: 2, handlagerBestand: 10,
});
const SOLL = [
  POS("sp-a", "a", "Fach 1"),
  POS("sp-b", "b", "Fach 1"),
  POS("sp-k1", "k1", "Medizinkoffer"),
  POS("sp-k2", "k2", "Medizinkoffer"),
];
const KOFFER: CheckPlombe = { id: "pl-k", bezeichnung: "Medizinkoffer", fachLabel: "Medizinkoffer", erwartet: "12345" };
const NIE: CheckPlombe = { id: "pl-n", bezeichnung: "Kindertasche", fachLabel: "Medizinkoffer", erwartet: null };

const WERT = {
  checkId: "c1", nachgefuellt: 0, nachfuellBestaetigt: 0, offen: 0, geraeteAuffaellig: 0,
  flaschenAuffaellig: 0, flaschenNichtBewertbar: 0, verfallAuffaellig: 0, plombenOffen: 0, plombenGesetzt: 0,
};

beforeEach(() => {
  // IDA-358: der Check legt seinen Stand auf dem Geraet ab — jeder Fall beginnt leer.
  localStorage.clear();
  vergissFluechtig();
  abschluss.mockReset();
  abschluss.mockResolvedValue({ ok: true, wert: WERT });
});
afterEach(async () => { await unmount(); });

const kurz = (plomben: CheckPlombe[] = [KOFFER, NIE]) => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="kurz"
    fahrzeug={FZ}
    soll={SOLL}
    stichprobe={{ "sp-a": "Seit 30 Tagen nicht gezählt" }}
    plomben={plomben}
    geraete={[]}
    flaschen={[]}
    verfall={{}}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

/** Klappt ein Fach per Kopf auf, wenn es zu ist (IDA-442: je ein Fach offen). */
const fachOeffnen = async (fach: string) => {
  const kopf = query(`[data-rolle='fach'][data-fach='${fach}'] [data-rolle='fach-kopf']`);
  if (kopf.getAttribute("aria-expanded") !== "true") await clickElement(kopf);
};
const faecher = () => queryAll("[data-rolle='fach']").map((f) => f.getAttribute("data-fach")!);

/** Wie viele Positionen der Check zaehlen will — ueber ALLE Faecher, je eins aufgeklappt. */
const gezaehlteIds = async () => {
  let n = 0;
  for (const fach of faecher()) {
    await fachOeffnen(fach);
    n += queryAll("[data-rolle='zaehlliste'] [data-rolle='zaehlzeile']").length;
  }
  return n;
};

/** Im offenen Fach jede offene Zeile mit „−" auf 0. */
const alleNullZaehlen = async () => {
  for (const z of queryAll("[data-rolle='zaehlliste'] [data-rolle='zaehlzeile']")) {
    if (!z.textContent?.includes("nicht gezählt")) continue;
    await clickElement(z.querySelector<HTMLElement>("button[aria-label$='verringern']")!);
  }
};

/** Jedes offene Fach: Zeilen auf 0, „Fach gezählt", „Fach fertig" (IDA-442). */
const allesZaehlen = async () => {
  for (let runde = 0; exists("[data-rolle='zaehl-stand']"); runde++) {
    if (runde > 20) throw new Error("allesZaehlen: ein Fach wird nicht fertig");
    if (!exists("[data-rolle='fach-aktionen']")) await click("[data-rolle='naechste-offene']");
    await alleNullZaehlen();
    if (exists("[data-rolle='fach-gezaehlt']")) await click("[data-rolle='fach-gezaehlt']");
    if (exists("[data-rolle='fach-fertig']")) await click("[data-rolle='fach-fertig']");
  }
};

/** Zaehlt nur das gerade offene Fach durch. */
const allesZaehlenImErsten = async () => {
  await alleNullZaehlen();
  await click("[data-rolle='fach-gezaehlt']");
  await click("[data-rolle='fach-fertig']");
};

/** Die Zeilen eines Fachs im Zählschritt, nach ihrem Kopf gefunden. */
const fachZeilen = (fach: string) => {
  const kopf = queryAll("[data-rolle='fach-kopf']").find((k) => k.textContent?.startsWith(fach));
  return kopf ? [...kopf.parentElement!.querySelectorAll("[data-rolle='plombe'], [data-rolle='zaehlzeile'], [data-rolle='bz-zeile']")] : [];
};

describe("Kurzcheck — die Plombe ist die erste Zeile ihres Fachs (IDA-441)", () => {
  it("hat keinen eigenen Plombenschritt und hält „Abschließen“ zurück, bis jede erfasst ist", async () => {
    await kurz();
    expect(query("[data-rolle='check-art']").textContent).toBe("Kurzcheck");
    expect(queryAll("[data-rolle='schritt']").map((e) => e.textContent).join()).not.toContain("Plomben");
    await allesZaehlenImErsten();
    // IDA-442: nach Fach 1 klappt das Fach mit den Plomben von selbst auf.
    expect(queryAll("[data-rolle='zaehlliste'] [data-rolle='plombe']")).toHaveLength(2);
    expect(exists("[data-rolle='abschliessen']")).toBe(false);
    await fill("[data-rolle='plombe-nummer']", "123 45");
    expect(query("[data-rolle='plombe']").textContent).toContain("passt");
    // IDA-457: die Plombe sagt nichts über das Fach — kein „Fach bleibt zu" mehr.
    expect(query("[data-rolle='plombe']").textContent).not.toContain("Fach bleibt zu");
    expect(exists("[data-rolle='fach-gezaehlt']")).toBe(false);
    await clickElement(queryAll("[data-rolle='plombe-fehlt']")[1]);
    expect(queryAll("[data-rolle='plombe']")[1].textContent).toContain("keine Plombe");
    // Nichts darunter zu zaehlen: der Knopf heisst gleich „Fach fertig".
    expect(query("[data-rolle='fach-gezaehlt']").textContent).toBe("Fach fertig");
    await click("[data-rolle='fach-gezaehlt']");
    expect(exists("[data-rolle='abschliessen']")).toBe(true);
  });

  it("zeigt die erwartete Nummer nie", async () => {
    await kurz();
    for (const fach of faecher()) {
      await fachOeffnen(fach);
      expect(document.body.textContent).not.toContain("12345");
    }
  });

  it("passt die Plombe, zaehlt nur die Stichprobe", async () => {
    await kurz([KOFFER]);
    await fachOeffnen("Medizinkoffer");
    await fill("[data-rolle='plombe-nummer']", "12345");
    expect(await gezaehlteIds()).toBe(1);
    await fachOeffnen("Fach 1");
    expect(query("[data-rolle='stichprobe-grund']").textContent).toBe("Seit 30 Tagen nicht gezählt");
  });

  // Die Plomben zählen auf beiden Seiten mit — sonst stünde da „3 von 4" neben fünf Zeilen, oder mehr als alle.
  it("der Umfang nennt Plomben auf beiden Seiten: nie mehr als alle", async () => {
    await kurz();
    expect(query("[data-rolle='stichprobe-hinweis']").textContent).toBe("Heute 3 von 6 Positionen");
  });

  // IDA-457: was neben der Plombe im Fach liegt, ist nicht verplombt — eine offene Plombe wird
  // gemeldet, zieht aber keine Position nach.
  it("eine andere Nummer wird gemeldet und zieht nichts aus dem Fach nach", async () => {
    await kurz([KOFFER]);
    await fachOeffnen("Medizinkoffer");
    await fill("[data-rolle='plombe-nummer']", "99999");
    expect(query("[data-rolle='plombe']").textContent).toContain("offen");
    expect(query("[data-rolle='plombe-folge']").textContent).toBe("Andere Nummer als zuletzt eingetragen");
    expect(fachZeilen("Medizinkoffer").map((z) => z.getAttribute("data-rolle"))).toEqual(["plombe"]);
    expect(document.body.textContent).not.toContain("Plombe offen:");
    expect(await gezaehlteIds()).toBe(1);
  });

  it("sendet Kurzcheck, gezaehlte Positionen und die gemeldete Plombe", async () => {
    await kurz([KOFFER]);
    await fachOeffnen("Medizinkoffer");
    await click("[data-rolle='plombe-fehlt']");
    await allesZaehlen();
    await click("[data-rolle='abschliessen']");
    expect(abschluss).toHaveBeenCalledTimes(1);
    const n = abschluss.mock.calls[0][0];
    expect(n.art).toBe("kurz");
    expect(n.plomben).toEqual([{ plombeId: "pl-k", nummer: null }]);
    expect(n.positionen.map((p: { sollPositionId: string }) => p.sollPositionId).sort())
      .toEqual(["sp-a"]);
  });

  it("auch ohne bekannte Nummer steht die Plombe im Zählschritt und will abgelesen sein (IDA-432)", async () => {
    await kurz([NIE]);
    await allesZaehlenImErsten();
    expect(exists("[data-rolle='zaehlliste'] [data-rolle='plombe']")).toBe(true);
    expect(exists("[data-rolle='abschliessen']")).toBe(false);
    expect(query("[data-rolle='zaehl-summe']").textContent).toContain("Noch 1 von 2 Fächern offen");
  });

  it("eine neu eingetragene Plombe wird gesendet und zieht nichts nach (IDA-457)", async () => {
    await kurz([NIE]);
    await fachOeffnen("Medizinkoffer");
    await fill("[data-rolle='plombe-nummer']", "4711");
    expect(query("[data-rolle='plombe']").textContent).toContain("neu");
    expect(exists("[data-rolle='plombe-folge']")).toBe(false);
    expect(await gezaehlteIds()).toBe(1);
    await allesZaehlen();
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].plomben).toEqual([{ plombeId: "pl-n", nummer: "4711" }]);
  });

  it("„Keine Plombe“ sendet die Plombe ohne Nummer und zaehlt nur die Stichprobe", async () => {
    await kurz([NIE]);
    await fachOeffnen("Medizinkoffer");
    await click("[data-rolle='plombe-fehlt']");
    expect(await gezaehlteIds()).toBe(1);
    await allesZaehlen();
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].plomben).toEqual([{ plombeId: "pl-n", nummer: null }]);
  });

  it("ordnet die Fächer nach dem Laufweg vom Server und nennt die Lage", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false}
        entnahmebox={null}
        art="voll"
        fahrzeug={FZ}
        soll={SOLL}
        stichprobe={null}
        plomben={[]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        faecherFolge={[
          { fach: "Medizinkoffer", lage: "links, 1. Fach" },
          { fach: "Fach 1", lage: null },
        ]}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    const koepfe = queryAll("[data-rolle='fach-kopf']").map((k) => k.textContent ?? "");
    expect(koepfe[0]).toContain("Medizinkoffer · links, 1. Fach");
    expect(koepfe[1]).toMatch(/^Fach 1/);
  });
});

describe("Kurzcheck — ein Artikel wird ganz gezaehlt", () => {
  it("zieht die zweite Position desselben Artikels mit", async () => {
    await mount(
      <CheckFlow
        kontoZugang={false}
        entnahmebox={null}
        art="kurz"
        fahrzeug={FZ}
        soll={[POS("sp-a", "a", "Fach 1"), POS("sp-a2", "a", "Fach 2"), POS("sp-b", "b", "Fach 1")]}
        stichprobe={{ "sp-a": "Zufällig gezogen" }}
        plomben={[]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(await gezaehlteIds()).toBe(2);
  });
});

/**
 * IDA-442 — DIE NEUE PLOMBE IM FACH. Entscheidung 05.12.2026: kein eigener Schritt
 * „Behälter verplomben" mehr. Die neue Nummer ist die letzte Zeile des
 * aufgedeckten Fachs, vor „Fach fertig". IDA-458: fehlt dort etwas, steht sie
 * auch auf der Holliste, nach dem Einraeumen.
 */
describe("Vollcheck — Plomben im Fach setzen (IDA-442)", () => {
  const voll = (soll: CheckPos[]) => mount(
    <CheckFlow
      kontoZugang={false}
      entnahmebox={null}
      art="voll"
      fahrzeug={FZ}
      soll={soll}
      stichprobe={null}
      plomben={[{ ...KOFFER, erwartet: null }, NIE]}
      geraete={[]}
      flaschen={[]}
      verfall={{}}
      warn={WARN}
      andereEinheitErreichbar
      letzterCheckText={null}
    />,
  );

  it("setzt die Plombe als letzte Zeile des aufgedeckten Fachs und sendet die neue Nummer", async () => {
    await voll([POS("sp-a", "a", "Fach 1"), POS("sp-k1", "k1", "Medizinkoffer")]);
    expect(query("[data-rolle='check-art']").textContent).toBe("Vollcheck");
    expect(queryAll("[data-rolle='schritt']").map((e) => e.textContent)).toEqual(["1 Zählen und Auffüllen"]);
    await allesZaehlenImErsten(); // Fach 1 — dort ist keine Plombe
    // Medizinkoffer: vor dem Zaehlen keine Plombenzeile, danach als letzte Zeile.
    expect(exists("[data-rolle='plombe-setzen']")).toBe(false);
    for (let i = 0; i < 2; i++) await clickElement(query("button[aria-label='Artikel k1 erhöhen']"));
    await click("[data-rolle='fach-gezaehlt']");
    const zeilen = [...query("[data-rolle='fach'][data-fach='Medizinkoffer']").querySelectorAll("[data-rolle='zaehlzeile'], [data-rolle='plombe-setzen']")];
    expect(zeilen.map((z) => z.getAttribute("data-rolle"))).toEqual(["zaehlzeile", "plombe-setzen", "plombe-setzen"]);
    // Hier ist alles da: der Hinweis auf die Holliste fehlt (Fach 1 steht mit seinen 2 darauf).
    expect(exists("[data-rolle='fach-holhinweis']")).toBe(false);
    expect(query("[data-rolle='holen']").textContent).toBe("Holen · 2 Teile");
    await fill("input[aria-label='Neue Plombennummer Medizinkoffer']", "777");
    await click("[data-rolle='fach-fertig']");
    await click("[data-rolle='abschliessen']");
    const n = abschluss.mock.calls[0][0];
    expect(n.art).toBe("voll");
    expect(n.plomben).toEqual([{ plombeId: "pl-k", nummer: "777" }]);
  });

  it("fehlt etwas, steht die Plombe im Fach UND auf der Holliste, nach dem Einräumen (IDA-458)", async () => {
    await voll([POS("sp-k1", "k1", "Medizinkoffer")]);
    await alleNullZaehlen(); // 2 fehlen
    await click("[data-rolle='fach-gezaehlt']");
    // Im Fach bleibt die Zeile stehen — wer gleich auffüllt, verplombt gleich.
    expect(queryAll("[data-rolle='fach'] [data-rolle='plombe-setzen']")).toHaveLength(2);
    await click("[data-rolle='fach-fertig']");
    await click("[data-rolle='holen']");
    expect(query("[data-rolle='holliste']").textContent).toContain("Einräumen in");
    const hol = query("[data-rolle='hol-plomben']");
    expect(hol.querySelectorAll("[data-rolle='plombe-setzen']")).toHaveLength(2);
    await fill("[data-rolle='hol-plomben'] input[aria-label='Neue Plombennummer Kindertasche']", "4712");
    await click("[data-rolle='holliste-fertig']");
    await click("[data-rolle='abschliessen']");
    expect(abschluss.mock.calls[0][0].plomben).toEqual([{ plombeId: "pl-n", nummer: "4712" }]);
  });
});
