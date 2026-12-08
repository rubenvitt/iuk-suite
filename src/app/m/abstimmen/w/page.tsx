import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { leseWahlcode } from "../_lib/wahl/abfragen";
import { Rahmen } from "./Rahmen";
import { UNBEKANNT } from "./zustaende";
import s from "./stimmzettel.module.css";

/*
 * Wahlcode von Hand eingeben — der Weg, wenn der QR-Code nicht geht. Ein natives GET-Formular auf diese
 * Seite selbst: kein JavaScript nötig, nichts geht verloren. Die Seite bringt den Code in die eine
 * Schreibweise (`leseWahlcode`: Groß/klein, Leerzeichen, Bindestriche, O/0, I/L/1 egal) und leitet auf
 * `/w/<CODE>` weiter. Ob es den Code gibt, sagt erst der Stimmzettel — hier wird nur die Form geprüft.
 */
export const metadata: Metadata = {
  title: "Geheime Wahl",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const FELD = "code";

export default async function WahlcodeSeite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const eingabe = (await searchParams)[FELD];
  const getippt = typeof eingabe === "string" ? eingabe : undefined;

  let meldung: string | null = null;
  if (getippt !== undefined) {
    const kanonisch = leseWahlcode(getippt);
    if (kanonisch) redirect(`/w/${kanonisch}`);
    meldung = getippt.trim() === "" ? "Bitte gib deinen Wahlcode ein." : UNBEKANNT;
  }

  return (
    <Rahmen kicker="Geheime Wahl" titel="Wahlcode eingeben">
      <p className="ab-text">
        Der Code steht auf deiner Karte unter dem QR-Code. Groß- und Kleinschreibung und Bindestriche sind egal.
      </p>
      <form className={s.codeformular} method="get">
        <label className={s.feldLabel} htmlFor="wahlcode">
          Wahlcode
        </label>
        <input
          id="wahlcode"
          name={FELD}
          className={s.codefeld}
          defaultValue={getippt}
          placeholder="z. B. K7QM-3XRP-9TDF"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={40}
          aria-invalid={meldung ? true : undefined}
          aria-describedby={meldung ? "wahlcode-meldung" : undefined}
        />
        {meldung && (
          <p className={s.feldMeldung} id="wahlcode-meldung" role="alert">
            {meldung}
          </p>
        )}
        <button type="submit" className={s.knopf}>
          Weiter
        </button>
      </form>
    </Rahmen>
  );
}
