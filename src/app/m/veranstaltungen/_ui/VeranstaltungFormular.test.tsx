// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { clickElement, fillElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const speichern = vi.hoisted(() => vi.fn());
vi.mock("../_actions/veranstaltung", () => ({ veranstaltungSpeichernAction: speichern, veranstaltungLoeschenAction: vi.fn() }));

import type { VeranstaltungDTO } from "../_lib/typen";
import { VeranstaltungFormular } from "./VeranstaltungFormular";

afterEach(unmount);

it("markiert jedes abgelehnte Feld, bis es geändert wird (IDA-537)", async () => {
  const satz = "Der Ort darf höchstens 120 Zeichen lang sein.";
  speichern.mockResolvedValue({ ok: false, fehler: satz, feldFehler: { ort: satz } });
  const v = { id: "v1", name: "Stadtfest", art: "sanitaetsdienst", status: "angefragt", ort: "Markt", veranstalter: "", von: 0, bis: 3_600_000, bemerkung: "" } as unknown as VeranstaltungDTO;
  await mount(<App><VeranstaltungFormular veranstaltung={v} darfLoeschen={false} onFertig={() => {}} /></App>);
  await clickElement(queryAll<HTMLButtonElement>("button").find((b) => b.textContent === "Speichern")!);
  const ort = query<HTMLInputElement>("input[aria-invalid=true]");
  expect(ort.value).toBe("Markt");
  expect(document.getElementById(ort.getAttribute("aria-describedby")!)?.textContent).toBe(satz);
  await fillElement(ort, "Halle");
  expect(queryAll("input[aria-invalid=true]")).toHaveLength(0);
  expect(ort.value).toBe("Halle");
});
