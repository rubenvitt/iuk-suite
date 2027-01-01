// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const vorschau = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../_actions/verwaltung", () => ({ vorschauAction: vorschau, uebernehmenAction: vi.fn() }));

import { Abgleich } from "./Abgleich";

afterEach(unmount);

it("markiert das abgelehnte Gruppenfeld (IDA-537)", async () => {
  const satz = "Ein Gruppenname darf höchstens 80 Zeichen lang sein.";
  vorschau.mockResolvedValue({ ok: false, fehler: satz, feldFehler: { "gruppenAus.0": satz } });
  await mount(<App><Abgleich start={{ status: ["aktiv"], gruppenEin: [], gruppenAus: ["Passive"] }} quelle="demo" /></App>);
  await clickElement(queryAll<HTMLButtonElement>("button").find((b) => b.textContent?.startsWith("Vorschau"))!);
  expect(queryAll("[aria-invalid=true]").map((x) => x.id)).toEqual(["gruppen-aus"]);
  expect(query("#gruppen-aus-fehler").textContent).toBe(satz);
});
