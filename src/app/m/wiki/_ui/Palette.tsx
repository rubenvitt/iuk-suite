"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { flyinBreite } from "@/core/theme/flyin";
import { suchenAction } from "../_actions/wiki";
import { flach } from "../_lib/baum";
import { seitePfad } from "../_lib/pfade";
import type { BereichMitBaum } from "../_lib/rahmen";
import type { AuszugTeil } from "../_lib/typen";
import s from "./wiki.module.css";

interface Treffer {
  id: string;
  titel: string;
  bereich: string;
  href: string;
  auszug: AuszugTeil[];
}

/** Titel mit dem Suchwort hervorgehoben. */
function Hervor({ text, q }: { text: string; q: string }) {
  const k = q ? text.toLocaleLowerCase("de").indexOf(q.toLocaleLowerCase("de")) : -1;
  if (k < 0) return <>{text}</>;
  return <>{text.slice(0, k)}<mark>{text.slice(k, k + q.length)}</mark>{text.slice(k + q.length)}</>;
}

/**
 * DIE SUCHPALETTE DES WIKIS (⌘K/Strg+K, Entwurf „Palette"). Ohne Eingabe die zuletzt geänderten Seiten; beim
 * Tippen sofort die Titel aus der Seitenleiste, dahinter die Volltextsuche des Servers (nur lesbare Bereiche).
 * Pfeiltasten wählen, Enter öffnet.
 */
export function Palette({ offen, zu, bereiche }: { offen: boolean; zu: () => void; bereiche: BereichMitBaum[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [c, setC] = useState(0);
  const [server, setServer] = useState<{ q: string; treffer: Treffer[] } | null>(null);
  const begriff = q.trim();

  const alle = useMemo(
    () => bereiche.flatMap((b) => flach(b.baum).map(({ knoten }) => ({ k: knoten, b }))),
    [bereiche],
  );

  useEffect(() => {
    if (!begriff) return;
    let aktuell = true;
    const t = setTimeout(async () => {
      const r = await suchenAction(begriff);
      if (!aktuell || !r.ok) return;
      setServer({
        q: begriff,
        treffer: r.wert.map((t) => ({ id: t.seiteId, titel: t.titel, bereich: t.bereichName, href: seitePfad(t.bereichSlug, t.slug), auszug: t.auszug })),
      });
    }, 160);
    return () => {
      aktuell = false;
      clearTimeout(t);
    };
  }, [begriff]);

  const treffer = useMemo<Treffer[]>(() => {
    if (!begriff) {
      return [...alle].sort((x, y) => y.k.geaendertAm - x.k.geaendertAm).slice(0, 6)
        .map(({ k, b }) => ({ id: k.id, titel: k.titel, bereich: b.name, href: seitePfad(b.slug, k.slug), auszug: [] }));
    }
    const klein = begriff.toLocaleLowerCase("de");
    const imTitel = alle.filter(({ k }) => k.titel.toLocaleLowerCase("de").includes(klein))
      .map(({ k, b }) => ({ id: k.id, titel: k.titel, bereich: b.name, href: seitePfad(b.slug, k.slug), auszug: [] as AuszugTeil[] }));
    const ausServer = server && server.q === begriff ? server.treffer : [];
    const nachId = new Map(ausServer.map((t) => [t.id, t]));
    const vorn = imTitel.map((t) => nachId.get(t.id) ?? t);
    const gesehen = new Set(vorn.map((t) => t.id));
    return [...vorn, ...ausServer.filter((t) => !gesehen.has(t.id))].slice(0, 20);
  }, [alle, begriff, server]);

  const gewaehlt = Math.min(c, Math.max(treffer.length - 1, 0));

  function nimm(t: Treffer | undefined) {
    if (!t) return;
    schliessen();
    router.push(t.href);
  }

  function schliessen() {
    setQ("");
    setC(0);
    zu();
  }

  return (
    <Modal
      open={offen}
      onCancel={schliessen}
      footer={null}
      closable={false}
      width={flyinBreite(620)}
      rootClassName={s.farben}
      styles={{ container: { padding: 0, overflow: "hidden" }, body: { padding: 0 } }}
      destroyOnHidden
    >
      <div className={s.paletteFeld}>
        <Icons8Ikone name="search" groesse={18} />
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setC(0);
          }}
          placeholder="Suchen"
          aria-label="Suchen"
          role="combobox"
          aria-expanded
          aria-controls="wiki-palette-liste"
          aria-activedescendant={treffer[gewaehlt] ? `wiki-treffer-${treffer[gewaehlt].id}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setC(Math.min(gewaehlt + 1, treffer.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setC(Math.max(gewaehlt - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              nimm(treffer[gewaehlt]);
            }
          }}
        />
        <kbd className={s.kbd}>esc</kbd>
      </div>
      <div className={s.paletteListe} role="listbox" id="wiki-palette-liste" aria-label="Treffer">
        {treffer.length === 0 && <div className={s.paletteLeer}>{begriff ? "Keine Seite gefunden" : "Noch keine Seiten"}</div>}
        {treffer.map((t, i) => (
          <button
            key={t.id}
            id={`wiki-treffer-${t.id}`}
            type="button"
            role="option"
            aria-selected={i === gewaehlt}
            className={`${s.treffer} ${i === gewaehlt ? s.trefferAn : ""}`}
            onMouseEnter={() => setC(i)}
            onClick={() => nimm(t)}
          >
            <span className={s.trefferKopf}>
              <span className={s.trefferTitel}><Hervor text={t.titel} q={begriff} /></span>
              <span className={s.trefferBereich}>{t.bereich}</span>
            </span>
            {t.auszug.length > 0 && (
              <span className={s.trefferText}>
                {t.auszug.map((teil, j) => (teil.treffer ? <mark key={j}>{teil.text}</mark> : <span key={j}>{teil.text}</span>))}
              </span>
            )}
          </button>
        ))}
      </div>
    </Modal>
  );
}
