/**
 * DEN TECHNISCHEN CHECK ABSCHLIESSEN (IDA-490, Etappe 2) — POST, multipart: `daten` (JSON nach `checkEingabe`)
 * und je Mangel bis zu drei Fotos `foto:<schlüssel>:<n>`. Äußerer Pfad `/technik/senden`, ohne Anmeldung
 * erreichbar (`core/routing.ts`, `ABRUF_OHNE_LOGIN`); der Handler riegelt selbst: Host, Herkunft, Zugriff
 * (Konto mit Zugang oder die Sitzung genau dieses Fahrzeugs), Körpergröße.
 *
 * Dieselbe Sendung (`vorgangId`) zweimal schreibt nichts Neues und antwortet wieder mit Erfolg.
 */
import { withAuditContext } from "@/core/audit/server";
import { getDb } from "../../_db/client";
import { NichtGefunden } from "../../_lib/daten";
import { sitzungsMeldungErlaubt, ZU_VIELE_MELDUNGEN } from "../../_lib/technik/bremse";
import { checkVorhanden, speichereCheck, vorabKennungen } from "../../_lib/technik/check";
import { TechnikFehler } from "../../_lib/technik/daten";
import { checkEingabe } from "../../_lib/technik/eingabe";
import { entferneFotos, FOTO_MAX_BYTES, MAX_FOTOS } from "../../_lib/technik/fotos";
import { gezaehlt, nimmFotos, type FotoZiel } from "../../_lib/technik/fotoEingang";
import { MAX_MAENGEL } from "../../_lib/technik/grenzen";
import type { MangelEintrag } from "../../_lib/technik/typen";
import {
  akteurAus, antwort, cookieAus, darfArt, darfFahrzeug, darfPruefen, formularGelesen, fremdeHerkunft, hostAbweisung, quelleAus, technikZugriff,
} from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

/** Höchstens so viele Fotos je Sendung — mehr nimmt auch das Formular nicht an. */
const FOTOS_JE_SENDUNG = 12;
const KOERPER_MAX = FOTOS_JE_SENDUNG * FOTO_MAX_BYTES + 512 * 1024;
const UNVOLLSTAENDIG = "Der Check kam nicht vollständig an. Bitte noch einmal senden.";

export async function POST(req: Request): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  if (fremdeHerkunft(req)) return new Response(null, { status: 403 });
  const zugriff = await technikZugriff(cookieAus(req));
  if (!zugriff || !darfPruefen(zugriff)) return antwort(401, { ok: false, fehler: "Deine Sitzung ist abgelaufen. Scanne den QR-Code am Fahrzeug erneut." });

  return withAuditContext({ actor: akteurAus(zugriff) }, async (): Promise<Response> => {
    const formular = await formularGelesen(req, KOERPER_MAX);
    if (formular === "zu_gross") return antwort(413, { ok: false, fehler: "Die Fotos sind zusammen zu groß." });
    if (formular === null) return antwort(400, { ok: false, fehler: UNVOLLSTAENDIG });
    let roh: unknown;
    try { roh = JSON.parse(String(formular.get("daten") ?? "")); } catch { return antwort(400, { ok: false, fehler: UNVOLLSTAENDIG }); }
    const e = checkEingabe.safeParse(roh);
    if (!e.success) return antwort(400, { ok: false, fehler: e.error.issues[0]?.message ?? UNVOLLSTAENDIG });
    const eingabe = e.data;
    if (!darfFahrzeug(zugriff, eingabe.stammId)) return antwort(403, { ok: false, fehler: "Dieser Zugang gilt für ein anderes Fahrzeug." });
    if (!darfArt(zugriff, eingabe.art)) return antwort(403, { ok: false, fehler: "Für den Fuhrparkcheck fehlt dir das Recht." });

    const db = getDb();
    try {
      const schon = checkVorhanden(db, eingabe.vorgangId, eingabe.stammId);
      if (schon) return antwort(200, { ok: true, checkId: schon });
    } catch (f) {
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message });
      throw f;
    }

    const alle: MangelEintrag[] = [...eingabe.punkte.flatMap((p) => p.maengel), ...eingabe.frei];
    if (alle.length > MAX_MAENGEL) return antwort(400, { ok: false, fehler: `Höchstens ${MAX_MAENGEL} Mängel je Check.` });
    if (zugriff.art === "sitzung" && !sitzungsMeldungErlaubt(zugriff.sitzung)) return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });
    const vorab = vorabKennungen(eingabe);
    const ziele = new Map<string, FotoZiel>();
    for (const m of alle) {
      const v = vorab.get(m.schluessel);
      if (v && m.art !== "gesperrt" && m.fotos > 0) ziele.set(m.schluessel, { ...v, anzahl: Math.min(m.fotos, MAX_FOTOS) });
    }
    const fotos = await nimmFotos(formular, ziele);
    if (!fotos.ok) return antwort(fotos.status, { ok: false, fehler: fotos.fehler, feld: `mangel.${fotos.schluessel}` });
    const anzahl = gezaehlt(fotos.abgelegt);
    for (const m of alle) if (m.art !== "gesperrt") m.fotos = anzahl.get(vorab.get(m.schluessel)?.id ?? "") ?? 0;

    try {
      const r = speichereCheck(db, eingabe, quelleAus(zugriff), new Map([...vorab].map(([k, v]) => [k, v.id])));
      if (r.schon) await entferneFotos(fotos.abgelegt);
      return antwort(200, { ok: true, checkId: r.checkId });
    } catch (f) {
      await entferneFotos(fotos.abgelegt);
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message, ...(f.feld ? { feld: f.feld } : {}) });
      if (f instanceof NichtGefunden) return antwort(404, { ok: false, fehler: f.message });
      throw f;
    }
  });
}
