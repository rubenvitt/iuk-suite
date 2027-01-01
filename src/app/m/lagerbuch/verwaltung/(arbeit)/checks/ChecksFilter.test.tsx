// @vitest-environment jsdom

import { act } from "react";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  exists,
  fill,
  mount,
  query,
  queryAll,
  unmount,
} from "@/app/m/qr/_lib/test-dom";

const mocks = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/verwaltung/checks",
}));

import { ChecksFilter } from "./ChecksFilter";
import { optionTrifft } from "@/core/formular/auswahl";
import { AUSWAHL_VORGABEN } from "@/core/formular/auswahl";
import { ConfigProvider } from "antd";

const FAHRZEUGE = [
  { id: "rtw-1", name: "RTW 1", kennung: "UE-RK 1234", einheitenart: "fahrzeug" as const },
  { id: "mtw-1", name: "MTW 1", kennung: "UE-MT 9", einheitenart: "fahrzeug" as const },
  /*
   * DRK-309 — eine TASCHE, deren Name das Wort „Tasche" NICHT enthaelt und
   * die keine Kennung traegt. Beides ist Absicht: nur so unterscheidet der
   * Test die Suche nach der ART von der Suche nach dem NAMEN, und nur so
   * faellt auf, dass `keywords` aus `kennung` allein fuer eine Tasche leer
   * waere.
   */
  { id: "ta-1", name: "Rucksack Betreuung", kennung: null, einheitenart: "tasche" as const },
];

async function warte(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0));
  });
}

function knopfMitText(text: string): HTMLElement {
  const knopf = queryAll<HTMLElement>("button")
    .find((element) => (element.textContent ?? "").includes(text));
  if (!knopf) throw new Error(`Knopf nicht gefunden: ${text}`);
  return knopf;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/verwaltung/checks");
});

afterEach(async () => {
  await unmount();
});

describe("ChecksFilter", () => {
  it("ist eine Client-Insel mit zwei unabhängigen DatePickern und keinem RangePicker", async () => {
    await mount(
      <ChecksFilter fz="" von="" bis="" mitOffenen={false} fahrzeuge={FAHRZEUGE} hinweise={[]} />,
    );

    expect(queryAll(".ant-picker")).toHaveLength(2);
    expect(exists(".ant-picker-range")).toBe(false);
    expect(query<HTMLInputElement>("[aria-label='Zeitraum von']")).toBeTruthy();
    expect(query<HTMLInputElement>("[aria-label='Zeitraum bis']")).toBeTruthy();
    // IDA-380 — sichtbar „von"/„bis", nicht zweimal antds „Datum auswählen".
    expect(query<HTMLInputElement>("[aria-label='Zeitraum von']").placeholder).toBe("von");
    expect(query<HTMLInputElement>("[aria-label='Zeitraum bis']").placeholder).toBe("bis");

    const pfad = "src/app/m/lagerbuch/verwaltung/(arbeit)/checks/ChecksFilter.tsx";
    const source = ts.createSourceFile(
      pfad,
      readFileSync(pfad, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const erste = source.statements[0];
    expect(ts.isExpressionStatement(erste)
      && ts.isStringLiteral(erste.expression)
      && erste.expression.text).toBe("use client");
  });

  it("filtert das Fahrzeug-Select über Name und Kennzeichen", async () => {
    expect(optionTrifft("rtw", {
      value: "rtw-1", label: "RTW 1", keywords: "UE-RK 1234",
    })).toBe(true);
    expect(optionTrifft("ue-rk", {
      value: "rtw-1", label: "RTW 1", keywords: "UE-RK 1234",
    })).toBe(true);
    expect(optionTrifft("mtw", {
      value: "rtw-1", label: "RTW 1", keywords: "UE-RK 1234",
    })).toBe(false);

    /*
     * ⚠️ „tasche" MUSS EINE TASCHE FINDEN, DEREN NAME DAS WORT NICHT TRAEGT
     * (DRK-309, Reviewrunde 2). Sonst ist die Suche nach der Art nicht von der
     * Suche nach dem Namen zu unterscheiden — und eine Tasche ohne Kennung
     * hatte vorher UEBERHAUPT keine Suchworte.
     */
    expect(optionTrifft("tasche", {
      value: "ta-1", label: "Rucksack Betreuung", keywords: "Tasche",
    })).toBe(true);
    expect(optionTrifft("tasche", {
      value: "rtw-1", label: "RTW 1", keywords: "UE-RK 1234 Fahrzeug",
    })).toBe(false);

    await mount(
      <ConfigProvider select={AUSWAHL_VORGABEN}><ChecksFilter fz="" von="" bis="" mitOffenen={false} fahrzeuge={FAHRZEUGE} hinweise={[]} /></ConfigProvider>,
    );
    const auswahl = query<HTMLInputElement>("[aria-label='Einheit']");
    await act(async () => {
      auswahl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await fill("[aria-label='Einheit']", "UE-RK");
    await warte();

    const optionen = () => Array.from(
      document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"),
    ).map((option) => option.textContent);
    // DRK-309, Reviewrunde 8: Das Label nennt Art und Kennung — Namen sind in
    // `lagerorte` nicht eindeutig, und eine Option aus blossem Namen liesse
    // zwei Einheiten als dieselbe Zeile erscheinen.
    expect(optionen()).toEqual(["RTW 1 · Fahrzeug · UE-RK 1234"]);

    /*
     * ⚠️ UND JETZT UEBER DAS ECHTE FELD, NICHT UEBER SELBSTGEBAUTE
     * `keywords` (DRK-309, Reviewrunde 2). Die Zusicherungen oben pruefen den
     * FILTER; dass die Komponente die Art auch WIRKLICH in die Suchworte
     * schreibt, sagen sie nicht — und genau diese Luecke war der Befund: ein
     * Kommentar an der Aufrufstelle versprach die Suche, waehrend `keywords`
     * allein aus `kennung` entstand. Die Tasche traegt hier weder das Wort im
     * Namen noch eine Kennung; faellt der Aufbau zurueck, findet „tasche"
     * nichts.
     */
    await fill("[aria-label='Einheit']", "tasche");
    await warte();
    expect(optionen()).toEqual(["Rucksack Betreuung · Tasche"]);
  });

  it("zeigt verworfene Datumsgrenzen als gekanteten Text und nicht als Fehler-Alert", async () => {
    await mount(
      <ChecksFilter
        fz=""
        von=""
        bis=""
        mitOffenen={false}
        fahrzeuge={[]}
        hinweise={["Das Datum in der Adresse ist ungültig und wurde ignoriert."]}
      />,
    );

    expect(document.body.textContent).toContain("ungültig und wurde ignoriert");
    expect(exists(".ant-alert-error")).toBe(false);
    expect(exists("[data-rolle='filterhinweis']")).toBe(true);
  });

  it("bietet auch für einen verworfenen URL-Wert einen sichtbaren Reset an", async () => {
    window.history.replaceState({}, "", "/verwaltung/checks?von=unsinn");
    await mount(
      <ChecksFilter
        fz=""
        von=""
        bis=""
        mitOffenen={false}
        fahrzeuge={[]}
        hinweise={["Das Datum in der Adresse ist ungültig und wurde ignoriert."]}
      />,
    );

    await clickElement(knopfMitText("Zurücksetzen"));

    expect(mocks.replace).toHaveBeenCalledWith(
      "/verwaltung/checks",
      { scroll: false },
    );
  });

  it("schreibt eine Fahrzeugauswahl mit den übrigen Filterwerten in die URL", async () => {
    await mount(
      <ChecksFilter fz="" von="2026-08-01" bis="" mitOffenen={false} fahrzeuge={FAHRZEUGE} hinweise={[]} />,
    );
    const auswahl = query<HTMLInputElement>("[aria-label='Einheit']");
    await act(async () => {
      auswahl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await warte();
    const option = Array.from(
      document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"),
    ).find((element) => (element.textContent ?? "").includes("RTW 1"));
    if (!option) throw new Error("Fahrzeugoption RTW 1 fehlt");
    await clickElement(option);

    expect(mocks.replace).toHaveBeenCalledWith(
      "/verwaltung/checks?fz=rtw-1&von=2026-08-01",
      { scroll: false },
    );
  });

  it("schreibt den Schalter für laufende Checks in die URL", async () => {
    /**
     * DRK-196 — DER EINZIGE WEG ZU EINEM LAUFENDEN CHECK. Diese Liste ist der
     * einzige Link auf die Detailseite; ohne den Schalter waeren importierte
     * offene Checks ueber die Oberflaeche gar nicht mehr erreichbar.
     */
    window.history.replaceState({}, "", "/verwaltung/checks");
    await mount(
      <ChecksFilter fz="" von="" bis="" mitOffenen={false} fahrzeuge={FAHRZEUGE} hinweise={[]} />,
    );
    const schalter = query<HTMLInputElement>(".ant-checkbox-input");
    await clickElement(schalter);

    expect(mocks.replace).toHaveBeenCalledWith(
      "/verwaltung/checks?offen=1",
      { scroll: false },
    );
  });

  it("nimmt den Schalter bei jedem anderen Filterschritt mit", async () => {
    /**
     * ⚠️ DIE HAELFTE, DIE EINE REINE KLICKPRUEFUNG DURCHLIESSE: `useUrlFilter`
     * entfernt jeden LEEREN Wert aus der Adresse. Faehrt der Schalter nicht in
     * jedem Patch mit, loescht ihn die naechste Zielwahl still — die Liste
     * springt dann ohne Zutun auf „nur abgeschlossene" zurueck.
     */
    window.history.replaceState({}, "", "/verwaltung/checks?offen=1");
    await mount(
      <ChecksFilter fz="" von="" bis="" mitOffenen fahrzeuge={FAHRZEUGE} hinweise={[]} />,
    );
    const auswahl = query<HTMLInputElement>("[aria-label='Einheit']");
    await act(async () => {
      auswahl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    await warte();
    const option = Array.from(
      document.body.querySelectorAll<HTMLElement>(".ant-select-item-option"),
    ).find((element) => (element.textContent ?? "").includes("RTW 1"));
    if (!option) throw new Error("Fahrzeugoption RTW 1 fehlt");
    await clickElement(option);

    expect(mocks.replace).toHaveBeenCalledWith(
      "/verwaltung/checks?offen=1&fz=rtw-1",
      { scroll: false },
    );
  });

  it("setzt alle URL-Filter über einen echten sichtbaren Button zurück", async () => {
    window.history.replaceState(
      {},
      "",
      "/verwaltung/checks?fz=rtw-1&von=2026-08-01&bis=2026-08-07",
    );
    await mount(
      <ChecksFilter
        fz="rtw-1"
        von="2026-08-01"
        bis="2026-08-07"
        mitOffenen={false}
        fahrzeuge={FAHRZEUGE}
        hinweise={[]}
      />,
    );

    await clickElement(knopfMitText("Zurücksetzen"));

    expect(mocks.replace).toHaveBeenCalledWith(
      "/verwaltung/checks",
      { scroll: false },
    );
  });

  it("blendet den Reset ohne wirksamen Filter aus", async () => {
    await mount(
      <ChecksFilter fz="" von="" bis="" mitOffenen={false} fahrzeuge={FAHRZEUGE} hinweise={[]} />,
    );

    expect(queryAll("button").some((button) => button.textContent === "Zurücksetzen"))
      .toBe(false);
  });
});
