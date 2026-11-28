(() => {
  'use strict';

  const clamp = t => Math.max(0, Math.min(1, t));
  const mix = (a, b, t) => a + (b - a) * t;
  const tau = Math.PI * 2;
  function ease(value, start, end) {
    const t = clamp((value - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  // x, y, height, roll, camera angle (front, back, side), orbit phase, feed order.
  const beans = [
    [.50, .48, .52,  .44, 0, -.9,  .68],
    [.18, .70, .19, -.96, 1, 2.8,  .57],
    [.83, .25, .17, 1.02, 2, -.4,  .63],
    [.28, .24, .11, 1.15, 0, -2.2, .52],
    [.81, .69, .12, -.64, 0, 1.1,  .65],
    [.11, .43, .07,  .41, 2, 2.1,  .55],
    [.61, .12, .065, -.8, 1, -1.6, .60]
  ];

  // All paths, angles and release times are seeded once. The playhead is the
  // only clock, including when dragging backwards through a shower of grounds.
  function makeParticles() {
    let seed = 14829;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    return Array.from({length: 740}, (_, index) => {
      const release = .51 + .354 * (index + random()) / 740;
      const depth = random();
      return {
        release, life: .11 + random() * .095 * (1 - ease(release, .73, .864)),
        spread: (random() * 2 - 1) * (.05 + .09 * random()),
        source: (random() - .5) * .09, sway: (random() - .5) * .12,
        depth, size: .0029 + Math.pow(random(), 2.6) * .018,
        phase: random() * tau, turn: (random() - .5) * 8,
        sample: Math.floor(random() * 16)
      };
    });
  }
  const particles = makeParticles();

  function create(canvas, assetBase, invalidate = () => {}) {
    const context = canvas.getContext('2d');
    const root = new URL(String(assetBase), document.baseURI);
    const files = {
      raw: 'process-green.webp', roast: 'process-roasted.webp',
      angles: 'grind/bean-angles.webp', ring: 'grind/outer-burr.webp',
      cone: 'grind/inner-burr.webp', grounds: 'grind/grounds.webp'
    };
    const images = {};
    for (const [key, path] of Object.entries(files)) {
      const image = new Image();
      image.onload = () => {
        images[key] = image;
        invalidate();
      };
      image.src = new URL(path, root).href;
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(bounds.width * density);
      const height = Math.round(bounds.height * density);
      if (width && height && (canvas.width !== width || canvas.height !== height)) {
        canvas.width = width;
        canvas.height = height;
      }
    }

    function drawBean(variant, roast, width, height) {
      function drawFace(state) {
        if (variant && images.angles) {
          const column = 2 * (variant - 1) + state;
          context.drawImage(images.angles, column * 160, 0, 160, 256,
            -width / 2, -height / 2, width, height);
        } else {
          const image = state ? (images.roast || images.raw) : (images.raw || images.roast);
          if (image) context.drawImage(image, -width / 2, -height / 2, width, height);
        }
      }
      if (roast < 1) drawFace(0);
      if (roast > 0) {
        context.globalAlpha *= roast;
        drawFace(1);
      }
    }

    function poseBeans(p, centerY) {
      const gather = ease(p, .17, .50);
      const roast = ease(p, .018, .31);
      const poses = beans.flatMap(([beginX, beginY, initialSize, roll, view, phase, end], i) => {
        if (p >= end + .019) return [];
        const plunge = ease(p, end - .165, end + .016);
        const angle = phase + 6.2 * (p - .10) + 6.1 * plunge;
        const orbit = .265 * (1 - .67 * plunge);
        const orbitX = .5 + orbit * Math.cos(angle);
        const orbitY = .27 + (.058 + .012 * i) * Math.sin(angle);
        const x = mix(beginX + .029 * Math.sin(p * 8 + i) * ease(p, 0, .17), orbitX, gather);
        const y = mix(mix(beginY, orbitY, gather), centerY - .022, plunge);
        const z = Math.sin(angle);
        const size = mix(initialSize * (1 + .06 * roast), .075 + .027 * z, gather)
          * (1 - .48 * plunge);
        return [{x, y, z: mix(initialSize, z, gather), size, view, roast,
          roll: roll + .6 * roast + gather * (2 * Math.sin(angle) + 3 * plunge),
          aspect: (view ? .625 : .74) * (1 - .22 * gather * (1 - Math.cos(angle)) / 2),
          opacity: 1 - ease(p, end - .005, end + .019),
          behindCutter: p > .46 && z < 0}];
      });
      return poses.sort((a,b) => a.z - b.z);
    }

    function drawBeans(poses, behindCutter) {
      for (const b of poses) {
        if (b.behindCutter !== behindCutter) continue;
        context.save();
        context.translate(b.x, b.y);
        context.rotate(b.roll);
        context.globalAlpha = b.opacity;
        drawBean(b.view, b.roast, b.size * b.aspect, b.size);
        context.restore();
      }
    }

    // The near wall of the annular burr occludes the cone and the descending
    // beans. Its rim follows the actual inner ellipse in the photograph.
    function drawRing(x, y, width, frontOnly) {
      const image = images.ring;
      if (!image) return;
      const height = width * image.height / image.width;
      context.save();
      context.translate(x - width/2, y - height/2);
      context.scale(width, height);
      if (frontOnly) {
        context.beginPath();
        context.moveTo(-.01, .48);
        context.lineTo(.17, .48);
        context.bezierCurveTo(.18, .62, .32, .79, .49, .795);
        context.bezierCurveTo(.68, .80, .81, .65, .83, .48);
        context.lineTo(1.01, .48);
        context.lineTo(1.01, 1.01);
        context.lineTo(-.01, 1.01);
        context.closePath();
        context.clip();
      }
      context.drawImage(image, 0, 0, 1, 1);
      context.restore();
    }

    function drawCone(p, y, ringWidth) {
      if (!images.cone) return;
      const seating = ease(p, .36, .60);
      const size = ringWidth * .61;
      const center = y - ringWidth * mix(.94, .105, seating);
      const turns = ease(p, .38, .85) * 9;
      const frame = Math.floor(turns * 24) % 24;
      context.drawImage(images.cone, (frame % 6) * 288, Math.floor(frame/6) * 288,
        288, 288, .5 - size / 2, center - size / 2, size, size);
    }

    function drawGrounds(p, camera, position, size, basketOffset) {
      if (!images.grounds || p < .51) return;
      // As the basket enters, its on-screen mouth becomes the physical end
      // of every flight path, including while both camera and basket move.
      const handoff = ease(p, .76, .806);
      const basketY = mix(1.49 + camera, .521 + basketOffset, handoff);
      const outlet = position + .19 * size;
      for (const g of particles) {
        const t = (p - g.release) / g.life;
        if (t < 0 || t >= 1) continue;
        const flight = .27 * t + .73 * t * t;
        const landing = basketY + (g.depth - .5) * .04;
        const y = mix(outlet + camera, landing, flight);
        if (y < -.02 || y > 1.03) continue;
        const x = .5 + mix(g.source, g.spread, flight)
          + g.sway * Math.sin(t * Math.PI) + .011 * Math.sin(g.phase + t * 4) * t;
        const width = g.size * (.77 + g.depth * .55) * (1 - .26 * t);
        context.save();
        context.translate(x, y);
        context.rotate(g.phase + t * g.turn);
        context.globalAlpha = ease(t,0,.045) * (1 - ease(t,.97,1))
          * (1 - ease(y,landing-.011,landing));
        context.drawImage(images.grounds, (g.sample%4)*80, Math.floor(g.sample/4)*80,
          80, 80, -width/2, -width/2, width, width);
        context.restore();
      }
    }

    function draw(progress, basketOffset = 0) {
      if (!context) return false;
      const p = clamp(progress);
      context.setTransform(1,0,0,1,0,0);
      context.clearRect(0,0,canvas.width,canvas.height);
      const square = Math.min(canvas.width, canvas.height);
      context.setTransform(square,0,0,square,(canvas.width-square)/2,(canvas.height-square)/2);
      const camera = -.99 * ease(p, .735, .917);
      const reveal = ease(p,.205,.45);
      // A camera descent follows material from the cutter to the basket.
      const y = mix(1.89, .59, reveal);
      const width = mix(.29,.60,reveal);
      drawGrounds(p,camera,y,width,basketOffset);
      const beanPoses = poseBeans(p, y + camera);
      drawRing(.5, y + camera, width, false);
      drawBeans(beanPoses, true);
      drawCone(p, y + camera, width);
      drawBeans(beanPoses, false);
      drawRing(.5, y + camera, width, true);
      return Boolean(images.raw && images.roast && images.angles);
    }
    return {draw, resize};
  }

  window.FormaBeans = {create};
})();
