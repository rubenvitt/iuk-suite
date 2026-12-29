"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { App, Button, Drawer, Popconfirm, Segmented, Select, Switch, Tabs } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { flyinBreite } from "@/core/theme/flyin";
import {
  bereichAendernAction, freigabeAusschaltenAction, freigabeEinschaltenAction, freigabeNeuErzeugenAction,
} from "../_actions/wiki";
import { datum, wann } from "../_lib/anzeige";
import { GRUPPEN_PFAD } from "../_lib/appPfade";
import { freigabePfad } from "../_lib/pfade";
import type { BereichVerwaltungDTO, Ergebnis, FreigabeGueltigkeit, GruppeKurzDTO } from "../_lib/typen";
import type { FlyinReiter } from "./kontext";
import s from "./wiki.module.css";

const GUELTIG: { value: string; label: string; tage: FreigabeGueltigkeit }[] = [
  { value: "nie", label: "Unbegrenzt", tage: null },
  { value: "30", label: "30 Tage", tage: 30 },
  { value: "90", label: "90 Tage", tage: 90 },
];

type Zugriff = Pick<BereichVerwaltungDTO, "lesenAlle" | "lesen" | "schreiben">;

function adresse(token: string): string {
  return `${typeof window === "undefined" ? "" : window.location.origin}${freigabePfad(token)}`;
}

/**
 * DAS BEREICH-FLYIN (Modul-Admin): Freigabelink (an/aus, Link kopieren, Gültigkeit, Aufrufe, ansehen, neu erzeugen)
 * und Zugriff (Wiki-Gruppen für Lesen und Schreiben, WIKI-3). Jede Änderung wirkt sofort über eine Action; die Daten kommen danach
 * frisch aus dem Layout. Eine Seite ohne Admin-Recht bekommt das Flyin gar nicht.
 */
export function BereichFlyin({ bereich, reiter, zu, gruppen, setzeReiter }: {
  bereich: BereichVerwaltungDTO;
  reiter: FlyinReiter;
  zu: () => void;
  gruppen: GruppeKurzDTO[];
  setzeReiter: (r: FlyinReiter) => void;
}) {
  const { message } = App.useApp();
  const [laeuft, starte] = useTransition();
  const [offen, setOffen] = useState(true);
  // Eigener Stand der Auswahl: mehrere Gruppen lassen sich nacheinander wählen, ohne auf den Server zu warten.
  const [zugriff, setZugriff] = useState<Zugriff>({ lesenAlle: bereich.lesenAlle, lesen: bereich.lesen, schreiben: bereich.schreiben });
  const f = bereich.freigabe;
  const an = f.an && !!f.token;

  function fuehre(arbeit: () => Promise<Ergebnis<unknown>>, erfolg?: string) {
    starte(async () => {
      const r = await arbeit();
      if (!r.ok) message.error(r.fehler);
      else if (erfolg) message.success(erfolg);
    });
  }

  /** Speichert nur das geänderte Feld; lehnt der Server ab, steht wieder der vorige Wert da. */
  function setze<K extends keyof Zugriff>(feld: K, wert: Zugriff[K]) {
    const vorher = zugriff[feld];
    setZugriff((z) => ({ ...z, [feld]: wert }));
    starte(async () => {
      const r = await bereichAendernAction(bereich.id, { [feld]: wert });
      if (r.ok) return;
      message.error(r.fehler);
      setZugriff((z) => ({ ...z, [feld]: vorher }));
    });
  }

  async function kopieren() {
    if (!f.token) return;
    try {
      await navigator.clipboard.writeText(adresse(f.token));
      message.success("Link kopiert");
    } catch {
      message.error("Kopieren nicht möglich");
    }
  }

  const optionen = gruppen.map((g) => ({ value: g.id, label: g.name }));
  const gueltig = GUELTIG.find((g) => g.tage === f.gueltigTage)?.value ?? "nie";

  return (
    <Drawer
      open={offen}
      onClose={() => setOffen(false)}
      afterOpenChange={(o) => { if (!o) zu(); }}
      title={bereich.name}
      size={flyinBreite(560)}
      rootClassName={s.farben}
      autoFocus={false}
      focusable={{ focusTriggerAfterClose: false }}
      data-testid="wiki-bereich-flyin"
    >
      <Tabs
        activeKey={reiter}
        onChange={(k) => setzeReiter(k as FlyinReiter)}
        items={[
          {
            key: "link",
            label: "Freigabelink",
            children: (
              <div className={s.stapel}>
                <label className={s.schalterZeile}>
                  <span>
                    <strong>Lesen ohne Anmeldung</strong>
                    <span className={s.neben}>Alle Seiten des Bereichs, auch neue</span>
                  </span>
                  <Switch
                    checked={an}
                    loading={laeuft}
                    aria-label="Lesen ohne Anmeldung"
                    onChange={(neu) => fuehre(() => (neu ? freigabeEinschaltenAction(bereich.id, f.gueltigTage) : freigabeAusschaltenAction(bereich.id)))}
                  />
                </label>
                <div className={`${s.klapp} ${an ? s.klappAuf : ""}`}>
                  <div className={s.stapel}>
                    {f.token && (
                      <div className={s.linkfeld}>
                        <span className={s.num} data-testid="wiki-freigabe-link">{adresse(f.token)}</span>
                        <Button icon={<Icons8Ikone name="copy" groesse={16} />} onClick={kopieren}>Kopieren</Button>
                      </div>
                    )}
                    {f.abgelaufen && <div className={s.warnzeile}>Abgelaufen. Der Link öffnet nichts mehr.</div>}
                    <div className={s.feldgruppe}>
                      <span className={s.feldname}>Gültig</span>
                      <Segmented
                        value={gueltig}
                        disabled={laeuft}
                        onChange={(v) => fuehre(() => freigabeEinschaltenAction(bereich.id, GUELTIG.find((g) => g.value === v)?.tage ?? null))}
                        options={GUELTIG.map(({ value, label }) => ({ value, label }))}
                      />
                      {f.ablaufAm !== null && !f.abgelaufen && <span className={s.neben}>bis {datum(f.ablaufAm)}</span>}
                    </div>
                    <div className={s.kennzahlen}>
                      <div>
                        <span className={`${s.num} ${s.gross}`} data-testid="wiki-freigabe-aufrufe">{f.aufrufe30Tage}</span>
                        <span className={s.neben}>Aufrufe, 30 Tage</span>
                      </div>
                      <div>
                        <span className={`${s.num} ${s.gross}`}>{f.letzterAufruf === null ? "–" : wann(f.letzterAufruf)}</span>
                        <span className={s.neben}>Letzter Aufruf</span>
                      </div>
                    </div>
                    <div className={s.knopfreihe}>
                      {f.token && (
                        <Button icon={<Icons8Ikone name="eye" groesse={16} />} href={freigabePfad(f.token)} target="_blank" rel="noopener noreferrer">
                          Ansehen
                        </Button>
                      )}
                      <Popconfirm
                        title="Neuen Link erzeugen?"
                        description="Der bisherige Link funktioniert danach nicht mehr."
                        okText="Neu erzeugen"
                        cancelText="Abbrechen"
                        onConfirm={() => fuehre(() => freigabeNeuErzeugenAction(bereich.id), "Neuer Link erzeugt")}
                      >
                        <Button icon={<Icons8Ikone name="refresh" groesse={16} />} disabled={laeuft}>Neuen Link erzeugen</Button>
                      </Popconfirm>
                    </div>
                  </div>
                </div>
              </div>
            ),
          },
          {
            key: "zugriff",
            label: "Zugriff",
            children: (
              <div className={s.stapel}>
                <label className={s.schalterZeile}>
                  <strong>Lesen für alle mit Zugang zum Wiki</strong>
                  <Switch checked={zugriff.lesenAlle} aria-label="Lesen für alle mit Zugang zum Wiki" onChange={(an) => setze("lesenAlle", an)} />
                </label>
                <div className={`${s.feldgruppe} ${s.senkrecht}`}>
                  <label className={s.feldname} htmlFor="wiki-zugriff-lesen">Lesen</label>
                  <Select
                    id="wiki-zugriff-lesen"
                    mode="multiple"
                    optionFilterProp="label"
                    value={zugriff.lesen}
                    options={optionen}
                    placeholder={zugriff.lesenAlle ? "Alle mit Zugang zum Wiki" : "Nur Admins des Wikis"}
                    disabled={zugriff.lesenAlle}
                    onChange={(v: string[]) => setze("lesen", v)}
                  />
                </div>
                <div className={`${s.feldgruppe} ${s.senkrecht}`}>
                  <label className={s.feldname} htmlFor="wiki-zugriff-schreiben">Schreiben</label>
                  <Select
                    id="wiki-zugriff-schreiben"
                    mode="multiple"
                    optionFilterProp="label"
                    value={zugriff.schreiben}
                    options={optionen}
                    placeholder="Nur Admins des Wikis"
                    onChange={(v: string[]) => setze("schreiben", v)}
                  />
                </div>
                <div className={s.knopfreihe}>
                  <Link href={GRUPPEN_PFAD} onClick={() => setOffen(false)}>Gruppen verwalten</Link>
                </div>
              </div>
            ),
          },
        ]}
      />
    </Drawer>
  );
}
