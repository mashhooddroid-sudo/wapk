(() => {
  'use strict';

  // The top bar is clear over the sky, dark while the sky scrolls under it, and takes the page's colour after that.
  const bar = document.getElementById('topbar');
  const hero = document.querySelector('.hero');
  if (!bar || !hero) return;
  function update() {
    const overview = !document.getElementById('overview').hidden;
    const solid = document.body.classList.contains('view-maps') || window.scrollY > (overview ? hero.offsetHeight - bar.offsetHeight : 60);
    bar.classList.toggle('is-solid', solid);
    bar.classList.toggle('is-over', !solid && window.scrollY > 12);
    // The sky fills the first screen at home and only the heading on the other pages.
    document.body.classList.toggle('view-inner', !overview);
  }
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  window.addEventListener('hashchange', () => setTimeout(update));
  update();
})();
