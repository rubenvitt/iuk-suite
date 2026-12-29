import Link from "next/link";
import { and, count, eq, isNull } from "drizzle-orm";
import { einsatzbereitschaft } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { redirect } from "next/navigation";
import { getDb, type DB } from "../../_db/client";
import { maengel } from "../../_db/schema";
import type { AmpelTon } from "../../_lib/format";
import { bereichsAbweisung, startPfad } from "../../_lib/helferBereich";
import { requireHelferSitzung } from "../../_lib/helferZugang";
import { fahrzeugListe } from "../../_lib/lesepfade/fahrzeuge";
import { letzterCheckZeitpunkt } from "../../_lib/lesepfade/checks";
import { meldeOrt } from "../../_lib/maengel/daten";
import { fmtDatumZeit } from "../../_lib/zeit";
import { einWert } from "../../_lib/suchparameter";
import { darfTechnikCheck, hatTechnikCheck, technikEinheit, technikPfad } from "../../_lib/technikUebergang";
import { sitzungsEtikett } from "../../_lib/zugangHerkunft";
import { HelferRahmen } from "../../_ui/HelferRahmen";
import { HelferChip } from "../../_ui/HelferChip";
import { MehrZeile } from "../../_ui/MehrZeile";
import { Ikone } from "../../_ui/ikonen";
import { ScanHinweis } from "../../_ui/ScanHinweis";
import s from "../../_ui/helfer.module.css";

export const dynamic = "force-dynamic";

/**
 * NACH DEM FAHRZEUG-QR: FAHRZEUG PRÜFEN (IDA-490, Etappe 2) — `/helfer/fahrzeug?fz=<Einheit>`. Oben das Fahrzeug
 * mit Kennung und Einsatzbereitschaft (aus der Fahrzeugverwaltung), darunter der Kurz-Check als größte Fläche
 * (direkt `art=kurz`, die Zwischenfrage `CheckArtWahl` kommt so nicht ein zweites Mal), dann ruhige Zeilen:
 * „Mangel melden“ (der Mangelweg des Lagerbuchs, nur wenn er die Einheit kennt), „Technik prüfen“ (der
 * technische Check der Fahrzeugverwaltung, über `fahrzeug/technik/route.ts`) und „Mehr“ mit dem Voll-Check.
 * Gibt es den technischen Check nicht (Tasche, keine Verknüpfung, Fahrzeugverwaltung ohne Adresse, Zugang reicht
 * nicht), geht es direkt in den Lagerbuch-Check wie bisher. Die Einheit wählt die Seite wie die Check-Seite: die
 * Bindung der Karte vor `?fz=`. `gescannt` reist mit (DRK-373, `_lib/ortZiel.ts`).
 */
export default async function FahrzeugAuswahl({ searchParams }: { searchParams: Promise<{ fz?: string | string[]; gescannt?: string | string[] }> }) {
  const roh = await searchParams;
  const fz = einWert(roh.fz);
  const gescannt = einWert(roh.gescannt);
  const db = getDb();
  const zugang = await requireHelferSitzung(db);
  if (bereichsAbweisung(zugang, "check")) redirect(startPfad(zugang.reichweite, zugang.fahrzeugBindung));

  const fahrzeuge = fahrzeugListe(db).filter((f) => f.aktiv);
  const gebunden = zugang.fahrzeugBindung ? fahrzeuge.find((f) => f.id === zugang.fahrzeugBindung) : undefined;
  const gewaehlt = gebunden ?? (fz ? fahrzeuge.find((f) => f.id === fz) : undefined);
  const abfrage = new URLSearchParams();
  if (gewaehlt) abfrage.set("fz", gewaehlt.id); else if (fz) abfrage.set("fz", fz);
  if (gescannt) abfrage.set("gescannt", gescannt);
  const checkPfad = `/helfer/check${abfrage.size > 0 ? `?${abfrage}` : ""}`;
  if (!gewaehlt) redirect(checkPfad);

  const einheit = technikEinheit(db, gewaehlt.id);
  if (!hatTechnikCheck(einheit) || !darfTechnikCheck(zugang, gewaehlt.id)) redirect(checkPfad);

  const uebergangen = gebunden && gescannt && gescannt !== gebunden.id ? fahrzeuge.find((f) => f.id === gescannt) ?? null : null;
  const zuletzt = letzterCheckZeitpunkt(db, gewaehlt.id);
  const einsatz = leseEinsatz(einheit.stammId);
  const ziel = (art: "kurz" | "voll") => {
    const q = new URLSearchParams(abfrage);
    q.set("art", art);
    return `/helfer/check?${q}`;
  };
  // „Mangel melden“ nur, wenn der Mangelweg des Lagerbuchs diese Einheit kennt.
  const mangelOrt = meldeOrt(db, gewaehlt.id);
  const offen = mangelOrt ? offeneMaengel(db, gewaehlt.id) : 0;
  return (
    <HelferRahmen aktiv="check" titel="Check" reichweite={zugang.reichweite} sitzungsetikett={sitzungsEtikett(zugang)} laeuftAb={zugang.laeuftAb}>
      {uebergangen && <ScanHinweis gescannt={uebergangen} gezeigt={gewaehlt} />}
      <div className={s.einheitKopf} data-rolle="auswahl-einheit">
        <div className={s.einheitKopfText}>
          <div className={s.einheitName}>{gewaehlt.name}</div>
          {gewaehlt.kennung && <div className={s.einheitKennung}>{gewaehlt.kennung}</div>}
        </div>
        {einsatz && <span data-rolle="einsatz"><HelferChip ton={EINSATZ_TON[einsatz.status]}>{einsatz.wort}</HelferChip></span>}
      </div>
      <Link className={s.kurzKachel} href={ziel("kurz")} data-rolle="wahl-kurz">
        <span className={s.kurzZuletzt} data-rolle="letzter-check">
          {zuletzt === null ? "Noch kein Check" : `Zuletzt ${fmtDatumZeit(zuletzt)}`}
        </span>
        <span className={s.kurzFuss}>
          <span className={s.kurzTitel}>Kurz-Check</span>
          <span className={s.kurzPfeil}><Ikone name="pfeil-rechts" groesse={24} /></span>
        </span>
      </Link>
      <div className={s.wahlListe} data-rolle="pruef-wahl">
        {mangelOrt && (
          <Link className={`${s.zeile} ${s.wahlZeile}`} href={`/helfer/mangel?${new URLSearchParams({ ort: gewaehlt.id })}`} data-rolle="wahl-mangel">
            <span className={s.zeileHaupt}>
              <span className={s.wahlText}>Mangel melden</span>
              {offen > 0 && <> <HelferChip ton="gelb">{offen} offen</HelferChip></>}
            </span>
            <Ikone name="chevron-rechts" groesse={16} />
          </Link>
        )}
        {/* Ein einfacher Link: das Ziel leitet auf einen anderen Host um (Falle 25). */}
        <a className={`${s.zeile} ${s.wahlZeile}`} href={technikPfad(gewaehlt.id)} data-rolle="wahl-technik">
          <span className={s.zeileHaupt}><span className={s.wahlText}>Technik prüfen</span></span>
          <Ikone name="chevron-rechts" groesse={16} />
        </a>
        <MehrZeile wege={[{ href: ziel("voll"), text: "Voll-Check", rolle: "wahl-voll" }]} />
      </div>
    </HelferRahmen>
  );
}

export const metadata = { title: "Fahrzeug prüfen" };

/** Die Einsatzbereitschaft aus der Fahrzeugverwaltung; ohne sie (nicht erreichbar) steht kein Chip. */
function leseEinsatz(stammId: string): ReturnType<typeof einsatzbereitschaft> {
  try {
    return einsatzbereitschaft(stammId);
  } catch {
    return null;
  }
}

const EINSATZ_TON: Record<string, AmpelTon> = {
  einsatzbereit: "ok", eingeschraenkt: "gelb", ungeklaert: "gelb", nicht_einsatzbereit: "rot",
};

function offeneMaengel(db: DB, lagerortId: string): number {
  return db.select({ n: count() }).from(maengel)
    .where(and(eq(maengel.lagerortId, lagerortId), isNull(maengel.erledigtAt))).get()?.n ?? 0;
}
