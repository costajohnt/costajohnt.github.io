// Draw each pencil mark once, when it scrolls into view.
(function () {
  var marks = document.querySelectorAll('.mark');
  if (!('IntersectionObserver' in window)) {
    marks.forEach(function (m) { m.classList.add('is-drawn'); });
    return;
  }
  var seen = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-drawn');
      seen.unobserve(entry.target);
    });
  }, { threshold: 0.6 });
  marks.forEach(function (m) { seen.observe(m); });
})();
