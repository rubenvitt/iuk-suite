"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Input, Popconfirm, Segmented, Tooltip } from "antd";
import { ladeEntwurf, loescheEntwurf, speichereEntwurf } from "@/core/entwurf/ablage";
import { Icons8Ikone, type Icons8Name } from "@/core/ikonen/Icons8Ikone";
import { usePalettenKuerzel } from "@/core/shell/Befehlspalette";
import { seiteAendernAction, seiteAnlegenAction } from "../_actions/wiki";
import { DATEI_MAX_BYTES, ERLAUBTE_TYPEN } from "../_lib/dateiGrenzen";
import { INHALT_MAX, NOTIZ_MAX, TITEL_MAX } from "../_lib/eingabe";
import { MarkdownInhalt } from "../_lib/markdown/react";
import { platzhalterId, setzeDateien } from "../_lib/neueDateien";
import { bereichPfad, dateiPfad, seitePfad } from "../_lib/pfade";
import type { DateiDTO } from "../_lib/typen";
import { verweisAufloeser, verweisSchnipsel, type Verweisziel } from "../_lib/verweise";
import { SeitenWahl } from "./SeitenWahl";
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
  /** Seiten, auf die `[[Titel]]` zeigen kann. */
  ziele?: readonly Verweisziel[];
}

const KEINE_ZIELE: readonly Verweisziel[] = [];

/** Eine Datei für eine Seite, die es noch nicht gibt: im Text steht `/dateien/<id>`, die Vorschau zeigt `url`. */
interface NeueDatei { id: string; datei: File; url: string }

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
 * Bilder und PDFs gehen über die Route `/seiten/<id>/dateien` hoch und landen als Markdown an der Schreibmarke; auch
 * per Einfügen aus der Zwischenablage. An einer neuen Seite bleiben sie bis zum Speichern im Browser
 * (`_lib/neueDateien.ts`) und gehen hoch, sobald es die Seite gibt.
 */
export function Editor({ bereich, seite, eltern, ziele = KEINE_ZIELE }: EditorProps) {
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
  /** Welche Felder die Meldung unter dem Editor betrifft. */
  const [felder, setFelder] = useState<string[]>([]);
  const markiert = (feld: string) => (felder.includes(feld) ? { "aria-invalid": true as const, "aria-describedby": "wiki-fehler" } : {});
  const geaendertAn = (feld: string) => {
    if (felder.length > 0 && !felder.includes(feld)) return;
    setFelder([]);
    setFehler(null);
  };
  const [laeuft, starte] = useTransition();
  const [laedtHoch, setLaedtHoch] = useState(false);
  const [neue, setNeue] = useState<NeueDatei[]>([]);
  const [seitenWahl, setSeitenWahl] = useState(false);
  const feld = useRef<HTMLTextAreaElement>(null);
  const datei = useRef<HTMLInputElement>(null);
  const geladen = useRef(false);

  const loese = useMemo(() => verweisAufloeser(ziele), [ziele]);

  // Der Text für alles, was nach einem `await` einfügt.
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  }, [text]);
  const neueRef = useRef(neue);
  useEffect(() => {
    neueRef.current = neue;
  }, [neue]);
  useEffect(() => () => neueRef.current.forEach((d) => URL.revokeObjectURL(d.url)), []);

  const geaendert = titel !== anfang.titel || text !== anfang.text;

  // Ein Entwurf vom Gerät kommt einmal beim Öffnen zurück (Effekt, weil `localStorage` erst im Browser da ist).
  useEffect(() => {
    if (geladen.current) return;
    geladen.current = true;
    const e = ladeEntwurf<Stand>(schluessel);
    if (!e || (e.stand.titel === anfang.titel && e.stand.text === anfang.text)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Speicher außerhalb von React, einmal je Aufbau (wie `core/entwurf/useEntwurf`)
    setTitel(e.stand.titel);
    // Dateien einer neuen Seite überleben das Neuladen nicht: ihre Platzhalter fallen weg.
    const sauber = setzeDateien(e.stand.text);
    setText(sauber);
    if (sauber !== e.stand.text) message.warning("Bilder und PDFs aus dem Entwurf bitte noch einmal hochladen.");
    setWiederhergestellt({ veraltet: e.stand.basis !== anfang.basis });
  }, [schluessel, anfang.titel, anfang.text, anfang.basis, message]);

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

  /** Lädt eine Datei an eine Seite; scheitert es, steht der Grund in einer Meldung. */
  async function ladeHoch(seiteId: string, f: File): Promise<DateiDTO | null> {
    try {
      const form = new FormData();
      form.append("datei", f, f.name);
      const antwort = await fetch(`/seiten/${seiteId}/dateien`, { method: "POST", body: form });
      const r = (await antwort.json().catch(() => null)) as { ok: boolean; datei?: DateiDTO; fehler?: string } | null;
      if (antwort.ok && r?.ok && r.datei) return r.datei;
      message.error(`„${f.name}“: ${r?.fehler ?? "Hochladen ging nicht. Bitte noch einmal."}`);
    } catch {
      message.error(`„${f.name}“: Hochladen ging nicht. Bitte noch einmal.`);
    }
    return null;
  }

  /** Die Dateien einer eben angelegten Seite hochladen und in ihren Text setzen. `false`, wenn etwas fehlt. */
  async function dateienNachtragen(seiteId: string, offen: readonly NeueDatei[]): Promise<boolean> {
    const pfade = new Map<string, string>();
    for (const d of offen) {
      const da = await ladeHoch(seiteId, d.datei);
      if (da) pfade.set(d.id, da.pfad);
    }
    if (pfade.size === 0) return false;
    const inhalt = setzeDateien(text, pfade);
    const r = await seiteAendernAction(seiteId, { revision: 1, inhalt, notiz: "Dateien hinzugefügt" });
    if (!r.ok) {
      // Der Text mit den Dateien liegt als Entwurf bereit, der Editor der Seite holt ihn zurück.
      speichereEntwurf<Stand>(`wiki:seite:${seiteId}`, { stand: { titel: titel.trim(), text: inhalt, basis: 1 }, geaendert: Date.now(), pfad: location.pathname, sendung: null });
      message.error(r.fehler);
      return false;
    }
    return pfade.size === offen.length;
  }

  function speichern() {
    if (laeuft) return;
    if (!titel.trim()) {
      setFehler("Bitte einen Titel eingeben.");
      setFelder(["titel"]);
      document.getElementById("wiki-titel")?.focus();
      return;
    }
    setFehler(null);
    setFelder([]);
    starte(async () => {
      const r = seite
        ? await seiteAendernAction(seite.id, { revision: seite.revision, titel, inhalt: text, notiz })
        : await seiteAnlegenAction({ bereichId: bereich.id, elternId: eltern?.id ?? null, titel, inhalt: setzeDateien(text), notiz });
      if (!r.ok) {
        setFehler(r.fehler);
        setFelder(Object.keys(r.felder ?? {}));
        return;
      }
      loescheEntwurf(schluessel);
      const offen = neue.filter((d) => text.includes(d.id));
      if ("id" in r.wert && offen.length > 0 && !(await dateienNachtragen(r.wert.id, offen))) {
        router.push(`${r.wert.pfad}/bearbeiten`); // die Seite steht; was fehlt, hat die Meldung genannt
        return;
      }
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
    const stand = textRef.current;
    const a = el?.selectionStart ?? stand.length;
    const b = el?.selectionEnd ?? stand.length;
    const neu = einfuegen(stand, a, b, w);
    textRef.current = neu.text;
    setText(neu.text);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = neu.marke;
    });
  }

  async function hochladen(dateien: File[]) {
    const passend = dateien.filter((f) => {
      if (f.size > DATEI_MAX_BYTES) message.error(`„${f.name}“ ist zu groß (höchstens 8 MB).`);
      else if (!(ERLAUBTE_TYPEN as readonly string[]).includes(f.type)) message.error(`„${f.name}“: nur PNG, JPEG, WebP, GIF oder PDF.`);
      else return true;
      return false;
    });
    if (passend.length === 0) return;
    if (!seite) {
      const dazu = passend.map((datei) => ({ id: platzhalterId(), datei, url: URL.createObjectURL(datei) }));
      setNeue((n) => [...n, ...dazu]);
      const schnipsel = dazu.map((d) => dateiSchnipsel({ art: d.datei.type === "application/pdf" ? "anhang" : "bild", name: d.datei.name, pfad: dateiPfad(d.id) }));
      setzeEin({ vor: `${schnipsel.join("\n")}\n`, zeile: true });
      return;
    }
    setLaedtHoch(true);
    for (const f of passend) {
      const d = await ladeHoch(seite.id, f);
      if (d) setzeEin({ vor: `${dateiSchnipsel(d)}\n`, zeile: true });
    }
    setLaedtHoch(false);
  }

  function seiteVerlinken(z: Verweisziel) {
    const el = feld.current;
    const auswahl = el ? textRef.current.slice(el.selectionStart, el.selectionEnd) : "";
    setzeEin(verweisSchnipsel(z, auswahl, loese));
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
          geaendertAn("titel");
        }}
        aria-label="Titel"
        {...markiert("titel")}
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
          <Tooltip title="Seite verlinken">
            <Button type="text" aria-label="Seite verlinken" icon={<Icons8Ikone name="document" groesse={17} />} onClick={() => setSeitenWahl(true)} />
          </Tooltip>
          <Tooltip title="Bild oder PDF hochladen">
            <Button
              type="text"
              aria-label="Bild oder PDF hochladen"
              loading={laedtHoch}
              icon={<Icons8Ikone name="image" groesse={17} />}
              onClick={() => datei.current?.click()}
            />
          </Tooltip>
          <input
            ref={datei}
            type="file"
            className={s.dateiEingang}
            accept={ERLAUBTE_TYPEN.join(",")}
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
        <Button
          className={s.modusKnopf}
          icon={<Icons8Ikone name={modus === "vorschau" ? "pencil" : "eye"} groesse={17} />}
          aria-label={modus === "vorschau" ? "Text schreiben" : "Vorschau zeigen"}
          onClick={() => setModus(modus === "vorschau" ? "schreiben" : "vorschau")}
        />
        <Segmented
          className={s.modusWahl}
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
            onChange={(e) => { setText(e.target.value); geaendertAn("inhalt"); }}
            {...markiert("inhalt")}
            onPaste={(e) => {
              const bilder = Array.from(e.clipboardData.files ?? []);
              if (bilder.length === 0) return;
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
            <MarkdownInhalt text={text} seitenLink={loese} dateiUrl={(id) => neue.find((d) => d.id === id)?.url ?? dateiPfad(id)} />
          </div>
        )}
      </div>
      <SeitenWahl offen={seitenWahl} zu={() => setSeitenWahl(false)} ziele={ziele} ohne={seite && seitePfad(bereich.slug, seite.slug)} waehle={seiteVerlinken} />
      {fehler && <div id="wiki-fehler" className={s.fehlerzeile} role="alert">{fehler}</div>}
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
            onChange={(e) => { setNotiz(e.target.value); geaendertAn("notiz"); }}
            status={felder.includes("notiz") ? "error" : undefined}
            {...markiert("notiz")}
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
