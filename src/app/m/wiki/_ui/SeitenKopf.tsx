"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Dropdown, Tooltip, type MenuProps } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { seiteLoeschenAction, seiteWiederherstellenAction } from "../_actions/wiki";
import { fassungen } from "../_lib/anzeige";
import { bearbeitenPfad, neuPfad } from "../_lib/appPfade";
import { bereichPfad, seitePfad } from "../_lib/pfade";
import type { RevisionDTO } from "../_lib/typen";
import { useWiki } from "./kontext";
import { Verlauf } from "./Verlauf";
import { VerschiebenDialog } from "./VerschiebenDialog";
import s from "./wiki.module.css";

export interface SeitenKopfProps {
  seite: { id: string; titel: string; slug: string; revision: number; elternId: string | null };
  bereich: { id: string; name: string; slug: string; darfSchreiben: boolean };
  pfad: { titel: string; slug: string }[];
  /** Fertig formatiert vom Server: wer, wann. */
  meta: string[];
  revisionen: RevisionDTO[];
}

/**
 * Pfad, Titel, Aktionen und Meta einer Seite (Entwurf „Lesen"), mit Verlauf, Verschieben und Papierkorb. Der
 * Markdown-Inhalt darunter bleibt Server-HTML. Schreibaktionen stehen nur da, wo die Person schreiben darf; die
 * Actions prüfen es noch einmal.
 */
export function SeitenKopf({ seite, bereich, pfad, meta, revisionen }: SeitenKopfProps) {
  const router = useRouter();
  const { message } = App.useApp();
  const { daten, oeffneFlyin } = useWiki();
  const [verlauf, setVerlauf] = useState(false);
  const [verschieben, setVerschieben] = useState(false);
  const [laeuft, starte] = useTransition();

  function loeschen() {
    starte(async () => {
      const r = await seiteLoeschenAction(seite.id);
      if (!r.ok) {
        message.error(r.fehler);
        return;
      }
      const schluessel = `wiki-papierkorb-${seite.id}`;
      router.push(bereichPfad(bereich.slug));
      void message.open({
        key: schluessel,
        type: "info",
        duration: 6,
        content: (
          <span>
            {r.wert > 1 ? `${r.wert} Seiten im Papierkorb.` : "Im Papierkorb."}{" "}
            <Button
              type="link"
              onClick={async () => {
                message.destroy(schluessel);
                const zurueck = await seiteWiederherstellenAction(seite.id);
                if (zurueck.ok) router.push(zurueck.wert.pfad);
                else message.error(zurueck.fehler);
              }}
            >
              Rückgängig
            </Button>
          </span>
        ),
      });
    });
  }

  const mehr: MenuProps["items"] = bereich.darfSchreiben
    ? [
        { key: "unter", label: "Unterseite anlegen", icon: <Icons8Ikone name="plus" groesse={16} />, onClick: () => router.push(neuPfad(bereich.slug, seite.id)) },
        { key: "verschieben", label: "Verschieben", icon: <Icons8Ikone name="swap" groesse={16} />, onClick: () => setVerschieben(true) },
        { type: "divider" },
        { key: "papierkorb", label: "In den Papierkorb", icon: <Icons8Ikone name="trash" groesse={16} />, onClick: loeschen },
      ]
    : [];

  return (
    <>
      <nav className={s.pfad} aria-label="Pfad">
        <Link href={bereichPfad(bereich.slug)} className={s.pfadLink}>{bereich.name}</Link>
        {pfad.map((p) => (
          <span key={p.slug} style={{ display: "contents" }}>
            <span className={s.trenn} aria-hidden>/</span>
            <Link href={seitePfad(bereich.slug, p.slug)} className={s.pfadLink}>{p.titel}</Link>
          </span>
        ))}
      </nav>
      <header className={s.artikelKopf}>
        <h1 className={s.titel}>{seite.titel}</h1>
        <div className={s.aktionen}>
          {bereich.darfSchreiben && (
            <Button
              type="primary"
              icon={<Icons8Ikone name="pencil" groesse={16} />}
              onClick={() => router.push(bearbeitenPfad(bereich.slug, seite.slug))}
              data-testid="wiki-bearbeiten"
            >
              Bearbeiten
            </Button>
          )}
          <Tooltip title="Verlauf">
            <Button icon={<Icons8Ikone name="history" groesse={16} />} aria-label="Verlauf" onClick={() => setVerlauf(true)} />
          </Tooltip>
          {daten.admin && (
            <Tooltip title="Freigabelink">
              <Button icon={<Icons8Ikone name="link" groesse={16} />} aria-label="Freigabelink" onClick={() => oeffneFlyin(bereich.id, "link")} />
            </Tooltip>
          )}
          {mehr.length > 0 && (
            <Dropdown trigger={["click"]} menu={{ items: mehr }} disabled={laeuft}>
              <Button icon={<Icons8Ikone name="more" groesse={16} />} aria-label={`Aktionen für ${seite.titel}`} loading={laeuft} />
            </Dropdown>
          )}
        </div>
      </header>
      <div className={s.meta}>
        {meta.map((m, i) => (
          <span key={i} style={{ display: "contents" }}>
            {i > 0 && <span className={s.trenn} aria-hidden>·</span>}
            <span>{m}</span>
          </span>
        ))}
        {revisionen.length > 0 && (
          <>
            <span className={s.trenn} aria-hidden>·</span>
            <button type="button" className={s.metaKnopf} onClick={() => setVerlauf(true)}>
              {fassungen(revisionen.length)}
            </button>
          </>
        )}
      </div>
      {verlauf && (
        <Verlauf
          seiteId={seite.id}
          revisionen={revisionen}
          aktuell={seite.revision}
          darfSchreiben={bereich.darfSchreiben}
          zu={() => setVerlauf(false)}
        />
      )}
      {verschieben && (
        <VerschiebenDialog
          seite={seite}
          bereichId={bereich.id}
          bereiche={daten.bereiche.filter((b) => b.darfSchreiben)}
          zu={() => setVerschieben(false)}
        />
      )}
    </>
  );
}
