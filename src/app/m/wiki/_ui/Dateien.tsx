"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Popconfirm, Tooltip } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { dateiLoeschenAction } from "../_actions/wiki";
import { groesse, wann } from "../_lib/anzeige";
import { DATEI_MAX_BYTES, ERLAUBTE_TYPEN } from "../_lib/dateiGrenzen";
import { freigabeDateiPfad } from "../_lib/pfade";
import type { DateiDTO } from "../_lib/typen";
import { useWiki } from "./kontext";
import s from "./wiki.module.css";

const PDF = "application/pdf";

/**
 * Die Dateien einer Seite für alle, die dort schreiben: eine neue Version hochladen, die Adresse bleibt (etwa hinter
 * einem gedruckten QR-Code), oder löschen. Ist der Freigabelink an, kopieren Admins hier die Adresse ohne Anmeldung.
 */
export function Dateien({ bereichId, dateien, imText }: { bereichId: string; dateien: DateiDTO[]; /** Kennungen, die im Text der Seite stehen. */ imText: string[] }) {
  const router = useRouter();
  const { message } = App.useApp();
  const { daten } = useWiki();
  const eingang = useRef<HTMLInputElement>(null);
  const [ziel, setZiel] = useState<DateiDTO | null>(null);
  const [laedt, setLaedt] = useState<string | null>(null);

  const freigabe = daten.verwaltung.find((b) => b.id === bereichId)?.freigabe;
  const token = freigabe?.an && !freigabe.abgelaufen ? freigabe.token : null;

  async function ersetzen(d: DateiDTO, f: File) {
    if (f.size > DATEI_MAX_BYTES) {
      message.error(`„${f.name}“ ist zu groß (höchstens 8 MB).`);
      return;
    }
    setLaedt(d.id);
    try {
      const form = new FormData();
      form.append("datei", f, f.name);
      const antwort = await fetch(d.pfad, { method: "PUT", body: form });
      const r = (await antwort.json().catch(() => null)) as { ok: boolean; fehler?: string } | null;
      if (!antwort.ok || !r?.ok) {
        message.error(r?.fehler ?? "Ersetzen ging nicht. Bitte noch einmal.");
        return;
      }
      message.success("Neue Version ist online");
      router.refresh();
    } catch {
      message.error("Ersetzen ging nicht. Bitte noch einmal.");
    } finally {
      setLaedt(null);
    }
  }

  async function loeschen(d: DateiDTO) {
    const r = await dateiLoeschenAction(d.id);
    if (!r.ok) message.error(r.fehler);
    else message.success("Datei gelöscht");
  }

  async function kopieren(d: DateiDTO, t: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${freigabeDateiPfad(t, d.id)}`);
      message.success("Adresse kopiert");
    } catch {
      message.error("Kopieren ging nicht. Bitte noch einmal versuchen.");
    }
  }

  return (
    <section className={s.unterseiten} aria-label="Dateien">
      <div className={s.unterseitenKopf}>Dateien</div>
      <ul className={s.dateiliste}>
        {dateien.map((d) => (
          <li key={d.id} data-testid="wiki-datei">
            <a href={d.pfad} className={s.dateiName}>{d.name}</a>
            <span className={s.neben}>{groesse(d.groesse)}, {wann(d.angelegtAm)}</span>
            <span className={s.dateiAktionen}>
              {token && (
                <Tooltip title="Öffentliche Adresse kopieren">
                  <Button icon={<Icons8Ikone name="link" groesse={16} />} aria-label={`Öffentliche Adresse von ${d.name} kopieren`} onClick={() => void kopieren(d, token)} />
                </Tooltip>
              )}
              <Button
                icon={<Icons8Ikone name="refresh" groesse={16} />}
                aria-label={`${d.name} durch neue Version ersetzen`}
                loading={laedt === d.id}
                disabled={laedt !== null && laedt !== d.id}
                onClick={() => {
                  setZiel(d);
                  if (eingang.current) {
                    eingang.current.accept = d.art === "anhang" ? PDF : ERLAUBTE_TYPEN.filter((t) => t !== PDF).join(",");
                    eingang.current.click();
                  }
                }}
              >
                Neue Version
              </Button>
              <Popconfirm
                title={`„${d.name}“ löschen?`}
                description={`${imText.includes(d.id) ? "Die Datei steht noch im Text der Seite. " : ""}Ihre Adresse funktioniert danach nicht mehr.`}
                okText="Löschen"
                okButtonProps={{ danger: true }}
                cancelText="Abbrechen"
                onConfirm={() => loeschen(d)}
              >
                <Button icon={<Icons8Ikone name="trash" groesse={16} />} aria-label={`${d.name} löschen`} disabled={laedt !== null} />
              </Popconfirm>
            </span>
          </li>
        ))}
      </ul>
      <input
        ref={eingang}
        type="file"
        className={s.dateiEingang}
        aria-hidden
        tabIndex={-1}
        data-testid="wiki-datei-ersetzen"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && ziel) void ersetzen(ziel, f);
        }}
      />
    </section>
  );
}
