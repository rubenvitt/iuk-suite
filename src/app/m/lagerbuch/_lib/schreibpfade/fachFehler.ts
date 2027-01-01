/** Ein Grund, den die Person lesen soll; alles andere bleibt ein allgemeiner Fehler (`_actions/faecher.ts`). */
export class FachFehler extends Error {
  constructor(text: string) {
    super(text);
    this.name = "FachFehler";
  }
}
