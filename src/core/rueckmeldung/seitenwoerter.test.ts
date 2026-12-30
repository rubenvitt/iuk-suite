import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { SEITENWOERTER } from "@/core/rueckmeldung/seitenwoerter";

/** Jeder feste Abschnitt auf dem Weg zu einer `page.tsx`; Gruppen `(…)` stehen nicht im Pfad, `[…]` sind Kennungen. */
function woerter(ordner: string, bisher: string[] = []): string[] {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "page.tsx") return bisher;
    if (!e.isDirectory() || e.name.startsWith("_")) return [];
    return woerter(join(ordner, e.name), /^[[(@]/.test(e.name) ? bisher : [...bisher, e.name]);
  });
}

it("kennt jedes feste Wort aus den Seitenpfaden", () => {
  const gefunden = [...new Set(woerter("src/app"))].sort();
  expect(gefunden).toContain("bearbeiten");
  const fehlt = gefunden.filter((wort) => !SEITENWOERTER.has(wort));
  expect(fehlt, "in `core/rueckmeldung/seitenwoerter.ts` ergänzen").toEqual([]);
});
