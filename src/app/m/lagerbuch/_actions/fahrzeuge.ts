"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, type DB } from "../_db/client";
import { lagerorte, newId, sollPositionen } from "../_db/schema";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { EINHEITENARTEN } from "../_lib/konstanten";
import { sollMaxNorm } from "../_lib/domain/sollBereich";
import {
  FOLGE_AUS_VORLAGE, naechsteSortierung, REIHENFOLGE_VERALTET, vollstaendigeReihenfolge,
} from "../_lib/reihenfolge";
import { etikettOrt } from "../_lib/lesepfade/ortEtiketten";
import { findeFahrzeug } from "../_lib/schreibpfade/fahrzeug";
import { stelleOrtCodeSicher } from "../_lib/schreibpfade/ortCodes";
import { loescheVerfallEintrag } from "../_lib/schreibpfade/lagerortVerfall";
import { loescheFachVerfallDerPosition } from "../_lib/schreibpfade/fachVerfall";
import { requireLagerbuchAdmin } from "../_lib/zugang";
import { verwaltungDetailPfadIntern } from "../_lib/verwaltungPfad";
import { bereitgestellteFahrzeuge, zuordnungenFuer } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import {
  einheitName, planeStammGegenBestand, stammFahrzeug, wendeStammAbgleichAn, type StammErgebnis, type StammPlan,
} from "../_lib/stammAbgleich";

const FAHRZEUGE_PFAD = "/m/lagerbuch/verwaltung/fahrzeuge";
const VERFALL_PFAD = "/m/lagerbuch/verwaltung/verfall";

function validierungsFehler(
  e: unknown,
): Extract<ActionErgebnis, { ok: false }> {
  const feldFehler = zodFehler(e);
  return {
    ok: false,
    fehler: "Bitte die markierten Felder prüfen.",
    ...(feldFehler ? { feldFehler } : {}),
  };
}

/**
 * ⚠️ `einheitenart` IST PFLICHT, OBWOHL DIE SPALTE NULLABLE IST — und genau
 * das ist die Entscheidung aus DRK-309.
 *
 * Migration 0010 backfillt bewusst nicht: die bestehenden Zeilen duerfen „noch
 * nicht zugeordnet" bleiben, weil niemand ausser der Betreiberin weiss, welche
 * davon in Wahrheit eine Tasche ist. Der Zwischenstand ist also ein Zustand der
 * VERGANGENHEIT, kein Weg in die Zukunft. Waere das Feld auch hier optional,
 * entstuende bei jedem Anlegen eine neue nicht zugeordnete Einheit — der
 * Uebergang wuerde nie enden, und die Spalte truege dauerhaft eine dritte,
 * bedeutungslose Auspraegung.
 *
 * ⚠️ DESHALB STEHT DIE PFLICHT HIER UND NICHT ALS `NOT NULL` IN DER SPALTE.
 * Eine NOT-NULL-Spalte ohne Default laesst sich an eine gefuellte Tabelle gar
 * nicht anhaengen, und ein Default machte aus jeder Altzeile eine Behauptung.
 * Die Datenbank traegt den Zwischenstand, der Eingang verbietet neue.
 */
const FahrzeugSchema = z.object({
  name: z.string().trim().min(1, "Name darf nicht leer sein"),
  kennung: z.string().trim().optional(),
  einheitenart: z.enum(EINHEITENARTEN, { message: "Fahrzeug oder Tasche wählen" }),
});

/**
 * IDA-258 — ein Fahrzeug AUS DER FAHRZEUGVERWALTUNG: Name und Kennzeichen kommen von dort
 * (`einheitName`), nie aus dem Dialog. Taschen gehen weiter über `FahrzeugSchema`.
 */
const AusStammSchema = z.object({
  stammId: z.string().min(1, "Fahrzeug wählen").max(64),
  einheitenart: z.literal("fahrzeug", { message: "Nur Fahrzeuge kommen aus der Fahrzeugverwaltung" }),
});

export async function createFahrzeug(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    let v: z.output<typeof FahrzeugSchema> & { stammId?: string };
    try {
      if (eingabe && typeof eingabe === "object" && "stammId" in eingabe) {
        const s = AusStammSchema.parse(eingabe);
        const stamm = stammFahrzeug(s.stammId);
        if (!stamm || !stamm.aktiv) return { ok: false, fehler: "Dieses Fahrzeug gibt es in der Fahrzeugverwaltung nicht (mehr)." };
        if (db.select({ id: lagerorte.id }).from(lagerorte).where(eq(lagerorte.stammId, s.stammId)).get()) {
          return { ok: false, fehler: "Dieses Fahrzeug hat im Lagerbuch schon eine Einheit." };
        }
        v = { name: einheitName(stamm), kennung: stamm.kennzeichen ?? undefined, einheitenart: "fahrzeug", stammId: s.stammId };
      } else {
        v = FahrzeugSchema.parse(eingabe);
      }
    } catch (e) {
      return validierungsFehler(e);
    }

    const id = newId();
    try {
      db.insert(lagerorte).values({
        id,
        ...(v.stammId ? { stammId: v.stammId } : {}),
        name: v.name,
        // ⚠️ `typ` BLEIBT "fahrzeug", AUCH FUER EINE TASCHE. `typ` trennt Ort
        // von beweglichem Bestandstraeger, und daran haengt jeder Schreibpfad
        // des Moduls; die Art steht daneben. Begruendung an der Spalte
        // (`_db/schema.ts`).
        typ: "fahrzeug",
        einheitenart: v.einheitenart,
        kennung: v.kennung || null,
        aktiv: true,
      }).run();
    } catch {
      return { ok: false, fehler: "Einheit konnte nicht angelegt werden." };
    }

    /*
     * DER ORTSCODE ENTSTEHT MIT DER EINHEIT — DRK-406.
     *
     * ⚠️ NACH dem `insert` und AUSSERHALB seines `try`, und beides ist Absicht.
     * „Nach", weil der Fremdschlüssel `tokens.ort_id → lagerorte.id` die Zeile
     * voraussetzt. „Außerhalb", weil ein fehlgeschlagener Code die ANGELEGTE
     * EINHEIT nicht wieder wegnehmen darf: die Einheit ist das, was jemand
     * wollte, der Code ist die Beigabe. `stelleOrtCodeSicher` wirft deshalb
     * nicht, sondern gibt `null` zurück — und der Nachzug beim Öffnen der
     * Ortsetiketten holt es beim nächsten Mal.
     *
     * ⚠️ DIE ZEILE WIRD AUS DER DATENBANK GELESEN statt aus `v` gebaut. Die
     * Menge der Ortskarten ist `etikettOrte` (`_lib/lesepfade/ortEtiketten.ts`),
     * und nur was DORT steht, bekommt einen Code — ein hier
     * zusammengesetztes Objekt wäre eine zweite Wahrheit darüber, was eine
     * Ortskarte ist.
     */
    /*
     * ⚠️ DAS `try` UMFASST AUCH DIE ABFRAGE, nicht nur das Anlegen — gefunden
     * in der Durchsicht, und ohne es hob diese Zeile die Zusage des Absatzes
     * darueber wieder auf. `stelleOrtCodeSicher` wirft nie; `etikettOrt` ist
     * aber ein gewoehnlicher Lesezugriff und wirft sehr wohl, wenn die
     * Datenbank gerade gesperrt ist. Er laeuft unmittelbar nach dem `insert`
     * der Einheit, also genau dann, wenn der Schreiber noch haelt.
     *
     * Der Wurf haette die Aktion abgebrochen, NACHDEM die Einheit stand: die
     * Bedienende saehe einen Fehlschlag, legte die Einheit erneut an, und
     * haette sie danach zweimal.
     */
    try {
      const ort = etikettOrt(db, id);
      if (ort) stelleOrtCodeSicher(db, ort, auditViewer.sub);
    } catch {
      // Die Einheit ist das, was jemand wollte; der Code ist die Beigabe. Den
      // Nachzug beim Oeffnen der Ortsetiketten holt es beim naechsten Mal.
    }

    revalidatePath(FAHRZEUGE_PFAD);
    return { ok: true, wert: { id } };
  });
}

/*
 * ⚠️ NEUTRAL, WEIL DIE ART HIER NICHT ZU WISSEN IST (DRK-309, Reviewrunde 12).
 * Die Regel dieses PRs lautet: wo die Art bekannt ist, steht sie auch da. Sie
 * steht in der Zeile — und dieser Satz faellt genau dann, wenn es die Zeile
 * nicht (mehr) gibt. Eine Tasche ist im Modell dasselbe Objekt wie ein
 * Fahrzeug, alle Wege hier nehmen also beide; „Fahrzeug nicht gefunden" waere
 * eine Aussage ueber etwas, das die Abfrage gerade NICHT gefunden hat, und
 * schickte die Suche auf die falsche Liste.
 */
const EINHEIT_FEHLT = "Einheit nicht gefunden.";

const AktivSchema = z.object({
  id: z.string().min(1),
  aktiv: z.boolean(),
});

export async function setFahrzeugAktiv(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    let v: z.output<typeof AktivSchema>;
    try {
      v = AktivSchema.parse(eingabe);
    } catch {
      return { ok: false, fehler: "Ungültige Eingabe." };
    }

    try {
      if (!findeFahrzeug(db, v.id)) {
        return { ok: false, fehler: EINHEIT_FEHLT };
      }
      db.update(lagerorte)
        .set({ aktiv: v.aktiv })
        .where(and(eq(lagerorte.id, v.id), eq(lagerorte.typ, "fahrzeug")))
        .run();
    } catch {
      // DRK-309: OHNE Nomen — dieselbe Einheit kann eine Tasche sein, und die
      // Insel daneben sagt denselben Satz.
      return { ok: false, fehler: "Der Status konnte nicht geändert werden." };
    }

    revalidatePath(FAHRZEUGE_PFAD);
    return { ok: true };
  });
}

const EinheitenartSchema = z.object({
  id: z.string().min(1),
  einheitenart: z.enum(EINHEITENARTEN, { message: "Fahrzeug oder Tasche wählen" }),
});

/**
 * Traegt die Art an einer bestehenden Einheit nach — der Weg AUS dem
 * Zwischenstand heraus (DRK-309).
 *
 * ⚠️ SIE KANN AUCH EINE GESETZTE ART AENDERN, und das ist Absicht. Die erste
 * Zuordnung nach der Migration ist eine Aussage aus dem Gedaechtnis; wer sie
 * einmal falsch trifft, braucht einen Weg zurueck, der nicht „Einheit
 * stilllegen und neu anlegen" heisst — das verloere Soll, Bestand, Checks und
 * Journal. Der Audit-Trigger aus Migration 0010 protokolliert jede Aenderung,
 * die Korrektur ist also nachvollziehbar und nicht still.
 *
 * ⚠️ ES GIBT KEINEN WEG ZURUECK NACH `null`. „Ich weiss es doch nicht" ist
 * kein Zustand, den jemand HERSTELLT — er ist der, aus dem man kommt.
 */
export async function setEinheitenart(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    let v: z.output<typeof EinheitenartSchema>;
    try {
      v = EinheitenartSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }

    try {
      if (!findeFahrzeug(db, v.id)) {
        return { ok: false, fehler: "Einheit nicht gefunden." };
      }
      // Eine Tasche gehört zu keinem Stammfahrzeug (IDA-258): der Verweis fällt mit der Art.
      db.update(lagerorte)
        .set({ einheitenart: v.einheitenart, ...(v.einheitenart === "tasche" ? { stammId: null } : {}) })
        .where(and(eq(lagerorte.id, v.id), eq(lagerorte.typ, "fahrzeug")))
        .run();
    } catch {
      return { ok: false, fehler: "Art konnte nicht gespeichert werden." };
    }

    revalidatePath(FAHRZEUGE_PFAD);
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.id));
    return { ok: true };
  });
}

const SollSchema = z.object({
  id: z.string().min(1).optional(),
  fahrzeugId: z.string().min(1),
  fachLabel: z.string().trim().min(1, "Fach darf nicht leer sein"),
  artikelId: z.string().min(1, "Artikel wählen"),
  soll: z.coerce.number().int().positive("Soll muss größer als 0 sein"),
  /** IDA-476: fehlt sie bei einer neuen Position, kommt die Position ans Ende ihres Fachs. */
  sort: z.coerce.number().int().optional(),
  /** IDA-223. Fehlt er, bleibt der gespeicherte Wert — das Soll-Feld sendet ihn nicht. */
  immerZaehlen: z.boolean().optional(),
  /**
   * IDA-247: „OK bis". Fehlt er, bleibt der gespeicherte Wert; `null` loescht
   * den Bereich. Gespeichert wird immer `sollMaxNorm` — auch beim Fehlen, weil
   * ein hochgezogenes Soll einen alten Bereich ueberholen kann.
   */
  sollMax: z.number().int().positive().max(9999).nullable().optional(),
});

/**
 * Eine bearbeitete Vorlagen-Position wird manuell ueberschrieben und bleibt
 * damit bei spaeteren Vorlagen-Syncs unangetastet. Setzen belebt auch einen
 * zuvor entfernten Grabstein wieder.
 */
export async function sollPositionSetzen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis<{ id: string }>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<{ id: string }>> => {

    let v: z.output<typeof SollSchema>;
    try {
      v = SollSchema.parse(eingabe);
    } catch (e) {
      return validierungsFehler(e);
    }

    const id = v.id ?? newId();
    try {
      if (!findeFahrzeug(db, v.fahrzeugId)) {
        return { ok: false, fehler: EINHEIT_FEHLT };
      }
      if (v.id) {
        const row = db.select().from(sollPositionen)
          .where(eq(sollPositionen.id, v.id)).get();
        if (!row || row.fahrzeugId !== v.fahrzeugId) {
          return { ok: false, fehler: "Soll-Position nicht gefunden." };
        }
        const ueberschrieben = row?.templatePositionId
          ? true
          : (row?.ueberschrieben ?? false);

        db.update(sollPositionen)
          .set({
            fahrzeugId: v.fahrzeugId,
            fachLabel: v.fachLabel,
            artikelId: v.artikelId,
            soll: v.soll,
            ...(v.sort === undefined ? {} : { sort: v.sort }),
            ueberschrieben,
            entfernt: false,
            ...(v.immerZaehlen === undefined ? {} : { immerZaehlen: v.immerZaehlen }),
            sollMax: sollMaxNorm(v.soll, v.sollMax === undefined ? row.sollMax : v.sollMax),
          })
          .where(eq(sollPositionen.id, v.id))
          .run();
      } else {
        db.insert(sollPositionen).values({
          id,
          fahrzeugId: v.fahrzeugId,
          fachLabel: v.fachLabel,
          artikelId: v.artikelId,
          soll: v.soll,
          sort: v.sort ?? naechsteSortierung(
            db.select({ sort: sollPositionen.sort, fachLabel: sollPositionen.fachLabel })
              .from(sollPositionen).where(eq(sollPositionen.fahrzeugId, v.fahrzeugId)).all()
              .filter((z) => z.fachLabel === v.fachLabel).map((z) => z.sort),
          ),
          immerZaehlen: v.immerZaehlen ?? false,
          sollMax: sollMaxNorm(v.soll, v.sollMax),
        }).run();
      }
    } catch {
      return { ok: false, fehler: "Soll-Position konnte nicht gespeichert werden." };
    }

    revalidatePath(FAHRZEUGE_PFAD);
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.fahrzeugId));
    return { ok: true, wert: { id } };
  });
}

const OrdnenSchema = z.object({
  fahrzeugId: z.string().min(1),
  fachLabel: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1).max(500),
});

/**
 * IDA-476 — DIE REIHENFOLGE IM FACH EINER EINHEIT. `ids` ist das ganze Fach in der neuen Folge.
 *
 * ⚠️ NUR FÜR EIN FACH OHNE VORLAGEN-ZEILEN. Deren Platz setzt die Vorlage (`templatePositionenOrdnen`),
 * und der nächste Abgleich zöge eine hier gelegte Folge still zurück. Ein Fach mit Zeilen aus der
 * Vorlage wird deshalb abgelehnt, auch wenn darin zusätzlich eigene Zeilen stehen.
 */
export async function sollPositionenOrdnen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    const geparst = OrdnenSchema.safeParse(eingabe);
    if (!geparst.success) return validierungsFehler(geparst.error);
    const v = geparst.data;

    try {
      if (!findeFahrzeug(db, v.fahrzeugId)) return { ok: false, fehler: EINHEIT_FEHLT };
      const imFach = db.select().from(sollPositionen)
        .where(eq(sollPositionen.fahrzeugId, v.fahrzeugId)).all()
        .filter((z) => z.fachLabel === v.fachLabel);
      if (imFach.some((z) => z.templatePositionId !== null)) return { ok: false, fehler: FOLGE_AUS_VORLAGE };
      if (!vollstaendigeReihenfolge(imFach.map((z) => z.id), v.ids)) {
        return { ok: false, fehler: REIHENFOLGE_VERALTET };
      }
      db.transaction((tx) => {
        v.ids.forEach((id, i) => {
          tx.update(sollPositionen).set({ sort: i + 1 }).where(eq(sollPositionen.id, id)).run();
        });
      });
    } catch {
      return { ok: false, fehler: "Reihenfolge konnte nicht gespeichert werden." };
    }

    revalidatePath(FAHRZEUGE_PFAD);
    revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", v.fahrzeugId));
    return { ok: true };
  });
}

const PositionIdSchema = z.object({ id: z.string().min(1) });

/**
 * Vorlagen-Positionen bleiben als Grabsteine erhalten, damit der naechste
 * Sync sie nicht wieder anlegt. Manuelle Positionen werden hart geloescht.
 * Bleibt fuer den Artikel kein aktives Fach am Fahrzeug, wird auch dessen
 * gegenstandslose Verfall-Angabe entfernt.
 */
export async function sollPositionEntfernen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    let v: z.output<typeof PositionIdSchema>;
    try {
      v = PositionIdSchema.parse(eingabe);
    } catch {
      return { ok: false, fehler: "Ungültige Eingabe." };
    }

    let row: typeof sollPositionen.$inferSelect | undefined;
    try {
      row = db.transaction((tx) => {
        const gefunden = tx.select().from(sollPositionen)
          .where(eq(sollPositionen.id, v.id)).get();

        if (gefunden?.templatePositionId) {
          tx.update(sollPositionen)
            .set({ entfernt: true })
            .where(eq(sollPositionen.id, v.id))
            .run();
        } else {
          tx.delete(sollPositionen)
            .where(eq(sollPositionen.id, v.id))
            .run();
        }

        if (gefunden) {
          const restPositionen = tx
            .select({ id: sollPositionen.id, entfernt: sollPositionen.entfernt })
            .from(sollPositionen)
            .where(and(
              eq(sollPositionen.fahrzeugId, gefunden.fahrzeugId),
              eq(sollPositionen.artikelId, gefunden.artikelId),
            ))
            .all()
            .filter((position) => position.id !== v.id && !position.entfernt);

          if (restPositionen.length === 0) {
            loescheVerfallEintrag(tx, gefunden.fahrzeugId, gefunden.artikelId);
          } else if (gefunden.templatePositionId) {
            // IDA-412: der Grabstein trägt kein Fachdatum mehr (hart gelöscht nimmt es die Kaskade mit).
            loescheFachVerfallDerPosition(tx, gefunden.id);
          }
        }

        return gefunden;
      });
    } catch {
      return { ok: false, fehler: "Soll-Position konnte nicht entfernt werden." };
    }

    if (row) revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", row.fahrzeugId));
    revalidatePath(VERFALL_PFAD);
    revalidatePath(FAHRZEUGE_PFAD);
    return { ok: true };
  });
}

/** Hebt den Grabstein einer zuvor entfernten Vorlagen-Position auf. */
export async function sollPositionWiederherstellen(
  eingabe: unknown,
  db: DB = getDb(),
): Promise<ActionErgebnis> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis> => {

    let v: z.output<typeof PositionIdSchema>;
    try {
      v = PositionIdSchema.parse(eingabe);
    } catch {
      return { ok: false, fehler: "Ungültige Eingabe." };
    }

    let row: typeof sollPositionen.$inferSelect | undefined;
    try {
      row = db.select().from(sollPositionen)
        .where(eq(sollPositionen.id, v.id)).get();
      db.update(sollPositionen)
        .set({ entfernt: false })
        .where(eq(sollPositionen.id, v.id))
        .run();
    } catch {
      return {
        ok: false,
        fehler: "Soll-Position konnte nicht wiederhergestellt werden.",
      };
    }

    if (row) revalidatePath(verwaltungDetailPfadIntern("fahrzeuge", row.fahrzeugId));
    revalidatePath(FAHRZEUGE_PFAD);
    return { ok: true };
  });
}

const NICHT_LESBAR = "Die Fahrzeugverwaltung ist gerade nicht erreichbar. Bitte später noch einmal versuchen.";

/**
 * IDA-258 — Vorschau des Abgleichs mit der Fahrzeugverwaltung: liest deren veröffentlichte
 * Bereitstellung samt Zuordnungen aus dem Erstimport und plant gegen die Fahrzeuge. Schreibt nichts.
 */
export async function stammVorschauAction(): Promise<ActionErgebnis<StammPlan>> {
  await requireLagerbuchAdmin();
  try {
    return { ok: true, wert: planeStammGegenBestand(getDb(), bereitgestellteFahrzeuge(), zuordnungenFuer("lagerbuch")) };
  } catch {
    return { ok: false, fehler: NICHT_LESBAR };
  }
}

/** Plant neu (beide Seiten können sich seit der Vorschau geändert haben) und schreibt. */
export async function stammUebernehmenAction(): Promise<ActionErgebnis<StammErgebnis>> {
  const auditViewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(auditViewer) }, async (): Promise<ActionErgebnis<StammErgebnis>> => {
    let plan: StammPlan;
    try {
      plan = planeStammGegenBestand(getDb(), bereitgestellteFahrzeuge(), zuordnungenFuer("lagerbuch"));
    } catch {
      return { ok: false, fehler: NICHT_LESBAR };
    }
    const wert = wendeStammAbgleichAn(getDb(), plan);
    revalidatePath(FAHRZEUGE_PFAD);
    return { ok: true, wert };
  });
}
