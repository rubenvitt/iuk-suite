import { clientIpAus } from "@/core/ratelimit";
/**
 * Der Buendelungsschluessel des Gate-Fehlerzaehlers. NICHT „die Client-IP" —
 * der Name sagt bewusst nicht mehr, als der Wert traegt.
 *
 * WARUM `x-forwarded-for` HIER GAR NICHT VORKOMMT — in keiner Richtung:
 * der Suite-Container war auf dem alten Server direkt erreichbar (Betreiber,
 * 03.08.2026). Wer ihn direkt erreichte, setzte den Header vollstaendig selbst.
 * Den ERSTEN Eintrag zu nehmen (`clientIpAus` bis 2026-08-21) oder den LETZTEN
 * (`lagerbuch/src/lib/auth/rateLimit.ts:29-35`) macht dabei keinen Unterschied:
 * beide ergeben einen frischen Eimer je Versuch.
 *
 * `cf-connecting-ip` setzt Cloudflare. Er ist damit fuer jede Anfrage DURCH die
 * Kette der echte Absender — und fuer eine Anfrage am Rand vorbei ebenso
 * faelschbar wie alles andere. Er ist also eine Buendelung, kein Beweis; in
 * `files` heisst die entsprechende Spalte aus demselben Grund
 * `client_ip_unbestaetigt` (`core/ratelimit.ts`, Kommentar an `clientIpAus`).
 *
 * OHNE JEDEN KOPF ein KONSTANTER Wert: alle kopflosen Aufrufer teilen sich EINEN
 * Eimer. Das ist der sichere Ausfallmodus — er kann nur zu STRENG sein, nie zu
 * lasch. Fuenf FEHLVERSUCHE pro Minute fuer alle direkt Anfragenden zusammen;
 * ein bekanntes Geraet zaehlt davon getrennt (§3.5.3a, DRK-291).
 *
 * Gelesen wird der Kopf in `clientIpAus` (IDA-510): IPv6 zaehlt je /56, und ein
 * Wert, der keine IP-Adresse ist, landet im selben Sammel-Eimer wie kein Kopf.
 * Der Praefix `cf:` haelt Adressen von den Konstanten der Schranke getrennt.
 *
 * AUSGESPROCHEN, STATT WEGGESCHRIEBEN: dieser Schluessel bleibt umgehbar. Wer
 * viele Adressen oder ein grosses IPv6-Netz hat, rotiert ihn. Der
 * Per-Absender-Zaehler ist damit eine Bequemlichkeitsgrenze gegen Tippfehler und
 * ungezieltes Klopfen — NICHT die Brute-Force-Abwehr. Die Abwehr sind die beiden
 * modulweiten Zaehler in `gateSchranke.ts`, weil ihr Schluessel der einzige ist,
 * den niemand rotieren kann.
 *
 * DER DIREKTE WEG IST ZU — D6 (04.08.2026: „bleibt offen") ist mit dem Umzug auf
 * iuk-server abgeloest, Nachtrag vom 30.12.2026 in
 * `docs/superpowers/plans/ENTSCHEIDUNGEN-lagerbuch.md`. Das haengt an der
 * Netztopologie (Traefik nur an 127.0.0.1, kein Port am Suite-Dienst); kein Test
 * hier kann sie sehen. Oeffnet jemand den Weg wieder, ist der Kopf fuer ihn frei
 * waehlbar, und nur die modulweiten Zaehler (`gateMinute`, `gateStunde` in
 * `gateSchranke.ts`) tragen noch.
 *
 * `Headers` genuegt als Parametertyp, obwohl `await headers()` Nexts
 * `ReadonlyHeaders` liefert: das ist zuweisbar. Die Signatur NIMMT die Header,
 * statt sie selbst zu holen — nur so ist sie aus einem Route Handler benutzbar
 * und ohne Next-Kontext testbar.
 */
export function absenderAus(headers: Headers): string {
  const ip = clientIpAus(headers);
  return ip === "unknown" ? "direkt" : `cf:${ip}`;
}
