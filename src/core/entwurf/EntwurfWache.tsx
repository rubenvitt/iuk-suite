"use client";

import { useEffect } from "react";
import { raeumeAuf } from "./ablage";

/** Räumt bei jedem Seitenaufruf abgelaufene und fremde Entwürfe weg, auch wo kein Formular offen ist (IDA-509). */
export function EntwurfWache({ person }: { person: string }) {
  useEffect(() => raeumeAuf(), [person]);
  return null;
}
