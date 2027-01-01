"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../offline/client";
import { localStore } from "../offline/localStore";
import styles from "./uav.module.css";

/**
 * Teilnehmer-Login — Port aus uav-praxis/src/pages/LoginPage.tsx, hier ohne
 * `AuthContext`: `LoginForm` spricht `api.participantLogin` direkt.
 *
 * Magic-Link (`code`-Prop): löst SOFORT ein, mit dem Rohwert aus der URL —
 * keine Normalisierung auf dem Client, die Suite normalisiert serverseitig
 * (`codeNormalisieren` in `_lib/code.ts`). Erfolg → `window.location.replace("/")`,
 * ein VOLLER Reload, damit die Teilnehmer-Insel mit der neuen Session
 * (Cookie) startet statt mit einem clientseitig veralteten Identitäts-Cache.
 * Diesen Cache und die Konto-Weiche verwirft `kontoWechselVorbereiten` nach dem
 * Login und VOR dem Reload (DRK-286): sonst startete die Insel für einen Moment
 * mit dem Konto der vorigen Person. Ein gescheiterter Login ändert das Cookie
 * nicht und lässt beides stehen.
 */
export function LoginForm({ code }: { code?: string }) {
  const [eingabe, setEingabe] = useState("");
  const [laden, setLaden] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const magicVerarbeitet = useRef(false);

  useEffect(() => {
    if (magicVerarbeitet.current) return;
    if (!code) return;
    magicVerarbeitet.current = true;

    void (async () => {
      setLaden(true);
      try {
        await api.participantLogin(code);
        localStore.kontoWechselVorbereiten();
        window.location.replace("/");
      } catch (e) {
        setEingabe(code);
        setFehler(fehlermeldungAus(e));
        setLaden(false);
      }
    })();
  }, [code]);

  async function absenden(e: FormEvent) {
    e.preventDefault();
    if (!eingabe.trim()) return;
    setLaden(true);
    setFehler(null);
    try {
      await api.participantLogin(eingabe);
      localStore.kontoWechselVorbereiten();
      window.location.replace("/");
    } catch (err) {
      setFehler(fehlermeldungAus(err));
      setLaden(false);
    }
  }

  return (
    <form className={styles["login-form"]} onSubmit={absenden} noValidate>
      <label htmlFor="login-code">Persönlicher Code</label>
      <input
        id="login-code"
        name="code"
        className={styles["login-code"]}
        type="text"
        inputMode="text"
        autoCapitalize="off"
        autoComplete="one-time-code"
        autoCorrect="off"
        spellCheck={false}
        autoFocus
        value={eingabe}
        onChange={(e) => { setEingabe(e.target.value); setFehler(null); }}
        disabled={laden}
        aria-invalid={fehler ? true : undefined}
        aria-describedby={fehler ? "login-fehler" : undefined}
        placeholder="z. B. ABCD-1234"
      />

      {fehler && (
        <p id="login-fehler" className={styles["login-fehler"]} role="alert">
          {fehler}
        </p>
      )}

      <button
        type="submit"
        className={`${styles["btn-primaer"]} ${styles["login-button"]}`}
        disabled={laden || !eingabe.trim()}
      >
        {laden ? "Anmelden…" : "Anmelden"}
      </button>
    </form>
  );
}

const CODE_GILT_NICHT =
  "Dieser Code gilt nicht oder nicht mehr. Prüf deine Eingabe oder frag nach einem neuen Code.";

function fehlermeldungAus(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "rate_limited") return e.message;
    if (e.code === "network_error") return "Keine Verbindung. Prüf dein Netz und versuch es noch einmal.";
    // `validation_error` ist ein Code, der für jeden echten zu lang ist.
    if (e.code === "invalid_code" || e.code === "validation_error") return CODE_GILT_NICHT;
  }
  return "Die Anmeldung hat nicht geklappt. Versuch es bitte noch einmal.";
}
