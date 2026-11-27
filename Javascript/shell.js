(() => {
  const script = document.currentScript;
  const root = new URL('../', script.src);
  const url = path => new URL(path, root).href;
  const current = location.pathname.slice(root.pathname.length).replace(/index\.html$/, '');
  const mark = '<svg viewBox="0 0 40 40" aria-hidden="true" class="brand-mark"><g fill="currentColor" transform="rotate(36 20 20)"><path d="M18.1 2C7.6 3.4 3.1 12.3 4.8 24.6c2.4 8.2 6.9 12.8 13.3 13.4-4.8-5.2-6-10.9-5.4-17.1.7-7.4 5.4-11.8 5.4-18.9Z"/><path d="M20.6 2.1c.9 6.4-3.4 11.9-4.2 18.8-.6 6.1.9 12.6 5.5 17.1 1.1-7.5 5.8-12.6 6.2-19.9.3-6.8-2.2-12.1-7.5-16Z"/><path d="M26.2 3.7c4.6 5.6 5.6 10.5 5 16-.5 6.5-4.4 12.5-5.4 16.8 7.3-3.6 11.3-11.2 10.1-20.7-.8-5.4-4-9.6-9.7-12.1Z"/></g></svg>';
  const brand = '<span class="brand">' + mark + '<span>FORMA</span><sup>®</sup></span>';
  const links = [['Home', '', ''], ['Menu', '#menu', 'menu/'], ['Process', 'process/', 'process/'], ['Studio', 'studio/', 'studio/']];
  const navigation = links.map(([label, path, prefix]) => {
    const active = prefix ? current.startsWith(prefix) : !current;
    return '<a href="' + url(path) + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a>';
  }).join('');
  const header = document.querySelector('[data-header]');
  header.innerHTML = '<div class="header-inner"><a class="brand-link" aria-label="Forma Coffee Studio home" href="' + url('') + '">' + brand + '</a><nav class="primary-nav" id="site-nav" aria-label="Main">' + navigation + '</nav><div class="header-actions"><button type="button" class="sound-btn" aria-label="Enable coffee studio ambience" aria-pressed="false"><span class="equalizer" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="sound-text">Sound off</span></button><button type="button" class="nav-trigger" aria-label="Open navigation" aria-expanded="false" aria-controls="site-nav"><span></span><span></span></button></div></div>';

  const trigger = header.querySelector('.nav-trigger');
  function openNav(open) {
    header.classList.toggle('nav-open', open);
    trigger.setAttribute('aria-expanded', String(open));
    trigger.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  }
  trigger.addEventListener('click', () => openNav(trigger.getAttribute('aria-expanded') !== 'true'));
  header.querySelector('nav').addEventListener('click', () => openNav(false));
  document.addEventListener('pointerdown', event => {
    if (!header.contains(event.target)) openNav(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('nav-open')) {
      openNav(false);
      trigger.focus();
    }
  });
  const footer = document.querySelector('[data-footer]');
  if (footer) footer.innerHTML = '<div class="footer-inner"><a class="brand-link" href="' + url('') + '" aria-label="Forma home">' + brand + '</a><span class="footer-copy">Independent coffee studio · Porto, Portugal</span><a class="footer-top" href="#top">Back to top ↑</a></div>';
  document.documentElement.id ||= 'top';
  // A downloaded portfolio can also be opened directly from its unzipped folder.
  if (location.protocol === 'file:') {
    for (const link of document.querySelectorAll('a[href]')) {
      const target = new URL(link.href);
      if (target.protocol === 'file:' && target.pathname.endsWith('/')) {
        target.pathname += 'index.html';
        link.href = target.href;
      }
    }
  }

  // Soft filtered room noise and a quiet machine hum, generated only on request.
  const sound = header.querySelector('.sound-btn');
  let audio;
  let level;
  let playing = false;
  function createAmbience() {
    audio = new AudioContext();
    level = audio.createGain();
    level.gain.value = 0;
    level.connect(audio.destination);
    const buffer = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
    const channel = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < channel.length; i++) {
      last = (last + (Math.random() - 0.5) * 0.07) / 1.025;
      channel[i] = last * 3;
    }
    const room = audio.createBufferSource();
    room.buffer = buffer;
    room.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1600;
    room.connect(filter).connect(level);
    room.start();
    const hum = audio.createOscillator();
    const humVolume = audio.createGain();
    hum.frequency.value = 76;
    humVolume.gain.value = 0.035;
    hum.connect(humVolume).connect(level);
    hum.start();
  }
  function setSound(on) {
    playing = on;
    if (level) level.gain.setTargetAtTime(on ? 0.32 : 0, audio.currentTime, 0.09);
    sound.setAttribute('aria-pressed', String(on));
    sound.setAttribute('aria-label', on ? 'Mute coffee studio ambience' : 'Enable coffee studio ambience');
    sound.lastElementChild.textContent = on ? 'Sound on' : 'Sound off';
  }
  if (!window.AudioContext) sound.hidden = true;
  sound.addEventListener('click', async () => {
    if (!audio) createAmbience();
    await audio.resume();
    setSound(!playing);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) setSound(false);
  });
})();
