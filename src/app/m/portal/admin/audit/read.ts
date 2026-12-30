import { requireAuditReader } from "@/core/audit/access";
import { queryAuditEvents } from "@/core/audit/storage";
import { transferAuditEvents } from "@/core/audit/transfer";
import type { AuditPage } from "@/core/audit/types";
import { getDirectory } from "@/core/directory";
import { parseAuditFilters, type AuditSearch } from "./filters";
import type { AuditNames } from "./labels";
export type AuditView = { state: "ready"; page: AuditPage; names?: AuditNames; filtered: boolean; pending: number; transferFailed: boolean } | { state: "invalid" | "unavailable"; message: string };
/** Nur die Personen dieser Seite, nie das ganze Verzeichnis. `list()` wirft nicht; ein Ausfall ergibt keine Namen. */
async function currentNames(page: AuditPage): Promise<AuditNames> {
  const ids = new Set(page.events.flatMap(({ actor }) => actor.kind === "user" ? [actor.id] : []));
  if (!ids.size) return {};
  const { people } = await getDirectory().list();
  return Object.fromEntries(people.flatMap(p => p.name && ids.has(p.userId) ? [[p.userId, p.name]] : []));
}
/** Kept outside use-server: this helper is not a remotely callable action. */
export async function readAuditView(search: AuditSearch): Promise<AuditView> {
  await requireAuditReader();
  let filters;
  try { filters = parseAuditFilters(search); }
  catch (error) { return { state: "invalid", message: error instanceof Error ? error.message : "Prüfe die Filter." }; }
  try {
    const transfer = transferAuditEvents();
    const page = queryAuditEvents(filters);
    return { state: "ready", page, names: await currentNames(page), filtered: Object.keys(filters).some(k => k !== "limit"), pending: transfer.pending, transferFailed: transfer.failures.length > 0 };
  } catch {
    console.error("[audit] Audit-Ansicht konnte nicht geladen werden.");
    return { state: "unavailable", message: "Das Audit-Log ist gerade nicht verfügbar. Lade die Ansicht erneut. Bleibt der Fehler bestehen, prüfe den Speicher und die Ereignisübernahme." };
  }
}
