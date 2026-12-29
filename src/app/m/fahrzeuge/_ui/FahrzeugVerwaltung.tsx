"use client";

import { useState } from "react";
import Link from "next/link";
import { App, Button, Drawer } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Statuschip } from "@/core/status/Statuschip";
import { Kartentabelle, Zeilenaktionen, filterAktiv, nachText, trifftWert, werteAlsFilter, zustandsFilter, type FilterZustand } from "@/core/tabelle";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { flyinBreite } from "@/core/theme/flyin";
import { SPACE } from "@/core/theme/tokens";
import { aktivSetzenAction, fahrzeugLoeschenAction } from "../_actions/verwaltung";
import type { FahrzeugDTO } from "../_lib/daten";
import { ARTEN } from "../_lib/eingabe";
import { werkstattSetzenAction } from "../_actions/technik";
import { ANZEIGE_WORT, EINSATZ_STATUS, einsatzAnzeige } from "../_lib/technik/typen";
import type { Aufgabenliste } from "../_lib/technik/fuhrpark";
import { FahrzeugFormular } from "./FahrzeugFormular";
import { Aufgaben } from "./technik/Aufgaben";
import { EinsatzDialog } from "./technik/EinsatzDialog";
import { EinsatzChip } from "./technik/teile";

/**
 * Die Folge in den anderen Apps, in einem Satz (IDA-384). Belegt an den Empfängern von
 * `bereitgestellteFahrzeuge`: Schichtplanung, Lagemonitor und Gerätewartung filtern auf `aktiv`, die drei
 * anderen führen eigene Zeilen und deaktivieren sie in ihrem Abgleich.
 */
const FOLGE_AUSSER_DIENST =
  "Schichtplanung, Lagemonitor und Gerätewartung bieten es nicht mehr an; Einsatztagebuch, Lagerbuch und Funkgeräte übernehmen das beim nächsten Abgleich.";

const ART_TEXT = Object.fromEntries(ARTEN.map((a) => [a.wert, a.text])) as Record<FahrzeugDTO["art"], string>;

/**
 * Die Client-Insel der Fahrzeugliste: Seitenkopf mit „Fahrzeug anlegen“, Kartentabelle und die
 * Formular-Schublade (Vorbild `einsatzbuch/_ui/stammdaten/Stammdaten.tsx`). Nur serialisierbare Props,
 * die Actions direkt importiert (Falle 9). Die Liste kommt nach jedem Speichern über die Props neu, weil
 * die Actions `revalidatePath` rufen; gemerkt wird hier nur der Filterzustand (Falle 15).
 *
 * Ohne Verwaltungsrecht fehlen Anlegen, Bearbeiten und Aktivieren — dasselbe Prädikat
 * (`darfFahrzeugeVerwalten`) riegelt auf dem Server jede Action. „Einsatzbereitschaft ändern“ steht für alle
 * mit Zugang da (IDA-490); `name` belegt den Namen im Dialog vor.
 */
export function FahrzeugVerwaltung({ liste, darfVerwalten, name, aufgaben = [] }: { liste: FahrzeugDTO[]; darfVerwalten: boolean; name: string; aufgaben?: Aufgabenliste[] }) {
  const { message, modal } = App.useApp();
  const [filter, setFilter] = useState<FilterZustand>({});
  const [formular, setFormular] = useState<{ eintrag: FahrzeugDTO | null } | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [einsatz, setEinsatz] = useState<FahrzeugDTO | null>(null);

  const status = zustandsFilter<FahrzeugDTO>([
    { wert: "aktiv", text: "im Dienst", trifft: (f) => f.aktiv },
    { wert: "inaktiv", text: "außer Dienst", trifft: (f) => !f.aktiv },
  ]);
  const bereitschaft = zustandsFilter<FahrzeugDTO>(([...EINSATZ_STATUS, "werkstatt"] as const).map((wert) => ({ wert, text: ANZEIGE_WORT[wert], trifft: (f: FahrzeugDTO) => einsatzAnzeige(f.einsatz) === wert })));

  /**
   * Ohne Rückfrage (rückholbar), aber mit Meldung: außer Dienst nennt die Folge und bietet „Rückgängig“.
   * Ein Schlüssel je Fahrzeug, damit „Rückgängig“ die eigene Meldung ersetzt statt eine zweite zu stapeln.
   */
  function umschalten(f: Pick<FahrzeugDTO, "id" | "funkrufname">, aktiv: boolean): void {
    setLaeuft(f.id);
    const key = `dienst-${f.id}`;
    void aktivSetzenAction(f.id, aktiv)
      .then((ergebnis) => {
        if (!ergebnis.ok) {
          void message.warning(ergebnis.fehler);
          return;
        }
        if (aktiv) {
          void message.success({ key, content: `${f.funkrufname} ist wieder im Dienst.` });
          return;
        }
        void message.info({
          key,
          duration: 10,
          content: (
            <span data-testid="ausser-dienst-meldung">
              {f.funkrufname} ist außer Dienst. {FOLGE_AUSSER_DIENST}{" "}
              <Button type="link" style={{ paddingInline: 0, height: "auto" }} onClick={() => { message.destroy(key); umschalten(f, true); }}>
                Rückgängig
              </Button>
            </span>
          ),
        });
      })
      .catch(() => void message.warning("Der Status ließ sich nicht ändern. Bitte die Seite neu laden."))
      .finally(() => setLaeuft(null));
  }

  /** Ohne Rückfrage: derselbe Eintrag holt es zurück. */
  function werkstatt(f: FahrzeugDTO): void {
    const drin = !f.einsatz.werkstattSeit;
    setLaeuft(f.id);
    void werkstattSetzenAction(f.id, drin)
      .then((r) => void (r.ok ? message.success(`${f.funkrufname} ist ${drin ? "in der" : "zurück aus der"} Werkstatt.`) : message.warning(r.fehler)))
      .catch(() => void message.warning("Der Status ließ sich nicht ändern. Bitte die Seite neu laden."))
      .finally(() => setLaeuft(null));
  }

  /** Endgültig, deshalb mit Rückfrage; angeboten nur für Fahrzeuge außer Dienst. */
  function loeschen(f: Pick<FahrzeugDTO, "id" | "funkrufname">): void {
    modal.confirm({
      title: `${f.funkrufname} löschen?`,
      content: "Technik, Prüfungen und Reifensätze werden endgültig gelöscht. Andere Apps führen das Fahrzeug weiter als außer Dienst.",
      okText: "Löschen",
      okButtonProps: { danger: true },
      cancelText: "Abbrechen",
      onOk: async () => {
        setLaeuft(f.id);
        try {
          const ergebnis = await fahrzeugLoeschenAction(f.id);
          if (ergebnis.ok) void message.success(`${f.funkrufname} ist gelöscht.`);
          else void message.warning(ergebnis.fehler);
        } catch {
          void message.warning("Das Fahrzeug ließ sich nicht löschen. Bitte die Seite neu laden.");
        } finally {
          setLaeuft(null);
        }
      },
    });
  }

  const aktiv = liste.filter((f) => f.aktiv).length;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: SPACE.lg }}>
      <Seitenkopf
        titel="Fahrzeuge"
        beschreibung={`${aktiv} im Dienst`}
        aktionen={
          <>
            {/* IDA-488: die ganze Liste mit Technik und Terminen, unabhängig vom Filter der Tabelle. */}
            <Button href="/export.xlsx" download icon={<Icons8Ikone name="download" groesse={16} />}>Excel herunterladen</Button>
            {darfVerwalten ? <Button type="primary" onClick={() => setFormular({ eintrag: null })}>Fahrzeug anlegen</Button> : null}
          </>
        }
      />

      <Aufgaben listen={aufgaben} />

      <Kartentabelle<FahrzeugDTO>
        rowKey="id"
        aria-label="Fahrzeuge"
        dataSource={liste}
        filter={filter}
        onFilter={setFilter}
        leer={{
          nichts: "Noch keine Fahrzeuge",
          figur: "fahrzeuge",
          gefiltert: "Kein Fahrzeug passt zum Filter.",
          aktiv: liste.length > 0 && filterAktiv(filter),
        }}
        columns={[
          // IDA-393: das Kennzeichen steht leise unter dem Funkrufnamen, der Status direkt dahinter.
          // IDA-299: der Funkrufname führt in die Akte des Fahrzeugs — lesen darf sie jede Person mit Zugang.
          {
            title: "Funkrufname", key: "funkrufname", sorter: nachText<FahrzeugDTO>((f) => f.funkrufname),
            render: (_: unknown, f: FahrzeugDTO) => (
              <div>
                <div><Link href={`/fahrzeug/${f.id}`} style={{ color: "inherit", fontWeight: 600 }}>{f.funkrufname}</Link></div>
                {f.kennzeichen ? <div style={{ fontSize: 12, color: "var(--iuk-gedaempft)" }}>{f.kennzeichen}</div> : null}
              </div>
            ),
          },
          {
            title: "Status",
            key: "status",
            ...status,
            render: (_: unknown, f: FahrzeugDTO) => <Statuschip ton={f.aktiv ? "ok" : "neutral"}>{f.aktiv ? "im Dienst" : "außer Dienst"}</Statuschip>,
          },
          {
            title: "Einsatzbereitschaft",
            key: "einsatz",
            ...bereitschaft,
            render: (_: unknown, f: FahrzeugDTO) => <EinsatzChip einsatz={f.einsatz} />,
          },
          { title: "Funkkenner", key: "funkkenner", sorter: nachText<FahrzeugDTO>((f) => f.funkkenner ?? ""), render: (_: unknown, f: FahrzeugDTO) => f.funkkenner ?? "—" },
          {
            title: "Typ",
            key: "typ",
            filters: werteAlsFilter(liste, (f) => f.typ),
            onFilter: trifftWert<FahrzeugDTO>((f) => f.typ),
            render: (_: unknown, f: FahrzeugDTO) => (f.art === "anhaenger" ? `${f.typ} (Anhänger)` : f.typ),
          },
          {
            title: "Standort",
            key: "standort",
            filters: werteAlsFilter(liste, (f) => f.standort),
            onFilter: trifftWert<FahrzeugDTO>((f) => f.standort),
            render: (_: unknown, f: FahrzeugDTO) => f.standort,
          },
          {
            title: "Aktionen",
            key: "aktionen",
            render: (_: unknown, f: FahrzeugDTO) => (
              <Zeilenaktionen
                name={f.funkrufname}
                laeuft={laeuft === f.id}
                aktionen={[
                  { key: "einsatz", label: "Einsatzbereitschaft ändern", onClick: () => setEinsatz(f) },
                  { key: "werkstatt", label: f.einsatz.werkstattSeit ? "Zurück aus der Werkstatt" : "In die Werkstatt", onClick: () => werkstatt(f) },
                  ...(darfVerwalten
                    ? [
                        { key: "bearbeiten", label: "Bearbeiten", ikone: "pencil" as const, onClick: () => setFormular({ eintrag: f }) },
                        {
                          key: "status",
                          label: f.aktiv ? "Außer Dienst stellen" : "In Dienst stellen",
                          disabled: laeuft !== null && laeuft !== f.id,
                          onClick: () => umschalten(f, !f.aktiv),
                        },
                        ...(f.aktiv ? [] : [{ key: "loeschen", label: "Löschen", disabled: laeuft !== null && laeuft !== f.id, onClick: () => loeschen(f) }]),
                      ]
                    : []),
                ]}
              />
            ),
          },
        ]}
      />

      <Drawer
        open={formular !== null}
        onClose={() => setFormular(null)}
        title={formular?.eintrag ? `${ART_TEXT[formular.eintrag.art]} bearbeiten` : "Fahrzeug anlegen"}
        size={flyinBreite(480)}
        destroyOnHidden
      >
        {formular ? <FahrzeugFormular eintrag={formular.eintrag} onFertig={() => setFormular(null)} /> : null}
      </Drawer>
      {einsatz ? <EinsatzDialog fahrzeugId={einsatz.id} fahrzeugName={einsatz.funkrufname} einsatz={einsatz.einsatz} name={name} schliessen={() => setEinsatz(null)} /> : null}
    </div>
  );
}
