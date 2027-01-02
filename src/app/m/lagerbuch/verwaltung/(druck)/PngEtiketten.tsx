"use client";

import { useEffect, useState } from "react";
import { Alert, Button } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { dateiname, etikettPng, gibAus, type Etikett } from "./etikettPng";

type Bild = { datei: File; url: string };

/** Auswahl, Vorschau und Ausgabe der PNG-Etiketten (Orte und Fächer). Die Vorschau IST die Datei. */
export function PngEtiketten({ etiketten, hinweis }: { etiketten: (Etikett & { id: string })[]; hinweis: string }) {
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [bilder, setBilder] = useState<ReadonlyMap<string, Bild>>(new Map());
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let weg = false;
    const urls: string[] = [];
    void (async () => {
      const neu = new Map<string, Bild>();
      for (const e of etiketten) {
        const datei = new File([await etikettPng(e)], dateiname(e), { type: "image/png" });
        if (weg) return;
        const url = URL.createObjectURL(datei);
        urls.push(url);
        neu.set(e.id, { datei, url });
      }
      setBilder(neu);
    })().catch((grund: unknown) => {
      console.error("[lagerbuch] Etiketten zeichnen:", grund);
      if (!weg) setFehler(true);
    });
    return () => { weg = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [etiketten]);

  const gewaehlt = etiketten.filter((e) => !abgewaehlt.has(e.id));
  const umschalten = (id: string) => setAbgewaehlt((alt) => {
    const neu = new Set(alt);
    if (!neu.delete(id)) neu.add(id);
    return neu;
  });

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.sm, marginBottom: SPACE.sm }}>
        <Button onClick={() => setAbgewaehlt(new Set())}>Alle</Button>
        <Button onClick={() => setAbgewaehlt(new Set(etiketten.map((e) => e.id)))}>Keine</Button>
        <Button
          type="primary"
          disabled={gewaehlt.length === 0 || bilder.size === 0}
          onClick={() => void gibAus(gewaehlt.map((e) => bilder.get(e.id)!.datei))}
        >
          Als PNG speichern ({gewaehlt.length})
        </Button>
      </div>
      <p data-testid="lb-png-hinweis" style={{ marginTop: 0 }}>{hinweis}</p>
      {fehler && <Alert type="error" showIcon={false} title="Die Etiketten konnten nicht gezeichnet werden. Lade die Seite neu." />}
      <div style={{ display: "flex", flexWrap: "wrap", gap: SPACE.md }}>
        {etiketten.map((e) => (
          <label key={e.id} data-etikett={e.id} style={{ display: "grid", gap: SPACE.xs, width: 232, cursor: "pointer", opacity: abgewaehlt.has(e.id) ? 0.35 : 1 }}>
            <span style={{ display: "flex", gap: SPACE.xs, alignItems: "center", minWidth: 0, overflowWrap: "anywhere" }}>
              <input type="checkbox" checked={!abgewaehlt.has(e.id)} onChange={() => umschalten(e.id)} aria-label={`${e.name} auswählen`} />
              {e.name}
            </span>
            {bilder.has(e.id) && (
              // eslint-disable-next-line @next/next/no-img-element -- im Browser gezeichnet, es gibt keine Adresse
              <img src={bilder.get(e.id)!.url} alt="" style={{ width: "100%", height: "auto", border: "1px solid var(--iuk-linie)" }} />
            )}
          </label>
        ))}
      </div>
    </>
  );
}
