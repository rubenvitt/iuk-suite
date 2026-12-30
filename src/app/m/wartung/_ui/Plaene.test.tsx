// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { clickElement, mount, unmount } from "@/app/m/qr/_lib/test-dom";

const anlegen = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./usePlanAnlegen", () => ({ usePlanAnlegen: () => anlegen }));

import type { ArtDTO } from "../_lib/typen";
import { VORLAGEN } from "../_lib/vorlagen";
import { Plaene } from "./Plaene";

afterEach(async () => { await unmount(); });

const plan = (name: string) => ({ id: name, name, einzahl: name, ikone: "computer", stundenPflicht: false, kiste: false, geraete: 1, schritte: [], pruefungen: [] }) as unknown as ArtDTO;
const vorlagen = () => [...document.querySelectorAll("[data-vorlage]")].map((e) => e.getAttribute("data-vorlage"));

it("bietet eine Vorlage nicht mehr an, wenn es den Plan schon gibt, und lässt leere Bereiche weg", async () => {
  await mount(<App><Plaene plaene={[plan("Computer")]} katalog={[]} heute="2026-12-30" /></App>);
  expect(vorlagen()).toEqual(VORLAGEN.map((v) => v.id).filter((id) => id !== "computer"));
  await unmount();
  const pc = VORLAGEN.filter((v) => v.bereich === "Computer und Software").map((v) => plan(v.name));
  await mount(<App><Plaene plaene={pc} katalog={[]} heute="2026-12-30" /></App>);
  expect(document.querySelector('[aria-label="Bereich"]')?.textContent).not.toContain("Computer und Software");
});

it("jede Vorlage hat einen eigenen Namen", () => {
  expect(new Set(VORLAGEN.map((v) => v.name)).size).toBe(VORLAGEN.length);
});

it("ein Tipp auf eine Vorlage zeigt sie nur, erst „Übernehmen“ legt den Plan an", async () => {
  await mount(<App><Plaene plaene={[]} katalog={[]} heute="2026-12-30" /></App>);
  await clickElement(document.querySelector('[data-vorlage="computer"]')!);
  expect(anlegen).not.toHaveBeenCalled();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Outlook-Anmeldung");
  await clickElement([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Übernehmen")!);
  expect(anlegen).toHaveBeenCalledWith(expect.objectContaining({ name: "Computer" }), "Computer angelegt");
});
