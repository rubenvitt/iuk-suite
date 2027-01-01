// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { Einwurf } from "./Einwurf";
import { fill, mount, query, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";

afterEach(unmount);

it("markiert die leere Mitteilung, bis jemand schreibt (IDA-537)", async () => {
  await mount(
    <Einwurf aktion={vi.fn(async () => ({ ok: false as const, fehler: "leer" as const }))} themen={["Lob"]} leser={null}
      leserOder={null} schrift="" abholen="/abholen" turnstile={null} />,
  );
  await submitForm();
  const feld = query("#mitteilung");
  expect(feld.getAttribute("aria-invalid")).toBe("true");
  expect(query(`#${feld.getAttribute("aria-describedby")}`).textContent).toBe("Es fehlt noch deine Mitteilung.");
  expect(document.activeElement).toBe(feld);
  await fill("#mitteilung", "Danke");
  expect(query("#mitteilung").getAttribute("aria-invalid")).toBeNull();
  expect(document.querySelector("#einwurf-fehler")).toBeNull();
});
