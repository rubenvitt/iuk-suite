import { Alert, Card } from "antd";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SPACE } from "@/core/theme/tokens";
import { getDb } from "../../../../_db/client";
import { ampelTon, fmtVerfall } from "../../../../_lib/format";
import { einheitMeta } from "../../../../_lib/konstanten";
import { sollText, ueberschuss } from "../../../../_lib/domain/sollBereich";
import { kmAkteText, punktErgebnisText, punktTitel } from "../../../../_lib/domain/fahrzeugpruefung";
import { checkDetail, type CheckDetail } from "../../../../_lib/lesepfade/checks";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";
import { Kachel } from "../../../../_ui/Kachel";
import { Kennzahlen } from "@/core/kennzahl/Kennzahl";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import {
  CheckDetailTabellen,
  type AbgleichAnzeigeZeile,
  type DetailChipAnzeige,
  type FlascheAnzeigeZeile,
  type GeraetAnzeigeZeile,
  type NachfuellAnzeigeZeile,
  type VerfallAnzeigeZeile,
} from "./CheckDetailTabellen";
import { alleAusAdresse, type AbschnittSchluessel } from "./abweichungen";
import { zeitzone } from "@/core/zeit";

export const dynamic = "force-dynamic";

const CHECK_ART_TITEL: Record<CheckDetail["art"], string> = {
  kurz: "Kurzcheck", voll: "Vollcheck", verwaltung: "Verwaltungscheck",
};

function chip(
  text: string,
  ton: DetailChipAnzeige["ton"],
  zeichen: DetailChipAnzeige["zeichen"] = null,
): DetailChipAnzeige {
  return { text, ton, zeichen };
}

export function checkDetailInhalt(
  check: CheckDetail,
  alleAnfangs: AbschnittSchluessel[] = [],
): ReactNode {
  // Verwaltungscheck: die Bewegungsspalten gibt es nur, wenn irgendein Artikel eine hat.
  const bewegungsSpalten = check.artikel.some(
    (a) => a.ausgesondert > 0 || a.zurueckgelegt > 0 || a.aufgefuellt > 0,
  );
  const abgleichZeilen: AbgleichAnzeigeZeile[] = check.artikel.map((artikel) => ({
    id: artikel.artikelId,
    artikel: artikel.artikelName,
    sollText: String(artikel.sollSumme),
    istText: String(artikel.istSumme),
    korrekturText: String(artikel.korrektur),
    nachgefuelltText: String(artikel.nachfuellGebucht),
    /**
     * ⚠️ DIE ROHZAHLEN REISEN MIT, WEIL DIE SPALTEN DANACH SORTIEREN. Die
     * Texte oben sind `String(…)`; als Zeichenkette sortiert stuende „10" vor
     * „2" und „-3" neben „-30". Angezeigt wird weiterhin nur der Text.
     */
    sollZahl: artikel.sollSumme,
    istZahl: artikel.istSumme,
    korrekturZahl: artikel.korrektur,
    nachgefuelltZahl: artikel.nachfuellGebucht,
    offenZahl: artikel.offen,
    offenChip: artikel.offen > 0
      ? chip(`fehlt ${artikel.offen}`, "rot", "warnung")
      : chip("vollständig", "ok"),
    ...(bewegungsSpalten
      ? {
        ausgesondertZahl: artikel.ausgesondert,
        zurueckgelegtZahl: artikel.zurueckgelegt,
        aufgefuelltZahl: artikel.aufgefuellt,
      }
      : {}),
  }));
  const nachfuellZeilen: NachfuellAnzeigeZeile[] = check.positionen.map((position) => {
    const luecke = position.soll - position.ist;
    /*
     * IDA-243: was ueber „OK bis" (ohne Bereich: ueber dem Soll) lag, ist ein
     * eigener Zustand. Bis dahin fiel eine negative Luecke unter „vollständig",
     * und der Filter fand sie unter keinem Wert. Ein Check von vor IDA-247 hat
     * kein `sollMax` — dort zaehlt alles ueber dem Soll.
     */
    const zuViel = ueberschuss(position.ist, position.soll, position.sollMax);
    return {
      id: position.id,
      fachText: position.fachLabel,
      artikelText: position.artikelName,
      einheitText: position.einheit,
      sollText: sollText(position.soll, position.sollMax),
      istText: String(position.ist),
      // Rohzahlen fuer die Sortierung, s. `abgleichZeilen`.
      sollZahl: position.soll,
      istZahl: position.ist,
      lueckeZahl: luecke,
      zuVielZahl: zuViel,
      lueckeChip: luecke > 0
        ? chip(`${luecke} fehlten`, "rot", "warnung")
        : zuViel > 0
          // Gelb, nicht Rot: zu viel ist ein Hinweis, kein Mangel (Falle 3).
          ? chip(position.box > 0 ? `${zuViel} zu viel · ${position.box} in Box` : `${zuViel} zu viel`, "gelb")
          : chip("vollständig", "ok"),
      // IDA-442: die Zählung beim Aufdecken, wenn sie danach geändert wurde.
      vermerkText: position.istAufgedeckt === null ? null : `erst ${position.istAufgedeckt}`,
    };
  });
  const vermerke = check.positionen.filter((p) => p.istAufgedeckt !== null).length;
  const geraeteZeilen: GeraetAnzeigeZeile[] = check.geraete.map((geraet) => {
    const zustandTon: DetailChipAnzeige["ton"] = geraet.zustand === null
      ? "grau"
      : geraet.zustand === "Defekt"
        ? "rot"
        : geraet.zustand === "Gebrauchsspuren"
          ? "gelb"
          : geraet.zustand === "In Ordnung"
            ? "ok"
            : "grau";
    return {
      id: geraet.geraetId,
      name: geraet.name,
      vorhandenChip: geraet.vorhanden
        ? chip("vorhanden", "ok")
        : chip("fehlt", "rot", "warnung"),
      /*
       * IDA-411: der Selbsttest steht IM Zustandschip, nicht in einer eigenen Spalte — die meisten
       * Geräte haben keinen, und eine Spalte voller „—" trüge nichts. Nicht bestanden färbt rot und
       * macht die Zeile damit zur Abweichung (`geraetWeichtAb`).
       */
      // IDA-461: ein abgelaufener Erste-Hilfe-Kasten ist eine Abweichung, auch wenn er „In Ordnung" aussah.
      zustandChip: geraet.abgelaufen
        ? chip(`${geraet.zustand ?? "nicht erfasst"} · abgelaufen`, "rot", "warnung")
        : geraet.selbsttest === null
        ? chip(geraet.zustand ?? "nicht erfasst", zustandTon)
        : geraet.selbsttest
          ? chip(`${geraet.zustand ?? "nicht erfasst"} · Selbsttest bestanden`, zustandTon)
          : chip(`${geraet.zustand ?? "nicht erfasst"} · Selbsttest nicht bestanden`, "rot", "warnung"),
      bemerkungText: geraet.bemerkung ?? "—",
    };
  });
  // IDA-433: BZ-Geräte stehen bei den Geräten. Geprüft wurde nur „vorhanden", einen Zustand gibt es nicht.
  for (const bz of check.bzGeraete) {
    geraeteZeilen.push({
      id: `bz:${bz.bzGeraetId}`,
      name: bz.name,
      vorhandenChip: bz.vorhanden ? chip("vorhanden", "ok") : chip("fehlt", "rot", "warnung"),
      zustandChip: chip("BZ-Gerät", bz.vorhanden ? "ok" : "grau"),
      bemerkungText: "—",
    });
  }
  // IDA-447: ein gescanntes Gerät einer anderen Einheit — gemeldet als Mangel, nicht umgebucht.
  for (const f of check.fremdeGeraete) {
    geraeteZeilen.push({
      id: `fremd:${f.geraetId}`,
      name: f.name,
      vorhandenChip: chip("falsches Gerät", "rot", "warnung"),
      zustandChip: chip(`gehört zu ${f.ort}`, "grau"),
      bemerkungText: "—",
    });
  }
  const flaschenZeilen: FlascheAnzeigeZeile[] = check.flaschen.map((flasche) => {
    const nichtGemessen = flasche.druckBar === null;
    const fuellstandChip = nichtGemessen
      ? chip("nicht gemessen", "grau")
      : flasche.nennfuelldruckBar === null
          || flasche.prozent === null
          || flasche.ampel === null
        ? chip("Nennfülldruck unbekannt", "grau")
        : chip(`${flasche.prozent} %`, ampelTon(flasche.ampel));
    return {
      id: flasche.flascheId,
      name: flasche.name,
      druck: nichtGemessen
        ? { darstellung: "chip", text: "nicht gemessen", ton: "grau" }
        : { darstellung: "mono", text: `${flasche.druckBar} bar`, ton: null },
      // Der Druck als Zahl — „120 bar" sortierte als Zeichenkette vor „80 bar".
      druckZahl: flasche.druckBar,
      fuellstandChip,
      // IDA-448: der Stand vom Etikett, wie ihn der Check hinterlassen hat (Snapshot).
      etikettChip: flasche.abgelaufen && flasche.verfall
        ? chip(`abgelaufen ${fmtVerfall(flasche.verfall)}, gemeldet`, "rot", "warnung")
        : flasche.getauscht && flasche.verfall
          ? chip(`getauscht, Verfall ${fmtVerfall(flasche.verfall)}`, "ok")
          : flasche.verfall
            ? chip(`Verfall ${fmtVerfall(flasche.verfall)}`, "grau")
            : null,
    };
  });
  const verfallZeilen: VerfallAnzeigeZeile[] = check.verfall.map((eintrag) => ({
    id: eintrag.artikelId,
    artikel: eintrag.artikelName,
    verfallText: eintrag.verfall,
    statusChip: chip(eintrag.text, ampelTon(eintrag.ampel)),
  }));

  /*
   * IDA-236 — EINE KACHEL MIT EINER ZAHL UEBER NULL SPRINGT ZU IHREM ABSCHNITT.
   * Ziel ist der Anker der Insel (`abschnitt-<name>`, an der Karte ODER an der
   * Sammelzeile — es gibt ihn immer genau einmal). Bei null gibt es dort nichts
   * zu sehen; eine verlinkte Null waere eine Einladung ins Leere. Im Altformat
   * fehlen die Zeilen ganz (`altFormat`), die Summen stehen trotzdem — dort
   * fuehrte der Sprung auf den Leertext, also auch kein Link.
   */
  const sprung = (zahl: number, abschnitt: AbschnittSchluessel) =>
    zahl > 0 && !check.altFormat ? `#abschnitt-${abschnitt}` : undefined;

  /*
   * ⚠️ DER KOPF NENNT DIE ART — DIESELBE FORM WIE IN DER HISTORIE (DRK-309,
   * Reviewrunde 11). `lagerorte.name` traegt keinen Eindeutigkeitsschluessel;
   * ein blosser Name im Kopf laesst offen, ob dieser Check zu dem Fahrzeug
   * oder zu der gleichnamigen Tasche gehoert. In der Historie daneben steht
   * „Name · Art · Kennung" — wer von dort hierher tippt, liest dieselbe
   * Zeile wieder, und ein Link aus einer Mail steht ueberhaupt erst hier auf
   * einer Zeile, die die Einheit benennt.
   */
  const kopfEinheitTitel = `${check.fahrzeugName} · ${einheitMeta({
    kennung: check.fahrzeugKennung,
    einheitenart: check.fahrzeugEinheitenart,
  })}`;

  return (
    <>
      <SeitenKopf
        titel={kopfEinheitTitel}
        zurueck={{ titel: "Durchgeführte Checks", href: "/verwaltung/checks" }}
        beschreibung={(
          <>
            {/*
              * ⛔ DAS WORT WECHSELT MIT DEM ZUSTAND (DRK-196, eigener Durchgang
              * nach der Codex-Review zu PR #210). „Abgeschlossen —" stand hier
              * fuer einen laufenden Check: ein Wort, das das Gegenteil des
              * Zustands behauptet, und daneben ein Strich, der wie ein
              * vergessener Wert aussieht. Das war die letzte Stelle, an der
              * „abgeschlossen" noch stillschweigend vorausgesetzt war.
              */}
            {/* IDA-222: welche Pruefung — ein Kurzcheck zaehlt nur eine Stichprobe. */}
            {CHECK_ART_TITEL[check.art]}{" · "}
            {check.completedAt
              ? `Abgeschlossen ${check.completedAt.toLocaleString("de-DE", {
                timeZone: zeitzone(),
              })}`
              : `Begonnen ${check.startedAt.toLocaleString("de-DE", {
                timeZone: zeitzone(),
              })}, läuft noch`}{" · "}
            {/* DRK-311: derselbe aufgeloeste Name wie in der Spalte „Wer" der
                Historie — wer von dort hierher tippt, liest ihn wieder. Beim
                Kaertchen ist das die Beschriftung des Zugangs, nicht eine
                Person; genau das ist die Aussage, die hier zu treffen ist. */}
            Erfasst von {check.wer}
            {/* ⚠️ DER SATZ NENNT BEIDE AMPELN, seit der Wechselwert einstellbar
                ist (DRK-308). Vorher stand hier nur die Verfall-Ampel — und
                genau dadurch las sich die Sauerstoff-Zeile wie der Stand bei
                Abschluss, obwohl auch sie gegen die heutige Vorgabe rechnet. Ein
                Hinweis, der eine von zwei Ausnahmen aufzaehlt, ist irrefuehrender
                als gar keiner: er behauptet Vollstaendigkeit.
                IDA-236: nur noch, wenn eine der beiden Ampeln unten steht, und
                nicht mehr fett — auf einem Check ohne Flasche und ohne
                Verfallsangabe erklaerte er etwas, das es nicht gibt. */}
            {check.flaschen.length > 0 || check.verfall.length > 0
              ? " · Verfall- und Sauerstoff-Ampel sind gegen die heute geltenden Vorgaben gerechnet, nicht gegen den Tag des Checks."
              : null}
          </>
        )}
      />

      {check.altFormat ? (
        <Alert
          type="warning"
          showIcon={false}
          style={{ marginBlockEnd: SPACE.lg }}
          /*
           * ⛔ „VOLLSTÄNDIG" NUR FÜR EINEN ABGESCHLOSSENEN ALTCHECK
           * (Codex-Review zu PR #210, P2). Der Halbsatz ist der eigentliche
           * Inhalt dieser Meldung — er sagt, dass das Fehlende NUR die
           * Einzelpositionen sind. Für einen laufenden Altcheck ist er eine
           * Zusage, die niemand geben kann: die Summen können noch wachsen.
           * Nebeneinander standen dann zwei Meldungen, von denen eine die
           * Zahlen für fertig erklärte und die andere für vorläufig.
           *
           * ⚠️ Der Ersatz sagt WENIGER, nicht das Gegenteil: dass die Summen
           * vorläufig sind, steht in der Meldung darunter und gehört nicht
           * zweimal hin. Diese hier bleibt bei ihrer einen Tatsache — dem
           * Format.
           */
          title={check.offen
            ? "Dieser Check stammt aus dem alten Format. Die Einzelpositionen sind darin nicht enthalten — unten stehen nur die Summen."
            : "Dieser Check stammt aus dem alten Format. Die Einzelpositionen sind darin nicht enthalten; die Summen unten sind vollständig."}
        />
      ) : null}

      {/**
        * §11.5, Zustand 27. OHNE diese Meldung zeigt die Seite fuer ein
        * zerstoertes `ergebnis` „0 Positionen" — sie sieht dann aus wie ein
        * Check, bei dem nichts zu tun war. Ein 200, das luegt, ist auf einem
        * Fahrzeug-Check-Nachweis der teuerste Zustand: gesucht wird danach ein
        * Datenfehler, wo ein Anzeigezustand fehlt.
        *
        * ⚠️ `type="warning"`, NIE `type="error"` (§6.6.5): `colorError` ist
        * `colorPrimary` ist `#c8000f` — ein roter Alert saehe aus wie eine
        * Primaeraktion, und Rot traegt in diesem Modul fachliche Bedeutung.
        *
        * ⚠️ KEIN Icon. Die Seite ist eine Server Component ohne Insel; das
        * antd-Icon-Paket ergibt hier HTTP 500, und zwar SCHON BEIM IMPORT —
        * `typecheck`, `build` und Vitest sehen das strukturell nicht. Braucht
        * die Meldung je ein Zeichen, kommt es aus `_ui/ikonen.tsx`. Bis dahin
        * `showIcon={false}` wie beim Nachbarn darueber. (Der Riegel weiter
        * unten in `page.test.tsx` scannt DIESE Datei im Quelltext — auch ein
        * Kommentar darf den Paketnamen nicht nennen.)
        */}
      {check.unlesbar ? (
        <Alert
          type="warning"
          showIcon={false}
          style={{ marginBlockEnd: SPACE.lg }}
          title="Ergebnis unlesbar: Dieser Check trägt ein beschädigtes Ergebnis. Die Listen und Summen unten sind deshalb leer — das heißt nicht, dass nichts zu tun war."
        />
      ) : null}

      {/**
        * DRK-196 — DER DRITTE GRUND FUER LEERE LISTEN, UND DER EINZIGE, DER
        * KEIN AUSFALL IST. Ein Check ohne Ergebnis ist ein vom Schema
        * vorgesehener Zustand (§4.4): es wurde noch nichts geschrieben. Ohne
        * diese Meldung zeigt die Seite dafuer „0 Positionen" und sieht damit aus
        * wie ein abgeschlossener Check, bei dem nichts zu tun war — dieselbe
        * luegende 200 wie beim Nachbarn darueber, nur aus anderer Ursache.
        *
        * ⛔ `type="info"`, NICHT `type="warning"` WIE DIE BEIDEN DARUEBER: jene
        * melden einen Ausfall oder eine Einschraenkung, dieser meldet einen
        * normalen Zwischenstand. Eine Warnfarbe machte aus „laeuft noch" einen
        * Befund, dem jemand nachgeht. ⛔ Und erst recht kein `type="error"`
        * (§6.6.5): `colorError` ist `colorPrimary` ist `#c8000f`.
        *
        * ⚠️ KEIN Icon, aus demselben Grund wie oben — diese Seite ist eine
        * Server Component ohne Insel, und das antd-Zeichenpaket ergaebe hier
        * HTTP 500 schon beim Import. Der Riegel in `page.test.tsx` scannt diese
        * Datei im Quelltext; auch ein Kommentar darf den Paketnamen nicht nennen.
        *
        * ⛔ DIE DREI SCHLIESSEN EINANDER NICHT AUS — UND `offen` UND `unlesbar`
        * SCHON GAR NICHT (Codex-Review zu PR #210, P2). Hier stand das Gegenteil,
        * und es war nachweislich falsch: `unlesbar` haengt am Parser
        * (`checkErgebnis.ts`, `unlesbar()` — ein GESCHRIEBENER, aber kaputter
        * Rohwert), `offen` an `completedAt`, und das Schema koppelt die beiden
        * Spalten nicht. Ein laufender Check, dessen Zwischenstand beschaedigt
        * geschrieben wurde, traegt beide. Deshalb kein `else` — und deshalb
        * unten eine Reihenfolge, wo eine noetig ist.
        */}
      {check.offen ? (
        <Alert
          type="info"
          showIcon={false}
          style={{ marginBlockEnd: SPACE.lg }}
          /*
           * ⛔ ZWEI SAETZE, WEIL ES ZWEI LAGEN GIBT (Codex-Review zu PR #210, P2).
           * Das Schema koppelt `completedAt` und `ergebnis` nicht: ein laufender
           * Check KANN schon etwas tragen. Der eine Satz fuer beide log dann in
           * die eine Richtung — er meldete „noch kein Ergebnis erfasst" und
           * darunter standen die erfassten Zeilen.
           *
           * ⚠️ „Zwischenstand", NICHT „Ergebnis": was fehlt, weiss niemand, der
           * Check laeuft ja noch. Der zweite Satz sagt deshalb nur, dass das
           * Gezeigte nicht das Ende ist — er behauptet keine Vollstaendigkeit.
           */
          /*
           * ⛔ IM ZUSAMMENTREFFEN MIT `unlesbar` DARF HIER NICHT STEHEN, DIE
           * LISTEN SEIEN LEER, WEIL NOCH NICHTS ERFASST WURDE: erfasst wurde
           * etwas, es ist nur nicht mehr lesbar — und die Meldung darueber sagt
           * das gerade. Zwei Meldungen mit zwei Gruenden fuer dieselbe Leere
           * sind eine zu viel; diese tritt deshalb einen Schritt zurueck und
           * sagt nur noch, was NUR sie weiss.
           */
          title={check.unlesbar
            ? "Dieser Check läuft noch. Was von ihm erfasst wurde, sagt die Meldung darüber — lesbar ist es nicht."
            : check.hatZwischenstand
              ? "Dieser Check läuft noch. Was unten steht, ist ein Zwischenstand — er kann sich noch ändern, und was fehlt, ist damit nicht gesagt."
              : "Dieser Check läuft noch: Es wurde noch kein Ergebnis erfasst. Die Listen und Summen unten sind deshalb leer — das heißt nicht, dass nichts zu tun war."}
        />
      ) : null}

      {/**
        * ⛔ KEINE KACHELN FUER EINEN LAUFENDEN CHECK (Codex-Review zu PR #210, P2).
        * „0 geprüfte Positionen" ist eine ZAHL, und eine Zahl ist eine Aussage:
        * sie behauptet, gezaehlt worden zu sein. Unter einer Meldung, die gerade
        * sagt, es sei noch nichts erfasst worden, ist das derselbe luegende
        * Nullzustand, gegen den der Vorgang ueberhaupt antrat — nur eine Zeile
        * tiefer. Vier Nullen wegzulassen sagt mehr als vier Nullen zu zeigen.
        *
        * ⚠️ FUER EINEN ABGESCHLOSSENEN `unlesbar`-CHECK BLEIBEN SIE STEHEN, und
        * das ist kein Versehen: dort WURDE gezaehlt, der Wert ist nur nicht mehr
        * lesbar. Ob die Nullen auch dort besser wegfielen, ist eine eigene Frage
        * an §11.5 und nicht die dieses Vorgangs. ⚠️ Traegt ein LAUFENDER Check
        * beides, gewinnt die Bedingung hier — die Nullen fallen weg. Das ist
        * richtig herum: bei ihm steht nicht einmal fest, ob noch gezaehlt wird.
        */}
      {/*
        * IDA-442 — DER VERMERK: im Check wird je Fach erst blind gezählt, dann deckt „Fach gezählt"
        * die Fehlmenge auf. Wer danach die Zählung ändert, darf das; die Verwaltung soll es sehen.
        * `info`, nicht `warning`: eine Korrektur ist kein Fehler, nur ein Grund hinzusehen.
        */}
      {vermerke > 0 ? (
        <Alert
          type="info"
          showIcon={false}
          style={{ marginBlockEnd: SPACE.lg }}
          title={`${vermerke === 1 ? "Bei 1 Position wurde" : `Bei ${vermerke} Positionen wurde`} die Zählung`
            + " geändert, nachdem die Fehlmenge aufgedeckt war. Die Tabelle „Nachfüllung (je Fach)\" nennt"
            + " die erste Zählung."}
        />
      ) : null}

      {/* Verwaltungscheck: der Freitext der Verwaltung, wenn sie einen geschrieben hat. */}
      {check.kommentar ? (
        <p data-rolle="check-kommentar" style={{ marginBlockEnd: SPACE.lg, whiteSpace: "pre-wrap" }}>
          {check.kommentar}
        </p>
      ) : null}

      {check.offen && !check.hatZwischenstand ? null : (
      <Kennzahlen>
        <Kachel
          zahl={check.summe.positionen}
          beschriftung="geprüfte Positionen"
        />
        <Kachel
          zahl={check.summe.nachgefuellt}
          beschriftung="nachgefüllt"
          ton={check.summe.nachgefuellt ? "rot" : "ok"}
          href={sprung(check.summe.nachgefuellt, "nachfuellung")}
        />
        <Kachel
          zahl={check.summe.korrigiert}
          beschriftung="korrigiert"
          ton={check.summe.korrigiert ? "gelb" : "ok"}
          href={sprung(check.summe.korrigiert, "abgleich")}
        />
        <Kachel
          zahl={check.summe.offen}
          beschriftung="fehlt weiterhin"
          ton={check.summe.offen ? "rot" : "ok"}
          href={sprung(check.summe.offen, "abgleich")}
        />
      </Kennzahlen>
      )}

      {/**
        * ⚠️ Die Leertexte gehoeren zur Meldung oben. Jeder von ihnen BEHAUPTET
        * etwas („Keine Geraete in diesem Check."), und bei unlesbarem `ergebnis`
        * hat das niemand geprueft — sonst widersprechen die Tabellen der Warnung
        * ueber ihnen. EIN Satz fuer alle fuenf, weil es EINE Ursache ist.
        * `altFormat` behaelt daneben seinen eigenen, anderen Nachfuell-Text: das
        * Altformat ist LESBAR, es traegt nur keine Positionsdetails.
        */}
      {/* IDA-222: abgelesene bzw. gesetzte Plomben. */}
      {check.plomben.length > 0 && (
        <Card title="Plomben" style={{ marginBlockEnd: SPACE.lg }} data-rolle="check-plomben">
          <ul style={{ margin: 0, paddingInlineStart: SPACE.lg }}>
            {check.plomben.map((p) => (
              <li key={p.plombeId}>
                <strong>{p.bezeichnung ?? "Plombe"}</strong>
                {": "}
                {p.gesetzt !== undefined
                  ? `neu gesetzt, Nummer ${p.gesetzt}`
                  : p.intakt
                    ? `abgelesen, passt (${p.gelesen ?? ""})`
                    : p.gelesen
                      ? `abgelesen ${p.gelesen}, erwartet ${p.erwartet ?? "–"} – Inhalt gezählt`
                      : "fehlte oder war aufgebrochen – Inhalt gezählt"}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* IDA-449: der Schritt „Fahrzeug" (WOLKE) — jeder Punkt, die Tankstufe, der Kilometerstand. */}
      {check.fahrzeugPruefung ? (
        <Card
          title={check.fahrzeugPruefung.art === "anhaenger" ? "Anhänger" : "Fahrzeug"}
          style={{ marginBlockEnd: SPACE.lg }}
          data-rolle="check-fahrzeug"
        >
          <ul style={{ margin: 0, paddingInlineStart: SPACE.lg }}>
            {check.fahrzeugPruefung.punkte.map((p) => (
              <li key={p.punkt} data-punkt={p.punkt}>
                <strong>{punktTitel(p.punkt)}</strong>
                {": "}
                {punktErgebnisText(p)}
              </li>
            ))}
            {kmAkteText(check.fahrzeugPruefung.km, check.fahrzeugPruefung.kmAkte) ? (
              <li data-punkt="km">
                <strong>Kilometerstand</strong>
                {": "}
                {kmAkteText(check.fahrzeugPruefung.km, check.fahrzeugPruefung.kmAkte)}
              </li>
            ) : null}
          </ul>
        </Card>
      ) : null}

      <CheckDetailTabellen
        abgleichZeilen={abgleichZeilen}
        bewegungsSpalten={bewegungsSpalten}
        istGebucht={check.art === "verwaltung"}
        nachfuellZeilen={nachfuellZeilen}
        geraeteZeilen={geraeteZeilen}
        flaschenZeilen={flaschenZeilen}
        verfallZeilen={verfallZeilen}
        nachfuellLeertext={check.altFormat
          ? "Dieser Check stammt aus dem alten Format — Einzelpositionen sind darin nicht enthalten."
          : "Keine Einzelposition erfasst."}
        /*
         * ⚠️ ZWEI URSACHEN, ZWEI TEXTE, EIN SLOT (Codex-Review zu PR #210, P2).
         * Der laufende Check hatte bis dahin KEINEN — die Meldung oben sagte
         * „noch kein Ergebnis erfasst", und darunter behaupteten die Tabellen
         * „Keine Geraete in diesem Check." Das ist genau die luegende Null, die
         * der Vorgang abschaffen sollte, nur eine Zeile tiefer.
         *
         * ⛔ DIE REIHENFOLGE IST NICHT EGAL, UND DER ERSTE WURF HATTE SIE
         * FALSCH HERUM (Codex-Review zu PR #210, P2). Hier stand, die beiden
         * schloessen einander aus — sie tun es nicht: `offen` haengt an
         * `completedAt`, `unlesbar` an einem vorhandenen, aber kaputten
         * Ergebnis, und das Schema koppelt die Spalten nicht. Mit `offen`
         * zuerst sagte die Tabelle eines laufenden Checks mit beschaedigtem
         * Zwischenstand „noch nichts erfasst", waehrend die Meldung darueber
         * gerade das Gegenteil meldete.
         *
         * ⛔ `unlesbar` GEWINNT, WEIL ES DIE LEERE ERKLAERT. Dass ein Check
         * laeuft, macht eine Liste nicht leer — ein lesbarer Zwischenstand
         * stuende ja da. Dass sein Ergebnis beschaedigt ist, macht sie leer.
         */
        /*
         * ⛔ OHNE `hatZwischenstand`-BEDINGUNG, und das ist die Behebung eines
         * Denkfehlers (Codex-Review zu PR #210): ein Leertext rendert NUR auf
         * einer LEEREN Tabelle. Ihn an „gar nichts erfasst" zu knuepfen hiess,
         * dass bei einem Zwischenstand in EINER Liste die uebrigen vier wieder
         * ihre Tatsachenbehauptung zeigten („Keine Geräte in diesem Check") —
         * neben einer Meldung, die gerade sagt, was fehle sei nicht gesagt.
         *
         * ⛔ DER SATZ DAHINTER, und er gilt fuer die ganze Seite: FUER EINEN
         * LAUFENDEN CHECK IST JEDER WERT VORLAEUFIG UND JEDE LEERE EIN „NOCH
         * NICHT", NIE EIN „KEINS". Eine Tabelle mit Zeilen zeigt sie; eine
         * ohne sagt, dass dort noch nichts steht.
         */
        ersatzLeertext={check.unlesbar
          ? "Das Ergebnis dieses Checks ist nicht lesbar — was erfasst wurde, lässt sich nicht sagen."
          : check.offen
            ? "Für diesen laufenden Check ist hier noch nichts erfasst — ob noch etwas kommt, steht nicht fest."
            : null}
        alleAnfangs={alleAnfangs}
      />
    </>
  );
}

export default async function CheckDetailSeite({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  const check = checkDetail(getDb(), id, new Date());
  if (!check) notFound();
  // IDA-236: `?alle=abgleich,geraete` — welche Abschnitte ganz stehen.
  const { alle } = await searchParams;
  return checkDetailInhalt(check, alleAusAdresse(alle));
}

export const metadata = { title: "Check" };
