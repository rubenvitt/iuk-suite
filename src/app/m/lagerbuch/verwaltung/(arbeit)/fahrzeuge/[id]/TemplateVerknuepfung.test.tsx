// @vitest-environment jsdom

import { act } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  mount,
  query,
  queryAll,
  queryPortal,
  rerender,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import type { Einheitenart } from "../../../../_lib/konstanten";
import {
  TemplateVerknuepfung,
} from "./TemplateVerknuepfung";
import { optionTrifft } from "@/core/formular/auswahl";

/** Was eine Action bei `ok: false` wirklich schickt: ihr eigener Satz. */
const ACTION_SATZ = "Diese Vorlage gibt es nicht mehr. Lade die Seite neu.";

const mocks = vi.hoisted(() => ({
  zuweisen: vi.fn(),
  sync: vi.fn(),
  loesen: vi.fn(),
  ausFahrzeug: vi.fn(),
}));

vi.mock("../../../../_actions/templates", () => ({
  fahrzeugTemplateZuweisen: (...args: unknown[]) => mocks.zuweisen(...args),
  fahrzeugTemplateSync: (...args: unknown[]) => mocks.sync(...args),
  fahrzeugTemplateLoesen: (...args: unknown[]) => mocks.loesen(...args),
  templateAusFahrzeug: (...args: unknown[]) => mocks.ausFahrzeug(...args),
}));

const VORLAGEN = [
  { id: "tpl-alt", name: "Aktuelle Altvorlage" },
  { id: "tpl-neu", name: "Vorlage Neu" },
];

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

async function warte(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 20; versuch += 1) {
    if (pruefen()) return;
    await act(async () => {
      await new Promise((fertig) => setTimeout(fertig, 0));
    });
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

function knopf(text: string, portal = false): HTMLButtonElement {
  const wurzel: ParentNode = portal ? document.body : query("[data-rolle='template-verknuepfung']");
  const treffer = Array.from(wurzel.querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => (button.textContent ?? "").includes(text));
  if (!treffer) throw new Error(`Knopf nicht gefunden: ${text}`);
  return treffer;
}

async function waehleVorlage(text: string): Promise<void> {
  const input = query<HTMLInputElement>("[aria-label='Vorlage']");
  await act(async () => {
    input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  const option = Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-select-item-option",
  )).find((element) => (element.textContent ?? "").includes(text));
  if (!option) throw new Error(`Vorlage nicht gefunden: ${text}`);
  await clickElement(option);
  await warte();
}

async function loesenBestaetigen(): Promise<void> {
  await clickElement(knopf("Verknüpfung lösen"));
  await warte();
  const bestaetigen = Array.from(document.body.querySelectorAll<HTMLButtonElement>(
    ".ant-popconfirm-buttons button",
  )).find((button) => (button.textContent ?? "").includes("Lösen"));
  if (!bestaetigen) throw new Error("Lösen-Bestätigung fehlt");
  await clickElement(bestaetigen);
  await warte();
}

async function modalOeffnen(): Promise<void> {
  await clickElement(knopf("Vorlage aus diesem Fahrzeug erstellen"));
  await warte();
  // DRK-309: Knopf und Dialog tragen DENSELBEN Satz — vorher stand hier
  // „Fahrzeug" auf dem Knopf und „Einheit" im Titel, und zwei Woerter fuer
  // dieselbe Sache lesen sich wie zwei verschiedene Vorgaenge.
  expect(queryPortal(".ant-modal-title").textContent)
    .toBe("Vorlage aus diesem Fahrzeug erstellen");
}

async function modalName(wert: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Vorlagenname']");
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error("Kein value-Setter am Namensfeld");
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function modalAbsenden(): Promise<void> {
  const form = queryPortal<HTMLFormElement>(".ant-modal form");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await warte();
}

async function mounten(
  hatPositionen = true,
  aktuelleVorlage: { id: string; name: string } | null = { id: "tpl-alt", name: "Aktuelle Altvorlage" },
  vorlagen = VORLAGEN,
  einheitenart: Einheitenart | null = "fahrzeug",
): Promise<void> {
  await mount(
    <TemplateVerknuepfung
      fahrzeugId="fz-1"
      aktuelleVorlage={aktuelleVorlage}
      vorlagen={vorlagen}
      hatPositionen={hatPositionen}
      einheitenart={einheitenart}
    />,
  );
}

async function offeneOptionen(): Promise<(string | null)[]> {
  await act(async () => {
    query("[aria-label='Vorlage']")
      .dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await warte();
  return Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-select-item-option",
  )).map((option) => option.textContent);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getComputedStyleOhnePseudo(element));
  mocks.zuweisen.mockResolvedValue({ ok: true, wert: {} });
  mocks.sync.mockResolvedValue({ ok: true, wert: {} });
  mocks.loesen.mockResolvedValue({ ok: true });
  mocks.ausFahrzeug.mockResolvedValue({ ok: true, wert: { id: "tpl-aus-fz" } });
});

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
});

describe("TemplateVerknuepfung — vier Actions und fuenf Bedienelemente", () => {
  it("zeigt die verknuepfte Vorlage im Feld und fuehrt sie als Option", async () => {
    await mounten();

    expect(query("[data-rolle='aktuelle-vorlage']").textContent)
      .toContain("Aktuelle Altvorlage");
    expect(query(".ant-select").textContent).toContain("Aktuelle Altvorlage");
    expect(await offeneOptionen()).toEqual(["Aktuelle Altvorlage", "Vorlage Neu"]);
  });

  it("zeigt eine inaktive verknuepfte Vorlage mit Namen statt ID und stellt sie voran", async () => {
    await mounten(true, { id: "tpl-inaktiv", name: "Alte RTW-Vorlage" });

    const feld = query(".ant-select").textContent ?? "";
    expect(feld).toContain("Alte RTW-Vorlage");
    expect(feld).not.toContain("tpl-inaktiv");
    expect(await offeneOptionen())
      .toEqual(["Alte RTW-Vorlage", "Aktuelle Altvorlage", "Vorlage Neu"]);
  });

  it("zeigt ohne Verknuepfung einen eindeutigen Leerzustand", async () => {
    await mounten(true, null);

    expect(query(".ant-select").textContent).toContain("Keine Vorlage verknüpft");
    expect(knopf("Verknüpfen").disabled).toBe(true);
    expect(knopf("Erneut übertragen").disabled).toBe(true);
  });

  it("rendert Select plus genau vier fachliche Action-Ausgaenge", async () => {
    await mounten();
    expect(query("[aria-label='Vorlage']")).toBeTruthy();
    const erwarteteAusgaenge = [
      "Verknüpfen",
      "Erneut übertragen",
      "Verknüpfung lösen",
      "Vorlage aus diesem Fahrzeug erstellen",
    ];
    expect(queryAll<HTMLButtonElement>("button").map((button) => button.textContent?.trim()))
      .toEqual(erwarteteAusgaenge);

    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/fahrzeuge/[id]/TemplateVerknuepfung.tsx",
      "utf8",
    );
    expect(quelle).toContain("fahrzeugTemplateZuweisen");
    expect(quelle).toContain("fahrzeugTemplateSync");
    expect(quelle).toContain("fahrzeugTemplateLoesen");
    expect(quelle).toContain("templateAusFahrzeug");
    expect(quelle).not.toContain("templateAufFahrzeugeSyncen");
  });

  it("filtert den typed Select explizit ueber sein Label", () => {
    expect(optionTrifft("neu", { value: "tpl-neu", label: "Vorlage Neu" })).toBe(true);
    expect(optionTrifft("alt", { value: "tpl-neu", label: "Vorlage Neu" })).toBe(false);
  });
});

describe("TemplateVerknuepfung — Zuweisen, Sync und Loesen", () => {
  it("gibt Verknuepfen erst frei, wenn eine andere als die verknuepfte Vorlage gewaehlt ist", async () => {
    await mounten();
    expect(knopf("Verknüpfen").disabled).toBe(true);

    await waehleVorlage("Vorlage Neu");
    expect(knopf("Verknüpfen").disabled).toBe(false);

    await waehleVorlage("Aktuelle Altvorlage");
    expect(knopf("Verknüpfen").disabled).toBe(true);
  });

  it("folgt einer geaenderten Verknuepfung und verwirft den alten Entwurf", async () => {
    await mounten();
    await waehleVorlage("Vorlage Neu");
    expect(query(".ant-select").textContent).toContain("Vorlage Neu");

    // Loesen: der Server liefert keine Verknuepfung mehr.
    await rerender(
      <TemplateVerknuepfung
        fahrzeugId="fz-1"
        aktuelleVorlage={null}
        vorlagen={VORLAGEN}
        hatPositionen
        einheitenart="fahrzeug"
      />,
    );
    expect(query(".ant-select").textContent).toContain("Keine Vorlage verknüpft");
    expect(knopf("Verknüpfen").disabled).toBe(true);

    // Verknuepfen bzw. „aus Fahrzeug erstellen": neue Verknuepfung.
    await rerender(
      <TemplateVerknuepfung
        fahrzeugId="fz-1"
        aktuelleVorlage={{ id: "tpl-neu", name: "Vorlage Neu" }}
        vorlagen={VORLAGEN}
        hatPositionen
        einheitenart="fahrzeug"
      />,
    );
    expect(query(".ant-select").textContent).toContain("Vorlage Neu");
    expect(knopf("Verknüpfen").disabled).toBe(true);
  });

  // Im Browser gefunden (e2e/lagerbuch-vorlagenfeld.spec.ts): ohne Verwerfen
  // nach Erfolg kam der Entwurf gegen „keine" nach dem Loesen zurueck.
  it("zeigt nach Verknuepfen und Loesen wieder den Leerzustand statt des alten Entwurfs", async () => {
    await mounten(true, null);
    await waehleVorlage("Vorlage Neu");
    await clickElement(knopf("Verknüpfen"));
    await warte();
    expect(mocks.zuweisen).toHaveBeenCalledWith({ fahrzeugId: "fz-1", templateId: "tpl-neu" });

    await rerender(
      <TemplateVerknuepfung
        fahrzeugId="fz-1"
        aktuelleVorlage={{ id: "tpl-neu", name: "Vorlage Neu" }}
        vorlagen={VORLAGEN}
        hatPositionen
        einheitenart="fahrzeug"
      />,
    );
    await loesenBestaetigen();
    await rerender(
      <TemplateVerknuepfung
        fahrzeugId="fz-1"
        aktuelleVorlage={null}
        vorlagen={VORLAGEN}
        hatPositionen
        einheitenart="fahrzeug"
      />,
    );

    expect(query(".ant-select").textContent).toContain("Keine Vorlage verknüpft");
    expect(query(".ant-select").textContent).not.toContain("Vorlage Neu");
  });

  it("weist die gewaehlte Vorlage zu", async () => {
    await mounten();
    await waehleVorlage("Vorlage Neu");
    await clickElement(knopf("Verknüpfen"));
    await warte();

    expect(mocks.zuweisen).toHaveBeenCalledWith({
      fahrzeugId: "fz-1",
      templateId: "tpl-neu",
    });
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: ACTION_SATZ }), ACTION_SATZ],
    ["Reject", async () => { throw new Error("Framework-Text"); },
      "Die Vorlage konnte nicht verknüpft werden. Versuch es bitte noch einmal."],
  ])("behaelt bei Zuweisen-%s die Auswahl und nennt den Grund", async (
    _fall,
    antwort,
    satz,
  ) => {
    mocks.zuweisen.mockImplementationOnce(antwort);
    await mounten();
    await waehleVorlage("Vorlage Neu");
    await clickElement(knopf("Verknüpfen"));
    await warte();

    expect(query(".ant-select").textContent).toContain("Vorlage Neu");
    expect(query(".ant-alert-warning").textContent)
      .toContain(satz);
  });

  it("ruft Sync und Loesen mit der Fahrzeug-ID", async () => {
    await mounten();
    await clickElement(knopf("Erneut übertragen"));
    await warte();
    await loesenBestaetigen();

    expect(mocks.sync).toHaveBeenCalledWith({ fahrzeugId: "fz-1" });
    expect(mocks.loesen).toHaveBeenCalledWith({ fahrzeugId: "fz-1" });
  });

  it.each([
    [
      "sync",
      "ok:false",
      async () => ({ ok: false as const, fehler: ACTION_SATZ }),
      ACTION_SATZ,
    ],
    [
      "sync",
      "Reject",
      async () => { throw new Error("Framework-Text"); },
      "Die Vorlage konnte nicht erneut übertragen werden. Versuch es bitte noch einmal.",
    ],
    [
      "loesen",
      "ok:false",
      async () => ({ ok: false as const, fehler: ACTION_SATZ }),
      ACTION_SATZ,
    ],
    [
      "loesen",
      "Reject",
      async () => { throw new Error("Framework-Text"); },
      "Die Verknüpfung mit der Vorlage konnte nicht gelöst werden. Versuch es bitte noch einmal.",
    ],
  ] as const)("zeigt beim fehlgeschlagenen %s (%s) den Grund", async (
    aktion,
    _fall,
    antwort,
    text,
  ) => {
    mocks[aktion].mockImplementationOnce(antwort);
    await mounten();
    if (aktion === "sync") {
      await clickElement(knopf("Erneut übertragen"));
      await warte();
    } else await loesenBestaetigen();
    expect(query(".ant-alert-warning").textContent).toContain(text);
    expect(document.body.textContent).not.toContain("Framework-Text");
  });

  it("blockiert einen zweiten Actionstart waehrend der erste noch laeuft", async () => {
    let fertig!: (wert: { ok: true; wert: object }) => void;
    mocks.sync.mockReturnValueOnce(new Promise((resolve) => { fertig = resolve; }));
    await mounten();
    const sync = knopf("Erneut übertragen");
    await clickElement(sync);
    await clickElement(sync);
    expect(mocks.sync).toHaveBeenCalledTimes(1);
    await act(async () => { fertig({ ok: true, wert: {} }); });
    await warte();
  });
});

describe("TemplateVerknuepfung — Vorlage aus Fahrzeug", () => {
  it("laesst den Ausgang ohne aktive Positionen sichtbar erklaert, aber deaktiviert", async () => {
    await mounten(false);
    const erstellen = knopf("Vorlage aus diesem Fahrzeug erstellen");
    expect(erstellen.disabled).toBe(true);
    expect(query("[data-rolle='keine-positionen']").textContent)
      .toContain("aktive Soll-Position");
  });

  it("bindet Name und Checkbox direkt und sendet den exakten Payload", async () => {
    await mounten();
    await modalOeffnen();
    await modalName("Vorlage aus RTW");
    const checkbox = queryPortal<HTMLInputElement>(
      ".ant-modal input[aria-label='Neue Vorlage verknüpfen']",
    );
    expect(checkbox.checked).toBe(true);
    await clickElement(checkbox);
    await modalAbsenden();

    expect(mocks.ausFahrzeug).toHaveBeenCalledWith({
      fahrzeugId: "fz-1",
      name: "Vorlage aus RTW",
      verknuepfen: false,
    });
    expect(document.body.querySelector(".ant-modal-content")).toBeNull();
  });

  it("bindet Feldfehler an den Namen und behaelt Modal sowie Werte", async () => {
    mocks.ausFahrzeug.mockResolvedValueOnce({
      ok: false,
      fehler: "Der Name fehlt.",
      feldFehler: { name: "Der Name fehlt." },
    });
    await mounten();
    await modalOeffnen();
    await modalName(" ");
    await modalAbsenden();

    expect(mocks.ausFahrzeug).toHaveBeenCalledWith({
      fahrzeugId: "fz-1",
      name: " ",
      verknuepfen: true,
    });
    await warteAuf(
      () => document.body.querySelector(".ant-form-item-explain-error") !== null,
      "Feldfehler am Vorlagennamen",
    );
    expect(queryPortal(".ant-form-item-explain-error").textContent)
      .toBe("Der Name fehlt.");
    expect(queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Vorlagenname']").value)
      .toBe(" ");
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: ACTION_SATZ }), ACTION_SATZ],
    ["Reject", async () => { throw new Error("Framework-Text"); },
      "Die Vorlage konnte nicht aus diesem Fahrzeug erstellt werden. Versuch es bitte noch einmal."],
  ])("behaelt Modal, Name und Checkbox bei %s offen", async (_fall, antwort, satz) => {
    mocks.ausFahrzeug.mockImplementationOnce(antwort);
    await mounten();
    await modalOeffnen();
    await modalName("Vorlage bleibt");
    const checkbox = queryPortal<HTMLInputElement>(
      ".ant-modal input[aria-label='Neue Vorlage verknüpfen']",
    );
    await clickElement(checkbox);
    await modalAbsenden();

    expect(queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Vorlagenname']").value)
      .toBe("Vorlage bleibt");
    expect(queryPortal<HTMLInputElement>(
      ".ant-modal input[aria-label='Neue Vorlage verknüpfen']",
    ).checked).toBe(false);
    expect(queryPortal(".ant-modal .ant-alert-warning").textContent)
      .toContain(satz);
  });
});

/**
 * DRK-309, Reviewrunde 4 — VIER TEXTE, EINE ART.
 *
 * ⚠️ DIE PRUEFUNG LAEUFT UEBER ALLE DREI ARTEN, nicht nur ueber „Tasche". Die
 * teuerste der drei ist der Zwischenstand: „Vorlage aus dieser Einheit
 * erstellen" muss fallen, wo die Art fehlt, und darf nicht auf „Fahrzeug"
 * zurueckfallen — das war der Zustand VOR dieser Aenderung und faellt
 * niemandem auf, weil er wie eine Aussage aussieht statt wie eine Luecke.
 *
 * ⚠️ UND DER FEHLERTEXT GEHOERT DAZU. Er entsteht aus demselben Baustein
 * (`aus diesem Fahrzeug` · `aus dieser Tasche` · `aus dieser Einheit`) und ist
 * die einzige der vier Stellen, die den DATIV braucht — ein aus `dieseEinheit`
 * zusammengesetzter Satz waere hier still falsches Deutsch.
 */
describe("TemplateVerknuepfung — die Texte folgen der Art", () => {
  const FAELLE: { art: Einheitenart | null; satz: string; nomen: string }[] = [
    { art: "fahrzeug", satz: "aus diesem Fahrzeug", nomen: "Fahrzeug" },
    { art: "tasche", satz: "aus dieser Tasche", nomen: "Tasche" },
    { art: null, satz: "aus dieser Einheit", nomen: "Einheit" },
  ];

  for (const { art, satz, nomen } of FAELLE) {
    it(`nennt Knopf, Dialog und Fehler „${satz}"`, async () => {
      await mounten(true, null, VORLAGEN, art);

      expect(knopf(`Vorlage ${satz} erstellen`)).toBeTruthy();

      mocks.ausFahrzeug.mockRejectedValue(new Error("Framework-Text"));
      await clickElement(knopf(`Vorlage ${satz} erstellen`));
      await warte();
      expect(queryPortal(".ant-modal-title").textContent)
        .toBe(`Vorlage ${satz} erstellen`);
      // Die Beschriftung steht NEBEN dem Kaestchen, nicht auf ihm: das
      // `aria-label` traegt das `input`, der Text die Huelle.
      expect(queryPortal(".ant-modal .ant-checkbox-wrapper").textContent)
        .toContain(`${nomen} mit der neuen Vorlage verknüpfen`);

      await modalName("Egal");
      await modalAbsenden();
      expect(queryPortal(".ant-modal .ant-alert-warning").textContent)
        .toContain(`Die Vorlage konnte nicht ${satz} erstellt werden. Versuch es bitte noch einmal.`);
    });
  }

  it("erklaert den fehlenden Ausgang mit dem Wort der Art", async () => {
    await mounten(false, null, VORLAGEN, "tasche");
    expect(query("[data-rolle='keine-positionen']").textContent)
      .toContain("Dafür braucht diese Tasche mindestens eine aktive Soll-Position.");
  });
});
