/**
 * Markdown als React-Elemente — für Server Components der App und die Leseansicht ohne antd. Ohne `"use client"`
 * und ohne Hooks (Falle 6): eine reine Funktion des Baums aus `parse.ts`. Klassen für das CSS der Oberfläche:
 * `md` (Hülle), `md-hinweis`/`md-achtung` (Kästen, darin `md-kasten-titel`), `md-tabelle` (Scrollhülle),
 * `md-fehlt` (`[[Seite]]`, die es nicht gibt), `md-aufgaben` (Aufgabenliste, `li.an` = erledigt, `span.kasten`), `md-code` (Codeblock, `data-sprache`).
 */
import { Fragment, type ReactNode } from "react";
import { bildAdresse, linkAdresse, teileNachTreffer, ueberschriftTag, type DarstellungsOptionen } from "./optionen";
import { parseMarkdown, type Block, type Inline } from "./parse";
import { istExtern } from "./url";

const AUSRICHTUNG = { links: "left", mitte: "center", rechts: "right" } as const;

function text(v: string, o: DarstellungsOptionen, schluessel: string): ReactNode {
  const teile = teileNachTreffer(v, o.hervorheben);
  if (teile.length === 1) return v;
  return teile.map((t, i) => (i % 2 === 1 ? <mark key={`${schluessel}.${i}`}>{t}</mark> : t));
}

function inlines(teile: readonly Inline[], o: DarstellungsOptionen, pfad = "i"): ReactNode[] {
  return teile.map((t, i) => {
    const k = `${pfad}.${i}`;
    switch (t.t) {
      case "text": return <Fragment key={k}>{text(t.v, o, k)}</Fragment>;
      case "code": return <code key={k}>{t.v}</code>;
      case "fett": return <strong key={k}>{inlines(t.k, o, k)}</strong>;
      case "kursiv": return <em key={k}>{inlines(t.k, o, k)}</em>;
      case "durch": return <del key={k}>{inlines(t.k, o, k)}</del>;
      case "umbruch": return <br key={k} />;
      // eslint-disable-next-line @next/next/no-img-element -- Bilder aus dem Wiki (eigene Route mit Rechteprüfung), kein Optimierer davor.
      case "bild": return <img key={k} src={bildAdresse(t.src, o)} alt={t.alt} loading="lazy" decoding="async" />;
      case "seite": {
        const href = o.seitenLink?.(t.ziel);
        if (href) return <a key={k} href={href}>{inlines(t.k, o, k)}</a>;
        return o.seitenLink ? <span key={k} className="md-fehlt">{inlines(t.k, o, k)}</span> : <Fragment key={k}>{inlines(t.k, o, k)}</Fragment>;
      }
      case "link": {
        const href = linkAdresse(t.href, o);
        if (href === null) return <Fragment key={k}>{inlines(t.k, o, k)}</Fragment>;
        return istExtern(href)
          ? <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow">{inlines(t.k, o, k)}</a>
          : <a key={k} href={href}>{inlines(t.k, o, k)}</a>;
      }
    }
  });
}

function bloecke(liste: readonly Block[], o: DarstellungsOptionen, pfad = "b"): ReactNode[] {
  return liste.map((b, i) => {
    const k = `${pfad}.${i}`;
    switch (b.t) {
      case "ueberschrift": {
        const Tag = ueberschriftTag(b.ebene, o);
        return <Tag key={k} id={b.id}>{inlines(b.k, o, k)}</Tag>;
      }
      case "absatz": return <p key={k}>{inlines(b.k, o, k)}</p>;
      case "linie": return <hr key={k} />;
      case "code": return <pre key={k} className="md-code" data-sprache={b.sprache || undefined}><code>{b.v}</code></pre>;
      case "zitat": return <blockquote key={k}>{bloecke(b.k, o, k)}</blockquote>;
      case "hinweis": return (
        <div key={k} className={`md-kasten md-${b.art}`} role="note">
          <span className="md-kasten-titel">{b.art === "hinweis" ? "Hinweis" : "Achtung"}</span>
          {bloecke(b.k, o, k)}
        </div>
      );
      case "tabelle": return (
        <div key={k} className="md-tabelle">
          <table>
            <thead><tr>{b.kopf.map((c, j) => <th key={j} style={b.ausrichtung[j] ? { textAlign: AUSRICHTUNG[b.ausrichtung[j]!] } : undefined}>{inlines(c, o, `${k}.h${j}`)}</th>)}</tr></thead>
            <tbody>{b.zeilen.map((r, ri) => (
              <tr key={ri}>{r.map((c, j) => <td key={j} style={b.ausrichtung[j] ? { textAlign: AUSRICHTUNG[b.ausrichtung[j]!] } : undefined}>{inlines(c, o, `${k}.${ri}.${j}`)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      );
      case "liste": {
        const aufgaben = b.punkte.some((p) => p.aufgabe !== null);
        const punkte = b.punkte.map((p, j) => (
          <li key={j} className={p.aufgabe ? "an" : undefined}>
            {p.aufgabe !== null && <span className="kasten" role="img" aria-label={p.aufgabe ? "erledigt" : "offen"}>{p.aufgabe ? "✓" : ""}</span>}
            {inlines(p.k, o, `${k}.${j}`)}
            {bloecke(p.unter, o, `${k}.${j}.u`)}
          </li>
        ));
        const klasse = aufgaben ? "md-aufgaben" : undefined;
        return b.geordnet
          ? <ol key={k} className={klasse} start={b.start !== 1 ? b.start : undefined}>{punkte}</ol>
          : <ul key={k} className={klasse}>{punkte}</ul>;
      }
    }
  });
}

/** Der Markdown-Text einer Seite als Elemente in einer `<div class="md">`. */
export function MarkdownInhalt({ text: quelle, bloecke: geparst, ...o }: DarstellungsOptionen & { text?: string; bloecke?: readonly Block[] }) {
  return <div className="md">{bloecke(geparst ?? parseMarkdown(quelle ?? ""), o)}</div>;
}
