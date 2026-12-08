/**
 * Der öffentliche Link einer Umfrage. Rein, ohne Serverabhängigkeit: QR-Route, Aushang und Verwaltung bauen
 * ihn gleich. `basis` ist `<proto>://<host>` aus `linkBasisAus` (`wahl/seite.ts`) — nie aus `req.url`.
 */
export function umfrageLink(basis: string, geheimnis: string): string {
  return `${basis}/u/${geheimnis}`;
}
