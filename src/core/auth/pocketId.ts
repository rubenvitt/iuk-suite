import { parseGroups } from "@/core/auth/groups";

/**
 * `offline_access` steht IMMER in der Anfrage, auch wenn `POCKET_ID_SCOPES` ihn
 * nicht nennt (IDA-496). Seit Pocket ID v3 enden die Refresh-Tokens eines
 * Clients mit der Pocket-ID-Sitzung im Browser, ausser er hat diesen Scope.
 * Beide liefen nach einer Stunde ab: die erste Erneuerung der Suite kam immer
 * kurz NACH dem Sitzungsende, bekam `invalid_grant` und meldete die Person ab.
 * Die `compose.yaml` reicht die Variable stets gesetzt durch, eine Vorgabe
 * allein kaeme also nie an.
 *
 * Preis: eine Abmeldung NUR bei Pocket ID beendet die Suite-Sitzung nicht mehr.
 * „Ueberall abmelden", Sperren und Loeschen einer Person widerrufen dort weiter
 * auch diese Tokens, und „Abmelden" in der Suite loescht das Sitzungs-Cookie.
 */
export function scopes(env: Record<string, string | undefined> = process.env): string {
  const gewuenscht = (env.POCKET_ID_SCOPES ?? "openid profile email groups").split(/\s+/).filter(Boolean);
  return [...new Set([...gewuenscht, "offline_access"])].join(" ");
}

// Pocket ID requires a `state` param (>=8 chars); next-auth v5 defaults to
// PKCE-only and omits state+nonce -> Pocket ID rejects with `invalid_state`
// (surfaced later as the misleading "iss missing"). PKCE stays enabled
// (code_challenge is still sent); `nonce` is an OIDC bonus.
const CHECKS: Array<"pkce" | "state" | "nonce"> = ["pkce", "state", "nonce"];

/** Die Kennung, unter der der Provider registriert ist. Wer `signIn` mit ihr
 *  ruft, muss sie woertlich treffen — Auth.js meldet einen unbekannten
 *  Anbieter erst zur Laufzeit. */
export const POCKET_ID_PROVIDER_ID = "pocket-id";

export function pocketIdProvider() {
  return {
    id: POCKET_ID_PROVIDER_ID,
    name: "Pocket ID",
    type: "oidc" as const,
    issuer: process.env.POCKET_ID_ISSUER,
    clientId: process.env.POCKET_ID_CLIENT_ID,
    clientSecret: process.env.POCKET_ID_CLIENT_SECRET,
    checks: CHECKS,
    // Redirect-Proxy auf dem Portal-Host: Pocket ID kennt nur eine Redirect-URI
    // (AUTH_URL), aber Auth.js baut die Callback-URL pro Request aus dem
    // jeweiligen Host. Beginnt der Login auf qr.iuk-ue.de, praesentiert die
    // Authorization-Request dort eine Callback-URL auf qr.iuk-ue.de — das wirft
    // Pocket IDs Redirect-URI-Check. Der Proxy ist die Antwort von Auth.js:
    // der IdP redet immer mit AUTH_URL; der Proxy lenkt danach auf den Host
    // um, auf dem der Login begann (state traegt die verschlüsselte Origin —
    // `shouldRedirect` in @auth/core/lib/actions/callback/index.ts).
    //
    // Das ist zugleich der Fix fuer "lande nach dem Login auf dem Portal statt
    // auf der Modul-Domain": beim Proxy-Durchlauf bleibt die callbackUrl als
    // URL-Parameter erhalten (unabhaengig von Cookies, die Cross-Site je nach
    // Browser unterwegs verloren gehen), und der Session-Cookie wird erst auf
    // dem Ziel-Host gesetzt — derselbe Browser-Tab, keine Cookie-Domain- oder
    // SameSite-Falle mehr.
    //
    // `?provider=pocket-id` weil Auth.js die Proxy-Route sonst nicht dem
    // Provider zuordnet und das Session-Cookie sonst auf dem Proxy-Host (immer
    // das Portal) setzt statt auf dem Host, von dem der Nutzer kam.
    ...(process.env.AUTH_URL
      ? { redirectProxyUrl: `${process.env.AUTH_URL}/api/auth/callback?provider=pocket-id` }
      : {}),
    authorization: {
      params: {
        scope: scopes(),
      },
    },
    profile(profile: Record<string, unknown>) {
      return {
        /*
         * DIESES `id` KOMMT NICHT AN — es sieht nur so aus.
         *
         * Auth.js verwirft es unmittelbar nach diesem Aufruf und setzt eine
         * ZUFALLS-UUID an seine Stelle (@auth/core 0.41.0,
         * `lib/actions/callback/oauth/callback.js:219-226`, mit dem Kommentar
         * „the user should remain independent of the provider"). Aus dieser
         * `user.id` baut Auth.js dann `token.sub`
         * (`lib/actions/callback/index.js:76`).
         *
         * Die Folge war real und teuer: JEDE Anmeldung ergab einen anderen
         * `sub`, `known_users` sammelte pro Login eine neue Zeile (gemessen 13
         * Zeilen in drei Tagen fuer eine Person), und eine Zuordnung in
         * `user_groups` konnte prinzipiell nie greifen, weil die Kennung der
         * naechsten Sitzung nicht mehr passte. Zurueckgeholt wird der echte
         * `sub` deshalb im jwt-Callback (`config.ts`) — DORT steht die
         * tragende Zeile, nicht hier.
         *
         * Stehen bleibt das Feld trotzdem: Auth.js verlangt ein `id` von
         * `profile()`, und der Wert landet als `providerAccountId` im
         * Account-Objekt (`callback.js:233`).
         */
        id: profile.sub as string,
        name: (profile.name ?? profile.preferred_username) as string | undefined,
        email: profile.email as string | undefined,
        image: profile.picture as string | undefined,
        groups: parseGroups(profile),
      };
    },
  };
}
