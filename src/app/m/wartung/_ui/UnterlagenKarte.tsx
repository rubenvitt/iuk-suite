"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Dropdown, Form, Input, Modal, Progress, Upload } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { unterlageLoeschenAction, unterlageVerschiebenAction } from "../_actions/verwaltung";
import { KURZ_MAX, UNTERLAGEN_MAX } from "../_lib/eingabe";
import { MB, UNTERLAGE_MAX_BYTES, UNTERLAGE_STUECK_BYTES } from "../_lib/unterlagenGrenzen";
import type { EingangAntwort } from "../_lib/unterlagenZugang";
import type { UnterlageDTO } from "../_lib/typen";
import { groesseText } from "./teile";
import { useAktion } from "./useAktion";
import s from "./wartung.module.css";

const ZU_GROSS = `Die Datei ist zu groß (höchstens ${UNTERLAGE_MAX_BYTES / MB} MB).`;
const NICHT_DURCH = "Das Hochladen ging nicht durch. Bitte noch einmal versuchen.";
/** So oft wird ein Stück nach einem Verbindungsfehler noch einmal geschickt. */
const VERSUCHE = 3;

class Fehlschlag extends Error {
  constructor(readonly text: string, readonly feld?: string) { super(text); }
}

async function json(r: Response): Promise<EingangAntwort | null> {
  return (await r.json().catch(() => null)) as EingangAntwort | null;
}

/**
 * Unterlagen in der Akte (IDA-300): hochladen, ordnen, entfernen. Hochgeladen wird in Stücken über die Routen unter
 * `unterlagen/eingang` (IDA-438), nicht per Action; danach schließt `unterlagen` den Eingang mit dem Titel ab.
 */
export function UnterlagenKarte({ geraetId, unterlagen, aktiv }: { geraetId: string; unterlagen: UnterlageDTO[]; aktiv: boolean }) {
  const router = useRouter();
  const { message, modal } = App.useApp();
  const { laeuft, fuehreAus } = useAktion();
  const [offen, setOffen] = useState(false);
  const [titel, setTitel] = useState("");
  const [datei, setDatei] = useState<File | null>(null);
  const [fehler, setFehler] = useState<{ feld?: string; text: string } | null>(null);
  const [sendet, setSendet] = useState(false);
  const [fortschritt, setFortschritt] = useState<number | null>(null);
  /** Der fertig hochgeladene Eingang: nach einem falschen Titel muss die Datei nicht noch einmal hoch. */
  const fertig = useRef<{ eingang: string; datei: File } | null>(null);
  const abgebrochen = useRef(false);

  const basis = `/geraete/${geraetId}/unterlagen`;
  const oeffne = () => { setTitel(""); setDatei(null); setFehler(null); setFortschritt(null); fertig.current = null; setOffen(true); };

  async function stuecke(d: File): Promise<string> {
    const start = await fetch(`${basis}/eingang`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ groesse: d.size }),
    });
    const s = await json(start);
    if (!s?.ok || !s.eingang) throw new Fehlschlag(s && !s.ok ? s.fehler : NICHT_DURCH, s && !s.ok ? s.feld : "datei");
    const eingang = s.eingang;
    let ab = 0;
    let versuche = 0;
    while (ab < d.size) {
      if (abgebrochen.current) {
        void fetch(`${basis}/eingang/${eingang}`, { method: "DELETE" }).catch(() => undefined);
        throw new Fehlschlag("");
      }
      const stueck = d.slice(ab, Math.min(ab + UNTERLAGE_STUECK_BYTES, d.size));
      let r: Response;
      try {
        r = await fetch(`${basis}/eingang/${eingang}?ab=${ab}`, { method: "PUT", body: stueck });
      } catch {
        if (++versuche > VERSUCHE) throw new Fehlschlag("Keine Verbindung. Bitte gleich noch einmal versuchen.");
        continue;
      }
      const a = await json(r);
      if (a?.ok && typeof a.bytes === "number") {
        ab = a.bytes;
        versuche = 0;
        setFortschritt(ab / d.size);
      } else if (r.status === 409 && a && !a.ok && typeof a.erwartet === "number" && a.erwartet !== ab && ++versuche <= VERSUCHE) {
        ab = a.erwartet;
      } else if (r.status >= 500 && ++versuche <= VERSUCHE) {
        continue;
      } else {
        throw new Fehlschlag(a && !a.ok ? a.fehler : NICHT_DURCH, a && !a.ok ? a.feld : "datei");
      }
    }
    return eingang;
  }

  async function hochladen() {
    if (sendet || !titel.trim() || !datei) return;
    if (datei.size > UNTERLAGE_MAX_BYTES) {
      setFehler({ feld: "datei", text: ZU_GROSS });
      return;
    }
    setSendet(true);
    setFehler(null);
    abgebrochen.current = false;
    try {
      if (fertig.current?.datei !== datei) {
        fertig.current = null;
        setFortschritt(0);
        fertig.current = { eingang: await stuecke(datei), datei };
      }
      const r = await fetch(basis, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ titel, eingang: fertig.current.eingang }),
      });
      const a = await json(r);
      if (a?.ok) {
        message.success("Unterlage hinzugefügt.");
        setOffen(false);
        router.refresh();
      } else {
        // Nur ein falscher Titel lässt den Eingang stehen; sonst ist er verbraucht.
        if (!a || a.ok || a.feld !== "titel") fertig.current = null;
        setFehler({ feld: a && !a.ok ? a.feld : undefined, text: a && !a.ok ? a.fehler : NICHT_DURCH });
      }
    } catch (e) {
      if (abgebrochen.current) return;
      setFehler(e instanceof Fehlschlag ? { feld: e.feld, text: e.text } : { text: "Keine Verbindung. Bitte gleich noch einmal versuchen." });
    } finally {
      setSendet(false);
      setFortschritt(null);
    }
  }

  const feldFehler = (feld: string) => (fehler && (fehler.feld === feld || (!fehler.feld && feld === "datei"))
    ? { validateStatus: "error" as const, help: fehler.text } : {});

  return (
    <Card
      title="Unterlagen"
      extra={aktiv && unterlagen.length < UNTERLAGEN_MAX
        ? <Button icon={<Icons8Ikone name="upload" groesse={16} />} onClick={oeffne}>Hinzufügen</Button>
        : undefined}
    >
      {unterlagen.length === 0 ? <p className={s.neben} style={{ margin: 0 }}>Keine Unterlagen.</p> : (
        <ul className={s.zeilen} aria-label="Unterlagen">
          {unterlagen.map((u, i) => (
            <li key={u.id} className={s.unterlage}>
              <Icons8Ikone name={u.typ === "pdf" ? "document" : "image"} groesse={20} />
              <a href={`/g/${geraetId}/unterlagen/${u.id}`} target="_blank" rel="noopener" className={s.unterlageTitel}>
                {u.titel}
                <div className={`${s.neben} ${s.klein}`}>{u.typ === "pdf" ? "PDF" : "Bild"} · {groesseText(u.bytes)}</div>
              </a>
              <Dropdown
                trigger={["click"]}
                disabled={laeuft}
                menu={{
                  items: [
                    { key: "hoch", label: "Nach oben", disabled: i === 0 },
                    { key: "runter", label: "Nach unten", disabled: i === unterlagen.length - 1 },
                    { type: "divider" },
                    { key: "weg", label: "Entfernen", danger: true },
                  ],
                  onClick: ({ key }) => {
                    if (key === "hoch" || key === "runter") {
                      fuehreAus(() => unterlageVerschiebenAction(u.id, key === "hoch" ? -1 : 1), "Verschoben.");
                    } else {
                      modal.confirm({
                        title: `${u.titel} entfernen?`,
                        okText: "Entfernen",
                        cancelText: "Abbrechen",
                        onOk: () => fuehreAus(() => unterlageLoeschenAction(u.id), "Entfernt."),
                      });
                    }
                  },
                }}
              >
                <Button type="text" aria-label={`${u.titel}: Aktionen`} icon={<Icons8Ikone name="more" groesse={16} />} />
              </Dropdown>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={offen}
        title="Unterlage hinzufügen"
        okText="Hochladen"
        cancelText="Abbrechen"
        confirmLoading={sendet}
        okButtonProps={{ disabled: !titel.trim() || !datei }}
        onCancel={() => { abgebrochen.current = true; setOffen(false); }}
        onOk={hochladen}
        destroyOnHidden
      >
        <Form layout="vertical" component="div">
          <Form.Item label="Titel" htmlFor="gw-unterlage-titel" {...feldFehler("titel")}>
            <Input id="gw-unterlage-titel" autoFocus maxLength={KURZ_MAX} value={titel}
              onChange={(e) => { setTitel(e.target.value); if (fehler?.feld === "titel") setFehler(null); }} />
          </Form.Item>
          <Form.Item label="Datei (PDF oder Bild)" {...feldFehler("datei")}>
            <Upload
              accept="application/pdf,image/*"
              maxCount={1}
              fileList={datei ? [{ uid: "datei", name: datei.name, status: "done" }] : []}
              beforeUpload={(f) => {
                setDatei(f);
                setFehler(null);
                if (!titel.trim()) setTitel(f.name.replace(/\.[^.]+$/, "").slice(0, KURZ_MAX));
                return false;
              }}
              onRemove={() => { setDatei(null); }}
            >
              <Button icon={<Icons8Ikone name="upload" groesse={16} />}>Datei wählen</Button>
            </Upload>
          </Form.Item>
          {fortschritt !== null && <Progress percent={Math.floor(fortschritt * 100)} aria-label="Hochgeladen" />}
        </Form>
      </Modal>
    </Card>
  );
}
