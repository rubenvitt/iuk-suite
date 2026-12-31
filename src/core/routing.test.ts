import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { antwortKoepfeFuer, decideRoute, resolveHost } from "@/core/routing";

describe("decideRoute", () => {
  it("passes through next-auth, health, login, next-internal", () => {
    for (const p of ["/api/auth/session", "/api/health", "/api/health/portal", "/login", "/_next/static/x.js"]) {
      expect(decideRoute({ host: "portal.localtest.me", pathname: p, groups: [] }).action).toBe("next");
    }
  });
  it("lässt /.well-known auch auf auth-pflichtigen Hosts anonym durch", () => {
    // WebFinger wird von fremden Clients ohne Session abgefragt. Liefe es in
    // den Modul-Rewrite, bekämen sie den Login-Redirect statt einer Antwort.
    for (const host of ["portal.localtest.me", "alpha.localtest.me", "iuk-ue.de"]) {
      const d = decideRoute({ host, pathname: "/.well-known/webfinger", groups: null });
      expect(d.action).toBe("next");
    }
  });
  it("lässt die Favicons auf jedem Host anonym durch, auch auf auth-pflichtigen", () => {
    // Sonst liefe `/favicon/<name>.svg` in das Modul des Hosts (404) oder in den Login.
    for (const host of ["portal.localtest.me", "aufgaben.localtest.me", "qr.localtest.me", "iuk-ue.de"]) {
      expect(decideRoute({ host, pathname: "/favicon/qr.svg", groups: null }).action).toBe("next");
    }
  });
  it("rewrites anonymous module without auth", () => {
    const d = decideRoute({ host: "beta.localtest.me", pathname: "/", groups: null });
    expect(d).toEqual({ action: "rewrite", target: "/m/beta", moduleKey: "beta" });
  });
  it("keeps subpaths in rewrite target", () => {
    const d = decideRoute({ host: "beta.localtest.me", pathname: "/foo/bar", groups: null });
    expect(d).toMatchObject({ action: "rewrite", target: "/m/beta/foo/bar" });
  });
  it("redirects to login when auth required and anonymous", () => {
    const d = decideRoute({ host: "alpha.localtest.me", pathname: "/x", groups: null });
    expect(d).toEqual({ action: "login", callbackUrl: "/x" });
  });
  it("forbids when logged in without required group", () => {
    const d = decideRoute({ host: "alpha.localtest.me", pathname: "/", groups: ["other"] });
    expect(d.action).toBe("forbidden");
  });
  it("rewrites when group matches", () => {
    const d = decideRoute({ host: "alpha.localtest.me", pathname: "/", groups: ["alpha-users"] });
    expect(d).toMatchObject({ action: "rewrite", target: "/m/alpha", moduleKey: "alpha" });
  });
  it("unknown host falls back to portal", () => {
    const d = decideRoute({ host: "weird.example.com", pathname: "/", groups: [] });
    expect(d).toMatchObject({ action: "rewrite", target: "/m/portal", moduleKey: "portal" });
  });
});

// Ein bereits interner Pfad darf nicht erneut präfixt werden: proxy.ts rewritet
// decision.target unverändert, und sein Matcher schließt /m/* nicht aus — sonst
// akkumuliert jeder RSC-/Prefetch-Request eine weitere /m/<key>-Ebene.
describe("decideRoute – /m/<key> ist idempotent", () => {
  it("präfixt einen bereits internen Pfad nicht erneut", () => {
    const d = decideRoute({ host: "iuk-ue.de", pathname: "/m/portal", groups: [] });
    expect(d).toEqual({ action: "next" });
  });
  it("präfixt interne Unterpfade nicht erneut", () => {
    const d = decideRoute({ host: "iuk-ue.de", pathname: "/m/portal/settings", groups: [] });
    expect(d).toEqual({ action: "next" });
  });
  it("schickt anonyme Nutzer auf internen Pfaden zum Login", () => {
    const d = decideRoute({ host: "iuk-ue.de", pathname: "/m/portal", groups: null });
    expect(d).toEqual({ action: "login", callbackUrl: "/m/portal" });
  });
  // Host = portal (nicht alpha): so unterscheidet der Test segment-basiertes
  // Gating von host-basiertem — letzteres würde hier fälschlich "next" liefern.
  it("gated interne Pfade nach dem Modul aus dem Segment, nicht nach dem Host", () => {
    const d = decideRoute({ host: "iuk-ue.de", pathname: "/m/alpha", groups: [] });
    expect(d.action).toBe("forbidden");
  });
  it("lässt unbekannte Modul-Segmente durch (404 statt 500 oder Doppel-Präfix)", () => {
    const d = decideRoute({ host: "iuk-ue.de", pathname: "/m/does-not-exist", groups: [] });
    expect(d).toEqual({ action: "next" });
  });
  it("rewritet externe Pfade weiterhin auf das Host-Modul", () => {
    expect(decideRoute({ host: "iuk-ue.de", pathname: "/", groups: [] })).toMatchObject({
      action: "rewrite",
      target: "/m/portal",
      moduleKey: "portal",
    });
    expect(decideRoute({ host: "iuk-ue.de", pathname: "/foo", groups: [] })).toMatchObject({
      action: "rewrite",
      target: "/m/portal/foo",
    });
  });
});

// Der echte Host steht hinter einem Reverse-Proxy — und bei der internen
// Anfrage, mit der Next nach einem `redirect()` in einer Server Action das Ziel
// rendert — nur in `x-forwarded-host`; `host` ist dort `localhost:<port>`.
// Ohne diese Auflösung findet moduleForHost kein Modul, decideRoute fällt auf
// portal zurück, portal verlangt Auth: die anonyme Teilnehmerin landet nach dem
// Absenden im Login statt auf der Danke-Seite.
describe("resolveHost", () => {
  const h = (init: Record<string, string>) => new Headers(init);

  it("x-forwarded-host gewinnt über host", () => {
    expect(resolveHost(h({ host: "localhost:3100", "x-forwarded-host": "feedback.localtest.me:3100" })))
      .toBe("feedback.localtest.me:3100");
  });

  it("ohne x-forwarded-host gilt host (Regressionssicherung für alle Module)", () => {
    expect(resolveHost(h({ host: "iuk-ue.de" }))).toBe("iuk-ue.de");
  });

  it("bei einer Kommaliste gewinnt der erste Wert (der ursprüngliche Client-Host)", () => {
    expect(resolveHost(h({ host: "localhost:3100", "x-forwarded-host": "a.example, b.example" })))
      .toBe("a.example");
  });

  it("leerer x-forwarded-host fällt auf host zurück, nicht auf \"kein Modul\"", () => {
    expect(resolveHost(h({ host: "iuk-ue.de", "x-forwarded-host": "" }))).toBe("iuk-ue.de");
    expect(resolveHost(h({ host: "iuk-ue.de", "x-forwarded-host": "   " }))).toBe("iuk-ue.de");
  });

  it("ohne beide Header der leere String — das ist der Vertrag, auf den proxy.ts baut", () => {
    // decideRoute("") → moduleForHost findet nichts → Portal-Fallback.
    expect(resolveHost(h({}))).toBe("");
  });
});

describe("resolveHost + decideRoute — die Strecke, die in Produktion brach", () => {
  const decide = (headers: Record<string, string>, pathname: string, groups: string[] | null) =>
    decideRoute({ host: resolveHost(new Headers(headers)), pathname, groups });

  it("löst feedback auf, wenn der echte Host nur in x-forwarded-host steht", () => {
    const d = decide(
      { host: "localhost:3100", "x-forwarded-host": "feedback.localtest.me:3100" },
      "/f/abc/danke",
      null,
    );
    // Der Port im Header wird wie bisher behandelt: moduleForHost schneidet ihn ab.
    expect(d).toMatchObject({ action: "rewrite", target: "/m/feedback/f/abc/danke", moduleKey: "feedback" });
  });

  it("Live-Quiz: Handy- und Beamer-Wege gehen ohne Anmeldung ins Modul (requiresAuth: false)", () => {
    for (const pfad of ["/q/ABC234/strom", "/q/ABC234/beitritt", "/beamer/geheim/strom", "/beamer/geheim/schritt"]) {
      expect(decide({ host: "feedback.localtest.me" }, pfad, null)).toEqual({
        action: "rewrite",
        target: `/m/feedback${pfad}`,
        moduleKey: "feedback",
      });
      expect(decide({ host: "feedback.localtest.me" }, `/m/feedback${pfad}`, null).action).toBe("next");
    }
  });

  it("ohne x-forwarded-host bleibt es beim bisherigen Verhalten", () => {
    expect(decide({ host: "iuk-ue.de" }, "/", [])).toMatchObject({
      action: "rewrite",
      target: "/m/portal",
      moduleKey: "portal",
    });
    expect(decide({ host: "beta.localtest.me" }, "/foo", null)).toMatchObject({
      action: "rewrite",
      target: "/m/beta/foo",
    });
  });

  it("ohne jeden Host-Header weiterhin der Portal-Fallback", () => {
    expect(decide({}, "/", [])).toMatchObject({ action: "rewrite", moduleKey: "portal" });
  });
});

// Die Zusicherung, die den Fix unbedenklich macht: ein gefälschter Header
// verschiebt die Modul*auswahl*, nie eine Berechtigung. alpha ist hier das
// richtige Ziel — feedback hat requiresAuth:false, weshalb canAccess() dessen
// requiredGroups nie prüft (Durchsetzung dort im Verwaltungs-Layout).
describe("gefälschter x-forwarded-host verschiebt nur die Modulauswahl, nicht die Berechtigung", () => {
  const decide = (headers: Record<string, string>, pathname: string, groups: string[] | null) =>
    decideRoute({ host: resolveHost(new Headers(headers)), pathname, groups });

  // Positivkontrolle: ohne sie ist der login-Fall unten nicht unterscheidbar —
  // `localhost:3100` fällt auf portal zurück, das anonym ebenfalls login liefert.
  it("verschiebt die Modulauswahl tatsächlich (sonst prüfen die Verbote unten nichts)", () => {
    const d = decide(
      { host: "localhost:3100", "x-forwarded-host": "alpha.localtest.me" },
      "/",
      ["alpha-users"],
    );
    expect(d).toMatchObject({ action: "rewrite", target: "/m/alpha", moduleKey: "alpha" });
  });

  it("anonym auf ein Modul mit requiredGroups → login, kein Zugang", () => {
    const d = decide({ host: "localhost:3100", "x-forwarded-host": "alpha.localtest.me" }, "/x", null);
    expect(d).toEqual({ action: "login", callbackUrl: "/x" });
  });

  it("eingeloggt ohne die verlangte Gruppe → forbidden, kein Zugang", () => {
    const d = decide(
      { host: "localhost:3100", "x-forwarded-host": "alpha.localtest.me" },
      "/",
      ["other"],
    );
    expect(d.action).toBe("forbidden");
  });
});

describe("Magic-Link-Brücke uav (Spec §3 #2)", () => {
  const env = { SUITE_HOST_UAV: "uav-training.iuk-ue.de" };
  const vorher = process.env.SUITE_HOST_UAV;
  beforeAll(() => { process.env.SUITE_HOST_UAV = env.SUITE_HOST_UAV; });
  afterAll(() => { if (vorher === undefined) delete process.env.SUITE_HOST_UAV; else process.env.SUITE_HOST_UAV = vorher; });

  it("uav-Host + /login?code=… → rewrite ins Modul", () => {
    expect(decideRoute({ host: "uav-training.iuk-ue.de", pathname: "/login", groups: null, search: "?code=ABCDEFGH" }))
      .toEqual({ action: "rewrite", target: "/m/uav/login", moduleKey: "uav" });
  });
  it("uav-Host + /login ohne code → Passthrough (SSO-Login für Admins)", () => {
    expect(decideRoute({ host: "uav-training.iuk-ue.de", pathname: "/login", groups: null, search: "" })).toEqual({ action: "next" });
    expect(decideRoute({ host: "uav-training.iuk-ue.de", pathname: "/login", groups: null, search: "?code=" })).toEqual({ action: "next" });
  });
  it("fremder Host + /login?code=… → Passthrough", () => {
    expect(decideRoute({ host: "iuk-ue.de", pathname: "/login", groups: null, search: "?code=ABCDEFGH" })).toEqual({ action: "next" });
  });
});

// Exact exception: no other audit route becomes globally reachable.
it.each(["qr.localtest.me:3100", "uav.localtest.me:3100"])("passes only the browser receiver on %s", host => {
  expect(decideRoute({host,pathname:"/api/audit/browser",groups:null})).toEqual({action:"next"});
  expect(decideRoute({host,pathname:"/api/audit/browser/extra",groups:null})).not.toEqual({action:"next"});
  expect(decideRoute({host,pathname:"/api/audit/data",groups:null})).not.toEqual({action:"next"});
});

describe("antwortKoepfeFuer — vertrauliche Ansichten (kommplan Phase 5, Entscheidung 7)", () => {
  it("die Token-Ansicht und ihre Druckrouten bekommen noindex, no-referrer, no-store", () => {
    for (const p of ["/m/kommplan/t/abc", "/m/kommplan/t/abc/druck/a4", "/m/kommplan/t/abc/druck/a3"]) {
      expect(antwortKoepfeFuer(p)).toEqual({ "x-robots-tag": "noindex, nofollow, noarchive", "referrer-policy": "no-referrer", "cache-control": "no-store" });
    }
  });
  it("das ganze Modul helfer (Personaldaten, IDA-249), auch Route Handler und 404", () => {
    for (const p of ["/m/helfer", "/m/helfer/", "/m/helfer/abgleich", "/m/helfer/hiorg/callback", "/m/helfer/gibtsnicht"]) {
      expect(antwortKoepfeFuer(p), p).toEqual({ "x-robots-tag": "noindex, nofollow, noarchive", "referrer-policy": "no-referrer", "cache-control": "no-store" });
    }
  });
  it("gemeinschaft: persönlicher Link und Statusseite einer Bar-Anfrage (IDA-320, IDA-315)", () => {
    for (const p of ["/m/gemeinschaft/mein/AbCdEfGhIjKlMnOpQrStUv", "/m/gemeinschaft/status/AbCdEfGhIjKlMnOpQrStUv"]) {
      expect(antwortKoepfeFuer(p), p).toEqual({ "x-robots-tag": "noindex, nofollow, noarchive", "referrer-policy": "no-referrer", "cache-control": "no-store" });
    }
  });
  it("nichts sonst — auch nicht die /t/-Pfade anderer Module oder die Arbeitsrouten", () => {
    for (const p of ["/m/kommplan", "/m/gemeinschaft", "/m/gemeinschaft/bar", "/m/gemeinschaft/mitglieder", "/m/gemeinschaft/mein", "/m/kommplan/p/abc", "/m/kommplan/tt/abc", "/m/lagerbuch/t/abc", "/m/radio/t/abc", "/t/abc", "/m/kommplan/t", "/m/helferlein", "/m/einsatzbuch"]) {
      expect(antwortKoepfeFuer(p), p).toBeNull();
    }
  });
});

describe("decideRoute — Einstiegshost (IDA-340)", () => {
  const vorher = process.env.SUITE_EINSTIEG_HOST_EHRLICH;
  beforeAll(() => { process.env.SUITE_EINSTIEG_HOST_EHRLICH = "Ehrlich-Gesagt.example.org"; });
  afterAll(() => {
    if (vorher === undefined) delete process.env.SUITE_EINSTIEG_HOST_EHRLICH;
    else process.env.SUITE_EINSTIEG_HOST_EHRLICH = vorher;
  });

  it("führt jeden Pfad in den Pfadraum des Moduls, anonym", () => {
    expect(decideRoute({ host: "ehrlich-gesagt.example.org", pathname: "/", groups: null }))
      .toEqual({ action: "rewrite", target: "/m/feedback/k", moduleKey: "feedback" });
    expect(decideRoute({ host: "EHRLICH-GESAGT.example.org:443", pathname: "/abholen", groups: null }))
      .toEqual({ action: "rewrite", target: "/m/feedback/k/abholen", moduleKey: "feedback" });
  });
  it("lokal über den devHost, auch ohne Variable", () => {
    delete process.env.SUITE_EINSTIEG_HOST_EHRLICH;
    expect(decideRoute({ host: "ehrlich-gesagt.localtest.me:3000", pathname: "/", groups: null }))
      .toMatchObject({ action: "rewrite", target: "/m/feedback/k" });
    process.env.SUITE_EINSTIEG_HOST_EHRLICH = "ehrlich-gesagt.example.org";
  });
  it("lässt interne Pfade und Passthrough unberührt", () => {
    expect(decideRoute({ host: "ehrlich-gesagt.example.org", pathname: "/_next/static/x.js", groups: null }).action).toBe("next");
    expect(decideRoute({ host: "ehrlich-gesagt.example.org", pathname: "/m/feedback/k", groups: null }).action).toBe("next");
  });
  it("die Einwurfwurzel ist eine vertrauliche Ansicht", () => {
    expect(antwortKoepfeFuer("/m/feedback/k")).not.toBeNull();
    expect(antwortKoepfeFuer("/m/feedback/kxyz")).toBeNull();
    // Live-Quiz: Beitrittscode bzw. Moderations-Secret im Pfad.
    for (const p of ["/m/feedback/q/ABC234", "/m/feedback/q/ABC234/strom", "/m/feedback/beamer/geheim", "/m/feedback/beamer/geheim/schritt"]) {
      expect(antwortKoepfeFuer(p), p).not.toBeNull();
    }
    for (const p of ["/m/feedback/q", "/m/feedback/q/", "/m/feedback/beamer/", "/m/feedback/quiz/x", "/m/feedback/groups/1/quiz"]) {
      expect(antwortKoepfeFuer(p), p).toBeNull();
    }
  });
  it("abstimmen: die Stimmabgabe `/w` selbst ist vertraulich — der Code steht im Fragment, nicht im Pfad", () => {
    for (const p of ["/m/abstimmen/w", "/m/abstimmen/w/", "/m/abstimmen/w/K7QM-3XRP-9TDF"]) {
      expect(antwortKoepfeFuer(p), p).not.toBeNull();
    }
    expect(antwortKoepfeFuer("/m/abstimmen/wahlen")).toBeNull();
  });
  it("Live-Quiz-Ströme: `no-store, no-transform`, damit kein Zwischenhändler das SSE puffert", () => {
    for (const p of ["/m/feedback/q/ABC234/strom", "/m/feedback/beamer/geheim/strom"]) {
      expect(antwortKoepfeFuer(p), p).toEqual({
        "x-robots-tag": "noindex, nofollow, noarchive",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store, no-transform",
      });
    }
    for (const p of ["/m/feedback/q/ABC234", "/m/feedback/q/ABC234/antwort", "/m/feedback/beamer/geheim/schritt", "/m/feedback/q/strom"]) {
      expect(antwortKoepfeFuer(p)?.["cache-control"], p).toBe("no-store");
    }
  });
});

// LLH-1194: Lifeline Hub holt Personal mit eigenem Schlüssel ab; die Route prüft ihn selbst. Genau ein Pfad.
describe("Abruf ohne Login (helfer/api/stammdaten)", () => {
  const host = "helfer.localtest.me:3100";
  it("auf dem Helfer-Host wird /api/stammdaten ohne Sitzung zur Route umgeschrieben", () => {
    expect(decideRoute({ host, pathname: "/api/stammdaten", groups: null })).toEqual({ action: "rewrite", target: "/m/helfer/api/stammdaten", moduleKey: "helfer" });
  });
  it("der interne Pfad geht ohne Sitzung durch", () => {
    expect(decideRoute({ host, pathname: "/m/helfer/api/stammdaten", groups: null })).toEqual({ action: "next" });
  });
  it.each(["/api/stammdaten/x", "/api/stammdatenx", "/", "/einstellungen", "/m/helfer/einstellungen", "/m/helfer/api/stammdaten/x"])("%s bleibt hinter dem Login", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null }).action).toBe("login");
  });
  it("der interne Pfad geht nur auf dem Helfer-Host ohne Sitzung durch", () => {
    expect(decideRoute({ host: "portal.localtest.me:3100", pathname: "/m/helfer/api/stammdaten", groups: null }).action).toBe("login");
  });
  it.each(["/m/helfer", "/m/helfer/"])("%s bleibt hinter dem Login", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null }).action).toBe("login");
  });
  it("auf einem anderen Host ist /api/stammdaten kein Durchlass", () => {
    expect(decideRoute({ host: "portal.localtest.me:3100", pathname: "/api/stammdaten", groups: null })).not.toEqual({ action: "rewrite", target: "/m/helfer/api/stammdaten", moduleKey: "helfer" });
    expect(decideRoute({ host: "alpha.localtest.me", pathname: "/api/stammdaten", groups: null }).action).toBe("login");
  });
});

describe("Hallentafel ohne Login (fahrzeuge/hallentafel, IDA-409)", () => {
  const host = "fahrzeuge.localtest.me:3100";
  it("auf dem Fahrzeuge-Host geht /hallentafel ohne Sitzung zur Seite, die den Schlüssel prüft", () => {
    expect(decideRoute({ host, pathname: "/hallentafel", groups: null, search: "?k=x" })).toEqual({ action: "rewrite", target: "/m/fahrzeuge/hallentafel", moduleKey: "fahrzeuge" });
  });
  it("ihr Service Worker geht mit durch, sonst käme beim Anmelden des Workers die Loginseite (IDA-503)", () => {
    expect(decideRoute({ host, pathname: "/hallentafel/sw.js", groups: null })).toEqual({ action: "rewrite", target: "/m/fahrzeuge/hallentafel/sw.js", moduleKey: "fahrzeuge" });
  });
  it.each(["/", "/halle", "/tafel", "/hallentafel/x", "/m/fahrzeuge/tafel"])("%s bleibt hinter dem Login", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null }).action).toBe("login");
  });
  it("auf einem anderen Host ist /hallentafel kein Durchlass", () => {
    expect(decideRoute({ host: "portal.localtest.me:3100", pathname: "/m/fahrzeuge/hallentafel", groups: null }).action).toBe("login");
  });
});

describe("Technischer Check ohne Login (fahrzeuge/technik, IDA-490) — mehrere Pfade je Modul", () => {
  const host = "fahrzeuge.localtest.me:3100";
  it.each(["/technik", "/technik/uebergang", "/technik/senden", "/technik/sperren", "/technik/foto", "/technik/abmelden", "/melden", "/melden/senden"])("%s geht ohne Sitzung zur Seite bzw. Route", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null })).toEqual({ action: "rewrite", target: `/m/fahrzeuge${pathname}`, moduleKey: "fahrzeuge" });
    expect(decideRoute({ host, pathname: `/m/fahrzeuge${pathname}`, groups: null })).toEqual({ action: "next" });
  });
  it("die Hallentafel geht weiter durch, obwohl sie nicht der erste Eintrag des Moduls mehr allein ist", () => {
    expect(decideRoute({ host, pathname: "/hallentafel", groups: null }).action).toBe("rewrite");
  });
  it.each(["/melden/x", "/meldungen", "/technik/x", "/technik/uebergang/x", "/technikx", "/m/fahrzeuge/technik/x"])("%s bleibt hinter dem Login", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null }).action).toBe("login");
  });
  it("auf einem anderen Host ist /technik kein Durchlass", () => {
    expect(decideRoute({ host: "portal.localtest.me:3100", pathname: "/m/fahrzeuge/technik", groups: null }).action).toBe("login");
    expect(decideRoute({ host: "lagerbuch.localtest.me:3100", pathname: "/technik", groups: null })).not.toEqual({ action: "rewrite", target: "/m/fahrzeuge/technik", moduleKey: "fahrzeuge" });
  });
  it("die Antworten tragen die vertraulichen Köpfe", () => {
    for (const p of ["/m/fahrzeuge/melden", "/m/fahrzeuge/melden/senden", "/m/fahrzeuge/technik", "/m/fahrzeuge/technik/uebergang", "/m/fahrzeuge/technik/foto"]) expect(antwortKoepfeFuer(p)).not.toBeNull();
    expect(antwortKoepfeFuer("/m/fahrzeuge/technikx")).toBeNull();
  });
});

describe("Abruf ohne Login (veranstaltungen/api/abruf, LLH-2097)", () => {
  const host = "veranstaltungen.localtest.me:3100";
  it("auf dem Veranstaltungen-Host wird /api/abruf ohne Sitzung zur Route umgeschrieben", () => {
    expect(decideRoute({ host, pathname: "/api/abruf", groups: null })).toEqual({ action: "rewrite", target: "/m/veranstaltungen/api/abruf", moduleKey: "veranstaltungen" });
  });
  it("der interne Pfad geht ohne Sitzung durch", () => {
    expect(decideRoute({ host, pathname: "/m/veranstaltungen/api/abruf", groups: null })).toEqual({ action: "next" });
  });
  it.each(["/api/abruf/x", "/api/abrufx", "/api/stammdaten", "/", "/m/veranstaltungen", "/m/veranstaltungen/api/abruf/x"])("%s bleibt hinter dem Login", (pathname) => {
    expect(decideRoute({ host, pathname, groups: null }).action).toBe("login");
  });
  it("der Abruf-Pfad eines Moduls gilt nicht auf dem Host des anderen", () => {
    expect(decideRoute({ host: "helfer.localtest.me:3100", pathname: "/api/abruf", groups: null }).action).toBe("login");
    expect(decideRoute({ host: "helfer.localtest.me:3100", pathname: "/m/veranstaltungen/api/abruf", groups: null }).action).toBe("login");
    expect(decideRoute({ host: "portal.localtest.me:3100", pathname: "/m/veranstaltungen/api/abruf", groups: null }).action).toBe("login");
  });
});
