import { describe, expect, it } from "vitest";
import { fachFolge, nachFachGruppieren, positionsFolge } from "./positionen";

/** IDA-434 — eine Fachfolge für Verwaltung, Check und Checkliste. */
const POS = (id: string, fachLabel: string, sort = 0) =>
  ({ id, fachLabel, sort, artikelName: id, handlagerFach: "" });

describe("Fachfolge", () => {
  it("sortiert natürlich: „Fach 2“ vor „Fach 10“", () => {
    expect(["Fach 10", "Fach 2", "Fach 1", "Arzttasche"].sort(fachFolge))
      .toEqual(["Arzttasche", "Fach 1", "Fach 2", "Fach 10"]);
  });

  it("ordnet im Fach nach `sort`, dann nach `id`", () => {
    const liste = [POS("c", "Fach 10"), POS("b", "Fach 2", 2), POS("a", "Fach 2", 2), POS("d", "Fach 2", 1)];
    expect([...liste].sort(positionsFolge).map((p) => p.id)).toEqual(["d", "a", "b", "c"]);
  });

  it("die Verwaltung gruppiert in derselben Folge", () => {
    const gruppen = nachFachGruppieren([POS("x", "Fach 10"), POS("y", "Fach 9")]);
    expect(gruppen.map((g) => g.fach)).toEqual(["Fach 9", "Fach 10"]);
  });
});
