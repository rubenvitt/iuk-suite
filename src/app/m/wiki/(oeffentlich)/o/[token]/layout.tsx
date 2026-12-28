import { freigabeOder404 } from "../../../_lib/leseansicht";

/**
 * FALLE 23 FÜR DIE LESEANSICHT: falscher, abgeschalteter oder abgelaufener Link (und jeder fremde Host) ist hier ein
 * echtes 404 — oberhalb jeder `loading.tsx`, sonst wäre es still ein HTTP 200. Kein Anmelde-Riegel: der Token IST
 * der Riegel (`_lib/leseansicht.ts`). Die Seiten darunter fragen noch einmal; der Abruf ist je Anfrage gecacht.
 * Die neutrale Seite kommt aus `o/not-found.tsx`. `leseansicht-grenze.test.ts` hält jede `loading.tsx` darüber fern.
 */
export default async function FreigabeSchutz({ children, params }: { children: React.ReactNode; params: Promise<{ token: string }> }) {
  await freigabeOder404((await params).token);
  return children;
}
