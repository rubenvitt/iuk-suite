import { tagesGrenzenInZone } from "@/core/zeit";
import { AUDIT_ACTIONS, AUDIT_MODULES, AUDIT_RESULTS, type AuditFilters } from "@/core/audit/types";
export type AuditSearch = Record<string, string | string[] | undefined>;
export const FILTER_KEYS = ["from", "to", "module", "actorId", "action", "result", "objectRefHash", "objectType", "includeSystem"] as const;
export class AuditFilterError extends Error {
  constructor(message: string, readonly field?: "from" | "to" | "actorId") { super(message); }
}
/** Tage sind Kalendertage der Suite-Zone (`core/zeit`, DRK-469), inklusiv. Ein Umstellungstag hat 23 oder 25 Stunden. */
export function parseAuditFilters(search: AuditSearch): AuditFilters {
  const allowed = new Set<string>([...FILTER_KEYS, "cursorTime", "cursorId"]);
  if (Object.keys(search).some(k => !allowed.has(k))) throw Error("Mit diesem Filter kann die Seite nichts anfangen. Setze die Filter zurück.");
  const values: Record<string,string> = {};
  for (const [key,value] of Object.entries(search)) {
    if (Array.isArray(value)) throw Error("Jeden Filter bitte nur einmal angeben.");
    if (value) values[key] = value;
  }
  const result: AuditFilters = { limit: 50 };
  if (values.includeSystem && values.includeSystem !== "0" && values.includeSystem !== "1") throw Error("Der Filter für Systemeinträge passt nicht. Setze die Filter zurück.");
  if (values.includeSystem !== "1") result.excludeSystem = true;
  const moduleKey = AUDIT_MODULES.find(m => m === values.module);
  const action = AUDIT_ACTIONS.find(a => a === values.action);
  const outcome = AUDIT_RESULTS.find(r => r === values.result);
  if ((values.module && !moduleKey) || (values.action && !action) || (values.result && !outcome)) throw Error("Modul, Aktion oder Ergebnis ist nicht bekannt. Setze die Filter zurück.");
  if (moduleKey) result.module = moduleKey;
  if (action) result.action = action;
  if (outcome) result.result = outcome;
  if (values.actorId) {
    if (values.actorId.length > 512) throw new AuditFilterError("Die Angabe bei Person / Zugang darf höchstens 512 Zeichen lang sein.", "actorId");
    result.actorId = values.actorId;
  }
  if (values.objectRefHash || values.objectType) {
    if (!moduleKey || !values.objectType || !/^[a-z][a-z0-9_]{0,63}$/.test(values.objectType) || !values.objectRefHash) throw Error("Der Objektfilter ist unvollständig. Setze die Filter zurück.");
    result.objectType = values.objectType;
    if (!/^[a-f0-9]{64}$/.test(values.objectRefHash)) throw Error("Der Objektfilter passt nicht. Setze die Filter zurück.");
    result.objectRefHash = values.objectRefHash;
  }
  for (const key of ["from", "to"] as const) {
    if (!values[key]) continue;
    const value = values[key];
    const time = Date.parse(value + "T00:00:00.000Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(time) || time < 0 || new Date(time).toISOString().slice(0,10) !== value) throw new AuditFilterError(`Bei „${key === "from" ? "Von" : "Bis einschließlich"}“ steht kein gültiges Datum. Schreib es als Jahr-Monat-Tag, zum Beispiel 2026-11-05.`, key);
    const tag = tagesGrenzenInZone(value);
    result[key] = key === "to" ? tag.bis : tag.von;
  }
  if (result.from !== undefined && result.to !== undefined && result.from > result.to) throw new AuditFilterError("Das Datum bei „Bis einschließlich“ liegt vor dem Anfangsdatum.", "to");
  if (values.cursorTime || values.cursorId) {
    if (!/^\d{1,16}$/.test(values.cursorTime ?? "") || !Number.isSafeInteger(Number(values.cursorTime)) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(values.cursorId ?? "")) throw Error("Diese Seite der Liste gibt es nicht mehr. Setze die Filter zurück, dann siehst du die neuesten Einträge.");
    result.cursor = { occurredAt: Number(values.cursorTime), id: values.cursorId };
  }
  return result;
}
