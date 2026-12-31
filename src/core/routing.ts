import {
  moduleForHost,
  getModule,
  findModule,
  canAccess,
  einstiegFuerHost,
  VERTRAULICHE_ANSICHTEN,
  VERTRAULICHE_STROEME,
} from "@/core/registry";
import { istHostMitPort } from "@/core/hostform";

export type RouteDecision =
  | { action: "next" }
  | { action: "rewrite"; target: string; moduleKey: string }
  | { action: "login"; callbackUrl: string }
  | { action: "forbidden" };

// `/.well-known` (WebFinger für die OIDC-Discovery) und `/favicon` (`core/favicon`) sind
// öffentlich und host-übergreifend. Ohne Passthrough liefen sie in den Modul-Rewrite
// und damit für auth-pflichtige Hosts in den Login-Redirect.
const PASSTHROUGH = ["/api/auth", "/api/health", "/login", "/_next", "/favicon.ico", "/favicon", "/.well-known"];

/**
 * Der Host, nach dem das Modul aufgelöst wird: `x-forwarded-host` vor `host`.
 *
 * Warum nicht einfach `host`: hinter einem Reverse-Proxy trägt `host` dessen
 * eigenen Namen — und nach einem `redirect()` in einer Server Action rendert
 * Next das Ziel über eine **interne** Anfrage mit `host: localhost:<port>`. Der
 * echte Host steht dann nur in `x-forwarded-host`. Ohne diesen Vorrang findet
 * `moduleForHost` kein Modul, `decideRoute` fällt auf `portal` zurück, `portal`
 * verlangt Auth: die anonyme Teilnehmerin landet nach dem Absenden im Login
 * statt auf der Danke-Seite.
 *
 * Bei einer Kommaliste gewinnt der **erste** Wert — das ist der ursprüngliche
 * Client-Host, der Rest sind Zwischenstationen. Ein leerer oder fehlender
 * `x-forwarded-host` fällt auf `host` zurück, fehlt auch der, ist das Ergebnis
 * der leere String (→ Portal-Fallback), nicht `null`.
 *
 * Sicherheitsgrenze: Der Header ist fälschbar, verschiebt aber nur die
 * Modul**auswahl**. Die Berechtigung entscheidet `decideRoute` danach über
 * `requiresAuth`/`canAccess` gegen die Gruppen aus der Session — ein gefälschter
 * Header führt auf einem geschützten Modul weiter zu `login`/`forbidden`.
 * Normalisierung (Port abschneiden, Kleinschreibung) bleibt in `moduleForHost`.
 *
 * Ein Wert, der kein Host mit höchstens einem numerischen Port ist, zählt als nicht
 * gesetzt (IDA-508): sonst landete der Rest als „Port“ in erzeugten Links.
 */
export function resolveHost(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-host");
  const first = forwarded?.split(",")[0].trim();
  if (first && istHostMitPort(first)) return first;
  const host = headers.get("host") ?? "";
  return istHostMitPort(host) ? host : "";
}

/**
 * ABRUF OHNE LOGIN: Lifeline Hub holt mit einem eigenen Schlüssel Personal aus dem Helfer-Modul (LLH-1194) und
 * Veranstaltungen aus dem Modul Veranstaltungen (LLH-2097). Die Module bleiben `requiresAuth: true`; durch geht je
 * Modul nur GENAU dieser eine Pfad, und die Route prüft den Schlüssel und den Host selbst
 * (`helfer/api/stammdaten/route.ts`, `veranstaltungen/api/abruf/route.ts`). Kein Präfix-Vergleich: jeder
 * Nachbarpfad bleibt hinter dem Login, und auch der interne Pfad geht nur auf dem Host seines Moduls durch
 * (`routing.test.ts`, „Abruf ohne Login“). Wer `x-forwarded-host` fälschen kann, kommt bis zur Schlüsselprüfung —
 * der Schlüssel ist die Grenze.
 */
export const ABRUF_OHNE_LOGIN = [
  { modul: "helfer", pfad: "/api/stammdaten" },
  { modul: "veranstaltungen", pfad: "/api/abruf" },
  // Die Hallentafel auf einem Bildschirm ohne Anmeldung (IDA-409); die Seite prüft Host und Schlüssel (`?k=`).
  { modul: "fahrzeuge", pfad: "/hallentafel" },
  // Ihr Service Worker (IDA-503): reiner Programmtext, die Route prüft den Host.
  { modul: "fahrzeuge", pfad: "/hallentafel/sw.js" },
  // Der technische Check am Fahrzeug (IDA-490): Übergang aus dem Lagerbuch, Seite, Senden, Sperren, Fotos, Abmelden. Jeder
  // Pfad prüft Host und Zugriff selbst (Konto mit Zugang oder die an ein Fahrzeug gebundene Sitzung).
  { modul: "fahrzeuge", pfad: "/technik" },
  { modul: "fahrzeuge", pfad: "/technik/uebergang" },
  { modul: "fahrzeuge", pfad: "/technik/senden" },
  { modul: "fahrzeuge", pfad: "/technik/sperren" },
  { modul: "fahrzeuge", pfad: "/technik/foto" },
  { modul: "fahrzeuge", pfad: "/technik/abmelden" },
  // Mangel am Fahrzeug melden (IDA-490): Meldelink (`?k=`), Sitzung aus dem Lagerbuch oder Konto; beide prüfen selbst.
  { modul: "fahrzeuge", pfad: "/melden" },
  { modul: "fahrzeuge", pfad: "/melden/senden" },
] as const;

export function decideRoute(input: {
  host: string;
  pathname: string;
  groups: string[] | null;
  search?: string;
}): RouteDecision {
  const { host, pathname, groups } = input;
  const search = input.search ?? "";

  // MAGIC-LINK-BRÜCKE uav (Spec 2026-08-28 §3 #2): verteilte Links der Form
  // https://uav-training.…/login?code=XXXX müssen ins Modul, nicht in den SSO-Login.
  // Bewusst an Host UND Parameter gebunden; ohne `code` bleibt /login der Suite-Login.
  if (pathname === "/login" && moduleForHost(host)?.key === "uav") {
    const code = new URLSearchParams(search).get("code");
    if (code && code.trim() !== "") return { action: "rewrite", target: "/m/uav/login", moduleKey: "uav" };
  }

  if (pathname === "/api/audit/browser") return { action: "next" };

  // Ein Modul kann mehrere Pfade haben; verglichen wird je Eintrag genau, nie per Präfix.
  const hostModul = moduleForHost(host)?.key;
  const abrufe = ABRUF_OHNE_LOGIN.filter((a) => a.modul === hostModul);
  if (abrufe.some((a) => pathname === `/m/${a.modul}${a.pfad}`)) return { action: "next" };
  const abruf = abrufe.find((a) => pathname === a.pfad);
  if (abruf) {
    return { action: "rewrite", target: `/m/${abruf.modul}${abruf.pfad}`, moduleKey: abruf.modul };
  }

  if (PASSTHROUGH.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return { action: "next" };
  }

  // Bereits interner Pfad: nicht erneut präfixen, sonst akkumuliert jeder
  // RSC-/Prefetch-Request eine weitere /m/<key>-Ebene. Gating bleibt hier
  // erhalten (der Matcher schließt /m/* bewusst nicht aus) — aber nach dem
  // Modul aus dem Segment, nicht nach dem Host.
  //
  // ⛔ NACHTRAG 2026-08-22, NICHT AUFRÄUMEN: Seit `src/proxy.ts` das
  // Rewrite-Ziel auf die Origin der Anfrage zurückschreibt, entfällt der
  // zweite, externe Round-Trip — und damit der zweite Middleware-Durchlauf,
  // der diesen Zweig bisher bei jeder Modul-Host-Anfrage traf. Der Zweig sieht
  // seitdem nach totem Code aus. Er ist keiner: er gatet weiterhin den
  // DIREKTZUGRIFF auf /m/<key>/… von jedem Host — ohne ihn wäre jedes Modul
  // über den Apex-Pfad erreichbar, ohne dass ein Tor rot würde.
  // Begründung und Beleg: `docs/superpowers/plans/2026-08-22-modul-host-rewrite-intern.md`,
  // Kapitel 3.
  const internal = pathname.match(/^\/m\/([^/]+)(?:\/.*)?$/);
  if (internal) {
    const target = findModule(internal[1]);
    if (!target) return { action: "next" }; // unbekanntes Modul → 404, kein 500
    if (target.requiresAuth && groups === null) {
      return { action: "login", callbackUrl: pathname };
    }
    if (!canAccess(target, groups)) return { action: "forbidden" };
    return { action: "next" };
  }

  // Einstiegshost (IDA-340): ein Host für einen Pfadraum eines Moduls, gegatet wie dessen Modulhost.
  const einstieg = einstiegFuerHost(host);
  const mod = einstieg ? getModule(einstieg.modul) : (moduleForHost(host) ?? getModule("portal"));

  if (mod.requiresAuth && groups === null) {
    return { action: "login", callbackUrl: pathname };
  }
  if (!canAccess(mod, groups)) {
    return { action: "forbidden" };
  }

  const rest = pathname === "/" ? "" : pathname;
  return { action: "rewrite", target: `/m/${mod.key}${einstieg?.praefix ?? ""}${rest}`, moduleKey: mod.key };
}

/**
 * VERTRAULICHE ANSICHTEN (kommplan Phase 5, Entscheidung 7): Pfade, deren Inhalt nicht in Caches, Suchmaschinen
 * oder Referrer gehört. Eine Seite kann keine Antwortköpfe setzen — nur der Proxy. Gemessen wird am INTERNEN Pfad
 * (Rewrite-Ziel oder `/m/<key>/…`), damit `/t/x` auf dem Modul-Host und `/m/kommplan/t/x` gleich behandelt
 * werden, auch beim 404. `cache-control` setzt Next bei dynamischen Seiten zusätzlich selbst; zugesichert wird
 * „enthält no-store".
 *
 * Die Musterliste steht seit dem zweiten Modul (helfer, IDA-249: Personaldaten) als `VERTRAULICHE_ANSICHTEN` in
 * `registry.ts`, wie es hier für diesen Fall vorgesehen war; die Mechanik (`antwortKoepfeFuer`) bleibt
 * modulneutral in `core`. Der Proxy importiert aus `core`, nie aus einem Modul. Eine neue vertrauliche
 * Ansicht bekommt dort einen Eintrag, nicht hier eine Zeile.
 */
const VERTRAULICH: readonly RegExp[] = VERTRAULICHE_ANSICHTEN.map((a) => a.muster);
export const VERTRAULICHE_KOEPFE: Readonly<Record<string, string>> = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};
/** Für einen Strom (`VERTRAULICHE_STROEME`): `no-transform` bleibt, sonst puffert ein Zwischenhändler. */
export const VERTRAULICHE_STROM_KOEPFE: Readonly<Record<string, string>> = {
  ...VERTRAULICHE_KOEPFE,
  "cache-control": "no-store, no-transform",
};
export function antwortKoepfeFuer(internerPfad: string): Readonly<Record<string, string>> | null {
  if (!VERTRAULICH.some((m) => m.test(internerPfad))) return null;
  return VERTRAULICHE_STROEME.some((m) => m.test(internerPfad)) ? VERTRAULICHE_STROM_KOEPFE : VERTRAULICHE_KOEPFE;
}
