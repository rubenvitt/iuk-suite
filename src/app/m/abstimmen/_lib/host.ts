import { notFound } from "next/navigation";
import { moduleForHost } from "@/core/registry";
import { resolveHost } from "@/core/routing";

/**
 * Der Host-Riegel des Moduls (Vorbild `veranstaltungen/_lib/host.ts`). `abstimmen` ist `requiresAuth: false`
 * (öffentliche Teilpfade), `/m/abstimmen/*` ist auf jedem Suite-Host erreichbar; die Verwaltung gehört an den Modul-Host.
 */
export function istAbstimmenHost(headers: Headers): boolean {
  return moduleForHost(resolveHost(headers))?.key === "abstimmen";
}

/** Für Layouts und Seiten, als erste Anweisung. notFound statt 403: die Existenz des Pfads bleibt verborgen. */
export function requireAbstimmenHost(headers: Headers): void {
  if (!istAbstimmenHost(headers)) notFound();
}
