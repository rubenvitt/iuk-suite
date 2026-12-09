"use client";

import type { ReactNode } from "react";
import { Button } from "antd";
import { useRouter } from "next/navigation";

/**
 * Ein Knopf, der im Modul navigiert: der Anker bleibt (Mittelklick, neuer Tab), ein gewöhnlicher Klick
 * navigiert clientseitig. Nie `<Link><Button/></Link>` — ein `<button>` in einem `<a>` schluckt den Klick.
 * Eigene Kopie nach `lagerbuch/_ui/LinkKnopf.tsx`: Modul-Interna sind kein API.
 */
export function LinkKnopf({ href, primaer = false, leise = false, rolle, icon, children }: {
  href: string; primaer?: boolean; leise?: boolean; rolle?: string; icon?: ReactNode; children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Button
      href={href}
      data-rolle={rolle}
      type={primaer ? "primary" : leise ? "link" : undefined}
      icon={icon}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.push(href);
      }}
    >
      {children}
    </Button>
  );
}
