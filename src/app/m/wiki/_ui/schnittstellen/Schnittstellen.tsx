"use client";

import { useState } from "react";
import { App, Button, Input, Modal, Popconfirm, Segmented, Select, type TableColumnsType } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Statuschip } from "@/core/status/Statuschip";
import { aktionsSpalte, Kartentabelle, nachText } from "@/core/tabelle";
import { flyinBreite } from "@/core/theme/flyin";
import { schluesselAnlegenAktion, schluesselWiderrufenAktion } from "../../_actions/schnittstellen";
import type { SchluesselZeile, SchnittstellenDaten } from "../../_lib/schnittstellen";
import type { Recht } from "../../_lib/typen";
import s from "./schnittstellen.module.css";

const RECHT: Record<Recht, string> = { lesen: "lesen", schreiben: "lesen und schreiben" };

/**
 * „Schnittstellen“ (Modul-Admin): MCP-Werkzeuge, HTTP-Endpunkte, ein Beispiel und die API-Schlüssel. Die Listen
 * kommen fertig vom Server (`_lib/schnittstellen.ts`); hier nur Bedienung. Der Klartext eines neuen Schlüssels lebt
 * nur im Zustand dieses Dialogs und ist nach „Fertig“ weg.
 */
export function Schnittstellen({ daten }: { daten: SchnittstellenDaten }) {
  const { message } = App.useApp();
  const [offen, setOffen] = useState(false);
  const [name, setName] = useState("");
  const [recht, setRecht] = useState<Recht>("lesen");
  const [bereiche, setBereiche] = useState<string[]>([]);
  const [fehler, setFehler] = useState<Record<string, string>>({});
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [klartext, setKlartext] = useState<string | null>(null);

  const kopiere = (text: string) => {
    void navigator.clipboard.writeText(text)
      .then(() => void message.success("Kopiert"))
      .catch(() => void message.warning("Kopieren ging nicht. Bitte von Hand markieren."));
  };

  const oeffne = () => {
    setName("");
    setRecht("lesen");
    setBereiche([]);
    setFehler({});
    setKlartext(null);
    setOffen(true);
  };

  const schliesse = () => {
    setOffen(false);
    setKlartext(null);
  };

  const entmarkiere = (feld: string) => setFehler((alt) => ({ ...alt, [feld]: "", allgemein: "" }));

  const anlegen = () => {
    setLaeuft("neu");
    setFehler({});
    void schluesselAnlegenAktion({ name, recht, bereichIds: bereiche })
      .then((r) => {
        if (r.ok) setKlartext(r.wert.klartext);
        else setFehler({ ...(r.felder ?? {}), allgemein: r.fehler });
      })
      .catch(() => setFehler({ allgemein: "Anlegen ist fehlgeschlagen. Bitte noch einmal versuchen." }))
      .finally(() => setLaeuft(null));
  };

  const widerrufen = (z: SchluesselZeile) => {
    setLaeuft(z.id);
    void schluesselWiderrufenAktion(z.id)
      .then((r) => {
        if (r.ok) void message.success("Widerrufen");
        else void message.warning(r.fehler);
      })
      .catch(() => void message.warning("Widerrufen ist fehlgeschlagen. Bitte die Seite neu laden."))
      .finally(() => setLaeuft(null));
  };

  const spalten: TableColumnsType<SchluesselZeile> = [
    { key: "name", title: "Name", dataIndex: "name", sorter: nachText((z: SchluesselZeile) => z.name),
      render: (_: unknown, z) => <span className={s.schluesselName}>{z.name} <span className={s.anfang}>{z.anfang}…</span></span> },
    { key: "recht", title: "Recht", dataIndex: "recht",
      render: (r: Recht) => <Statuschip ton={r === "schreiben" ? "warnung" : "neutral"}>{RECHT[r]}</Statuschip> },
    { key: "bereiche", title: "Bereiche", dataIndex: "bereiche" },
    { key: "zuletzt", title: "Zuletzt benutzt", dataIndex: "zuletzt" },
    aktionsSpalte<SchluesselZeile>((z) => (
      <Popconfirm title={`Schlüssel „${z.name}“ widerrufen?`} description="Anwendungen mit diesem Schlüssel kommen danach nicht mehr ins Wiki."
        okText="Widerrufen" cancelText="Abbrechen" onConfirm={() => widerrufen(z)}>
        <Button loading={laeuft === z.id} aria-label={`Schlüssel widerrufen: ${z.name}`}>Widerrufen</Button>
      </Popconfirm>
    ), ""),
  ];

  return (
    <div className={s.schnitt}>
      <h1 className={s.titel}>Schnittstellen</h1>

      <section className={s.abschnitt} aria-labelledby="schnitt-mcp">
        <div className={s.kopf}>
          <h2 id="schnitt-mcp">MCP</h2>
          {daten.mcpAdresse && <span className={s.adresse}>{daten.mcpAdresse}</span>}
        </div>
        <ul className={s.liste} data-testid="wiki-mcp-werkzeuge">
          {daten.werkzeuge.map((w) => (
            <li key={w.name} className={s.zeile}>
              <code>{w.name}</code>
              <span className={s.zweck}>{w.titel}</span>
              <Statuschip ton={w.schreibt ? "warnung" : "neutral"} className={s.chip}>{w.schreibt ? "schreibt" : "liest"}</Statuschip>
            </li>
          ))}
        </ul>
      </section>

      <section className={s.abschnitt} aria-labelledby="schnitt-api">
        <div className={s.kopf}>
          <h2 id="schnitt-api">HTTP-API</h2>
          <span className={s.adresse}>{daten.apiAdresse}</span>
        </div>
        <ul className={s.liste} data-testid="wiki-api-endpunkte">
          {daten.endpunkte.map((e) => (
            <li key={e.verb + e.pfad} className={`${s.zeile} ${s.api}`}>
              <span className={`${s.verb} ${s[`verb${e.verb}`]}`}>{e.verb}</span>
              <code>{e.pfad}</code>
              <span className={s.zweck}>{e.zweck}</span>
            </li>
          ))}
        </ul>
        <div className={s.codeblock}>
          <pre><code>{daten.beispiel}</code></pre>
          <Button type="text" icon={<Icons8Ikone name="copy" />} onClick={() => kopiere(daten.beispiel)} aria-label="Beispiel kopieren" />
        </div>
      </section>

      <section className={s.abschnitt} aria-labelledby="schnitt-schluessel">
        <div className={s.kopf}>
          <h2 id="schnitt-schluessel">Schlüssel</h2>
          <Button type="primary" icon={<Icons8Ikone name="plus" />} onClick={oeffne}>Schlüssel anlegen</Button>
        </div>
        <Kartentabelle<SchluesselZeile>
          rowKey="id"
          aria-label="API-Schlüssel"
          dataSource={daten.schluessel}
          columns={spalten}
          leer={{ nichts: "Noch kein Schlüssel angelegt." }}
        />
      </section>

      <Modal open={offen} onCancel={schliesse} title={klartext ? "Schlüssel angelegt" : "Schlüssel anlegen"} width={flyinBreite(520)} destroyOnHidden
        maskClosable={!klartext}
        footer={klartext
          ? <Button type="primary" onClick={schliesse}>Fertig</Button>
          : [
            <Button key="abbrechen" onClick={schliesse}>Abbrechen</Button>,
            <Button key="anlegen" type="primary" loading={laeuft === "neu"} disabled={!name.trim() || bereiche.length === 0} onClick={anlegen}>Anlegen</Button>,
          ]}>
        {klartext ? (
          <div className={s.stapel}>
            <div className={s.linkfeld}>
              <span className={s.klartext} data-testid="wiki-neuer-schluessel">{klartext}</span>
              <Button icon={<Icons8Ikone name="copy" />} onClick={() => kopiere(klartext)}>Kopieren</Button>
            </div>
            <span className={s.warnzeile}>Nur jetzt sichtbar.</span>
          </div>
        ) : (
          <div className={s.stapel}>
            <label className={s.feld}>
              <span className={s.feldname}>Name</span>
              <Input value={name} onChange={(e) => { setName(e.target.value); entmarkiere("name"); }} placeholder="z. B. Lagemonitor" maxLength={80} status={fehler.name ? "error" : undefined}
                aria-invalid={fehler.name ? true : undefined} aria-describedby={fehler.name ? "schluessel-name-fehler" : undefined} />
              {fehler.name && <span id="schluessel-name-fehler" role="alert" className={s.fehler}>{fehler.name}</span>}
            </label>
            <div className={s.feld}>
              <span className={s.feldname} id="schluessel-recht">Recht</span>
              <Segmented<Recht> value={recht} onChange={setRecht} aria-labelledby="schluessel-recht" block
                options={[{ value: "lesen", label: "Lesen" }, { value: "schreiben", label: "Lesen und schreiben" }]} />
            </div>
            <div className={s.feld}>
              <span className={s.feldname} id="schluessel-bereiche">Bereiche</span>
              <Select<string[]> mode="multiple" value={bereiche} onChange={(w) => { setBereiche(w); entmarkiere("bereichIds"); }} aria-labelledby="schluessel-bereiche"
                options={daten.bereiche.map((b) => ({ value: b.id, label: b.name }))}
                status={fehler.bereichIds ? "error" : undefined}
                aria-invalid={fehler.bereichIds ? true : undefined} aria-describedby={fehler.bereichIds ? "schluessel-bereiche-fehler" : undefined} />
              {fehler.bereichIds && <span id="schluessel-bereiche-fehler" role="alert" className={s.fehler}>{fehler.bereichIds}</span>}
            </div>
            {fehler.allgemein && !fehler.name && !fehler.bereichIds && <span className={s.fehler}>{fehler.allgemein}</span>}
          </div>
        )}
      </Modal>
    </div>
  );
}
