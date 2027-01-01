// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ladeEntwurf, speichereEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { click, clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const stunden = vi.fn();
const inhalt = vi.fn();
const zurueck = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("../../_actions/telefon", () => ({
  stundenEintragenAction: (...a: unknown[]) => stunden(...a),
  entnehmenAction: vi.fn(),
  zuruecklegenAction: (...a: unknown[]) => zurueck(...a),
}));
vi.mock("../../_actions/verwaltung", () => ({ inhaltSpeichernAction: (...a: unknown[]) => inhalt(...a) }));

import { InhaltAmGeraet } from "./InhaltAmGeraet";
import { MangelAmGeraet } from "./MangelAmGeraet";
import { PruefungAmGeraet } from "./PruefungAmGeraet";
import { StundenAmGeraet } from "./StundenAmGeraet";
import { WartungAmGeraet } from "./WartungAmGeraet";
import { ZuruecklegenAmGeraet } from "./ZuruecklegenAmGeraet";

/**
 * IDA-358 — was am Gerät getippt ist, übersteht Neuladen und gescheitertes Absenden. „Neuladen" ist Abbau und
 * Neuaufbau; `localStorage` ist derselbe wie im Browser.
 */
const G = "6f1c2a4e-0000-4000-8000-000000000001";
const P = "6f1c2a4e-0000-4000-8000-000000000002";
const fetchMock = vi.fn();
const json = (k: unknown, status = 200) => new Response(JSON.stringify(k), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  fetchMock.mockReset();
  stunden.mockReset();
  inhalt.mockReset();
  zurueck.mockReset();
  push.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

const wartung = (rest: Partial<Parameters<typeof WartungAmGeraet>[0]> = {}) => mount(
  <App>
    <WartungAmGeraet
      geraetId={G} geraetName="Stromerzeuger" ort="Halle" art="wartung" name="Wartung" schritte={[{ id: P, text: "Öl", hinweis: "", takt: "Jedes Vierteljahr" }]}
      mitStunden={false} stundenPflicht={false} stundenZuletzt={null} zurueck="/geraete" {...rest}
    />
  </App>,
);
const erledigt = (id: string) => `#wartung-schritt-${id} [role='checkbox']`;
const MANGEL = "button[aria-label='Öl: Mangel']";
const SPAETER = "button[aria-label='Öl: Heute nicht']";
const ABSCHLIESSEN = "[data-rolle='wartung-abschliessen']";
const daten = (n = 0) => JSON.parse(String((fetchMock.mock.calls[n][1].body as FormData).get("daten")));

describe("Wartung am Gerät (IDA-520)", () => {
  it("antippen heißt erledigt, noch einmal nimmt es zurück; der Knopf sagt, was fehlt", async () => {
    await wartung();
    expect(query(ABSCHLIESSEN).textContent).toBe("Noch 1 Schritt");
    await click(erledigt(P));
    expect(query(erledigt(P)).getAttribute("aria-checked")).toBe("true");
    expect(query(ABSCHLIESSEN).textContent).toBe("Abschließen");
    await click(erledigt(P));
    expect(query(ABSCHLIESSEN).textContent).toBe("Noch 1 Schritt");
    await click(ABSCHLIESSEN);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stellt Antworten nach dem Neuladen wieder her", async () => {
    await wartung();
    await click(MANGEL);
    await fill("textarea[aria-label='Mangel bei Öl']", "Ölstand zu niedrig");
    await unmount();
    await wartung();
    expect(query(MANGEL).getAttribute("aria-pressed")).toBe("true");
    expect(query<HTMLTextAreaElement>("textarea[aria-label='Mangel bei Öl']").value).toBe("Ölstand zu niedrig");
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toContain("Eingaben wiederhergestellt.");
  });

  it("ein Entwurf von vor IDA-520 kommt wieder an", async () => {
    speichereEntwurf(`wartung:pruefung:${G}`, { stand: { stundenText: "", antworten: { [P]: { ok: true, text: "" } }, ergebnis: null, notiz: "Tank voll" }, geaendert: Date.now(), pfad: "/", sendung: null });
    await wartung();
    expect(query(erledigt(P)).getAttribute("aria-checked")).toBe("true");
    expect(query<HTMLTextAreaElement>("textarea[aria-label='Bemerkung']").value).toBe("Tank voll");
  });

  it("ein Mangel braucht Text und die Antwort, ob das Gerät noch einsatzbereit ist", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, maengel: 1 }));
    await wartung();
    await click(MANGEL);
    expect(query(ABSCHLIESSEN).textContent).toBe("Mangel beschreiben");
    await fill("textarea[aria-label='Mangel bei Öl']", "Zu niedrig");
    expect(query(ABSCHLIESSEN).textContent).toBe("Noch einsatzbereit?");
    await clickElement(queryAll("[role='radio']").find((b) => b.textContent === "Nein")!);
    await click(ABSCHLIESSEN);
    expect(daten()).toMatchObject({ ergebnis: "defekt", antworten: [{ punktId: P, ok: false, text: "Zu niedrig" }] });
    expect(query("[data-rolle='pruefung-fertig']").textContent).toContain("1 Mangel gemeldet, nicht einsatzbereit");
  });

  it("„Heute nicht“ bleibt offen; nur „Heute nicht“ geht nicht", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, maengel: 0, naechsterAm: "2026-12-30" }));
    const Q = "6f1c2a4e-0000-4000-8000-000000000003";
    await wartung({ schritte: [{ id: P, text: "Öl", hinweis: "" }, { id: Q, text: "Filter", hinweis: "" }] });
    await click(SPAETER);
    await click("button[aria-label='Filter: Heute nicht']");
    expect(query(ABSCHLIESSEN).textContent).toBe("Mindestens ein Schritt muss erledigt sein");
    await click(erledigt(Q));
    await click(ABSCHLIESSEN);
    expect(daten().antworten).toEqual([{ punktId: P, ok: true, text: "", spaeter: true }, { punktId: Q, ok: true, text: "" }]);
    const fertig = query("[data-rolle='pruefung-fertig']").textContent;
    expect(fertig).toContain("1 Schritt bleibt offen");
    expect(fertig).toContain("Öl");
    expect(fertig).not.toContain("Nächster Termin");
  });

  it("hält die Wartung bei einem 502 fest und sendet sie nach dem Neuladen mit derselben Sendung", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad Gateway</html>", { status: 502 }));
    await wartung();
    await click(erledigt(P));
    await click(ABSCHLIESSEN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toMatch(/^Nicht gesendet\./);
    const erste = daten().sendung;
    expect(ladeEntwurf(`wartung:pruefung:${G}`)?.sendung?.id).toBe(erste);
    await unmount();

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json({ ok: true, maengel: 0, naechsterAm: "2027-03-30" }));
    await wartung();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(daten().sendung).toBe(erste);
    expect(query("[data-rolle='pruefung-fertig']").textContent).toContain("Nächster Termin 30.03.2027");
    expect(ladeEntwurf(`wartung:pruefung:${G}`)).toBeNull();
  });

  it("eine Ablehnung der Route zeigt ihren Text und behält den Entwurf", async () => {
    fetchMock.mockResolvedValue(json({ ok: false, fehler: "Dieses Gerät gibt es nicht mehr." }, 400));
    await wartung();
    await click(erledigt(P));
    await click(ABSCHLIESSEN);
    expect(query("[role='alert']").textContent).toBe("Dieses Gerät gibt es nicht mehr.");
    expect(ladeEntwurf(`wartung:pruefung:${G}`)?.sendung).toBeNull();
    expect(ladeEntwurf(`wartung:pruefung:${G}`)?.stand).toBeTruthy();
  });

  it("Betriebsstunden: fehlend, ungültig oder kleiner steht im Knopf und führt zum Feld; ein großer Sprung fragt nach", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, maengel: 0 }));
    const feld = "input[aria-label='Betriebsstunden am Zähler']";
    await wartung({ mitStunden: true, stundenPflicht: true, stundenZuletzt: 231 });
    await click(erledigt(P));
    expect(query(ABSCHLIESSEN).textContent).toBe("Betriebsstunden eintragen");
    await click(ABSCHLIESSEN);
    expect(document.activeElement).toBe(query(feld));
    await fill(feld, "200");
    expect(query(ABSCHLIESSEN).textContent).toBe("Kleiner als der letzte Stand (231 h).");
    await fill(feld, "2315");
    await click(ABSCHLIESSEN);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(query("[data-rolle='stunden-rueckfrage']").textContent).toBe("+2.084 h seit dem letzten Stand?");
    await click(ABSCHLIESSEN);
    expect(daten().stunden).toBe(2315);
  });
});

describe("Kiste durchzählen", () => {
  const kiste = () => mount(
    <App><PruefungAmGeraet geraetId={G} geraetName="Kiste" art="wartung" titel="Durchzählen" checkliste={[{ id: P, text: "Patchkabel", hinweis: "", soll: 4 }]} /></App>,
  );
  it("stellt die Zählung wieder her und schickt Menge und Wortlaut mit", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, maengel: 1 }));
    await kiste();
    expect(query("[data-rolle='pruefung-gruende']").textContent).toBe("Noch 1 Position offen.");
    await click("input[name='pruef-" + P + "'][value='mangel']");
    await unmount();
    await kiste();
    expect(query<HTMLInputElement>("input[name='pruef-" + P + "'][value='mangel']").checked).toBe(true);
    await click("button.ant-btn-primary");
    expect(daten()).toMatchObject({ ergebnis: "mangel", antworten: [{ punktId: P, ok: false, soll: 4, punkt: "Patchkabel", unterwegs: 0 }] });
    expect(exists("[data-rolle='pruefung-fertig']")).toBe(true);
  });
});

describe("Mangel am Gerät", () => {
  const mangel = () => mount(<App><MangelAmGeraet geraetId={G} geraetName="Stromerzeuger" mitName /></App>);

  it("stellt Text und Name wieder her", async () => {
    await mangel();
    await fill("textarea[aria-label='Was ist los?']", "Tankdeckel fehlt");
    await fill("input[aria-label='Dein Name']", "Rosa");
    await unmount();
    await mangel();
    expect(query<HTMLTextAreaElement>("textarea[aria-label='Was ist los?']").value).toBe("Tankdeckel fehlt");
    expect(query<HTMLInputElement>("input[aria-label='Dein Name']").value).toBe("Rosa");
  });

  it("ein Entwurf von vor IDA-381 behält den Text, fragt aber neu, ob das Gerät noch raus kann", async () => {
    speichereEntwurf(`wartung:mangel:${G}`, { stand: { name: "", text: "Tankdeckel fehlt", bereit: true }, geaendert: Date.now(), pfad: "/", sendung: null });
    await mangel();
    expect(query<HTMLTextAreaElement>("textarea[aria-label='Was ist los?']").value).toBe("Tankdeckel fehlt");
    const wahl = queryAll<HTMLInputElement>("input[name='einsatzbereit']");
    expect(wahl).toHaveLength(2);
    expect(wahl.some((r) => r.checked)).toBe(false);
  });

  it("die Wahl bleibt über das Neuladen erhalten", async () => {
    await mangel();
    await click("input[name='einsatzbereit'][value='defekt']");
    await unmount();
    await mangel();
    expect(query<HTMLInputElement>("input[name='einsatzbereit'][value='defekt']").checked).toBe(true);
  });

  it("ohne Verbindung bleibt die Meldung liegen", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await mangel();
    await fill("textarea[aria-label='Was ist los?']", "Tankdeckel fehlt");
    await click("input[name='einsatzbereit'][value='mangel']");
    await click("button.ant-btn-primary");
    expect(query("[data-rolle='entwurf-hinweis']").textContent).toMatch(/^Nicht gesendet\./);
    const e = ladeEntwurf<{ text: string }>(`wartung:mangel:${G}`);
    expect(e?.stand.text).toBe("Tankdeckel fehlt");
    expect(e?.sendung?.id).toBe((fetchMock.mock.calls[0][1].body as FormData).get("sendung"));
  });
});

describe("Betriebsstunden am Gerät", () => {
  const ansicht = () => mount(<App><StundenAmGeraet geraetId={G} geraetName="Stromerzeuger" zuletzt={100} /></App>);

  it("stellt den Stand wieder her und hält ihn bei einem Wurf fest", async () => {
    stunden.mockRejectedValue(new Error("offline"));
    await ansicht();
    await fill("input[aria-label='Stand am Zähler']", "130");
    await unmount();
    await ansicht();
    expect(query<HTMLInputElement>("input[aria-label='Stand am Zähler']").value).toBe("130");
    await click("button.ant-btn-primary");
    expect(stunden).toHaveBeenCalledWith(G, { stunden: 130, sendung: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(ladeEntwurf(`wartung:stunden:${G}`)?.sendung).toBeTruthy();
  });
});

describe("Betriebsstunden lesen und rückfragen (IDA-381)", () => {
  const ansicht = (darfKorrigieren = false) =>
    mount(<App><StundenAmGeraet geraetId={G} geraetName="Stromerzeuger" zuletzt={231} darfKorrigieren={darfKorrigieren} /></App>);
  const feld = "input[aria-label='Stand am Zähler']";
  const knopf = () => query<HTMLButtonElement>("button.ant-btn-primary");

  it("231,5 wird 232, nicht 2315", async () => {
    stunden.mockResolvedValue({ ok: true });
    await ansicht();
    await fill(feld, "231,5");
    expect(query("[data-rolle='stunden-zeile']").textContent).toBe("Gerundet auf 232 h");
    await click("button.ant-btn-primary");
    expect(stunden).toHaveBeenCalledWith(G, { stunden: 232, sendung: expect.any(String) });
  });

  it("ein großer Sprung wird erst nach Rückfrage gespeichert", async () => {
    stunden.mockResolvedValue({ ok: true });
    await ansicht();
    await fill(feld, "2121");
    await click("button.ant-btn-primary");
    expect(stunden).not.toHaveBeenCalled();
    expect(query("[data-rolle='stunden-rueckfrage']").textContent).toBe("+1.890 h seit dem letzten Stand?");
    expect(knopf().textContent).toContain("Ja, speichern");
    await click("button.ant-btn-primary");
    expect(stunden).toHaveBeenCalledWith(G, { stunden: 2121, sendung: expect.any(String) });
  });

  it("ein anderer Wert stellt die Rückfrage neu", async () => {
    await ansicht();
    await fill(feld, "2121");
    await click("button.ant-btn-primary");
    await fill(feld, "2122");
    expect(exists("[data-rolle='stunden-rueckfrage']")).toBe(false);
    expect(knopf().textContent).toContain("Speichern");
  });

  it("kleiner als der letzte Stand: gesperrt ohne Verwaltung, sonst Korrektur nach Rückfrage", async () => {
    stunden.mockResolvedValue({ ok: true });
    await ansicht();
    await fill(feld, "230");
    expect(knopf().disabled).toBe(true);
    expect(query("[data-rolle='stunden-zeile']").textContent).toBe("Kleiner als der letzte Stand (231 h).");
    await unmount();
    localStorage.clear();

    await ansicht(true);
    await fill(feld, "23");
    expect(knopf().disabled).toBe(false);
    await click("button.ant-btn-primary");
    expect(stunden).not.toHaveBeenCalled();
    expect(query("[data-rolle='stunden-rueckfrage']").textContent).toBe("Stand von 231 h auf 23 h korrigieren?");
    await click("button.ant-btn-primary");
    expect(stunden).toHaveBeenCalledWith(G, { stunden: 23, korrektur: true, sendung: expect.any(String) });
  });

  it("was keine Zahl ist, sperrt und sagt es", async () => {
    await ansicht();
    await fill(feld, "23x");
    expect(knopf().disabled).toBe(true);
    expect(query("[data-rolle='stunden-zeile']").textContent).toBe("Bitte den Stand als Zahl eingeben.");
  });

  it("ein Entwurf von vor IDA-381 (nur die Zahl) kommt wieder an", async () => {
    localStorage.clear();
    await ansicht();
    await fill(feld, "240");
    const e = ladeEntwurf<{ text?: string }>(`wartung:stunden:${G}`);
    expect(e?.stand).toEqual({ text: "240" });
  });
});

describe("Inhalt am Gerät", () => {
  const ansicht = (stand = "s1") => mount(
    <App><InhaltAmGeraet geraetId={G} geraetName="Kiste" inhalt={[{ id: P, text: "Tupfer", soll: 10, bemerkung: "" }]} stand={stand} /></App>,
  );

  it("stellt die Liste wieder her, solange der Server-Stand derselbe ist", async () => {
    await ansicht();
    await fill("input[aria-label='Position 1: Bemerkung']", "steril");
    await unmount();
    await ansicht();
    expect(query<HTMLInputElement>("input[aria-label='Position 1: Bemerkung']").value).toBe("steril");
    await unmount();
    await ansicht("s2");
    expect(query<HTMLInputElement>("input[aria-label='Position 1: Bemerkung']").value).toBe("");
  });

  it("verwirft den Entwurf nach dem Speichern", async () => {
    inhalt.mockResolvedValue({ ok: true });
    await ansicht();
    await fill("input[aria-label='Position 1: Bemerkung']", "steril");
    await click("button.ant-btn-primary");
    expect(inhalt).toHaveBeenCalledTimes(1);
    expect(ladeEntwurf(`wartung:inhalt:${G}:s1`)).toBeNull();
  });

  it("markiert die Zeile, die der Server beanstandet, bis sie geändert wird", async () => {
    const satz = "Die Bemerkung darf höchstens 60 Zeichen lang sein.";
    inhalt.mockResolvedValue({ ok: false, fehler: satz, feldFehler: { "0.bemerkung": satz } });
    await ansicht();
    await click("button.ant-btn-primary");
    const feld = query("input[aria-label='Position 1: Bemerkung']");
    expect(feld.getAttribute("aria-invalid")).toBe("true");
    expect(query(`#${feld.getAttribute("aria-describedby")}`).textContent).toBe(satz);
    await fill("input[aria-label='Position 1: Bemerkung']", "steril");
    expect(feld.getAttribute("aria-invalid")).toBeNull();
  });
});

describe("Zurücklegen am Gerät", () => {
  it("ZuruecklegenAmGeraet setzt „wieder da“ auf die offene Menge und schickt offen mit", async () => {
    zurueck.mockResolvedValue({ ok: true });
    const entnahme = {
      id: "e1", wer: "Helfer A", nutzer: "sub-a", zweck: "Übung", ganz: false, seit: Date.UTC(2026, 10, 7, 10),
      positionen: [{ id: P, inhaltId: "i1", text: "Patchkabel", menge: 3, zurueck: 1, offen: 2 }],
    };
    await mount(<App><ZuruecklegenAmGeraet geraetId={G} geraetName="Netzwerkkiste" anleitung="Kurz ansehen." entnahmen={[entnahme]} /></App>);
    expect(query("main, div").textContent).toContain("Kurz ansehen.");
    await click("button[data-rolle='zuruecklegen-senden']");
    expect(zurueck).toHaveBeenCalledTimes(1);
    expect(zurueck.mock.calls[0][0]).toBe(G);
    expect(zurueck.mock.calls[0][1]).toEqual({ entnahmeId: "e1", positionen: [{ positionId: P, zurueck: 2, fehlt: false, offen: 2 }] });
  });

  it("ist danach „nach Benutzung“ fällig, geht es direkt dorthin", async () => {
    zurueck.mockResolvedValue({ ok: true, weiter: "rueckkehr" });
    const entnahme = {
      id: "e2", wer: "Helfer A", zweck: "", ganz: false, seit: Date.UTC(2026, 10, 7, 10),
      positionen: [{ id: P, inhaltId: "i1", text: "Patchkabel", menge: 1, zurueck: 0, offen: 1 }],
    };
    await mount(<App><ZuruecklegenAmGeraet geraetId={G} geraetName="Netzwerkkiste" anleitung="" entnahmen={[entnahme]} /></App>);
    await click("button[data-rolle='zuruecklegen-senden']");
    expect(push).toHaveBeenCalledWith(`/g/${G}/pruefung?art=rueckkehr`);
  });
});
