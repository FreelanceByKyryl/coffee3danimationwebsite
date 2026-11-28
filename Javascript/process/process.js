(() => {
  const track = document.querySelector('.ritual');
  if (!track) return;
  const stage = track.querySelector('.ritual-stage');
  const bench = track.querySelector('.object-stage');
  const beansCanvas = bench.querySelector('.beans-canvas');
  const brewCanvas = bench.querySelector('.brew-canvas');
  const context = brewCanvas.getContext('2d');
  const poster = bench.querySelector('.bean-poster');
  const assetBase = new URL('../../assets/', document.currentScript.src);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = matchMedia('(pointer: coarse)');
  const buttons = [...track.querySelectorAll('.chapter-rail button')];
  const prompt = track.querySelector('.brew-prompt');
  const menu = document.querySelector('#menu');
  const chapters = [
    {start:0, seek:0, label:'The green bean', first:'A flat white,', last:'by hand.', description:'Start with a green coffee bean. A turn of the burrs, a pull of espresso, a little steamed milk. Your scroll makes the cup.', note:'Coffea arabica'},
    {start:.145, seek:.22, label:'The grind', first:'Turn the', last:'burrs.', description:'The roasted beans meet the teeth of the grinder. Keep moving to drop the grounds into the basket.', note:'18 g of coffee'},
    {start:.39, seek:.455, label:'The basket', first:'Press the', last:'grounds.', description:'A level bed of coffee, pressed into place. The handle turns and the basket locks into the group head.', note:'One level puck'},
    {start:.555, seek:.635, label:'The extraction', first:'Pull the', last:'espresso.', description:'The first drops gather into two amber threads. Scroll slowly to watch the crema rise in the cup.', note:'36 g of espresso'},
    {start:.718, seek:.813, label:'The milk', first:'Pour the', last:'milk.', description:'Tip the pitcher. The milk folds into the espresso, then a fine white fern opens across the surface.', note:'Steamed whole milk'},
    {start:.922, seek:1, label:'The finished cup', first:'Your flat', last:'white.', description:'The pitcher lifts and the cup meets its saucer. There’s more brewing at the counter.', note:'Ready to serve'}
  ];
  const roast = { label:'The roast', first:'Roast the', last:'beans.', description:'Heat deepens the colour of the seed. A little more scroll brings the roasted beans to the grinder.', note:'Medium roast' };
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(value, high));
  const ease = value => value * value * (3 - 2 * value);
  let raf = 0;
  let visible = true;
  let manualPosition = 0;
  let currentChapter = -1;
  let currentCopy;
  let canvasSize = 0;
  let trackTop = 0;
  let travel = 1;
  let stickyTop = 0;
  const beans = window.FormaBeans?.create(beansCanvas, assetBase.href, invalidate);

  // Only a small window of decoded frames stays in memory, including on high-DPI phones.
  const frames = new Map();
  const pending = new Set();
  const failed = new Set();
  const lastFrame = 127;
  let desired = 0;
  let direction = 1;
  let active = false;
  let displayed = -1;
  function fillWindow() {
    if (!visible || document.hidden) return;
    const offsets = active ? [0,direction,-direction,2*direction,-2*direction,3*direction,4*direction,5*direction,6*direction,7*direction] : [0];
    for (const offset of offsets) {
      if (pending.size >= 4) break;
      const n = desired + offset;
      if (n < 0 || n > lastFrame || pending.has(n) || frames.has(n) || failed.has(n)) continue;
      pending.add(n);
      const image = new Image();
      image.decoding = 'async';
      image.onload = async () => {
        try { await image.decode(); } catch { /* onload has already completed */ }
        pending.delete(n);
        frames.set(n, image);
        if (frames.size > 16) {
          const distant = [...frames.keys()].filter(k => k !== displayed).sort((a,b) => Math.abs(b-desired) - Math.abs(a-desired));
          frames.delete(distant[0]);
        }
        invalidate();
        fillWindow();
      };
      image.onerror = () => { pending.delete(n); failed.add(n); fillWindow(); };
      image.src = new URL('brew/frame-' + String(n).padStart(3,'0') + '.webp', assetBase).href;
    }
  }
  function drawBrew(p, arrive, basketOffset) {
    active = p >= .28 && p <= 1;
    const fill = clamp((p - .352) / .038) * 12;
    const next = Math.round(p < .39 ? fill : 12 + (lastFrame-12) * clamp((p-.39)/.61));
    if (next !== desired) direction = Math.sign(next - desired);
    desired = next;
    fillWindow();
    brewCanvas.style.visibility = arrive ? 'visible' : 'hidden';
    if (!arrive || !context) return;
    let n = desired;
    if (!frames.has(n)) {
      if (!frames.size) return;
      n = [...frames.keys()].reduce((a,b) => Math.abs(a-desired) < Math.abs(b-desired) ? a : b);
    }
    // The render is continuous geometry: frame advancement physically moves the tools and fluid.
    if (n !== displayed) {
      context.clearRect(0,0,canvasSize,canvasSize);
      context.drawImage(frames.get(n),0,0,canvasSize,canvasSize);
      displayed = n;
      brewCanvas.dataset.frame = String(n);
    }
    brewCanvas.style.transform = 'translateY(' + (basketOffset*100).toFixed(2) + '%)';
    brewCanvas.style.opacity = String(clamp(arrive * 2));
  }
  function copyFor(p, id) {
    const copy = id === 0 && p > .045 ? roast : chapters[id];
    if (copy === currentCopy) return;
    currentCopy = copy;
    track.querySelector('.chapter-name').textContent = copy.label;
    track.querySelector('.title-first').textContent = copy.first;
    track.querySelector('.title-last').textContent = copy.last;
    track.querySelector('.ritual-description').textContent = copy.description;
    track.querySelector('.object-note i').textContent = copy.note;
    const action = id === 5 ? 'Enter the coffee bar' : reduce.matches ? 'Next stage' : (coarse.matches ? 'Swipe' : 'Scroll') + (id === 0 ? ' to brew' : ' to continue');
    prompt.querySelector('span').textContent = action;
  }
  function paint() {
    raf = 0;
    if (!visible || document.hidden) return;
    const p = reduce.matches ? manualPosition : clamp((scrollY + stickyTop - trackTop) / travel);
    const localBeans = clamp(p/.39);
    const basketArrival = ease(clamp((p - .315) / .045));
    const basketOffset = (1 - basketArrival) * .53;
    beansCanvas.style.visibility = p < .39 ? 'visible' : 'hidden';
    if (p < .39 && beans) {
      const ready = beans.draw(localBeans, basketOffset);
      poster.hidden = Boolean(ready) || p > .12;
    } else poster.hidden = p > .12;
    drawBrew(p, basketArrival, basketOffset);
    let chapter = 0;
    for (let i = 1; i < chapters.length; i++) if (p >= chapters[i].start) chapter = i;
    if (currentChapter !== chapter) {
      currentChapter = chapter;
      const number = String(chapter+1).padStart(2,'0');
      track.querySelector('.chapter-count').textContent = number;
      track.querySelector('.rail-amount').textContent = number + ' / 06';
      buttons.forEach((button,i) => {
        if (i === chapter) button.setAttribute('aria-current','step');
        else button.removeAttribute('aria-current');
      });
    }
    buttons.forEach((button,i) => {
      const length = (chapters[i+1]?.start ?? 1) - chapters[i].start;
      button.style.setProperty('--fill', String(clamp((p-chapters[i].start)/length)));
    });
    copyFor(p, chapter);
  }
  function invalidate() {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(paint);
  }
  function measure() {
    stickyTop = document.querySelector('[data-header]').offsetHeight;
    trackTop = track.getBoundingClientRect().top + scrollY;
    travel = Math.max(1, track.offsetHeight - stage.offsetHeight);
    const size = Math.min(768, Math.ceil(bench.clientWidth * Math.min(devicePixelRatio || 1,2)));
    if (size !== canvasSize) {
      canvasSize = size;
      brewCanvas.width = brewCanvas.height = size;
      displayed = -1;
    }
    beans?.resize();
    invalidate();
  }
  function goTo(index) {
    manualPosition = chapters[index].seek;
    if (!reduce.matches) scrollTo({top:trackTop-stickyTop+manualPosition*travel,behavior:'smooth'});
    invalidate();
  }
  buttons.forEach((button,i) => button.addEventListener('click', () => goTo(i)));
  prompt.addEventListener('click', () => {
    if (currentChapter >= chapters.length-1) { menu.scrollIntoView({behavior:'instant'}); menu.focus({preventScroll:true}); }
    else goTo(Math.max(0,currentChapter)+1);
  });
  window.addEventListener('scroll',invalidate,{passive:true});
  window.addEventListener('pageshow',measure);
  window.addEventListener('online',() => { failed.clear(); invalidate(); });
  new ResizeObserver(measure).observe(stage);
  new ResizeObserver(measure).observe(bench);
  new IntersectionObserver(([entry]) => { visible=entry.isIntersecting; invalidate(); },{rootMargin:'120px'}).observe(track);
  document.addEventListener('visibilitychange',invalidate);
  reduce.addEventListener('change',measure);
  coarse.addEventListener('change',() => { currentCopy=null; invalidate(); });
  measure();
})();
