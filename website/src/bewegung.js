// Einblenden beim Scrollen und eine Linie unter dem Kopf, sobald gescrollt.
// Ohne JavaScript ist alles sichtbar; die Klasse .js schaltet die Bewegung erst ein.
(() => {
  const ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const kopf = document.querySelector(".kopf");
  const pruefen = () => kopf && kopf.classList.toggle("gerollt", scrollY > 8);
  addEventListener("scroll", pruefen, { passive: true });
  pruefen();
  if (ruhig || !("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("js");
  const ziele = document.querySelectorAll(".abschnitt-kopf, .bereich, .zeile, .raster li, .offen, .verwandt, .fragen, .buehne");
  const beobachter = new IntersectionObserver((eintraege) => {
    for (const e of eintraege) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("sichtbar");
      beobachter.unobserve(e.target);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  ziele.forEach((el, i) => {
    el.classList.add("einblenden");
    if (el.matches(".bereich, .raster li")) el.style.transitionDelay = `${(i % 4) * 70}ms`;
    beobachter.observe(el);
  });
})();
