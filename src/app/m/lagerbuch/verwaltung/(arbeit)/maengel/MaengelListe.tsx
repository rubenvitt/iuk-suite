"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Image, Input } from "antd";
import { mangelErledigen, mangelWiederOeffnen } from "../../../_actions/maengel";
import { VERMERK_MAX } from "../../../_lib/maengel/meldung";
import { mangelFotoPfad, verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { Blatt } from "../../../_ui/fachblatt/Blatt";
import s from "../../../_ui/fachblatt/fachblatt.module.css";
import { Gruppe, Nichts, Stueckweise, Zeile } from "../../../_ui/fachblatt/Liste";
import { useTat, type Tat } from "../../../_ui/useTat";

export interface MangelKarte {
  id: string;
  ort: string;
  ortAktiv: boolean;
  punkte: string[];
  beschreibung: string | null;
  melderName: string | null;
  fotos: number;
  gemeldet: string;
  erledigt: string | null;
  erledigtVermerk: string | null;
  geraet: { id: string; name: string } | null;
  ausCheck: boolean;
}

const titel = (m: MangelKarte) => [m.geraet?.name, m.punkte.join(", ")].filter(Boolean).join(": ") || m.beschreibung || "Mangel";

/** Mängel als Zeilen; ein Tipp öffnet alles dazu. */
export function MaengelZeilen({ zeilen, tat }: { zeilen: MangelKarte[]; tat: Tat }) {
  const [id, setId] = useState<string | null>(null);
  const [vermerk, setVermerk] = useState("");
  const m = zeilen.find((x) => x.id === id);
  return (
    <>
      <Stueckweise zeilen={zeilen}>
        {(x) => (
          <Zeile
            key={x.id} id={x.id} name={titel(x)} onOeffnen={() => { setId(x.id); setVermerk(""); }}
            neben={[x.ort, x.ortAktiv ? null : "außer Dienst", titel(x) === x.beschreibung ? null : x.beschreibung].filter(Boolean).join(", ")}
            wert={x.erledigt ?? x.gemeldet} klein={x.erledigtVermerk || (x.fotos === 0 ? undefined : x.fotos === 1 ? "1 Foto" : `${x.fotos} Fotos`)}
          />
        )}
      </Stueckweise>
      {m ? (
        <Blatt titel={titel(m)} onZu={() => setId(null)}>
          {m.beschreibung && m.beschreibung !== titel(m) ? <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{m.beschreibung}</p> : null}
          {m.fotos === 0 ? null : (
            <Image.PreviewGroup>
              <div className={s.taten}>
                {Array.from({ length: m.fotos }, (_, n) => (
                  <Image
                    key={n} src={mangelFotoPfad(m.id, n)} alt={`Foto ${n + 1} zum Mangel an ${m.ort}`} width={120} height={120}
                    style={{ objectFit: "cover", borderRadius: 8 }}
                  />
                ))}
              </div>
            </Image.PreviewGroup>
          )}
          <div className={s.liste}>
            <Zeile name="Wo" wert={m.ort} />
            {m.geraet ? (
              <Zeile name="Gerät" wert={<Link href={verwaltungDetailPfad("geraete", m.geraet.id)} data-rolle="mangel-geraet">{m.geraet.name}</Link>} />
            ) : null}
            <Zeile name="Gemeldet" wert={m.gemeldet} klein={[m.ausCheck ? "beim Check" : null, m.melderName].filter(Boolean).join(", ") || undefined} />
            {m.erledigt ? <Zeile name="Erledigt" wert={m.erledigt} klein={m.erledigtVermerk ?? undefined} /> : null}
          </div>
          {m.erledigt ? (
            <Button disabled={tat.laeuft} onClick={() => { tat.tue(() => mangelWiederOeffnen({ id: m.id }), "Wieder offen"); setId(null); }}>Wieder öffnen</Button>
          ) : (
            <form
              style={{ display: "grid", gap: 16 }}
              onSubmit={(e) => {
                e.preventDefault();
                tat.tue(() => mangelErledigen({ id: m.id, vermerk }), "Mangel erledigt", () => () => mangelWiederOeffnen({ id: m.id }));
                setId(null);
              }}
            >
              <label style={{ display: "grid", gap: 8 }}>
                Vermerk
                <Input.TextArea
                  value={vermerk} maxLength={VERMERK_MAX} autoSize={{ minRows: 2, maxRows: 6 }} placeholder="Glühbirne getauscht"
                  onChange={(e) => setVermerk(e.target.value)}
                />
              </label>
              <Button type="primary" htmlType="submit" disabled={tat.laeuft}>Erledigt</Button>
            </form>
          )}
        </Blatt>
      ) : null}
    </>
  );
}

export function MaengelListe({ offen, erledigt }: { offen: MangelKarte[]; erledigt: MangelKarte[] }) {
  const tat = useTat();
  return (
    <>
      <div data-rolle="maengel-offen">
        {offen.length === 0 ? <Nichts>Kein offener Mangel</Nichts> : <Gruppe titel="Offen"><MaengelZeilen zeilen={offen} tat={tat} /></Gruppe>}
      </div>
      {erledigt.length === 0 ? null : (
        <div data-rolle="maengel-erledigt"><Gruppe titel="Erledigt"><MaengelZeilen zeilen={erledigt} tat={tat} /></Gruppe></div>
      )}
      {tat.leiste}
    </>
  );
}
