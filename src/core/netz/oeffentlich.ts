/**
 * KEIN WEG INS EIGENE NETZ (SSRF): Wo die Suite eine Adresse abruft, die eine Person oder ein Assistent
 * nennt, muss das Ziel öffentlich sein. Genutzt von der Gerätewartung (Unterlagen von einer Adresse) und
 * vom Einsatztagebuch (Suchlage).
 */
import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** `code` des Fehlers, wenn ein Name auf eine gesperrte Adresse zeigt. */
export const GESPERRT_CODE = "EGESPERRT";

const GESPERRT = new BlockList();
for (const [netz, laenge] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) GESPERRT.addSubnet(netz, laenge, "ipv4");
for (const [netz, laenge] of [
  ["::", 128], ["::1", 128], ["100::", 64], ["2001:db8::", 32],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) GESPERRT.addSubnet(netz, laenge, "ipv6");

/** Eine öffentliche Adresse? IPv4 in IPv6 (`::ffff:10.0.0.1`) zählt wie IPv4. */
export function istOeffentlich(ip: string): boolean {
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (v4) return !GESPERRT.check(v4, "ipv4");
  const art = isIP(ip);
  if (art === 0) return false;
  return !GESPERRT.check(ip, art === 4 ? "ipv4" : "ipv6");
}

/**
 * `lookup` für `http(s).request`: löst auf und lehnt ab, sobald eine der Adressen nicht erlaubt ist. Das
 * greift bei genau der Verbindung, die aufgebaut wird. Eine IP als Host läuft hier NICHT durch, die prüft
 * der Aufrufer selbst.
 */
export function sichererLookup(erlaubt: (ip: string) => boolean = istOeffentlich): LookupFunction {
  return (host, optionen, fertig) => {
    dnsLookup(host, { ...optionen, all: true }, (fehler, adressen) => {
      if (fehler) return fertig(fehler, "", 0);
      const liste = adressen as { address: string; family: number }[];
      const frei = liste.filter((a) => erlaubt(a.address));
      if (frei.length === 0 || frei.length !== liste.length) {
        return fertig(Object.assign(new Error("nicht öffentlich"), { code: GESPERRT_CODE }), "", 0);
      }
      if ((optionen as { all?: boolean }).all) return (fertig as unknown as (e: null, a: typeof frei) => void)(null, frei);
      return fertig(null, frei[0].address, frei[0].family);
    });
  };
}
