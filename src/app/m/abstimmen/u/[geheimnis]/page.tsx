import type { Metadata } from "next";
import { turnstileSiteKey } from "@/core/turnstile/server";
import { zeitFormat } from "@/core/zeit";
import { getDb } from "../../_db/client";
import { umfragePerGeheimnis } from "../../_lib/umfrage/abfragen";
import { Formular } from "../../_ui/umfrage/Formular";
import { Rahmen } from "../../w/Rahmen";
import s from "../umfrage.module.css";

/*
 * Die Umfrage hinter dem öffentlichen Link (QR oder Link). Keine Anmeldung: das Geheimnis im Pfad ist die einzige
 * Berechtigung. Bewusst KEINE `loading.tsx` (Falle 23) und kein `notFound()`: ein unbekanntes Geheimnis bekommt
 * eine ruhige Seite statt der 404 der Suite.
 *
 * Nur eine OFFENE Umfrage zeigt ihre Fragen. Entwurf und beendet (auch per abgelaufener Frist,
 * `effektiverUmfrageStatus`) zeigen allein den Zustand — der Entwurf ist noch nicht für fremde Augen.
 *
 * Das Geheimnis steht im Pfad. Damit es nicht über den Referrer an eine fremde Adresse wandert, sendet die
 * Seite keinen (`referrer: "no-referrer"`).
 */
export const metadata: Metadata = {
  title: "Umfrage",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const UNBEKANNT = "Diese Umfrage gibt es nicht.";
const NICHT_FREIGEGEBEN = "Diese Umfrage ist noch nicht freigegeben.";
const BEENDET = "Diese Umfrage ist beendet.";

function Hinweis({ titel, text, weg }: { titel: string; text: string; weg?: { href: string; text: string } }) {
  return (
    <Rahmen kicker="Umfrage" titel={titel}>
      <div className={s.ende}>
        <p className={s.endeText}>{text}</p>
        {weg && (
          <a className={s.zweitknopf} href={weg.href}>
            {weg.text}
          </a>
        )}
      </div>
    </Rahmen>
  );
}

function fristText(frist: number): string {
  const f = zeitFormat("de-DE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return `Offen bis ${f.format(frist)} Uhr.`;
}

export default async function UmfrageSeite({ params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  const u = umfragePerGeheimnis(getDb(), geheimnis);

  if (!u) return <Hinweis titel={UNBEKANNT} text="Prüf den Link oder scanne den QR-Code noch einmal." />;
  if (u.status === "entwurf") {
    return (
      <Hinweis
        titel={NICHT_FREIGEGEBEN}
        text="Sobald sie offen ist, kannst du hier antworten. Lade die Seite dann neu."
        // Relativ: gilt auf dem Modul-Host (`/u/…`) und unter `/m/abstimmen/u/…` auf jedem anderen Suite-Host.
        weg={{ href: geheimnis, text: "Neu laden" }}
      />
    );
  }
  if (u.status !== "offen") return <Hinweis titel={BEENDET} text="Es werden keine Antworten mehr angenommen." />;

  return (
    <Rahmen kicker="Umfrage" titel={u.titel}>
      {u.frist !== null && <p className={`ab-meta ${s.frist}`}>{fristText(u.frist)}</p>}
      <noscript>
        <p className={s.meldung}>Zum Antworten braucht diese Seite JavaScript.</p>
      </noscript>
      <Formular fragen={u.fragen} einleitung={u.einleitung} abschluss={u.abschluss} geheimnis={geheimnis} siteKey={turnstileSiteKey()} />
    </Rahmen>
  );
}
