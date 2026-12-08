/**
 * Riegel der Umfrage-Seiten (Verwaltung und Druck), wie `wahl/seite.ts` für die Wahl. Liegt bewusst nicht in
 * einer `page.tsx`/`layout.tsx`: Besitz wird aus der Datenbank aufgelöst (IDOR), eine fremde Umfrage schreibt
 * eine Audit-Zeile und endet wie eine fehlende im 404 — die Existenz bleibt verborgen.
 */
import { notFound } from "next/navigation";
import { auditActor, auditDenied } from "@/core/audit/server";
import { getDb } from "../../_db/client";
import { akteurAus, darfVerwalten, type Viewer } from "../zugang";
import { ladeUmfrage, type UmfrageDaten } from "./abfragen";

export function verwaltbareUmfrageOder404(viewer: Viewer, id: string): UmfrageDaten {
  const u = ladeUmfrage(getDb(), id);
  if (!u) notFound();
  if (!darfVerwalten(akteurAus(viewer), u.besitzerSub)) {
    auditDenied("abstimmen", auditActor(viewer));
    notFound();
  }
  return u;
}
