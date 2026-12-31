/**
 * DER RAHMEN VON „MANGEL MELDEN“ UND „TECHNIK PRÜFEN“ AM TELEFON (IDA-534). Wer aus dem Lagerbuch kommt, bleibt für
 * sein Auge im Lagerbuch: derselbe Kopf, dieselben Reiter, nur führen sie zurück auf dessen Host. Ohne Lagerbuch
 * dahinter (Meldelink, Aufruf aus der Fahrzeugakte) steht derselbe dunkle Kopf ohne Reiter. Die Suite-Kopfzeile
 * steht hier nie: Haarlinie und Halle werden auf einer Seite nicht gemischt (`docs/design/README.md`, „Halle“).
 * Server Component; den Zugriff prüft die Seite.
 */
import { HelferRahmen } from "@/app/m/lagerbuch/_ui/HelferRahmen";
import l from "@/app/m/lagerbuch/_ui/helfer.module.css";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { RahmenDaten } from "../../_lib/technik/rahmen";

export function CheckRahmen({ aktiv, daten, children }: { aktiv: "check" | "mangel"; daten: RahmenDaten; children: React.ReactNode }) {
  if (daten.art === "lagerbuch") {
    return (
      <HelferRahmen
        aktiv={aktiv} basis={daten.basis} mangelOrt={daten.einheit} reichweite={daten.reichweite} sitzungsetikett={daten.etikett} laeuftAb={daten.laeuftAb}
        ausstieg={daten.konto ? undefined : (
          // Ein Formular, kein Link: ein vorgeladener Link beendete die Sitzung.
          <form action="/technik/abmelden" method="post">
            <button className={l.beenden} type="submit" data-rolle="abmelden"><Icons8Ikone name="close" groesse={14} />Abmelden</button>
          </form>
        )}
      >
        {children}
      </HelferRahmen>
    );
  }
  return (
    <div className={l.rahmen} data-rolle="check-rahmen">
      <div className={l.streifen} />
      <header className={l.kopf}>
        <div>
          <div className={l.marke}>FAHR<span className={l.markeAkzent}>ZEUGE</span></div>
          {daten.etikett && <div className={l.kopfZeile}><span className={l.etikett}>{daten.etikett}</span></div>}
        </div>
        {daten.verwaltung && <a className={l.beenden} href={daten.verwaltung}><Icons8Ikone name="arrow-right" groesse={14} />Zur Verwaltung</a>}
      </header>
      <main className={l.inhalt}>{children}</main>
    </div>
  );
}
