/**
 * Kopieren auch über http: `navigator.clipboard` gibt es nur im sicheren Kontext (https, `localhost`), auf
 * `*.localtest.me` fehlt es. Dann ein unsichtbares Textfeld mit `execCommand("copy")`. Nie ein Wurf; „manuell“
 * heißt: der Aufrufer bittet, selbst zu markieren. Eigene Kopie nach `kommplan/_ui/teilen/zwischenablage.ts`
 * (Modul-Interna sind kein API).
 */
export async function kopiere(text: string): Promise<"kopiert" | "manuell"> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return "kopiert";
    }
  } catch { /* weiter mit dem Rückfall */ }
  const vorher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const feld = document.createElement("textarea");
  feld.value = text;
  feld.setAttribute("readonly", "");
  feld.setAttribute("aria-hidden", "true");
  Object.assign(feld.style, { position: "fixed", top: "0", left: "0", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(feld);
  try {
    feld.focus({ preventScroll: true });
    feld.select();
    return document.execCommand("copy") ? "kopiert" : "manuell";
  } catch {
    return "manuell";
  } finally {
    feld.remove();
    vorher?.focus();
  }
}
