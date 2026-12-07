"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  abonniereMerkliste, ausRoh, merklisteRoh, merklisteRohServer, type UeberbestandEintrag,
} from "../_lib/ueberbestand";

/*
 * DIE UHR DER ERINNERUNG — auf die Minute. `useSyncExternalStore` statt `useState` + Effekt
 * (React 19, `set-state-in-effect`), und der Schnappschuss ist auf die Minute gerundet, damit er
 * zwischen zwei Abfragen derselbe bleibt. Auf dem Server `null`: dort gibt es keine Merkliste,
 * und das erste Bild nach der Hydration zeigt sie.
 */
const minute = () => Math.floor(Date.now() / 60_000) * 60_000;
function abonniereUhr(weiter: () => void): () => void {
  const t = setInterval(weiter, 30_000);
  return () => clearInterval(t);
}

/** IDA-444: was dieses Gerät an Überbestand weiß, ohne Abgelaufenes; `jetzt` `null` = Server. */
export function useUeberbestand(): { eintraege: UeberbestandEintrag[]; jetzt: number | null } {
  const roh = useSyncExternalStore(abonniereMerkliste, merklisteRoh, merklisteRohServer);
  const jetzt = useSyncExternalStore(abonniereUhr, minute, () => null);
  const eintraege = useMemo(() => (jetzt === null ? [] : ausRoh(roh, jetzt)), [roh, jetzt]);
  return { eintraege, jetzt };
}
