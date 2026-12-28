import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { SUITE_NAME } from "@/core/vorschau";
import { zeitFormat } from "@/core/zeit";
import type { LeseDaten } from "../../_lib/leseansicht";
import { MarkdownInhalt } from "../../_lib/markdown";
import { freigabeDateiPfad, freigabePfad, freigabeSeitePfad } from "../../_lib/pfade";
import s from "./leseansicht.module.css";

/**
 * DIE LESEANSICHT EINES BEREICHS (`/o/<token>…`) — Server Component, ohne antd und ohne Client-Insel: die Suche ist
 * ein GET-Formular (`?q=`), die Seitenliste sind Links. So trägt die Seite auch ohne JavaScript, und nichts aus der
 * Datenbank landet in einem Client-Payload. Keine Sackgasse in die App (kein Link auf „/“ oder zur Anmeldung).
 */
const STAND = zeitFormat("de-DE", { day: "numeric", month: "long", year: "numeric" });

export function Leseansicht({ token, daten }: { token: string; daten: LeseDaten }) {
  const { seite, liste, suche } = daten;
  const mitSuche = (pfad: string) => (suche ? `${pfad}?q=${encodeURIComponent(suche)}` : pfad);
  return (
    <LeseRahmen>
      <header className={s.kopf}>
        <div className={s.innen}>
          <span className={s.marke}>{SUITE_NAME}</span>
          <h1 className={s.titel}>{daten.bereich}</h1>
          <form className={s.suche} role="search" action={freigabePfad(token)} method="get">
            <Icons8Ikone name="search" groesse={16} />
            <input type="search" name="q" defaultValue={suche} placeholder="In diesem Bereich suchen" aria-label="In diesem Bereich suchen" maxLength={200} enterKeyHint="search" />
            <button type="submit" className={s.suchknopf}>Suchen</button>
          </form>
        </div>
      </header>
      <div className={`${s.innen} ${s.raster}`}>
        <nav className={s.liste} aria-label={suche ? "Treffer" : "Seiten"} data-testid="wiki-oeffentlich-liste">
          {liste.map((e) => (
            <a key={e.slug} className={s.eintrag} href={mitSuche(freigabeSeitePfad(token, e.slug))} data-tiefe={Math.min(e.tiefe, 3)}
              aria-current={e.slug === seite?.slug ? "page" : undefined}>
              {e.titel}
            </a>
          ))}
          {liste.length === 0 && <span className={s.nichts}>{suche ? "Nichts gefunden" : "Noch keine Seiten"}</span>}
          {suche && <a className={s.zuruecksetzen} href={seite ? freigabeSeitePfad(token, seite.slug) : freigabePfad(token)}>Suche aufheben</a>}
        </nav>
        {seite && (
          <article key={seite.slug} className={s.artikel}>
            <h2 className={s.artikelTitel}>{seite.titel}</h2>
            <p className={s.stand}>Stand {STAND.format(seite.geaendertAm)}</p>
            <MarkdownInhalt text={seite.inhalt} ebeneVersatz={1} dateiUrl={(id) => freigabeDateiPfad(token, id)} hervorheben={suche || undefined} />
          </article>
        )}
      </div>
    </LeseRahmen>
  );
}

export function LeseRahmen({ children }: { children: React.ReactNode }) {
  return <div className={s.seite}>{children}</div>;
}

/** Ungültig, abgelaufen, abgeschaltet, unbekannt: ein Satz, kein Weg, nichts aus der Datenbank. */
export function LinkUngueltig() {
  return (
    <LeseRahmen>
      <main className={s.leer}>
        <p>Dieser Link ist nicht mehr gültig.</p>
      </main>
    </LeseRahmen>
  );
}
