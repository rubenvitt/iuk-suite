import { findModule, moduleForHost } from "@/core/registry";
import { zeitFormat } from "@/core/zeit";
import { einzeilig, ohneSteuerzeichen, type RueckmeldungArt, type RueckmeldungEingabe } from "@/core/rueckmeldung/eingabe";
import { SEITENWOERTER } from "@/core/rueckmeldung/seitenwoerter";

/**
 * WIE EINE RÜCKMELDUNG IN ZUNDER AUSSIEHT (IDA-214, Konzept Abschnitt 5.4).
 *
 * Reine Funktion: alles, was nicht aus der Eingabe kommt (Name, Version, Zeit),
 * reicht der Aufrufer herein. So prüft `vorlage.test.ts` die Aufgabe, ohne
 * Sitzung, Umgebung oder Uhr nachzubauen.
 *
 * ⚠️ NUR DER ANZEIGENAME, NIE DIE E-MAIL-ADRESSE (Entscheidung vom 12.10.2026).
 * Die Aufgabe liegt in einer privaten Zunder-Instanz; was dort nicht gebraucht
 * wird, kommt nicht hin. Rückfragen laufen persönlich über die Bereitschaft.
 *
 * ⚠️ WAS DER SERVER WEISS, STEHT ZUERST; WAS DIE PERSON SCHREIBT, STEHT DANACH
 * ALS ZITAT (IDA-511). Wer sichtet, verlässt sich auf den Kontextblock. Stünde
 * der Freitext davor, könnte ein offener Codeblock den echten Block verschlucken
 * und ein nachgebauter an seine Stelle treten. In den Block selbst kommt aus dem
 * Browser nur, was hier erkannt oder maskiert wurde.
 */

/**
 * ⚠️ KEIN `type` IM EINWURF. Zunder kennt `bug` und `feature` nur in
 * Dev-Projekten und lehnt sie sonst mit `400` ab; der Eingang „IDA Eingang"
 * (`IDAE`) ist ein Standardprojekt. So scheiterte jede Rückmeldung außer
 * „Sonstiges" — gemessen am 21.10.2026: in `IDAE` lagen nur Aufgaben vom Typ
 * `aufgabe`. Die Art steht deshalb im Kontextblock; den Typ setzt die Triage
 * beim Verschieben nach „IDA".
 */
export interface ZunderAufgabe {
  external_id: string;
  title: string;
  description: string;
  /** Fehlt, wenn die Seite eine Kennung trägt oder nicht zur Suite gehört. */
  links?: { url: string; title: string }[];
}

export interface VorlagenKontext {
  /** Anzeigename aus der Sitzung; `null`, wenn Pocket ID keinen liefert. */
  name: string | null;
  version: string;
  revision: string;
  jetzt: Date;
}

/** Die Wörter vom Formular („Worum geht es?"), damit die Triage dieselbe Sprache liest. */
const ART: Record<RueckmeldungArt, string> = {
  fehler: "Etwas klappt nicht",
  idee: "Idee oder Wunsch",
  sonstiges: "Sonstiges",
};

const ZEIT = zeitFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

/** Platzhalter für jeden Abschnitt, der kein festes Wort der Suite ist. */
const KENNUNG = "[id]";

/**
 * Der Pfad als Routenmuster: `/shares/V1StGXR8_Z` wird `/shares/[id]`.
 *
 * ⚠️ AUCH DER PFAD KANN EIN SCHLÜSSEL SEIN, nicht nur Query und Fragment: die ID
 * in `/shares/<id>` öffnet in Dateien unter `/s/<id>` den Download ohne
 * Anmeldung, und `/g/<uuid>` in der Gerätewartung das Geräteprofil. Deshalb
 * bleibt nur stehen, was in `SEITENWOERTER` steht.
 */
export function seitenmuster(seite: string): string {
  return new URL(seite).pathname
    .split("/")
    .map((teil) => (teil === "" || SEITENWOERTER.has(teil) ? teil : KENNUNG))
    .join("/");
}

/**
 * Der Link zur Seite, ohne Query und Fragment. `null`, wenn das Muster eine
 * Kennung ersetzt (der Link führte ins Leere) oder wenn der Host kein Modul der
 * Suite ist: die Adresse kommt aus dem Browser, und ein fremdes Ziel hätte in
 * Zunder nichts zu suchen.
 */
export function seitenlink(seite: string): string | null {
  const url = new URL(seite);
  const muster = seitenmuster(seite);
  if (muster.includes(KENNUNG) || !moduleForHost(url.host)) return null;
  return `${url.origin}${muster}`;
}

const BROWSER: [RegExp, string][] = [
  [/Edg\/(\d{1,4})/, "Edge"],
  [/Firefox\/(\d{1,4})/, "Firefox"],
  [/Chrome\/(\d{1,4})/, "Chrome"],
  [/Version\/(\d{1,4})[\d.]* .*Safari\//, "Safari"],
];

const SYSTEM: [RegExp, string][] = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X/, "macOS"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];

/**
 * „Firefox 141 · Linux" statt eines 150 Zeichen langen User-Agents. Erkennt
 * nur die verbreiteten Browser. ⚠️ Alles andere wird „unbekannt", nie der
 * mitgeschickte Text: der steht mitten im Kontextblock (IDA-511).
 */
export function kurzerBrowser(ua: string): string {
  const browser = BROWSER.map(([muster, name]) => {
    const version = muster.exec(ua)?.[1];
    return version ? `${name} ${version}` : null;
  }).find(Boolean);
  if (!browser) return "unbekannt";
  const system = SYSTEM.find(([muster]) => muster.test(ua))?.[1];
  return system ? `${browser} · ${system}` : browser;
}

/**
 * Eine Zeile Klartext, in der kein Markdown mehr greift, auch kein Link auf eine
 * nackte Adresse. Der Punkt „·“ trennt im Block die Felder und fällt deshalb weg.
 */
const maskiere = (wert: string) =>
  einzeilig(wert.replaceAll("·", " ")).slice(0, 100).replace(/[\\`*_~[\]<>#|&:@!]/g, "\\$&");

/**
 * Der Freitext als Zitat, Zeile für Zeile. Das Zitat ist die Grenze: ein offener
 * Codeblock oder HTML-Kommentar darin endet mit ihm. Dazu werden die Zeichen
 * maskiert, mit denen Fettdruck, Codeblöcke, HTML, externe Bilder und Links mit
 * fremdem Text entstehen. Listen und nackte Adressen bleiben lesbar.
 */
export function alsZitat(text: string): string {
  return ohneSteuerzeichen(text)
    .replace(/[\\`*~[\]<>]/g, "\\$&")
    .split("\n")
    .map((zeile) => (zeile.trim() ? `> ${zeile}` : ">"))
    .join("\n");
}

const code = (wert: string) => `\`${wert.replaceAll("`", "")}\``;

export function baueAufgabe(eingabe: RueckmeldungEingabe, kontext: VorlagenKontext): ZunderAufgabe {
  const modul = findModule(eingabe.modulKey);
  const link = seitenlink(eingabe.seite);
  const version =
    kontext.revision === "unbekannt"
      ? kontext.version
      : `${kontext.version} (${code(kontext.revision.slice(0, 7))})`;
  const browser = [
    kurzerBrowser(eingabe.browser),
    eingabe.fenster,
    eingabe.thema === "dark" ? "Dunkel" : eingabe.thema === "light" ? "Hell" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const kopf = [
    `**Gemeldet von:** ${maskiere(kontext.name ?? "") || "unbekannt"} · **Art:** ${ART[eingabe.art]}`,
    `**Modul:** ${modul ? `${modul.title} (${code(modul.key)})` : "unbekannt"} · **Seite:** ${code(seitenmuster(eingabe.seite))}`,
    `**Version:** ${version} · **Zeit:** ${ZEIT.format(kontext.jetzt)}`,
    `**Browser:** ${browser}`,
    `**Eingang:** iuk-suite, Rückmeldung ${code(eingabe.id)}`,
  ].join("  \n");

  return {
    external_id: eingabe.id,
    title: eingabe.titel,
    description: eingabe.text ? `${kopf}\n\n---\n\n${alsZitat(eingabe.text)}` : kopf,
    ...(link ? { links: [{ url: link, title: "Gemeldet auf" }] } : {}),
  };
}
