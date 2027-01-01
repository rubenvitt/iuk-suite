"use client";

import { useState, type ReactNode } from "react";
import { trifft } from "../../../_lib/suche";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import s from "../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Leiste, Nichts, Taten, Wahlen, Zeile } from "../../../_ui/fachblatt/Liste";
import { LinkKnopf } from "../../../_ui/LinkKnopf";
import { Pillen } from "../../../_ui/Pillen";
import { Suchfeld } from "../../../_ui/Suchfeld";
import { MessungForm } from "../sauerstoff/[id]/MessungForm";

/**
 * IDA-538 — DIE EINE LISTE FÜR GERÄTE, SAUERSTOFF UND BLUTZUCKER. Was ansteht, steht oben; „Ohne
 * Fach" ist eine eigene Ansicht, weil genau diese Dinge im Check lose neben den Fächern stehen.
 */
export type DingZeile = {
  id: string;
  name: string;
  nummer: string | null;
  /** IDA-541: nur Geräte und BZ-Geräte. */
  hiorgId?: string | null;
  wo: string;
  imLager: boolean;
  ohneFach: boolean;
  aktiv: boolean;
  faellig: boolean;
  rot: boolean;
  /** Kleiner steht weiter oben. */
  rang: number;
  termin: string | null;
  zuletzt?: string | null;
  hinweis: string | null;
  href: string;
  kontrolle?: string;
  druck?: { bar: number | null; prozent: number; wechseln: boolean; abBar: number | null };
};

type Ansicht = "alle" | "faellig" | "ohne" | "lager" | "aus";

const passt = (z: DingZeile, ansicht: Ansicht): boolean => {
  if (ansicht === "aus") return !z.aktiv;
  if (!z.aktiv) return false;
  if (ansicht === "faellig") return z.faellig;
  if (ansicht === "ohne") return z.ohneFach;
  return ansicht === "lager" ? z.imLager : true;
};

/** Zeilen von Geräten und Flaschen; eine Flasche lässt sich aus der Zeile heraus messen. */
export function DingZeilen({ zeilen }: { zeilen: DingZeile[] }) {
  const [messen, setMessen] = useState<string | null>(null);
  const flasche = zeilen.find((z) => z.id === messen);
  return (
    <>
      {zeilen.map((z) => (
        <Zeile
          key={z.id} id={z.id} name={z.name} neben={[z.wo, z.nummer, z.hiorgId && `HiOrg-ID ${z.hiorgId}`].filter(Boolean).join(", ")} offen={z.hinweis} href={z.href}
          wert={z.termin} rot={z.rot} klein={z.zuletzt ?? undefined}
        >
          {z.druck ? (
            <button
              type="button" className={s.druck} data-rot={z.druck.wechseln || undefined} onClick={() => setMessen(z.id)}
              aria-label={z.druck.bar === null ? `${z.name}: Messung eintragen` : `${z.name}: ${z.druck.bar} bar${z.druck.wechseln ? ", wechseln" : ""}. Messung eintragen`}
            >
              <span className={s.balken} data-rot={z.druck.wechseln || undefined}><span style={{ inlineSize: `${Math.min(100, z.druck.prozent)}%` }} /></span>
              <strong>{z.druck.bar === null ? "messen" : `${z.druck.bar} bar`}</strong>
            </button>
          ) : null}
          {z.kontrolle && z.aktiv ? <LinkKnopf href={z.kontrolle}>Kontrolle</LinkKnopf> : null}
        </Zeile>
      ))}
      {flasche ? (
        <Blatt titel={flasche.name} onZu={() => setMessen(null)}>
          <MessungForm flascheId={flasche.id} onFertig={() => setMessen(null)} />
        </Blatt>
      ) : null}
    </>
  );
}

export function DingListe({ zeilen, art, scannen, neu }: {
  zeilen: DingZeile[]; art: "geraete" | "sauerstoff" | "bz"; scannen?: string; neu: ReactNode;
}) {
  const [ansicht, setAnsicht] = useState<Ansicht>("alle");
  const [suche, setSuche] = useState("");
  const zahl = (a: Ansicht) => zeilen.filter((z) => passt(z, a)).length;
  const sichtbar = zeilen
    .filter((z) => passt(z, ansicht) && trifft(`${z.name} ${z.nummer ?? ""} ${z.hiorgId ?? ""} ${z.wo} ${z.hinweis ?? ""}`, suche))
    .sort((a, b) => Number(b.faellig) - Number(a.faellig) || Number(b.rot) - Number(a.rot) || a.rang - b.rang || a.name.localeCompare(b.name, "de"));
  return (
    <>
      <Wahlen>
        <Pillen<Ansicht>
          name="Ansicht" wert={ansicht} onWert={setAnsicht}
          werte={[
            { wert: "alle", text: "Alle", zahl: zahl("alle") },
            { wert: "faellig", text: art === "sauerstoff" ? "Wechseln" : "Fällig", zahl: zahl("faellig") },
            { wert: "ohne", text: "Ohne Fach", zahl: zahl("ohne") },
            ...(art === "sauerstoff" ? [{ wert: "lager" as const, text: "Im Lager", zahl: zahl("lager") }] : []),
            { wert: "aus", text: "Außer Dienst", zahl: zahl("aus") },
          ]}
        />
      </Wahlen>
      <Leiste>
        <Suchfeld wert={suche} onWert={setSuche} platzhalter="Name, Nummer oder Ort" breite={400} />
        <Taten>
          {scannen ? <LinkKnopf href={scannen}>Scannen</LinkKnopf> : null}
          {neu}
        </Taten>
      </Leiste>
      {sichtbar.length === 0 ? <Nichts>{suche ? "Kein Treffer" : "Nichts"}</Nichts> : (
        <Gruppe>
          <DingZeilen zeilen={sichtbar} />
        </Gruppe>
      )}
    </>
  );
}
