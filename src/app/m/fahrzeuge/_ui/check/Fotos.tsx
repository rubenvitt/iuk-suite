"use client";

import { useEffect, useMemo } from "react";
import { Button } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { MAX_FOTOS_JE_MANGEL } from "../../_lib/technik/grenzen";
import s from "./check.module.css";

const KANTE_CLIENT = 1600;

/**
 * Verkleinert ein Telefonbild vor dem Hochladen (Vorbild `lagerbuch/_ui/MangelFormular.tsx#verkleinere`). Kann der
 * Browser es nicht lesen, geht das Original hoch; der Server rechnet jedes Bild ohnehin neu.
 */
export async function verkleinere(datei: File): Promise<Blob> {
  try {
    const bild = await createImageBitmap(datei, { imageOrientation: "from-image" });
    const faktor = Math.min(1, KANTE_CLIENT / Math.max(bild.width, bild.height));
    const leinwand = document.createElement("canvas");
    leinwand.width = Math.round(bild.width * faktor);
    leinwand.height = Math.round(bild.height * faktor);
    leinwand.getContext("2d")?.drawImage(bild, 0, 0, leinwand.width, leinwand.height);
    bild.close();
    const blob = await new Promise<Blob | null>((fertig) => leinwand.toBlob(fertig, "image/jpeg", 0.82));
    return blob ?? datei;
  } catch {
    return datei;
  }
}

function Vorschau({ datei, weg }: { datei: File; weg: () => void }) {
  const url = useMemo(() => URL.createObjectURL(datei), [datei]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className={s.fotoKachel}>
      {/* eslint-disable-next-line @next/next/no-img-element -- lokale Vorschau aus einer Blob-Adresse */}
      <img src={url} alt="Foto zum Mangel" className={s.foto} />
      <Button className={s.fotoWeg} shape="circle" aria-label="Foto entfernen" onClick={weg} icon={<Icons8Ikone name="close" groesse={16} />} />
    </div>
  );
}

/** Bis zu drei Fotos: aufnehmen (Kamera) oder wählen (Galerie), mit Vorschau und Entfernen. */
export function FotoWahl({ dateien, setDateien, name }: { dateien: File[]; setDateien: (d: File[]) => void; name: string }) {
  const dazu = (liste: FileList | null) => {
    if (!liste) return;
    setDateien([...dateien, ...Array.from(liste)].slice(0, MAX_FOTOS_JE_MANGEL));
  };
  return (
    <div className={s.fotos} data-rolle="fotos">
      {dateien.map((d, i) => <Vorschau key={`${d.name}-${d.size}-${i}`} datei={d} weg={() => setDateien(dateien.filter((_, j) => j !== i))} />)}
      {dateien.length < MAX_FOTOS_JE_MANGEL && (
        <>
          <label className={s.fotoknopf}>
            <Icons8Ikone name="image" groesse={20} /> Foto aufnehmen
            <input type="file" name={`${name}-kamera`} accept="image/*" capture="environment" onChange={(e) => { dazu(e.target.files); e.target.value = ""; }} />
          </label>
          <label className={s.fotoknopf}>
            <Icons8Ikone name="image" groesse={20} /> Foto wählen
            <input type="file" name={`${name}-galerie`} accept="image/*" multiple onChange={(e) => { dazu(e.target.files); e.target.value = ""; }} />
          </label>
        </>
      )}
    </div>
  );
}
