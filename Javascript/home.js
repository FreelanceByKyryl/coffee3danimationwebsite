(() => {
  const heroPhoto = document.querySelector('.counter-photo img');
  const desktop = matchMedia('(min-width:721px)');
  const menuLinks = document.querySelectorAll('.counter-choices a');
  let selected = '';
  async function preview(link) {
    if (!desktop.matches) return;
    const thumb = link.querySelector('img');
    selected = thumb.src;
    try { await thumb.decode(); } catch { return; }
    if (selected !== thumb.src || heroPhoto.src === selected) return;
    heroPhoto.src = selected;
    heroPhoto.alt = link.querySelector('strong').textContent + ' from the Forma menu';
  }
  menuLinks.forEach(link => {
    link.addEventListener('pointerenter', () => preview(link));
    link.addEventListener('focus', () => preview(link));
  });
})();
