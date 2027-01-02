// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { PngEtiketten } from "./PngEtiketten";

// jsdom hat keine Leinwand.
const gibAus = vi.hoisted(() => vi.fn());
vi.mock("./etikettPng", async (echt) => ({
  ...(await echt<typeof import("./etikettPng")>()), etikettPng: async () => new Blob(["x"]), gibAus,
}));

const ETIKETTEN = ["A", "B"].map((name) => ({ art: "fach" as const, id: name, name }));
const knopf = (text: string) => queryAll("button").find((b) => b.textContent!.startsWith(text)) as HTMLButtonElement;
const namen = () => (gibAus.mock.lastCall![0] as File[]).map((d) => d.name);

beforeEach(async () => {
  gibAus.mockReset();
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => undefined;
  await mount(<PngEtiketten etiketten={ETIKETTEN} hinweis="Hinweis" />);
  await vi.waitFor(() => expect(queryAll("img")).toHaveLength(2));
});
afterEach(() => unmount());

describe("PngEtiketten", () => {
  it("gibt zu Beginn jedes Etikett als eigene Datei aus", async () => {
    await clickElement(knopf("Als PNG"));
    expect(namen()).toEqual(["Fach A.png", "Fach B.png"]);
  });

  it("gibt nur die gewählten aus, ohne Auswahl nichts", async () => {
    await clickElement(query("input[aria-label='A auswählen']"));
    await clickElement(knopf("Als PNG"));
    expect(namen()).toEqual(["Fach B.png"]);
    await clickElement(knopf("Keine"));
    expect(knopf("Als PNG").disabled).toBe(true);
    await clickElement(knopf("Alle"));
    expect(knopf("Als PNG").textContent).toBe("Als PNG speichern (2)");
  });
});
