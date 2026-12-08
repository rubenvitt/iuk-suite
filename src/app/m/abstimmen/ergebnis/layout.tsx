import "../_ui/oeffentlich.css";

/**
 * Hülle des öffentlichen Ergebnislinks — wie die Stimmabgabe (`w/layout.tsx`): keine Shell, keine Anmeldung,
 * kein antd, randlos; die Zeilenbreite begrenzt `.ab-blatt`.
 */
export default function ErgebnisLayout({ children }: { children: React.ReactNode }) {
  return <main>{children}</main>;
}
