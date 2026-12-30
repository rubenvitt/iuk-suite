/** Was fahrzeuge im Hintergrund laufen lässt — gerufen nur aus `core/bootstrap.ts`: die Löschfrist für Mängelfotos (IDA-523). */
import { starteMangelfotoTakt } from "@/core/mangelfotos/frist";
import { getDb } from "../_db/client";
import { loescheAbgelaufeneFotos } from "./technik/fotoFrist";

export function starteFahrzeugeHintergrund(): void {
  starteMangelfotoTakt("fahrzeuge", (grenze) => loescheAbgelaufeneFotos(getDb(), grenze));
}
