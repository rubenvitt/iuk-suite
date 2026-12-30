// DIE CODE-SUCHE DER ÖFFENTLICHEN QUIZWEGE, HINTER DER PROBEGRENZE (IDA-512). Seite, QR, Strom und
// Antwort fragen alle hier, damit ein gesperrter Absender überall dasselbe sieht: einen gültigen
// Code wie einen falschen. Sonst ließe die Grenze beim Durchprobieren genau den Treffer durch.
import { clientIpAus } from "@/core/ratelimit";
import type { getDb } from "@/app/m/feedback/_db/client";
import { offeneRundePerCode, teilnahmePerToken } from "@/app/m/feedback/_db/quiz";
import { probeGrenze } from "./grenzen";
import { CODE_MAX, quizCookie } from "./http";

type Runde = NonNullable<ReturnType<typeof offeneRundePerCode>>;

export type CodeSuche = { runde: Runde } | { runde: null; gesperrt: boolean };

/**
 * Die offene Runde zum Code. Ein Fehlgriff zählt gegen die Absenderadresse, ein Treffer nie.
 *
 * AUSNAHME VON DER SPERRE: wer schon teilnimmt (gültiges Teilnahme-Cookie dieser Runde), spielt
 * weiter. Hinter einer Adresse sitzt oft ein ganzer Raum; ein Einzelner dürfte ihn sonst mitten im
 * Quiz hinauswerfen. Zum Raten taugt die Ausnahme nicht: das Token hat 256 bit und gibt es erst
 * nach dem Beitritt.
 */
export function sucheRunde(
  db: ReturnType<typeof getDb>,
  code: string,
  kopf: Headers,
  cookie: (name: string) => string | undefined,
): CodeSuche {
  const absender = clientIpAus(kopf);
  const gesperrt = probeGrenze.istGesperrt(absender);
  const runde = code.length <= CODE_MAX ? offeneRundePerCode(db, code) : undefined;
  if (!runde) return { runde: null, gesperrt: !probeGrenze.check(absender) };
  if (gesperrt) {
    const token = cookie(quizCookie(runde.id));
    if (!token || teilnahmePerToken(db, runde.id, token) === null) return { runde: null, gesperrt: true };
  }
  return { runde };
}
