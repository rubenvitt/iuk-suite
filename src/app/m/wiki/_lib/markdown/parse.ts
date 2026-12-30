/**
 * DER MARKDOWN-LESER DES WIKIS: Text → Baum aus Blöcken und Inline-Teilen. Beide Darstellungen (React für App und
 * Leseansicht, `react.tsx`; HTML-Text für die API, `html.ts`) lesen nur diesen Baum, und der kennt kein rohes HTML:
 * `<b>` bleibt der Text „<b>“. Adressen gehen durch `url.ts`.
 *
 * Unterstützt: Überschriften `#`–`###` (tiefere zählen als `###`) mit eindeutigen Ankern, Absätze, **fett**,
 * *kursiv*, ~~durchgestrichen~~, `Code`, Links, Links auf Seiten `[[Titel]]`/`[[Titel|Text]]`, Bilder, `<https://…>` und nackte `https://…`, Listen (auch
 * verschachtelt und nummeriert), Aufgaben `- [ ]`/`- [x]`, Tabellen mit Ausrichtung, Codeblöcke (``` und ~~~),
 * Hinweis-Kästen `> [!hinweis]`/`> [!achtung]`, Zitate, Trennlinien, harte Umbrüche (zwei Leerzeichen oder `\` am
 * Zeilenende).
 *
 * Gegen bösartige Eingaben: Verschachtelung gedeckelt (`TIEFE_MAX`), keine regulären Ausdrücke mit
 * Rückverfolgung über ganze Absätze, fehlende Schlusszeichen werden je Absatz nur einmal gesucht.
 */
import { anker } from "./anker";
import { sicheresBild, sichererLink } from "./url";

export type Inline =
  | { t: "text"; v: string }
  | { t: "fett" | "kursiv" | "durch"; k: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; k: Inline[] }
  /** `[[ziel]]` oder `[[ziel|Text]]`: welche Seite das ist, weiß erst die Darstellung (`seitenLink`). */
  | { t: "seite"; ziel: string; k: Inline[] }
  | { t: "bild"; src: string; alt: string }
  | { t: "umbruch" };

export interface ListenPunkt {
  /** `null` = normaler Punkt, sonst Aufgabe (erledigt oder offen). */
  aufgabe: boolean | null;
  k: Inline[];
  unter: Block[];
}

export type Ausrichtung = "links" | "mitte" | "rechts" | null;

export type Block =
  | { t: "ueberschrift"; ebene: 1 | 2 | 3; id: string; text: string; k: Inline[] }
  | { t: "absatz"; k: Inline[] }
  | { t: "liste"; geordnet: boolean; start: number; punkte: ListenPunkt[] }
  | { t: "tabelle"; ausrichtung: Ausrichtung[]; kopf: Inline[][]; zeilen: Inline[][][] }
  | { t: "code"; sprache: string; v: string }
  | { t: "hinweis"; art: "hinweis" | "achtung"; k: Block[] }
  | { t: "zitat"; k: Block[] }
  | { t: "linie" };

const TIEFE_MAX = 12;
const SPALTEN_MAX = 30;

interface Kontext { ids: Map<string, number> }

// ---------------------------------------------------------------- Blöcke

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const UEBERSCHRIFT = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const LINIE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ZITAT = /^ {0,3}> ?/;
const PUNKT = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*$)/;
const TRENNZEILE = /^ *\|? *:?-{1,}:? *(\| *:?-{1,}:? *)*\|? *$/;

function einzug(zeile: string): number {
  return zeile.length - zeile.trimStart().length;
}

function istTabellenStart(zeilen: string[], i: number): boolean {
  return zeilen[i].includes("|") && i + 1 < zeilen.length && TRENNZEILE.test(zeilen[i + 1]) && zeilen[i + 1].includes("-");
}

function startetBlock(zeilen: string[], i: number): boolean {
  const z = zeilen[i];
  return FENCE.test(z) || UEBERSCHRIFT.test(z) || LINIE.test(z) || ZITAT.test(z) || PUNKT.test(z) || istTabellenStart(zeilen, i);
}

export function bloecke(zeilen: string[], ctx: Kontext, tiefe: number): Block[] {
  const raus: Block[] = [];
  let i = 0;
  while (i < zeilen.length) {
    const z = zeilen[i];
    if (z.trim() === "") { i++; continue; }

    const fence = FENCE.exec(z);
    if (fence) {
      const zeichen = fence[1][0];
      const laenge = fence[1].length;
      const code: string[] = [];
      i++;
      while (i < zeilen.length) {
        const schluss = new RegExp(`^ {0,3}\\${zeichen}{${laenge},}\\s*$`).test(zeilen[i]);
        if (schluss) { i++; break; }
        code.push(zeilen[i++]);
      }
      raus.push({ t: "code", sprache: fence[2].slice(0, 30), v: code.join("\n") });
      continue;
    }

    const h = UEBERSCHRIFT.exec(z);
    if (h) {
      const text = (h[2] ?? "").replace(/[ \t]+#+$/, "");
      const k = inline(text, tiefe);
      const klar = klartext(k);
      raus.push({ t: "ueberschrift", ebene: Math.min(h[1].length, 3) as 1 | 2 | 3, id: eindeutig(ctx, anker(klar) || "abschnitt"), text: klar, k });
      i++;
      continue;
    }

    if (LINIE.test(z)) { raus.push({ t: "linie" }); i++; continue; }

    if (ZITAT.test(z)) {
      const innen: string[] = [];
      while (i < zeilen.length && ZITAT.test(zeilen[i])) innen.push(zeilen[i++].replace(ZITAT, ""));
      const kasten = /^\s*\[!(hinweis|achtung)\][ \t]*(.*)$/i.exec(innen[0] ?? "");
      if (kasten) innen[0] = kasten[2];
      const k = tiefe < TIEFE_MAX ? bloecke(innen, ctx, tiefe + 1) : [{ t: "absatz" as const, k: [{ t: "text" as const, v: innen.join(" ") }] }];
      raus.push(kasten ? { t: "hinweis", art: kasten[1].toLowerCase() as "hinweis" | "achtung", k } : { t: "zitat", k });
      continue;
    }

    if (istTabellenStart(zeilen, i)) {
      const kopf = zellen(zeilen[i]);
      const ausrichtung = zellen(zeilen[i + 1]).map((c): Ausrichtung => (c.startsWith(":") && c.endsWith(":") ? "mitte" : c.endsWith(":") ? "rechts" : c.startsWith(":") ? "links" : null));
      i += 2;
      const reihen: string[][] = [];
      while (i < zeilen.length && zeilen[i].trim() !== "" && zeilen[i].includes("|")) reihen.push(zellen(zeilen[i++]));
      const breite = Math.min(kopf.length, SPALTEN_MAX);
      const passend = (r: string[]) => Array.from({ length: breite }, (_, j) => inline(r[j] ?? "", tiefe));
      raus.push({ t: "tabelle", ausrichtung: Array.from({ length: breite }, (_, j) => ausrichtung[j] ?? null), kopf: passend(kopf), zeilen: reihen.map(passend) });
      continue;
    }

    const punkt = PUNKT.exec(z);
    if (punkt && tiefe < TIEFE_MAX) {
      const [liste, weiter] = listeAb(zeilen, i, ctx, tiefe);
      raus.push(liste);
      i = weiter;
      continue;
    }

    const absatz: string[] = [z];
    i++;
    while (i < zeilen.length && zeilen[i].trim() !== "" && !startetBlock(zeilen, i)) absatz.push(zeilen[i++]);
    raus.push({ t: "absatz", k: inlineMitUmbruch(absatz, tiefe) });
  }
  return raus;
}

function listeAb(zeilen: string[], start: number, ctx: Kontext, tiefe: number): [Block, number] {
  const erste = PUNKT.exec(zeilen[start])!;
  const basis = erste[1].length;
  const geordnet = /\d/.test(erste[2]);
  const punkte: ListenPunkt[] = [];
  let i = start;
  while (i < zeilen.length) {
    const m = PUNKT.exec(zeilen[i]);
    if (!m || /\d/.test(m[2]) !== geordnet || m[1].length > basis + 3 || m[1].length < basis) break;
    const inhaltEinzug = m[1].length + m[2].length + 1;
    const eigen: string[] = [m[3] ?? ""];
    i++;
    while (i < zeilen.length) {
      const z = zeilen[i];
      if (z.trim() === "") {
        let j = i + 1;
        while (j < zeilen.length && zeilen[j].trim() === "") j++;
        if (j < zeilen.length && einzug(zeilen[j]) >= inhaltEinzug) { eigen.push(""); i++; continue; }
        break;
      }
      const e = einzug(z);
      if (PUNKT.test(z) && e < inhaltEinzug) break;
      if (e >= inhaltEinzug || e > basis) { eigen.push(z.slice(Math.min(e, inhaltEinzug))); i++; continue; }
      if (startetBlock(zeilen, i)) break;
      eigen.push(z.trimStart()); // träge Fortsetzung des Absatzes
      i++;
    }
    let text = eigen[0];
    let aufgabe: boolean | null = null;
    const a = /^\[([ xX])\][ \t]+(.*)$/.exec(text) ?? /^\[([ xX])\]$/.exec(text);
    if (a) { aufgabe = a[1] !== " "; text = a[2] ?? ""; }
    const rest = eigen.slice(1);
    let n = 0;
    while (n < rest.length && rest[n].trim() !== "" && !startetBlock(rest, n)) n++;
    punkte.push({ aufgabe, k: inlineMitUmbruch([text, ...rest.slice(0, n)], tiefe), unter: bloecke(rest.slice(n), ctx, tiefe + 1) });
    // Eine Leerzeile zwischen zwei Punkten derselben Liste beendet sie nicht.
    let j = i;
    while (j < zeilen.length && zeilen[j].trim() === "") j++;
    if (j > i && j < zeilen.length && PUNKT.test(zeilen[j]) && einzug(zeilen[j]) === basis) i = j;
  }
  return [{ t: "liste", geordnet, start: geordnet ? Math.min(parseInt(erste[2], 10), 1_000_000) : 1, punkte }, i];
}

function zellen(zeile: string): string[] {
  let s = zeile.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const raus: string[] = [];
  let akt = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") { akt += "|"; i++; continue; }
    if (s[i] === "|") { raus.push(akt.trim()); akt = ""; continue; }
    akt += s[i];
  }
  raus.push(akt.trim());
  return raus.slice(0, SPALTEN_MAX);
}

function eindeutig(ctx: Kontext, id: string): string {
  const n = ctx.ids.get(id) ?? 0;
  ctx.ids.set(id, n + 1);
  return n === 0 ? id : `${id}-${n + 1}`;
}

// ---------------------------------------------------------------- Inline

function inlineMitUmbruch(zeilen: string[], tiefe: number): Inline[] {
  const raus: Inline[] = [];
  zeilen.forEach((z, i) => {
    const letzte = i === zeilen.length - 1;
    const hart = !letzte && (/ {2,}$/.test(z) || /\\$/.test(z));
    raus.push(...inline(letzte ? z.trim() : z.replace(/\\$/, "").trim(), tiefe));
    if (!letzte) raus.push(hart ? { t: "umbruch" } : { t: "text", v: " " });
  });
  return verschmelze(raus);
}

const SATZZEICHEN = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;
const NACKT = /^https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"]/;

const SEITE = /^\[\[([^[\]|\n]{1,200})(?:\|([^[\]\n]{0,200}))?\]\]/;

/** Inline-Teile eines Textes. `tiefe` deckelt die Verschachtelung (fett in kursiv in Link …). */
export function inline(text: string, tiefe = 0): Inline[] {
  const raus: Inline[] = [];
  let puffer = "";
  const flush = () => { if (puffer) { raus.push({ t: "text", v: puffer }); puffer = ""; } };
  const ohneSchluss = new Set<string>();
  const findeSchluss = (zeichen: string, ab: number): number => {
    if (ohneSchluss.has(zeichen)) return -1;
    const j = text.indexOf(zeichen, ab);
    if (j < 0) ohneSchluss.add(zeichen);
    return j;
  };
  const tiefer = tiefe + 1;
  let i = 0;
  while (i < text.length) {
    const c = text[i];

    if (c === "\\" && i + 1 < text.length && SATZZEICHEN.test(text[i + 1])) { puffer += text[i + 1]; i += 2; continue; }

    if (c === "`") {
      let n = 1;
      while (text[i + n] === "`") n++;
      const zaun = "`".repeat(n);
      const j = findeSchluss(zaun, i + n);
      if (j >= 0) {
        flush();
        const v = text.slice(i + n, j);
        raus.push({ t: "code", v: v.length > 2 && v.startsWith(" ") && v.endsWith(" ") ? v.slice(1, -1) : v });
        i = j + n;
        continue;
      }
      puffer += zaun; i += n; continue;
    }

    if (c === "[" && text[i + 1] === "[") {
      const m = SEITE.exec(text.slice(i, i + 500));
      if (m && m[1].trim() && text[i + m[0].length] !== "(") {
        flush();
        raus.push({ t: "seite", ziel: m[1].trim(), k: [{ t: "text", v: (m[2] ?? "").trim() || m[1].trim() }] });
        i += m[0].length;
        continue;
      }
    }

    if (tiefe < TIEFE_MAX && (c === "[" || (c === "!" && text[i + 1] === "["))) {
      const bild = c === "!";
      const auf = bild ? i + 1 : i;
      const zu = schliessendeKlammer(text, auf, "[", "]");
      if (zu > 0 && text[zu + 1] === "(") {
        const ende = schliessendeKlammer(text, zu + 1, "(", ")");
        if (ende > 0) {
          const innen = text.slice(auf + 1, zu);
          const ziel = text.slice(zu + 2, ende).trim().replace(/^<(.*)>$/, "$1").replace(/\s+"[^"]*"$/, "");
          flush();
          if (bild) {
            const src = sicheresBild(ziel);
            raus.push(src ? { t: "bild", src, alt: klartext(inline(innen, tiefer)) } : { t: "text", v: klartext(inline(innen, tiefer)) });
          } else {
            const href = sichererLink(ziel);
            const k = inline(innen, tiefer);
            if (href) raus.push({ t: "link", href, k }); else raus.push(...k);
          }
          i = ende + 1;
          continue;
        }
      }
    }

    if (c === "<") {
      const m = /^<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+)>/i.exec(text.slice(i, i + 2100));
      const href = m ? sichererLink(m[1]) : null;
      if (m && href) { flush(); raus.push({ t: "link", href, k: [{ t: "text", v: m[1].replace(/^mailto:/i, "") }] }); i += m[0].length; continue; }
    }

    if ((c === "h" || c === "H") && (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]))) {
      const m = NACKT.exec(text.slice(i, i + 2100));
      const href = m ? sichererLink(m[0]) : null;
      if (m && href) { flush(); raus.push({ t: "link", href, k: [{ t: "text", v: m[0] }] }); i += m[0].length; continue; }
    }

    if (tiefe < TIEFE_MAX && (c === "*" || c === "_" || c === "~")) {
      const doppelt = text[i + 1] === c;
      if (c === "~" && !doppelt) { puffer += c; i++; continue; }
      const zeichen = doppelt ? c + c : c;
      const davor = i === 0 ? " " : text[i - 1];
      const danach = text[i + zeichen.length] ?? " ";
      const oeffnet = !/\s/.test(danach) && (c !== "_" || !/[\p{L}\p{N}]/u.test(davor));
      if (oeffnet) {
        let j = findeSchluss(zeichen, i + zeichen.length);
        // `*a **b** c*`: ein einfaches Zeichen darf nicht die Hälfte eines doppelten schließen.
        while (j >= 0 && !doppelt && text[j + 1] === c) j = text.indexOf(zeichen, j + 2);
        if (j > i + zeichen.length && !/\s/.test(text[j - 1]) && (c !== "_" || !/[\p{L}\p{N}]/u.test(text[j + zeichen.length] ?? " "))) {
          flush();
          raus.push({ t: c === "~" ? "durch" : doppelt ? "fett" : "kursiv", k: inline(text.slice(i + zeichen.length, j), tiefer) });
          i = j + zeichen.length;
          continue;
        }
      }
      puffer += zeichen; i += zeichen.length; continue;
    }

    puffer += c;
    i++;
  }
  flush();
  return verschmelze(raus);
}

/** Index der passenden schließenden Klammer ab `auf` (dort steht die öffnende), höchstens 2000 Zeichen weit. */
function schliessendeKlammer(text: string, auf: number, offen: string, zu: string): number {
  let tiefe = 0;
  const ende = Math.min(text.length, auf + 2000);
  for (let j = auf; j < ende; j++) {
    const c = text[j];
    if (c === "\\") { j++; continue; }
    if (c === offen) tiefe++;
    else if (c === zu && --tiefe === 0) return j;
  }
  return -1;
}

function verschmelze(teile: Inline[]): Inline[] {
  const raus: Inline[] = [];
  for (const t of teile) {
    const vorher = raus[raus.length - 1];
    if (t.t === "text" && vorher?.t === "text") raus[raus.length - 1] = { t: "text", v: vorher.v + t.v };
    else raus.push(t);
  }
  return raus;
}

/** Der reine Text von Inline-Teilen (für Anker, Alternativtexte und die Gliederung). */
export function klartext(teile: readonly Inline[]): string {
  return teile.map((t) => {
    switch (t.t) {
      case "text": case "code": return t.v;
      case "bild": return t.alt;
      case "umbruch": return " ";
      default: return klartext(t.k);
    }
  }).join("");
}

/** Alle Überschriften, auch in Zitaten, Kästen und Listen. */
function ueberschriften(liste: readonly Block[]): Extract<Block, { t: "ueberschrift" }>[] {
  return liste.flatMap((b) => {
    if (b.t === "ueberschrift") return [b];
    if (b.t === "zitat" || b.t === "hinweis") return ueberschriften(b.k);
    return b.t === "liste" ? b.punkte.flatMap((p) => ueberschriften(p.unter)) : [];
  });
}

/**
 * Der ganze Text als Blockbaum. Die benutzten Überschriften-Ebenen rücken lückenlos nach oben: beginnt eine Seite mit
 * `##`, ist das ihre erste Ebene. So folgt auf den Seitentitel nie eine Überschrift zwei Stufen tiefer, gleich ob
 * jemand mit `#` oder mit `##` schreibt.
 */
export function parseMarkdown(text: string): Block[] {
  const zeilen = text.replace(/\r\n?/g, "\n").replace(/^\t+/gm, (t) => "    ".repeat(t.length)).split("\n");
  const baum = bloecke(zeilen, { ids: new Map() }, 0);
  const alle = ueberschriften(baum);
  const ebenen = [...new Set(alle.map((u) => u.ebene))].sort();
  for (const u of alle) u.ebene = (ebenen.indexOf(u.ebene) + 1) as 1 | 2 | 3;
  return baum;
}
