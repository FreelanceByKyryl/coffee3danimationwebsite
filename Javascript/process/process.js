(() => {
  'use strict';

  const track = document.querySelector('.process-track');
  const stage = track.querySelector('.process-stage');
  const canvas = document.getElementById('process-canvas');
  const ctx = canvas.getContext('2d');
  const nav = [...document.querySelectorAll('[data-chapter]')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const chapters = [
    ['Green', 'bean.', 'Inside each ripe coffee cherry sits a pair of seeds. We start here, with the green bean and all the flavour it holds.', 'BOTANICAL NAME', 'Coffea arabica', 'THE SEED'],
    ['Dry', 'heat.', 'In the drum, moisture escapes and the bean expands. We listen for first crack and follow the aroma into the roast.', 'AT FIRST CRACK', 'Around 196 °C', 'THE ROAST'],
    ['Fresh', 'grind.', 'Steel burrs break the roasted beans into fine, even grounds. A small adjustment changes how the espresso will flow.', 'ESPRESSO DOSE', '18 g', 'THE PARTICLES'],
    ['Pull', 'slow.', 'Hot water passes through a compact bed of coffee. Two warm threads carry the oils and sugars into the waiting cup.', 'BREW RATIO', '1 : 2', 'THE EXTRACTION'],
    ['Silk', 'pour.', 'A little air, then a whirlpool. Steam turns cold milk into glossy microfoam that folds through the espresso.', 'MILK TEMPERATURE', '60–65 °C', 'THE MICROFOAM'],
    ['First', 'sip.', 'The pitcher lifts, the final line cuts through the leaf, and the cup is ready. A little heat, texture and time, held in your hands.', 'IN THE CUP', 'Flat white', 'THE FINISHED CUP']
  ];
  const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const ease = (x, start, end) => smooth(clamp((x - start) / (end - start)));
  const TAU = Math.PI * 2;

  let seed = 733;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const beans = [
    {x:21,y:0,size:236,angle:.48,variant:0}, {x:-123,y:63,size:106,angle:-.71,variant:1},
    {x:121,y:-103,size:81,angle:.96,variant:1}, {x:-88,y:-119,size:51,angle:-1.17,variant:0},
    {x:136,y:99,size:52,angle:-.8,variant:1}, {x:-155,y:-38,size:35,angle:1.25,variant:0}
  ];
  const grounds = Array.from({length:600}, (_,i) => {
    const a = random()*TAU, r = Math.sqrt(random()), z = random();
    return {a, r, z, jitter:random(), side:i%2?-1:1, size:1+random()**2*4, tint:random()};
  });
  const groundsPalette = ['#58331e','#805134','#a4693f','#cc925e','#e3aa77','#412a1d'];
  const photographs = {};
  const groundsTextures = [];
  const shotNames = ['extract', 'texture', 'serve'];
  const assetRoot = new URL('../../assets/', document.currentScript.src);
  const wipeLayer = document.createElement('canvas');
  const wipe = wipeLayer.getContext('2d');
  wipeLayer.width = wipeLayer.height = 724;

  function makeGroundsTextures(photo) {
    for (let i = 0; i < 16; i++) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 32;
      const painter = tile.getContext('2d');
      painter.beginPath();
      for (let side = 0; side < 8; side++) {
        const angle = side * TAU / 8;
        const r = 10 + random() * 6;
        const x = 16 + Math.cos(angle) * r;
        const y = 16 + Math.sin(angle) * r;
        if (!side) painter.moveTo(x, y);
        else painter.lineTo(x, y);
      }
      painter.closePath();
      painter.clip();
      const x = photo.width * (.23 + random() * .48);
      const y = photo.height * (.22 + random() * .5);
      painter.drawImage(photo, x, y, 48, 48, 0, 0, 32, 32);
      groundsTextures.push(tile);
    }
  }

  for (const name of ['green', 'roasted', ...shotNames]) {
    const photo = new Image();
    photo.onload = () => {
      photographs[name] = photo;
      if (name === 'roasted') makeGroundsTextures(photo);
      requestFrame();
    };
    photo.src = new URL('process-' + name + '.webp', assetRoot).href;
  }
  let time = 0, progress = 0, chapter = 0, frame = 0, visible = true, last = 0;
  let jumpFrame = 0;
  let cssWidth = 0, cssHeight = 0, trackTop = 0, travel = 1, stickyOffset = 0;

  function wheel() {
    ctx.save();ctx.lineWidth=.65;ctx.strokeStyle='rgba(189,175,145,.18)';
    for(let i=0;i<80;i++) {
      const a=i*TAU/80-.5*Math.PI, r=(i%5===0 ? 170 : 175);
      ctx.beginPath();ctx.moveTo(r*Math.cos(a),r*Math.sin(a));ctx.lineTo(177*Math.cos(a),177*Math.sin(a));ctx.stroke();
    }
    for(let i=0;i<4;i++) {
      ctx.beginPath();ctx.arc(0,0,166,i*Math.PI/2+.21,i*Math.PI/2+1.31);ctx.stroke();
    }
    ctx.restore();
  }
  function drawBeans(p,t) {
    const shrink = ease(p,1.06,2);
    const roast = ease(p,0,1);
    const hot = Math.sin(Math.PI*roast);
    for(let i=beans.length-1;i>=0;i--){
      const b=beans[i], wave=Math.sin(t*.6+i*1.72);
      const x=mix(b.x,b.x*.48,shrink) + wave*(3+i*.7);
      const y=mix(b.y,b.y*.45-55,shrink) + Math.cos(t*.55+i)*4;
      const h=b.size*(1-shrink)*mix(1,1.06,roast);
      if(h<1 || !(photographs.green || photographs.roasted))continue;
      ctx.save();ctx.translate(x,y);ctx.rotate(b.angle - .29 + .09*wave + roast*.32 + shrink*(1+i*.22));
      ctx.globalAlpha=1-shrink*.3;
      const raw = photographs.green || photographs.roasted;
      ctx.drawImage(raw,-h*.36,-h*.5,h*.72,h);
      if (roast && photographs.roasted) {
        ctx.globalAlpha *= roast;
        ctx.drawImage(photographs.roasted,-h*.36,-h*.5,h*.72,h);
      }
      ctx.restore();
    }
    if(hot>.01){
      ctx.save();ctx.globalAlpha=hot*.13;const glow=ctx.createRadialGradient(0,90,0,0,65,180);
      glow.addColorStop(0,'#ff6939');glow.addColorStop(1,'transparent');ctx.fillStyle=glow;ctx.fillRect(-220,-140,440,440);ctx.restore();
    }
  }
  function drawGrounds(p,t) {
    const spread=ease(p,1.05,1.98), pack=ease(p,2.02,2.95);
    if(!spread || pack>=1)return;
    ctx.save();ctx.globalAlpha=spread*(1-ease(p,2.55,2.94));
    for(const g of grounds) {
      const curl = g.a + .62*Math.sin(g.r*4-t*.17) + t*.035;
      const s = .46 + .54*g.z;
      const bx = Math.cos(curl) * (32+95*g.r)*s + Math.sin((g.z*3.1+t*.06)*2)*29;
      const by = (g.z-.48)*270 + Math.sin(curl)*24*g.r;
      const x=mix(Math.cos(g.a)*g.r*53,bx,spread);
      const y=mix(Math.sin(g.a)*g.r*74,by,spread);
      const px=mix(x,Math.cos(g.a)*76*g.r,pack), py=mix(y,-69+g.r*11,pack);
      const size=g.size * (.55+g.z*.45) * spread;
      if (groundsTextures.length) {
        const piece = groundsTextures[Math.floor(g.tint * groundsTextures.length)];
        ctx.drawImage(piece, px-size*1.45, py-size, size*2.9, size*2.1);
        continue;
      }
      ctx.fillStyle=groundsPalette[Math.floor(g.tint*groundsPalette.length)];
      ctx.beginPath();ctx.moveTo(px-size,py);ctx.lineTo(px-size*.3,py-size*.8);ctx.lineTo(px+size*.84,py-size*.44);ctx.lineTo(px+size*.48,py+size*.68);ctx.closePath();ctx.fill();
    }
    ctx.restore();
  }
  function developmentFrame(position, time) {
    const arrival = ease(position, 2.24, 2.96);
    if (!arrival) return;
    const stage = clamp(position - 3, 0, 2);
    const frameIndex = Math.floor(stage);
    const first = photographs[shotNames[frameIndex]];
    if (!first) return;
    const second = photographs[shotNames[Math.min(frameIndex + 1, 2)]];
    const blend = ease(stage - frameIndex, .16, .87);

    // The cup stays registered while a soft photographic wipe reveals the next pour.
    ctx.save();
    ctx.translate(0, (1-arrival)*105);
    const size = mix(286,354,arrival) + Math.sin(time*.27)*1.6;
    const x = -size/2;
    const y = -size/2-2;
    ctx.globalAlpha = arrival;
    ctx.drawImage(first, x, y, size, size);
    if (second && blend > 0) {
      if (blend >= 1) {
        ctx.drawImage(second, x, y, size, size);
      } else {
        const w = wipeLayer.width;
        wipe.clearRect(0,0,w,w);
        wipe.drawImage(second,0,0,w,w);
        wipe.globalCompositeOperation = 'destination-in';
        const edge = blend * 1.22 - .11;
        const mask = wipe.createLinearGradient(0,(edge-.11)*w,0,(edge+.11)*w);
        mask.addColorStop(0,'white');
        mask.addColorStop(1,'transparent');
        wipe.fillStyle = mask;
        wipe.fillRect(0,0,w,w);
        wipe.globalCompositeOperation = 'source-over';
        ctx.drawImage(wipeLayer, x, y, size, size);
      }
    }
    // Freshly served milk carries just a trace of moving steam in the sidelight.
    const steam = ease(stage, 1.67, 2);
    if (steam && !reducedMotion.matches) {
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const phase = (time*.19 + i/3) % 1;
        const height = y + size * (.38 - phase * .28);
        const drift = Math.sin(phase * 5 + i)*5;
        ctx.strokeStyle = 'rgba(234,217,193,' + (Math.sin(phase*Math.PI)*.075*steam) + ')';
        ctx.beginPath();
        ctx.moveTo(-10 + drift, height);
        ctx.bezierCurveTo(11+drift,height-14,-15+drift,height-24,drift,height-32);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function draw(now) {
    frame=0;
    if(!visible||document.hidden||!cssWidth||!cssHeight||!ctx)return;
    if(last) time+=Math.min((now-last)/1000,.06);
    last=now;
    const p=reducedMotion.matches ? Math.round(progress) : progress;
    const t=reducedMotion.matches ? 0 : time;
    ctx.setTransform(canvas.width/cssWidth,0,0,canvas.height/cssHeight,0,0);
    ctx.clearRect(0,0,cssWidth,cssHeight);
    const scale=Math.min(cssWidth/410,cssHeight/405);
    ctx.translate(cssWidth*.50,cssHeight*.48);ctx.scale(scale,scale);
    wheel();drawBeans(p,t);drawGrounds(p,t);developmentFrame(p,t);
    if(!reducedMotion.matches)requestFrame();
  }
  function requestFrame(){if(!frame)frame=requestAnimationFrame(draw);}
  function changeCopy(next) {
    if(!reducedMotion.matches)document.getElementById('process-words').animate(
      [{opacity:.52,transform:'translateY(6px)'},{opacity:1,transform:'none'}],
      {duration:310,easing:'cubic-bezier(.22,1,.36,1)'});
    const [first,second,body,unit,value,slug]=chapters[next];
    const emphasis=document.createElement('em');emphasis.textContent=second;
    document.getElementById('process-title').replaceChildren(document.createTextNode(first+' '),emphasis);
    for(const [id,text] of Object.entries({'process-description':body,'process-unit':unit,'process-value':value,'process-specimen':slug,'process-count':'0'+(next+1)+' — 06','process-fig':'0'+(next+1)})){
      document.getElementById(id).textContent=text;
    }
    nav.forEach((button,index)=>{if(index===next)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
    chapter=next;
  }
  function scrollUpdate() {
    progress=clamp((window.scrollY+stickyOffset-trackTop)/travel)*5;
    const next=Math.round(progress);
    if(next!==chapter)changeCopy(next);
    requestFrame();
  }
  function measure() {
    const header=document.querySelector('[data-header]');
    const position=header && getComputedStyle(header).position;
    stickyOffset=position==='sticky'||position==='fixed' ? header.offsetHeight : 0;
    stage.style.setProperty('--process-sticky-top',stickyOffset+'px');
    trackTop=track.getBoundingClientRect().top+window.scrollY;
    travel=Math.max(1,track.offsetHeight-stage.offsetHeight);
    const rect=canvas.getBoundingClientRect();
    cssWidth=rect.width;cssHeight=rect.height;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(cssWidth*dpr);canvas.height=Math.round(cssHeight*dpr);
    scrollUpdate();
  }
  function interruptJump() {
    cancelAnimationFrame(jumpFrame);
    jumpFrame=0;
  }
  function jump(next) {
    interruptJump();
    const start=window.scrollY;
    const target=trackTop-stickyOffset+travel*clamp(next,0,5)/5;
    const distance=target-start;
    if(reducedMotion.matches || Math.abs(distance)<1) {
      window.scrollTo({top:target,behavior:'instant'});
      return;
    }
    const begin=performance.now();
    const duration=clamp(Math.abs(distance)*.38,350,1100);
    function step(now) {
      const t=clamp((now-begin)/duration);
      window.scrollTo({top:start+distance*(1-(1-t)**3),behavior:'instant'});
      if(t<1)jumpFrame=requestAnimationFrame(step);
      else jumpFrame=0;
    }
    jumpFrame=requestAnimationFrame(step);
  }
  nav.forEach((button,index)=>button.addEventListener('click',()=>jump(index)));
  document.querySelector('.process-rail').addEventListener('keydown',event=>{
    const index = nav.indexOf(document.activeElement);
    if(index<0)return;
    const target = {ArrowLeft:Math.max(0,index-1), ArrowRight:Math.min(5,index+1), Home:0, End:5}[event.key];
    if(target===undefined)return;
    event.preventDefault();nav[target].focus({preventScroll:true});jump(target);
  });
  window.addEventListener('wheel',interruptJump,{passive:true});
  window.addEventListener('touchstart',interruptJump,{passive:true});
  window.addEventListener('scroll',scrollUpdate,{passive:true});
  window.addEventListener('resize',measure,{passive:true});
  new ResizeObserver(measure).observe(document.querySelector('[data-header]'));
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;last=0;if(visible)requestFrame();}).observe(stage);
  document.addEventListener('visibilitychange',()=>{last=0;if(!document.hidden)requestFrame();});
  reducedMotion.addEventListener('change',requestFrame);
  measure();
  if (ctx) requestFrame();
})();
