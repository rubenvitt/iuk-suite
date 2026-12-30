/**
 * Markdown als HTML-Text — für die HTTP-API (`GET /api/v1/seiten/{id}?format=html`). Derselbe Baum und dieselben
 * Klassen wie `react.tsx`; jeder Text und jedes Attribut wird maskiert, rohes HTML gibt es nicht. Bewusst nicht
 * über `react-dom/server`: das gehört nicht in Route Handler und Server Components.
 */
import { bildAdresse, linkAdresse, teileNachTreffer, ueberschriftTag, type DarstellungsOptionen } from "./optionen";
import { parseMarkdown, type Ausrichtung, type Block, type Inline } from "./parse";
import { istExtern } from "./url";

const AUSRICHTUNG = { links: "left", mitte: "center", rechts: "right" } as const;

export function maskiere(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function text(v: string, o: DarstellungsOptionen): string {
  return teileNachTreffer(v, o.hervorheben).map((t, i) => (i % 2 === 1 ? `<mark>${maskiere(t)}</mark>` : maskiere(t))).join("");
}

function inlines(teile: readonly Inline[], o: DarstellungsOptionen): string {
  return teile.map((t) => {
    switch (t.t) {
      case "text": return text(t.v, o);
      case "code": return `<code>${maskiere(t.v)}</code>`;
      case "fett": return `<strong>${inlines(t.k, o)}</strong>`;
      case "kursiv": return `<em>${inlines(t.k, o)}</em>`;
      case "durch": return `<del>${inlines(t.k, o)}</del>`;
      case "umbruch": return "<br>";
      case "bild": return `<img src="${maskiere(bildAdresse(t.src, o))}" alt="${maskiere(t.alt)}" loading="lazy">`;
      case "seite": {
        const href = o.seitenLink?.(t.ziel);
        if (href) return `<a href="${maskiere(href)}">${inlines(t.k, o)}</a>`;
        return o.seitenLink ? `<span class="md-fehlt">${inlines(t.k, o)}</span>` : inlines(t.k, o);
      }
      case "link": {
        const href = linkAdresse(t.href, o);
        if (href === null) return inlines(t.k, o);
        const extern = istExtern(href) ? ` target="_blank" rel="noopener noreferrer nofollow"` : "";
        return `<a href="${maskiere(href)}"${extern}>${inlines(t.k, o)}</a>`;
      }
    }
  }).join("");
}

function stil(a: Ausrichtung): string {
  return a ? ` style="text-align:${AUSRICHTUNG[a]}"` : "";
}

function bloecke(liste: readonly Block[], o: DarstellungsOptionen): string {
  return liste.map((b) => {
    switch (b.t) {
      case "ueberschrift": { const tag = ueberschriftTag(b.ebene, o); return `<${tag} id="${maskiere(b.id)}">${inlines(b.k, o)}</${tag}>`; }
      case "absatz": return `<p>${inlines(b.k, o)}</p>`;
      case "linie": return "<hr>";
      case "code": return `<pre class="md-code"${b.sprache ? ` data-sprache="${maskiere(b.sprache)}"` : ""}><code>${maskiere(b.v)}</code></pre>`;
      case "zitat": return `<blockquote>${bloecke(b.k, o)}</blockquote>`;
      case "hinweis": return `<div class="md-kasten md-${b.art}" role="note"><span class="md-kasten-titel">${b.art === "hinweis" ? "Hinweis" : "Achtung"}</span>${bloecke(b.k, o)}</div>`;
      case "tabelle": return `<div class="md-tabelle"><table><thead><tr>${b.kopf.map((c, j) => `<th${stil(b.ausrichtung[j])}>${inlines(c, o)}</th>`).join("")}</tr></thead><tbody>${
        b.zeilen.map((r) => `<tr>${r.map((c, j) => `<td${stil(b.ausrichtung[j])}>${inlines(c, o)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      case "liste": {
        const aufgaben = b.punkte.some((p) => p.aufgabe !== null);
        const punkte = b.punkte.map((p) => `<li${p.aufgabe ? ` class="an"` : ""}>${
          p.aufgabe !== null ? `<span class="kasten" role="img" aria-label="${p.aufgabe ? "erledigt" : "offen"}">${p.aufgabe ? "✓" : ""}</span>` : ""
        }${inlines(p.k, o)}${bloecke(p.unter, o)}</li>`).join("");
        const klasse = aufgaben ? ` class="md-aufgaben"` : "";
        return b.geordnet ? `<ol${klasse}${b.start !== 1 ? ` start="${b.start}"` : ""}>${punkte}</ol>` : `<ul${klasse}>${punkte}</ul>`;
      }
    }
  }).join("");
}

export function markdownAlsHtml(text: string, optionen: DarstellungsOptionen = {}): string {
  return `<div class="md">${bloecke(parseMarkdown(text), optionen)}</div>`;
}
