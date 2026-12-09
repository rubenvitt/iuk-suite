// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { clickElement, exists, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import type { Kandidat } from "../_lib/wahl/abfragen";
import { erzeugeAuszaehlschluessel, oeffneMitZettelSchluessel, zettelSchluessel } from "../_lib/wahl/urne/krypto";

/**
 * Der Stimmzettel ist der eine Bildschirm, den jede wählende Person sieht. Geprüft wird, was eine Stimme
 * verfälschen oder das Wahlgeheimnis brechen könnte: Zahl der Namen, Bestätigung vor dem Abschicken, und
 * dass den Browser nur die Chiffre verlässt — nie ein Name, nie eine Kandidaten-ID.
 *
 * Die Action ist gemockt (Falle 9: sie wird direkt importiert, nicht als Prop gereicht).
 */
const abgeben = vi.hoisted(() => vi.fn());
vi.mock("../_actions/wahl", () => ({ stimmeAbgeben: abgeben }));

const { Stimmzettel, ZUSAGE, KEINE_VERBINDUNG, WOHL_ANGEKOMMEN, UNKLAR } = await import("./Stimmzettel");
const { warOhneAntwort } = await import("./ohneAntwort");

const CODE = "K7QM-3XRP-9TDF";
const WAHL_ID = "wahl-1";
const KANDIDATEN: Kandidat[] = [
  { id: "k-anna", name: "Anna", zusatz: "Gruppe Nord" },
  { id: "k-ben", name: "Ben", zusatz: null },
  { id: "k-clara", name: "Clara", zusatz: null },
];

let schluessel: { oeffentlich: string; privat: string };

beforeAll(async () => {
  // jsdom bringt `crypto.subtle` nicht in jeder Fassung mit; der Browser hat es immer.
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  }
  schluessel = await erzeugeAuszaehlschluessel();
});

beforeEach(() => {
  window.sessionStorage.clear();
  abgeben.mockReset();
  abgeben.mockResolvedValue({ ok: true, daten: null });
});

afterEach(async () => {
  await unmount();
});

function auswahl(plaetze = 2) {
  return (
    <Stimmzettel
      code={CODE}
      wahlId={WAHL_ID}
      art="auswahl"
      plaetze={plaetze}
      kandidaten={KANDIDATEN}
      oeffentlicherSchluessel={schluessel.oeffentlich}
    />
  );
}

function einzeln() {
  return (
    <Stimmzettel
      code={CODE}
      wahlId={WAHL_ID}
      art="einzeln"
      plaetze={2}
      kandidaten={KANDIDATEN.slice(0, 2)}
      oeffentlicherSchluessel={schluessel.oeffentlich}
    />
  );
}

function knopf(text: string): HTMLButtonElement {
  const k = queryAll<HTMLButtonElement>("button").find((b) => b.textContent?.trim() === text);
  if (!k) throw new Error(`Knopf nicht gefunden: ${text}`);
  return k;
}

function name(n: string): HTMLInputElement {
  const label = queryAll<HTMLLabelElement>("label").find((l) => l.textContent?.includes(n));
  const input = label?.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error(`Feld nicht gefunden: ${n}`);
  return input;
}

function votum(person: string, wert: "Ja" | "Nein" | "Enthaltung"): HTMLInputElement {
  const gruppe = queryAll<HTMLFieldSetElement>("fieldset").find((f) => f.querySelector("legend")?.textContent?.includes(person));
  const label = Array.from(gruppe?.querySelectorAll("label") ?? []).find((l) => l.textContent?.trim() === wert);
  const input = label?.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error(`Votum nicht gefunden: ${person} ${wert}`);
  return input;
}

// Die echte Verschlüsselung (WebCrypto) braucht unter voller Parallellast mehr als die 1 s, die `vi.waitFor`
// sonst gibt — daher großzügig warten (einmal so rot gelaufen, Abschlussreview).
const KRYPTO_WARTEN = { timeout: 15_000, interval: 25 };
const KRYPTO_TEST = 30_000;

async function bestaetigeUndWarte() {
  await clickElement(knopf("Stimme abgeben"));
  await clickElement(knopf("Ja, abgeben"));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Deine Stimme ist gezählt."), KRYPTO_WARTEN);
}

describe("Stimmzettel: Auswahl von Namen", () => {
  it("lässt ohne Auswahl nicht abgeben und sagt sichtbar, warum", async () => {
    await mount(auswahl());
    expect(knopf("Stimme abgeben").disabled).toBe(true);
    expect(document.body.textContent).toContain("Wähle mindestens einen Namen oder Enthaltung.");
  });

  it("zählt herunter und sperrt bei 2 Plätzen den dritten Namen", async () => {
    await mount(auswahl(2));
    expect(query("[data-zaehler]").textContent).toBe("noch 2 von 2");
    await clickElement(name("Anna"));
    expect(query("[data-zaehler]").textContent).toBe("noch 1 von 2");
    await clickElement(name("Ben"));
    expect(query("[data-zaehler]").textContent).toBe("noch 0 von 2");

    expect(name("Clara").disabled).toBe(true);
    await clickElement(name("Clara"));
    expect(name("Clara").checked).toBe(false);
    expect(knopf("Stimme abgeben").disabled).toBe(false);

    // Einen abwählen gibt den dritten wieder frei.
    await clickElement(name("Ben"));
    expect(name("Clara").disabled).toBe(false);
  });

  it("Enthaltung und Namen schließen einander aus", async () => {
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(name("Enthaltung"));
    expect(name("Anna").checked).toBe(false);
    expect(name("Enthaltung").checked).toBe(true);
    await clickElement(name("Ben"));
    expect(name("Enthaltung").checked).toBe(false);
    expect(name("Ben").checked).toBe(true);
  });

  it("die Bestätigung zeigt die gewählten Namen, „Ändern“ führt zurück", async () => {
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(name("Ben"));
    await clickElement(knopf("Stimme abgeben"));

    const blatt = query('[role="dialog"]');
    expect(blatt.textContent).toContain("Deine Stimme: Anna, Ben — abgeben?");
    expect(abgeben).not.toHaveBeenCalled();

    await clickElement(knopf("Ändern"));
    expect(exists('[role="dialog"]')).toBe(false);
    expect(name("Anna").checked).toBe(true);
  });

  it("schickt nur die Chiffre — nie Namen oder IDs — und sie enthält genau die Wahl", async () => {
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(name("Ben"));
    await bestaetigeUndWarte();

    expect(abgeben).toHaveBeenCalledTimes(1);
    const [code, chiffre] = abgeben.mock.calls[0] as [string, string];
    expect(code).toBe(CODE);
    expect(chiffre.startsWith("v1.")).toBe(true);
    for (const verraeterisch of ["Anna", "Ben", "k-anna", "k-ben", "gewaehlt"]) {
      expect(chiffre).not.toContain(verraeterisch);
    }

    const roh = await zettelSchluessel(chiffre, schluessel.privat, WAHL_ID);
    expect(roh).not.toBeNull();
    const zettel = await oeffneMitZettelSchluessel(chiffre, roh!);
    expect(zettel).toEqual({ art: "auswahl", gewaehlt: ["k-anna", "k-ben"] });
  }, KRYPTO_TEST);

  it("Enthaltung geht als Enthaltung in die Urne", async () => {
    await mount(auswahl(1));
    await clickElement(name("Enthaltung"));
    await clickElement(knopf("Stimme abgeben"));
    expect(query('[role="dialog"]').textContent).toContain("Deine Stimme: Enthaltung — abgeben?");
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(abgeben).toHaveBeenCalledTimes(1));
    const chiffre = abgeben.mock.calls[0][1] as string;
    const roh = await zettelSchluessel(chiffre, schluessel.privat, WAHL_ID);
    expect(await oeffneMitZettelSchluessel(chiffre, roh!)).toEqual({ art: "auswahl", enthaltung: true });
  });

  it("nach der Abgabe ist der Zettel weg, und der Code landet nie in einer Adresse oder im Verlauf", async () => {
    window.history.replaceState(null, "", "/w");
    const ersetze = vi.spyOn(window.history, "replaceState");
    const lege = vi.spyOn(window.history, "pushState");
    await mount(auswahl(2));
    await clickElement(name("Clara"));
    await bestaetigeUndWarte();

    for (const aufruf of [...ersetze.mock.calls, ...lege.mock.calls]) expect(String(aufruf[2])).not.toContain(CODE);
    expect(window.location.href).not.toContain(CODE);
    expect(exists("form")).toBe(false);
    ersetze.mockRestore();
    lege.mockRestore();
  });

  it("zeigt die Meldung des Servers, wenn der Code schon benutzt wurde", async () => {
    abgeben.mockResolvedValue({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Dieser Code wurde schon benutzt."));
    expect(document.body.textContent).not.toContain("Deine Stimme ist gezählt.");
    // Endgültig: der Stimmzettel ist weg, nichts lädt zum Wiederholen ein.
    expect(exists("form")).toBe(false);
  });

  it("eine vorübergehende Meldung lässt den Stimmzettel stehen", async () => {
    abgeben.mockResolvedValue({ ok: false, fehler: "Zu viele Versuche. Bitte warte ein paar Minuten." });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(query('[role="alert"]').textContent).toContain("Zu viele Versuche."));
    expect(name("Anna").checked).toBe(true);
    expect(knopf("Stimme abgeben").disabled).toBe(false);
  });

  it("bricht die Verbindung ab, bleibt die Auswahl stehen — und die Meldung sagt ehrlich, was wir nicht wissen", async () => {
    abgeben.mockRejectedValue(new Error("Failed to fetch"));
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(exists('[role="alert"]')).toBe(true), KRYPTO_WARTEN);
    expect(query('[role="alert"]').textContent).toBe(KEINE_VERBINDUNG);
    expect(KEINE_VERBINDUNG).toContain("Wir wissen nicht, ob deine Stimme angekommen ist.");
    expect(KEINE_VERBINDUNG).toContain("doppelt zählt sie nie");
    expect(name("Anna").checked).toBe(true);
  }, KRYPTO_TEST);

  it("verlorene Antwort: kommt danach „schon benutzt“, beruhigt der Zettel statt abzuweisen", async () => {
    // Erster Versuch: die Action lief durch, die Antwort ging verloren. Zweiter: der Code ist verbraucht.
    abgeben.mockRejectedValueOnce(new Error("Failed to fetch"));
    abgeben.mockResolvedValueOnce({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(query('[role="alert"]').textContent).toBe(KEINE_VERBINDUNG), KRYPTO_WARTEN);

    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(document.body.textContent).toContain(WOHL_ANGEKOMMEN), KRYPTO_WARTEN);

    expect(abgeben).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).not.toContain("Dieser Code wurde schon benutzt.");
    // Ruhig: kein Alarm, dasselbe Zeichen wie nach einer gezählten Stimme, kein Weg zurück zum Zettel.
    expect(exists('[role="alert"]')).toBe(false);
    expect(exists("svg circle")).toBe(true);
    expect(exists("form")).toBe(false);
  }, KRYPTO_TEST);

  it("verlorene Antwort vor Fristende: „Wahl beendet“ danach ist kein Nein, sondern „wir wissen es nicht“", async () => {
    abgeben.mockRejectedValueOnce(new Error("Failed to fetch"));
    abgeben.mockResolvedValueOnce({ ok: false, fehler: "Die Wahl ist beendet." });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(query('[role="alert"]').textContent).toBe(KEINE_VERBINDUNG), KRYPTO_WARTEN);
    // Das Neuladen erkennt denselben Code wieder, ohne dass er irgendwo steht.
    expect(await warOhneAntwort(CODE.toLowerCase().replace(/-/g, " "))).toBe(true);
    expect(await warOhneAntwort("AAAA-BBBB-CCCC")).toBe(false);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(CODE.slice(0, 4));

    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(document.body.textContent).toContain(UNKLAR), KRYPTO_WARTEN);
    expect(document.body.textContent).not.toContain("Es werden keine Stimmen mehr angenommen.");
    expect(exists('[role="alert"]')).toBe(false);
    expect(exists("form")).toBe(false);
  }, KRYPTO_TEST);

  it("eine gezählte Stimme löscht die Marke der verlorenen Antwort", async () => {
    abgeben.mockRejectedValueOnce(new Error("Failed to fetch"));
    abgeben.mockResolvedValueOnce({ ok: true, daten: null });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(query('[role="alert"]').textContent).toBe(KEINE_VERBINDUNG), KRYPTO_WARTEN);
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Deine Stimme ist gezählt."), KRYPTO_WARTEN);
    expect(await warOhneAntwort(CODE)).toBe(false);
  }, KRYPTO_TEST);

  it("ohne vorherigen Verbindungsabbruch bleibt „schon benutzt“ die Abweisung", async () => {
    abgeben.mockResolvedValueOnce({ ok: false, fehler: "Zu viele Versuche. Bitte warte ein paar Minuten." });
    abgeben.mockResolvedValueOnce({ ok: false, fehler: "Dieser Code wurde schon benutzt." });
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(query('[role="alert"]').textContent).toContain("Zu viele Versuche."), KRYPTO_WARTEN);
    await clickElement(knopf("Stimme abgeben"));
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Dieser Code wurde schon benutzt."), KRYPTO_WARTEN);
    expect(document.body.textContent).not.toContain(WOHL_ANGEKOMMEN);
  }, KRYPTO_TEST);

  it("beim Senden behält der Knopf den Fokus (aria-disabled statt disabled) und doppeltes Tippen schickt einmal", async () => {
    let loese: (v: unknown) => void = () => {};
    abgeben.mockImplementation(() => new Promise((r) => (loese = r)));
    await mount(auswahl(2));
    await clickElement(name("Anna"));
    await clickElement(knopf("Stimme abgeben"));
    const ja = knopf("Ja, abgeben");
    ja.focus();
    await clickElement(ja);
    await clickElement(ja);
    await vi.waitFor(() => expect(abgeben).toHaveBeenCalledTimes(1), KRYPTO_WARTEN);
    const senden = knopf("Wird abgegeben …");
    expect(senden.disabled).toBe(false);
    expect(senden.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(senden);
    expect(knopf("Ändern").getAttribute("aria-disabled")).toBe("true");
    await clickElement(senden);
    await clickElement(knopf("Ändern"));
    expect(abgeben).toHaveBeenCalledTimes(1);
    expect(exists('[role="dialog"]')).toBe(true);
    loese({ ok: true, daten: null });
    await vi.waitFor(() => expect(document.body.textContent).toContain("Deine Stimme ist gezählt."), KRYPTO_WARTEN);
  }, KRYPTO_TEST);
});

describe("Stimmzettel: Ja / Nein / Enthaltung je Person", () => {
  it("erst abgebbar, wenn bei jeder Person etwas gewählt ist", async () => {
    await mount(einzeln());
    expect(knopf("Stimme abgeben").disabled).toBe(true);
    expect(document.body.textContent).toContain("Noch bei 2 Personen offen.");
    await clickElement(votum("Anna", "Ja"));
    expect(document.body.textContent).toContain("Noch bei 1 Person offen.");
    expect(knopf("Stimme abgeben").disabled).toBe(true);
    await clickElement(votum("Ben", "Nein"));
    expect(knopf("Stimme abgeben").disabled).toBe(false);
  });

  it("drei Tippflächen je Person, als echte Radiogruppe", async () => {
    await mount(einzeln());
    const gruppen = queryAll<HTMLFieldSetElement>("fieldset");
    expect(gruppen).toHaveLength(2);
    for (const g of gruppen) {
      const radios = Array.from(g.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
      expect(radios.map((r) => r.closest("label")?.textContent?.trim())).toEqual(["Ja", "Nein", "Enthaltung"]);
      expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    }
  });

  it("Bestätigung nennt das Votum je Person, die Urne bekommt es je ID", async () => {
    await mount(einzeln());
    await clickElement(votum("Anna", "Ja"));
    await clickElement(votum("Ben", "Enthaltung"));
    await clickElement(knopf("Stimme abgeben"));
    expect(query('[role="dialog"]').textContent).toContain("Deine Stimme: Ja für Anna, Enthaltung für Ben — abgeben?");
    await clickElement(knopf("Ja, abgeben"));
    await vi.waitFor(() => expect(abgeben).toHaveBeenCalledTimes(1));
    const chiffre = abgeben.mock.calls[0][1] as string;
    const roh = await zettelSchluessel(chiffre, schluessel.privat, WAHL_ID);
    expect(await oeffneMitZettelSchluessel(chiffre, roh!)).toEqual({
      art: "einzeln",
      je: { "k-anna": "ja", "k-ben": "enthaltung" },
    });
  });
});

describe("Stimmzettel: Zusage und Maße", () => {
  it("die Zusage steht wortgleich über dem Knopf", async () => {
    expect(ZUSAGE).toBe("Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt.");
    await mount(auswahl());
    const zusage = queryAll("p").find((p) => p.textContent === ZUSAGE);
    expect(zusage).toBeDefined();
    // Vor dem Knopf im Dokument.
    expect(zusage!.compareDocumentPosition(knopf("Stimme abgeben")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Tippflächen und Knöpfe sind mindestens 56px hoch (Quelltext, jsdom misst kein CSS)", () => {
    const css = readFileSync(join(process.cwd(), "src/app/m/abstimmen/w/stimmzettel.module.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    for (const klasse of ["option", "name", "knopf", "zweitknopf"]) {
      const regel = css.match(new RegExp(`\\.${klasse}\\s*\\{([^}]*)\\}`));
      expect(regel, `.${klasse} fehlt`).not.toBeNull();
      const hoehe = regel![1].match(/min-height:\s*(\d+)px/);
      expect(hoehe, `.${klasse} ohne min-height`).not.toBeNull();
      expect(Number(hoehe![1])).toBeGreaterThanOrEqual(56);
    }
  });

  it("bewegt sich nicht, wenn das System weniger Bewegung wünscht", () => {
    const css = readFileSync(join(process.cwd(), "src/app/m/abstimmen/w/stimmzettel.module.css"), "utf8");
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });
});
