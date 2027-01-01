"use client";

import { useActionState, useRef, useState, type RefObject } from "react";
import { Alert, Button, Card, Input, Popconfirm } from "antd";

import {
  kontingentAufstockenAction,
  zugangslinkAnlegenAction,
  zugangslinkWiderrufenAction,
  type AnlegenErgebnis,
  type ZugangslinkFormState,
} from "../(verwaltung)/zugangslinks/actions";
import { DruckTitel } from "@/core/druck/DruckTitel";
import { druckTitel } from "@/core/druck/titel";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Kartentabelle, nachRang, nachText, nachZahl, zustandsFilter } from "@/core/tabelle";
import { useFeldMarken } from "@/core/formular/useFeldMarken";
import styles from "./zugangslinks.module.css";

/**
 * DIE ABGABELINK-LISTE (Spec §4.7, §8.6, §10.1; Plan T39).
 *
 * DREI SCHREIBWEGE, DREI EINSTIEGSPUNKTE, und §10.2 hakt sie einzeln ab:
 * `zugangslinkAnlegenAction` am Knopf „Abgabelink anlegen" (auch im
 * LEERZUSTAND — sonst waere die leere Seite eine Sackgasse),
 * `kontingentAufstockenAction` AM RESTBUDGET-FELD der Zeile (dort, wo der
 * Zustand ablesbar ist), `zugangslinkWiderrufenAction` als Zeilenaktion mit
 * Rueckfrage.
 *
 * WARUM DIESE KOMPONENTE `"use client"` TRAEGT und die Seite trotzdem RSC
 * bleibt: `columns` mit `render`-Funktionen reicht FUNKTIONEN ueber die
 * RSC-Grenze, und das scheitert unabhaengig von der antd-Compound-Falle. Die
 * Seite laedt und rechnet, diese Insel bedient. Praezedenzfall im Repo:
 * `feedback/_ui/Verlauf.tsx:1`.
 *
 * DIE ZEILEN KOMMEN FERTIG HEREIN — Text, keine `Date`-Objekte, keine
 * Drizzle-Rows. Zwei Gruende: eine `Date` ueber die RSC-Grenze ist eine
 * Serialisierungsfrage, und der ZUSTAND („gueltig / abgelaufen / widerrufen")
 * haengt an einer Uhr. Rechnete ihn der Client, entschieden Server und Browser
 * an der Ablaufsekunde verschieden — und zwar still.
 *
 * DER ROHTOKEN LEBT NUR IM RENDER. Er kommt aus dem Rueckgabewert von
 * `zugangslinkAnlegenAction`, wird EINMAL gezeigt und ist nach „Schliessen"
 * nirgends mehr — kein `localStorage` (der Umweg der Alt-App, an dem die
 * QR-Historie beim Domainwechsel verloren ging), kein verstecktes Feld, keine
 * Adresszeile. Wer den Zettel verliert, legt einen neuen Link an; bei <= 72 h
 * Laufzeit ist das der Normalfall (§4.7).
 */

export type ZugangslinkZustand = "gueltig" | "abgelaufen" | "widerrufen";

export type ZugangslinkZeile = {
  id: string;
  name: string;
  /** Die ersten sieben Zeichen im Klartext (`dz-` plus vier Geheimzeichen) —
   *  genug zum Wiedererkennen, zu wenig zum Benutzen. */
  tokenStart: string;
  /** Fertiger Text, z. B. „24 h". Gerechnet aus `expires_at - created_at`, und
   *  zwar SERVERSEITIG: die Spalten fuehren SEKUNDEN (`mode: "timestamp"`). */
  laufzeitText: string;
  /**
   * ⚠️ DIESELBE Laufzeit als Zahl — allein fuer die Sortierung, angezeigt wird
   * `laufzeitText`. Ueber den Text zu sortieren waere hier besonders
   * verfuehrerisch, weil „24 h" und „72 h" zufaellig richtig stuenden; bei
   * dreistelligen Stunden kippt dieselbe Ordnung still.
   */
  laufzeitStunden: number;
  ablaufText: string;
  zustand: ZugangslinkZustand;
  budgetDateien: number;
  restDateien: number;
  budgetBytesText: string;
  restBytesText: string;
  /** `verbraucht_dateien` — der Uploads-Zaehler der Liste (§8.6). */
  uploads: number;
  /**
   * Der Dateiname des PNG-Downloads, serverseitig aus dem Namen entschaerft
   * (`_lib/zip.ts`, `entschaerfeTitel`). Er wird HIER nicht gerechnet: `zip.ts`
   * zieht ueber `_lib/av.ts` `node:net` nach, und ein Import von dort in ein
   * `"use client"`-Modul truege das ins Client-Bundle.
   */
  qrDateiname: string;
};

export type ZugangslinksListeProps = {
  zeilen: ZugangslinkZeile[];
  /**
   * Absolute Basis-Adresse der Rolle `inbox` (Protokoll, Host, ggf. Port), oder
   * `null`, solange `hostFuerRolle("inbox")` keinen Host kennt.
   *
   * ABSOLUT UND AUS DER ROLLE, nie relativ: ein relativer `/u/<token>` liefe auf
   * dem Verwaltungs-Host in ein `notFound()` (§10.2), und ein aus dem Request
   * gebauter Host truege beim Anlegen auf der falschen Domain ein Papier, das
   * beim naechsten Cutover wertlos ist. GEDRUCKT IST GEDRUCKT.
   */
  inboxBasis: string | null;
};

const ANLEGEN_START: AnlegenErgebnis = { ok: false, fieldErrors: {}, values: {} };
const FORM_START: ZugangslinkFormState = { ok: false, fieldErrors: {}, values: {} };

/** Bedeutung nie allein ueber Farbe — der Zustand steht als WORT in der Zeile. */
const ZUSTAND_TEXT: Record<ZugangslinkZustand, string> = {
  gueltig: "gültig",
  abgelaufen: "abgelaufen",
  widerrufen: "widerrufen",
};

const KEIN_HOST_TEXT =
  "Die Abgabe-Domain ist noch nicht auf die Suite umgestellt — Abgabelinks können erst danach " +
  "ausgegeben werden.";

/** Fallback, falls die aufgefrischte Liste die neue Zeile noch nicht enthaelt. */
const QR_DATEINAME_ERSATZ = "abgabelink-qr.png";

function fehlerText(zustand: AnlegenErgebnis | ZugangslinkFormState): string | null {
  if (zustand.ok) return null;
  const werte = Object.values(zustand.fieldErrors);
  return werte.length === 0 ? null : werte.join(" ");
}

export function ZugangslinksListe({ zeilen, inboxBasis }: ZugangslinksListeProps) {
  const [anlegenZustand, anlegenAbschicken] = useActionState(
    zugangslinkAnlegenAction,
    ANLEGEN_START,
  );
  const [formularOffen, setFormularOffen] = useState(false);
  /**
   * Die ID des Links, dessen Ausgabe die Person WEGGEKLICKT hat. `useActionState`
   * kennt kein Zuruecksetzen; auf die ID zu merken statt auf ein `boolean` ist
   * der Unterschied zwischen „diese Ausgabe ist erledigt" und „ab jetzt sehe ich
   * keine mehr" — der naechste Anlegen-Vorgang traegt eine andere ID und zeigt
   * seine Ausgabe wieder.
   */
  const [quittiert, setQuittiert] = useState<string | null>(null);

  const ohneHost = inboxBasis === null;
  /*
   * OHNE HOST GIBT ES KEINE AUSGABE — kein Link, kein QR, kein PNG. Das ist der
   * Zustand, der ohne die Host-Rollen-Festlegung (§3.2) unbemerkt ALTPAPIER
   * produziert haette: ein QR mit geratenem Host sieht richtig aus und ist
   * wertlos, sobald die Domain umgestellt wird. Anlegen ist in diesem Zustand
   * ohnehin gesperrt; die Bedingung steht trotzdem hier, weil eine Sperre am
   * Knopf keine Sperre an der Ausgabe ist.
   */
  const ausgabe =
    !ohneHost && anlegenZustand.ok && anlegenZustand.id !== quittiert ? anlegenZustand : null;

  return (
    <div className={styles.seite} data-testid="files-zugangslinks">
      {ausgabe !== null && inboxBasis !== null && (
        <EinmaligeAusgabe
          token={ausgabe.token}
          inboxBasis={inboxBasis}
          qrDateiname={
            zeilen.find((z) => z.id === ausgabe.id)?.qrDateiname ?? QR_DATEINAME_ERSATZ
          }
          titel={druckTitel(["Abgabelink", zeilen.find((z) => z.id === ausgabe.id)?.name])}
          schliessen={() => setQuittiert(ausgabe.id)}
        />
      )}

      {/*
       * `nichtDrucken` NUR, solange die Ausgabe offen ist: sonst waere ein
       * Ausdruck der reinen Liste ein leeres Blatt.
       */}
      <div
        className={ausgabe !== null ? styles.nichtDrucken : undefined}
        data-testid="files-zugangslinks-rest"
      >
        {/* Punkt 1 der Pruefliste: `Seitenkopf` statt eines nackten `<h1>`.
            Bleibt INNERHALB des Druck-Unterdrueckungs-`div`s (`nichtDrucken`):
            ein RSC-`Seitenkopf` in `page.tsx` liesse den Titel beim Drucken
            der Ausgabe mitlaufen, ausserhalb der eigentlich gedruckten
            Flaeche — dieselbe Stelle, an der schon `<h1>` stand. Kein
            `zurueck` — Navigationseintrag der Modulleiste, keine
            Detailseite. */}
        <Seitenkopf titel="Abgabelinks" />

        {ohneHost && (
          <Alert
            type="warning"
            showIcon
            data-testid="files-zugangslinks-kein-host"
            message="Abgabelinks sind noch nicht ausgebbar"
            description={KEIN_HOST_TEXT}
          />
        )}

        <div className={styles.knopfzeile}>
          {/* Kein `size`: `ARBEITSDICHTE` setzt `controlHeight` auf 44 (nicht
              mehr 56, korrigiert Aufgabe 12) — schon das richtige Masz;
              `size="large"` waeren 72px. */}
          <Button
            type="primary"
            disabled={ohneHost}
            data-testid="files-zugangslink-anlegen"
            onClick={() => setFormularOffen((offen) => !offen)}
          >
            Abgabelink anlegen
          </Button>
        </div>

        {formularOffen && !ohneHost && (
          <AnlegenFormular
            abschicken={anlegenAbschicken}
            zustand={anlegenZustand}
          />
        )}

        {zeilen.length === 0 ? (
          <Card data-testid="files-zugangslinks-leer">
            <p>Kein Abgabelink vorhanden.</p>
          </Card>
        ) : (
          /*
           * KEIN `scroll` UND KEIN `pagination`: beides ist jetzt Vorgabe der
           * `Datentabelle` — `{ x: "max-content" }` und „nicht blaettern".
           * `max-content` bleibt die einzige ehrliche Angabe, weil die Spalten
           * keine `width` tragen; und KEINE Spalte traegt `fixed` oder
           * `ellipsis`, `scroll.y` ist nicht gesetzt: rc-table schaltet sonst
           * auf `table-layout: fixed`, verteilt die Spalten gleichmaeszig und
           * das DESKTOP-Bild aendert sich, ohne dass irgendwo etwas
           * ueberlaeuft (`lib/Table.js:426-442`). Diese Ansicht hat KEINE
           * Kartenliste — §8.6 nennt sie nur fuer `/posteingang` —, die
           * Tabelle ist unter 768px also sichtbar und muss scrollen statt
           * umzubrechen.
           */
          <Kartentabelle<ZugangslinkZeile>
            rowKey="id"
            aria-label="Abgabelinks"
            dataSource={zeilen}
            leer={{ nichts: "Noch keine Abgabelinks", figur: "files", gefiltert: "Kein Abgabelink passt zum Filter." }}
            columns={spalten()}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * SPALTENKOEPFE SIND NACKTE ZEICHENKETTEN — die Kicker-Rolle setzt
 * `Datentabelle` selbst (`docs/design/README.md`: ueber `columns[].title`, nie
 * ueber CSS gegen `.ant-table-thead`). `aktionen` bleibt `title: ""`: kein Text,
 * keine Rolle mit Wirkung; die Aktionsspalte braucht keinen Kopf.
 *
 * ⚠️ SORTIERT WIRD NIE UEBER DEN ANZEIGETEXT. Die Laufzeit traegt dafuer ein
 * ROHFELD in der Zeile (`laufzeitStunden`); Restbudget und Uploads sind schon
 * Zahlen, und der Zustand hat eine fachliche Ordnung statt einer
 * alphabetischen (`nachRang`).
 */
function spalten() {
  return [
    /*
     * BEI 1280px PASST DIE ZEILE IN DEN RAHMEN (IDA-393; gemessen ragte sie
     * 235px hinaus): der Code steht leise unter der Bezeichnung, der Zustand
     * direkt dahinter.
     */
    {
      key: "name",
      title: "Bezeichnung",
      sorter: nachText<ZugangslinkZeile>((zeile) => zeile.name),
      render: (_: unknown, zeile: ZugangslinkZeile) => (
        <div>
          <div>{zeile.name}</div>
          {/* Kein eigener `sorter` fuer den Code: die sieben Zeichen sind ein
              zufaelliges Geheimnis. Mit Auslassungszeichen, damit niemand sie
              fuer den ganzen Code haelt und sie abzuschreiben versucht. */}
          <div className={`${styles.hinweis} ${styles.zahlen}`}>{zeile.tokenStart}…</div>
        </div>
      ),
    },
    {
      key: "zustand",
      title: "Zustand",
      /*
       * DIE ORDNUNG IST FACHLICH, NICHT ALPHABETISCH: „gueltig" zuerst, weil
       * das die Zeilen sind, an denen es etwas zu tun gibt (aufstocken,
       * widerrufen). Alphabetisch stuende „abgelaufen" oben — die Gruppe, mit
       * der niemand mehr etwas anfaengt. Deshalb `nachRang` und nicht
       * `nachText`.
       */
      sorter: nachRang<ZugangslinkZeile, ZugangslinkZustand>(
        (zeile) => zeile.zustand,
        ["gueltig", "abgelaufen", "widerrufen"],
      ),
      /* Die Filterbeschriftung kommt aus DEMSELBEN `ZUSTAND_TEXT` wie die Zelle
         — zwei Woerter fuer denselben Zustand waeren zwei Aussagen. */
      ...zustandsFilter<ZugangslinkZeile>(
        (["gueltig", "abgelaufen", "widerrufen"] as const).map((wert) => ({
          wert,
          text: ZUSTAND_TEXT[wert],
          trifft: (zeile: ZugangslinkZeile) => zeile.zustand === wert,
        })),
      ),
      render: (_: unknown, zeile: ZugangslinkZeile) => <span>{ZUSTAND_TEXT[zeile.zustand]}</span>,
    },
    {
      key: "laufzeit",
      title: "Laufzeit",
      // Ueber die STUNDEN, nicht ueber „24 h": siehe `laufzeitStunden`.
      sorter: nachZahl<ZugangslinkZeile>((zeile) => zeile.laufzeitStunden),
      render: (_: unknown, zeile: ZugangslinkZeile) => (
        <div>
          <div className={styles.zahlen}>{zeile.laufzeitText}</div>
          <div className={styles.hinweis}>bis {zeile.ablaufText}</div>
        </div>
      ),
    },
    {
      key: "restbudget",
      title: "Restbudget",
      /* Ueber die RESTLICHEN DATEIEN: die Frage an diese Spalte ist „welcher
         Link laeuft leer?", und das ist die Zahl, die als erste an ihre Grenze
         stoeszt. Die Bytes stehen daneben — ein zweiter Sortierschluessel je
         Spalte ist in antd nicht vorgesehen, und zwei Spalten daraus zu machen
         waere eine Umgestaltung ohne Auftrag. */
      sorter: nachZahl<ZugangslinkZeile>((zeile) => zeile.restDateien),
      render: (_: unknown, zeile: ZugangslinkZeile) => (
        <div className={styles.budgetZelle}>
          <span className={styles.zahlen}>
            {zeile.restDateien} von {zeile.budgetDateien} Dateien
          </span>
          <span className={styles.zahlen}>
            {zeile.restBytesText} von {zeile.budgetBytesText}
          </span>
          {/*
           * DER EINSTIEG STEHT AM ZUSTAND (§8.4, §8.6): „aufstocken" ohne die
           * Zahl daneben waere eine Aktion ohne ihren Anlass. Nur bei gueltigen
           * Links — ein widerrufener soll durch Aufstocken nicht auferstehen,
           * ein abgelaufener nicht heimlich weiterleben; die Action lehnt beides
           * ohnehin ab, aber ein Knopf, der immer scheitert, ist eine Sackgasse.
           */}
          {zeile.zustand === "gueltig" && <AufstockenFeld zeile={zeile} />}
        </div>
      ),
    },
    {
      key: "uploads",
      title: "Uploads",
      sorter: nachZahl<ZugangslinkZeile>((zeile) => zeile.uploads),
      render: (_: unknown, zeile: ZugangslinkZeile) => (
        <span className={styles.zahlen}>{zeile.uploads}</span>
      ),
    },
    {
      key: "aktionen",
      title: "",
      render: (_: unknown, zeile: ZugangslinkZeile) => (
        // Kein Rohtoken mehr vorhanden — der QR-Weg endet hier bewusst. Was
        // bleibt, ist die Kontrolle des Budgets und der Widerruf.
        <div className={styles.knopfzeile}>
          {zeile.zustand !== "widerrufen" && <WiderrufenKnopf zeile={zeile} />}
        </div>
      ),
    },
  ];
}

// ---------------------------------------------------------------------------

/** `useFeldMarken` in der Form dieser Datei: Eigenschaften fuers `Input` und der Satz darunter. */
function useMarkierung(
  praefix: string,
  zustand: AnlegenErgebnis | ZugangslinkFormState,
  formular: RefObject<HTMLFormElement | null>,
) {
  const marken = useFeldMarken(zustand, zustand.ok ? {} : zustand.fieldErrors, formular);
  return {
    beiEingabe: marken.beiEingabe,
    feld: (name: string) =>
      marken.fehler(name)
        ? { status: "error" as const, "aria-invalid": true, "aria-describedby": `${praefix}-${name}-fehler` }
        : {},
    satz: (name: string) => {
      const satz = marken.fehler(name);
      return satz ? (
        <span id={`${praefix}-${name}-fehler`} className={styles.feldFehler}>
          {satz}
        </span>
      ) : null;
    },
  };
}

function AnlegenFormular({
  abschicken,
  zustand,
}: {
  abschicken: (formData: FormData) => void;
  zustand: AnlegenErgebnis;
}) {
  const werte = zustand.ok ? {} : zustand.values;
  const formular = useRef<HTMLFormElement>(null);
  const marken = useMarkierung("fi-neu", zustand, formular);
  return (
    <Card title="Neuen Abgabelink anlegen">
      {/*
       * Ein echtes `<form action={…}>`: die Eingaben ueberleben einen
       * Serverfehler, und der Fehler kommt AM FELD an statt auf einer
       * technischen Fehlerseite mit Datenverlust (§10.1).
       */}
      <form ref={formular} onChange={marken.beiEingabe} action={abschicken} className={styles.seite}>
        <label>
          Bezeichnung
          <Input
            name="name"
            defaultValue={werte.name ?? ""}
            placeholder="Übung Nord 30.07."
            {...marken.feld("name")}
          />
          {marken.satz("name")}
        </label>
        <label>
          Laufzeit in ganzen Stunden (1–72)
          <Input
            name="laufzeitStunden"
            inputMode="numeric"
            defaultValue={werte.laufzeitStunden ?? "24"}
            {...marken.feld("laufzeitStunden")}
          />
          {marken.satz("laufzeitStunden")}
        </label>
        <label>
          Höchstzahl Dateien (leer = Vorbelegung)
          <Input
            name="budgetDateien"
            inputMode="numeric"
            defaultValue={werte.budgetDateien ?? ""}
            {...marken.feld("budgetDateien")}
          />
          {marken.satz("budgetDateien")}
        </label>
        <label>
          Speicherplatz in MiB (leer = Vorbelegung)
          <Input
            name="budgetMib"
            inputMode="numeric"
            defaultValue={werte.budgetMib ?? ""}
            {...marken.feld("budgetMib")}
          />
          {marken.satz("budgetMib")}
        </label>
        <div className={styles.knopfzeile}>
          <Button type="primary" htmlType="submit" data-testid="files-zugangslink-absenden">
            Anlegen
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function EinmaligeAusgabe({
  token,
  inboxBasis,
  qrDateiname,
  titel,
  schliessen,
}: {
  token: string;
  inboxBasis: string;
  qrDateiname: string;
  titel: string;
  schliessen: () => void;
}) {
  const adresse = `${inboxBasis}/u/${token}`;
  const qrAdresse = `${inboxBasis}/api/u/${token}/qr.png`;

  return (
    <section
      className={`${styles.ausgabe} ${styles.druckbereich}`}
      data-testid="files-zugangslink-ausgabe"
    >
      <DruckTitel titel={titel} />
      <h2>Abgabelink — jetzt notieren oder ausdrucken</h2>
      <p className={styles.hinweis}>
        Dieser Code wird nur dieses eine Mal angezeigt. Danach ist er nirgends mehr abrufbar — wer
        ihn verliert, legt einen neuen Abgabelink an.
      </p>
      <p className={styles.token}>{token}</p>
      <a className={styles.link} data-testid="files-zugangslink-link" href={adresse}>
        {adresse}
      </a>
      {/*
       * Absolute Adresse auf die INBOX-Domain. Der `<img>`-Abruf traegt das
       * Sitzungs-Cookie mit, weil es ueber `AUTH_COOKIE_DOMAIN` auf der
       * gemeinsamen Elterndomain sitzt — die Route ist gegatet (§8.7).
       *
       * eslint-disable-next-line @next/next/no-img-element — `next/image` haette
       * hier zwei Fehler auf einmal: es braeuchte einen `remotePatterns`-Eintrag
       * in `next.config.ts` fuer die Inbox-Domain (eine Datei, die dieses Modul
       * nichts angeht), und es liefe ueber den Optimierer der VERWALTUNGS-Domain
       * — ein zweiter, ungegateter Weg zu einer gegateten Nutzlast. Ein PNG von
       * 512px ist ausserdem genau die Groesse, die es sein soll; der Optimierer
       * hat hier nichts zu tun. Dieselbe Entscheidung wie in
       * `feedback/_ui/QrGross.tsx:75-80`.
       */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={styles.qr}
        data-testid="files-zugangslink-qr"
        src={qrAdresse}
        alt={`QR-Code für den Abgabelink ${token}`}
        width={220}
        height={220}
      />
      <div className={`${styles.knopfzeile} ${styles.druckAus}`}>
        {/*
         * `?w=1024` fuer den Ausdruck, `?dl=1` fuer den Download — und das ist
         * der GANZE Vertrag: die Route liest ausschliesslich `w` (geklemmt auf
         * 2048) und `dl` (`api/u/[token]/qr.png/route.ts`). Jeder weitere
         * Parameter waere eine Zusage, die niemand einloest.
         *
         * DEN DOWNLOAD MACHT DIE ROUTE, NICHT DAS ATTRIBUT. `download` wird bei
         * FREMDER Herkunft ignoriert, und fremd ist die Herkunft hier nicht
         * zufaellig, sondern per Konfiguration garantiert: die Route liegt auf
         * der Inbox-Domain, und `validateFilesHosts` verbietet, dass beide
         * Rollen denselben Host tragen (`_lib/hostRolle`). Wirksam ist `?dl=1`:
         * darauf antwortet die Route mit `Content-Disposition: attachment` und
         * dem Namen aus der DATENBANK (§8.7, Dateiname nach §7.9). Ohne diesen
         * Parameter bleibt dieselbe Adresse das reine Bild — das `<img>` oben
         * und die Druckansicht haengen daran.
         *
         * `target="_blank"` BLEIBT TRAGEND, auch mit dem Download. Eine Antwort
         * mit `attachment` laesst den Tab normalerweise stehen — aber
         * „normalerweise" ist hier zu wenig: rendert die Antwort wider Erwarten
         * doch (verschluckte Kopfzeile, Zwischenspeicher, Proxy), navigierte der
         * Browser im selben Tab weg, diese Insel floege aus dem Baum,
         * `useActionState` finge wieder bei `ANLEGEN_START` an — und der
         * Rohtoken waere vernichtet, ohne dass ihn jemand notiert hat (§4.7).
         * Der Zurueck-Knopf braechte eine Seite OHNE Token.
         *
         * `download` bleibt daneben stehen: es kostet nichts, greift sofort,
         * falls die Ansicht je auf denselben Host wandert, und traegt denselben
         * Namen wie die Kopfzeile — beide leiten ihn ueber `entschaerfeTitel`
         * aus `zugangslinks.name` ab (§7.9), diese Seite in `page.tsx`, die
         * Route selbst aus der Zeile.
         */}
        <Button
          href={`${qrAdresse}?w=1024&dl=1`}
          target="_blank"
          rel="noopener"
          download={qrDateiname}
          data-testid="files-zugangslink-png"
        >
          QR als PNG laden
        </Button>
        <Button data-testid="files-zugangslink-drucken" onClick={() => window.print()}>
          Drucken
        </Button>
        <Button
          type="primary"
          data-testid="files-zugangslink-ausgabe-schliessen"
          onClick={schliessen}
        >
          Schließen
        </Button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function AufstockenFeld({ zeile }: { zeile: ZugangslinkZeile }) {
  const [zustand, abschicken, laeuft] = useActionState(kontingentAufstockenAction, FORM_START);
  const [offen, setOffen] = useState(false);
  const formular = useRef<HTMLFormElement>(null);
  const marken = useMarkierung(`fi-auf-${zeile.id}`, zustand, formular);

  /*
   * DER ZWEITE KLICK IST KEINE WIEDERHOLUNG, SONDERN EINE ZWEITE AUFSTOCKUNG:
   * `kontingentAufstockenAction` schreibt `budget + <zusatz>` und ist damit
   * NICHT idempotent. Erfolg meldet sie bewusst ohne Text (`return { ok: true }`),
   * und das Restbudget darueber aendert sich ueber `revalidatePath` nur um ein
   * paar Ziffern in derselben Zelle — wer nicht sieht, dass etwas passiert ist,
   * klickt noch einmal. Das geschlossene Feld IST die Quittung.
   *
   * Nur bei `ok`: ein Fehler muss das Formular offen lassen, sonst waere mit ihm
   * auch die Eingabe weg.
   *
   * KEIN `useEffect`. React nennt genau diesen Fall „adjusting state when a prop
   * changes" und will ihn WAEHREND des Renderns erledigt haben; ein Effekt waere
   * eine zweite Renderrunde und ist im Projekt Lint-FEHLER
   * (`react-hooks/set-state-in-effect`). Der zuletzt gesehene Zustand muss dabei
   * gemerkt werden, weil `useActionState` sein `ok` nie zuruecknimmt — ohne den
   * Vergleich bliebe das Feld nach dem ersten Erfolg fuer immer zu.
   */
  const [gesehen, setGesehen] = useState(zustand);
  if (gesehen !== zustand) {
    setGesehen(zustand);
    if (zustand.ok) setOffen(false);
  }

  return (
    <>
      {/* KEIN `size="small"` MEHR (korrigiert Aufgabe 12): `ARBEITSDICHTE`
          setzt `controlHeight` auf 44 — die alte Ausnahme „56px-Zeilenaktion
          sprengt die Zeile" traegt nicht mehr, `size="small"` faellt auf 24px
          und unterbietet die Mindesttapflaeche (`docs/design/README.md`,
          Falle 4). */}
      <Button
        data-testid={`files-zugangslink-aufstocken-${zeile.id}`}
        onClick={() => setOffen((auf) => !auf)}
      >
        Kontingent aufstocken
      </Button>
      {offen && (
        <form
          ref={formular}
          onChange={marken.beiEingabe}
          action={abschicken}
          className={styles.aufstockenFormular}
        >
          <input type="hidden" name="id" value={zeile.id} />
          {/*
           * ZUWACHS, nicht neue Summe — die Feldnamen sagen es. Eine absolute
           * Zahl liesze sich versehentlich NACH UNTEN setzen, mitten in einem
           * laufenden Vorgang, und das `UPDATE` koennte einen gleichzeitigen
           * Upload ueberschreiben.
           */}
          <Input
            name="zusatzDateien"
            inputMode="numeric"
            aria-label={`Zusätzliche Dateien für ${zeile.name}`}
            placeholder="+ Dateien"
            {...marken.feld("zusatzDateien")}
          />
          {marken.satz("zusatzDateien")}
          <Input
            name="zusatzMib"
            inputMode="numeric"
            aria-label={`Zusätzlicher Speicherplatz in MiB für ${zeile.name}`}
            placeholder="+ MiB"
            {...marken.feld("zusatzMib")}
          />
          {marken.satz("zusatzMib")}
          {/* Waehrend der Vorgang laeuft, ist der Knopf gesperrt — siehe oben:
              ein zweiter Absender addierte ein zweites Mal. Kein `size="small"`
              mehr — siehe Kommentar oben. */}
          <Button
            htmlType="submit"
            loading={laeuft}
            disabled={laeuft}
            data-testid={`files-zugangslink-aufstocken-absenden-${zeile.id}`}
          >
            Aufstocken
          </Button>
          {marken.satz("id")}
        </form>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function WiderrufenKnopf({ zeile }: { zeile: ZugangslinkZeile }) {
  const [zustand, abschicken] = useActionState(zugangslinkWiderrufenAction, FORM_START);
  const formular = useRef<HTMLFormElement>(null);
  const fehler = fehlerText(zustand);

  return (
    <form action={abschicken} ref={formular}>
      <input type="hidden" name="id" value={zeile.id} />
      <Popconfirm
        title="Abgabelink widerrufen?"
        description={`„${zeile.name}" nimmt danach keine Abgaben mehr an. Die Zeile bleibt mit ihrem Uploads-Zähler in der Liste.`}
        okText="Widerrufen"
        cancelText="Abbrechen"
        onConfirm={() => formular.current?.requestSubmit()}
      >
        {/*
         * `danger` OHNE `type="primary"`: `colorError === colorPrimary ===
         * #c8000f`, ein roter Vollknopf waere pixelgleich mit einer
         * Primaeraktion. Rot bleibt am Rand.
         */}
        {/* Kein `size="small"` mehr — siehe `AufstockenFeld` oben. */}
        <Button danger data-testid={`files-zugangslink-widerrufen-${zeile.id}`}>
          Widerrufen
        </Button>
      </Popconfirm>
      {fehler !== null && <span className={styles.feldFehler}>{fehler}</span>}
    </form>
  );
}
