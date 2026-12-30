import { withAuditContext, auditParticipantActor, auditDenied, auditActor } from "@/core/audit/server";
import { RateLimiter } from "@/core/ratelimit";
import { count } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../_db/client";
import { auditOutbox } from "../../_db/schema";
import { hostAbweisung } from "../../_lib/hostRiegel";
import { angegebenZuGross, begrenztesJson } from "../../_lib/begrenztesJson";
import { identitaetAus, sidAusCookieHeader } from "../../_lib/identitaet";
import { FremdeDurchfuehrung, sync } from "../../_lib/queries";
import { syncSchema } from "../../_lib/syncSchema";

export const dynamic = "force-dynamic";

export const SYNC_MAX_BODY_BYTES = 128 * 1024;
const SYNC_MAX_REQUESTS_PER_MINUTE = 10;
export const SYNC_MAX_PENDING_AUDIT_EVENTS = 5_000;
const syncRequests = new RateLimiter({ windowMs: 60_000, max: SYNC_MAX_REQUESTS_PER_MINUTE });

const fehler = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

/** Nur Teilnehmer — participantId stammt aus der Identität, nie aus dem Body. */
export async function POST(req: Request) {
  const abweisung = hostAbweisung(req); if (abweisung) return abweisung;
  if (angegebenZuGross(req, SYNC_MAX_BODY_BYTES)) return fehler(413, "body_too_large", "Sync-Body ist zu groß");
  const db = getDb();
  const identitaet = await identitaetAus(req, db);
  if (identitaet.kind !== "participant") {
    // Ohne Teilnehmer-Cookie hat niemand einen Zugang versucht: keine Audit-Zeile (IDA-506).
    if (identitaet.kind === "admin") auditDenied("uav", auditActor(identitaet));
    else if (sidAusCookieHeader(req.headers.get("cookie"))) auditDenied("uav");
    return fehler(401, "unauthorized", "Nur für Teilnehmer");
  }
  if (!syncRequests.check(identitaet.id)) return fehler(429, "rate_limit", "Zu viele Sync-Anfragen");
  const body = await begrenztesJson(req, SYNC_MAX_BODY_BYTES, "Sync-Body ist zu groß");
  if (!body.ok) return body.response;
  const parsed = syncSchema.safeParse(body.body);
  if (!parsed.success) return fehler(400, "validation_error", parsed.error.message);
  // DRK-286: der Client sendet den Speicher EINES Kontos. Gehört das Cookie
  // inzwischen jemand anderem (Login in einem anderen Tab, verspäteter Lauf),
  // darf dieser Stand nicht unter der neuen Person landen.
  if (parsed.data.teilnehmerId !== undefined && parsed.data.teilnehmerId !== identitaet.id) {
    return fehler(409, "konto_gewechselt", "Die Sitzung gehört inzwischen einem anderen Konto");
  }
  const pending = db.select({ count: count() }).from(auditOutbox).get();
  const newEvents = parsed.data.executions.length + parsed.data.taskStatus.length;
  if (!pending || pending.count + newEvents > SYNC_MAX_PENDING_AUDIT_EVENTS) return fehler(503, "audit_backpressure", "Sync vorübergehend nicht verfügbar");
  const actor = auditParticipantActor(identitaet.id);
  try {
    return withAuditContext({ actor }, () => NextResponse.json(sync(db, identitaet.id, parsed.data)));
  } catch (e) {
    // DRK-285: fremde Execution-ID → nichts angewendet (Transaktion zurückgerollt),
    // 409 statt Erfolgsquittung; die IDs gehen zurück, damit der Client sie verwirft.
    if (!(e instanceof FremdeDurchfuehrung)) throw e;
    auditDenied("uav", actor, "executions");
    return NextResponse.json({ error: { code: e.code, message: e.message, ids: e.ids } }, { status: 409 });
  }
}
