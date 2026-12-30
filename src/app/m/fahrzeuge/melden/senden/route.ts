/**
 * MANGEL AM FAHRZEUG DIREKT MELDEN (IDA-490, Etappe 3) — POST, multipart: `daten` (JSON nach `direktEingabe`) und je
 * Mangel bis zu drei Fotos `foto:<schlüssel>:<n>`. Äußerer Pfad `/melden/senden`, ohne Anmeldung erreichbar; der
 * Handler riegelt selbst: Host, Herkunft, Zugriff (Konto, Meldelink in `?k=`, Sitzung dieses Fahrzeugs), Größe.
 *
 * Über den Meldelink zusätzlich Turnstile (wenn eingerichtet), danach die Notbremse — in dieser Reihenfolge, damit
 * Sendungen ohne gültiges Token sie nicht für echte leeren. Gebucht wird erst die angenommene Meldung (IDA-514):
 * falscher Punkt, fehlender Text oder ein abgelehntes Foto verbrauchen nichts. Eine schon angelegte Sendung kommt ohne neue Prüfung
 * durch: ihr Token ist bei Cloudflare verbraucht. Die Kartensitzung hat ihre eigene Notbremse (IDA-508).
 */
import { withAuditContext } from "@/core/audit/server";
import { TURNSTILE_ABGELEHNT, TURNSTILE_AKTIONEN, TURNSTILE_FELD } from "@/core/turnstile/aktionen";
import { pruefeTurnstile } from "@/core/turnstile/server";
import { getDb } from "../../_db/client";
import { NichtGefunden } from "../../_lib/daten";
import { linkFotosErlaubt, linkMeldungGebucht, linkMeldungGesperrt, sitzungsMeldungErlaubt, ZU_VIELE_MELDUNGEN } from "../../_lib/technik/bremse";
import { vorabKennungen } from "../../_lib/technik/check";
import { TechnikFehler } from "../../_lib/technik/daten";
import { direktVorhanden, meldeFahrzeuge, speichereDirektmeldung } from "../../_lib/technik/direkt";
import { direktEingabe } from "../../_lib/technik/eingabe";
import { entferneFotos, FOTO_MAX_BYTES } from "../../_lib/technik/fotos";
import { gezaehlt, nimmFotos, type FotoZiel } from "../../_lib/technik/fotoEingang";
import {
  antwort, cookieAus, darfFahrzeugMelden, formularGelesen, fremdeHerkunft, hostAbweisung, meldeAkteurAus, meldeZugriff,
} from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

/** So viele Fotos in voller Größe passen in eine Sendung; das Telefon verkleinert sie vorher. */
const FOTOS_JE_SENDUNG = 6;
const KOERPER_MAX = FOTOS_JE_SENDUNG * FOTO_MAX_BYTES + 512 * 1024;
const UNVOLLSTAENDIG = "Die Meldung kam nicht vollständig an. Bitte noch einmal senden.";

export async function POST(req: Request): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  if (fremdeHerkunft(req)) return new Response(null, { status: 403 });
  const zugriff = await meldeZugriff(cookieAus(req), new URL(req.url).searchParams.get("k"));
  if (!zugriff) return antwort(401, { ok: false, fehler: "Dein Zugang gilt nicht mehr. Scanne den QR-Code erneut." });

  return withAuditContext({ actor: meldeAkteurAus(zugriff) }, async (): Promise<Response> => {
    const formular = await formularGelesen(req, KOERPER_MAX);
    if (formular === "zu_gross") return antwort(413, { ok: false, fehler: "Die Fotos sind zusammen zu groß." });
    if (formular === null) return antwort(400, { ok: false, fehler: UNVOLLSTAENDIG });
    let roh: unknown;
    try { roh = JSON.parse(String(formular.get("daten") ?? "")); } catch { return antwort(400, { ok: false, fehler: UNVOLLSTAENDIG }); }
    const e = direktEingabe.safeParse(roh);
    if (!e.success) return antwort(400, { ok: false, fehler: e.error.issues[0]?.message ?? UNVOLLSTAENDIG });
    const eingabe = e.data;
    if (!darfFahrzeugMelden(zugriff, eingabe.stammId)) return antwort(403, { ok: false, fehler: "Dieser Zugang gilt für ein anderes Fahrzeug." });

    const db = getDb();
    try {
      if (direktVorhanden(db, eingabe.vorgangId, eingabe.stammId)) return antwort(200, { ok: true });
    } catch (f) {
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message });
      throw f;
    }
    if (zugriff.art === "link") {
      if (!meldeFahrzeuge(db).some((f) => f.id === eingabe.stammId)) return antwort(404, { ok: false, fehler: "Dieses Fahrzeug gibt es nicht mehr." });
      const token = formular.get(TURNSTILE_FELD);
      if (!(await pruefeTurnstile(typeof token === "string" ? token : "", TURNSTILE_AKTIONEN.fahrzeug))) return antwort(400, { ok: false, fehler: TURNSTILE_ABGELEHNT });
      if (linkMeldungGesperrt(zugriff.link.id, eingabe.stammId)) return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });
    }
    if (zugriff.art === "sitzung" && !sitzungsMeldungErlaubt(zugriff.sitzung)) return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });

    const alle = eingabe.eintraege.map((x) => x.mangel);
    const vorab = vorabKennungen({ punkte: [], frei: alle });
    const ziele = new Map<string, FotoZiel>();
    for (const m of alle) if (m.fotos > 0) ziele.set(m.schluessel, { ...vorab.get(m.schluessel)!, anzahl: m.fotos });
    if (zugriff.art === "link" && ziele.size > 0 && !linkFotosErlaubt(zugriff.link.id)) return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });
    const fotos = await nimmFotos(formular, ziele);
    if (!fotos.ok) return antwort(fotos.status, { ok: false, fehler: fotos.fehler, feld: `mangel.${fotos.schluessel}` });
    const anzahl = gezaehlt(fotos.abgelegt);
    for (const m of alle) m.fotos = anzahl.get(vorab.get(m.schluessel)!.id) ?? 0;

    try {
      // Noch einmal: während der Virenscans können andere Meldungen das Budget verbraucht haben.
      if (zugriff.art === "link" && linkMeldungGesperrt(zugriff.link.id, eingabe.stammId)) {
        await entferneFotos(fotos.abgelegt);
        return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });
      }
      const r = speichereDirektmeldung(db, eingabe, new Map([...vorab].map(([k, v]) => [k, v.id])));
      if (zugriff.art === "link" && !r.schon) linkMeldungGebucht(zugriff.link.id, eingabe.stammId);
      if (r.schon) await entferneFotos(fotos.abgelegt);
      return antwort(200, { ok: true });
    } catch (f) {
      await entferneFotos(fotos.abgelegt);
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message, ...(f.feld ? { feld: f.feld } : {}) });
      if (f instanceof NichtGefunden) return antwort(404, { ok: false, fehler: f.message });
      throw f;
    }
  });
}
