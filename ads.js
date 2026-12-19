// Google AdSense. Off until CLIENT holds the publisher ID (ca-pub-…) from the AdSense account; each place an ad can
// go (<div class="ad-slot" data-slot="…">) stays hidden until its ad unit's ID is filled in below.
// No ads inside the Android app (?embed=1, a WebView, which AdSense does not allow) or on the full-screen map.
(() => {
  const CLIENT = 'ca-pub-5429334285585983';
  const SLOTS = {
    'home-middle': '', // between "Right now" and "Across Pakistan"
    'home-bottom': '', // after the airport report (and the climate on city pages)
    outlook: '', // below the 7-day outlook
    health: '', // below the health page
  };
  if (!/^ca-pub-\d{10,20}$/.test(CLIENT)) return;
  if (new URLSearchParams(window.location.search).get('embed') === '1') return;

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`;
  // Fetched once the page has loaded and gone quiet, so ads never slow the weather down.
  const add = () => document.head.append(script);
  const later = () => (window.requestIdleCallback ? requestIdleCallback(add, { timeout: 3000 }) : setTimeout(add, 1));
  if (document.readyState === 'complete') later(); else window.addEventListener('load', later, { once: true });

  // An ad is requested only when its place first scrolls into view; a hidden view has no width to fill.
  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !entry.boundingClientRect.width) continue;
      watcher.unobserve(entry.target);
      const unit = document.createElement('ins');
      unit.className = 'adsbygoogle';
      unit.style.display = 'block';
      Object.assign(unit.dataset, { adClient: CLIENT, adSlot: SLOTS[entry.target.dataset.slot], adFormat: 'auto', fullWidthResponsive: 'true' });
      entry.target.append(unit);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { entry.target.hidden = true; }
    }
  }, { rootMargin: '200px 0px' });
  for (const place of document.querySelectorAll('.ad-slot[data-slot]')) {
    if (!/^\d{6,}$/.test(SLOTS[place.dataset.slot] || '')) continue;
    place.hidden = false;
    watcher.observe(place);
  }
})();
