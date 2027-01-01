import type { Preset, QrKind, QrPayload } from "./types";
import { payloadToQrString } from "./payload";
import { exceedsQrCapacity, ZU_LANG } from "./qr";
import { ergaenzeSchema, istWebAdresse, KEINE_WEB_ADRESSE } from "./url";

export type ValidationResult =
  | { ok: true; value: Omit<Preset, "id"> & { id?: string } }
  /** Mit `feld` ist `error` ein Satz für dieses Formularfeld, ohne ist es ein Befund am Aufruf selbst. */
  | { ok: false; error: string; feld?: string };

const VALID_KINDS: ReadonlyArray<QrKind> = ["url", "wifi", "tel", "vcard", "text"];
/** Was im Feld `value` steht, je Art mit dem Wort vom Bildschirm. */
const INHALT_FEHLT = { url: "Gib die Web-Adresse an.", tel: "Gib die Telefonnummer an.", text: "Gib den Text an." };
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;

function fail(error: string, feld?: string): ValidationResult {
  return feld ? { ok: false, error, feld } : { ok: false, error };
}

export function validatePresetInput(input: unknown): ValidationResult {
  if (typeof input !== "object" || input === null) return fail("Body ist kein Objekt");
  const r = input as Record<string, unknown>;

  if (typeof r.label !== "string" || r.label.trim() === "") return fail("Gib eine Bezeichnung an.", "label");
  if (r.label.length > 80) return fail("Die Bezeichnung darf höchstens 80 Zeichen lang sein.", "label");
  if (typeof r.kind !== "string" || !VALID_KINDS.includes(r.kind as QrKind)) {
    return fail(`kind ungültig: ${String(r.kind)}`);
  }
  if (r.id !== undefined && (typeof r.id !== "string" || !ID_RE.test(r.id))) {
    return fail("id-Format ungültig");
  }
  if (r.icon !== undefined && typeof r.icon !== "string") return fail("icon muss ein String sein");

  const kind = r.kind as QrKind;
  const v = r.value;
  // Nutzlast, die gespeichert wird. url (Schema ergänzt) und wifi weichen von der Eingabe ab.
  let payloadValue: unknown = v;
  switch (kind) {
    case "url": {
      if (typeof v !== "string" || v.trim() === "") return fail(INHALT_FEHLT[kind], "value");
      // „drk.de" ist gemeint als https://drk.de — ergänzt wird hier, nicht nur im Formular, damit
      // auch ein Aufruf ohne JavaScript keine schemalose Adresse speichert (`_lib/url.ts`).
      const adresse = ergaenzeSchema(v);
      if (!istWebAdresse(adresse)) return fail(KEINE_WEB_ADRESSE, "value");
      payloadValue = adresse;
      break;
    }
    case "tel":
    case "text":
      if (typeof v !== "string" || v === "") return fail(INHALT_FEHLT[kind], "value");
      break;
    case "wifi": {
      if (typeof v !== "object" || v === null) return fail("wifi.value muss ein Objekt sein");
      const w = v as Record<string, unknown>;
      if (typeof w.ssid !== "string" || w.ssid === "") return fail("Gib den Netzwerknamen (SSID) an.", "ssid");
      if (w.password !== undefined && typeof w.password !== "string") {
        return fail("wifi.password muss ein String sein");
      }
      if (!["WPA", "WEP", "nopass"].includes(w.encryption as string)) {
        return fail("wifi.encryption ungültig");
      }
      if (w.hidden !== undefined && typeof w.hidden !== "boolean") {
        return fail("wifi.hidden muss boolean sein");
      }
      // Ein offenes WLAN (encryption "nopass") kommt ohne password an, Preset verlangt es
      // aber als Pflichtfeld. Ohne diesen Default reicht die Validierung eine Nutzlast
      // durch, an der payloadToQrString spaeter mit einer TypeError abbricht - und der
      // Anlegepfad wuerde sie vorher dauerhaft so in die Datenbank schreiben.
      payloadValue = {
        ssid: w.ssid,
        password: typeof w.password === "string" ? w.password : "",
        encryption: w.encryption,
        ...(w.hidden !== undefined ? { hidden: w.hidden } : {}),
      };
      break;
    }
    case "vcard": {
      if (typeof v !== "object" || v === null) return fail("vcard.value muss ein Objekt sein");
      const c = v as Record<string, unknown>;
      if (typeof c.name !== "string" || c.name === "") return fail("Gib den Namen an.", "name");
      for (const k of ["tel", "email", "org"]) {
        if (c[k] !== undefined && typeof c[k] !== "string") {
          return fail(`vcard.${k} muss ein String sein`);
        }
      }
      break;
    }
  }

  // Geprueft wird die fertige Nutzlast, nicht der Rohwert: `tel:`-Praefix,
  // WIFI-Zeile und vCard-Rumpf zaehlen mit. Ohne diese Schranke liesse sich ein
  // Preset dauerhaft speichern, das die Ansicht nie rendern kann — der Admin
  // saehe Erfolg, jeder Nutzer danach nur die Fehlermeldung an der Kachel.
  // Byte-Laenge, nicht text.length: Umlaute zaehlen doppelt, Emoji vierfach.
  const qrText = payloadToQrString({ kind, value: payloadValue } as QrPayload);
  if (exceedsQrCapacity(qrText)) {
    return fail(ZU_LANG, "_");
  }

  return {
    ok: true,
    value: {
      id: r.id as string | undefined,
      label: r.label,
      icon: r.icon as string | undefined,
      kind,
      value: payloadValue,
    } as Omit<Preset, "id"> & { id?: string },
  };
}
