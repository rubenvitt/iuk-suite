import { describe, expect, it } from "vitest";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { stammZurEinheit } from "./technikUebergang";

const f = (id: string, funkkenner: string, kennzeichen: string | null, aktiv = true): BereitgestelltesFahrzeug =>
  ({ id, art: "fahrzeug", typ: "KDOW", funkrufname: `Rotkreuz ${funkkenner}`, funkkenner, kennzeichen, standort: "Uelzen", aktiv });
const STAMM = [f("a", "99-10-3", "UE-RK 9115"), f("b", "99-10-4", "UE-RK ?"), f("c", "99-10-5", "UE-RK 9116", false)];

describe("stammZurEinheit (IDA-493)", () => {
  it.each([
    ["Kennzeichen, anders geschrieben", "Rucksack", "ue rk-9115", "a"],
    ["Funkkenner als Name", "99-10-4", null, "b"],
    ["Kurzname", "KDOW 99-10-4", null, "b"],
    ["das Kennzeichen geht vor dem Namen", "99-10-4", "UE-RK 9115", "a"],
    ["Platzhalter-Kennzeichen", "Rucksack", "UE-RK !", null],
    ["außer Dienst", "99-10-5", "UE-RK 9116", null],
    ["Funkkenner nur als Teil des Namens", "Rucksack 99-10-3", null, null],
    ["leer", "", null, null],
  ])("%s", (_, name, kennung, erwartet) => {
    expect(stammZurEinheit({ name, kennung }, STAMM)).toBe(erwartet);
  });
  it("zwei Fahrzeuge mit demselben Kennzeichen sind keins", () => {
    expect(stammZurEinheit({ name: "99-10-3", kennung: "UE-RK 9115" }, [...STAMM, f("d", "99-10-6", "UE-RK 9115")])).toBeNull();
  });
});
