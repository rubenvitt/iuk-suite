/** Eigenes Modul, damit der Test es ersetzen kann: `location.reload` lässt sich in jsdom nicht abfangen. */
export const seiteNeuLaden = (): void => window.location.reload();
