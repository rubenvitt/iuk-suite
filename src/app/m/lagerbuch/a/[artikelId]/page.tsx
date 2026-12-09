import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireLagerbuchHost } from "../../_lib/host";
import { bereichsAbweisung, darf, startPfad } from "../../_lib/helferBereich";
import { helferZugangOderNull, kontoZugangOderNull } from "../../_lib/helferZugang";
import { sitzungsEtikett, zugangsKennung } from "../../_lib/zugangHerkunft";
import { artikelDetailHelfer } from "../../_lib/lesepfade/artikel";
import { gemerktesZiel } from "../../_lib/lesepfade/entnahmeZiel";
import { bestandJeArtikelAnOrt } from "../../_lib/lesepfade/bestand";
import { aktiverSchrank } from "../../_lib/lesepfade/orte";
import { entnahmeLager } from "../../_lib/lesepfade/lager";
import { einWert } from "../../_lib/suchparameter";
import { ZIEL_COOKIE } from "../../_lib/entnahmeZiel";
import { tokenZielPfad } from "../../_lib/tokenZiel";
import { getDb } from "../../_db/client";
import { HelferRahmen } from "../../_ui/HelferRahmen";
import { Entnahme } from "../../_ui/Entnahme";
import { LeerZustand } from "../../_ui/LeerZustand";
import s from "../../_ui/helfer.module.css";

/**
 * DER REGALETIKETT-DEEP-LINK — §7.4.3.
 *
 * DIE ROLLEN-WEICHE HAT DREI AUSGAENGE (`cordon.ts:61`:
 * `allowed = isA ? hasHelfer || isAdmin : hasHelfer`):
 *
 *   1. Kaertchen-Sitzung vorhanden → RENDERN (`HelferRahmen` + `Entnahme`)
 *   2. kein Kaertchen, aber Konto  → RENDERN, plus Weg in die Verwaltung
 *   3. weder noch                  → `redirect("/?returnTo=/a/<id>")`
 *
 * Die Reihenfolge ist bindend, und die erste Frage ist die nach dem KAERTCHEN:
 * sonst muesste ein Admin am Regal das Kaertchen beiseitelegen, um entnehmen zu
 * koennen.
 *
 * ⚠️ AUSGANG 2 HAT SICH MIT DRK-305 UMGEDREHT, und der Anlass war ein Defekt,
 * kein Geschmack. Bis dahin leitete er in die Verwaltung um — richtig, solange
 * eine angemeldete Person im Helfer-Ast ueberhaupt nichts zu suchen hatte. Seit
 * DRK-305 hat sie dort etwas zu suchen, und die Umleitung machte den neuen
 * Einstieg „Bestand → Entnahme“ nach genau einem Klick unbrauchbar: die
 * Artikelliste unter `/helfer` verlinkt JEDE Zeile hierher, und die Zielwahl
 * (Schrank → Fahrzeug) haengt am gerenderten Zweig. Gefunden hat das die
 * Codex-Review zu PR #164 — kein Tor sah es, weil beide Seiten je fuer sich
 * antworteten.
 *
 * ⚠️ VERLOREN GEHT DABEI NICHTS: der Weg in die Verwaltung steht jetzt als
 * LINK auf der Seite statt als Umleitung davor. Ein Regaletikett ist ein
 * Regal-Gegenstand, die Entnahme also die naheliegendere Handlung; wer das
 * Artikelblatt will, ist einen Klick entfernt statt null. Wer die Umleitung
 * zurueckholt, macht den Entnahme-Einstieg wieder kaputt — und zwar still.
 *
 * ⚠️ VORLAGE FUER `g/[code]/page.tsx` (Teil 6, T164) — ABER NICHT 1:1. E1
 * verspricht, dass Teil 6 diese Weiche nicht neu herleiten muss; §6 loest das
 * nicht ein (Preflight-Scan, Befund 27), deshalb steht sie hier. DER
 * FACHLICHE UNTERSCHIED: `/g/<code>` ist ein BARCODE-Nachschlag und leitet in
 * ALLEN Trefferfaellen weiter — mit Helfer-Sitzung nach `/a/<id>` bzw.
 * `/helfer`, als Admin in die Verwaltung, sonst aufs Gate. `/a/<id>` RENDERT im
 * ersten Fall; nur die Ausgaenge 2 und 3 sind deckungsgleich. Wer `/g` aus
 * dieser Datei ableitet, uebernimmt die Ausgaenge, nicht den Renderzweig.
 *
 * ⚠️ DER KONTO-ZWEIG IST EIN PRAEDIKAT, KEIN RIEGEL (§3.2.1):
 * `kontoZugangOderNull` liefert `null` statt zu werfen. Der DRITTE Fall ist
 * „keine Sitzung → Gate mit returnTo“, und ein Riegel schickte ihn nach
 * `/login` — also genau die Helferin, fuer die diese Seite gebaut ist
 * (§11.5 Zustand 18).
 *
 * ⚠️ BEIDE GERENDERTEN ZWEIGE LIEFERN JETZT `sitzungsetikett` UND `laeuftAb`.
 * Die Pflicht-Props am `HelferRahmen` bleiben damit Pflicht — `laeuftAb` ist im
 * Konto-Fall `null`, und das ist dort der Wert, nicht ein fehlender Wert
 * (§7.8.2, `_ui/HelferRahmen.tsx`).
 *
 * ⚠️ DIESE SEITE LOEST IHREN ZUGANG SELBST AUF. Ein LAYOUT kann einer Seite
 * keine Props reichen — deshalb steht `helferZugangOderNull(getDb())` hier und
 * nicht eine Ebene hoeher (`_ui/HelferRahmen.tsx:28-34`, N-11).
 *
 * ⚠️ `/a/<id>` bleibt in der Cordon-Allowlist und bleibt SCHLEIFENFREI — die
 * Weiche hier leitet eine angemeldete Person NIRGENDWOHIN mehr um, sie rendert.
 * Damit ueberlebt ein gescanntes Regaletikett den Umweg ueber Pocket ID erst
 * recht (`_lib/zugang.ts`, `adminLandingPfad`).
 */
export const dynamic = "force-dynamic";

export default async function ArtikelDeepLink({
  params,
  searchParams,
}: {
  params: Promise<{ artikelId: string }>;
  /** IDA-295 — der Schrank, aus dessen Liste der Artikel gewaehlt wurde. */
  searchParams?: Promise<{ ort?: string | string[] }>;
}) {
  requireLagerbuchHost(await headers()); // §2.6 — erste Anweisung
  const { artikelId } = await params;
  const db = getDb();

  /*
   * AUSGANG 1 VOR AUSGANG 2 — das Kaertchen zuerst. Dieselbe Reihenfolge wie in
   * den beiden werfenden Riegeln (`_lib/helferZugang.ts`): wer ein Kaertchen
   * eingeloest hat, behaelt dessen Kontext, auch wenn er nebenbei angemeldet
   * ist.
   */
  const zugang = (await helferZugangOderNull(db)) ?? (await kontoZugangOderNull(db));

  if (!zugang) {
    /*
     * AUSGANG 3 — Gate MIT returnTo. Ohne das `returnTo` liefe der Deep-Link
     * nach dem Einloesen des Kaertchens ins Leere, und die Person stuende mit
     * dem gescannten Etikett in der Hand vor der Artikelsuche.
     *
     * AEUSSERER Pfad (§2.1 g): der Browser steht auf dem Modul-Host,
     * `decideRoute` praefixiert danach; ein innerer `/m/lagerbuch/...` wuerde
     * doppelt praefixiert.
     *
     * DRK-493: `artikelId` kommt von Next DEKODIERT herein. Den Pfad baut
     * `tokenZielPfad` — dieselbe, kodierte Adresse, auf der das Kaertchen landet.
     */
    redirect(`/?returnTo=${encodeURIComponent(tokenZielPfad("artikel", artikelId))}`);
  }

  // Beim Kaertchen kommen `code` und `label` aus der DB-ZEILE, nicht aus dem
  // Cookie (§3.4.4): dort sind sie AKTUELL, waehrend ein Cookie sie zwoelf
  // Stunden einfriert. Beim Konto steht der Name der Person da.
  const etikett = sitzungsEtikett(zugang);

  /*
   * AUSGANG 4 — DRK-417: DAS REGALETIKETT MIT DEM FALSCHEN CODE IN DER HAND.
   *
   * Seit die Reichweite am Ort haengt, gibt es Codes ohne Entnahme: die Karte an
   * einer Einheit und die an der Entnahmebox. Wer mit einer davon ein
   * Regaletikett scannt, bekam bis hierher die volle Entnahmeflaeche — genau
   * den Weg, den dieses Ticket schliesst.
   *
   * ⚠️ EIN GESAGTER ZUSTAND, KEINE UMLEITUNG — anders als auf `/helfer/box` und
   * `/helfer/check`. Der Unterschied ist der Einstieg: dort tippt jemand eine
   * Adresse, hier hat jemand GESCANNT und haelt das Etikett in der Hand. Eine
   * wortlose Umleitung sieht fuer ihn aus, als haette der Scan nicht
   * funktioniert, und er scannt noch dreimal. Dieselbe Begruendung wie beim
   * Zustand „Dieses Etikett kennt kein Artikel" weiter unten (Entscheidung 8-C,
   * 36 a).
   *
   * ⚠️ ER STEHT VOR `artikelDetailHelfer`, nicht dahinter: der Zustand braucht
   * das Detail nicht, und ein geladenes Detail landete im RSC-Payload eines
   * Zugangs, der den Bestand nicht bekommen soll (§3.4.5).
   *
   * ⚠️ DER SATZ NENNT DIE KARTE, DIE HILFT. §11.7: jeder abgelehnte Weg nennt
   * den Weg, der bleibt — und hier ist das ein Handgriff, wenn es dasteht, und
   * eine Viertelstunde Suchen, wenn nicht.
   */
  /*
   * ⚠️ UEBER `bereichsAbweisung` UND NICHT UEBER `darf` DIREKT — Codex-Befund
   * P2 zu PR #205, und er hat recht: hier stand `darf`, und damit war dies die
   * EINZIGE Ablehnung der Reichweite ohne Protokollzeile. `helferBereich.ts`
   * schreibt in seinem eigenen Kopf aus, dass genau das der Grund fuer die
   * Funktion ist — vier Aufrufer, die den Eintrag selbst setzen muessten, sind
   * vier Gelegenheiten, ihn zu vergessen. Ich habe ihn vergessen.
   *
   * ⚠️ UND AUSGERECHNET HIER WIEGT ER AM MEISTESTEN: ein direkt aufgerufenes
   * `/a/<id>` ist der Weg, den jemand mit einem Foto der Regalkarte geht. Ohne
   * die Zeile beantwortet das Zugriffsprotokoll genau die Frage nicht, fuer die
   * man es liest — welche Karte zurueckgesetzt gehoert.
   *
   * ⚠️ DER GESAGTE ZUSTAND BLEIBT. Die Funktion liefert einen fertigen
   * Absagetext fuer die ACTIONS; diese Seite benutzt nur ihre ENTSCHEIDUNG und
   * schreibt weiter ihren eigenen Satz — wer gescannt hat, braucht die Karte
   * genannt, nicht den Bereich.
   */
  if (bereichsAbweisung(zugang, "entnahme")) {
    return (
      <HelferRahmen
        aktiv={darf(zugang.reichweite, "check") ? "check" : "box"}
        reichweite={zugang.reichweite}
        sitzungsetikett={etikett}
        laeuftAb={zugang.laeuftAb}
      >
        <LeerZustand
          titel="Dieser Code entnimmt nicht"
          text={
            "Du hast die Karte an der Einheit oder an der Entnahmebox gescannt — damit "
            + "geht kein Griff ins Regal. Scanne die Karte am Handlager und danach "
            + "dieses Etikett noch einmal."
          }
          weg={{
            href: startPfad(zugang.reichweite, zugang.fahrzeugBindung),
            text: darf(zugang.reichweite, "check") ? "Zum Check" : "Zur Entnahmebox",
          }}
        />
      </HelferRahmen>
    );
  }

  /*
   * IDA-295 — DER SCHRANK AUS DER ADRESSE, GEGEN DIE DATENBANK AUFGELOEST. Er
   * aendert, wovon zuerst gebucht wird, und das entscheidet die Action noch
   * einmal selbst; hier geht es um die Anzeige („davon in Schrank 1: 3") und
   * darum, dass der Wert ueberhaupt mitreist.
   */
  const schrankZeile = aktiverSchrank(db, einWert((await searchParams)?.ort));
  const schrank = schrankZeile
    ? {
        id: schrankZeile.id,
        name: schrankZeile.name,
        bestand: bestandJeArtikelAnOrt(db, schrankZeile.id).get(artikelId) ?? 0,
      }
    : null;

  /*
   * DAS GEMERKTE ZIEL — DRK-300. Es wird bei JEDEM Aufruf neu gegen die
   * Datenbank aufgelöst, nicht nur beim Wählen: das Cookie hält für den ganzen
   * Kärtchen-Zugang, und die Verwaltung kann in derselben Zeit ein Fahrzeug
   * stilllegen. `gemerktesZiel` macht daraus wieder „noch nichts gewählt" —
   * NICHT „Verbrauch" —, und die Insel sperrt dann den Buchen-Knopf.
   *
   * ⚠️ MIT DER ZUGANGSKENNUNG: die Wahl gehört ihrem Kärtchen — beim
   * angemeldeten Konto der Person (DRK-305). Auf einem geteilten
   * Telefon buchte die nächste Schicht sonst auf das Fahrzeug der vorigen, ohne
   * je gewählt zu haben (Review-Befund P1 zu PR #140).
   */
  const ziel = gemerktesZiel(db, (await cookies()).get(ZIEL_COOKIE)?.value, zugangsKennung(zugang));

  // IDA-456 — aus dem Lager des Regals (Schrank, Kärtchen-Ort), sonst dem Versorgungslager der Einheit.
  const lager = entnahmeLager(db, { schrankId: schrankZeile?.id ?? null, zugang, ziel });
  const detail = artikelDetailHelfer(db, artikelId, new Date(), lager.id);

  return (
    <HelferRahmen
      aktiv="entnahme"
      reichweite={zugang.reichweite}
      sitzungsetikett={etikett}
      laeuftAb={zugang.laeuftAb}
    >
      {/*
        DER WEG INS ARTIKELBLATT — DRK-305, und er ersetzt die frühere Umleitung
        (siehe den Kopf dieser Datei). Nur für das angemeldete Konto: wer mit
        einem Kärtchen hier steht, hat dort keinen Zutritt und sähe einen Link,
        der ihn auf eine 404 führt.
      */}
      {zugang.herkunft === "konto" && (
        <p className={s.fussnote}>
          <Link href={`/verwaltung/artikel?a=${encodeURIComponent(artikelId)}`}>
            In der Verwaltung öffnen
          </Link>
        </p>
      )}
      {detail ? (
        // ⚠️ KEIN `buchen`-PROP MEHR (DRK-375): `_ui/Entnahme.tsx` importiert
        // `bucheEntnahmeHelfer` selbst. Falle 9 — Server Actions gehoeren
        // direkt importiert, nicht als Prop durchgereicht.
        <Entnahme
          detail={detail}
          ziel={ziel}
          // DRK-305 — entscheidet den Rueckweg, wenn der Zugang ausfaellt.
          kontoZugang={zugang.herkunft === "konto"}
          schrank={schrank}
        />
      ) : (
        /*
         * KEIN wortloser `redirect("/helfer")` wie im Bestand
         * (`a/[artikelId]/page.tsx:23`) und KEINE Suite-404: danach weiss die
         * Person nicht, ob sie falsch gescannt hat oder ob das Etikett veraltet
         * ist (Entscheidung 8-C, 36 a). HTTP 200 mit einem Satz, der es sagt —
         * IM Rahmen, damit die Tab-Leiste erreichbar bleibt.
         */
        <LeerZustand
          titel="Dieses Etikett kennt kein Artikel"
          text={
            "Der Artikel wurde gelöscht oder das Etikett stammt aus einer anderen Anwendung. " +
            "Bitte der Verwaltung melden — der Bestand ist davon nicht betroffen."
          }
          weg={{ href: "/helfer", text: "Artikel suchen" }}
        />
      )}
    </HelferRahmen>
  );
}

export const metadata = { title: "Artikel" };
