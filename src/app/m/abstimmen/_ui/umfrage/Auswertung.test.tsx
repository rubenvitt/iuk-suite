// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { SONSTIGES, type Antwortwert } from "../../_lib/umfrage/antworten";
import { werteAus } from "../../_lib/umfrage/auswertung";
import type { Frage } from "../../_lib/umfrage/fragen";

vi.mock("@/core/charts/BarChart", () => ({ BarChart: ({ data }: { data: unknown[] }) => <div data-balken={data.length} /> }));

const { Auswertung } = await import("./Auswertung");

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
});

describe("Auswertung", () => {
  it("zwei gleich lautende Optionen: beide Zeilen stehen da, ohne Schlüsselkollision", async () => {
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    const fragen: Frage[] = [
      {
        id: "f1",
        art: "einfach",
        titel: "Wohin?",
        pflicht: false,
        optionen: [
          { id: "o1", text: "Nord" },
          { id: "o2", text: "Nord" },
        ],
        sonstiges: true,
      },
    ];
    const antworten: Record<string, Antwortwert>[] = [{ f1: "o1" }, { f1: "o2" }, { f1: "o2" }, { f1: { option: SONSTIGES, sonstiges: "Nord" } }];
    await mount(<Auswertung fragen={fragen} auswertung={werteAus(fragen, antworten)} anzahl={antworten.length} />);

    const zeilen = queryAll('ul[aria-label="Zahlen"] li').map((li) => li.textContent);
    expect(zeilen).toEqual(["Nord1", "Nord2", "Sonstiges1"]);
    expect(fehler.mock.calls.flat().join(" ")).not.toMatch(/same key/);
  });
});
