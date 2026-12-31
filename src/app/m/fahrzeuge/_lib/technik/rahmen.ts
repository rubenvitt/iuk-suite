/**
 * Welchen Rahmen „Mangel melden“ und „Technik prüfen“ tragen (IDA-534, `_ui/check/CheckRahmen.tsx`): den des
 * Lagerbuchs, wenn die Sitzung von dort kommt und zu diesem Fahrzeug gehört, sonst den eigenen. Nur Anzeige; wer
 * was darf, entscheidet `zugriff.ts`. Kein `"use client"`.
 */
import { kartenKopf } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { VOLLE_REICHWEITE, type Reichweite } from "@/app/m/lagerbuch/_lib/helferBereich";
import { kontoEtikett } from "@/app/m/lagerbuch/_lib/zugangHerkunft";
import { auth } from "@/core/auth";
import { moduleUrl } from "@/core/shell/moduleUrl";
import type { TechnikSitzung } from "./sitzung";
import type { MeldeZugriff } from "./zugriff";

export type RahmenDaten =
  | { art: "lagerbuch"; basis: string; einheit: string; etikett: string; reichweite: Reichweite; laeuftAb: Date | null; /** Mit Lagerbuch-Konto statt Karte. */ konto: boolean }
  | { art: "eigen"; etikett: string | null; verwaltung: string | null };

/** `stammId`: das Fahrzeug der Seite, `null` = noch keines gewählt. */
export async function ladeRahmen(zugriff: MeldeZugriff | null, sitzung: TechnikSitzung | null, stammId: string | null): Promise<RahmenDaten> {
  const basis = moduleUrl("lagerbuch");
  if (zugriff && zugriff.art !== "link" && sitzung?.einheit && sitzung.stammId === stammId && basis) {
    const kopf = sitzung.karte ? kartenKopf(sitzung.karte) : { etikett: kontoEtikett((await auth())?.user?.name), reichweite: VOLLE_REICHWEITE };
    if (kopf) {
      return { art: "lagerbuch", basis, einheit: sitzung.einheit, ...kopf, laeuftAb: sitzung.bis ? new Date(sitzung.bis * 1000) : null, konto: !sitzung.karte };
    }
  }
  if (zugriff?.art === "konto") {
    return { art: "eigen", etikett: zugriff.viewer.name ? `Angemeldet: ${zugriff.viewer.name}` : null, verwaltung: stammId ? `/fahrzeug/${encodeURIComponent(stammId)}` : "/" };
  }
  return { art: "eigen", etikett: zugriff?.art === "link" ? zugriff.link.bezeichnung : null, verwaltung: null };
}
