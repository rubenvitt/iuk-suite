import { headers } from "next/headers";
import { Shell } from "@/core/shell/Shell";
import { requireAbstimmenHost } from "../_lib/host";
import { ABSTIMMEN_NAV } from "../_lib/nav";
import { requireAbstimmenZugang } from "../_lib/zugang";

/** Host und Zugang oberhalb jeder künftigen `loading.tsx` (Falle 23); die Seite ruft die Riegel noch einmal. */
export default async function AbstimmenInternLayout({ children }: { children: React.ReactNode }) {
  requireAbstimmenHost(await headers());
  await requireAbstimmenZugang();
  return <Shell variant="full" moduleKey="abstimmen" nav={ABSTIMMEN_NAV}>{children}</Shell>;
}
