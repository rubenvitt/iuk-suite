import { describe, expect, it } from "vitest";
import { einsatzNachMeldung, kurzText, pruefeEinsatzWechsel, pruefeMeldungAenderung, type MeldungStand } from "./regeln";
import type { EinsatzEingabe, MeldungEingabe } from "./typen";

describe("kurzText", () => {
  it("nimmt die erste nicht leere Zeile und kürzt mit Auslassung", () => {
    expect(kurzText("\n  Bremslicht links defekt  \nSeit gestern")).toBe("Bremslicht links defekt");
    expect(kurzText("a".repeat(100), 10)).toBe(`${"a".repeat(9)}…`);
    expect(kurzText("")).toBe("");
  });
});

describe("Einschätzung → Einsatzbereitschaft", () => {
  it("nicht einsatzbereit sperrt jedes Fahrzeug, ein gesperrtes bleibt ohne neuen Wechsel", () => {
    expect(einsatzNachMeldung("einsatzbereit", "nicht_einsatzbereit")).toBe("nicht_einsatzbereit");
    expect(einsatzNachMeldung("eingeschraenkt", "nicht_einsatzbereit")).toBe("nicht_einsatzbereit");
    expect(einsatzNachMeldung("ungeklaert", "nicht_einsatzbereit")).toBe("nicht_einsatzbereit");
    expect(einsatzNachMeldung("nicht_einsatzbereit", "nicht_einsatzbereit")).toBeNull();
  });

  it("unklar macht nur ein einsatzbereites Fahrzeug ungeklärt", () => {
    expect(einsatzNachMeldung("einsatzbereit", "unklar")).toBe("ungeklaert");
    expect(einsatzNachMeldung("eingeschraenkt", "unklar")).toBeNull();
    expect(einsatzNachMeldung("nicht_einsatzbereit", "unklar")).toBeNull();
    expect(einsatzNachMeldung("ungeklaert", "unklar")).toBeNull();
  });

  it("einsatzbereit wechselt nie", () => {
    for (const s of ["einsatzbereit", "eingeschraenkt", "ungeklaert", "nicht_einsatzbereit"] as const) expect(einsatzNachMeldung(s, "einsatzbereit")).toBeNull();
  });
});

describe("Status setzen", () => {
  const e = (teil: Partial<EinsatzEingabe>): EinsatzEingabe => ({ status: "einsatzbereit", text: "", name: "Fuhrpark", bestaetigt: false, ...teil });

  it("eingeschränkt verlangt den Einsatzbereich, nicht einsatzbereit die Begründung", () => {
    expect(pruefeEinsatzWechsel("einsatzbereit", e({ status: "eingeschraenkt" }))).toEqual({ ok: false, feld: "text", fehler: "Einsatzbereich fehlt." });
    expect(pruefeEinsatzWechsel("einsatzbereit", e({ status: "nicht_einsatzbereit", text: "  " }))).toEqual({ ok: false, feld: "text", fehler: "Begründung fehlt." });
    expect(pruefeEinsatzWechsel("einsatzbereit", e({ status: "eingeschraenkt", text: " nur Stadtgebiet " }))).toEqual({ ok: true, text: "nur Stadtgebiet" });
  });

  it("ungeklärt nimmt eine Frage, muss aber nicht; einsatzbereit verwirft den Text", () => {
    expect(pruefeEinsatzWechsel("einsatzbereit", e({ status: "ungeklaert" }))).toEqual({ ok: true, text: null });
    expect(pruefeEinsatzWechsel("ungeklaert", e({ status: "einsatzbereit", text: "egal" }))).toEqual({ ok: true, text: null });
  });

  it("jede Freigabe aus nicht einsatzbereit braucht die Bestätigung", () => {
    expect(pruefeEinsatzWechsel("nicht_einsatzbereit", e({ status: "einsatzbereit" }))).toMatchObject({ ok: false, feld: "bestaetigt" });
    expect(pruefeEinsatzWechsel("nicht_einsatzbereit", e({ status: "eingeschraenkt", text: "nur Tag" }))).toMatchObject({ ok: false, feld: "bestaetigt" });
    expect(pruefeEinsatzWechsel("nicht_einsatzbereit", e({ status: "einsatzbereit", bestaetigt: true }))).toEqual({ ok: true, text: null });
    expect(pruefeEinsatzWechsel("nicht_einsatzbereit", e({ status: "nicht_einsatzbereit", text: "neu begründet" }))).toEqual({ ok: true, text: "neu begründet" });
  });

  it("ohne Namen geht es nicht", () => {
    expect(pruefeEinsatzWechsel("einsatzbereit", e({ name: " " }))).toMatchObject({ ok: false, feld: "name" });
  });
});

describe("Meldung bearbeiten", () => {
  const alt: MeldungStand = { status: "offen", zustaendig: null, notizen: null, massnahme: null, erledigtAm: null };
  const e = (teil: Partial<MeldungEingabe>): MeldungEingabe => ({ status: "offen", zustaendig: "", notizen: "", massnahme: "", erledigtAm: null, ...teil });

  it("schreibt einen Satz je geändertem Feld und keinen ohne Änderung", () => {
    expect(pruefeMeldungAenderung(alt, e({}), "2026-12-29")).toEqual({ ok: true, neu: alt, saetze: [] });
    const r = pruefeMeldungAenderung(alt, e({ status: "in_bearbeitung", zustaendig: " Fuhrpark ", notizen: "Teil bestellt" }), "2026-12-29");
    expect(r).toMatchObject({ ok: true, saetze: ["Status: In Bearbeitung", "Zuständig: Fuhrpark", "Notizen geändert"] });
  });

  it("erledigt verlangt Maßnahme und Datum, nicht in der Zukunft", () => {
    expect(pruefeMeldungAenderung(alt, e({ status: "erledigt", erledigtAm: "2026-12-29" }), "2026-12-29")).toEqual({ ok: false, feld: "massnahme", fehler: "Maßnahme fehlt." });
    expect(pruefeMeldungAenderung(alt, e({ status: "erledigt", massnahme: "Lampe getauscht" }), "2026-12-29")).toEqual({ ok: false, feld: "erledigtAm", fehler: "Datum fehlt." });
    expect(pruefeMeldungAenderung(alt, e({ status: "erledigt", massnahme: "Lampe getauscht", erledigtAm: "2026-12-30" }), "2026-12-29")).toMatchObject({ ok: false, feld: "erledigtAm" });
    expect(pruefeMeldungAenderung(alt, e({ status: "erledigt", massnahme: "Lampe getauscht", erledigtAm: "2026-12-28" }), "2026-12-29")).toEqual({
      ok: true,
      neu: { status: "erledigt", zustaendig: null, notizen: null, massnahme: "Lampe getauscht", erledigtAm: "2026-12-28" },
      saetze: ["Status: Erledigt", "Maßnahme: Lampe getauscht", "Erledigt am 28.12.2026"],
    });
  });

  it("wieder öffnen löscht das Datum, die Maßnahme bleibt", () => {
    const erledigt: MeldungStand = { ...alt, status: "erledigt", massnahme: "Lampe getauscht", erledigtAm: "2026-12-28" };
    expect(pruefeMeldungAenderung(erledigt, e({ status: "offen", massnahme: "Lampe getauscht", erledigtAm: "2026-12-28" }), "2026-12-29")).toEqual({
      ok: true, neu: { ...erledigt, status: "offen", erledigtAm: null }, saetze: ["Status: Offen"],
    });
  });
});
