import { expect, it } from "vitest";
import { JE_FREIGABE_WARTEND, mitPruefplatz, PRUEF_PARALLEL, WARTEND_MAX } from "./pruefPlatz";

const ruhe = () => new Promise((r) => setTimeout(r, 0));

/** Prüfungen, die erst auf Zuruf enden. */
function pruefstand() {
  const offen: { id: string; ende: () => void }[] = [];
  const starte = (id: string) => mitPruefplatz(id, () => new Promise<string>((r) => offen.push({ id, ende: () => r(id) })));
  const leere = async () => { for (await ruhe(); offen.length > 0; await ruhe()) offen.shift()!.ende(); };
  return { offen, starte, leere };
}

it("je Freigabe läuft eine Prüfung, insgesamt laufen höchstens zwei; alle Wartenden kommen dran", async () => {
  const p = pruefstand();
  const alle = ["a", "a", "a", "b", "c"].map(p.starte);
  await ruhe();
  expect(PRUEF_PARALLEL).toBe(2);
  expect(p.offen.map((o) => o.id)).toEqual(["a", "b"]);
  p.offen.pop()!.ende();
  await ruhe();
  expect(p.offen.map((o) => o.id)).toEqual(["a", "c"]);
  await p.leere();
  expect(await Promise.all(alle)).toEqual(["a", "a", "a", "b", "c"]);
});

it("eine geflutete Freigabe wird abgewiesen, eine andere kommt sofort dran", async () => {
  const p = pruefstand();
  const flut = Array.from({ length: JE_FREIGABE_WARTEND + 5 }, () => p.starte("a"));
  const andere = p.starte("b");
  await ruhe();
  expect(p.offen.map((o) => o.id)).toEqual(["a", "b"]);
  await p.leere();
  expect((await Promise.all(flut)).filter((r) => r === null)).toHaveLength(4);
  expect(await andere).toBe("b");
});

it("auch über viele Freigaben ist die Schlange begrenzt", async () => {
  const p = pruefstand();
  const alle = Array.from({ length: PRUEF_PARALLEL + WARTEND_MAX + 3 }, (_, i) => p.starte(`f${i}`));
  await p.leere();
  expect((await Promise.all(alle)).filter((r) => r === null)).toHaveLength(3);
});

it("eine gescheiterte Prüfung gibt ihren Platz frei", async () => {
  await expect(mitPruefplatz("a", async () => { throw new Error("kaputt"); })).rejects.toThrow("kaputt");
  expect(await mitPruefplatz("a", async () => 1)).toBe(1);
});
