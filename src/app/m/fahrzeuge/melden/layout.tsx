import { headers } from "next/headers";
import { Shell } from "@/core/shell/Shell";
import { requireFahrzeugeHost } from "../_lib/host";
import { HalleThema } from "@/core/theme/HalleThema";

/** Mangel melden am Telefon (IDA-490): dieselbe schmale Hülle wie `technik/layout.tsx`; den Zugriff prüft die Seite. */
export default async function MeldenLayout({ children }: { children: React.ReactNode }) {
  requireFahrzeugeHost(await headers());
  return <Shell variant="minimal" moduleKey="fahrzeuge"><HalleThema>{children}</HalleThema></Shell>;
}
