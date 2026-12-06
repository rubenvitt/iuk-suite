import { fachSchluessel, lagekarte, laufwegFolge, SEITE_LABEL, type FachLage, type Seite } from "../_lib/domain/laufweg";
import s from "./lagekarte.module.css";

/**
 * IDA-441 — DIE LAGEKARTE: die Fächer eines Fachplans als Grundriss von oben, vorn ist oben.
 * Links und rechts laufen von vorn nach hinten, das Heck liegt unten, der Innenraum in der Mitte,
 * was man heraustragen kann daneben. Die Zahl im Kreis ist der Schritt im Laufweg des Checks.
 *
 * GEZEICHNET WIRD NUR AUS SEITE UND REIHENFOLGE (Gesprächsnotiz 05.12.): keine Koordinaten,
 * keine Fahrzeugskizze, nichts, was jemand zusätzlich pflegen müsste.
 *
 * Kein "use client", kein antd, kein Icon (Fallen 1, 6, 7): Server Components binden sie direkt.
 */
export type LagekarteFach = FachLage & { name: string };

const SEITEN_KLASSE: Record<Exclude<Seite, "tragbar">, string | undefined> = {
  links: s.links,
  innen: s.innen,
  rechts: s.rechts,
  heck: s.heck,
};

export function Lagekarte({ faecher, titel = "Lagekarte" }: { faecher: readonly LagekarteFach[]; titel?: string }) {
  const lagen = new Map(faecher.map((f) => [fachSchluessel(f.name), f]));
  const schritt = new Map(
    faecher.map((f) => f.name).sort(laufwegFolge(lagen)).map((name, i) => [name, i + 1]),
  );
  const karte = lagekarte(faecher);

  const liste = (seite: Seite) => (karte[seite].length === 0 ? (
    <span className={s.leer}>keine Fächer</span>
  ) : (
    <ol className={s.faecher}>
      {karte[seite].map((f) => (
        <li key={f.name} className={s.fach} data-rolle="lagekarte-fach" data-seite={seite}>
          <span className={s.schritt} aria-label={`Schritt ${schritt.get(f.name)}`}>{schritt.get(f.name)}</span>
          <span>{f.name}</span>
        </li>
      ))}
    </ol>
  ));

  return (
    <figure className={s.karte} aria-label={titel} data-rolle="lagekarte">
      <div className={s.grundriss}>
        <div className={s.vorn} aria-hidden="true">vorn</div>
        {(["links", "innen", "rechts", "heck"] as const).map((seite) => (
          <section key={seite} className={`${s.seite} ${SEITEN_KLASSE[seite]}`} aria-label={SEITE_LABEL[seite]}>
            <span className={s.seitenName}>{SEITE_LABEL[seite]}</span>
            {liste(seite)}
          </section>
        ))}
      </div>
      {karte.tragbar.length > 0 ? (
        <section className={`${s.seite} ${s.tragbar}`} aria-label={SEITE_LABEL.tragbar}>
          <span className={s.seitenName}>{SEITE_LABEL.tragbar}</span>
          {liste("tragbar")}
        </section>
      ) : null}
      <figcaption className={s.legende}>
        Der Check beginnt vorn links, geht links nach hinten, über das Heck, rechts wieder nach vorn,
        dann in den Innenraum und zuletzt zu dem, was man heraustragen kann.
      </figcaption>
    </figure>
  );
}
