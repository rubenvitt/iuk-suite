import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../../_db/client";
import { requireAbstimmenHost } from "../../../_lib/host";
import { antwortZahl } from "../../../_lib/umfrage/abfragen";
import { umfrageLink } from "../../../_lib/umfrage/link";
import { verwaltbareUmfrageOder404 } from "../../../_lib/umfrage/seite";
import { linkBasisAus } from "../../../_lib/wahl/seite";
import { requireAbstimmenZugang } from "../../../_lib/zugang";
import { Baukasten } from "../../../_ui/umfrage/Baukasten";

export const dynamic = "force-dynamic";

/**
 * DIE SEITE EINER UMFRAGE: der Baukasten mit Live-Vorschau, Zustand und Teilen. Zugang und Besitz prüft schon
 * `layout.tsx`; hier noch einmal, weil eine Seite nie allein vom Layout abhängt. Der Baukasten bekommt nur
 * serialisierbare Werte (Falle 9); die Actions importiert er selbst.
 */
export default async function UmfrageSeite({ params }: { params: Promise<{ umfrageId: string }> }) {
  const kopf = await headers();
  requireAbstimmenHost(kopf);
  const viewer = await requireAbstimmenZugang();
  const u = verwaltbareUmfrageOder404(viewer, (await params).umfrageId);
  return (
    <Seite typ="uebersicht">
      <Baukasten
        // Neu aufbauen, wenn eine andere Umfrage kommt (Duplizieren navigiert zwischen zwei Baukästen).
        key={u.id}
        umfrage={{
          id: u.id,
          titel: u.titel,
          einleitung: u.einleitung,
          abschluss: u.abschluss,
          fragen: u.fragen,
          frist: u.frist,
          status: u.status,
          gespeicherterStatus: u.gespeicherterStatus,
          geheimnis: u.geheimnis,
        }}
        antworten={antwortZahl(getDb(), u.id)}
        link={umfrageLink(linkBasisAus(kopf), u.geheimnis)}
      />
    </Seite>
  );
}

export const metadata = { title: "Umfrage" };
