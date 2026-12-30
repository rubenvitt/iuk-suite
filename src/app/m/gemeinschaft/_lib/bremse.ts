/**
 * WER WIE VIELE BAR-ANFRAGEN STELLEN DARF (IDA-315, IDA-514). Ohne Anmeldung zählen drei Schranken: je Absender
 * (`clientIpAus`: IPv4 voll, IPv6 je /56), je Netz (IPv4 /24, IPv6 /48, denn ein /48 bekommt man geschenkt und es
 * enthält 256 solcher Absender) und das Budget über alle in der Datenbank (`ANFRAGEN_JE_STUNDE`). Ein Netz kommt auf
 * höchstens ein Sechstel davon.
 *
 * WAS BEI ERREICHTEM GESAMTBUDGET PASSIERT: Anfragen ohne Anmeldung werden auf später vertröstet. Angemeldete zählen
 * nicht hinein und gehen weiter durch, begrenzt je Konto. So bleibt die Bar für Mitglieder auch dann offen, wenn
 * jemand mit vielen Netzen das offene Formular füllt.
 *
 * Gebucht wird nur, was angelegt ist. Prozessspeicher (`core/ratelimit`), nach einem Neustart leer.
 */
import { formatiereIPv6Netz, liesAdresse } from "@/core/ipAdresse";
import { clientIpAus, RateLimiter } from "@/core/ratelimit";

const STUNDE = 60 * 60_000;
export const ANFRAGEN_JE_STUNDE = 60;
const jeAbsender = new RateLimiter({ windowMs: STUNDE, max: 6 });
const jeNetz = new RateLimiter({ windowMs: STUNDE, max: 10 });
const jeKonto = new RateLimiter({ windowMs: STUNDE, max: 15 });

export type Absender = { konto: string } | { konto: null; adresse: string; netz: string };

export function absenderVon(kontoId: string | null, kopf: Headers): Absender {
  if (kontoId !== null) return { konto: kontoId };
  const adresse = clientIpAus(kopf);
  const a = liesAdresse(adresse);
  const netz = a === null ? adresse : a.art === "v4" ? a.text.split(".").slice(0, 3).join(".") : formatiereIPv6Netz(a.gruppen.slice(0, 3));
  return { konto: null, adresse, netz };
}

export function anfrageGesperrt(a: Absender): boolean {
  return a.konto !== null ? jeKonto.istGesperrt(a.konto) : jeAbsender.istGesperrt(a.adresse) || jeNetz.istGesperrt(a.netz);
}

export function anfrageGebucht(a: Absender): void {
  if (a.konto !== null) { jeKonto.check(a.konto); return; }
  jeAbsender.check(a.adresse);
  jeNetz.check(a.netz);
}
