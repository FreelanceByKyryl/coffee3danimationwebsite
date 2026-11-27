(() => {
  const hero = document.querySelector('.hero');
  const art = hero.querySelector('.hero-art');
  const shots = Array.from(art.querySelectorAll('.shot'));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const studies = [
    ['Hazelnut praline', 'A hand-thrown glazed demitasse, hazelnuts with papery skins, a split kernel and roasted arabica beans'],
    ['Milk', 'Milk ribbons and caramel-colored espresso swirling through a tilted latte glass'],
    ['Cold brew', 'Suspended ice cubes and an amber cold brew splash above a glass']
  ];
  let current = 0;
  let requested = 0;
  async function selectStudy(index) {
    requested = (index + studies.length) % studies.length;
    const target = requested;
    const photo = shots[target].querySelector('.shot-image');
    if (photo.dataset.src && !photo.hasAttribute('src')) photo.src = photo.dataset.src;
    if (!photo.complete || !photo.naturalWidth) {
      try { await photo.decode(); } catch { return; }
    }
    if (target !== requested) return;
    shots[current].classList.remove('active-shot');
    current = target;
    shots[current].classList.add('active-shot');
    const number = String(current + 1).padStart(2, '0');
    const [name, description] = studies[current];
    art.setAttribute('aria-label', description);
    hero.querySelector('.study-tag span').textContent = 'Fig. ' + number;
    hero.querySelector('.study-tag strong').textContent = name;
    hero.querySelector('.slide-count strong').textContent = number;
    document.querySelector('#slide-status').textContent = 'Study ' + (current + 1) + ' of 3. ' + name + '.';
  }
  hero.querySelector('[data-next]').addEventListener('click', () => selectStudy(requested + 1));
  hero.querySelector('[data-prev]').addEventListener('click', () => selectStudy(requested - 1));
  let startX, startY;
  art.addEventListener('touchstart', event => {
    startX = event.changedTouches[0].clientX;
    startY = event.changedTouches[0].clientY;
  }, {passive:true});
  art.addEventListener('touchend', event => {
    const dx = event.changedTouches[0].clientX - startX;
    const dy = event.changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) selectStudy(requested + (dx < 0 ? 1 : -1));
  }, {passive:true});

  // Screen-space easing keeps the layers moving as one camera, independent of device polling rate.
  let x = 0, y = 0, targetX = 0, targetY = 0, frame = 0, previousTime;
  let visible = true;
  function move(time) {
    frame = 0;
    if (reduce.matches || !visible) return;
    const delta = previousTime ? Math.min(time - previousTime, 48) : 16;
    previousTime = time;
    const easing = 1 - Math.exp(-delta / 100);
    x += (targetX - x) * easing;
    y += (targetY - y) * easing;
    art.style.setProperty('--move-x', (x * 10).toFixed(2) + 'px');
    art.style.setProperty('--move-y', (y * 8).toFixed(2) + 'px');
    art.style.setProperty('--tilt', (x * .8).toFixed(3) + 'deg');
    const scrolled = Math.max(0, -hero.getBoundingClientRect().top);
    art.style.setProperty('--scroll-y', Math.min(72, scrolled * .12).toFixed(2) + 'px');
    art.style.setProperty('--scatter', Math.min(35, scrolled * .09).toFixed(2) + 'px');
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > .002) schedule();
    else previousTime = 0;
  }
  function schedule() {
    if (!frame && visible && !reduce.matches) frame = requestAnimationFrame(move);
  }
  hero.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const bounds = hero.getBoundingClientRect();
    targetX = ((event.clientX - bounds.left) / bounds.width - .5) * 2;
    targetY = ((event.clientY - bounds.top) / bounds.height - .5) * 2;
    schedule();
  });
  hero.addEventListener('pointerleave', () => { targetX = targetY = 0; schedule(); });
  window.addEventListener('scroll', schedule, {passive:true});
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    hero.classList.toggle('out-of-view', !visible);
    if (visible) schedule();
  }).observe(hero);
  reduce.addEventListener('change', () => { art.removeAttribute('style'); schedule(); });

  const tape = document.querySelector('.tape-track');
  const tapeWords = ['Specialty coffee', 'Small batch roasting', 'Made in Porto', 'From bean to cup'];
  const set = '<div class="tape-set">' + tapeWords.map(word => '<span>' + word + '</span><i><b></b></i>').join('') + '</div>';
  tape.innerHTML = set.repeat(6);

  const strip = document.querySelector('.menu-strip');
  const previous = document.querySelector('[data-menu-prev]');
  const next = document.querySelector('[data-menu-next]');
  function updateControls() {
    previous.disabled = strip.scrollLeft <= 2;
    next.disabled = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 2;
  }
  function browse(direction) {
    const cards = strip.querySelectorAll('.menu-card');
    const width = cards[1].offsetLeft - cards[0].offsetLeft;
    strip.scrollBy({left:direction * width, behavior:reduce.matches ? 'instant' : 'smooth'});
  }
  previous.addEventListener('click', () => browse(-1));
  next.addEventListener('click', () => browse(1));
  strip.addEventListener('scroll', updateControls, {passive:true});
  new ResizeObserver(updateControls).observe(strip);
})();
