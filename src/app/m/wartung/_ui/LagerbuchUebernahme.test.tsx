// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { fillElement, clickElement, mount, unmount } from "@/app/m/qr/_lib/test-dom";

const aktion = vi.hoisted(() => vi.fn<(eingabe: unknown) => Promise<{ ok: true }>>(async () => ({ ok: true })));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../_actions/verwaltung", () => ({ lagerbuchUebernehmenAction: aktion }));

import { START } from "../_lib/startbestand";
import { LagerbuchWartende } from "./LagerbuchUebernahme";

afterEach(async () => { await unmount(); aktion.mockClear(); });

const geraet = (id: string, herkunft: "medizin" | "objekt" | "bz" | "sauerstoff") => ({ id, name: id, herkunft, mtkFaellig: herkunft === "medizin" ? "2027-03-01" : null, ortArt: "lager" as const, ort: "Lager", fach: "", hiorgId: "" });
const knopf = (text: string) => Array.from(document.querySelectorAll<HTMLElement>("button")).filter((b) => b.textContent === text).at(-1)!;
const gewaehlt = () => Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map((b) => b.textContent);
const haken = (id: string) => document.querySelector<HTMLElement>(`input[type="checkbox"][value="${id}"]`)!;

it("belegt nur bei Medizingeräten Sanität und Medizingerät vor und verlangt sonst den Wartungsplan", async () => {
  await mount(
    <App>
      <LagerbuchWartende
        geraete={[geraet("Defi", "medizin"), geraet("Trage", "objekt")]} gewaehlt={null}
        gruppen={[{ id: START.gruppe.technik, name: "Technik" }, { id: START.gruppe.sanitaet, name: "Sanität" }]}
        arten={[{ id: START.art.medizin, name: "Medizingeräte", einzahl: "Medizingerät", ikone: "heart-pulse" }]}
      />
    </App>,
  );
  expect(document.body.textContent).toContain("2 Geräte aus dem Lagerbuch bestätigen");
  await clickElement(knopf("Bestätigen"));
  expect(gewaehlt()).toEqual(["Technik"]);

  await clickElement(haken("Defi"));
  expect(gewaehlt()).toEqual(["Sanität", "Medizingeräte"]);
  expect(document.body.textContent).toContain("MTK fällig 01.03.2027");
  expect(document.getElementById("gw-lb-seriennr")).not.toBeNull();

  await clickElement(haken("Trage"));
  expect(gewaehlt()).toEqual(["Technik"]);
  expect(document.getElementById("gw-lb-seriennr")).toBeNull();
  await clickElement(knopf("Bestätigen"));
  expect(document.body.textContent).toContain("Wähl einen Wartungsplan.");
  expect(aktion).not.toHaveBeenCalled();
  // Die Ziele, zu denen der Knopf springt.
  expect(document.getElementById("gw-lb-ids")).not.toBeNull();
  expect(document.getElementById("gw-lb-artId")).not.toBeNull();

  // Umwählen: die Seriennummer des Defis gehört nicht an die Trage, und zurück ist sie noch da.
  const seriennr = () => document.querySelector<HTMLInputElement>("#gw-lb-seriennr")!;
  await clickElement(haken("Trage"));
  await fillElement(seriennr(), "S-1");
  await clickElement(haken("Trage"));
  await clickElement(haken("Defi"));
  expect(seriennr().value).toBe("");
  await clickElement(haken("Defi"));
  await clickElement(haken("Trage"));
  await clickElement(knopf("Bestätigen"));
  expect(aktion).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ids: ["Defi"], seriennr: "S-1", gruppeId: START.gruppe.sanitaet, artId: START.art.medizin }));
});

it("belegt je Bestand den eigenen Wartungsplan vor, gemischt nur die Gruppe; eine Flasche hat keine HiOrg-ID", async () => {
  await mount(
    <App>
      <LagerbuchWartende
        geraete={[geraet("Accu", "bz"), geraet("Flasche", "sauerstoff")]} gewaehlt={null}
        gruppen={[{ id: START.gruppe.technik, name: "Technik" }, { id: START.gruppe.sanitaet, name: "Sanität" }]}
        arten={[{ id: START.art.bz, name: "BZ-Geräte", einzahl: "BZ-Gerät", ikone: "water" }, { id: START.art.sauerstoff, name: "Sauerstoffflaschen", einzahl: "Sauerstoffflasche", ikone: "wind" }]}
      />
    </App>,
  );
  await clickElement(knopf("Bestätigen"));
  await clickElement(haken("Accu"));
  expect(gewaehlt()).toEqual(["Sanität", "BZ-Geräte"]);
  expect(document.getElementById("gw-lb-hiorgId")).not.toBeNull();
  await clickElement(haken("Flasche"));
  expect(gewaehlt()).toEqual(["Sanität"]);
  await clickElement(haken("Accu"));
  expect(gewaehlt()).toEqual(["Sanität", "Sauerstoffflaschen"]);
  expect(document.getElementById("gw-lb-seriennr")).not.toBeNull();
  expect(document.getElementById("gw-lb-hiorgId")).toBeNull();
});
