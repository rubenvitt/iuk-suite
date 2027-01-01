"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Checkbox, Select, Tag, Upload } from "antd";
import { Kartentabelle } from "@/core/tabelle";
import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";
import { uebernehmenAction, vorschauAction } from "../_actions/verwaltung";
import type { Abgleichergebnis, Abgleichklasse, Abgleichplan, Abgleichzeile } from "../_lib/abgleich";
import type { ActionErgebnis } from "../_lib/actionErgebnis";
import { DATEI_SPALTEN } from "../_lib/datei/spalten";
import type { Quelle } from "../_lib/quellen";
import { AUSSCHLUSSGRUENDE, GRUND_TEXT, STATUS_TEXT, WAEHLBARE_STATUS, type Importfilter } from "../_lib/filter";

/* Kein Rot auf der Datenfläche (Falle 3): „entfällt“ trägt die Warnfarbe, jede Klasse steht als Wort da. */
const KLASSE: Record<Abgleichklasse, { text: string; farbe: string }> = {
  neu: { text: "Neu", farbe: "green" },
  geaendert: { text: "Geändert", farbe: "blue" },
  unveraendert: { text: "Unverändert", farbe: "default" },
  entfaellt: { text: "Wird gelöscht", farbe: "warning" },
};

const zeilenSchluessel = (z: Abgleichzeile) => `${z.klasse}:${z.quellId}`;

const VORSCHAU_TEXT: Record<Quelle, string> = {
  demo: "Vorschau aus der Demo-Quelle",
  hiorg: "Vorschau aus HiOrg-Server",
  datei: "Vorschau aus der Datei",
};

/**
 * Die Excel-Datei geht nicht durch eine Server Action (1 MB), sondern an `datei/abgleich/route.ts`
 * — und zwar bei Vorschau UND Übernehmen, denn der Server bewahrt sie nicht auf.
 */
async function dateiSchritt<T>(schritt: "vorschau" | "uebernehmen", datei: File, filter: Importfilter): Promise<ActionErgebnis<T>> {
  const formular = new FormData();
  formular.set("schritt", schritt);
  formular.set("filter", JSON.stringify(filter));
  formular.set("datei", datei);
  const antwort = await fetch("/datei/abgleich", { method: "POST", body: formular });
  if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
  return (await antwort.json()) as ActionErgebnis<T>;
}

function Feldsatz({ id, text }: { id: string; text?: string }) {
  return text ? <div id={id} role="alert" style={{ ...SCHRIFT.neben, marginBlockStart: SPACE.xs }}>{text}</div> : null;
}

/**
 * Der Abgleich mit der Quelle in zwei Schritten: „Vorschau“ liest und plant (schreibt nichts),
 * „Übernehmen“ speichert den Filter, liest neu und schreibt. Wer am Filter scheitert, erscheint nur
 * als Zahl je Grund — nie mit Namen. Bei der Quelle „Excel-Datei“ kommt davor die Dateiauswahl.
 */
export function Abgleich({ start, quelle }: { start: Importfilter; quelle: Quelle }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [datei, setDatei] = useState<File | null>(null);
  const [filter, setFilter] = useState<Importfilter>(start);
  const [plan, setPlan] = useState<Abgleichplan | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  /** Ein Fehler an einer einzelnen Gruppe heißt `gruppenEin.3`; markiert wird das Feld davor. */
  const [feldFehler, setFeldFehler] = useState<Record<string, string>>({});
  const zeigeFehler = (e: { fehler: string; feldFehler?: Record<string, string> }) => {
    setFehler(e.fehler);
    setFeldFehler(Object.fromEntries(Object.entries(e.feldFehler ?? {}).map(([k, satz]) => [k.split(".")[0], satz])));
  };
  const [laeuft, setLaeuft] = useState<"vorschau" | "uebernehmen" | null>(null);

  function aendere(neu: Importfilter): void {
    setFilter(neu);
    setPlan(null);
    setFeldFehler({});
    setFehler(null);
  }

  async function vorschau(f: Importfilter = filter): Promise<void> {
    setFehler(null);
    setLaeuft("vorschau");
    try {
      const e = quelle === "datei"
        ? datei ? await dateiSchritt<Abgleichplan>("vorschau", datei, f) : { ok: false as const, fehler: "Bitte zuerst eine Excel-Datei wählen." }
        : await vorschauAction(f);
      if (e.ok) setPlan(e.wert);
      else zeigeFehler(e);
    } catch {
      setFehler("Die Vorschau ist fehlgeschlagen. Bitte noch einmal versuchen.");
    } finally {
      setLaeuft(null);
    }
  }

  async function uebernehmen(): Promise<void> {
    setFehler(null);
    setLaeuft("uebernehmen");
    try {
      const e = quelle === "datei"
        ? datei ? await dateiSchritt<Abgleichergebnis>("uebernehmen", datei, filter) : { ok: false as const, fehler: "Bitte zuerst eine Excel-Datei wählen." }
        : await uebernehmenAction(filter);
      if (e.ok) {
        void message.success(`${e.wert.neu} neu, ${e.wert.geaendert} geändert, ${e.wert.entfernt} gelöscht.`);
        setPlan(null);
        // Die Server Action frischt die Seite selbst auf, der Route Handler nicht.
        if (quelle === "datei") router.refresh();
      } else zeigeFehler(e);
    } catch {
      setFehler("Der Abgleich ist fehlgeschlagen. Bitte noch einmal versuchen.");
    } finally {
      setLaeuft(null);
    }
  }

  const anzahl = (k: Abgleichklasse) => plan?.zeilen.filter((z) => z.klasse === k).length ?? 0;
  const ausgefiltert = plan ? AUSSCHLUSSGRUENDE.reduce((n, g) => n + plan.ausgefiltert[g], 0) : 0;

  function bestaetigen(): void {
    const weg = anzahl("entfaellt");
    if (weg === 0) {
      void uebernehmen();
      return;
    }
    modal.confirm({
      title: `${weg} Helfer werden gelöscht`,
      content: "Sie kommen nicht mehr durch den Filter oder stehen nicht mehr in der Quelle. Im Einsatztagebuch werden sie beim nächsten Abgleich deaktiviert.",
      okText: "Übernehmen und löschen",
      cancelText: "Abbrechen",
      onOk: () => uebernehmen(),
    });
  }

  const gruppenOptionen = [...new Set([...(plan?.gruppen.map((g) => g.name) ?? []), ...filter.gruppenEin, ...filter.gruppenAus])]
    .map((g) => ({ value: g, label: g }));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: SPACE.lg }}>
      {quelle === "datei" ? (
        <section aria-labelledby="excel-datei" style={{ display: "grid", gap: SPACE.md, maxWidth: 720 }}>
          <h2 id="excel-datei" style={{ ...SCHRIFT.unterTitel, margin: 0 }}>Excel-Datei</h2>
          <ul style={{ margin: 0, paddingInlineStart: SPACE.xl, display: "grid", gap: SPACE.xs }} aria-label="Spalten der Datei">
            {DATEI_SPALTEN.map((s) => (
              <li key={s.feld}><b>{s.kopf}</b>{s.pflicht ? "" : " (freiwillig)"}</li>
            ))}
          </ul>
          <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.sm, alignItems: "flex-start" }}>
            <Upload
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              maxCount={1}
              fileList={datei ? [{ uid: "datei", name: datei.name, status: "done" }] : []}
              beforeUpload={(f) => {
                setDatei(f);
                setPlan(null);
                setFehler(null);
                return false;
              }}
              onRemove={() => {
                setDatei(null);
                setPlan(null);
              }}
            >
              <Button disabled={laeuft !== null}>{datei ? "Andere Datei wählen" : "Excel-Datei wählen"}</Button>
            </Upload>
            {/* Ein echter Download, kein `next/link`: das Ziel ist ein Route Handler. */}
            <a href="/datei/vorlage" download style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>Vorlage herunterladen</a>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="importfilter" style={{ display: "grid", gap: SPACE.md, maxWidth: 640 }}>
        <h2 id="importfilter" style={{ ...SCHRIFT.unterTitel, margin: 0 }}>Importfilter</h2>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={feldFehler.status ? "status-fehler" : undefined}>
          <legend style={{ ...SCHRIFT.neben, marginBlockEnd: SPACE.xs }}>{quelle === "hiorg" ? "Kontostatus in HiOrg" : "Kontostatus"}</legend>
          <Checkbox.Group
            value={filter.status}
            onChange={(werte) => aendere({ ...filter, status: werte as Importfilter["status"] })}
            options={WAEHLBARE_STATUS.map((s) => ({ value: s, label: STATUS_TEXT[s], style: { minHeight: 44, alignItems: "center" } }))}
          />
          <Feldsatz id="status-fehler" text={feldFehler.status} />
        </fieldset>
        <div>
          <label htmlFor="gruppen-ein" style={{ ...SCHRIFT.neben, display: "block", marginBlockEnd: SPACE.xs }}>
            Nur Mitglieder dieser Gruppen (leer: alle)
          </label>
          <Select
            id="gruppen-ein"
            status={feldFehler.gruppenEin ? "error" : undefined}
            aria-invalid={feldFehler.gruppenEin ? true : undefined}
            aria-describedby={feldFehler.gruppenEin ? "gruppen-ein-fehler" : undefined}
            mode="tags"
            style={{ width: "100%" }}
            value={filter.gruppenEin}
            options={gruppenOptionen}
            onChange={(werte: string[]) => aendere({ ...filter, gruppenEin: werte })}
            placeholder="z. B. Bereitschaft"
          />
          <Feldsatz id="gruppen-ein-fehler" text={feldFehler.gruppenEin} />
        </div>
        <div>
          <label htmlFor="gruppen-aus" style={{ ...SCHRIFT.neben, display: "block", marginBlockEnd: SPACE.xs }}>
            Ohne Mitglieder dieser Gruppen
          </label>
          <Select
            id="gruppen-aus"
            status={feldFehler.gruppenAus ? "error" : undefined}
            aria-invalid={feldFehler.gruppenAus ? true : undefined}
            aria-describedby={feldFehler.gruppenAus ? "gruppen-aus-fehler" : undefined}
            mode="tags"
            style={{ width: "100%" }}
            value={filter.gruppenAus}
            options={gruppenOptionen}
            onChange={(werte: string[]) => aendere({ ...filter, gruppenAus: werte })}
            placeholder="z. B. Passive, Fördermitglieder"
          />
          <Feldsatz id="gruppen-aus-fehler" text={feldFehler.gruppenAus} />
        </div>
        <div>
          <Button
            type="primary"
            onClick={() => void vorschau()}
            loading={laeuft === "vorschau"}
            disabled={laeuft !== null || filter.status.length === 0 || (quelle === "datei" && !datei)}
          >
            {VORSCHAU_TEXT[quelle]}
          </Button>
        </div>
      </section>

      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}

      {plan ? (
        <section aria-labelledby="vorschau" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: SPACE.md }}>
          <h2 id="vorschau" style={{ ...SCHRIFT.unterTitel, margin: 0 }}>Vorschau</h2>
          <p style={{ margin: 0 }} data-testid="abgleich-summe">
            {plan.gelesen} gelesen · {anzahl("neu")} neu · {anzahl("geaendert")} geändert · {anzahl("unveraendert")} unverändert
            · {anzahl("entfaellt")} werden gelöscht · {ausgefiltert} ausgefiltert
            {plan.unlesbar > 0 ? ` · ${plan.unlesbar} unlesbar` : ""}
            {plan.doppelt > 0 ? ` · ${plan.doppelt} doppelt` : ""}
          </p>
          {plan.ignorierteSpalten.length > 0 ? (
            <p style={{ ...SCHRIFT.neben, margin: 0 }} data-testid="ignorierte-spalten">
              Nicht gelesen: {plan.ignorierteSpalten.slice(0, 20).join(", ")}{plan.ignorierteSpalten.length > 20 ? " …" : ""}
            </p>
          ) : null}
          {ausgefiltert > 0 ? (
            <ul style={{ margin: 0, paddingInlineStart: SPACE.xl }} aria-label="Ausgefiltert nach Grund">
              {AUSSCHLUSSGRUENDE.filter((g) => plan.ausgefiltert[g] > 0).map((g) => (
                <li key={g}>{plan.ausgefiltert[g]} {GRUND_TEXT[g]}</li>
              ))}
            </ul>
          ) : null}
          {plan.gruppen.length > 0 ? (
            <div>
              <div style={{ ...SCHRIFT.neben, marginBlockEnd: SPACE.xs }}>Gruppen in der Quelle</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.xs }}>
                {plan.gruppen.map((g) => {
                  const aus = filter.gruppenAus.includes(g.name);
                  return (
                    <Button
                      key={g.name}
                      aria-pressed={aus}
                      onClick={() => {
                        const neu = { ...filter, gruppenAus: aus ? filter.gruppenAus.filter((x) => x !== g.name) : [...filter.gruppenAus, g.name] };
                        setFilter(neu);
                        void vorschau(neu);
                      }}
                    >
                      {aus ? "✕ " : ""}{g.name} ({g.anzahl})
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <Kartentabelle<Abgleichzeile>
            rowKey={zeilenSchluessel}
            aria-label="Vorschau des Abgleichs"
            dataSource={plan.zeilen}
            leer={{ nichts: "Niemand kommt durch den Filter, und im Bestand ist niemand." }}
            columns={[
              {
                title: "Ergebnis",
                key: "klasse",
                filters: (Object.keys(KLASSE) as Abgleichklasse[]).map((k) => ({ text: KLASSE[k].text, value: k })),
                onFilter: (wert, z: Abgleichzeile) => z.klasse === wert,
                render: (_: unknown, z: Abgleichzeile) => <Tag color={KLASSE[z.klasse].farbe}>{KLASSE[z.klasse].text}</Tag>,
              },
              { title: "Name", key: "name", render: (_: unknown, z: Abgleichzeile) => `${z.nachname}, ${z.vorname}` },
              {
                title: "Qualifikationen",
                key: "qualifikationen",
                render: (_: unknown, z: Abgleichzeile) => z.qualifikationen.map((q) => q.kurz || q.name).join(", ") || "—",
              },
              { title: "Gruppen", key: "gruppen", render: (_: unknown, z: Abgleichzeile) => z.gruppen.join(", ") || "—" },
            ]}
          />
          <div>
            <Button
              type="primary"
              onClick={bestaetigen}
              loading={laeuft === "uebernehmen"}
              disabled={laeuft !== null}
            >
              Übernehmen
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
