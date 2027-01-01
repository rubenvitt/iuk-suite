// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { clickElement, exists, fillElement, mount, query, queryAll, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";
import type { Frage } from "../../_lib/umfrage/fragen";

/**
 * Das Umfrageformular ist die eine öffentliche Fläche der Umfrage — und dieselbe Komponente steht im Baukasten
 * als Vorschau. Geprüft wird, was eine Antwort verlieren oder verfälschen könnte: Pflicht und Sprung zur ersten
 * Lücke, die Umwandlung der Eingaben in die Werte, die `pruefeAntworten` erwartet, dass die Vorschau nie sendet,
 * und der Merker „schon teilgenommen".
 *
 * Die Action ist gemockt (Falle 9: sie wird direkt importiert, nicht als Prop gereicht).
 */
const abgeben = vi.hoisted(() => vi.fn());
vi.mock("../../_actions/umfrage", () => ({ antwortAbgeben: abgeben }));

const { Formular, leseZahl, merkerSchluessel } = await import("./Formular");

const GEHEIMNIS = "A".repeat(24);

const FRAGEN: Frage[] = [
  { id: "f-name", art: "kurztext", titel: "Wie heißt deine Gruppe?", pflicht: false },
  { id: "f-abschnitt", art: "abschnitt", titel: "Zum Abend", pflicht: false },
  {
    id: "f-abend",
    art: "einfach",
    titel: "Wie war der Abend?",
    pflicht: true,
    optionen: [
      { id: "o-gut", text: "Gut" },
      { id: "o-schlecht", text: "Schlecht" },
    ],
    sonstiges: true,
  },
  { id: "f-wieder", art: "janein", titel: "Kommst du wieder?", pflicht: true },
  { id: "f-note", art: "skala", titel: "Wie zufrieden bist du?", pflicht: false, skala: { bis: 5, links: "gar nicht", rechts: "sehr" } },
  { id: "f-zahl", art: "zahl", titel: "Wie viele Stunden?", pflicht: false, min: 0 },
  {
    id: "f-themen",
    art: "mehrfach",
    titel: "Welche Themen?",
    pflicht: false,
    max: 2,
    optionen: [
      { id: "t-funk", text: "Funk" },
      { id: "t-san", text: "Sanität" },
      { id: "t-tech", text: "Technik" },
    ],
  },
  {
    id: "f-ort",
    art: "liste",
    titel: "Wo?",
    pflicht: false,
    optionen: [
      { id: "l-nord", text: "Nord" },
      { id: "l-sued", text: "Süd" },
    ],
  },
  { id: "f-tag", art: "datum", titel: "Wann passt es?", pflicht: false },
  { id: "f-lang", art: "langtext", titel: "Was noch?", pflicht: false },
];

function formular(props: Partial<Parameters<typeof Formular>[0]> = {}) {
  return (
    <Formular
      fragen={FRAGEN}
      einleitung="Fünf Minuten, anonym."
      abschluss="Danke fürs Mitmachen!"
      geheimnis={GEHEIMNIS}
      siteKey={null}
      {...props}
    />
  );
}

function knopf(text: string): HTMLButtonElement {
  const k = queryAll<HTMLButtonElement>("button").find((b) => b.textContent?.trim() === text);
  if (!k) throw new Error(`Knopf nicht gefunden: ${text}`);
  return k;
}

function frage(id: string): HTMLElement {
  return query(`[data-frage="${id}"]`);
}

/** Die Tippfläche mit diesem Text innerhalb einer Frage (ein `<label>` um ein verstecktes Eingabefeld). */
function flaeche(frageId: string, text: string): HTMLInputElement {
  const label = Array.from(frage(frageId).querySelectorAll("label")).find((l) => l.textContent?.trim().startsWith(text));
  const input = label?.querySelector("input");
  if (!input) throw new Error(`Tippfläche nicht gefunden: ${frageId} / ${text}`);
  return input;
}

async function waehle(frageId: string, text: string) {
  await clickElement(flaeche(frageId, text));
}

async function waehleListe(frageId: string, wert: string) {
  const sel = frage(frageId).querySelector("select")!;
  await act(async () => {
    sel.value = wert;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function gesendet(): { geheimnis: string; fd: FormData; antworten: unknown } {
  expect(abgeben).toHaveBeenCalledTimes(1);
  const [geheimnis, fd] = abgeben.mock.calls[0] as [string, FormData];
  return { geheimnis, fd, antworten: JSON.parse(fd.get("antworten") as string) };
}

beforeEach(() => {
  abgeben.mockReset();
  abgeben.mockResolvedValue({ ok: true, daten: null });
  window.localStorage.clear();
  // jsdom kennt kein Scrollen.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(async () => {
  await unmount();
});

describe("Darstellung", () => {
  it("zeigt Einleitung, jede Frage, Pflicht als Wort und den Honigtopf `webseite`", async () => {
    await mount(formular());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Fünf Minuten, anonym.");
    for (const f of FRAGEN) expect(text).toContain(f.titel);
    expect(frage("f-abend").textContent).toContain("Pflicht");
    expect(frage("f-name").textContent).not.toContain("Pflicht");
    expect(query<HTMLInputElement>('input[name="webseite"]').tabIndex).toBe(-1);
    // Auswahlliste nativ, Datum nativ, Skala mit Endbeschriftungen.
    expect(frage("f-ort").querySelector("select")).not.toBeNull();
    expect(frage("f-tag").querySelector('input[type="date"]')).not.toBeNull();
    expect(frage("f-note").textContent).toContain("gar nicht");
    expect(frage("f-note").textContent).toContain("sehr");
    expect(frage("f-note").querySelectorAll('input[type="radio"]')).toHaveLength(5);
  });

  it("Zwischenüberschrift ist eine Überschrift, keine Frage", async () => {
    await mount(formular());
    expect(exists('[data-frage="f-abschnitt"]')).toBe(false);
    expect(queryAll("h2").some((h) => h.textContent === "Zum Abend")).toBe(true);
  });
});

describe("Absenden", () => {
  it("ohne Pflichtantwort: Meldung an jeder Lücke, Fokus auf der ersten, nichts gesendet", async () => {
    await mount(formular());
    await submitForm();
    expect(abgeben).not.toHaveBeenCalled();
    expect(frage("f-abend").textContent).toContain("Bitte beantworte diese Frage.");
    expect(frage("f-wieder").textContent).toContain("Bitte beantworte diese Frage.");
    expect(frage("f-name").textContent).not.toContain("Bitte beantworte");
    // Fokus auf dem ersten Feld der ersten Lücke, und die Frage ist als ungültig markiert.
    expect(frage("f-abend").contains(document.activeElement)).toBe(true);
    expect(flaeche("f-abend", "Gut").getAttribute("aria-invalid")).toBe("true");
    expect(flaeche("f-abend", "Gut").getAttribute("aria-describedby")).toContain("fehler");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    // Der Knopf bleibt aktiv (README, Formulare 1).
    expect(knopf("Antworten absenden").disabled).toBe(false);
  });

  it("eine beantwortete Lücke verliert ihre Meldung sofort", async () => {
    await mount(formular());
    await submitForm();
    await waehle("f-abend", "Gut");
    expect(frage("f-abend").textContent).not.toContain("Bitte beantworte diese Frage.");
    expect(frage("f-wieder").textContent).toContain("Bitte beantworte diese Frage.");
  });

  it("wandelt jede Eingabe in den Wert, den die Prüfung erwartet, und sendet genau einmal", async () => {
    await mount(formular());
    await fillElement(frage("f-name").querySelector("input")!, "  Gruppe Nord ");
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Nein");
    await waehle("f-note", "4");
    await fillElement(frage("f-zahl").querySelector("input")!, "2,5");
    await waehle("f-themen", "Funk");
    await waehle("f-themen", "Technik");
    await waehleListe("f-ort", "l-sued");
    await fillElement(frage("f-tag").querySelector("input")!, "2027-01-15");
    await submitForm();

    const { geheimnis, fd, antworten } = gesendet();
    expect(geheimnis).toBe(GEHEIMNIS);
    expect(antworten).toEqual({
      "f-name": "Gruppe Nord",
      "f-abend": "o-gut",
      "f-wieder": false,
      "f-note": 4,
      "f-zahl": 2.5,
      "f-themen": ["t-funk", "t-tech"],
      "f-ort": "l-sued",
      "f-tag": "2027-01-15",
    });
    expect(fd.get("webseite")).toBe("");
    expect(document.body.textContent).toContain("Danke fürs Mitmachen!");
    expect(exists("form")).toBe(false);
  });

  it("Sonstiges: eigene Angabe wird mitgeschickt, leer zählt als Lücke", async () => {
    await mount(formular());
    await waehle("f-abend", "Sonstiges");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(abgeben).not.toHaveBeenCalled();
    expect(frage("f-abend").textContent).toContain("Bitte trage ein, was du meinst.");
    await fillElement(frage("f-abend").querySelector<HTMLInputElement>('input[type="text"]')!, "Lang");
    await submitForm();
    expect(gesendet().antworten).toEqual({ "f-abend": { option: "sonstiges", sonstiges: "Lang" }, "f-wieder": true });
  });

  it("Zahl: Tausenderpunkt wird nicht still zum Dezimalpunkt", async () => {
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await fillElement(frage("f-zahl").querySelector("input")!, "1.000");
    await submitForm();
    expect(gesendet().antworten).toMatchObject({ "f-zahl": 1000 });
  });

  it("Zahl: Unlesbares meldet „Bitte gib eine Zahl ein.“ statt zu raten", async () => {
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await fillElement(frage("f-zahl").querySelector("input")!, "1,2,3");
    await submitForm();
    expect(abgeben).not.toHaveBeenCalled();
    expect(frage("f-zahl").textContent).toContain("Bitte gib eine Zahl ein.");
  });

  it("Sonstiges ohne Angabe: Fokus im Textfeld, nicht auf der Fläche", async () => {
    await mount(formular());
    await waehle("f-abend", "Sonstiges");
    await waehle("f-wieder", "Ja");
    flaeche("f-abend", "Gut").focus();
    await submitForm();
    expect(document.activeElement).toBe(frage("f-abend").querySelector('input[type="text"]'));
  });

  it("Server meldet eine Frage, die hier nicht steht: allgemeine Meldung statt Zähler ohne Ziel", async () => {
    abgeben.mockResolvedValue({ ok: false, fehler: "Die Fragen haben sich inzwischen geändert.", felder: { "f-weg": "Bitte beantworte diese Frage." } });
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(query('[role="alert"]').textContent).toContain("Die Fragen haben sich inzwischen geändert.");
    expect(document.body.textContent).not.toContain("fehlt noch etwas");
  });

  it("Mehrfachauswahl: am Höchstwert sind die übrigen Flächen gesperrt", async () => {
    await mount(formular());
    await waehle("f-themen", "Funk");
    await waehle("f-themen", "Sanität");
    expect(flaeche("f-themen", "Technik").disabled).toBe(true);
    await waehle("f-themen", "Funk");
    expect(flaeche("f-themen", "Technik").disabled).toBe(false);
  });

  it("nichts beantwortet (nur freiwillige Fragen): Hinweis, nichts gesendet", async () => {
    await mount(formular({ fragen: FRAGEN.filter((f) => !f.pflicht) }));
    await submitForm();
    expect(abgeben).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Bitte beantworte mindestens eine Frage.");
  });

  it("Meldungen des Servers je Frage landen an der Frage; die Eingaben bleiben stehen", async () => {
    abgeben.mockResolvedValue({ ok: false, fehler: "Die Fragen haben sich inzwischen geändert.", felder: { "f-wieder": "Bitte wähle Ja oder Nein." } });
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(frage("f-wieder").textContent).toContain("Bitte wähle Ja oder Nein.");
    expect(flaeche("f-abend", "Gut").checked).toBe(true);
    expect(window.localStorage.getItem(merkerSchluessel(GEHEIMNIS))).toBeNull();
  });

  it("allgemeine Ablehnung (z. B. beendet) steht über dem Knopf; Verbindungsfehler ebenso", async () => {
    abgeben.mockResolvedValueOnce({ ok: false, fehler: "Diese Umfrage ist beendet." });
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(query('[role="alert"]').textContent).toContain("Diese Umfrage ist beendet.");

    abgeben.mockRejectedValueOnce(new Error("offline"));
    await submitForm();
    expect(query('[role="alert"]').textContent).toContain("nicht angekommen");
    expect(flaeche("f-abend", "Gut").checked).toBe(true);
  });
});

describe("Vorschau", () => {
  it("sendet nie, zeigt aber Prüfung und Abschluss wie echt", async () => {
    await mount(formular({ vorschau: true, geheimnis: undefined }));
    await submitForm();
    expect(frage("f-abend").textContent).toContain("Bitte beantworte diese Frage.");
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(abgeben).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Danke fürs Mitmachen!");
    expect(document.body.textContent).toContain("Vorschau");
    expect(document.body.textContent).toContain("So endet die Umfrage.");
    expect(document.body.textContent).not.toContain("Deine Antworten sind angekommen.");
    await clickElement(knopf("Vorschau neu starten"));
    expect(exists("form")).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it("zeigt keinen Merker-Hinweis, auch wenn einer gesetzt ist", async () => {
    window.localStorage.setItem(merkerSchluessel(GEHEIMNIS), "1");
    await mount(formular({ vorschau: true }));
    expect(document.body.textContent).not.toContain("Du hast schon teilgenommen.");
  });
});

describe("Merker „schon teilgenommen“", () => {
  it("nach dem Absenden gesetzt", async () => {
    await mount(formular());
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(window.localStorage.getItem(merkerSchluessel(GEHEIMNIS))).not.toBeNull();
    expect(merkerSchluessel(GEHEIMNIS)).toBe(`abstimmen:teilgenommen:${GEHEIMNIS}`);
  });

  it("beim nächsten Besuch: Hinweis statt Formular, „Trotzdem noch einmal antworten“ öffnet es", async () => {
    window.localStorage.setItem(merkerSchluessel(GEHEIMNIS), "1");
    await mount(formular());
    expect(document.body.textContent).toContain("Du hast schon teilgenommen.");
    expect(exists("form")).toBe(false);
    await clickElement(knopf("Trotzdem noch einmal antworten"));
    expect(exists("form")).toBe(true);
  });

  it("nach „Trotzdem“ und erneutem Absenden steht der Abschluss, nicht wieder der Hinweis", async () => {
    window.localStorage.setItem(merkerSchluessel(GEHEIMNIS), "1");
    await mount(formular());
    await clickElement(knopf("Trotzdem noch einmal antworten"));
    await waehle("f-abend", "Gut");
    await waehle("f-wieder", "Ja");
    await submitForm();
    expect(abgeben).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Danke fürs Mitmachen!");
    expect(document.body.textContent).not.toContain("Du hast schon teilgenommen.");
  });
});

describe("leseZahl", () => {
  it.each([
    ["1.000", 1000],
    ["2,5", 2.5],
    ["2.5", 2.5],
    ["1 000", 1000],
    ["1.000,5", 1000.5],
    ["-1.250.000", -1250000],
    ["0,75", 0.75],
    [",5", 0.5],
    ["42", 42],
    // Eine führende Null ist nie eine Tausendergruppe: „0.250“ ist ein Viertel, nicht 250 (Abschlussreview).
    ["0.250", 0.25],
    ["-0.500", -0.5],
  ])("%s → %s", (text, zahl) => {
    expect(leseZahl(text)).toBe(zahl);
  });

  it.each(["1,2,3", "1.00,5", "abc", "1.2.3", "", "1e5"])("%s → null", (text) => {
    expect(leseZahl(text)).toBeNull();
  });
});
