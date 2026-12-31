// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, exists, click, clickElement } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckPos } from "./CheckFlow";

/**
 * IDA-446 — DIE FACHLEISTE DES ZÄHLSCHRITTS (Tablet). Was sie im DOM zusagt: alle Fächer im
 * Laufweg, derselbe Stand wie im Fachkopf, das offene Fach markiert, ein Tipp klappt auf — und
 * „Weiterzählen" gibt es trotzdem nur EINMAL. Sichtbar ist sie erst ab 768 px; das, und dass die
 * Zählzeile dort einzeilig ist, kann jsdom nicht sehen (`e2e/lagerbuch-check-tablet.spec.ts`).
 */
const FZ = { id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" as const };
const WARN = { rotTage: 31, gelbTage: 56 };
const POS = (id: string, artikelId: string, fachLabel: string): CheckPos => ({
  id, fachLabel, artikelId, artikelName: `Artikel ${artikelId}`, einheit: "Stk",
  handlagerFach: "A", soll: 2, sollMax: null, fahrzeugBestand: 2, handlagerBestand: 10,
});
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

const zaehlen = () => mount(
  <CheckFlow
    kontoZugang={false}
    entnahmebox={null}
    art="voll"
    fahrzeug={FZ}
    soll={[POS("sp-a", "a", "Fach 1"), POS("sp-b", "b", "Fach 1"), POS("sp-c", "c", "Heck")]}
    stichprobe={null}
    plomben={[]}
    geraete={[]}
    flaschen={[]}
    verfall={{}}
    faecherFolge={[
      { fach: "Heck", lage: "Heck, 1. Fach" },
      { fach: "Fach 1", lage: "links, 1. Fach" },
    ]}
    warn={WARN}
    andereEinheitErreichbar
    letzterCheckText={null}
  />,
);

const leiste = () => queryAll("[data-rolle='fachleiste-fach']");
const leisteTexte = () => leiste().map((b) => b.textContent);
const offenesFach = () =>
  document.querySelector("[data-rolle='fach-kopf'][aria-expanded='true']")
    ?.closest("[data-rolle='fach']")?.getAttribute("data-fach") ?? null;

describe("IDA-446 — die Fachleiste im Zählschritt", () => {
  it("nennt jedes Fach im Laufweg mit Lage und demselben Stand wie sein Fachkopf", async () => {
    await zaehlen();
    expect(query("[data-rolle='fachleiste']").tagName).toBe("NAV");
    expect(query("[data-rolle='fachleiste']").getAttribute("aria-label")).toBe("Fächer");
    // Laufweg, nicht Bestückung: „Heck" steht im Fachplan vor „Fach 1".
    expect(leisteTexte()).toEqual(["HeckHeck, 1. Fach0 von 1", "Fach 1links, 1. Fach0 von 2"]);
    const kopfStand = queryAll("[data-rolle='fach-stand']").map((s) => s.textContent);
    expect(leiste().map((b) => b.querySelector("span:last-child")!.textContent)).toEqual(kopfStand);
  });

  it("markiert das offene Fach, und ein Tipp darauf klappt ein anderes auf", async () => {
    await zaehlen();
    expect(offenesFach()).toBe("Heck");
    expect(leiste().map((b) => b.getAttribute("aria-current"))).toEqual(["true", null]);

    await clickElement(leiste()[1]);
    expect(offenesFach()).toBe("Fach 1");
    expect(leiste().map((b) => b.getAttribute("aria-current"))).toEqual([null, "true"]);
    // Ein zweiter Tipp klappt NICHT zu (anders als der Fachkopf): die Leiste führt hin, sie räumt nicht weg.
    await clickElement(leiste()[1]);
    expect(offenesFach()).toBe("Fach 1");
  });

  it("zieht den Stand nach — gezählt, auffüllen, fertig", async () => {
    await zaehlen();
    // Soll 2: zweimal „+", damit nichts fehlt.
    await clickElement(query<HTMLElement>("button[aria-label='Artikel c erhöhen']"));
    await clickElement(query<HTMLElement>("button[aria-label='Artikel c erhöhen']"));
    expect(leisteTexte()[0]).toBe("HeckHeck, 1. Fach1 von 1");
    await click("[data-rolle='fach-gezaehlt']");
    expect(leiste()[0].getAttribute("data-stand")).toBe("aufgedeckt");
    expect(leisteTexte()[0]).toBe("HeckHeck, 1. Fachauffüllen");
    await click("[data-rolle='fach-fertig']");
    expect(leiste()[0].getAttribute("data-stand")).toBe("fertig");
    expect(leisteTexte()[0]).toBe("HeckHeck, 1. Fachfertig");
    // Das nächste offene Fach klappt von selbst auf, und die Leiste folgt.
    expect(leiste()[1].getAttribute("aria-current")).toBe("true");
  });

  it("„Weiterzählen\" steht EINMAL im DOM — im Kasten der Fachleiste, nicht als zweite Fassung", async () => {
    await zaehlen();
    expect(queryAll("[data-rolle='naechste-offene']")).toHaveLength(1);
    expect(queryAll("[data-rolle='zaehl-stand']")).toHaveLength(1);
    // Fachleiste und Stand teilen sich einen Kasten: quer klebt er so mit der Leiste, hochkant und
    // am Telefon gibt der Kasten ihn per `display: contents` an die Bühne ab (CSS, e2e).
    const kasten = query("[data-rolle='fachleiste']").parentElement!;
    expect(kasten.contains(query("[data-rolle='zaehl-stand']"))).toBe(true);
    expect(kasten.parentElement!.getAttribute("data-rolle")).toBe("zaehl-buehne");
    expect(kasten.parentElement!.contains(query("[data-rolle='zaehlliste']"))).toBe(true);
  });

  // IDA-458: ein fertiges Fach, in dem noch etwas fehlt, sagt es auch in der Leiste.
  it("ist alles erledigt, steht die Leiste mit dem Rest da und der Stand ist weg", async () => {
    await zaehlen();
    for (let runde = 0; exists("[data-rolle='zaehl-stand']"); runde++) {
      if (runde > 10) throw new Error("ein Fach wird nicht fertig");
      for (const knopf of queryAll<HTMLElement>("[data-rolle='zaehlliste'] button[aria-label$='erhöhen']")) {
        if (knopf.closest("[data-rolle='zaehlzeile']")?.textContent?.includes("nicht gezählt")) await clickElement(knopf);
      }
      await click("[data-rolle='fach-gezaehlt']");
      await click("[data-rolle='fach-fertig']");
    }
    // Je Zeile einmal „+" bei Soll 2: je 1 fehlt, und das steht auf der Holliste.
    expect(leiste().map((b) => b.getAttribute("data-stand"))).toEqual(["fehlt", "fehlt"]);
    expect(leisteTexte()[0]).toBe("HeckHeck, 1. Fach1 fehlt noch");
    expect(exists("[data-rolle='abschlussleiste']")).toBe(true);
    expect(query("[data-rolle='abschlussleiste'] [data-rolle='holen']").textContent).toBe("Holen · 3 Teile");
  });
});

describe("IDA-529 — die Skizze über den Fächern", () => {
  it("ein Tipp auf ein Fach am Fahrzeug öffnet es; was daneben liegt, steht nur in der Liste", async () => {
    const namen = Array.from({ length: 20 }, (_, i) => `Fach ${i + 1}`);
    await mount(
      <CheckFlow
        kontoZugang={false}
        entnahmebox={null}
        art="voll"
        fahrzeug={FZ}
        soll={namen.map((n, i) => POS(`sp-${i}`, `a${i}`, n))}
        stichprobe={null}
        plomben={[]}
        geraete={[]}
        flaschen={[]}
        verfall={{}}
        faecherFolge={namen.map((fach) => ({ fach, lage: null }))}
        grundriss={{
          umriss: "lang",
          faecher: namen.map((name, i) => ({
            name, seite: i < 3 ? "innen" as const : "tragbar" as const, reihenfolge: i < 3 ? i + 1 : i - 2, schritt: i + 1,
          })),
        }}
        warn={WARN}
        andereEinheitErreichbar
        letzterCheckText={null}
      />,
    );
    expect(queryAll("[data-rolle='lagekarte'] [role='button']").map((e) => e.getAttribute("aria-label"))).toEqual(["Fach 1", "Fach 2", "Fach 3"]);
    expect(offenesFach()).toBe("Fach 1");
    await clickElement(query("[data-rolle='lagekarte'] [aria-label='Fach 3']"));
    expect(offenesFach()).toBe("Fach 3");
    expect(queryAll("[data-rolle='lagekarte'] [aria-current='true']").map((e) => e.getAttribute("aria-label"))).toEqual(["Fach 3"]);
  });
});
