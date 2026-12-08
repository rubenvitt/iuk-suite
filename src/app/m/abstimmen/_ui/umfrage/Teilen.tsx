"use client";

import { App, Button, Input, Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import type { UmfrageStatus } from "../../_lib/umfrage/zustand";
import { LinkKnopf } from "../LinkKnopf";
import { kopiere } from "../zwischenablage";
import s from "./baukasten.module.css";

/**
 * TEILEN: der öffentliche Link zum Kopieren, der QR-Code (PNG-Route `u/<geheimnis>/qr.png`, die die Adresse aus
 * den Kopfzeilen baut) und der Weg zum Aushang. Vor dem Öffnen sagt ein Satz, was Teilnehmende bis dahin sehen.
 */
export function Teilen({ offen, onSchliessen, umfrageId, link, geheimnis, status }: {
  offen: boolean;
  onSchliessen: () => void;
  umfrageId: string;
  link: string;
  geheimnis: string;
  status: UmfrageStatus;
}) {
  const { message } = App.useApp();
  const hinweis =
    status === "entwurf"
      ? "Die Umfrage ist noch ein Entwurf. Wer den Link jetzt öffnet, liest „noch nicht freigegeben“ — teile ihn ruhig schon, er gilt ab dem Öffnen."
      : status === "geschlossen"
        ? "Die Umfrage ist geschlossen. Wer den Link öffnet, liest, dass sie beendet ist."
        : "Jeder mit dem Link kann antworten, ohne Anmeldung.";
  return (
    <Modal open={offen} title="Umfrage teilen" footer={null} onCancel={onSchliessen} width={520}>
      <div className={s.teilen}>
        <p className={s.neben}>{hinweis}</p>
        <div className={s.linkZeile}>
          <Input readOnly value={link} aria-label="Link zur Umfrage" onFocus={(e) => e.target.select()} />
          <Button icon={<Icons8Ikone name="copy" groesse={16} />} onClick={() => {
            void kopiere(link).then((r) => {
              if (r === "kopiert") void message.success("Link kopiert.");
              else void message.warning("Kopieren ging nicht. Markiere den Link und kopiere ihn selbst.");
            });
          }}>
            Link kopieren
          </Button>
        </div>
        <div className={s.qr}>
          {/* eslint-disable-next-line @next/next/no-img-element -- eine PNG-Route des Moduls, kein Bild für next/image */}
          <img src={`/u/${geheimnis}/qr.png?w=480`} alt="QR-Code mit dem Link zur Umfrage" width={240} height={240} />
        </div>
        <div className={s.statuszeile}>
          <LinkKnopf href={`/umfragen/${umfrageId}/aushang`} icon={<Icons8Ikone name="print" groesse={16} />}>Aushang drucken</LinkKnopf>
          <Button href={`/u/${geheimnis}/qr.png?w=1024`} download="umfrage-qr.png" icon={<Icons8Ikone name="download" groesse={16} />}>
            QR-Code herunterladen
          </Button>
        </div>
      </div>
    </Modal>
  );
}
