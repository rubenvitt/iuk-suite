/**
 * EIN HOST AUS EINER KOPFZEILE (IDA-508, CWE-348). `X-Forwarded-Host` und `X-Forwarded-Proto` kann der Client setzen;
 * ein Wert wie `files.example:x@boese.example` bestand die Hostprüfung (alles vor dem ersten `:`) und trug den Rest
 * als „Port“ in erzeugte Links und QR-Codes. Angenommen wird nur ein Hostname mit höchstens einem numerischen Port.
 */
const HOST_MIT_PORT = /^(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

export const istHostMitPort = (roh: string): boolean => HOST_MIT_PORT.test(roh);

/** Das Protokoll der Anfrage für erzeugte Adressen: `https` nur, wenn der erste Wert genau das sagt, sonst `http`. */
export function resolveProto(headers: Headers): "https" | "http" {
  return headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase() === "https" ? "https" : "http";
}
