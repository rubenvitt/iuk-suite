// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { ConfigProvider, Select } from "antd";
import { describe, expect, it } from "vitest";
import { AUSWAHL_VORGABEN, nachAnfang, optionTrifft, vorschlagSuche } from "./auswahl";

const sortiert = (begriff: string, labels: string[]) =>
  labels.map((label) => ({ label })).filter((o) => optionTrifft(begriff, o))
    .sort((a, b) => nachAnfang(a, b, { searchValue: begriff })).map((o) => o.label);

describe("Auswahlfelder filtern beim Tippen", () => {
  it("stellt den Anfang vor den Wortanfang und den vor die Mitte", () => {
    expect(sortiert("ta", ["Kontakt", "Große Tasche", "Tasche 1", "RTW"]))
      .toEqual(["Tasche 1", "Große Tasche", "Kontakt"]);
  });

  it("sucht in Beschriftung und Stichwort, nie in der Kennung", () => {
    expect(optionTrifft("ue-rk", { value: "x", label: "RTW 1", keywords: "UE-RK 1234" })).toBe(true);
    expect(optionTrifft("rtw 1234", { value: "x", label: "RTW 1", keywords: "UE-RK 1234" })).toBe(true);
    expect(optionTrifft("id-7", { value: "id-7", label: "RTW 1" })).toBe(false);
    expect(optionTrifft("rot", { value: "x", label: <span>Tasche <b>rot</b></span> })).toBe(true);
    expect(optionTrifft("fach", { value: "Fach 1" })).toBe(true);
  });

  it("zeigt zu einem schon gewählten Vorschlag wieder alle", () => {
    const suche = vorschlagSuche(["Fach 1", "Fach 2"]);
    expect(suche.filterOption("Fach 1", { value: "Fach 2" })).toBe(true);
    expect(suche.filterOption("2", { value: "Fach 1" })).toBe(false);
  });

  it("wirkt über den ConfigProvider auf ein Select ohne eigene Angabe", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const ort = document.body.appendChild(document.createElement("div"));
    const wurzel = createRoot(ort);
    await act(async () => wurzel.render(createElement(ConfigProvider, { select: AUSWAHL_VORGABEN },
      createElement(Select, { options: [{ value: "a", label: "A" }] }))));
    expect(ort.querySelector("input")?.readOnly).toBe(false);
    expect(ort.querySelector(".ant-select-show-search")).not.toBeNull();
    await act(async () => wurzel.unmount());
  });

  it("jedes AutoComplete sagt selbst, ob und wonach es filtert", () => {
    const dateien = readdirSync(join(process.cwd(), "src"), { recursive: true, encoding: "utf8" })
      .filter((d) => d.endsWith(".tsx") && !d.includes(".test."));
    const ohne = dateien.filter((d) => {
      const quelle = readFileSync(join(process.cwd(), "src", d), "utf8");
      return quelle.split("<AutoComplete").slice(1).some((rest) => !rest.slice(0, 1200).includes("showSearch={"));
    });
    expect(ohne).toEqual([]);
  });
});
