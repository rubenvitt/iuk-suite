// Baut die Website nach dist/: Textdateien aus src/ bekommen die Platzhalter
// aus marke.json ({{name}}, {{farbe.tinte}} …), alles andere wird kopiert.
// Keine Abhängigkeiten, nur Node: `node build.mjs`.
//
// Bilder liegen im Repo in Git LFS (.gitattributes). Wo der Checkout nur die
// Zeigerdatei hat (Cloudflare Pages holt LFS nicht zuverlässig), lädt der Build
// das Bild für genau diesen Commit von GitHub nach, statt still eine
// Zeigerdatei auszuliefern.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

const wurzel = new URL(".", import.meta.url).pathname;
const quelle = join(wurzel, "src");
const ziel = join(wurzel, "dist");
const marke = JSON.parse(readFileSync(join(wurzel, "marke.json"), "utf8"));

const werte = {
  name: marke.name,
  unterzeile: marke.unterzeile,
  domain: marke.domain,
  repo: marke.repo,
  lizenz: marke.lizenz,
  verantwortlich: marke.verantwortlich,
  jahr: String(new Date().getFullYear()),
};
for (const [k, v] of Object.entries(marke.farben)) werte[`farbe.${k}`] = v;

const TEXT = new Set([".html", ".css", ".js", ".svg", ".txt", ".xml", ".json", ".webmanifest", ""]);

function ersetzen(text, datei) {
  return text.replace(/\{\{([a-zA-Z.]+)\}\}/g, (_, k) => {
    if (!(k in werte)) throw new Error(`${datei}: unbekannter Platzhalter {{${k}}}`);
    return werte[k];
  });
}

const ZEIGER = "version https://git-lfs.github.com/spec/v1";
const nachzuladen = [];

function commit() {
  return process.env.CF_PAGES_COMMIT_SHA || execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

function laufen(dir) {
  for (const eintrag of readdirSync(dir)) {
    const pfad = join(dir, eintrag);
    const rel = relative(quelle, pfad);
    const aus = join(ziel, rel);
    if (statSync(pfad).isDirectory()) {
      mkdirSync(aus, { recursive: true });
      laufen(pfad);
    } else if (TEXT.has(extname(eintrag))) {
      writeFileSync(aus, ersetzen(readFileSync(pfad, "utf8"), rel));
    } else if (readFileSync(pfad).subarray(0, ZEIGER.length).toString("utf8") === ZEIGER) {
      nachzuladen.push({ rel, aus });
    } else {
      cpSync(pfad, aus);
    }
  }
}

rmSync(ziel, { recursive: true, force: true });
mkdirSync(ziel, { recursive: true });
laufen(quelle);

if (nachzuladen.length) {
  const sha = commit();
  const repo = new URL(marke.repo).pathname.replace(/^\/|\/$/g, "");
  for (const { rel, aus } of nachzuladen) {
    const url = `https://media.githubusercontent.com/media/${repo}/${sha}/website/src/${rel.split("\\").join("/")}`;
    const antwort = await fetch(url);
    const bytes = Buffer.from(await antwort.arrayBuffer());
    if (!antwort.ok || bytes.subarray(0, ZEIGER.length).toString("utf8") === ZEIGER) {
      throw new Error(`LFS-Bild ${rel} nicht ladbar (${antwort.status} ${url})`);
    }
    writeFileSync(aus, bytes);
  }
  console.log(`${nachzuladen.length} LFS-Bilder von GitHub nachgeladen`);
}
console.log(`dist/ gebaut für ${marke.name} (${marke.domain})`);
