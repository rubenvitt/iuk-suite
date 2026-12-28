"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button, Drawer } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { istPalettenKuerzel } from "@/core/shell/befehle";
import { flyinBreite } from "@/core/theme/flyin";
import { neuPfad } from "../_lib/appPfade";
import { flach, slugsAusPfad } from "../_lib/baum";
import type { RahmenDaten } from "../_lib/rahmen";
import { BereichDialog } from "./BereichDialog";
import { BereichFlyin } from "./BereichFlyin";
import { Kontext, type FlyinReiter, type WikiKontext } from "./kontext";
import { Palette } from "./Palette";
import { Seitenleiste } from "./Seitenleiste";
import s from "./wiki.module.css";

/**
 * DER RAHMEN DES WIKIS (Entwurf „Wiki"): eigene Seitenleiste mit Bereichen und Seitenbaum neben dem Inhalt, im
 * schmalen Rahmen als Schublade hinter „Seiten"; dazu die Suchpalette und das Bereich-Flyin für alle Seiten.
 *
 * ⌘K/STRG+K ÖFFNET HIER DIE SUCHE DES WIKIS, NICHT DIE BEFEHLSPALETTE DER SUITE. Der Hörer sitzt in der
 * Capture-Phase am Fenster und hält das Ereignis an, bevor es bei der Befehlspalette (Bubble-Phase am Fenster)
 * ankommt. Die Suite-Palette bleibt über ihren Knopf im Menü erreichbar.
 */
export function WikiRahmen({ daten, children }: { daten: RahmenDaten; children: ReactNode }) {
  const pfad = usePathname();
  const router = useRouter();
  const [palette, setPalette] = useState(false);
  const [nav, setNav] = useState(false);
  const [zu, setZu] = useState<ReadonlySet<string>>(new Set());
  const [flyin, setFlyin] = useState<{ id: string; reiter: FlyinReiter } | null>(null);
  const [neuerBereich, setNeuerBereich] = useState(false);

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (!istPalettenKuerzel(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPalette(true);
    };
    window.addEventListener("keydown", taste, { capture: true });
    return () => window.removeEventListener("keydown", taste, { capture: true });
  }, []);

  const slugs = slugsAusPfad(pfad ?? "/");
  const aktiverBereich = daten.bereiche.find((b) => b.slug === slugs.bereich) ?? null;
  const aktiv = aktiverBereich && slugs.seite ? flach(aktiverBereich.baum).find((e) => e.knoten.slug === slugs.seite)?.knoten.id ?? null : null;

  const kontext = useMemo<WikiKontext>(() => ({
    daten,
    oeffnePalette: () => setPalette(true),
    oeffneFlyin: (id, reiter = "link") => setFlyin({ id, reiter }),
    neuerBereich: () => setNeuerBereich(true),
  }), [daten]);

  const flyinBereich = flyin ? daten.verwaltung.find((b) => b.id === flyin.id) : undefined;

  const leiste = (
    <Seitenleiste
      bereiche={daten.bereiche}
      admin={daten.admin}
      aktiv={aktiv}
      zu={zu}
      umschalten={(id) => setZu((alt) => {
        const neu = new Set(alt);
        if (neu.has(id)) neu.delete(id);
        else neu.add(id);
        return neu;
      })}
      suche={() => {
        setNav(false);
        setPalette(true);
      }}
      neueSeite={(b) => {
        setNav(false);
        router.push(neuPfad(b.slug));
      }}
      oeffneFlyin={(id, reiter) => {
        setNav(false);
        setFlyin({ id, reiter });
      }}
      neuerBereich={() => {
        setNav(false);
        setNeuerBereich(true);
      }}
      gewaehlt={() => setNav(false)}
    />
  );

  return (
    <Kontext.Provider value={kontext}>
      <div className={`${s.farben} ${s.wiki}`}>
        <div className={s.raster}>
          <aside className={s.leiste} aria-label="Wiki">{leiste}</aside>
          <div className={s.inhalt}>
            <div className={s.mobilKopf}>
              <Button type="text" aria-label="Seiten" icon={<Icons8Ikone name="menu" groesse={18} />} onClick={() => setNav(true)} data-testid="wiki-seiten-knopf" />
              <span className={s.mobilTitel}>{aktiverBereich?.name ?? "Wiki"}</span>
              <Button type="text" aria-label="Suchen" icon={<Icons8Ikone name="search" groesse={18} />} onClick={() => setPalette(true)} />
            </div>
            {children}
          </div>
        </div>
      </div>
      <Drawer
        open={nav}
        onClose={() => setNav(false)}
        placement="left"
        size={flyinBreite(320)}
        title="Wiki"
        rootClassName={s.farben}
        autoFocus={false}
        focusable={{ focusTriggerAfterClose: false }}
      >
        {leiste}
      </Drawer>
      <Palette offen={palette} zu={() => setPalette(false)} bereiche={daten.bereiche} />
      {flyin && flyinBereich && (
        <BereichFlyin
          key={flyin.id}
          bereich={flyinBereich}
          reiter={flyin.reiter}
          setzeReiter={(reiter) => setFlyin({ id: flyin.id, reiter })}
          zu={() => setFlyin(null)}
          gruppen={daten.gruppen}
        />
      )}
      {neuerBereich && <BereichDialog offen zu={() => setNeuerBereich(false)} />}
    </Kontext.Provider>
  );
}
