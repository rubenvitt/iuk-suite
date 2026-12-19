/**
 * Orte und Straßen zur Postleitzahl (IDA-480), über die Suite. Je PLZ einmal pro Programmlauf
 * gefragt; die Suite hält sie ohnehin vor. Ohne Antwort bleibt das Formular ohne Vorschläge.
 */
import { useEffect, useState } from "react";

import { befehle } from "../befehle";
import { PLZ_MUSTER } from "../logik/adresse";
import type { Adressen } from "../typen";

const geholt = new Map<string, Adressen>();

export function useAdressen(plz: string): Adressen | null {
  const [geladen, setGeladen] = useState<Adressen | null>(null);
  const gueltig = PLZ_MUSTER.test(plz);
  useEffect(() => {
    if (!gueltig || geholt.has(plz)) return;
    let aktiv = true;
    befehle.adressen(plz).then(
      (a) => {
        if (!a) return;
        geholt.set(plz, a);
        if (aktiv) setGeladen(a);
      },
      () => {},
    );
    return () => {
      aktiv = false;
    };
  }, [plz, gueltig]);
  if (!gueltig) return null;
  return geholt.get(plz) ?? (geladen?.plz === plz ? geladen : null);
}
