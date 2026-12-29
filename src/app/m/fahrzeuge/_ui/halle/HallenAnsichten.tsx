import s from "./halle.module.css";

export interface HallenAnsicht {
  titel: string;
  href: string;
  aktiv: boolean;
}

/** Termine und je Standort ein Grundriss. Volle Seitenaufrufe statt `next/link`: der Schirm merkt sich so die Adresse, und nichts lädt vor. */
export function HallenAnsichten({ ansichten }: { ansichten: readonly HallenAnsicht[] }) {
  if (ansichten.length < 2) return null;
  return (
    <nav className={s.ansichten} aria-label="Ansicht">
      {ansichten.map((x) => <a key={x.href} href={x.href} aria-current={x.aktiv ? "page" : undefined}>{x.titel}</a>)}
    </nav>
  );
}
