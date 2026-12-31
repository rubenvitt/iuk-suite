import Link from "next/link";
import { darf, type Bereich, type Reichweite } from "../_lib/helferBereich";
import { uhrzeit } from "../_lib/zeit";
import { AbmeldenKnopf } from "./AbmeldenKnopf";
import { KopfVerdichter } from "./KopfVerdichter";
import { Restzeit } from "./Restzeit";
import { Ikone } from "./ikonen";
import { UeberbestandErinnerung } from "./UeberbestandErinnerung";
import s from "./helfer.module.css";

/**
 * DER RAHMEN DES HELFER-ZWEIGS — §7.8.2.
 *
 * KEIN "use client": eine Server Component. Die einzige Insel darin ist
 * `_ui/Restzeit.tsx` (T67).
 *
 * ⚠️ DIE AKTIVMARKIERUNG IST EIN PROP (Falle 63). `HelferFrame.tsx:8-9`
 * steuert die zwei Tabs heute mit `pathname.startsWith("/helfer/check")`. Die
 * Suite hat gemessen, dass `usePathname()` den AEUSSEREN Pfad liefert
 * (`core/shell/SuiteNav.tsx`, `aktiverEintrag`) — auf dem regulaeren Weg funktioniert das
 * also weiter. WAS BRICHT, IST DER ZWEITE WEG: `core/routing.ts:54-67`
 * behandelt bereits praefixierte Pfade eigens und schliesst `/m/*` bewusst
 * NICHT aus dem Matcher aus. `/m/lagerbuch/helfer/check` rendert also, und dort
 * beginnt der Pfad nicht mit `/helfer/check` — die Tab-Leiste markierte
 * dauerhaft „Entnahme", AUCH IM FAHRZEUG-CHECK.
 *
 * Und die Messung hat zwei Raender: sie steht gegen Next 16.2.6, die Suite
 * faehrt 16.2.11; und sie entstand per `curl` gegen den Dev-Server auf
 * Wildcard-DNS, ohne Reverse-Proxy. DER SERVER-PROP MACHT DIE FRAGE
 * GEGENSTANDSLOS — der Server kennt das Segment ohnehin.
 *
 * ⚠️ `laeuftAb: null` IST DER KONTO-ZUGANG — DRK-305, und der einzige
 * Unterscheider, den dieser Rahmen braucht. Eine Kärtchen-Sitzung HAT immer
 * einen Ablauf (er steht im `exp` des Cookies); eine angemeldete Person hat
 * keinen. Daran hängen zwei Dinge, und beide wären mit einem zweiten Prop
 * daneben widersprüchlich setzbar: die Restzeit entfällt, und statt „Beenden"
 * (das ein Kärtchen-Cookie räumt, von dem es hier keins gibt) steht der Weg
 * zurück in die Verwaltung.
 *
 * ⚠️ DIE DREI ANGABEN SIND PFLICHT-PROPS, KEINE OPTIONALS. Ein Layout kann
 * einer Seite keine Props reichen; deshalb wandert der Rahmen aus dem Layout in
 * die drei Seiten, die ihn brauchen, und die beiden Helfer-Seiten rufen
 * `requireHelferSitzung(getDb())` selbst noch einmal (§7.4.3 — dasselbe
 * gecachte Handle, derselbe Primaerschluessel-Lookup). `a/[artikelId]/page.tsx`
 * hat den Wert aus seiner eigenen Weiche, und SEIN ADMIN-ZWEIG RENDERT GAR
 * NICHT, sondern leitet um — nur deshalb duerfen beide Angaben Pflicht sein.
 *
 * ⚠️ DIE `href` SIND AEUSSERE PFADE und bleiben es. Innere
 * (`/m/lagerbuch/helfer/check`) waeren die naheliegende und falsche
 * Vereinheitlichung mit Falle 49 — sie wuerden auf dem aeusseren Host doppelt
 * praefixiert.
 *
 * ⚠️ DIE TAB-LEISTE IST EIN `<nav>`, obwohl §2 Punkt 3 dem Wortlaut nach jedes
 * `nav` fuer `/helfer/*` verbietet. Der Folgesatz begrenzt das erkennbar auf die
 * SUITE-Navigation („Das Modul-Wurzel-Layout traegt ausschliesslich
 * `metadata.manifest` und `{children}`"), und E11 verlangt
 * `data-testid="lb-tableiste"` ausdruecklich AM `<nav>`. Wer den Constraint
 * woertlich nimmt und ein `<div>` baut, bricht E11 und den Teil-6-Task T171
 * (Preflight-Scan, Befund 23).
 */
export function HelferRahmen({
  aktiv,
  reichweite,
  sitzungsetikett,
  laeuftAb,
  mangelOrt,
  titel,
  ueberbestand = false,
  basis = "",
  ausstieg,
  children,
}: {
  /**
   * IDA-534: die Adresse des Lagerbuchs, wenn der Rahmen auf einem anderen Host steht. „Mangel melden“ und „Technik
   * prüfen“ am Fahrzeug liegen in der Fahrzeugverwaltung und tragen denselben Kopf und dieselben Reiter
   * (`fahrzeuge/_ui/check/CheckRahmen.tsx`). Hier leer: relative Wege.
   */
  basis?: string;
  /** Der Ausstieg auf dem fremden Host; `beenden` räumt nur das Cookie des Lagerbuchs. */
  ausstieg?: React.ReactNode;
  /**
   * IDA-444: die Erinnerung an Überbestand, den dieses Gerät sich gemerkt hat („Auf RTW 1 liegen
   * seit gestern …"). Nur auf den Startseiten — Entnahme, Wahl der Einheit, Box —, nicht in einem
   * laufenden Check: dort steht der Hinweis am Fach.
   */
  ueberbestand?: boolean;
  /** Sichtbarer Seitentitel (IDA-380), z. B. „Entnahme" oder „Check". */
  titel?: string;
  /**
   * DRK-314: DREI Reiter, nicht mehr zwei. Der dritte ist die Gegenrichtung zur
   * Entnahme — „in die Box legen" statt „aus dem Regal nehmen".
   *
   * ⚠️ VIER IST DIE GRENZE (IDA-298, „Mangel"). `.tab` teilt die Leiste per
   * `flex: 1` gleichmaessig auf; bei 320px Fensterbreite bleiben je Reiter 80px,
   * abzueglich 4px Polster 76px, und die Beschriftung „Entnahme" misst 62px. Vier
   * Reiter sieht ohnehin nur, wer alles darf (Konto, Karte ohne Ort). Ein fuenfter
   * Reiter braucht ein anderes Muster, keinen weiteren Wert hier.
   *
   * „mangel" ist kein `Bereich`: melden darf jede Reichweite, es ist kein Riegel.
   */
  aktiv: Bereich | "mangel";
  /** IDA-298: der Ort, den der Reiter „Mangel" vorbelegt (z. B. der gescannte Schrank). */
  mangelOrt?: string | null;
  /**
   * WAS DIESER ZUGANG OEFFNEN DARF — DRK-406, vier Werte statt zwei seit
   * DRK-417.
   *
   * ⚠️ DIE LEISTE SCHRUMPFT AUF DIE ERLAUBTEN REITER, UND DAS IST RICHTIG SO.
   * Ein ausgegrauter Reiter waere die schlechtere Loesung: er behauptet, es gebe
   * dort etwas zu holen, und laesst jemanden am Regal dagegen tippen. Wo es
   * nichts zu waehlen gibt, steht keine Wahl.
   *
   * ⚠️ PFLICHT-PROP, KEIN OPTIONAL. Ein vergessenes `reichweite?` waere still
   * `undefined` und damit entweder ein Absturz oder — nach einem `?? BEREICHE`,
   * das jemand aus Hoeflichkeit ergaenzt — „alles erlaubt", also genau der
   * Zustand, den dieses Ticket schliesst, und zwar an der Stelle, an der man
   * ihn sieht.
   *
   * ⚠️ UND ES IST ANZEIGE, KEIN RIEGEL. Die Durchsetzung steht in den vier
   * schreibenden Actions (`bereichsAbweisung`); eine getippte Adresse kommt an
   * dieser Leiste vorbei.
   *
   * ⚠️ SIE WIRD DURCHGEREICHT, NICHT HIER GERECHNET. Jede der vier Seiten hat
   * ihren `zugang` ohnehin in der Hand, und eine zweite Ableitung an dieser
   * Stelle waere die Naht, an der Leiste und Riegel auseinanderlaufen.
   */
  reichweite: Reichweite;
  sitzungsetikett: string;
  /** `null` = angemeldetes Konto statt Kärtchen-Sitzung (DRK-305). */
  laeuftAb: Date | null;
  children: React.ReactNode;
}) {
  /*
   * EINE Ablesung fuer die Schwelle. `new Date()` und NICHT `Date.now()`:
   * `react-hooks/purity` verbietet den Aufruf einer unreinen Funktion im Render
   * und ist im Projekt ein Lint-FEHLER (gemessen: `pnpm lint` bricht mit
   * „Cannot call impure function during render" auf genau dieser Zeile). Dieselbe
   * Form wie `files/(verwaltung)/posteingang/page.tsx:56`. `.getTime()` bleibt
   * reine ms-Arithmetik und damit zonenunabhaengig (§5.16).
   */
  const jetzt = new Date();

  return (
    <div className={s.rahmen} data-rolle="lb-rahmen">
      <div className={s.streifen} data-rolle="lb-streifen" />
      <KopfVerdichter />

      <header className={s.kopf}>
        <div>
          <div className={s.marke}>
            LAGER<span className={s.markeAkzent}>BUCH</span>
          </div>
          {/*
            IDA-446 — ZWEI SCHMALE ZEILEN STATT DREI, auch am Telefon: Marke oben, darunter
            Sitzungskennung und Restzeit in EINER Zeile. Die Kennung gibt nach (Auslassung), die
            Restzeit nicht; erst die Warnung bekommt eine eigene Zeile.
          */}
          <div className={s.kopfZeile}>
          <span className={s.etikett}>{sitzungsetikett}</span>
          {/*
            DIE EINE AUFRUFFORM. Uhrzeit und Schwelle rechnet der SERVER, die
            Insel zeigt und aktualisiert nur (§3.4.3 Punkt 1). `uhrzeit()` ist
            zonenexplizit (§4.5); die Differenz zweier Zeitstempel ist reine
            ms-Arithmetik und damit zonenunabhaengig (§5.16).

            ⚠️ DIE 30 MINUTEN STEHEN HIER NOCH EINMAL, statt aus `Restzeit.tsx`
            importiert zu werden — DAS IST FALLE 6, NICHT NACHLAESSIGKEIT.
            `Restzeit.tsx` traegt "use client"; ein WERT von dort kaeme in dieser
            Server Component als Client-Referenz an, HTTP 500 fuer die ganze
            Seite — und weder `pnpm build` noch Vitest sehen es. Wandert die
            Schwelle, gehoert sie in ein Modul ohne "use client" (`_lib/`).
          */}
          {laeuftAb !== null && (
            <Restzeit
              uhrzeit={uhrzeit(laeuftAb)}
              laeuftAb={laeuftAb}
              warntInitial={laeuftAb.getTime() - jetzt.getTime() <= 30 * 60_000}
            />
          )}
          </div>
        </div>

        {ausstieg ?? (laeuftAb === null ? (
          /*
           * DER KONTO-WEG — DRK-305. KEIN `beenden`: die Action löscht das
           * Kärtchen-Cookie, und hier gibt es keins. Sie liefe ins Leere und
           * setzte die angemeldete Person wortlos aufs Gate, wo sie einen Code
           * eingeben soll, den sie nicht hat.
           *
           * Ein ECHTER Link, kein Knopf: die Verwaltung liegt auf demselben
           * Host, aber außerhalb dieses Rahmens — ein Dokumentwechsel ist hier
           * das Richtige und liefert nebenbei frische Daten.
           */
          <Link className={s.beenden} href={`${basis}/verwaltung`}>
            <Ikone name="pfeil-rechts" groesse={14} />
            Zur Verwaltung
          </Link>
        ) : (
          /*
            FORMULAR, KEIN LINK. `beenden` ist eine Server Action (T74) — ein Link
            auf einen GET-Handler waere vorlade- und prefetch-faehig, und ein
            Prefetch, der die Sitzung beendet, ist genau die Sorte Fehler, die
            niemand reproduziert. Der Sperr- und der Ablauffall gehen ueber
            `/abmelden` (Teil 2, T26), weil ein LAYOUT kein Cookie raeumen kann.

            IDA-377: „Abmelden" statt „Beenden", mit Rueckfrage bei offenem Check —
            darum eine Client-Insel (`AbmeldenKnopf`), das Formular bleibt.
          */
          <AbmeldenKnopf />
        ))}
      </header>

      <main className={s.inhalt}>
        {/* IDA-380 — DER SEITENTITEL NENNT DIE RICHTUNG. Entnahme und Auffüllen
            sahen gleich aus (beide „Artikel wählen"), buchen aber entgegengesetzt;
            nur Titel, kein Erklärtext. Optional: Unterschritte tragen ihn nicht. */}
        {titel ? <h1 className={s.schirmTitel} data-rolle="schirm-titel">{titel}</h1> : null}
        {ueberbestand ? <UeberbestandErinnerung /> : null}
        {children}
      </main>

      {/*
        `data-testid` und `aria-label` sind ZUSICHERUNGEN an Teil 6, T171
        (§7.8.2 Punkt 5). Wer sie umbenennt, macht die einzige Pruefung fuer
        Falle 63 stumm.

        `aria-current="page"` IST DIE ZUSAGE, die CSS-Klasse folgt daraus
        (`helfer.module.css:143`, `.tab[aria-current="page"]`) — nicht
        umgekehrt. Beide Tabs tragen deshalb DIESELBE Klassenliste; damit
        prueft der E2E dieselbe Sache, die die Bildschirmleserin hoert.
      */}
      <nav className={s.tableiste} aria-label="Helfer-Bereiche" data-testid="lb-tableiste">
        {darf(reichweite, "entnahme") && (
          <Link
            href={`${basis}/helfer`}
            className={s.tab}
            aria-current={aktiv === "entnahme" ? "page" : undefined}
          >
            <Ikone name="tabelle" groesse={20} />
            <span>Entnahme</span>
          </Link>
        )}
        {/*
          DRK-417 — JEDER REITER HAENGT AN SEINEM EIGENEN BEREICH.
          Bis hierher verschwanden Box und Check GEMEINSAM, weil beide „zum
          Fahrzeug" gehoerten und es nur die eine Gegenfrage „Regal-Code?" gab.
          Seit die Entnahmebox ihre eigene Karte hat, ist das falsch: an ihr
          haengt Box OHNE Check, an einer Einheit Check UND Box, am Regal
          keines von beiden. Eine gemeinsame Bedingung koennte diese drei
          Faelle nicht mehr auseinanderhalten.
        */}
        {darf(reichweite, "box") && (
          <Link
            href={`${basis}/helfer/box`}
            className={s.tab}
            aria-current={aktiv === "box" ? "page" : undefined}
          >
            <Ikone name="box" groesse={20} />
            {/*
              DRK-314: „Box" und nicht „Entnahmebox". Der Reiter steht neben zwei
              einwortigen Beschriftungen und teilt sich die Breite mit ihnen; das
              volle Wort umbraeche auf einem 320px-Schirm. Wohin er fuehrt, sagt
              der Schirm dahinter in ganzen Saetzen.
            */}
            <span>Box</span>
          </Link>
        )}
        {darf(reichweite, "check") && (
          <Link
            href={`${basis}/helfer/check`}
            className={s.tab}
            aria-current={aktiv === "check" ? "page" : undefined}
          >
            <Ikone name="haken" groesse={20} />
            {/*
              DRK-309: NEUTRAL. Der Tab steht ueber einer Strecke, die seit
              dieser Aenderung „diese Tasche" sagt — „Fahrzeug-Check" darueber
              ist derselbe Widerspruch, nur an der Stelle, die auf JEDEM
              Helferschirm steht. Er fuehrt zur Wahl der Einheit und kann die
              Art deshalb gar nicht kennen; „Check" ist ohnehin das Wort, mit
              dem das Modul den Vorgang durchgehend benennt.
            */}
            <span>Check</span>
          </Link>
        )}
        {/*
          IDA-298 — MANGEL MELDEN STEHT AN JEDER KARTE. Ein Mangel ist keine Buchung: wer am Regal
          steht, sieht den kaputten Schrank genauso wie jemand am Fahrzeug. Darum keine `darf`-Probe.
        */}
        <Link
          href={`${basis}/helfer/mangel${mangelOrt ? `?ort=${encodeURIComponent(mangelOrt)}` : ""}`}
          className={s.tab}
          aria-current={aktiv === "mangel" ? "page" : undefined}
          data-rolle="tab-mangel"
        >
          <Ikone name="warnung" groesse={20} />
          <span>Mangel</span>
        </Link>
      </nav>
    </div>
  );
}
