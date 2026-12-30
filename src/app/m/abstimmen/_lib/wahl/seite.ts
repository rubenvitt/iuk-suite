/**
 * Riegel der Wahl-Seiten (Verwaltung und Druck). Liegt bewusst nicht in einer `page.tsx`/`layout.tsx`:
 * Besitz wird aus der Datenbank aufgelöst (IDOR), eine fremde Wahl schreibt eine Audit-Zeile und endet wie
 * eine fehlende im 404 — die Existenz bleibt verborgen.
 */
import { notFound } from "next/navigation";
import { auditActor, auditDenied } from "@/core/audit/server";
import { resolveProto } from "@/core/hostform";
import { resolveHost } from "@/core/routing";
import { getDb } from "../../_db/client";
import { akteurAus, darfVerwalten, type Viewer } from "../zugang";
import { ladeWahl, type WahlDaten } from "./abfragen";

export function verwaltbareWahlOder404(viewer: Viewer, id: string): WahlDaten {
  const w = ladeWahl(getDb(), id);
  if (!w) notFound();
  if (!darfVerwalten(akteurAus(viewer), w.besitzerSub)) {
    auditDenied("abstimmen", auditActor(viewer));
    notFound();
  }
  return w;
}

/**
 * `<proto>://<host>` für öffentliche Links (Code-Links, QR). Der Host über `resolveHost` (`x-forwarded-host`
 * vor `host`), das Protokoll aus `x-forwarded-proto`, sonst `http` — nie aus `req.url`, das nach dem
 * Rewrite die interne Adresse trägt (Vorbild `feedback/_ui/Teilnahme.tsx`).
 */
export function linkBasisAus(headers: Headers): string {
  const proto = resolveProto(headers);
  return `${proto}://${resolveHost(headers)}`;
}
