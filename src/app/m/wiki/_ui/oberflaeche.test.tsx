// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "antd";
import { clickElement, exists, fillElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { speichereEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { flach, mitNachkommen, slugsAusPfad } from "../_lib/baum";
import type { BereichMitBaum } from "../_lib/rahmen";
import type { SeitenKnoten } from "../_lib/typen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/b/technik/funk",
}));
vi.mock("../_actions/wiki", () => ({
  seiteAnlegenAction: vi.fn(),
  seiteAendernAction: vi.fn(),
}));

const { dateiSchnipsel, einfuegen, Editor } = await import("./Editor");
const { seiteAendernAction } = await import("../_actions/wiki");
const { verdichte } = await import("./Verlauf");
const { Seitenleiste } = await import("./Seitenleiste");

afterEach(async () => {
  await unmount();
  localStorage.clear();
});

const knoten = (id: string, kinder: SeitenKnoten[] = []): SeitenKnoten => ({
  id, bereichId: "b1", elternId: null, titel: id.toUpperCase(), slug: id, sortierung: 0, geaendertAm: 0, kinder,
});
const BAUM = [knoten("funk", [knoten("geraete", [knoten("akku")])]), knoten("lage")];

describe("Hilfen am Seitenbaum", () => {
  it("liest den Baum flach mit Tiefe und findet Nachkommen", () => {
    expect(flach(BAUM).map((e) => `${e.knoten.id}:${e.tiefe}`)).toEqual(["funk:0", "geraete:1", "akku:2", "lage:0"]);
    expect([...mitNachkommen(BAUM, "geraete")]).toEqual(["geraete", "akku"]);
  });

  it("liest Bereich und Seite auf dem Wiki-Host wie unter /m/wiki", () => {
    expect(slugsAusPfad("/b/technik/funk")).toEqual({ bereich: "technik", seite: "funk" });
    expect(slugsAusPfad("/m/wiki/b/technik")).toEqual({ bereich: "technik", seite: null });
    expect(slugsAusPfad("/m/wiki/b/technik/funk/bearbeiten")).toEqual({ bereich: "technik", seite: "funk" });
    expect(slugsAusPfad("/papierkorb")).toEqual({ bereich: null, seite: null });
  });
});

describe("Editor-Hilfen", () => {
  it("setzt ein Werkzeug um die Auswahl und Zeilenwerkzeuge an den Zeilenanfang", () => {
    expect(einfuegen("ab cd", 3, 5, { vor: "**", nach: "**" })).toEqual({ text: "ab **cd**", marke: 7 });
    expect(einfuegen("Text", 4, 4, { vor: "- ", zeile: true })).toEqual({ text: "Text\n- ", marke: 7 });
    expect(einfuegen("", 0, 0, { vor: "## ", zeile: true })).toEqual({ text: "## ", marke: 3 });
  });

  it("bettet Bilder ein und verlinkt PDFs", () => {
    expect(dateiSchnipsel({ art: "bild", name: "Lage[1].png", pfad: "/dateien/x" })).toBe("![Lage1.png](/dateien/x)");
    expect(dateiSchnipsel({ art: "anhang", name: "Plan.pdf", pfad: "/dateien/y" })).toBe("[Plan.pdf](/dateien/y)");
  });
});

describe("Verlauf", () => {
  it("zeigt nur Änderungen mit Umfeld und fasst den Rest zur Lücke", () => {
    const z = (art: "gleich" | "neu" | "weg", zeile: string) => ({ art, zeile, altNr: null, neuNr: null });
    const v = [z("gleich", "1"), z("gleich", "2"), z("gleich", "3"), z("weg", "4"), z("neu", "4b"), z("gleich", "5"), z("gleich", "6")];
    expect(verdichte(v).map((e) => e.zeile)).toEqual(["…", "3", "4", "4b", "5", "…"]);
  });
});

describe("Seitenleiste", () => {
  const bereich: BereichMitBaum = { id: "b1", name: "Technik", slug: "technik", sortierung: 0, darfSchreiben: true, freigabeAktiv: true, baum: BAUM };
  const leer: BereichMitBaum = { id: "b2", name: "Leer", slug: "leer", sortierung: 1, darfSchreiben: false, freigabeAktiv: false, baum: [] };

  it("zeigt Bäume, das Kennzeichen des Freigabelinks und die Aktion für Admins", async () => {
    await mount(
      <Seitenleiste bereiche={[bereich, leer]} admin aktiv="akku" zu={new Set(["b1"])} umschalten={() => {}} suche={() => {}}
        neueSeite={() => {}} oeffneFlyin={() => {}} neuerBereich={() => {}} gewaehlt={() => {}} />,
    );
    expect(queryAll('[data-testid="wiki-bereich"]').map((e) => e.dataset.bereich)).toEqual(["technik", "leer"]);
    expect(queryAll('[data-testid="wiki-freigabe-aktiv"]')).toHaveLength(1);
    // Zugeklappt, aber die aktive Seite liegt darin: der Ast bleibt offen.
    expect(query('[aria-current="page"]').textContent).toBe("AKKU");
    expect(query('[data-bereich="leer"]').textContent).toContain("Keine Seiten");
    expect(queryAll("button").some((b) => b.textContent?.includes("Bereich anlegen"))).toBe(true);
  });

  it("zeigt Lesenden ohne Rechte weder Menü noch Bereichsaktion", async () => {
    await mount(
      <Seitenleiste bereiche={[leer]} admin={false} aktiv={null} zu={new Set()} umschalten={() => {}} suche={() => {}}
        neueSeite={() => {}} oeffneFlyin={() => {}} neuerBereich={() => {}} gewaehlt={() => {}} />,
    );
    expect(exists('[aria-label="Leer: mehr"]')).toBe(false);
    expect(queryAll("button").some((b) => b.textContent?.includes("Bereich anlegen"))).toBe(false);
  });
});

describe("Editor", () => {
  const props = { bereich: { id: "b1", name: "Technik", slug: "technik" }, seite: { id: "s1", titel: "Funk", slug: "funk", inhalt: "# Alt", revision: 3 } };

  it("rendert Titel, Inhalt und eine Vorschau, die mitschreibt", async () => {
    await mount(<App><Editor {...props} /></App>);
    expect(query<HTMLInputElement>("#wiki-titel").value).toBe("Funk");
    expect(query<HTMLTextAreaElement>("#wiki-inhalt").value).toBe("# Alt");
    await fillElement(query<HTMLTextAreaElement>("#wiki-inhalt"), "# Neu");
    expect(query('[aria-label="Vorschau"]').textContent).toContain("Neu");
  });

  it("markiert das Feld, das der Server ablehnt, bis es geändert wird (IDA-537)", async () => {
    const satz = "Die Änderungsnotiz darf höchstens 300 Zeichen lang sein.";
    vi.mocked(seiteAendernAction).mockResolvedValueOnce({ ok: false, code: "ungueltig", fehler: satz, felder: { notiz: satz } });
    await mount(<App><Editor {...props} /></App>);
    await clickElement(query("[data-testid='wiki-speichern']"));
    expect(query("#wiki-notiz").getAttribute("aria-invalid")).toBe("true");
    expect(query("#wiki-titel").getAttribute("aria-invalid")).toBeNull();
    expect(query("#wiki-fehler").textContent).toBe(satz);
    await fillElement(query<HTMLInputElement>("#wiki-notiz"), "Kürzer");
    expect(exists("#wiki-fehler")).toBe(false);
  });

  it("stellt einen Entwurf vom Gerät wieder her", async () => {
    speichereEntwurf("wiki:seite:s1", { stand: { titel: "Funk", text: "# Entwurf", basis: 3 }, geaendert: Date.now(), pfad: "/", sendung: null });
    await mount(<App><Editor {...props} /></App>);
    expect(query<HTMLTextAreaElement>("#wiki-inhalt").value).toBe("# Entwurf");
  });

  it("zeigt den Entwurf einer anderen Person nicht (IDA-509)", async () => {
    const html = document.documentElement;
    try {
      html.dataset.person = "k-00000000000000aa";
      speichereEntwurf("wiki:seite:s1", { stand: { titel: "Funk", text: "# Von A", basis: 3 }, geaendert: Date.now(), pfad: "/", sendung: null });
      vergissFluechtig();
      html.dataset.person = "k-00000000000000bb";
      await mount(<App><Editor {...props} /></App>);
      expect(query<HTMLTextAreaElement>("#wiki-inhalt").value).toBe("# Alt");
    } finally {
      delete html.dataset.person;
    }
  });
});
