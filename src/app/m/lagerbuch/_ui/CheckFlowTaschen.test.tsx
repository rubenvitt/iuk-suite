// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { mount, unmount, query, queryAll, exists, click, clickElement } from "@/app/m/qr/_lib/test-dom";

const abschluss = vi.fn();
vi.mock("../_actions/check", () => ({ checkAbschluss: (...a: unknown[]) => abschluss(...a) }));
vi.mock("../_actions/sitzung", () => ({ erneuereSitzung: vi.fn() }));

import { CheckFlow, type CheckPos } from "./CheckFlow";
import { TASCHEN_FAECHER } from "../_lib/domain/taschen";

/** IDA-540 — EIN ABSCHNITT JE ORT: das Fahrzeug und jede Tasche, jeder mit eigenem Umriss. */
const POS = (id: string, fachLabel: string): CheckPos => ({
  id, fachLabel, artikelId: id, artikelName: `Artikel ${id}`, einheit: "Stk",
  handlagerFach: "A", soll: 2, sollMax: null, fahrzeugBestand: 2, handlagerBestand: 10,
});
const R = "Notfallrucksack";
const kasten = { x: 4, y: 6, breite: 5, hoehe: 3 };
const GRUNDRISS = {
  umriss: "lang" as const,
  faecher: [
    { name: "Fach 1", seite: "links" as const, reihenfolge: 1, schritt: 1, kasten: { x: 10, y: 2, breite: 6, hoehe: 3 } },
    { name: R, seite: "tragbar" as const, reihenfolge: 1, schritt: 9, kasten },
  ],
  taschen: [{
    name: R, umriss: "rucksack" as const, ort: "innen hinten",
    faecher: TASCHEN_FAECHER.rucksack.map((f, i) => ({
      name: `${R} – ${f.name}`, anzeige: f.name, seite: "tragbar" as const, reihenfolge: i + 2, schritt: i + 2, kasten: f.kasten,
    })),
  }],
};
const SOLL = [POS("a", "Fach 1"), POS("b", `${R} – Deckelfach`), POS("c", `${R} – Hauptfach`), POS("d", R)];

beforeEach(() => { localStorage.clear(); vergissFluechtig(); abschluss.mockReset(); });
afterEach(async () => { await unmount(); });

const zeige = (mehr: Partial<Parameters<typeof CheckFlow>[0]> = {}) => mount(
  <CheckFlow
    kontoZugang={false} entnahmebox={null} art="voll"
    fahrzeug={{ id: "fz-1", name: "RTW 1", kennung: null, einheitenart: "fahrzeug" }}
    soll={SOLL} stichprobe={null} plomben={[]} geraete={[]} flaschen={[]} verfall={{}}
    faecherFolge={["Fach 1", `${R} – Deckelfach`, `${R} – Hauptfach`, R].map((fach) => ({ fach, lage: null }))}
    grundriss={GRUNDRISS} warn={{ rotTage: 31, gelbTage: 56 }} andereEinheitErreichbar letzterCheckText="gestern" {...mehr}
  />,
);
const faecher = () => queryAll("[data-rolle='fach-kopf'] > span:first-child").map((e) => e.textContent);
const ort = (name: string) => query(`[data-rolle='ort'][data-ort='${name}']`);

describe("Abschnitte im Check", () => {
  it("zeigt am Anfang nur das Fahrzeug offen, die Tasche als Zeile mit Ort und Stand", async () => {
    await zeige();
    expect(faecher()).toEqual(["Fach 1"]);
    expect(ort("").hasAttribute("data-offen")).toBe(true);
    expect(ort(R).textContent).toContain("steht innen hinten");
    expect(ort(R).textContent).toContain("0 von 3 Fächern");
  });
  it("öffnet die Tasche mit ihrem Umriss und kurzen Namen", async () => {
    await zeige();
    await clickElement(ort(R));
    expect(faecher()).toEqual(["Deckelfach", "Hauptfach", "Ohne Fach"]);
    expect(query("[data-rolle='check-lagekarte'] [data-rolle='lagekarte']").getAttribute("aria-label")).toBe(R);
    expect(queryAll("[data-rolle='check-lagekarte'] g[role='button']").map((g) => g.getAttribute("aria-label"))).toEqual(["Deckelfach", "Hauptfach"]);
    expect(ort("").textContent).toContain("0 von 1 Fach");
  });
  it("öffnet die Tasche auch über ihren Kasten im Fahrzeug", async () => {
    await zeige();
    await clickElement(query(`[data-rolle='check-lagekarte'] g[data-tasche]`));
    expect(faecher()[0]).toBe("Deckelfach");
  });
  it("gruppiert die Fachleiste nach denselben Orten", async () => {
    await zeige();
    expect(queryAll("[data-rolle='fachleiste-ort']").map((e) => e.textContent)).toEqual(["RTW 1", R]);
    expect(queryAll("[data-rolle='orte'] button b").map((e) => e.textContent)).toEqual(["RTW 1", R]);
  });
  it("führt erst durch die offene Tasche, dann zum Fahrzeug", async () => {
    await zeige();
    await clickElement(ort(R));
    for (const erwartet of ["Hauptfach", "Ohne Fach", "Fach 1"]) {
      await click("[data-rolle='zaehlzeile'] button[aria-label$='erhöhen']");
      await click("[data-rolle='fach-gezaehlt']");
      await click("[data-rolle='fach-fertig']");
      expect(query("[data-rolle='fach-kopf'][aria-expanded='true'] > span").textContent).toBe(erwartet);
    }
    expect(ort(R).getAttribute("data-stand")).toBe("fehlt");
    await click("[data-rolle='holen']");
    expect(queryAll("[data-rolle='hol-ziel']").map((e) => e.textContent)).toContain(`Einräumen in${R}, Deckelfach`);
  });
  it("liest die Plombe der ganzen Tasche zuerst ab", async () => {
    await zeige({
      art: "kurz", stichprobe: { b: "Stichprobe" },
      plomben: [{ id: "p", bezeichnung: "Rucksack", fachLabel: R, erwartet: "1" }] as never,
    });
    expect(faecher()[0]).toBe("Plombe");
    expect(queryAll("[data-rolle='ort']")).toHaveLength(1);
  });
  it("sieht ohne fällige Tasche aus wie immer", async () => {
    await zeige({ soll: [SOLL[0]!] });
    expect(exists("[data-rolle='ort']")).toBe(false);
    expect(exists("[data-rolle='check-lagekarte'] svg")).toBe(true);
    expect(faecher()).toEqual(["Fach 1"]);
  });
});
