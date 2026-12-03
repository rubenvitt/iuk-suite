"use server";

import { auth } from "@/core/auth";
import { gesehenNach, neuigkeitenFuer } from "@/app/m/portal/_lib/neuigkeiten/auswahl";
import { merkeModulNeuigkeitenGesehen } from "@/app/m/portal/_lib/vorlieben";

/**
 * Merkt, dass die Person die Neuigkeiten des Moduls `modul` gelesen hat — aufgerufen vom Hinweis in
 * der Shell, sobald er aufgeklappt oder geschlossen wird.
 *
 * Der Aufruf bringt nur den Modul-Key mit. Person und Notizen löst der Server aus der Sitzung auf
 * (`neuigkeitenFuer`): ein Key, zu dem die Person keine Notiz sehen darf, ergibt keinen Stand und
 * schreibt nichts. Gemerkt wird der Stand über ALLE sichtbaren Notizen des Moduls, nicht nur die
 * gezeigten drei — „Gelesen" gilt für den Hinweis als Ganzes.
 *
 * Kein Audit-Kontext: eine Bedienvorliebe der eigenen Person (`coverage-manifest.json`).
 */
export async function merkeModulNeuigkeitenGelesenAction(modul: unknown): Promise<void> {
  if (typeof modul !== "string") return;
  const session = await auth();
  const personId = session?.user?.id;
  if (!personId) return;
  const stand = gesehenNach(neuigkeitenFuer(session.user.groups ?? null).filter((n) => n.modul === modul));
  if (!stand) return;
  merkeModulNeuigkeitenGesehen(personId, modul, stand);
}
