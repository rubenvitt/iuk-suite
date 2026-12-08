import { headers } from "next/headers";
import { Card } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip } from "@/core/status/Statuschip";
import { getDb } from "../../../_db/client";
import { requireAbstimmenHost } from "../../../_lib/host";
import { beteiligung, CODES_UNLESBAR, ergebnisFuer, ergebnisWahl, ergebnisZeichen, lesbareCodes, type WahlDaten } from "../../../_lib/wahl/abfragen";
import { ergebnisAnzeige } from "../../../_lib/wahl/ergebnisAnzeige";
import { datumZeit, STATUS_TITEL, STATUS_TON, uhrzeit } from "../../../_lib/wahl/oberflaeche";
import { linkBasisAus, verwaltbareWahlOder404 } from "../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../_lib/zugang";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import s from "../../../_ui/abstimmen.module.css";
import { Auszaehlen } from "../../../_ui/wahl/Auszaehlen";
import { Beteiligung } from "../../../_ui/wahl/Beteiligung";
import { CodeListe } from "../../../_ui/wahl/CodeListe";
import { ErgebnisKarte } from "../../../_ui/wahl/ErgebnisKarte";
import { ErgebnisOeffentlich } from "../../../_ui/wahl/ErgebnisOeffentlich";
import { OeffnenDialog } from "../../../_ui/wahl/OeffnenDialog";
import { Teilen } from "../../../_ui/wahl/Teilen";
import { KopierZeile, LoeschenKnopf, SchliessenKnopf } from "../../../_ui/wahl/WahlAktionen";
import { WahlFormular } from "../../../_ui/wahl/WahlFormular";

export const dynamic = "force-dynamic";

function kurzbeschreibung(w: WahlDaten) {
  const personen = w.kandidaten.length === 1 ? "1 Person" : `${w.kandidaten.length} Personen`;
  const plaetze = w.plaetze === 1 ? "1 Platz" : `${w.plaetze} Plätze`;
  const ende =
    w.status === "offen"
      ? w.frist !== null ? `endet ${datumZeit(w.frist)}` : "endet, wenn du sie schließt"
      : w.status === "entwurf" && w.frist !== null ? `soll ${datumZeit(w.frist)} enden` : null;
  return (
    <>
      <Statuschip ton={STATUS_TON[w.status]}>{STATUS_TITEL[w.status]}</Statuschip>
      {` ${personen} · ${plaetze}${ende ? ` · ${ende}` : ""}`}
    </>
  );
}

/** Die Beamer-Adresse: zeigt bis zur Auszählung nur die Beteiligung (Spec Teil 1, „Ergebnis“). */
function BeamerKarte({ basis, geheimnis }: { basis: string; geheimnis: string }) {
  const adresse = `${basis}/beamer/${geheimnis}`;
  return (
    <Card title="Beamer">
      <p className={s.text}>Für Leinwand oder Bildschirm im Raum, ohne Anmeldung. Bis zur Auszählung zeigt sie nur die Beteiligung.</p>
      <div className={s.linkzelle} style={{ marginBlockStart: 12 }}>
        <span className={s.link}>{adresse}</span>
        <KopierZeile text={adresse} beschriftung="Beamer-Adresse kopieren" />
      </div>
    </Card>
  );
}

/**
 * DIE SEITE EINER WAHL — ein Zustand, eine nächste Aktion:
 * Entwurf → „Wahl öffnen“ (und bearbeiten) · Offen → Beteiligung, Codes ausgeben, „Wahl schließen“ ·
 * Geschlossen → „Auszählen“ · Ausgezählt → Ergebnis. Zugang und Besitz prüft schon `layout.tsx`; hier
 * noch einmal, weil eine Seite nie allein vom Layout abhängt.
 */
export default async function WahlSeite({ params }: { params: Promise<{ wahlId: string }> }) {
  const kopf = await headers();
  requireAbstimmenHost(kopf);
  const viewer = await requireAbstimmenZugang();
  const w = verwaltbareWahlOder404(viewer, (await params).wahlId);
  const db = getDb();
  const basis = linkBasisAus(kopf);
  const stand = uhrzeit(new Date().getTime());
  const zurueck = { titel: "Wahlen", href: "/wahlen" };

  if (w.status === "entwurf") {
    return (
      <Seite typ="formular">
        <Seitenkopf titel={w.titel} zurueck={zurueck} beschreibung={kurzbeschreibung(w)} />
        <div className={s.spalte}>
          <Card title="Nächster Schritt">
            <p className={s.text} style={{ marginBlockEnd: 16 }}>
              Wenn Titel und Kandidierende stimmen, öffne die Wahl. Dabei entstehen die Wahlcodes und dein
              Auszählschlüssel.
            </p>
            <OeffnenDialog wahlId={w.id} titel={w.titel} />
          </Card>
          <Card title="Wahl bearbeiten">
            <WahlFormular wahl={{
              id: w.id,
              titel: w.titel,
              beschreibung: w.beschreibung,
              plaetze: w.plaetze,
              reihenfolge: w.reihenfolge,
              frist: w.frist,
              kandidaten: w.kandidaten.map((k) => ({ name: k.name, zusatz: k.zusatz })),
            }} />
          </Card>
          <div className={s.reihe}>
            <LoeschenKnopf wahlId={w.id} ausgezaehlt={false} />
          </div>
        </div>
      </Seite>
    );
  }

  const zahlen = beteiligung(db, w.id);

  if (w.status === "offen") {
    const codes = await lesbareCodes(db, w.id);
    return (
      <Seite typ="uebersicht">
        <Seitenkopf titel={w.titel} zurueck={zurueck} beschreibung={kurzbeschreibung(w)}
          aktionen={<SchliessenKnopf wahlId={w.id} abgegeben={zahlen.abgegeben} />} />
        <div className={s.spalte}>
          <Card title="Beteiligung">
            <Beteiligung abgegeben={zahlen.abgegeben} ausgegeben={zahlen.ausgegeben} stand={stand} live />
            <p className={s.neben} style={{ marginBlockStart: 8 }}>
              Wer was gewählt hat, sieht niemand — auch du nicht. Das Ergebnis gibt es erst nach dem Auszählen.
            </p>
          </Card>
          <Card title="Codes ausgeben">
            <div className={s.reihe} style={{ marginBlockEnd: 12 }}>
              <LinkKnopf href={`/wahlen/${w.id}/zettel`} icon={<Icons8Ikone name="print" groesse={16} />}>Zettel drucken</LinkKnopf>
            </div>
            <p className={s.neben} style={{ marginBlockEnd: 16 }}>
              Gedruckte Zettel, zufällig verteilt, sind am sichersten. Wer weiß, wer welchen Link bekam, kann ihn erst
              einer Stimme zuordnen, wenn er dazu eine Datenbankkopie aus der laufenden Wahl und deinen Auszählschlüssel
              oder den Live-Blick auf den Server bei der Auszählung hat. Zugriffsprotokolle des Modulhosts abschalten.
            </p>
            {codes.some((c) => c.unlesbar) ? (
              <p className={s.text} role="note" style={{ marginBlockEnd: 16 }}>{CODES_UNLESBAR}</p>
            ) : null}
            <CodeListe wahlId={w.id} basis={basis} codes={codes} offen />
          </Card>
          <BeamerKarte basis={basis} geheimnis={w.beamerGeheimnis} />
        </div>
      </Seite>
    );
  }

  if (w.status === "geschlossen") {
    return (
      <Seite typ="uebersicht">
        <Seitenkopf titel={w.titel} zurueck={zurueck} beschreibung={kurzbeschreibung(w)} />
        <div className={s.spalte}>
          <Card title="Auszählen">
            <p className={s.text} style={{ marginBlockEnd: 16 }}>
              Niemand kann mehr abstimmen. Lade deinen Auszählschlüssel — dein Browser öffnet die Stimmzettel, der
              Server zählt sie und schreibt das Ergebnis fest.
            </p>
            {w.oeffentlicherSchluessel ? (
              <Auszaehlen wahlId={w.id} oeffentlich={w.oeffentlicherSchluessel} stimmen={zahlen.abgegeben} />
            ) : (
              <p className={s.text}>Zu dieser Wahl gibt es keinen Auszählschlüssel.</p>
            )}
          </Card>
          <Card title="Beteiligung">
            <Beteiligung abgegeben={zahlen.abgegeben} ausgegeben={zahlen.ausgegeben} stand={stand} live={false} />
          </Card>
          <BeamerKarte basis={basis} geheimnis={w.beamerGeheimnis} />
        </div>
      </Seite>
    );
  }

  const ergebnis = ergebnisFuer(db, w.id);
  const anzeige = ergebnis ? ergebnisAnzeige(ergebnisWahl(db, w), ergebnis) : null;
  return (
    <Seite typ="uebersicht">
      <Seitenkopf titel={w.titel} zurueck={zurueck} beschreibung={kurzbeschreibung(w)} />
      <div className={s.spalte}>
        <Card title="Ergebnis">
          {anzeige ? <ErgebnisKarte anzeige={anzeige} /> : <p className={s.text}>Das Ergebnis fehlt.</p>}
        </Card>
        {anzeige ? (
          <Card title="Als Bild teilen">
            <Teilen bild={`/wahlen/${w.id}/ergebnis.png`} titel={w.titel} abgegeben={anzeige.abgegeben} flaeche="verwaltung" />
          </Card>
        ) : null}
        <Card title="Öffentlicher Ergebnislink">
          <ErgebnisOeffentlich wahlId={w.id} an={w.ergebnisOeffentlich} adresse={`${basis}/ergebnis/${await ergebnisZeichen(w.id)}`} />
        </Card>
        <BeamerKarte basis={basis} geheimnis={w.beamerGeheimnis} />
        <div className={s.reihe}>
          <LoeschenKnopf wahlId={w.id} ausgezaehlt bild={anzeige ? `/wahlen/${w.id}/ergebnis.png` : undefined} />
        </div>
      </div>
    </Seite>
  );
}
export const metadata = { title: "Wahl" };
