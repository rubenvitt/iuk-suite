// Einordnung „Davor, währenddessen, danach“: macht die drei Spaltenköpfe zu Reitern.
// Ohne JavaScript stehen alle drei Texte untereinander.
(() => {
  const bereich = document.querySelector(".einordnung");
  if (!bereich) return;
  const reiter = [...bereich.querySelectorAll(".phase")];
  const tafel = (r) => document.getElementById(`traeger-${r.dataset.ziel}`);

  bereich.querySelector(".phasen").setAttribute("role", "tablist");
  bereich.querySelector(".phasen").setAttribute("aria-label", "Zeitpunkt wählen");
  for (const r of reiter) {
    r.setAttribute("role", "tab");
    r.setAttribute("aria-controls", tafel(r).id);
    tafel(r).setAttribute("role", "tabpanel");
    tafel(r).setAttribute("aria-labelledby", r.id);
    tafel(r).tabIndex = 0;
  }

  const waehlen = (ziel) => {
    bereich.dataset.phase = ziel.dataset.ziel;
    for (const r of reiter) {
      const an = r === ziel;
      r.setAttribute("aria-selected", String(an));
      r.tabIndex = an ? 0 : -1;
      tafel(r).hidden = !an;
    }
  };

  reiter.forEach((r, i) => {
    r.addEventListener("click", () => waehlen(r));
    r.addEventListener("keydown", (e) => {
      const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: reiter.length - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      const neu = reiter[(n + reiter.length) % reiter.length];
      waehlen(neu);
      neu.focus();
    });
  });

  bereich.classList.add("bedienbar");
  waehlen(reiter[0]);
})();
