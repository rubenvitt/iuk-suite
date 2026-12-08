/**
 * Server-Geheimnisse des Moduls: per HKDF-SHA-256 aus `AUTH_SECRET` abgeleitet, je Zweck ein eigener
 * Schlüssel (Info `abstimmen/v1/<zweck>`), 32 Byte. Kein neues Env.
 */
export type Zweck = "code-hash" | "code-lesbar" | "geheimlink" | "ergebnis";

export async function serverSchluessel(zweck: Zweck): Promise<Uint8Array> {
  const basis = process.env.AUTH_SECRET?.trim();
  if (!basis) throw new Error("AUTH_SECRET ist nicht gesetzt.");
  const roh = await crypto.subtle.importKey("raw", new TextEncoder().encode(basis), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode(`abstimmen/v1/${zweck}`) },
    roh,
    256,
  );
  return new Uint8Array(bits);
}
