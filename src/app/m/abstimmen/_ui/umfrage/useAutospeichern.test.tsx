// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, query, rerender, unmount } from "@/app/m/qr/_lib/test-dom";
import { useAutospeichern, type Vorbereitet } from "./useAutospeichern";

const RUHE = 800;
const speichere = vi.fn<(d: string) => Promise<{ ok: true }>>();

/** `vorbereite` hängt hier an `modus` — wie im Baukasten an Status und Basis, die per Router-Refresh wechseln. */
function Probe({ wert, modus }: { wert: string; modus: "wartet" | "geht" }) {
  const { stand } = useAutospeichern<string, string>({
    wert,
    ruheMs: RUHE,
    vorbereite: (w): Vorbereitet<string> => (modus === "wartet" ? { grund: "noch nicht" } : { daten: w }),
    speichere,
  });
  return <p data-rolle="stand">{stand.status}</p>;
}

const warte = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  speichere.mockReset().mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

describe("useAutospeichern", () => {
  it("ändert sich nur, was `vorbereite` liefert (Statuswechsel per Refresh), wird nachgespeichert", async () => {
    await mount(<Probe wert="x" modus="wartet" />);
    await warte(RUHE);
    expect(query("[data-rolle='stand']").textContent).toBe("wartet");
    expect(speichere).not.toHaveBeenCalled();

    // Der Wert bleibt gleich, nur die Vorbereitung ändert sich — der Wert-Schlüssel allein merkt das nicht.
    await rerender(<Probe wert="x" modus="geht" />);
    await warte(RUHE);
    expect(speichere).toHaveBeenCalledWith("x");
    expect(query("[data-rolle='stand']").textContent).toBe("gespeichert");
  });
});
