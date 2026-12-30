/**
 * DIE GRUPPEN DER ABONNENTEN FÜR DEN WÖCHENTLICHEN PUSH — aus Pocket ID, nicht aus einer Sitzung
 * (IDA-297). Der Takt läuft ohne Anfrage, also ohne JWT; und ein Gruppenstand vom letzten Besuch
 * schickte jemandem, dem das Modulrecht entzogen wurde, noch wochenlang dessen Fristen.
 *
 * `null` als Ergebnis heißt: kein Verzeichnis eingerichtet, und die Suite läuft lokal (Dev, e2e) — dann
 * gilt der Stand vom letzten Besuch der Seite. Im Betrieb WIRFT es ohne Verzeichnis: ein alter Stand
 * schickte einer Person ohne Rechte unbegrenzt weiter (IDA-516). Ein Verzeichnis, das gerade nicht antwortet, WIRFT: der Takt versucht es
 * beim nächsten Schritt wieder, statt nach einem veralteten Stand zu senden.
 *
 * In der Liste: Person gesperrt oder in Pocket ID gelöscht → `null`, sie bekommt nichts.
 *
 * Kein `"use client"` (Falle 6).
 */
import { ladeRechte, type RechteDaten } from "@/app/m/portal/_lib/rechte";
import { personSchluessel } from "@/core/faelligkeiten";
import { lokalUeberHttp } from "@/core/lokalHttp";

export type GruppenJePerson = ReadonlyMap<string, readonly string[] | null>;

export async function personenGruppen(
  laden: () => Promise<RechteDaten> = () => ladeRechte(),
  lokal: boolean = lokalUeberHttp(),
): Promise<GruppenJePerson | null> {
  const daten = await laden();
  if (daten.status === "unconfigured") {
    if (lokal) return null;
    throw new Error("kein Pocket-ID-Verzeichnis eingerichtet");
  }
  if (daten.status === "error") throw new Error("Pocket ID nicht erreichbar");
  const namen = new Map(daten.gruppen.map((g) => [g.id, g.name]));
  return new Map(daten.personen.map((p) => [
    p.id,
    p.gesperrt ? null : [
      ...p.gruppenIds.map((id) => namen.get(id)).filter((n): n is string => n !== undefined),
      // IDA-337: dazu der Personenschlüssel, wie `sichtSchluessel` auf der Seite (die Pocket-ID-Kennung IST der `sub`).
      personSchluessel(p.id),
    ],
  ]));
}
