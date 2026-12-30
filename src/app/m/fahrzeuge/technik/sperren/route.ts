/**
 * „MANGEL MELDEN UND FAHRZEUG SPERREN“ MITTEN IM CHECK (IDA-490, Etappe 2) — POST, multipart: `daten` (JSON nach
 * `sperrEingabe`) und bis zu drei Fotos `foto:m:<n>`. Legt sofort eine Meldung mit Einschätzung nicht
 * einsatzbereit an (eigener Vorgang), die Statusregel sperrt das Fahrzeug. Beim Abschluss des Checks wird sie
 * nur verknüpft. Riegel wie `senden/route.ts`; dieselbe Sendung zweimal legt nichts doppelt an.
 */
import { nanoid } from "nanoid";
import { withAuditContext } from "@/core/audit/server";
import { getDb } from "../../_db/client";
import { NichtGefunden } from "../../_lib/daten";
import { sitzungsMeldungErlaubt, ZU_VIELE_MELDUNGEN } from "../../_lib/technik/bremse";
import { sperreMitMeldung, sperreVorhanden } from "../../_lib/technik/check";
import { TechnikFehler } from "../../_lib/technik/daten";
import { sperrEingabe } from "../../_lib/technik/eingabe";
import { entferneFotos, FOTO_MAX_BYTES, MAX_FOTOS } from "../../_lib/technik/fotos";
import { nimmFotos } from "../../_lib/technik/fotoEingang";
import { akteurAus, antwort, cookieAus, darfArt, darfFahrzeug, darfPruefen, formularGelesen, fremdeHerkunft, hostAbweisung, technikZugriff } from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

const KOERPER_MAX = MAX_FOTOS * FOTO_MAX_BYTES + 128 * 1024;
const UNVOLLSTAENDIG = "Die Meldung kam nicht vollständig an. Bitte noch einmal senden.";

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
    const e = sperrEingabe.safeParse(roh);
    if (!e.success) return antwort(400, { ok: false, fehler: e.error.issues[0]?.message ?? UNVOLLSTAENDIG });
    const eingabe = e.data;
    if (!darfFahrzeug(zugriff, eingabe.stammId)) return antwort(403, { ok: false, fehler: "Dieser Zugang gilt für ein anderes Fahrzeug." });
    if (!darfArt(zugriff, eingabe.art)) return antwort(403, { ok: false, fehler: "Für den Fuhrparkcheck fehlt dir das Recht." });
    if (!eingabe.name) return antwort(400, { ok: false, fehler: "Name fehlt.", feld: "name" });
    if (!eingabe.beschreibung) return antwort(400, { ok: false, fehler: "Beschreibung fehlt.", feld: "beschreibung" });

    const db = getDb();
    let schon: string | null;
    try { schon = sperreVorhanden(db, eingabe.vorgangId, eingabe.stammId); } catch (f) {
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message });
      throw f;
    }
    if (schon) return antwort(200, { ok: true, meldungId: schon });
    if (zugriff.art === "sitzung" && !sitzungsMeldungErlaubt(zugriff.sitzung)) return antwort(429, { ok: false, fehler: ZU_VIELE_MELDUNGEN });

    const id = nanoid();
    const fotos = await nimmFotos(formular, new Map([["m", { art: "meldungen" as const, id, anzahl: eingabe.fotos }]]));
    if (!fotos.ok) return antwort(fotos.status, { ok: false, fehler: fotos.fehler, feld: "fotos" });
    try {
      const r = sperreMitMeldung(db, { ...eingabe, fotos: fotos.abgelegt.length }, id);
      if (r.schon) await entferneFotos(fotos.abgelegt);
      return antwort(200, { ok: true, meldungId: r.meldungId });
    } catch (f) {
      await entferneFotos(fotos.abgelegt);
      if (f instanceof TechnikFehler) return antwort(400, { ok: false, fehler: f.message, ...(f.feld ? { feld: f.feld } : {}) });
      if (f instanceof NichtGefunden) return antwort(404, { ok: false, fehler: f.message });
      throw f;
    }
  });
}
