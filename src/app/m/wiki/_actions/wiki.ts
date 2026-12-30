"use server";

/*
 * Die Schreib- und Lesewege der Oberfläche. Jede Action riegelt selbst (`requireWikiAktion`, Host, Sitzung,
 * Modulzugang, bei der Verwaltung Modul-Admin); was der Akteur am Bereich darf, prüfen die Vorgänge
 * (`_lib/vorgaenge.ts`) aus der Datenbank — dieselben, die API und MCP nehmen. Danach frischt
 * `revalidatePath` das Layout auf (Seitenleiste, Bereiche, Flyin).
 */
import { revalidatePath } from "next/cache";
import { withAuditContext } from "@/core/audit/server";
import { getDb, type WikiDb } from "../_db/client";
import { seitePfad } from "../_lib/pfade";
import { auditAkteur } from "../_lib/rechte";
import { alsErgebnis, type Ergebnis, type RevisionMitInhaltDTO, type SuchTrefferDTO } from "../_lib/typen";
import {
  bereichAendern, bereichAnlegen, bereichLoeschen, bereicheSortieren, dateiLoeschen, freigabeAusschalten, freigabeEinschalten, freigabeNeuErzeugen,
  revisionLesen, revisionWiederherstellen, seiteAendern, seiteAnlegen, seiteEndgueltigLoeschen, seiteLesen, seiteLoeschen, seiteVerschieben, seiteWiederherstellen,
  suchen,
} from "../_lib/vorgaenge";
import { requireWikiAktion, type PersonAkteur } from "../_lib/zugang";

/** Riegel, dann der Vorgang im Audit-Kontext der Person; ein `WikiFehler` wird zum Ergebnis. */
async function fuehreAus<T>(optionen: { admin?: boolean; frisch?: boolean }, arbeit: (db: WikiDb, akteur: PersonAkteur) => T | Promise<T>): Promise<Ergebnis<T>> {
  const r = await alsErgebnis(async () => {
    const akteur = await requireWikiAktion({ admin: optionen.admin });
    return withAuditContext({ actor: auditAkteur(akteur) }, () => arbeit(getDb(), akteur));
  });
  if (r.ok && optionen.frisch !== false) revalidatePath("/m/wiki", "layout");
  return r;
}

/** Wohin eine Seite führt (Bereich und Slug aus der Datenbank, nicht aus der Eingabe). */
function pfadDerSeite(db: WikiDb, akteur: PersonAkteur, seiteId: string): string {
  const { seite, bereich } = seiteLesen(db, akteur, seiteId);
  return seitePfad(bereich.slug, seite.slug);
}

// ---------------------------------------------------------------- Lesen

export async function suchenAction(begriff: string): Promise<Ergebnis<SuchTrefferDTO[]>> {
  return fuehreAus({ frisch: false }, (db, a) => (typeof begriff === "string" && begriff.trim() ? suchen(db, a, begriff, { grenze: 20 }) : []));
}

/** Eine Fassung und die davor, für den Vergleich im Verlauf. */
export async function fassungenAction(seiteId: string, nr: number): Promise<Ergebnis<{ fassung: RevisionMitInhaltDTO; davor: RevisionMitInhaltDTO | null }>> {
  return fuehreAus({ frisch: false }, (db, a) => ({
    fassung: revisionLesen(db, a, seiteId, nr),
    davor: nr > 1 ? revisionLesen(db, a, seiteId, nr - 1) : null,
  }));
}

// ---------------------------------------------------------------- Seiten

export async function seiteAnlegenAction(eingabe: unknown): Promise<Ergebnis<{ id: string; pfad: string }>> {
  return fuehreAus({}, (db, a) => {
    const s = seiteAnlegen(db, a, eingabe);
    return { id: s.id, pfad: pfadDerSeite(db, a, s.id) };
  });
}

export async function seiteAendernAction(seiteId: string, eingabe: unknown): Promise<Ergebnis<{ revision: number; pfad: string }>> {
  return fuehreAus({}, (db, a) => {
    const s = seiteAendern(db, a, seiteId, eingabe);
    return { revision: s.revision, pfad: pfadDerSeite(db, a, s.id) };
  });
}

export async function revisionWiederherstellenAction(seiteId: string, nr: number, erwartet: number): Promise<Ergebnis<{ revision: number }>> {
  return fuehreAus({}, (db, a) => ({ revision: revisionWiederherstellen(db, a, seiteId, nr, erwartet).revision }));
}

export async function seiteVerschiebenAction(seiteId: string, eingabe: unknown): Promise<Ergebnis<{ pfad: string }>> {
  return fuehreAus({}, (db, a) => {
    const s = seiteVerschieben(db, a, seiteId, eingabe);
    return { pfad: pfadDerSeite(db, a, s.id) };
  });
}

/** In den Papierkorb, mit allem darunter. Gibt die Anzahl der Seiten zurück. */
export async function seiteLoeschenAction(seiteId: string): Promise<Ergebnis<number>> {
  return fuehreAus({}, (db, a) => seiteLoeschen(db, a, seiteId));
}

export async function seiteWiederherstellenAction(seiteId: string): Promise<Ergebnis<{ pfad: string }>> {
  return fuehreAus({}, (db, a) => {
    const s = seiteWiederherstellen(db, a, seiteId);
    return { pfad: pfadDerSeite(db, a, s.id) };
  });
}

/** Aus dem Papierkorb für immer (Modul-Admin), mit Fassungen und Dateien. */
export async function seiteEndgueltigLoeschenAction(seiteId: string): Promise<Ergebnis<number>> {
  return fuehreAus({ admin: true }, (db, a) => seiteEndgueltigLoeschen(db, a, seiteId));
}

export async function dateiLoeschenAction(dateiId: string): Promise<Ergebnis<null>> {
  return fuehreAus({}, async (db, a) => {
    await dateiLoeschen(db, a, dateiId);
    return null;
  });
}

// ---------------------------------------------------------------- Bereiche (Modul-Admin)

export async function bereichAnlegenAction(eingabe: unknown): Promise<Ergebnis<{ id: string; slug: string }>> {
  return fuehreAus({ admin: true }, (db, a) => {
    const b = bereichAnlegen(db, a, eingabe);
    return { id: b.id, slug: b.slug };
  });
}

export async function bereichAendernAction(bereichId: string, eingabe: unknown): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    bereichAendern(db, a, bereichId, eingabe);
    return null;
  });
}

export async function bereicheSortierenAction(ids: string[]): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    bereicheSortieren(db, a, Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []);
    return null;
  });
}

export async function bereichLoeschenAction(bereichId: string): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    bereichLoeschen(db, a, bereichId);
    return null;
  });
}

// ---------------------------------------------------------------- Freigabelink (Modul-Admin)

export async function freigabeEinschaltenAction(bereichId: string, gueltigTage: unknown): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    freigabeEinschalten(db, a, bereichId, gueltigTage);
    return null;
  });
}

export async function freigabeAusschaltenAction(bereichId: string): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    freigabeAusschalten(db, a, bereichId);
    return null;
  });
}

export async function freigabeNeuErzeugenAction(bereichId: string): Promise<Ergebnis<null>> {
  return fuehreAus({ admin: true }, (db, a) => {
    freigabeNeuErzeugen(db, a, bereichId);
    return null;
  });
}
