/**
 * EINE UNTERLAGE IN STÜCKEN ANNEHMEN (IDA-438) — die App lädt ein Handbuch bis `UNTERLAGE_MAX_BYTES` in Stücken
 * von `UNTERLAGE_STUECK_BYTES` hoch (Begründung dort). Jedes Stück wird an eine Teildatei unter
 * `DATA_DIR/wartung/unterlagen/eingang/` gehängt; derselbe Ordner wie die Ablage, damit das Ablegen eines PDF ein
 * Umbenennen bleibt.
 *
 * Ein Eingang gehört einer Person an einem Gerät (`<id>.json` neben `<id>.teil`): ein Stück einer anderen Person
 * oder an ein anderes Gerät wird abgewiesen. Ein Stück muss genau an der Stelle ansetzen, an der die Teildatei
 * endet; sonst nennt die Antwort die richtige Stelle. Alles an einem Eingang läuft nacheinander (`nacheinander`), und
 * der Abschluss gibt eine eigene Kopie heraus: abgelegt wird, was ClamAV geprüft hat (IDA-517). Liegengebliebene Eingänge räumt der Beginn des nächsten weg.
 *
 * `DATA_DIR` wird bei jedem Aufruf gelesen (`wurzel()`). Nur serverseitig.
 */
import { randomUUID } from "node:crypto";
import { appendFile, copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UNTERLAGE_MAX_BYTES, UNTERLAGE_STUECK_BYTES } from "./unterlagenGrenzen";
import { wurzel } from "./unterlagen";

const ID_MUSTER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Nach so langer Zeit ohne neues Stück gilt ein Eingang als aufgegeben. */
export const EINGANG_VERFALL_MS = 24 * 60 * 60 * 1000;

export interface Besitz { geraetId: string; sub: string }
interface Meta extends Besitz { gesamt: number }

export type Anhaengen =
  | { ok: true; bytes: number }
  | { ok: false; grund: "unbekannt" | "zu_gross" }
  | { ok: false; grund: "versatz"; erwartet: number };

function ordner(): string {
  return join(wurzel(), "eingang");
}

function pfade(id: string): { teil: string; meta: string } {
  if (!ID_MUSTER.test(id)) throw new Error(`[wartung][eingang] id "${id}" kann kein Pfad werden`);
  return { teil: join(ordner(), `${id}.teil`), meta: join(ordner(), `${id}.json`) };
}

export function istEingangId(id: unknown): id is string {
  return typeof id === "string" && ID_MUSTER.test(id);
}

async function leseMeta(id: string, besitz: Besitz): Promise<Meta | null> {
  try {
    const m = JSON.parse(await readFile(pfade(id).meta, "utf8")) as Meta;
    return m.geraetId === besitz.geraetId && m.sub === besitz.sub ? m : null;
  } catch {
    return null;
  }
}

// Auf `globalThis`: Next bündelt je Route, einen Zustand auf Modulebene gäbe es sonst mehrfach.
const KETTEN = Symbol.for("iuk.wartung.eingang");
type MitKetten = typeof globalThis & { [KETTEN]?: Map<string, Promise<unknown>> };

/** Führt `arbeit` nach allem aus, was für diesen Eingang schon läuft. Ein Wurf hält die Nächsten nicht auf. */
async function nacheinander<T>(id: string, arbeit: () => Promise<T>): Promise<T> {
  const ketten = ((globalThis as MitKetten)[KETTEN] ??= new Map());
  const lauf = (ketten.get(id) ?? Promise.resolve()).then(arbeit);
  const ende = lauf.catch(() => {});
  ketten.set(id, ende);
  try {
    return await lauf;
  } finally {
    if (ketten.get(id) === ende) ketten.delete(id);
  }
}

/** Räumt Eingänge weg, an die seit `EINGANG_VERFALL_MS` nichts mehr gehängt wurde. Fehler hier stören nie. */
export async function raeumeEingangAuf(jetzt = Date.now()): Promise<void> {
  let namen: string[];
  try {
    namen = await readdir(ordner());
  } catch {
    return;
  }
  await Promise.allSettled(namen.map(async (name) => {
    const p = join(ordner(), name);
    if (jetzt - (await stat(p)).mtimeMs > EINGANG_VERFALL_MS) await rm(p, { force: true });
  }));
}

/** Legt einen leeren Eingang für eine Datei von `gesamt` Bytes an. `null`: leer oder größer als erlaubt. */
export async function beginneEingang(besitz: Besitz, gesamt: number): Promise<string | null> {
  if (!Number.isSafeInteger(gesamt) || gesamt <= 0 || gesamt > UNTERLAGE_MAX_BYTES) return null;
  await raeumeEingangAuf();
  await mkdir(ordner(), { recursive: true });
  const id = randomUUID();
  const { teil, meta } = pfade(id);
  await writeFile(teil, new Uint8Array(0));
  await writeFile(meta, JSON.stringify({ ...besitz, gesamt } satisfies Meta));
  return id;
}

/** Hängt ein Stück an, wenn es genau am Ende der Teildatei ansetzt und die angekündigte Größe nicht überschreitet. */
export function haengeAn(id: string, besitz: Besitz, ab: number, stueck: Uint8Array): Promise<Anhaengen> {
  return nacheinander(id, () => haengeAnAllein(id, besitz, ab, stueck));
}

async function haengeAnAllein(id: string, besitz: Besitz, ab: number, stueck: Uint8Array): Promise<Anhaengen> {
  const m = await leseMeta(id, besitz);
  if (!m) return { ok: false, grund: "unbekannt" };
  const { teil } = pfade(id);
  let bisher: number;
  try {
    bisher = (await stat(teil)).size;
  } catch {
    return { ok: false, grund: "unbekannt" };
  }
  if (ab !== bisher) return { ok: false, grund: "versatz", erwartet: bisher };
  if (stueck.byteLength > UNTERLAGE_STUECK_BYTES || bisher + stueck.byteLength > m.gesamt) return { ok: false, grund: "zu_gross" };
  await appendFile(teil, stueck);
  return { ok: true, bytes: bisher + stueck.byteLength };
}

/**
 * Schließt einen vollständigen Eingang: gibt den Pfad einer eigenen Kopie zurück, die der Aufrufer prüft und danach
 * ablegt (`legeUnterlageAusDateiAb` entfernt sie in jedem Fall). `null`: unbekannt, fremd oder noch nicht vollständig.
 *
 * Eine Kopie, kein Umbenennen: ein verspätetes Anhängen aus einem zweiten Prozess (Übergabe beim Ausrollen) träfe
 * über seinen offenen Deskriptor auch die umbenannte Datei. Die Kopie kennt nur der Aufrufer.
 */
export function schliesseEingang(id: string, besitz: Besitz): Promise<string | null> {
  return nacheinander(id, async () => {
    const m = await leseMeta(id, besitz);
    if (!m) return null;
    const { teil, meta } = pfade(id);
    const fertig = pfade(randomUUID()).teil;
    try {
      if ((await stat(teil)).size !== m.gesamt) return null;
      await copyFile(teil, fertig);
      if ((await stat(fertig)).size !== m.gesamt) {
        await rm(fertig, { force: true });
        return null;
      }
    } catch (fehler) {
      await rm(fertig, { force: true });
      if ((fehler as NodeJS.ErrnoException)?.code === "ENOENT") return null;
      throw fehler; // etwa kein Platz mehr: der Eingang bleibt liegen
    }
    await Promise.all([rm(teil, { force: true }), rm(meta, { force: true })]);
    return fertig;
  });
}

/** Wirft einen Eingang weg (Abbruch in der App). Ein fremder bleibt liegen. */
export function verwirfEingang(id: string, besitz: Besitz): Promise<void> {
  return nacheinander(id, async () => {
    if (!(await leseMeta(id, besitz))) return;
    const { teil, meta } = pfade(id);
    await Promise.all([rm(teil, { force: true }), rm(meta, { force: true })]);
  });
}

/** Schreibt Bytes, die schon ganz im Speicher sind (MCP-Werkzeug), als fertige Teildatei; gibt ihren Pfad zurück. */
export async function eingangAusBytes(bytes: Uint8Array): Promise<string> {
  await mkdir(ordner(), { recursive: true });
  const { teil } = pfade(randomUUID());
  await writeFile(teil, bytes);
  return teil;
}
