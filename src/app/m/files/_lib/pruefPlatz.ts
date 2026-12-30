/**
 * WIE VIELE FREIGABE-PASSWÖRTER GLEICHZEITIG GEPRÜFT WERDEN (IDA-514, F15, CWE-770). Eine Prüfung kostet rund 0,2 s
 * Rechenzeit in einem der vier libuv-Threads, die sich die ganze Suite mit Datei- und Namensauflösung teilt. Höchstens
 * `PRUEF_PARALLEL` laufen, je Freigabe höchstens EINE: eine geflutete Freigabe lässt den anderen immer einen Platz.
 * Der Rest wartet der Reihe nach; `null` heißt: Schlange voll, gerade nicht prüfen.
 *
 * Bewusst KEIN Budget je Freigabe oder Modul über die Zeit: ein verteilter Absender hätte es sofort verbraucht und
 * damit alle Empfänger ausgesperrt. Die Schlange ist nach Sekunden wieder leer, sobald er aufhört.
 *
 * `JE_FREIGABE_WARTEND` liegt nicht unter dem Zähler je Absender (10): einer allein bekommt die volle Schlange nie zu
 * sehen und erfährt an ihr nicht, ob es eine Freigabe gibt.
 */
export const PRUEF_PARALLEL = 2;
export const JE_FREIGABE_WARTEND = 10;
export const WARTEND_MAX = 40;

const laufend = new Set<string>();
const wartend: { id: string; los: () => void }[] = [];

export async function mitPruefplatz<T>(freigabeId: string, pruefe: () => Promise<T>): Promise<T | null> {
  if (laufend.size >= PRUEF_PARALLEL || laufend.has(freigabeId)) {
    if (wartend.length >= WARTEND_MAX || wartend.filter((w) => w.id === freigabeId).length >= JE_FREIGABE_WARTEND) return null;
    // `los` ruft erst, wer den Platz schon für uns belegt hat (unten).
    await new Promise<void>((los) => { wartend.push({ id: freigabeId, los }); });
  } else {
    laufend.add(freigabeId);
  }
  try {
    return await pruefe();
  } finally {
    laufend.delete(freigabeId);
    const i = wartend.findIndex((w) => !laufend.has(w.id));
    if (i >= 0) {
      const [naechster] = wartend.splice(i, 1);
      laufend.add(naechster.id);
      naechster.los();
    }
  }
}
