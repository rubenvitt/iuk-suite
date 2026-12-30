import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const { auffrischenMock } = vi.hoisted(() => ({ auffrischenMock: vi.fn() }));

/**
 * Die Erneuerung als Spion — und zwar BEOBACHTBAR, nicht nur stillgelegt. Der
 * Test unten prueft nicht, DASS sie gerufen wird, sondern MIT WELCHEM
 * Schreibrecht. Ohne den Mock ginge dieser Test ans echte Netz.
 */
vi.mock("@/core/auth/refresh", () => ({ tokenAuffrischen: auffrischenMock }));

/**
 * Der Widerrufsspeicher als Attrappe — nicht die Datenbank. Hier zaehlt allein,
 * WAS der Callback aus einer Antwort macht; dass die Epoche richtig gelesen
 * wird, besitzt `core/konto/widerruf.test.ts`.
 */
const { widerrufenMock } = vi.hoisted(() => ({ widerrufenMock: vi.fn() }));
const { totMock, vermerkeMock, epocheMock } = vi.hoisted(() => ({
  totMock: vi.fn(() => false), vermerkeMock: vi.fn(), epocheMock: vi.fn((): number | null => null),
}));
vi.mock("@/core/konto/widerruf", () => ({
  istWiderrufen: widerrufenMock, istTotesRefreshToken: totMock, vermerkeTotesRefreshToken: vermerkeMock, widerrufenAb: epocheMock,
}));

/** Das Protokoll als Spion: der Uebergang nach `invalid_grant` muss eine Person nennen (DRK-284). */
const { auditMock } = vi.hoisted(() => ({ auditMock: vi.fn() }));
vi.mock("@/core/audit/server", async (original) => ({
  ...(await original<typeof import("@/core/audit/server")>()),
  auditEvent: auditMock,
}));

/** Der Gruppenabgleich mit Pocket ID als Attrappe; sein Verhalten besitzt `gruppenAbgleich.test.ts`. */
const { gruppenMock } = vi.hoisted(() => ({ gruppenMock: vi.fn() }));
vi.mock("@/core/auth/gruppenAbgleich", async (original) => ({
  ...(await original<typeof import("@/core/auth/gruppenAbgleich")>()),
  aktuelleGruppen: gruppenMock,
}));

import { authConfig } from "@/core/auth/config";

/**
 * DIE KONFIGURATION IST AB HIER EIN PRUEFGEGENSTAND.
 *
 * Vorher steckte sie im `NextAuth({…})`-Aufruf und war nur ueber einen vollen
 * Auth.js-Aufbau erreichbar. Als Funktion ueber `request` ist sie ein Objekt,
 * das man anschauen und dessen Callbacks man direkt rufen kann.
 */

beforeEach(() => {
  auffrischenMock.mockReset();
  auffrischenMock.mockImplementation(async (token: unknown) => token);
  widerrufenMock.mockReset();
  widerrufenMock.mockReturnValue(false);
  auditMock.mockReset();
  gruppenMock.mockReset();
  gruppenMock.mockResolvedValue(null);
});

const jwtCallback = (request: NextRequest | undefined) => {
  const rueckruf = authConfig(request).callbacks?.jwt;
  if (!rueckruf) throw new Error("Die Konfiguration hat keinen jwt-Callback");
  return rueckruf;
};

// Steht fuer den /api/auth/*-Pfad: der Weiche in `config.ts` genuegt jedes
// Objekt, das kein `undefined` ist (`request !== undefined`). Ein
// Objektliteral mit einem Feld ist strukturell zu weit von NextRequest
// entfernt, TypeScript lehnt den direkten Cast ab — daher `as unknown as`.
const anfrage = { url: "https://iuk-ue.de/api/auth/session" } as unknown as NextRequest;

describe("authConfig — Sitzung", () => {
  it("faehrt die JWT-Strategie", () => {
    // Voraussetzung dafuer, dass eine Sitzung ueber mehrere Modul-Hosts ohne
    // gemeinsame Datenbank traegt. Ein Wechsel auf "database" waere keine
    // Feineinstellung, sondern ein anderer Betrieb.
    expect(authConfig(undefined).session?.strategy).toBe("jwt");
  });

  it("setzt 30 Tage explizit statt sie vom Default zu erben", () => {
    // 30 Tage entsprechen dem heutigen Auth.js-Default (init.js:38). Sie hier
    // hinzuschreiben aendert nichts — es schuetzt vor einem stillen
    // Default-Wechsel bei einem Auth.js-Update.
    expect(authConfig(undefined).session?.maxAge).toBe(2_592_000);
  });

  /**
   * `updateAge` ist unter `strategy: "jwt"` WIRKUNGSLOS: gelesen wird es nur im
   * Datenbank-Zweig (@auth/core/lib/actions/session.js:77-92). Rollierend ist
   * die Sitzung trotzdem, aber ueber einen anderen Weg — der JWT-Zweig setzt
   * `expires` bei JEDEM Aufruf neu (Z. 33, 45-51), und `SessionProvider` ruft
   * `/api/auth/session` bei jedem Mount. Der Wert steht hier als Absicht und
   * fuer den Fall, dass je auf Datenbank-Sessions umgestellt wird.
   */
  it("haelt updateAge fest, auch wenn es unter der JWT-Strategie nichts tut", () => {
    expect(authConfig(undefined).session?.updateAge).toBe(86_400);
  });
});

describe("authConfig — Gruppen einfrieren (Regression)", () => {
  /**
   * DER BEFUND AUS SPEC §2.1a AN SEINER WURZEL.
   *
   * `profile` liefert Auth.js NUR beim initialen Sign-in — bei jedem weiteren
   * `jwt`-Aufruf ist es `undefined` (belegt: die vier Aufrufstellen in
   * @auth/core/lib/actions/callback/index.js gegen die eine in
   * actions/session.js:28-32, die weder `user` noch `account` noch `profile`
   * uebergibt). Wer den `if (profile)`-Zweig einmal ohne diese Bedingung
   * schreibt, loescht bei jedem Request alle Gruppen.
   */
  it("laesst die Gruppen stehen, wenn kein profile mitkommt", async () => {
    const token = await jwtCallback(undefined)({
      token: { groups: ["feedback-admin"], fachgruppen: ["kueche"] },
    } as never);
    expect(token?.groups).toEqual(["feedback-admin"]);
    expect(token?.fachgruppen).toEqual(["kueche"]);
  });

  it("uebernimmt Gruppen und Fachgruppen aus dem profile beim Sign-in", async () => {
    const token = await jwtCallback(undefined)({
      token: {},
      profile: { groups: ["fg-kueche"], fachgruppen: ["kueche"] },
      // `expires_at` weit in der Zukunft ist rein illustrativ, nicht schuetzend:
      // `jwt()` ruft `tokenAuffrischen` bei JEDEM Aufruf, unabhaengig vom Ablauf
      // (siehe „uebergibt die Entscheidung ueber den Ablauf an refresh.ts" unten)
      // — und die Funktion ist hier vollstaendig gemockt (Zeile 11). Ans echte
      // Netz kommt dieser Test unter keinem Wert von `expires_at`.
      account: {
        access_token: "at",
        id_token: "it",
        refresh_token: "rt",
        expires_at: 4_000_000_000,
      },
    } as never);
    expect(token?.groups).toEqual(["fg-kueche"]);
    expect(token?.fachgruppen).toEqual(["kueche"]);
    expect(token?.refreshToken).toBe("rt");
    expect(token?.expiresAt).toBe(4_000_000_000);
  });

  /**
   * DIE SITZUNG IST DAS COOKIE — und darin hat nur Platz, was auch gelesen wird.
   *
   * `access_token` und `id_token` standen bis 2026-09-12 im Sitzungs-Token und
   * wurden von keiner Zeile der Suite je gelesen (Autorisierung ueber
   * `token.groups`, frische Gruppen aus der Token-ANTWORT in `refresh.ts`,
   * RP-Logout ohne `id_token_hint`). Zusammen waren sie der groesste Teil des
   * Cookies: gemessen mit `next-auth/jwt`s `encode` 950 Zeichen ohne, 4 170 mit
   * je 1 200 Zeichen — und ab ~4 096 zerlegt Auth.js das Cookie in Teile.
   *
   * Zwei Zusagen in einem Fall, weil sie zusammengehoeren: beim Anmelden kommt
   * keines der beiden Felder herein, und ein BESTANDSTOKEN verliert sie beim
   * naechsten Aufruf.
   */
  it("nimmt access_token und id_token weder auf noch traegt es sie weiter", async () => {
    const frisch = await jwtCallback(undefined)({
      token: {},
      account: { access_token: "at", id_token: "it", refresh_token: "rt", expires_at: 4_000_000_000 },
    } as never);
    expect(frisch?.accessToken).toBeUndefined();
    expect(frisch?.idToken).toBeUndefined();
    expect(frisch?.refreshToken).toBe("rt");

    const bestand = await jwtCallback(undefined)({
      token: { sub: "u-1", accessToken: "alt-at", idToken: "alt-it", refreshToken: "alt-rt" },
    } as never);
    expect(bestand?.accessToken).toBeUndefined();
    expect(bestand?.idToken).toBeUndefined();
    expect(bestand?.refreshToken).toBe("alt-rt");
  });

  it("uebernimmt die Gruppen des Dev-Logins aus user", async () => {
    const token = await jwtCallback(undefined)({
      token: {},
      user: { groups: ["dev-gruppe"] },
    } as never);
    expect(token?.groups).toEqual(["dev-gruppe"]);
  });

  /**
   * DER SCHLUESSEL DER SUITE — und die Zusage, an der jede Zuordnung haengt.
   *
   * Auth.js setzt `user.id` NICHT aus dem Profil, sondern auf eine Zufalls-UUID
   * (@auth/core 0.41.0, `lib/actions/callback/oauth/callback.js:219-226`) und
   * baut daraus `token.sub` (`callback/index.js:76`). Ohne die Ruecknahme im
   * jwt-Callback war der `sub` PRO ANMELDUNG EIN ANDERER: gemessen am
   * 2026-07-28 in der Produktion 13 `known_users`-Zeilen fuer eine Person in
   * drei Tagen, und eine Zuordnung in `user_groups` konnte prinzipiell nie
   * greifen.
   *
   * DIESE DREI FAELLE ZUSAMMEN, KEINER ERSETZT DEN ANDEREN. Der erste zeigt,
   * dass die echte Kennung gewinnt; der zweite, dass sie das ueber jeden
   * spaeteren Aufruf hinweg behaelt (dort gibt es kein `profile`, und ein
   * Zurueckfallen waere ein Wechsel der Identitaet mitten in der Sitzung); der
   * dritte, dass der Dev-Login unberuehrt bleibt — er hat gar kein `profile`,
   * und ein `dev:<email>` ist dort die richtige, stabile Kennung.
   *
   * DIE E2E-SUITE KANN DAS NICHT SEHEN: `devLogin` faehrt ueber Credentials,
   * wo `profile` nie gesetzt ist. Genau deshalb blieb sie 63/63 gruen, waehrend
   * jede echte Pocket-ID-Anmeldung eine neue UUID praegte.
   */
  it("holt den echten OIDC-sub aus dem profile zurueck — gegen die Zufalls-UUID von Auth.js", async () => {
    const token = await jwtCallback(undefined)({
      token: { sub: "3f7a1c9e-0000-4000-8000-zufall" },
      profile: { sub: "da53e72e-d91b-415d-98e5-4fb5db963d29", groups: [] },
      account: { access_token: "at", id_token: "it", refresh_token: "rt", expires_at: 4_000_000_000 },
    } as never);
    expect(token?.sub).toBe("da53e72e-d91b-415d-98e5-4fb5db963d29");
  });

  it("laesst den sub stehen, wenn kein profile mitkommt", async () => {
    const token = await jwtCallback(undefined)({
      token: { sub: "da53e72e-d91b-415d-98e5-4fb5db963d29" },
    } as never);
    expect(token?.sub).toBe("da53e72e-d91b-415d-98e5-4fb5db963d29");
  });

  it("fasst den sub des Dev-Logins nicht an", async () => {
    const token = await jwtCallback(undefined)({
      token: { sub: "dev:dev@localtest.me" },
      user: { groups: ["dev-gruppe"] },
    } as never);
    expect(token?.sub).toBe("dev:dev@localtest.me");
  });

  // Ein leerer oder fehlender `sub` im Profil ist kein Grund, die vorhandene
  // Kennung wegzuwerfen — das waere aus einem unvollstaendigen Profil eine
  // identitaetslose Sitzung gemacht.
  it("verwirft die vorhandene Kennung nicht fuer einen leeren sub", async () => {
    const token = await jwtCallback(undefined)({
      token: { sub: "vorhanden" },
      profile: { sub: "", groups: [] },
    } as never);
    expect(token?.sub).toBe("vorhanden");
  });

  /**
   * DIE VOLLE ZUSAGE, NICHT NUR DIE ENGERE AUS DEM ZWISCHENSTAND.
   *
   * Bis Task 2 galt nur: ohne `profile` bleiben VORHANDENE Gruppen stehen.
   * Seit der Verdrahtung in Task 3 gilt mehr: bei einem ERFOLGREICHEN Refresh
   * kommen die Gruppen aus dem NEUEN `id_token`, nicht aus dem alten Token.
   * Das ist der Grund, warum die 30-Tage-Sitzung aus Task 4 vertretbar wird.
   * Die Extraktion selbst — echtes base64url-`id_token`, injizierter
   * Transport — deckt `refresh.test.ts:306-358` ab. Hier zaehlt die NAHT:
   * dass `authConfig` das Ergebnis von `tokenAuffrischen` UNVERAENDERT
   * durchreicht, statt die alten Gruppen nachtraeglich wieder darueberzulegen.
   *
   * Die Attrappe wertet dafuer ihr `darfSchreiben`-Argument selbst aus,
   * genau wie das echte `tokenAuffrischen` (refresh.ts:267) — sonst bliebe
   * dieser Test gruen, selbst wenn `config.ts` die Weiche invertiert oder
   * konstant verdrahtete. Und weil ein ERFOLGREICHER Refresh produktiv nur
   * mit Schreibrecht vorkommen kann, laeuft der Test ueber `jwtCallback
   * (anfrage)` — auf dem RSC-Pfad (`request === undefined`) gibt das echte
   * `tokenAuffrischen` das Token immer unveraendert zurueck, eine
   * „erfolgreiche Erneuerung" waere dort ein nicht erreichbarer Zustand.
   */
  it("reicht das Ergebnis von tokenAuffrischen unveraendert durch, statt die alten Gruppen darueberzulegen", async () => {
    auffrischenMock.mockImplementationOnce(
      async (token: Record<string, unknown>, optionen: { darfSchreiben: boolean }) => {
        if (!optionen.darfSchreiben) return token;
        return {
          ...token,
          groups: ["neue-gruppe"],
          fachgruppen: ["neue-fachgruppe"],
          expiresAt: 4_000_000_000,
          error: undefined,
        };
      },
    );
    const token = await jwtCallback(anfrage)({
      token: {
        groups: ["alte-gruppe"],
        fachgruppen: ["alte-fachgruppe"],
        expiresAt: 1_000,
        refreshToken: "rt",
      },
    } as never);
    expect(token?.groups).toEqual(["neue-gruppe"]);
    expect(token?.fachgruppen).toEqual(["neue-fachgruppe"]);
  });
});

describe("authConfig — session-Callback", () => {
  const bauen = (token: Record<string, unknown>) => {
    const rueckruf = authConfig(undefined).callbacks?.session;
    if (!rueckruf) throw new Error("Die Konfiguration hat keinen session-Callback");
    return rueckruf({ session: { user: {} }, token } as never);
  };

  it("reicht Gruppen, Fachgruppen und die Kennung durch", async () => {
    const sitzung = (await bauen({
      groups: ["a"],
      fachgruppen: ["b"],
      sub: "u-1",
    })) as { user: Record<string, unknown> };
    expect(sitzung.user.groups).toEqual(["a"]);
    expect(sitzung.user.fachgruppen).toEqual(["b"]);
    expect(sitzung.user.id).toBe("u-1");
  });

  it("reicht keinen Fehlervermerk an den Browser — dort liest ihn seit DRK-444 niemand", async () => {
    const sitzung = (await bauen({ error: "RefreshTokenError" })) as { error?: string };
    expect(sitzung.error).toBeUndefined();
  });

  it("setzt isAdmin nicht ohne die Suite-Admin-Gruppe", async () => {
    const sitzung = (await bauen({ groups: ["irgendwas"] })) as { user: { isAdmin: boolean } };
    expect(sitzung.user.isAdmin).toBe(false);
  });
});

describe("authConfig — Querschnitt", () => {
  it("haelt die Login-Seite und die Cookie-Konfiguration fest", () => {
    const konfig = authConfig(undefined);
    expect(konfig.pages?.signIn).toBe("/login");
    // Die fuenf Login-Cookies kommen aus authCookies() — geprueft in cookies.test.ts.
    expect(Object.keys(konfig.cookies ?? {}).sort()).toEqual([
      "callbackUrl",
      "nonce",
      "pkceCodeVerifier",
      "sessionToken",
      "state",
    ]);
  });

  it("laesst ein Ziel auf der Modul-Domain durch, ein fremdes nicht", () => {
    const rueckruf = authConfig(undefined).callbacks?.redirect;
    if (!rueckruf) throw new Error("Die Konfiguration hat keinen redirect-Callback");
    const basis = "https://iuk-ue.de";
    expect(rueckruf({ url: "/x", baseUrl: basis } as never)).toBe("https://iuk-ue.de/x");
    expect(rueckruf({ url: "https://boese.example/x", baseUrl: basis } as never)).toBe(basis);
  });
});

describe("authConfig — Schreibrecht-Weiche", () => {
  const abgelaufen = { expiresAt: 1_000, refreshToken: "rt", groups: ["a"] };

  /**
   * DER TEUERSTE DEFEKT DIESES TEILPROJEKTS, IN EINER ZUSICHERUNG.
   *
   * `auth()` in einer Server Component bekommt `config(undefined)`, und
   * next-auth wirft dort das `Set-Cookie` weg (lib/index.js:91). Wuerde hier
   * aufgefrischt, rotierte Pocket ID das Refresh-Token, das neue ginge
   * verloren, und der naechste Versuch waere eine Wiederverwendung — die
   * widerruft bei Pocket ID die GANZE Sitzung. Der Nutzer flöge dann jede
   * Stunde raus, und es saehe aus wie ein Sitzungsproblem.
   */
  it("meldet dem RSC-Pfad KEIN Schreibrecht", async () => {
    await jwtCallback(undefined)({ token: { ...abgelaufen } } as never);
    expect(auffrischenMock).toHaveBeenCalledTimes(1);
    expect(auffrischenMock.mock.calls[0][1]).toMatchObject({ darfSchreiben: false });
  });

  it("meldet dem /api/auth/*-Pfad Schreibrecht", async () => {
    await jwtCallback(anfrage)({ token: { ...abgelaufen } } as never);
    expect(auffrischenMock).toHaveBeenCalledTimes(1);
    expect(auffrischenMock.mock.calls[0][1]).toMatchObject({ darfSchreiben: true });
  });

  /**
   * Die Ablaufpruefung gehoert AUSSCHLIESSLICH nach refresh.ts. Bliebe sie
   * zusaetzlich hier stehen, gaebe es zwei Wahrheiten ueber „ist abgelaufen"
   * — und die eine wuerde eines Tages angepasst und die andere nicht.
   */
  it("uebergibt die Entscheidung ueber den Ablauf an refresh.ts", async () => {
    await jwtCallback(undefined)({
      token: { expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    } as never);
    expect(auffrischenMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * DER SITZUNGSWIDERRUF AM CALLBACK.
 *
 * Die Naht, an der „von allen Geraeten abmelden" wirksam wird — und die einzige
 * Stelle, an der eine gueltig signierte Sitzung serverseitig ungueltig werden
 * kann, solange die Suite `strategy: "jwt"` faehrt.
 */
describe("authConfig — Sitzungswiderruf", () => {
  it("stempelt den Anmeldezeitpunkt bei der Anmeldung", async () => {
    const vorher = Math.floor(Date.now() / 1000);
    const token = await jwtCallback(anfrage)({
      token: { sub: "s-1" },
      account: { provider: "pocket-id", type: "oidc", providerAccountId: "s-1" },
    } as never);
    expect(token).not.toBeNull();
    expect((token as { angemeldetSeit?: number }).angemeldetSeit).toBeGreaterThanOrEqual(vorher);
  });

  it("schreibt den Anmeldezeitpunkt bei Folgeaufrufen NICHT neu", async () => {
    // Der Kern des Ganzen: wuerde der Stempel bei jedem Aufruf neu gesetzt,
    // waere jeder Widerruf nach einer Anfrage wirkungslos.
    const token = await jwtCallback(anfrage)({
      token: { sub: "s-2", angemeldetSeit: 1_000 },
    } as never);
    expect((token as { angemeldetSeit?: number }).angemeldetSeit).toBe(1_000);
  });

  it("gibt null zurueck, wenn die Sitzung widerrufen ist", async () => {
    widerrufenMock.mockReturnValue(true);
    const token = await jwtCallback(anfrage)({
      token: { sub: "s-3", angemeldetSeit: 1_000 },
    } as never);
    expect(token).toBeNull();
  });

  it("fragt den Widerruf mit sub und Anmeldezeitpunkt", async () => {
    await jwtCallback(anfrage)({ token: { sub: "s-4", angemeldetSeit: 1_000 } } as never);
    expect(widerrufenMock).toHaveBeenCalledWith("s-4", 1_000);
  });

  it("frischt ein widerrufenes Token gar nicht erst auf", async () => {
    /*
     * Reihenfolge ist hier Sicherheit, nicht Sparsamkeit: `tokenAuffrischen`
     * rotiert bei Pocket ID das Refresh-Token. Fuer eine Sitzung, die gerade
     * stirbt, waere das ein verschenkter Umlauf — und im schlimmsten Fall eine
     * Rotation, deren Ergebnis niemand mehr entgegennimmt.
     */
    widerrufenMock.mockReturnValue(true);
    await jwtCallback(anfrage)({ token: { sub: "s-5", angemeldetSeit: 1 } } as never);
    expect(auffrischenMock).not.toHaveBeenCalled();
  });
});

/**
 * DRK-284: ein ENDGUELTIG gescheiterter Refresh (`invalid_grant`) ist ein
 * Widerruf durch den Identitaetsanbieter und muss serverseitig genauso wirken
 * wie der lokale Widerruf oben — `null`, also keine Sitzung auf irgendeinem Weg.
 * Vorher blieb das Token samt alten Gruppen stehen, nur `error` wurde gesetzt,
 * und jeder Guard, der `session.user.groups` las, liess weiter durch.
 */
describe("authConfig — endgueltiger Refresh-Fehler", () => {
  const altesToken = {
    sub: "s-9",
    angemeldetSeit: 1_000,
    groups: ["uav-admin", "suite-admin"],
    fachgruppen: ["fg"],
    expiresAt: 1_000,
    refreshToken: "rt-alt",
  };

  it("verwirft die Sitzung, wenn die Erneuerung gerade endgueltig scheitert", async () => {
    auffrischenMock.mockImplementationOnce(async (token: Record<string, unknown>) => ({
      ...token,
      error: "RefreshTokenError",
      refreshFailedAt: undefined,
    }));
    const token = await jwtCallback(anfrage)({ token: { ...altesToken } } as never);
    expect(token).toBeNull();
    // Protokolliert mit Person — spaeter waere die Abweisung nur noch anonym.
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ module: "konto", action: "session_revoke", objectType: "idp_refresh" }),
      expect.objectContaining({ kind: "user", id: "s-9" }),
    );
  });

  it("verwirft ein schon als endgueltig gescheitert markiertes Token beim naechsten Aufruf", async () => {
    // Das Cookie, das ein aelterer Stand geschrieben hat — oder das jemand
    // nach dem Fehlschlag aufbewahrt. Die Gruppen darin gelten nicht mehr.
    const token = await jwtCallback(anfrage)({
      token: { ...altesToken, error: "RefreshTokenError" },
    } as never);
    expect(token).toBeNull();
  });

  it("verwirft es auch auf dem RSC-Pfad — ohne dort eine Erneuerung anzustossen", async () => {
    const token = await jwtCallback(undefined)({
      token: { ...altesToken, error: "RefreshTokenError" },
    } as never);
    expect(token).toBeNull();
    expect(auditMock).not.toHaveBeenCalled();
    // Kein Umlauf zu Pocket ID fuer eine Sitzung, die ohnehin stirbt — und auf
    // dem RSC-Pfad ohnehin nie (Rotation ohne Gnadenfrist, siehe `refresh.ts`).
    expect(auffrischenMock).not.toHaveBeenCalled();
  });

  it("duldet einen transienten Fehlschlag weiter — Gruppen bleiben, Sitzung lebt", async () => {
    auffrischenMock.mockImplementationOnce(async (token: Record<string, unknown>) => ({
      ...token,
      refreshFailedAt: 5_000,
    }));
    const token = await jwtCallback(anfrage)({ token: { ...altesToken } } as never);
    expect(token).not.toBeNull();
    expect(token?.groups).toEqual(altesToken.groups);
    expect(token?.refreshFailedAt).toBe(5_000);
  });
});

describe("authConfig — Rechte ohne Neuanmeldung", () => {
  it.each([
    ["mit Anfrage", anfrage],
    ["aus einer Server Component", undefined],
  ])("ersetzt die Gruppen durch den Stand aus Pocket ID (%s)", async (_name, req) => {
    gruppenMock.mockResolvedValue(["abstimmen-nutzer", "admin"]);
    const token = await jwtCallback(req)({ token: { sub: "s-9", groups: ["admin"] } } as never);
    expect(gruppenMock).toHaveBeenCalledWith("s-9");
    expect((token as { groups?: string[] }).groups).toEqual(["abstimmen-nutzer", "admin"]);
  });

  it("behaelt die Gruppen aus dem Token, wenn Pocket ID keinen Stand liefert", async () => {
    const token = await jwtCallback(anfrage)({ token: { sub: "s-9", groups: ["admin"] } } as never);
    expect((token as { groups?: string[] }).groups).toEqual(["admin"]);
  });

  it("fragt fuer eine verworfene Sitzung nicht nach", async () => {
    widerrufenMock.mockReturnValue(true);
    await jwtCallback(anfrage)({ token: { sub: "s-9", angemeldetSeit: 1 } } as never);
    expect(gruppenMock).not.toHaveBeenCalled();
  });
});

describe("authConfig — nach „Von allen Geräten abmelden“ den Passkey (IDA-516)", () => {
  const anmelden = (authTime: unknown, provider = "pocket-id", ziel?: string) => {
    const req = ziel === undefined ? undefined : new NextRequest("http://portal.localtest.me/api/auth/callback/pocket-id", {
      headers: { cookie: `authjs.callback-url=${encodeURIComponent(ziel)}` },
    });
    return authConfig(req).callbacks!.signIn!({
      user: {}, account: { provider, type: "oidc", providerAccountId: "sub-1" }, profile: { sub: "sub-1", auth_time: authTime },
    } as never);
  };
  afterEach(() => epocheMock.mockReset().mockReturnValue(null));

  it("eine Pocket-ID-Sitzung von vor der Epoche führt zurück auf /login, mit dem Ziel der Anmeldung", () => {
    epocheMock.mockReturnValue(5_000);
    expect(anmelden(4_999)).toBe("/login?neu=1");
    expect(anmelden(4_999, "pocket-id", "http://lagerbuch.localtest.me/verwaltung"))
      .toBe(`/login?neu=1&callbackUrl=${encodeURIComponent("http://lagerbuch.localtest.me/verwaltung")}`);
  });

  it("wer sich danach ausgewiesen hat, ist angemeldet; ohne Epoche, ohne auth_time und im Dev-Login wie bisher", () => {
    expect(anmelden(1)).toBe(true);
    epocheMock.mockReturnValue(5_000);
    expect(anmelden(5_000)).toBe(true);
    expect(anmelden(undefined)).toBe(true);
    expect(anmelden(1, "dev-login")).toBe(true);
  });
});
