"use client";

import { useEffect, useState, type FormEvent, type RefObject } from "react";

/**
 * Die Sätze der Action am Feld, bis es geändert wird (IDA-537): `useActionState` hält seinen Zustand bis
 * zum nächsten Absenden. `beiEingabe` gehört ans `<form>`. Nach einer Ablehnung springt der Fokus auf das
 * erste markierte Feld. `zustand` ist der Zustand der Action, `karte` seine Feldfehler.
 */
export function useFeldMarken(
  zustand: object,
  karte: Record<string, string>,
  formular?: RefObject<HTMLFormElement | null>,
) {
  const [geaendert, setGeaendert] = useState<{ stand: object; felder: string[] }>({ stand: zustand, felder: [] });
  const weg = geaendert.stand === zustand ? geaendert.felder : [];

  useEffect(() => {
    formular?.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [zustand, formular]);

  const aendern = (feld: string): void => {
    if (!(feld in karte) || weg.includes(feld)) return;
    setGeaendert((vorher) => ({ stand: zustand, felder: [...(vorher.stand === zustand ? vorher.felder : []), feld] }));
  };
  return {
    fehler: (feld: string): string | undefined => (weg.includes(feld) ? undefined : karte[feld]),
    aendern,
    beiEingabe: (ereignis: FormEvent<HTMLFormElement>) => aendern((ereignis.target as HTMLInputElement).name ?? ""),
  };
}
