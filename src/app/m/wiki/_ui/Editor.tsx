"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Input, Popconfirm, Segmented, Tooltip } from "antd";
import { ladeEntwurf, loescheEntwurf, speichereEntwurf } from "@/core/entwurf/ablage";
import { Icons8Ikone, type Icons8Name } from "@/core/ikonen/Icons8Ikone";
import { usePalettenKuerzel } from "@/core/shell/Befehlspalette";
import { seiteAendernAction, seiteAnlegenAction } from "../_actions/wiki";
import { DATEI_MAX_BYTES } from "../_lib/dateiGrenzen";
import { INHALT_MAX, NOTIZ_MAX, TITEL_MAX } from "../_lib/eingabe";
import { MarkdownInhalt } from "../_lib/markdown/react";
import { bereichPfad, seitePfad } from "../_lib/pfade";
import type { DateiDTO } from "../_lib/typen";
import s from "./wiki.module.css";

type Modus = "schreiben" | "beides" | "vorschau";

interface Werkzeug {
  ikone: Icons8Name;
  label: string;
  vor: string;
  nach?: string;
  /** Am Zeilenanfang einfügen. */
  zeile?: boolean;
}

export const WERKZEUGE: readonly Werkzeug[] = [
  { ikone: "heading", label: "Überschrift", vor: "## ", zeile: true },
  { ikone: "text", label: "Fett", vor: "**", nach: "**" },
  { ikone: "list", label: "Liste", vor: "- ", zeile: true },
  { ikone: "checklist", label: "Aufgaben", vor: "- [ ] ", zeile: true },
  { ikone: "link", label: "Link", vor: "[", nach: "](https://)" },
  { ikone: "table", label: "Tabelle", vor: "\n| Spalte | Spalte |\n| --- | --- |\n|  |  |\n", zeile: true },
  { ikone: "info", label: "Hinweis", vor: "> [!hinweis] ", zeile: true },
];

/** Setzt ein Werkzeug um die Auswahl `[a, b)` und gibt den neuen Text samt Schreibmarke zurück. */
export function einfuegen(text: string, a: number, b: number, w: Pick<Werkzeug, "vor" | "nach" | "zeile">): { text: string; marke: number } {
  const vor = w.zeile && a > 0 && text[a - 1] !== "\n" ? `\n${w.vor}` : w.vor;
  return { text: text.slice(0, a) + vor + text.slice(a, b) + (w.nach ?? "") + text.slice(b), marke: a + vor.length + (b - a) };
}

/** Der Markdown-Schnipsel für eine hochgeladene Datei: Bild eingebettet, PDF als Link. */
export function dateiSchnipsel(d: Pick<DateiDTO, "art" | "name" | "pfad">): string {
  const name = d.name.replace(/[[\]]/g, "");
  return d.art === "bild" ? `![${name}](${d.pfad})` : `[${name}](${d.pfad})`;
}

interface Stand {
  titel: string;
  text: string;
  /** Die Fassung, auf der der Entwurf beruht (0 = neue Seite). */
  basis: number;
}

export interface EditorProps {
  bereich: { id: string; name: string; slug: string };
  /** Fehlt bei einer neuen Seite. */
  seite?: { id: string; titel: string; slug: string; inhalt: string; revision: number };
  eltern?: { id: string; titel: string } | null;
}

function uhrzeit(): string {
  return new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

/**
 * DER EDITOR (Entwurf „Bearbeiten"): Titel, Werkzeugleiste, Markdown mit Vorschau (Schreiben / Beides / Vorschau),
 * Änderungsnotiz, Verwerfen und Speichern (auch ⌘S/Strg+S). Jede Eingabe wird nach kurzer Pause auf dem Gerät
 * gesichert (`core/entwurf`) und beim nächsten Öffnen wiederhergestellt; gelöscht wird der Entwurf erst, wenn der
 * Server gespeichert hat. Speichern geht nur auf der Fassung, die gelesen wurde — ist die Seite inzwischen weiter,
 * kommt die Meldung, und der Entwurf bleibt.
 *
 * Bilder und PDFs (an einer bestehenden Seite) gehen über die Route `/seiten/<id>/dateien` hoch und landen als
 * Markdown an der Schreibmarke; auch per Einfügen aus der Zwischenablage.
 */
export function Editor({ bereich, seite, eltern }: EditorProps) {
  const router = useRouter();
  const { message } = App.useApp();
  const kuerzel = usePalettenKuerzel().replace("K", "S");
  const schluessel = seite ? `wiki:seite:${seite.id}` : `wiki:neu:${bereich.id}:${eltern?.id ?? "oben"}`;
  const anfang: Stand = { titel: seite?.titel ?? "", text: seite?.inhalt ?? "", basis: seite?.revision ?? 0 };

  const [titel, setTitel] = useState(anfang.titel);
  const [text, setText] = useState(anfang.text);
  const [notiz, setNotiz] = useState("");
  const [modus, setModus] = useState<Modus>("beides");
  const [gesichert, setGesichert] = useState<string | null>(null);
  const [wiederhergestellt, setWiederhergestellt] = useState<{ veraltet: boolean } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, starte] = useTransition();
  const [laedtHoch, setLaedtHoch] = useState(false);
  const feld = useRef<HTMLTextAreaElement>(null);
  const datei = useRef<HTMLInputElement>(null);
  const geladen = useRef(false);

  const geaendert = titel !== anfang.titel || text !== anfang.text;

  // Ein Entwurf vom Gerät kommt einmal beim Öffnen zurück (Effekt, weil `localStorage` erst im Browser da ist).
  useEffect(() => {
    if (geladen.current) return;
    geladen.current = true;
    const e = ladeEntwurf<Stand>(schluessel);
    if (!e || (e.stand.titel === anfang.titel && e.stand.text === anfang.text)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Speicher außerhalb von React, einmal je Aufbau (wie `core/entwurf/useEntwurf`)
    setTitel(e.stand.titel);
    setText(e.stand.text);
    setWiederhergestellt({ veraltet: e.stand.basis !== anfang.basis });
  }, [schluessel, anfang.titel, anfang.text, anfang.basis]);

  // Nach einer Pause auf dem Gerät sichern; ohne Änderung gibt es nichts zu sichern.
  useEffect(() => {
    if (!geladen.current) return;
    if (!geaendert) {
      loescheEntwurf(schluessel);
      return;
    }
    const t = setTimeout(() => {
      speichereEntwurf<Stand>(schluessel, { stand: { titel, text, basis: anfang.basis }, geaendert: Date.now(), pfad: location.pathname, sendung: null });
      setGesichert(uhrzeit());
    }, 700);
    return () => clearTimeout(t);
  }, [titel, text, geaendert, schluessel, anfang.basis]);

  function speichern() {
    if (laeuft) return;
    if (!titel.trim()) {
      setFehler("Bitte einen Titel eingeben.");
      document.getElementById("wiki-titel")?.focus();
      return;
    }
    setFehler(null);
    starte(async () => {
      const r = seite
        ? await seiteAendernAction(seite.id, { revision: seite.revision, titel, inhalt: text, notiz })
        : await seiteAnlegenAction({ bereichId: bereich.id, elternId: eltern?.id ?? null, titel, inhalt: text, notiz });
      if (!r.ok) {
        setFehler(r.felder ? Object.values(r.felder)[0] ?? r.fehler : r.fehler);
        return;
      }
      loescheEntwurf(schluessel);
      message.success("Gespeichert");
      router.push(r.wert.pfad);
    });
  }

  // ⌘S/Strg+S speichert, solange der Editor offen ist.
  const speichernRef = useRef(speichern);
  useEffect(() => {
    speichernRef.current = speichern;
  });
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        speichernRef.current();
      }
    };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  }, []);

  function setzeEin(w: Pick<Werkzeug, "vor" | "nach" | "zeile">) {
    const el = feld.current;
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? text.length;
    const neu = einfuegen(text, a, b, w);
    setText(neu.text);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = neu.marke;
    });
  }

  async function hochladen(dateien: File[]) {
    if (!seite || dateien.length === 0) return;
    setLaedtHoch(true);
    try {
      for (const f of dateien) {
        if (f.size > DATEI_MAX_BYTES) {
          message.error(`„${f.name}“ ist zu groß (höchstens 8 MB).`);
          continue;
        }
        const form = new FormData();
        form.append("datei", f, f.name);
        const antwort = await fetch(`/seiten/${seite.id}/dateien`, { method: "POST", body: form });
        const r = (await antwort.json().catch(() => null)) as { ok: boolean; datei?: DateiDTO; fehler?: string } | null;
        if (!antwort.ok || !r?.ok || !r.datei) {
          message.error(r?.fehler ?? "Hochladen ging nicht. Bitte noch einmal.");
          continue;
        }
        setzeEin({ vor: `${dateiSchnipsel(r.datei)}\n`, zeile: true });
      }
    } catch {
      message.error("Hochladen ging nicht. Bitte noch einmal.");
    } finally {
      setLaedtHoch(false);
    }
  }

  const zurueck = seite ? seitePfad(bereich.slug, seite.slug) : bereichPfad(bereich.slug);
  const status = fehler
    ? null
    : wiederhergestellt && geaendert
      ? { punkt: wiederhergestellt.veraltet ? s.punktWarn : s.punktOk, text: wiederhergestellt.veraltet ? "Entwurf vom Gerät — die Seite wurde inzwischen geändert" : "Entwurf vom Gerät" }
      : geaendert
        ? gesichert
          ? { punkt: s.punktOk, text: `Auf dem Gerät gesichert, ${gesichert}` }
          : { punkt: "", text: "Ungespeichert" }
        : { punkt: "", text: "Keine Änderung" };

  return (
    <div className={`${s.bearbeiten} ${s.einblenden}`} data-testid="wiki-editor">
      <nav className={s.pfad} aria-label="Pfad">
        <Link href={bereichPfad(bereich.slug)} className={s.pfadLink}>{bereich.name}</Link>
        {eltern && (<><span className={s.trenn} aria-hidden>/</span><span>{eltern.titel}</span></>)}
        <span className={s.trenn} aria-hidden>/</span>
        <span>{seite ? "Bearbeiten" : "Neue Seite"}</span>
      </nav>
      <input
        id="wiki-titel"
        className={s.titelFeld}
        value={titel}
        maxLength={TITEL_MAX}
        onChange={(e) => {
          setTitel(e.target.value);
          setFehler(null);
        }}
        aria-label="Titel"
        aria-invalid={fehler === "Bitte einen Titel eingeben." || undefined}
        placeholder="Titel"
        autoFocus={!seite}
      />
      <div className={s.werkzeugleiste}>
        <div className={s.werkzeuge} role="toolbar" aria-label="Formatieren">
          {WERKZEUGE.map((w) => (
            <Tooltip key={w.label} title={w.label}>
              <Button type="text" aria-label={w.label} icon={<Icons8Ikone name={w.ikone} groesse={17} />} onClick={() => setzeEin(w)} />
            </Tooltip>
          ))}
          {seite ? (
            <Tooltip title="Bild oder PDF hochladen">
              <Button
                type="text"
                aria-label="Bild oder PDF hochladen"
                loading={laedtHoch}
                icon={<Icons8Ikone name="image" groesse={17} />}
                onClick={() => datei.current?.click()}
              />
            </Tooltip>
          ) : (
            <Tooltip title="Bild">
              <Button type="text" aria-label="Bild" icon={<Icons8Ikone name="image" groesse={17} />} onClick={() => setzeEin({ vor: "![Bild](", nach: ")" })} />
            </Tooltip>
          )}
          <input
            ref={datei}
            type="file"
            className={s.dateiEingang}
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
            multiple
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const liste = Array.from(e.target.files ?? []);
              e.target.value = "";
              void hochladen(liste);
            }}
          />
        </div>
        <Segmented
          value={modus}
          onChange={(v) => setModus(v as Modus)}
          options={[
            { value: "schreiben", label: "Schreiben" },
            { value: "beides", label: "Beides" },
            { value: "vorschau", label: "Vorschau" },
          ]}
        />
      </div>
      <div className={`${s.editor} ${modus === "beides" ? s.editorBeides : modus === "vorschau" ? s.editorVorschau : ""}`}>
        {modus !== "vorschau" && (
          <textarea
            ref={feld}
            id="wiki-inhalt"
            className={s.quelltext}
            value={text}
            maxLength={INHALT_MAX}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const bilder = Array.from(e.clipboardData.files ?? []);
              if (!seite || bilder.length === 0) return;
              e.preventDefault();
              void hochladen(bilder);
            }}
            spellCheck
            aria-label="Inhalt"
          />
        )}
        {modus !== "schreiben" && (
          <div className={s.vorschau} aria-label="Vorschau">
            <h1 className={s.vorschauTitel}>{titel || "Ohne Titel"}</h1>
            <MarkdownInhalt text={text} />
          </div>
        )}
      </div>
      {fehler && <div className={s.fehlerzeile} role="alert">{fehler}</div>}
      <div className={s.speicherleiste}>
        {status && (
          <span className={s.status} role="status">
            <span className={`${s.punkt} ${status.punkt}`} aria-hidden />
            {status.text}
          </span>
        )}
        {!status && <span className={s.status} />}
        <div className={s.notizFeld}>
          <Input
            id="wiki-notiz"
            value={notiz}
            maxLength={NOTIZ_MAX}
            onChange={(e) => setNotiz(e.target.value)}
            placeholder="Was hat sich geändert?"
            aria-label="Änderungsnotiz"
          />
        </div>
        {geaendert ? (
          <Popconfirm
            title="Änderungen verwerfen?"
            description="Auch der Entwurf auf diesem Gerät ist danach weg."
            okText="Verwerfen"
            cancelText="Abbrechen"
            onConfirm={() => {
              loescheEntwurf(schluessel);
              router.push(zurueck);
            }}
          >
            <Button>Verwerfen</Button>
          </Popconfirm>
        ) : (
          <Button onClick={() => router.push(zurueck)}>Verwerfen</Button>
        )}
        <Button type="primary" loading={laeuft} onClick={speichern} data-testid="wiki-speichern">
          Speichern <kbd className={s.kbdHell}>{kuerzel}</kbd>
        </Button>
      </div>
    </div>
  );
}
