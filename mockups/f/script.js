/* Mockup F. Two jobs, no libraries. The page is complete without this file.
   Loaded in <head> without defer on purpose: the intro class has to be on <html>
   before first paint, or the settled page would flash and then hide. */
(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 1. Page-load sequence: first visit of a session, or a deliberate reload.
        Coming back from a post in the same tab, the page is simply there.
        Add ?intro to the address to force it. */
  if (!reduce) {
    var seen = false;
    var nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    var replay = /[?&]intro\b/.test(location.search) || (nav && nav.type === 'reload');
    try {
      seen = sessionStorage.getItem('f-intro') === '1';
      sessionStorage.setItem('f-intro', '1');
    } catch (e) { /* storage blocked: play it */ }
    if (!seen || replay) {
      root.classList.add('intro');
      /* the longest track ends at 860ms; drop the class so nothing lingers */
      window.setTimeout(function () { root.classList.remove('intro'); }, 1200);
    }
  }

  /* 2. The ledger total is ruled off once, when the reader reaches it.
        Only the rule waits. The figure itself is never hidden. */
  document.addEventListener('DOMContentLoaded', function () {
    var ledger = document.querySelector('.ledger');
    var sum = ledger && ledger.querySelector('.sum');
    if (!sum || reduce || !('IntersectionObserver' in window)) return;
    if (sum.getBoundingClientRect().top < window.innerHeight) return; /* already in view: leave it drawn */
    ledger.setAttribute('data-rule', 'armed');
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      ledger.setAttribute('data-rule', 'drawn');
      io.disconnect();
    }, { rootMargin: '0px 0px -12% 0px', threshold: 1 });
    io.observe(sum);
  });
})();
