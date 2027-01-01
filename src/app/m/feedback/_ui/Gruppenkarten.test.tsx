// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";

vi.mock("../actions", () => ({ createGroupAction: vi.fn() }));

import { createGroupAction } from "../actions";
import { Gruppenkarten } from "./Gruppenkarten";
import { clickElement, fillElement, mount, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";

afterEach(unmount);

it("zeigt eine abgelehnte Gruppe am Feld und behält die Eingaben (IDA-537)", async () => {
  const satz = "Diese Kennung hat schon eine andere Gruppe. Nimm eine andere.";
  vi.mocked(createGroupAction).mockResolvedValue({
    ok: false, fieldErrors: { slug: satz }, values: { name: "Nord", slug: "nord", closeAfterHours: "" },
  });
  await mount(<Gruppenkarten gruppen={[]} istAdmin />);
  await clickElement([...document.querySelectorAll("button")].find((b) => b.textContent === "+ Neue Gruppe")!);
  await fillElement(queryPortal<HTMLInputElement>('input[name="name"]'), "Nord");
  await act(async () => queryPortal<HTMLFormElement>("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

  const feld = queryPortal<HTMLInputElement>('input[name="slug"]');
  expect(feld.getAttribute("aria-invalid")).toBe("true");
  expect(queryPortal(`#${feld.getAttribute("aria-describedby")}`).textContent).toBe(satz);
  expect(queryPortal<HTMLInputElement>('input[name="name"]').value).toBe("Nord");
  expect(document.activeElement).toBe(feld);

  await fillElement(feld, "nord-2");
  expect(queryPortal('input[name="slug"]').getAttribute("aria-invalid")).toBeNull();
});
