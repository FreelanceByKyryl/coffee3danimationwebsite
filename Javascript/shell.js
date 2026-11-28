(() => {
  const root = new URL('../', document.currentScript.src);
  const url = path => new URL(path, root).href;
  const route = location.pathname.slice(root.pathname.length).replace(/index\.html$/, '');
  const header = document.querySelector('[data-header]');
  const brand = '<img class="brand-symbol" alt="" src="' + url('assets/favicon.svg') + '"><span class="brand">Forma</span>';
  const navLinks = [
    ['The ritual', '#ritual', route === '' || route === 'process/'],
    ['Menu', '#menu', route.startsWith('menu/')],
    ['Studio', 'studio/', route === 'studio/']
  ];
  const links = navLinks.map(([label, href, active]) =>
    '<a href="' + url(href) + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a>'
  ).join('');
  header.innerHTML = '<div class="header-inner"><a class="brand-link" aria-label="Forma home" href="' + url('') + '">' + brand +
    '</a><span class="brand-note">Coffee studio<br>Porto, Portugal</span><button class="nav-trigger" type="button" aria-controls="site-nav" aria-expanded="false">Menu<i aria-hidden="true"></i></button><nav class="primary-nav" id="site-nav" aria-label="Main">' + links + '</nav></div>';
  const ritual = document.querySelector('#ritual');
  if (ritual) {
    const [ritualLink, menuLink] = header.querySelectorAll('.primary-nav a');
    const highlightSection = () => {
      const atCounter = ritual.getBoundingClientRect().bottom <= header.offsetHeight + 1;
      const active = atCounter ? menuLink : ritualLink;
      const previous = atCounter ? ritualLink : menuLink;
      previous.removeAttribute('aria-current');
      active.setAttribute('aria-current', 'location');
    };
    new IntersectionObserver(highlightSection, {
      rootMargin: '-' + header.offsetHeight + 'px 0px 0px 0px',
      threshold: [0, 0.001]
    }).observe(ritual);
    window.addEventListener('hashchange', highlightSection);
  }
  const trigger = header.querySelector('.nav-trigger');
  function openMenu(open) {
    header.classList.toggle('nav-open', open);
    trigger.setAttribute('aria-expanded', String(open));
  }
  trigger.addEventListener('click', () => openMenu(!header.classList.contains('nav-open')));
  header.querySelector('nav').addEventListener('click', () => openMenu(false));
  document.addEventListener('pointerdown', event => { if (!header.contains(event.target)) openMenu(false); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('nav-open')) { openMenu(false); trigger.focus(); }
  });
  document.documentElement.id ||= 'top';
  const footer = document.querySelector('[data-footer]');
  if (footer) footer.innerHTML = '<div class="footer-inner"><a class="brand-link" aria-label="Forma home" href="' + url('') + '">' + brand + '</a><span class="footer-copy">Independent coffee studio in Porto, Portugal</span><a class="footer-top" href="#top">Back to top ↑</a></div>';
  if (location.protocol === 'file:') {
    document.querySelectorAll('a[href]').forEach(link => {
      const target = new URL(link.href);
      if (target.protocol === 'file:' && target.pathname.endsWith('/')) { target.pathname += 'index.html'; link.href = target.href; }
    });
  }
})();
