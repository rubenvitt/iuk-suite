/**
 * ETIKETTEN ALS PNG für den Etikettendrucker. Gezeichnet wird auf einer Leinwand im Browser, weil dort die Hausschrift
 * geladen ist. Der Drucker kennt nur ein Format: JEDES Etikett ist 37 × 23,8 mm groß (quer, 300 dpi), Ort wie Fach.
 */
export const PNG_BREITE = 437;
export const PNG_HOEHE = 281;
/** Ein Millimeter: so viel Versatz verzeiht das Etikett beim Druck. */
const RAND = 12;
/** Weiße Felder um den QR-Code, wie `qrcode` sie ohne Angabe schreibt. */
const RUHE = 4;

export type OrtEtikett = {
  art: "ort"; name: string; unterscheidung: string | null;
  /** Startadresse zum Eintippen, ohne Code die volle Ortsadresse. */
  adresse: string;
  code: string | null;
  /** Das `<svg>` aus dem Serializer von `qrcode`. */
  qr: string;
};
export type FachEtikett = { art: "fach"; name: string };
export type Etikett = OrtEtikett | FachEtikett;

/** Ein Gedankenstrich bleibt am Wort davor, sonst steht er allein in einer Zeile. */
const strichAmWort = (name: string) => name.replace(/ ([–-]) /g, "\u00a0$1 ");

/** Was die Textrechnung von der Leinwand braucht: wie breit ist dieser Text in der gesetzten Schrift? */
type Messen = (text: string) => number;

/** Bricht an Leerzeichen um, ein zu langes Wort zusätzlich mittendrin. `gebrochen` sagt, ob das nötig war. */
export function umbrechen(text: string, breite: number, messen: Messen): { zeilen: string[]; gebrochen: boolean } {
  const zeilen: string[] = [];
  let zeile = "", gebrochen = false;
  for (const wort of text.trim().split(/[ \n\t]+/)) {
    const weiter = zeile ? `${zeile} ${wort}` : wort;
    if (messen(weiter) <= breite) { zeile = weiter; continue; }
    if (zeile) zeilen.push(zeile);
    zeile = "";
    for (const zeichen of wort) {
      if (zeile && messen(zeile + zeichen) > breite) { zeilen.push(zeile); zeile = ""; gebrochen = true; }
      zeile += zeichen;
    }
  }
  return { zeilen: [...zeilen, zeile], gebrochen };
}

const ZEILE = 1.1;

/**
 * Der Name, so groß er ins Feld passt. Ein Wort bricht erst mittendrin, wenn es auch in kleiner Schrift nicht auf eine
 * Zeile geht; in der kleinsten Schrift endet ein zu langer Name sichtbar auf „…“.
 */
export function einpassen(
  text: string, feld: { breite: number; hoehe: number; max: number; min: number }, messenIn: (px: number) => Messen,
): { px: number; zeilen: string[] } {
  for (const brechen of [false, true]) {
    for (let px = feld.max; px >= feld.min; px -= 2) {
      const messen = messenIn(px);
      const u = umbrechen(text, feld.breite, messen);
      if (u.zeilen.length * px * ZEILE > feld.hoehe || (u.gebrochen && !brechen)) continue;
      // Gleichmäßige Zeilen: so schmal, wie es ohne eine weitere Zeile geht.
      let zeilen = u.zeilen;
      for (let b = feld.breite - 8; zeilen.length > 1 && !u.gebrochen; b -= 8) {
        const enger = umbrechen(text, b, messen);
        if (enger.gebrochen || enger.zeilen.length > zeilen.length) break;
        zeilen = enger.zeilen;
      }
      return { px, zeilen };
    }
  }
  const messen = messenIn(feld.min);
  const zeilen = umbrechen(text, feld.breite, messen).zeilen.slice(0, Math.floor(feld.hoehe / (feld.min * ZEILE)));
  let letzte = zeilen.pop()!;
  while (messen(`${letzte}…`) > feld.breite) letzte = letzte.slice(0, -1);
  return { px: feld.min, zeilen: [...zeilen, `${letzte.trimEnd()}…`] };
}

/** `pHYs` mit 11811 Punkten je Meter (300 dpi) samt Prüfsumme: erst damit hat das Bild die Größe des Etiketts. */
const PHYS = [0, 0, 0, 9, 112, 72, 89, 115, 0, 0, 46, 35, 0, 0, 46, 35, 1, 120, 165, 63, 118];
/** Signatur (8) und der immer gleich lange Kopf `IHDR` (25). */
const NACH_KOPF = 33;

export const mit300dpi = (png: Uint8Array<ArrayBuffer>): Blob =>
  new Blob([png.slice(0, NACH_KOPF), new Uint8Array(PHYS), png.slice(NACH_KOPF)], { type: "image/png" });

const schrift = (variable: string) => getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || "sans-serif";

async function qrBild(svg: string): Promise<{ bild: HTMLImageElement; felder: number }> {
  const felder = Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1]);
  const bild = new Image();
  // Ohne Breite und Höhe zeichnet Firefox ein SVG gar nicht auf die Leinwand.
  const mitMass = svg.replace("<svg", `<svg width="${felder * 10}" height="${felder * 10}"`);
  bild.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(mitMass)}`;
  await bild.decode();
  return { bild, felder };
}

export async function etikettPng(e: Etikett): Promise<Blob> {
  const fliess = schrift("--font-body"), mono = schrift("--font-mono");
  // Eine Leinwand wartet nicht auf die Schrift, sie nimmt still eine andere.
  // Nur die erste Familie: die Ersatzschrift von `next/font` verweist auf Arial, und `load` scheitert, wo es die nicht gibt
  // (Linux, Android). Scheitert auch die erste, zählt das Etikett mehr als die Schrift.
  const [f, m] = [fliess, mono].map((s) => s.split(",")[0]!);
  await Promise.allSettled([`700 40px ${f}`, `700 40px ${m}`, `400 40px ${m}`].map((s) => document.fonts.load(s)));

  const leinwand = document.createElement("canvas");
  leinwand.width = PNG_BREITE;
  leinwand.height = PNG_HOEHE;
  const c = leinwand.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, leinwand.width, leinwand.height);
  c.fillStyle = "#000";
  c.textBaseline = "middle";

  const messenIn = (font: (px: number) => string) => (px: number): Messen => {
    c.font = font(px);
    return (text) => c.measureText(text).width;
  };
  /** Zeichnet den Text mittig ins Feld. */
  const setze = (
    text: string, font: (px: number) => string,
    feld: { links: number; oben: number; breite: number; hoehe: number; max: number; min: number },
  ) => {
    const { px, zeilen } = einpassen(text, feld, messenIn(font));
    c.font = font(px);
    c.textAlign = "center";
    const start = feld.oben + (feld.hoehe - zeilen.length * px * ZEILE) / 2;
    zeilen.forEach((z, i) => c.fillText(z, feld.links + feld.breite / 2, start + (i + 0.5) * px * ZEILE));
  };
  const fett = (px: number) => `700 ${px}px ${fliess}`;
  const innen = { links: RAND, oben: RAND, breite: PNG_BREITE - 2 * RAND, hoehe: PNG_HOEHE - 2 * RAND };

  if (e.art === "fach") {
    setze(strichAmWort(e.name), fett, { ...innen, max: 130, min: 24 });
  } else {
    // Oben der Name, darunter links der QR-Code, rechts Adresse und Code zum Abtippen.
    setze([strichAmWort(e.name), e.unterscheidung].filter(Boolean).join(" · "), fett, { ...innen, hoehe: 68, max: 60, min: 18 });
    const { bild, felder } = await qrBild(e.qr);
    // Ganze Punkte je Feld, sonst werden die Kästchen ungleich breit.
    const punkt = Math.floor(190 / (felder - 2 * RUHE));
    const kante = punkt * (felder - 2 * RUHE);
    const oben = PNG_HOEHE - RAND - kante;
    c.imageSmoothingEnabled = false;
    // Die Ruhezone des Bildes liegt im Rand des Etiketts, so bleibt die Fläche den Kästchen.
    c.drawImage(bild, RAND - RUHE * punkt, oben - RUHE * punkt, punkt * felder, punkt * felder);
    const links = RAND + kante + RUHE * punkt;
    const rechts = { links, breite: PNG_BREITE - RAND - links };
    const mager = (px: number) => `400 ${px}px ${mono}`;
    if (e.code) {
      // Umbruch nach dem ersten Punkt und nach jedem zweiten Block: nur so wird beides groß genug zum Abtippen.
      setze(e.adresse.replace(".", ". "), mager, { ...rechts, oben, hoehe: 48, max: 24, min: 12 });
      setze(e.code.replace(/((?:[^-]+-){2})(?=.)/g, "$1 "), (px) => `700 ${px}px ${mono}`, { ...rechts, oben: oben + 50, hoehe: kante - 50, max: 40, min: 16 });
    } else {
      setze(e.adresse, mager, { ...rechts, oben, hoehe: kante, max: 24, min: 12 });
    }
  }

  // Nur Schwarz und Weiß: aus Grau macht ein Thermodrucker Punkte.
  const punkte = c.getImageData(0, 0, leinwand.width, leinwand.height);
  for (let i = 0; i < punkte.data.length; i += 4) {
    punkte.data[i] = punkte.data[i + 1] = punkte.data[i + 2] = punkte.data[i]! < 128 ? 0 : 255;
  }
  c.putImageData(punkte, 0, 0);

  const roh = await new Promise<Blob | null>((fertig) => leinwand.toBlob(fertig, "image/png"));
  if (!roh) throw new Error("Die Leinwand lieferte kein PNG.");
  return mit300dpi(new Uint8Array(await roh.arrayBuffer()));
}

export const dateiname = (e: Etikett): string => `${e.art === "ort" ? "Ort" : "Fach"} ${e.name.replace(/[\\/:*?"<>|]+/g, "-")}.png`;

/** Am Telefon über das Teilen-Menü (dort liegen „Bilder sichern“ und die Drucker-App), sonst als Downloads. */
export async function gibAus(dateien: File[]): Promise<void> {
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: dateien })) {
    try {
      await navigator.share({ files: dateien });
      return;
    } catch (fehler) {
      if ((fehler as Error).name === "AbortError") return;
    }
  }
  for (const datei of dateien) {
    const url = URL.createObjectURL(datei);
    const a = document.createElement("a");
    a.href = url;
    a.download = datei.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    // Ohne Pause verschluckt Chrome Downloads, die im selben Takt kommen.
    await new Promise((weiter) => setTimeout(weiter, 200));
  }
}
