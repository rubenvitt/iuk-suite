import { moduleForHost } from "@/core/registry";
import { resolveHost } from "@/core/routing";

/**
 * Der Host-Riegel des Moduls (Vorbild `wartung/_lib/host.ts`). `/m/wiki/*` ist auf jedem Suite-Host erreichbar;
 * Seiten, Actions und Route Handler gehören an den Wiki-Host.
 */
export function istWikiHost(headers: Headers): boolean {
  return moduleForHost(resolveHost(headers))?.key === "wiki";
}

/** Für Route Handler: erste Anweisung, `const ab = hostAbweisung(req); if (ab) return ab;`. */
export function hostAbweisung(req: Request): Response | null {
  return istWikiHost(new Headers(req.headers)) ? null : new Response("Not found", { status: 404 });
}
