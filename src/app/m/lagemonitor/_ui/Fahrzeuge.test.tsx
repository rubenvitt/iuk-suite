// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { mount, query, queryAll, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";

const anlegen = vi.hoisted(() => vi.fn());
vi.mock("../_actions/verwaltung", () => ({ fahrzeugAnlegenAction: anlegen, fahrzeugEntfernenAction: vi.fn() }));

import { Fahrzeuge } from "./Fahrzeuge";

afterEach(unmount);

it("markiert genau die Felder, die der Server ablehnt (IDA-537)", async () => {
  const satz = "Bitte ein Zeichen wählen.";
  anlegen.mockResolvedValue({ ok: false, fehler: satz, feldFehler: { zeichen: satz } });
  await mount(<App><Fahrzeuge liste={[]} auswahl={{ stamm: [], zeichen: [], zugaenge: [] }} /></App>);
  await submitForm();
  const markiert = queryAll("[aria-invalid=true]");
  expect(markiert.map((x) => x.getAttribute("aria-label"))).toEqual(["Taktisches Zeichen"]);
  expect(document.getElementById(markiert[0].getAttribute("aria-describedby")!)?.textContent).toBe(satz);
  expect(query("[role=alert]").textContent).toBe(satz);
});
