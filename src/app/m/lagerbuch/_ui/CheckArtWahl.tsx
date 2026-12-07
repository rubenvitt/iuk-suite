import Link from "next/link";
import { dieseEinheit, einheitMeta, type Einheitenart } from "../_lib/konstanten";
import { STICHPROBE_GARANTIE_TAGE } from "../_lib/domain/stichprobe";
import { HelferChip } from "./HelferChip";
import { Ikone } from "./ikonen";
import s from "./helfer.module.css";

/**
 * KURZCHECK ODER VOLLCHECK — IDA-222.
 *
 * Der Schirm zwischen Einheitenwahl und Check. SERVER COMPONENT, zwei Links:
 * die Wahl ist eine Navigation (`?art=`), keine Client-Zustandsmaschine — so
 * laedt die Seite danach nur, was die gewaehlte Art braucht, und die Stichprobe
 * wird auf dem Server gezogen, nicht auf dem Telefon.
 *
 * ⚠️ `gescannt` REIST MIT. Die Seite zeigt den Hinweis „dein Scan gilt hier
 * nicht" nur auf dem Etikettenweg (DRK-373), und der erkennt sich an
 * `?fz=…&gescannt=…`. Liesse der Link `gescannt` fallen, verschwaende der
 * Hinweis genau einen Klick bevor gezaehlt wird.
 */
export function CheckArtWahl({
  fahrzeug,
  gescannt,
  kurz,
  plombenGesamt,
  geraeteGesamt = 0,
  sauerstoff = true,
  letzterCheckText,
}: {
  fahrzeug: { id: string; name: string; kennung: string | null; einheitenart: Einheitenart | null };
  gescannt: string | undefined;
  kurz: {
    /** Positionen der heutigen Stichprobe. */
    positionen: number;
    /** IDA-432: jede aktive Plombe wird im Kurzcheck abgelesen. */
    plomben: number;
    abgedeckt: number;
    gesamt: number;
    /** IDA-447: Geräte des heutigen Kurzchecks (Pflichtgeräte und vier im Wechsel). */
    geraete?: number;
  };
  plombenGesamt: number;
  /** IDA-447: alle aktiven Geräte der Einheit. */
  geraeteGesamt?: number;
  /** Hat die Einheit Sauerstoffflaschen? */
  sauerstoff?: boolean;
  letzterCheckText: string | null;
}) {
  const ziel = (art: "kurz" | "voll") => {
    const q = new URLSearchParams({ fz: fahrzeug.id, art });
    if (gescannt) q.set("gescannt", gescannt);
    return `/helfer/check?${q.toString()}`;
  };
  /*
   * IDA-447: die Geräte mit ihrer Zahl — „3 von 9 Geräten prüfen“ sagt, dass der Kurzcheck auch hier
   * nur einen Teil nimmt. Eine Zahl, die fehlt (Aufruf von vorher), fällt auf den alten Satz zurück.
   */
  const geraeteKurz = kurz.geraete ?? geraeteGesamt;
  const geraeteTeil = geraeteGesamt === 0
    ? null
    : geraeteKurz === geraeteGesamt
      ? `${geraeteGesamt === 1 ? "1 Gerät" : `alle ${geraeteGesamt} Geräte`} prüfen`
      : `${geraeteKurz} von ${geraeteGesamt} Geräten prüfen`;
  const teile = [
    kurz.plomben > 0 && `${kurz.plomben} ${kurz.plomben === 1 ? "Plombe" : "Plomben"} ablesen`,
    (kurz.positionen > 0 || kurz.gesamt > 0)
      && `${kurz.positionen} ${kurz.positionen === 1 ? "Position" : "Positionen"} zählen`,
    ...(kurz.geraete === undefined ? ["Geräte und Sauerstoff"] : [geraeteTeil, sauerstoff && "Sauerstoff"]),
  ].filter(Boolean);

  return (
    <>
      <div className={s.schirmKopf} data-rolle="check-einheit">
        {fahrzeug.name} · {einheitMeta(fahrzeug)}
      </div>
      <div className={s.letzterCheck} data-rolle="letzter-check">
        {letzterCheckText === null
          ? `Noch kein Check erfasst — das ist der erste für ${dieseEinheit(fahrzeug.einheitenart)}.`
          : `Letzter Check: ${letzterCheckText}`}
      </div>
      <div className={`${s.karte} ${s.kartePad}`}>
        <div className={s.zeileName}>Welchen Check machst du?</div>
      </div>
      <div className={s.karte} data-rolle="check-art-wahl">
        <Link className={s.zeile} href={ziel("kurz")} data-rolle="check-art-kurz">
          <div className={s.zeileHaupt}>
            <div className={s.zeileName}>Kurzcheck</div>
            <p className={s.fussnote} style={{ margin: "4px 0 0" }}>{teile.join(" · ")}</p>
          </div>
          <Ikone name="chevron-rechts" />
        </Link>
        <Link className={s.zeile} href={ziel("voll")} data-rolle="check-art-voll">
          <div className={s.zeileHaupt}>
            <div className={s.zeileName}>Vollcheck</div>
            <p className={s.fussnote} style={{ margin: "4px 0 0" }}>
              {kurz.gesamt > 0 ? `Alle ${kurz.gesamt} Positionen zählen` : `Alle ${geraeteGesamt} Geräte prüfen`}
              {plombenGesamt > 0 && " · Plomben neu setzen"}
            </p>
          </div>
          <Ikone name="chevron-rechts" />
        </Link>
      </div>
      {/*
        WIE GUT KENNEN WIR DIE EINHEIT? Die Zahl sagt, ob der Kurzcheck gerade
        reicht: wird sie klein, kommen die Stichproben nicht mehr hinterher,
        und ein Vollcheck ist faellig.
      */}
      {kurz.gesamt > 0 && (
        <div className={`${s.karte} ${s.kartePad}`} data-rolle="check-abdeckung">
          <div className={s.zeileMeta}>
            <HelferChip ton={kurz.abgedeckt === kurz.gesamt ? "ok" : "grau"}>
              {kurz.abgedeckt} von {kurz.gesamt}
            </HelferChip>
            <span>in den letzten {STICHPROBE_GARANTIE_TAGE} Tagen gezählt oder verplombt</span>
          </div>
        </div>
      )}
    </>
  );
}
