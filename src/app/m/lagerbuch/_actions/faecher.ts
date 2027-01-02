"use server";
import { withAuditContext, auditActor } from "@/core/audit/server";
import { pruefSatz } from "@/core/formular/fehler";
import { lagerbuchAbgleichen } from "@/app/m/wartung/_lib/lagerbuchLauf";
import { revalidatePath } from "next/cache";
import { getDb, type DB } from "../_db/client";
import { type ActionErgebnis, zodFehler } from "../_lib/actionErgebnis";
import { rundgang, mitKasten } from "../_lib/domain/grundriss";
import { FachpflegeSchema, type FachpflegeErgebnis, type Tat, type Ziel } from "../_lib/fachpflege";
import { faecherVonPlan } from "../_lib/lesepfade/fachplaene";
import type { Tx } from "../_lib/schreibpfade/abbuchung";
import { revalidiereBestand } from "../_lib/revalidierung";
import { FachFehler } from "../_lib/schreibpfade/fachFehler";
import * as inhalt from "../_lib/schreibpfade/fachinhalt";
import { macheRueckgaengig, mitRueckweg, vergissRueckweg } from "../_lib/schreibpfade/rueckweg";
import { requireLagerbuchAdmin } from "../_lib/zugang";

/**
 * IDA-538 — DIE FACHPFLEGE: eine Action für jede Änderung auf dem Blatt eines Fahrzeugs, einer
 * Tasche oder einer Vorlage. Was sie tut, steht in `_lib/schreibpfade/fachinhalt.ts`; hier liegen
 * der Riegel, die Prüfung der Eingabe, die Transaktion und der Rückweg.
 */
const NICHT_GESPEICHERT = "Das konnte nicht gespeichert werden. Versuch es bitte noch einmal.";

/** Nach dem Commit: das Blatt, die Listen und der Check lesen neu. */
function neuLesen(): void {
  revalidiereBestand();
  revalidatePath("/m/lagerbuch", "layout");
}

type Folge = { betroffen: string[]; fach?: string; umgesetzt?: boolean };

function tue(tx: Tx, ziel: Ziel, tat: Tat): Folge {
  const nur = (art: Ziel["art"]) => { if (ziel.art !== art) throw new FachFehler("Das geht hier nicht."); };
  switch (tat.art) {
    case "fach-neu": return { betroffen: [], fach: inhalt.fachAnlegen(tx, ziel, undefined, tat.tasche).name };
    case "fach-name": return { betroffen: [], fach: inhalt.fachUmbenennen(tx, ziel, tat.fach, tat.name) };
    case "tasche-neu": return { betroffen: [], fach: inhalt.tascheAnlegen(tx, ziel, tat.fach, tat.umriss) };
    case "tasche-umriss": inhalt.tascheZeichnen(tx, ziel, tat.fach, tat.umriss); return { betroffen: [] };
    case "tasche-weg": inhalt.tascheWeg(tx, ziel, tat.fach); return { betroffen: [] };
    case "tasche-aus": return { betroffen: [], fach: inhalt.tascheZusammenstellen(tx, ziel, tat.faecher, tat.name, tat.umriss) };
    case "fach-umhaengen": return { betroffen: [], fach: inhalt.faecherVerschieben(tx, ziel, tat.faecher, tat.tasche) };
    case "fach-weg": inhalt.fachLoeschen(tx, ziel, tat.fach); return { betroffen: [] };
    case "fach-folge": inhalt.faecherOrdnen(tx, ziel, tat.faecher); return { betroffen: [] };
    case "rundgang": {
      const planId = inhalt.planSichern(tx, ziel);
      // IDA-540: ums Fahrzeug geht es nur mit dessen Fächern; die Taschen behalten ihre Stelle davor oder danach.
      const plan = faecherVonPlan(tx, planId);
      const folge = rundgang(mitKasten(plan.filter((f) => !f.tasche)));
      const erstes = plan.findIndex((f) => !f.tasche);
      inhalt.faecherOrdnen(tx, ziel, [
        ...plan.filter((f, i) => f.tasche && i < erstes), ...folge, ...plan.filter((f, i) => f.tasche && i > erstes),
      ].map((f) => f.name));
      return { betroffen: [] };
    }
    case "kasten": inhalt.kastenSetzen(tx, ziel, tat.fach, tat.kasten); return { betroffen: [] };
    case "umriss": inhalt.umrissSetzen(tx, ziel, tat.umriss); return { betroffen: [] };
    case "nur-hier": nur("einheit"); inhalt.eigenerPlanAusGemeinsamem(tx, ziel.id); return { betroffen: [] };
    case "soll": {
      const { art: _art, id, ...werte } = tat;
      inhalt.sollAendern(tx, ziel, id, werte);
      return { betroffen: [id] };
    }
    case "dazu": return { betroffen: [inhalt.sollDazu(tx, ziel, tat.fach, tat.artikelId)] };
    case "dazu-neu": return { betroffen: [inhalt.sollDazu(tx, ziel, tat.fach, inhalt.artikelAnlegen(tx, tat.name))] };
    case "streichen": inhalt.sollStreichen(tx, ziel, tat.id); return { betroffen: [tat.id] };
    case "folge": inhalt.sollOrdnen(tx, ziel, tat.ids); return { betroffen: [] };
    case "legen": {
      const { umgesetzt } = inhalt.legeInFach(tx, ziel, tat.dinge, tat.fach);
      return { betroffen: tat.dinge.filter((d) => d.art === "soll").map((d) => d.id), umgesetzt };
    }
    case "angleichen": nur("einheit"); inhalt.angleichen(tx, ziel.id, tat.templatePositionId); return { betroffen: [] };
    case "fuer-alle": nur("einheit"); inhalt.fuerAlle(tx, ziel.id, tat.ids); return { betroffen: [] };
    case "uebertragen": nur("vorlage"); inhalt.aufAlleUebertragen(tx, ziel.id); return { betroffen: [] };
    case "verbinden": nur("vorlage"); inhalt.verbinden(tx, ziel.id, tat.einheiten); return { betroffen: [] };
  }
}

export async function fachpflege(eingabe: unknown, db: DB = getDb()): Promise<ActionErgebnis<FachpflegeErgebnis>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<FachpflegeErgebnis>> => {
    const geparst = FachpflegeSchema.safeParse(eingabe);
    if (!geparst.success) {
      const feldFehler = zodFehler(geparst.error);
      return { ok: false, fehler: pruefSatz(feldFehler), ...(feldFehler ? { feldFehler } : {}) };
    }
    const { ziel, tat, nach } = geparst.data;
    try {
      const { wert, merken } = db.transaction((tx) =>
        mitRueckweg(tx, viewer.sub, () => {
          const folge = tue(tx, ziel, tat);
          const fuerAlle = ziel.art === "einheit" && folge.betroffen.length > 0 && inhalt.hatVorlage(tx, ziel.id)
            ? inhalt.abweichendeZeilen(tx, ziel.id, folge.betroffen)
            : [];
          return { ...folge, fuerAlle };
        }, nach));
      const zurueck = merken();
      if (wert.umgesetzt) lagerbuchAbgleichen();
      neuLesen();
      return { ok: true, wert: { zurueck, fuerAlle: wert.fuerAlle, fach: wert.fach ?? null } };
    } catch (e) {
      return { ok: false, fehler: e instanceof FachFehler ? e.message : NICHT_GESPEICHERT };
    }
  });
}

export async function fachpflegeRueckgaengig(kennung: unknown, db: DB = getDb()): Promise<ActionErgebnis<null>> {
  const viewer = await requireLagerbuchAdmin();
  return withAuditContext({ actor: auditActor(viewer) }, async (): Promise<ActionErgebnis<null>> => {
    if (typeof kennung !== "string") return { ok: false, fehler: NICHT_GESPEICHERT };
    try {
      db.transaction((tx) => macheRueckgaengig(tx, viewer.sub, kennung));
      vergissRueckweg(kennung);
      lagerbuchAbgleichen();
      neuLesen();
      return { ok: true, wert: null };
    } catch (e) {
      return { ok: false, fehler: e instanceof FachFehler ? e.message : NICHT_GESPEICHERT };
    }
  });
}
