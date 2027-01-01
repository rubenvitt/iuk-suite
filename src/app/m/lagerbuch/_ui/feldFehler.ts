"use client";

import { useId } from "react";
import type { FormInstance } from "antd";

type FeldFehler = Record<string, string>;

/** Der Fokus darf umziehen, wenn er weg ist oder noch auf dem Absende-Knopf steht (Falle 24). */
function fokusFrei(): boolean {
  const aktiv = document.activeElement;
  return !aktiv || aktiv === document.body || !aktiv.isConnected || aktiv.tagName === "BUTTON";
}

/** Erst nach dem Rendern: während des Speicherns ist das Formular gesperrt. */
export function fokusNachSpeichern(setzen: () => void): void {
  setTimeout(() => {
    if (typeof document !== "undefined" && fokusFrei()) setzen();
  }, 50);
}

/**
 * IDA-537: die Feldsätze einer Action an die Felder eines antd-Formulars.
 * `zuordnung` übersetzt einen Pfad der Action in den Feldnamen; ohne Eintrag zählt der letzte Pfadteil.
 */
export function markiereFelder<W>(
  form: FormInstance<W> | null,
  feldFehler: FeldFehler | undefined,
  zuordnung: Record<string, string> = {},
): void {
  if (!form || !feldFehler) return;
  const felder = Object.entries(feldFehler).map(([pfad, satz]) => ({
    name: zuordnung[pfad] ?? pfad.split(".").at(-1)!,
    errors: [satz],
  }));
  if (felder.length === 0) return;
  form.setFields(felder as unknown as Parameters<typeof form.setFields>[0]);
  fokusNachSpeichern(() => {
    for (const { name } of felder) {
      const feld = name as Parameters<typeof form.focusField>[0];
      if (!form.getFieldInstance(feld)) continue;
      form.focusField(feld);
      return;
    }
  });
}

/** Für `onValuesChange`: ohne eigene Regel bliebe der Satz der Action am geänderten Feld stehen. */
export function loescheMarkierung<W>(form: FormInstance<W> | null, geaendert: object): void {
  if (!form) return;
  const namen = Object.keys(geaendert) as Parameters<typeof form.getFieldError>[0][];
  const markiert = namen.filter((name) => form.getFieldError(name).length > 0);
  if (markiert.length === 0) return;
  form.setFields(markiert.map((name) => ({ name, errors: [] })) as unknown as Parameters<typeof form.setFields>[0]);
}

/** Die Feldsätze ohne die eben geänderten Felder. */
export function ohneFelder(feldFehler: FeldFehler, geaendert: object): FeldFehler {
  const rest = Object.entries(feldFehler).filter(([name]) => !(name in geaendert));
  return Object.keys(feldFehler).length === rest.length ? feldFehler : Object.fromEntries(rest);
}

/** Für Felder ohne antd-Formular: die Eigenschaften der Eingabe und was `FeldSatz` darunter zeigt. */
export function useFeldMarkierung(fehler: string | undefined) {
  const id = useId();
  return {
    id,
    satz: fehler,
    eingabe: fehler
      ? { status: "error" as const, "aria-invalid": true, "aria-describedby": id }
      : {},
  };
}
