import Link from "next/link";
import type { AmpelTon } from "../_lib/format";
import { technikPfad, type PruefWahl } from "../_lib/technikUebergang";
import { HelferChip } from "./HelferChip";
import { Ikone } from "./ikonen";
import { MehrZeile } from "./MehrZeile";
import s from "./helfer.module.css";

const EINSATZ_TON: Record<string, AmpelTon> = {
  einsatzbereit: "ok", eingeschraenkt: "gelb", ungeklaert: "gelb", nicht_einsatzbereit: "rot", werkstatt: "gelb",
};

/**
 * KURZ- ODER VOLL-CHECK (IDA-222, IDA-490, IDA-551) — die EINE Auswahl an der Einheit, gleich ob jemand die Karte
 * gescannt hat (`helfer/fahrzeug`) oder die Einheit selbst wählt (`helfer/check`). Oben die Einheit, darunter der
 * Kurz-Check als größte Fläche, dann ruhige Zeilen; der Voll-Check steht unter „Mehr“. Ohne technischen Check
 * fehlen nur „Technik prüfen“ und die Einsatzbereitschaft, „Mangel melden“ geht dann an die Ausrüstung.
 *
 * SERVER COMPONENT: die Wahl ist eine Navigation (`?art=`), die Stichprobe zieht danach der Server.
 * `gescannt` REIST MIT, sonst verschwände der Hinweis „dein Scan gilt hier nicht“ (DRK-373) vor dem Zählen.
 */
export function CheckArtWahl({ fahrzeug, gescannt, letzterCheckText, wahl }: {
  fahrzeug: { id: string; name: string; kennung: string | null };
  gescannt: string | undefined;
  letzterCheckText: string | null;
  wahl: PruefWahl;
}) {
  const ziel = (art: "kurz" | "voll") =>
    `/helfer/check?${new URLSearchParams({ fz: fahrzeug.id, ...(gescannt ? { gescannt } : {}), art })}`;
  const mangel = (
    <>
      <span className={s.zeileHaupt}>
        <span className={s.wahlText}>Mangel melden</span>
        {wahl.offen > 0 && <> <HelferChip ton="gelb">{wahl.offen} offen</HelferChip></>}
      </span>
      <Ikone name="chevron-rechts" groesse={16} />
    </>
  );
  const zeile = `${s.zeile} ${s.wahlZeile}`;
  return (
    <>
      <div className={s.einheitKopf} data-rolle="check-einheit">
        <div className={s.einheitKopfText}>
          <div className={s.einheitName}>{fahrzeug.name}</div>
          {fahrzeug.kennung && <div className={s.einheitKennung}>{fahrzeug.kennung}</div>}
        </div>
        {wahl.einsatz && (
          <span data-rolle="einsatz"><HelferChip ton={EINSATZ_TON[wahl.einsatz.status]}>{wahl.einsatz.wort}</HelferChip></span>
        )}
      </div>
      <Link className={s.kurzKachel} href={ziel("kurz")} data-rolle="wahl-kurz">
        <span className={s.kurzZuletzt} data-rolle="letzter-check">
          {letzterCheckText === null ? "Noch kein Check" : `Zuletzt ${letzterCheckText}`}
        </span>
        <span className={s.kurzFuss}>
          <span className={s.kurzTitel}>Kurz-Check</span>
          <span className={s.kurzPfeil}><Ikone name="pfeil-rechts" groesse={24} /></span>
        </span>
      </Link>
      <div className={s.wahlListe} data-rolle="pruef-wahl">
        {wahl.technik ? (
          <>
            {/* Einfache Links: das Ziel leitet auf einen anderen Host um (Falle 25). */}
            <a className={zeile} href={technikPfad(fahrzeug.id, "melden")} data-rolle="wahl-mangel">{mangel}</a>
            <a className={zeile} href={technikPfad(fahrzeug.id)} data-rolle="wahl-technik">
              <span className={s.zeileHaupt}><span className={s.wahlText}>Technik prüfen</span></span>
              <Ikone name="chevron-rechts" groesse={16} />
            </a>
          </>
        ) : (
          <Link className={zeile} href={`/helfer/mangel?${new URLSearchParams({ ort: fahrzeug.id })}`} data-rolle="wahl-mangel">{mangel}</Link>
        )}
        <MehrZeile wege={[{ href: ziel("voll"), text: "Voll-Check", rolle: "wahl-voll" }]} />
      </div>
    </>
  );
}
