import { headers } from "next/headers";
import { requireFahrzeugeHost } from "../_lib/host";
import { HalleThema } from "@/core/theme/HalleThema";

/** Mangel melden am Telefon (IDA-490): wie `technik/layout.tsx`; den Zugriff prüft die Seite. */
export default async function MeldenLayout({ children }: { children: React.ReactNode }) {
  requireFahrzeugeHost(await headers());
  return <HalleThema>{children}</HalleThema>;
}
