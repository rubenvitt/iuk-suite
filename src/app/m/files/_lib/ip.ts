import { formatiereIPv6Netz, liesAdresse } from "@/core/ipAdresse";

/**
 * Die EINE Kuerzungsstelle fuer Absenderadressen (Spec §4.5, Analyse E12
 * „(b) UND (c)"). Jede Schreibstelle einer Absenderadresse — `download_logs`
 * und `inbox_files` — geht durch diese Funktion; auch der Import in Spec 2.
 *
 * GEKUERZT, NICHT GEHASHT: ein Hash macht die Ansicht unbrauchbar, der
 * Betreiber soll „drei Downloads aus demselben Netz" erkennen koennen, und
 * dafuer genuegt das Netz. Die Notbremse haengt daran nicht — ihr Schluessel
 * (`clientIpAus`, `core/ratelimit.ts`: IPv4 voll, IPv6 auf /56) lebt im
 * Prozessspeicher und wird nie geschrieben (§4.5, §8.4).
 */

/** /48 = die ersten drei 16-Bit-Gruppen. */
const IPV6_PRAEFIX_GRUPPEN = 3;
// Das Lesen der Adresse (Zone-Index, IPv4-mapped, Trimmen) steht seit IDA-510
// in `core/ipAdresse.ts`; hier bleibt nur die Kuerzung fuer die Speicherung.

/**
 * Kuerzt eine Absenderadresse auf ihr Netz: IPv4 auf das letzte Oktett `0`,
 * IPv6 auf das /48-Praefix. Ein Wert, der nicht vollstaendig als Adresse
 * verstanden wird, ergibt `null` — NIE der Rohwert und nie ein Teilergebnis
 * (der Rohwert kann ein ganzer `X-Forwarded-For`-Kopf sein).
 *
 * ⬜ LEERSTELLE (W3, `.superpowers/sdd/REVIEW-ratelimit.md`, nachtraeglich
 * verschaerft durch `docs/superpowers/berichte/2026-08-22-client-ip-hinter-cloudflare.md`):
 * seit der CWE-348-Umstellung (`clientIpAus` in `src/core/ratelimit.ts`)
 * liefert `roh` ohne `cf-connecting-ip` den Sammelwert `"unknown"` —
 * `ipKuerzen("unknown")` ergibt `null`, weder `isIPv4` noch `isIPv6`
 * erkennen ihn. Auf dem APEX heisst das: die Auditspalten `client_ip_unbestaetigt`
 * (`src/app/m/files/_db/zaehler.ts:139`, `u/[token]/upload/route.ts`, `eroeffne`) werden
 * flaechendeckend leer, wo vorher (ueber `x-forwarded-for`) das Netz stand —
 * sichtbar als „—" (`shares/[id]/page.tsx`, Log-Tabelle).
 *
 * AUF MODUL-HOSTS stand bis zum Umbau von `src/proxy.ts`
 * (`rewriteZielAufAnfrageOrigin`) in jeder Zeile dasselbe Netz: `roh` war dort
 * die Egress-IP dieses Servers (Befund 4 des Berichts oben), und `ipKuerzen`
 * kuerzte sie wie eine echte Adresse. Seitdem kommt auch dort die Adresse des
 * Clients an, gemessen am 2026-12-30 (IDA-524, Nachtrag in
 * `docs/superpowers/berichte/2026-08-22-proxy-rewrite-abnahme.md`).
 * Zeilen aus der Zeit VOR dem Umbau behalten das Servernetz: „drei Downloads
 * aus demselben Netz" (Zweck der Spalte, s. o.) ist fuer sie keine Aussage.
 * Ein Rueckfall zeigte sich genau hier: wieder ein Netz fuer alle neuen Zeilen.
 */
export function ipKuerzen(roh: string | null): string | null {
  const adresse = liesAdresse(roh);
  if (adresse === null) return null;
  if (adresse.art === "v6") return formatiereIPv6Netz(adresse.gruppen.slice(0, IPV6_PRAEFIX_GRUPPEN));
  const oktette = adresse.text.split(".");
  return `${oktette[0]}.${oktette[1]}.${oktette[2]}.0`;
}
