"use client";

import Link from "next/link";
import { Button, Dropdown, Tooltip, type MenuProps } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { usePalettenKuerzel } from "@/core/shell/Befehlspalette";
import { enthaelt } from "../_lib/baum";
import { seitePfad } from "../_lib/pfade";
import type { BereichMitBaum } from "../_lib/rahmen";
import type { SeitenKnoten } from "../_lib/typen";
import type { FlyinReiter } from "./kontext";
import s from "./wiki.module.css";

function Baum({ knoten, bereich, aktiv, tiefe, gewaehlt }: {
  knoten: SeitenKnoten[];
  bereich: BereichMitBaum;
  aktiv: string | null;
  tiefe: number;
  gewaehlt: () => void;
}) {
  if (knoten.length === 0) return null;
  return (
    <ul className={s.baum}>
      {knoten.map((k) => (
        <li key={k.id}>
          <Link
            href={seitePfad(bereich.slug, k.slug)}
            className={`${s.baumSeite} ${k.id === aktiv ? s.baumSeiteAn : ""}`}
            style={{ paddingInlineStart: 12 + tiefe * 14 }}
            aria-current={k.id === aktiv ? "page" : undefined}
            onClick={gewaehlt}
          >
            {k.titel}
          </Link>
          <Baum knoten={k.kinder} bereich={bereich} aktiv={aktiv} tiefe={tiefe + 1} gewaehlt={gewaehlt} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Die Seitenleiste des Wikis: Suche, je Bereich ein aufklappbarer Seitenbaum mit Menü (Neue Seite, Freigabelink,
 * Zugriff). Am Desktop neben dem Inhalt, im schmalen Rahmen in der Schublade (`WikiRahmen`). Was im Menü steht,
 * hängt an den Rechten aus den Daten; die Actions prüfen noch einmal.
 */
export function Seitenleiste({
  bereiche, admin, aktiv, zu, umschalten, suche, neueSeite, oeffneFlyin, neuerBereich, gewaehlt,
}: {
  bereiche: BereichMitBaum[];
  admin: boolean;
  aktiv: string | null;
  zu: ReadonlySet<string>;
  umschalten: (bereichId: string) => void;
  suche: () => void;
  neueSeite: (bereich: BereichMitBaum) => void;
  oeffneFlyin: (bereichId: string, reiter: FlyinReiter) => void;
  neuerBereich: () => void;
  gewaehlt: () => void;
}) {
  const kuerzel = usePalettenKuerzel();
  return (
    <div className={s.leisteInnen}>
      <button type="button" className={s.suchknopf} onClick={suche} data-testid="wiki-suche">
        <Icons8Ikone name="search" groesse={16} />
        <span>Suchen</span>
        <kbd className={s.kbd}>{kuerzel}</kbd>
      </button>
      <nav className={s.bereiche} aria-label="Bereiche">
        {bereiche.map((b) => {
          const offen = !zu.has(b.id) || b.baum.some((k) => enthaelt(k, aktiv));
          const menue: MenuProps["items"] = [
            ...(b.darfSchreiben ? [{ key: "neu", label: "Neue Seite", icon: <Icons8Ikone name="plus" groesse={16} />, onClick: () => neueSeite(b) }] : []),
            ...(admin
              ? [
                  { key: "link", label: "Freigabelink", icon: <Icons8Ikone name="link" groesse={16} />, onClick: () => oeffneFlyin(b.id, "link") },
                  { key: "zugriff", label: "Zugriff", icon: <Icons8Ikone name="lock" groesse={16} />, onClick: () => oeffneFlyin(b.id, "zugriff") },
                ]
              : []),
          ];
          return (
            <section key={b.id} data-testid="wiki-bereich" data-bereich={b.slug}>
              <div className={s.bereichKopf}>
                <button type="button" className={s.bereichName} aria-expanded={offen} onClick={() => umschalten(b.id)}>
                  <span className={`${s.pfeil} ${offen ? s.pfeilAuf : ""}`} aria-hidden />
                  <span>{b.name}</span>
                  {b.freigabeAktiv && (
                    <Tooltip title="Freigabelink aktiv">
                      <span className={s.punktLink} role="img" aria-label="Freigabelink aktiv" data-testid="wiki-freigabe-aktiv">
                        <Icons8Ikone name="link" groesse={13} />
                      </span>
                    </Tooltip>
                  )}
                </button>
                {menue.length > 0 && (
                  <span className={s.bereichMehr}>
                    <Dropdown trigger={["click"]} menu={{ items: menue }}>
                      <Button type="text" aria-label={`${b.name}: mehr`} icon={<Icons8Ikone name="more" groesse={18} />} />
                    </Dropdown>
                  </span>
                )}
              </div>
              <div className={`${s.klapp} ${offen ? s.klappAuf : ""}`}>
                <div>
                  {b.baum.length === 0 ? (
                    <div className={s.baumLeer}>Keine Seiten</div>
                  ) : (
                    <Baum knoten={b.baum} bereich={b} aktiv={aktiv} tiefe={0} gewaehlt={gewaehlt} />
                  )}
                </div>
              </div>
            </section>
          );
        })}
        {admin && (
          <div>
            <Button type="text" icon={<Icons8Ikone name="plus" groesse={16} />} onClick={neuerBereich}>
              Bereich anlegen
            </Button>
          </div>
        )}
      </nav>
    </div>
  );
}
