import "../_ui/oeffentlich.css";

/**
 * Eigenständige Hülle der Umfrage: keine Suite-Shell, kein App-Umschalter, keine Anmeldung — der Weg kommt
 * per QR-Code oder Link, oft auf einem fremden Handy (wie die Stimmabgabe, `w/layout.tsx`).
 *
 * RANDLOS, absichtlich: die 3px-Fahne läuft von Fensterkante zu Fensterkante; die Zeilenbreite begrenzt
 * `.ab-blatt` weiter innen. KEIN antd auf dieser Route (Route-JS klein, Falle 1 und 7 strukturell
 * ausgeschlossen); `layout.test.tsx` hält beides fest.
 */
export default function UmfrageLayout({ children }: { children: React.ReactNode }) {
  return <main>{children}</main>;
}
