"use client";

import { useState } from "react";
import { Alert, Button, Popconfirm } from "antd";
import { Kurzkennung } from "@/core/tabelle";
import { setzeOrtCodeZurueck } from "../../../_actions/ortCodes";
import { setTokenAktiv } from "../../../_actions/tokens";
import { istLangerCode, kurzerCodeHinweis } from "../../../_lib/code";
import type { Einheitenart } from "../../../_lib/konstanten";
import { falte } from "../../../_lib/suche";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import s from "../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Leiste, Nichts, Stueckweise, Taten, Zeile } from "../../../_ui/fachblatt/Liste";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { useTat } from "../../../_ui/useTat";

export type ZielFilter = "fahrzeug" | "artikel" | "liste";
export type ArtFilter = "ortscode" | "entfallen" | "altbestand";

export type TokenAnzeigeZeile = {
  id: string;
  code: string;
  label: string;
  aktiv: boolean;
  lastUsedText: string;
  /** ISO-Zeitstempel — allein fuer die Sortierung, nie angezeigt. */
  lastUsedIso: string | null;
  /** DRK-406: der Ort, dem der Code gehoert. `null` = Altbestand. */
  ortId: string | null;
  ortName: string | null;
  /** „Lager" · „Fahrzeug · HN-DRK-1101" · „Tasche". Fertig vom Server. */
  ortMeta: string | null;
  /**
   * DARF DIESER CODE NEU ERZEUGT WERDEN? Der Server entscheidet das, weil er
   * die Menge der Ortskarten kennt — ein Code an einer STILLGELEGTEN Einheit
   * hat eine `ortId` und trotzdem keine Karte mehr (Begruendung an der
   * Zeilenquelle, `page.tsx`).
   */
  zuruecksetzbar: boolean;
  /**
   * DRK-406 — „ersetzt am 17.9.2026", oder `null` fuer jeden Code, der nie
   * ersetzt wurde. Fertig formatiert vom Server (Zeitzone ist Fachvertrag).
   */
  ersetztText: string | null;
  zielTyp: "fahrzeug" | "artikel" | null;
  zielId: string | null;
  zielName: string | null;
  /** Die Beizeile des ZIELS — `null`, wo es keine Einheit ist. Vom Server. */
  zielMeta: string | null;
  /**
   * ⚠️ SIE IST NICHT `zielTyp` (DRK-309) und traegt hier genau eine Aufgabe:
   * das ZEICHEN des Ziel-Chips. `tokens.ziel_typ` steht fuer jede Tasche auf
   * „fahrzeug"; ohne dieses Feld bekaeme eine Tasche den Lastwagen.
   */
  zielEinheitenart: Einheitenart | null;
};

export function zielVon(z: TokenAnzeigeZeile): ZielFilter {
  return z.zielTyp ?? "liste";
}

export function artVon(z: TokenAnzeigeZeile): ArtFilter {
  if (z.ortId !== null) return "ortscode";
  // `ersetztText` ueberlebt den Verlust der `ortId` und ist die einzige Spur,
  // die einen entfallenen Ortscode noch von Altbestand unterscheidet.
  return z.ersetztText !== null ? "entfallen" : "altbestand";
}

/**
 * DARF DIESER GESPERRTE CODE WIEDER GELTEN? Nur der Altbestand darf — DRK-406.
 *
 * ⚠️ ZWEI BEDINGUNGEN, UND DIE ZWEITE IST NICHT DIE ERSTE NOCH EINMAL. `ortId`
 * faengt den Code, der heute zu einer Karte gehoert; `ersetztText` den, der es
 * einmal tat. Beim Loeschen einer Einheit MUSS `ort_id` geleert werden
 * (Fremdschluessel), und ohne die zweite Bedingung saehe ihr verbrannter Code
 * danach aus wie ein laminiertes Kaertchen von Hand.
 *
 * Dieselbe Entscheidung faellt serverseitig in `_actions/tokens.ts` — diese
 * Funktion ist die Anzeige davon, nicht der Riegel.
 */
export function kannReaktivieren(z: TokenAnzeigeZeile): boolean {
  return z.ortId === null && z.ersetztText === null;
}

/**
 * SUCHFELDMENGE 6 VON 6: Code · Label · Zielname · Art des Ziels (DRK-309) —
 * UND der Ort samt seiner Beizeile (DRK-406).
 *
 * ⚠️ OHNE DIE ART FINDET „tasche" KEIN EINZIGES KAERTCHEN. Der Zielname ist
 * der Name der Einheit, und der traegt das Wort nicht zwangslaeufig; `zielTyp`
 * steht fuer jede Tasche auf „fahrzeug" und hilft hier gar nicht.
 *
 * ⚠️ UND OHNE DEN ORT FINDET „handlager" KEINEN. Der Handlager-Code hat gar
 * kein Ziel — er traegt seinen Namen ausschliesslich im Ortsfeld, und das ist
 * der Code, nach dem am haeufigsten gesucht wird.
 */
export function sucheTrifft(z: TokenAnzeigeZeile, begriff: string): boolean {
  const nadel = falte(begriff.trim());
  return !nadel
    || falte([z.code, z.label, z.zielName ?? "", z.zielMeta ?? "",
      z.ortName ?? "", z.ortMeta ?? ""].join(" ")).includes(nadel);
}

/**
 * ⚠️ DIE SCHLUESSEL SIND DATENBANKWERTE, DIE TEXTE NICHT (DRK-309).
 * `tokens.ziel_typ` kennt nur „fahrzeug" und „artikel"; ein Kärtchen an einer
 * Tasche traegt deshalb „fahrzeug" — und wuerde in dieser Spalte als
 * „Fahrzeug" ausgewiesen, obwohl es an einer Tasche klebt. Die Spalte nennt
 * daneben ohnehin den NAMEN des Ziels; hier steht die Gruppe, und die heisst
 * nach beidem.
 */
const ZIEL_TEXT: Record<ZielFilter, string> = {
  fahrzeug: "Fahrzeug oder Tasche",
  artikel: "Artikel",
  liste: "Artikel-Liste",
};

/*
 * IDA-379 — „OHNE ORTSETIKETT" STATT „VON HAND ANGELEGT". Die alte Beschriftung
 * nannte eine Herkunft, die es heute nicht mehr gibt (angelegt wird von Hand
 * nichts mehr), und blieb deshalb unerklaert. Die neue nennt, was der Code
 * heute IST — keiner Ortskarte zugeordnet —, und damit auch, warum an ihm kein
 * „Neu erzeugen" steht. Die Kopfzeile der Seite verweist auf die Ortsetiketten.
 */
const ART_TEXT: Record<ArtFilter, string> = {
  ortscode: "Ortscode",
  entfallen: "Ort gelöscht",
  altbestand: "Ohne Ortsetikett",
};

/** IDA-379 — „am RTW 1" bzw. „an diesem Ort", fuer die Rueckfragen. */
function amOrt(zeile: TokenAnzeigeZeile): string {
  return zeile.ortName !== null ? `am ${zeile.ortName}` : "an diesem Ort";
}

/**
 * IDA-379 — DIE FOLGE DES SPERRENS, KONKRET. Ein gesperrter Ortscode kommt nie
 * zurueck (`kannReaktivieren`), die laminierte Karte ist danach tot; das sagt
 * die Rueckfrage mit dem Namen des Orts. Am Code ohne Ortsetikett gibt es den
 * Weg zurueck, und auch das steht da. Sie haengt an keinem Spaltentext
 * (IDA-395 benennt Spalten und Knoepfe um; „entsperrt" ist schon das Wort der
 * Wortliste).
 */
export function sperrFolge(zeile: TokenAnzeigeZeile): string {
  if (zeile.ortName !== null) {
    return `Die Karte ${amOrt(zeile)} funktioniert danach nicht mehr. Der Code kommt nicht zurück.`;
  }
  return kannReaktivieren(zeile)
    ? `Wer ${zeile.code} scannt, kommt danach nicht mehr hinein, bis der Code entsperrt wird.`
    : `Wer ${zeile.code} scannt, kommt danach nicht mehr hinein. Der Code kommt nicht zurück.`;
}

const zielText = (z: TokenAnzeigeZeile) => (zielVon(z) === "liste" ? ZIEL_TEXT.liste : z.zielName ?? "—");
const hinweis = (z: TokenAnzeigeZeile) => (z.aktiv && !istLangerCode(z.code) ? kurzerCodeHinweis(z.code, new Date()) : null);

/** Alle Zugangscodes, die gesperrten zuletzt. Ein Tipp öffnet, was man mit einem Code tun kann. */
export function TokenTable({ zeilen }: { zeilen: TokenAnzeigeZeile[] }) {
  const tat = useTat();
  const [suche, setSuche] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [neuerCode, setNeuerCode] = useState<{ ort: string; code: string } | null>(null);
  const treffer = zeilen.filter((z) => sucheTrifft(z, suche));
  const aktiv = treffer.filter((z) => z.aktiv);
  const gesperrt = treffer.filter((z) => !z.aktiv);
  const offen = zeilen.find((z) => z.id === id);

  function schalte(z: TokenAnzeigeZeile): void {
    setNeuerCode(null);
    tat.tue(
      () => setTokenAktiv({ id: z.id, aktiv: !z.aktiv }), `${z.label} ${z.aktiv ? "gesperrt" : "entsperrt"}`,
      () => (kannReaktivieren(z) ? () => setTokenAktiv({ id: z.id, aktiv: z.aktiv }) : null),
    );
    setId(null);
  }

  function neuErzeugen(z: TokenAnzeigeZeile): void {
    const { ortId } = z;
    if (!ortId) return;
    setNeuerCode(null);
    tat.tue(async () => {
      const r = await setzeOrtCodeZurueck({ ortId, bisher: z.code });
      if (r.ok) setNeuerCode({ ort: z.ortName ?? z.label, code: r.wert.code });
      return r;
    }, "Neuer Code erzeugt");
    setId(null);
  }

  const zeile = (z: TokenAnzeigeZeile) => (
    <Zeile
      key={z.id} id={z.id} name={z.ortName ?? z.label} onOeffnen={() => setId(z.id)}
      neben={[z.ortName === null ? ART_TEXT[artVon(z)] : z.ortMeta?.replaceAll(" · ", ", "), z.ortId !== null && z.zielId === z.ortId ? null : `führt zu ${zielText(z)}`].filter(Boolean).join(", ")}
      offen={hinweis(z)} wert={z.aktiv ? undefined : z.ersetztText ? `ersetzt am ${z.ersetztText}` : "gesperrt"} klein={z.lastUsedText}
    />
  );

  return (
    <>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Name, Ort oder Code" breite={400} />
        <Taten><LinkKnopf href="/verwaltung/ortsetiketten">Ortsetiketten</LinkKnopf></Taten>
      </Leiste>
      {neuerCode ? (
        <Alert
          type="success" showIcon={false} title={`Neuer Code für ${neuerCode.ort}: ${neuerCode.code}`}
          action={<LinkKnopf href="/verwaltung/ortsetiketten">Karte drucken</LinkKnopf>} style={{ marginBlockEnd: 20 }} data-testid="lb-token-neuer-code"
        />
      ) : null}
      {treffer.length === 0 ? <Nichts>{suche ? "Kein Treffer" : "Noch keine Codes"}</Nichts> : null}
      {aktiv.length > 0 ? <Gruppe><Stueckweise zeilen={aktiv}>{zeile}</Stueckweise></Gruppe> : null}
      {gesperrt.length > 0 ? <Gruppe titel="Gesperrt"><Stueckweise zeilen={gesperrt}>{zeile}</Stueckweise></Gruppe> : null}
      {offen ? (
        <Blatt titel={offen.ortName ?? offen.label} onZu={() => setId(null)}>
          <div className={s.liste}>
            <Zeile name="Code" wert={<Kurzkennung wert={offen.code} was="Code" />} klein={hinweis(offen) ?? undefined} />
            <Zeile name="Führt zu" wert={zielText(offen)} klein={offen.zielMeta?.replaceAll(" · ", ", ")} />
            {offen.ortName !== null && offen.label !== offen.ortName ? <Zeile name="Bezeichnung" wert={offen.label} /> : null}
            <Zeile name="Zuletzt benutzt" wert={offen.lastUsedText} />
          </div>
          <div className={s.taten}>
            {offen.aktiv ? <Button href={`/t/${encodeURIComponent(offen.code)}`} target="_blank" rel="noreferrer">Einsteigen</Button> : null}
            {offen.aktiv && offen.zuruecksetzbar ? (
              <Popconfirm
                title={`Neuen Code für ${offen.ortName ?? "diesen Ort"} erzeugen?`} okText="Neu erzeugen" cancelText="Abbrechen"
                description={`${offen.code} wird dauerhaft gesperrt. Die Karte ${amOrt(offen)} muss danach neu gedruckt werden.`}
                onConfirm={() => neuErzeugen(offen)}
              >
                <Button disabled={tat.laeuft}>Neu erzeugen</Button>
              </Popconfirm>
            ) : null}
            {offen.aktiv && !kannReaktivieren(offen) ? (
              <Popconfirm title={`${offen.code} sperren?`} description={sperrFolge(offen)} okText="Sperren" cancelText="Abbrechen" onConfirm={() => schalte(offen)}>
                <Button disabled={tat.laeuft}>Sperren</Button>
              </Popconfirm>
            ) : offen.aktiv || kannReaktivieren(offen) ? (
              <Button disabled={tat.laeuft} onClick={() => schalte(offen)}>{offen.aktiv ? "Sperren" : "Entsperren"}</Button>
            ) : null}
          </div>
        </Blatt>
      ) : null}
      {tat.leiste}
    </>
  );
}
