import { headers } from "next/headers";
import { Card } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip } from "@/core/status/Statuschip";
import { getDb } from "../../../_db/client";
import { requireAbstimmenHost } from "../../../_lib/host";
import { beteiligung, ergebnisFuer, lesbareCodes, type WahlDaten } from "../../../_lib/wahl/abfragen";
import { datumZeit, STATUS_TITEL, STATUS_TON, uhrzeit } from "../../../_lib/wahl/oberflaeche";
import { linkBasisAus, verwaltbareWahlOder404 } from "../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../_lib/zugang";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import s from "../../../_ui/abstimmen.module.css";
import { Auszaehlen } from "../../../_ui/wahl/Auszaehlen";
import { Beteiligung } from "../../../_ui/wahl/Beteiligung";
import { CodeListe } from "../../../_ui/wahl/CodeListe";
import { ErgebnisKurz, type ErgebnisAnzeige } from "../../../_ui/wahl/ErgebnisKurz";
import { OeffnenDialog } from "../../../_ui/wahl/OeffnenDialog";
import { KopierZeile, SchliessenKnopf } from "../../../_ui/wahl/WahlAktionen";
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
              Gedruckte Zettel, zufällig verteilt, sind am sichersten. Ein Link bleibt geheim, solange niemand
              Datenbank-Sicherungen aus der laufenden Wahl, deinen Auszählschlüssel und das Wissen hat, wer welchen
              Link bekam.
            </p>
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
  const namen = new Map(w.kandidaten.map((k) => [k.id, k]));
  const anzeige: ErgebnisAnzeige | null = ergebnis
    ? {
        art: w.art,
        abgegeben: ergebnis.abgegeben,
        ungueltig: ergebnis.ungueltig,
        enthaltungen: ergebnis.enthaltungen,
        gleichstand: ergebnis.gleichstand,
        zeilen: ergebnis.zeilen.map((z) => ({
          ...z,
          name: namen.get(z.kandidatId)?.name ?? "—",
          zusatz: namen.get(z.kandidatId)?.zusatz ?? null,
        })),
      }
    : null;
  return (
    <Seite typ="uebersicht">
      <Seitenkopf titel={w.titel} zurueck={zurueck} beschreibung={kurzbeschreibung(w)} />
      <div className={s.spalte}>
        <Card title="Ergebnis">
          {anzeige ? <ErgebnisKurz ergebnis={anzeige} /> : <p className={s.text}>Das Ergebnis fehlt.</p>}
        </Card>
        <BeamerKarte basis={basis} geheimnis={w.beamerGeheimnis} />
      </div>
    </Seite>
  );
}
export const metadata = { title: "Wahl" };
