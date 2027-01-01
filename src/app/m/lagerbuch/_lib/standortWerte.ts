import { einheitNamen, type Einheitenart } from "./konstanten";

/** Eine Wahl in einer Pillenreihe (`_ui/Pillen.tsx`). */
export type Pille<T extends string = string> = { wert: T; text: string; zahl?: number };

/** Lagerorte als Pillen: erst die Einheiten, dann die Lager, der Name allein, außer er kommt doppelt vor. */
export function standortWerte(
  orte: readonly { id: string; name: string; typ: "lager" | "fahrzeug"; kennung: string | null; einheitenart: Einheitenart | null }[],
): Pille[] {
  const namen = einheitNamen(orte);
  return [...orte].sort((a, b) => Number(a.typ === "lager") - Number(b.typ === "lager")).map((o) => ({ wert: o.id, text: namen.get(o.id)! }));
}
