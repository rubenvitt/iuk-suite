"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { App, AutoComplete, Button, Form, Input, Modal, Popconfirm } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Ruhezustand } from "@/core/ruhe";
import { Zeilenaktionen } from "@/core/tabelle";
import { flyinBreite } from "@/core/theme/flyin";
import {
  gruppeAnlegenAction, gruppeLoeschenAction, gruppenSortierenAction, gruppeUmbenennenAction, mitgliedEntfernenAction,
  mitgliedHinzufuegenAction, suchePersonenAction,
} from "../_actions/gruppen";
import { GRUPPE_NAME_MAX } from "../_lib/eingabe";
import type { Ergebnis, GruppeDTO, PersonVorschlag } from "../_lib/typen";
import s from "./wiki.module.css";
import { OHNE_FILTER } from "@/core/formular/auswahl";

/** Wie `_lib/gruppen.ts` (`SUCHE_MIN_ZEICHEN`); hier noch einmal, weil die Datei die Datenbank liest. */
const MIN_ZEICHEN = 2;

const anzahl = (n: number, eins: string, viele: string) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);

/**
 * DIE GRUPPEN DES WIKIS (WIKI-3, nur Modul-Admins): anlegen, umbenennen, ordnen, ungenutzte löschen; Mitglieder im
 * Dialog über die Personensuche (Vorbild `wartung/_ui/GruppenVerwaltung.tsx`). Jede Änderung wirkt sofort.
 */
export function GruppenVerwaltung({ gruppen }: { gruppen: GruppeDTO[] }) {
  const { message } = App.useApp();
  const [laeuft, starte] = useTransition();
  /** `null` = zu; `id: null` = neue Gruppe. `nr` hält den Dialog über das Anlegen hinweg (kein neuer Schlüssel). */
  const [offen, setOffen] = useState<{ nr: number; id: string | null } | null>(null);
  const oeffne = (id: string | null) => setOffen({ nr: Date.now(), id });

  function fuehre<T>(arbeit: () => Promise<Ergebnis<T>>, erfolg?: string, danach?: (wert: T) => void) {
    starte(async () => {
      const r = await arbeit();
      if (!r.ok) message.error(r.fehler);
      else {
        if (erfolg) message.success(erfolg);
        danach?.(r.wert);
      }
    });
  }

  function verschiebe(i: number, um: -1 | 1) {
    const ids = gruppen.map((g) => g.id);
    const j = i + um;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    fuehre(() => gruppenSortierenAction(ids));
  }

  return (
    <>
      <div className={s.kopfzeile}>
        <h1 className={s.titel}>Gruppen</h1>
        <Button type="primary" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => oeffne(null)}>Gruppe anlegen</Button>
      </div>
      {gruppen.length === 0 ? (
        <Ruhezustand figur="wiki" titel="Noch keine Gruppen" />
      ) : (
        <ul className={s.liste} aria-label="Gruppen">
          {gruppen.map((g, i) => (
            <li key={g.id} className={s.zeile} data-testid="wiki-gruppe-zeile">
              <span className={s.zeileName}>
                <strong>{g.name}</strong>
                <span className={s.neben}>
                  {anzahl(g.mitglieder.length, "Mitglied", "Mitglieder")}
                  {g.bereiche > 0 ? `, in ${anzahl(g.bereiche, "Bereich", "Bereichen")}` : ""}
                </span>
              </span>
              {g.mitglieder.length > 0 && (
                <span className={s.zeileAktionen}>
                  {g.mitglieder.slice(0, 6).map((m) => <span key={m.nutzer} className={`${s.chip} ${s.chipLang}`}>{m.name}</span>)}
                  {g.mitglieder.length > 6 && <span className={s.chip}>+{g.mitglieder.length - 6}</span>}
                </span>
              )}
              <Zeilenaktionen
                name={g.name}
                laeuft={laeuft}
                aktionen={[
                  { key: "bearbeiten", label: "Bearbeiten", ikone: "pencil", onClick: () => oeffne(g.id) },
                  { key: "hoch", label: "Nach oben", ikone: "arrow-up", sichtbar: i > 0, onClick: () => verschiebe(i, -1) },
                  { key: "runter", label: "Nach unten", ikone: "arrow-down", sichtbar: i < gruppen.length - 1, onClick: () => verschiebe(i, 1) },
                  {
                    key: "loeschen",
                    label: "Löschen",
                    ikone: "trash",
                    danger: true,
                    sichtbar: g.bereiche === 0,
                    bestaetigen: { titel: `„${g.name}“ löschen?`, ok: "Löschen" },
                    onClick: () => fuehre(() => gruppeLoeschenAction(g.id), "Gruppe gelöscht"),
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {offen && (
        <GruppeDialog
          key={offen.nr}
          gruppe={offen.id ? gruppen.find((g) => g.id === offen.id) ?? null : null}
          zu={() => setOffen(null)}
          angelegt={(id) => setOffen({ nr: offen.nr, id })}
        />
      )}
    </>
  );
}

/** Name und Mitglieder einer Gruppe. Eine neue Gruppe bleibt nach dem Anlegen offen, damit gleich Mitglieder dazukommen. */
function GruppeDialog({ gruppe, zu, angelegt }: { gruppe: GruppeDTO | null; zu: () => void; angelegt: (id: string) => void }) {
  const { message } = App.useApp();
  const [name, setName] = useState(gruppe?.name ?? "");
  /** Nach dem Anlegen: Kennung und Name, bis die frischen Daten die Gruppe bringen. */
  const [neu, setNeu] = useState<{ id: string; name: string } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();
  const bekannt = gruppe !== null || neu !== null;
  const geaendert = name.trim() !== "" && name.trim() !== (gruppe?.name ?? neu?.name);

  function speichern() {
    if (!name.trim()) return setFehler("Bitte einen Namen eingeben.");
    if (!geaendert) return;
    starte(async () => {
      const id = gruppe?.id ?? neu?.id;
      if (id) {
        const r = await gruppeUmbenennenAction(id, { name });
        if (!r.ok) return setFehler(r.felder?.name ?? r.fehler);
        message.success("Gespeichert");
        return;
      }
      const r = await gruppeAnlegenAction({ name });
      if (!r.ok) return setFehler(r.felder?.name ?? r.fehler);
      message.success("Gruppe angelegt");
      setNeu({ id: r.wert.id, name: name.trim() });
      angelegt(r.wert.id);
    });
  }

  return (
    <Modal
      open
      onCancel={zu}
      title={bekannt ? "Gruppe bearbeiten" : "Gruppe anlegen"}
      width={flyinBreite(480)}
      rootClassName={s.farben}
      destroyOnHidden
      footer={[
        <Button key="zu" onClick={zu}>Schließen</Button>,
        <Button key="ok" type="primary" loading={laeuft} disabled={!geaendert} onClick={speichern}>{bekannt ? "Speichern" : "Anlegen"}</Button>,
      ]}
    >
      <Form layout="vertical" component="div">
        <Form.Item label="Name" required validateStatus={fehler ? "error" : undefined} help={fehler ? <span id="wiki-gruppe-name-fehler">{fehler}</span> : undefined} htmlFor="wiki-gruppe-name">
          <Input
            id="wiki-gruppe-name"
            aria-invalid={fehler ? true : undefined}
            aria-describedby={fehler ? "wiki-gruppe-name-fehler" : undefined}
            autoFocus
            value={name}
            maxLength={GRUPPE_NAME_MAX}
            onChange={(e) => { setName(e.target.value); setFehler(null); }}
            onPressEnter={speichern}
          />
        </Form.Item>
        {gruppe && <Mitglieder gruppe={gruppe} />}
      </Form>
    </Modal>
  );
}

/** Die Mitglieder einer Gruppe: Personensuche zum Hinzufügen, Liste mit „Entfernen“. Sofort gespeichert. */
function Mitglieder({ gruppe }: { gruppe: GruppeDTO }) {
  const { message } = App.useApp();
  const [laeuft, starte] = useTransition();
  const [begriff, setBegriff] = useState("");
  const [vorschlaege, setVorschlaege] = useState<PersonVorschlag[]>([]);
  /** Nur die Antwort auf die NEUESTE Suche zählt — eine langsame ältere überschriebe sonst die Treffer. */
  const suche = useRef(0);
  useEffect(() => {
    const nr = ++suche.current;
    if (begriff.trim().length < MIN_ZEICHEN) return;
    const t = setTimeout(() => {
      void suchePersonenAction(gruppe.id, begriff).then((v) => { if (nr === suche.current) setVorschlaege(v); }).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [begriff, gruppe.id]);

  function fuehre(arbeit: () => Promise<Ergebnis<unknown>>, erfolg: string, danach?: () => void) {
    starte(async () => {
      const r = await arbeit();
      if (!r.ok) message.error(r.fehler);
      else { message.success(erfolg); danach?.(); }
    });
  }

  const hinzufuegen = (v: PersonVorschlag) =>
    fuehre(() => mitgliedHinzufuegenAction({ gruppeId: gruppe.id, nutzer: v.nutzer }), `${v.name} ist jetzt in ${gruppe.name}`, () => {
      setBegriff(""); setVorschlaege([]);
    });
  const optionen = begriff.trim().length < MIN_ZEICHEN ? [] : vorschlaege.map((v) => ({
    value: v.nutzer, label: <span data-vorschlag={v.nutzer}>{v.name}{v.email ? ` · ${v.email}` : ""}</span>,
  }));

  return (
    <Form.Item label="Mitglieder" htmlFor="wiki-mitglied-suche">
      <AutoComplete showSearch={OHNE_FILTER}
        id="wiki-mitglied-suche"
        value={begriff}
        options={optionen}
        placeholder="Name eintippen"
        disabled={laeuft}
        onSearch={(q) => { setBegriff(q); if (q.trim().length < MIN_ZEICHEN) setVorschlaege([]); }}
        onSelect={(nutzer: string) => { const v = vorschlaege.find((x) => x.nutzer === nutzer); if (v) hinzufuegen(v); }}
        notFoundContent={begriff.trim().length >= MIN_ZEICHEN ? "Niemand gefunden" : null}
      />
      {gruppe.mitglieder.length > 0 && (
        <ul className={`${s.liste} ${s.mitglieder}`} aria-label="Mitglieder">
          {gruppe.mitglieder.map((m) => (
            <li key={m.nutzer} className={s.zeile} data-testid="wiki-mitglied">
              <span className={s.zeileName}>{m.name}</span>
              <Popconfirm
                title={`${m.name} entfernen?`}
                okText="Entfernen"
                cancelText="Abbrechen"
                onConfirm={() => fuehre(() => mitgliedEntfernenAction({ gruppeId: gruppe.id, nutzer: m.nutzer }), "Entfernt")}
              >
                <Button type="text" disabled={laeuft}>Entfernen</Button>
              </Popconfirm>
            </li>
          ))}
        </ul>
      )}
    </Form.Item>
  );
}
