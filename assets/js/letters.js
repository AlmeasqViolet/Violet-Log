(() => {
  const body = document.body;
  const FULL_CACHE_KEY = 'violet:loaded-full-images';
  const loadedFullImages = (() => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(FULL_CACHE_KEY) || '[]');
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  })();
  const isLoadedFull = url => {
    if (!url) return false;
    if (loadedFullImages.has(url)) return true;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(FULL_CACHE_KEY) || '[]');
      if (Array.isArray(parsed) && parsed.includes(url)) {
        parsed.forEach(item => loadedFullImages.add(item));
        return true;
      }
    } catch {}
    return false;
  };
  const markLoadedFull = url => {
    if (!url || loadedFullImages.has(url)) return;
    loadedFullImages.add(url);
    try {
      sessionStorage.setItem(FULL_CACHE_KEY, JSON.stringify(Array.from(loadedFullImages).slice(-80)));
    } catch {}
  };
  // Article headers paint with the 600px cover first. Fetch the original in
  // parallel, but only swap once the 600px cover has loaded and painted.
  const upgradeHeaderCover = img => {
    if (img.dataset.upgrading === "1" || img.dataset.upgraded === "1") return;
    const full = img.dataset.fullSrc;
    if (!full || img.src === full) return;
    if (isLoadedFull(full)) {
      img.src = full;
      img.dataset.upgraded = "1";
      img.removeAttribute("data-full-src");
      return;
    }
    img.dataset.upgrading = "1";

    let previewReady = img.complete;
    let fullReady = false;
    let swapScheduled = false;

    const maybeSwap = () => {
      if (!fullReady || swapScheduled) return;
      swapScheduled = true;
      const swap = () => {
        img.src = full;
        img.dataset.upgraded = "1";
        delete img.dataset.upgrading;
        img.removeAttribute("data-full-src");
      };
      if (!previewReady) {
        // The original is already available. Do not wait for (or paint) the
        // 600px cover first just because it is the initial src.
        requestAnimationFrame(swap);
      } else {
        requestAnimationFrame(() => requestAnimationFrame(swap));
      }
    };

    if (!previewReady) {
      img.addEventListener("load", () => {
        previewReady = true;
        maybeSwap();
      }, { once: true });
      img.addEventListener("error", () => {
        previewReady = true;
        maybeSwap();
      }, { once: true });
    }

    const loader = new Image();
    loader.decoding = "async";
    loader.fetchPriority = "high";
    loader.referrerPolicy = "no-referrer";
    loader.onload = () => {
      markLoadedFull(full);
      fullReady = true;
      maybeSwap();
    };
    loader.onerror = () => {
      delete img.dataset.upgrading;
    };
    loader.src = full;
  };

  for (const img of document.querySelectorAll('#header img[data-full-src]')) {
    upgradeHeaderCover(img);
  }
  const sidebar = document.querySelector('#sidebar .sidebar-wrapper-container.sticky');
  if (sidebar && 'ResizeObserver' in window) {
    // A tall sidebar scrolls until its bottom reaches the viewport inset.
    new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize?.[0]?.blockSize ?? sidebar.offsetHeight;
      sidebar.style.setProperty('--sidebar-height', `${height}px`);
    }).observe(sidebar);
  }
  const randomImageKey = 'violet:random-image-id';
  const randomImageSync = new Set();
  const readRandomImage = () => {
    try { return localStorage.getItem(randomImageKey) || ''; }
    catch { return ''; }
  };
  let randomImageId = readRandomImage();
  let randomImageVersion = 0;
  const syncRandomImage = (id, persist = false, origin = null, loadedSrc = '') => {
    if (!id) return;
    if (id !== randomImageId) randomImageVersion++;
    randomImageId = id;
    if (persist) {
      try { localStorage.setItem(randomImageKey, id); } catch {}
    }
    for (const apply of randomImageSync) apply(id, apply === origin ? loadedSrc : '');
  };
  addEventListener('storage', event => {
    if (event.storageArea === localStorage && event.key === randomImageKey) syncRandomImage(readRandomImage());
  });
  addEventListener('pageshow', event => {
    if (event.persisted) syncRandomImage(readRandomImage());
  });
  for (const widget of document.querySelectorAll('.random-image-widget')) {
    const preview = widget.querySelector('.random-image-preview');
    const button = widget.querySelector('.random-image-draw');
    const status = widget.querySelector('.random-image-status');
    const frame = preview?.closest('.random-image-frame');
    if (!frame) continue;
    const fitImage = image => {
      const fullWidth = Number(image.dataset?.fullWidth) || 0;
      const fullHeight = Number(image.dataset?.fullHeight) || 0;
      if (fullWidth && fullHeight) {
        frame.style.setProperty('--image-ratio', String(fullWidth / fullHeight));
      } else if (image.naturalWidth && image.naturalHeight) {
        frame.style.setProperty('--image-ratio', String(image.naturalWidth / image.naturalHeight));
      }
    };
    preview.addEventListener('load', () => fitImage(preview));
    fitImage(preview);
    const fallbackToFull = () => {
      const full = preview.dataset.full;
      if (full && preview.src !== full) {
        preview.src = full;
        preview.closest('.sidebar-image-link')?.setAttribute('href', full);
      }
    };
    preview.addEventListener('error', fallbackToFull);
    if (preview.complete && preview.naturalWidth === 0) fallbackToFull();
    let entries;
    let prefixes;
    try {
      entries = widget.dataset.items
        .split(';')
        .filter(Boolean)
        .map(item => {
          const [id, p, ext, w, h] = item.split(':');
          return { id, p: Number(p), ext, w: Number(w), h: Number(h) };
        });
      prefixes = JSON.parse(widget.dataset.prefixes);
    } catch { continue; }
    if (!entries.length || !Array.isArray(prefixes)) continue;
    const largeUrl = entry => `https://s1.zerochan.net/${prefixes[entry.p]}.600.${entry.id}.jpg`;
    const fullUrl = entry => `https://static.zerochan.net/${prefixes[entry.p]}.full.${entry.id}.${entry.ext}`;
    const entriesById = new Map(entries.map(entry => [entry.id, entry]));
    const applySelection = (id, loadedSrc) => {
      const entry = entriesById.get(id);
      if (!entry || preview.dataset.id === id) return;
      const full = fullUrl(entry);
      const large = largeUrl(entry);
      preview.dataset.id = id;
      preview.dataset.full = full;
      preview.dataset.fullWidth = String(entry.w || '');
      preview.dataset.fullHeight = String(entry.h || '');
      frame.href = full;
      frame.dataset.pswpFallback = large;
      if (entry.w && entry.h) {
        preview.width = entry.w;
        preview.height = entry.h;
        fitImage(preview);
      } else {
        preview.removeAttribute('width');
        preview.removeAttribute('height');
        frame.style.removeProperty('--image-ratio');
      }
      preview.src = loadedSrc || large;
    };
    randomImageSync.add(applySelection);
    if (entriesById.has(randomImageId)) applySelection(randomImageId);
    else syncRandomImage(preview.dataset.id, true);
    if (!button || !status || entries.length < 2) continue;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    button.hidden = false;
    button.addEventListener('click', () => {
      const choices = entries.filter(entry => entry.id !== preview.dataset.id);
      if (!choices.length) return;
      const next = choices[Math.floor(Math.random() * choices.length)];
      const version = randomImageVersion;
      const candidate = new Image();
      candidate.referrerPolicy = 'no-referrer';
      const candidateSources = [largeUrl(next), fullUrl(next)];
      let candidateSource = 0;
      button.disabled = true;
      const maxTravel = Math.max(12, button.clientWidth - 4);
      const travel = maxTravel * (0.22 + Math.random() * 0.78);
      button.style.setProperty('--draw-travel', `${travel.toFixed(1)}px`);
      button.style.setProperty('--draw-duration', `${(1.25 + Math.random() * 0.65).toFixed(2)}s`);
      const returns = [
        'cubic-bezier(.4,0,.2,1)',
        'cubic-bezier(.55,0,.25,1)',
        'cubic-bezier(.3,0,.12,1)',
        'cubic-bezier(.6,0,.15,1)',
        'cubic-bezier(.25,0,.35,1)'
      ];
      button.style.setProperty('--draw-return', returns[Math.floor(Math.random() * returns.length)]);
      button.classList.add('is-drawing');
      status.textContent = '';
      const finishDraw = message => {
        candidate.remove();
        button.disabled = false;
        button.classList.remove('is-drawing');
        status.textContent = message;
      };
      candidate.onload = async () => {
        try { await candidate.decode?.(); } catch {}
        if (version !== randomImageVersion) return finishDraw('');
        candidate.className = 'random-image-preview random-image-overlay';
        candidate.alt = '';
        candidate.dataset.fullWidth = String(next.w || '');
        candidate.dataset.fullHeight = String(next.h || '');
        fitImage(candidate);
        preview.after(candidate);
        if (!reducedMotion.matches && candidate.animate) {
          const reveal = candidate.animate([
            {clipPath:'inset(100% 0 0)', opacity:0},
            {clipPath:'inset(0 0 0)', opacity:1}
          ], {duration:480, easing:'cubic-bezier(.22,.7,.25,1)', fill:'both'});
          await reveal.finished.catch(() => {});
          reveal.cancel();
        }
        if (version !== randomImageVersion) return finishDraw('');
        syncRandomImage(next.id, true, applySelection, candidate.src);
        finishDraw('New image displayed.');
      };
      candidate.onerror = () => {
        candidateSource += 1;
        if (candidateSource < candidateSources.length) {
          candidate.src = candidateSources[candidateSource];
          return;
        }
        button.disabled = false;
        button.classList.remove('is-drawing');
        status.textContent = 'Could not load the image. Try again.';
      };
      candidate.src = candidateSources[candidateSource];
    });
  }
  const article = document.querySelector('.letters-post ~ #content .article-entry');
  const input = document.querySelector('#nav-search-input');
  const panel = document.querySelector('#nav-search-results');
  const reading = 'letters-reading';
  const focusButton = document.querySelector('#sub-nav .letters-focus');
  const nav = document.querySelector('#header-nav');
  if (nav) {
    const pressTargets = '.main-nav-link-wrap,.nav-icon,.letters-focus,.select-selected,.triangle-badge';
    let pressedNavControl = null;
    const releaseNavPress = () => {
      if (!pressedNavControl) return;
      pressedNavControl.classList.remove('is-pressed');
      pressedNavControl = null;
    };
    nav.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      const control = event.target instanceof Element ? event.target.closest(pressTargets) : null;
      if (!control || !nav.contains(control) || control.disabled) return;
      releaseNavPress();
      pressedNavControl = control;
      control.classList.add('is-pressed');
    });
    addEventListener('pointerup', releaseNavPress, {passive:true,capture:true});
    addEventListener('pointercancel', releaseNavPress, {passive:true,capture:true});
    addEventListener('pointermove', event => {
      if (pressedNavControl && event.buttons === 0) releaseNavPress();
    }, {passive:true});
    addEventListener('scroll', releaseNavPress, {passive:true});
    addEventListener('blur', releaseNavPress);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseNavPress();
    });
  }
  const warmMobileDrawerImages = () => {
    for (const image of document.querySelectorAll('#mobile-nav .random-image-preview')) {
      const needsLoad = image.loading === 'lazy' || (image.complete && image.naturalWidth === 0);
      if (!needsLoad) continue;
      image.loading = 'eager';
      const source = image.getAttribute('src');
      if (source) image.src = source;
    }
  };
  document.querySelector('#main-nav-toggle')?.addEventListener('click', warmMobileDrawerImages);
  const cover = document.querySelector('#header');
  const inCover = () => document.documentElement.dataset.coverStage !== 'content' &&
    cover && cover.getBoundingClientRect().bottom > 0;
  let pivot = Math.max(0, scrollY);
  const headerKey = 'violet:header-collapsed';
  let collapsed;
  let restoring = false;
  let coverMoving = false;
  let syncContentTop;

  function restoreHeader() {
    let hidden = body.classList.contains('header-collapsed');
    try { hidden = sessionStorage.getItem(headerKey) === '1'; } catch {}
    setHeader(hidden);
  }

  function setHeader(hidden) {
    pivot = Math.max(0, scrollY);
    if (!nav || collapsed === hidden) return;
    if (collapsed !== undefined) {
      try { sessionStorage.setItem(headerKey, hidden ? '1' : '0'); } catch {}
    }
    collapsed = hidden;
    body.classList.toggle('header-collapsed', hidden);
    nav.inert = hidden;
    syncContentTop?.();
  }

  if (nav) {
    restoreHeader();
    // History traversal may restore the scroll offset immediately after pageshow.
    addEventListener('pageshow', () => {
      restoring = true;
      restoreHeader();
      requestAnimationFrame(() => {
        pivot = Math.max(0, scrollY);
        restoring = false;
      });
    });
    // At the top there is no scroll event when the reader tries to scroll up.
    const atHiddenTop = () => collapsed && scrollY <= 0 && !coverMoving;
    addEventListener('wheel', event => {
      if (atHiddenTop() && !event.ctrlKey && !event.defaultPrevented &&
          event.deltaY < -Math.abs(event.deltaX)) setHeader(false);
    }, {passive:true});

    let touchStart;
    addEventListener('touchstart', event => {
      touchStart = atHiddenTop() && event.touches.length === 1 ? event.touches[0] : null;
    }, {passive:true});
    addEventListener('touchmove', event => {
      if (!touchStart) return;
      if (!atHiddenTop() || event.touches.length !== 1) {
        touchStart = null;
        return;
      }
      const {clientX, clientY} = event.touches[0];
      // Pulling the page down is the touch equivalent of scrolling up.
      if (clientY - touchStart.clientY > Math.max(10, Math.abs(clientX - touchStart.clientX))) {
        touchStart = null;
        setHeader(false);
      }
    }, {passive:true});

    // Accumulate intentional movement, ignoring touchpad jitter and overscroll.
    addEventListener('scroll', () => {
      const y = Math.max(0, scrollY);
      if (restoring) return;
      // Keep the measured navbar offset stable during the cover-to-content move.
      if (inCover() || coverMoving) { pivot = y; return; }
      if (y === pivot) return;
      if (y === 0 || nav.matches(':focus-within') || (panel && !panel.hidden)) {
        setHeader(false);
      } else if (collapsed) {
        pivot = Math.max(pivot, y);
        if (pivot - y >= 10) setHeader(false);
      } else {
        pivot = Math.min(pivot, y);
        if (y > 80 && y - pivot >= 28) setHeader(true);
      }
    }, {passive:true});
  }

  const seam = document.querySelector('.cover-seam');
  const contentStart = document.querySelector('#content');
  if (seam && cover && contentStart) {
    const root = document.documentElement;
    const footer = document.querySelector('#footer');
    const gateTargets = [cover, seam.parentElement, contentStart, footer].filter(Boolean);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const stageKey = 'violet:cover-stage';
    const GATE_COMMIT = 0.22;
    let stage = 'cover';
    let intent = 0;
    let lastInput = 0;
    let glowTimer;
    let offset = 0;
    let savedContentScroll = 0;
    let gate = null;
    let gateRaf = 0;
    let wheelRaf = 0;
    let wheelSettleTimer = 0;

    function setStage(next) {
      stage = next;
      root.dataset.coverStage = next;
    }
    function lightSeam(strength, whileMoving = false) {
      root.style.setProperty('--gate-nav-height', `${collapsed || !nav ? 0 : nav.offsetHeight}px`);
      seam.style.setProperty('--edge-light', String(strength));
      seam.classList.remove('is-settled', 'is-docking');
      seam.classList.add('is-crossing');
      clearTimeout(glowTimer);
      if (!whileMoving) {
        glowTimer = setTimeout(() => {
          seam.classList.remove('is-crossing');
          seam.style.removeProperty('--edge-light');
        }, 680);
      }
    }
    seam.addEventListener('animationend', () => seam.classList.remove('is-docking'));
    function measure() {
      const height = cover.offsetHeight + seam.parentElement.offsetHeight;
      root.style.setProperty('--gate-cover-height', `${height}px`);
      return height;
    }
    function showContent(show) {
      contentStart.inert = !show;
      if (footer) footer.inert = !show;
    }
    function readStage() {
      try { return sessionStorage.getItem(stageKey) === 'content' ? 'content' : 'cover'; }
      catch { return stage; }
    }
    function measureLanding() {
      const navHeight = collapsed || !nav ? 0 : nav.offsetHeight;
      offset = navHeight + (innerWidth <= 767 ? 16 : 24);
      root.style.setProperty('--gate-offset', `${offset}px`);
      root.style.setProperty('--gate-nav-height', `${navHeight}px`);
    }
    let alignmentTimer;
    function finishAlignment() {
      clearTimeout(alignmentTimer);
      alignmentTimer = undefined;
      root.classList.remove('gate-aligning');
      refreshContentAnimations();
    }
    cover.addEventListener('transitionend', event => {
      if (event.target === cover && event.propertyName === 'margin-top') finishAlignment();
    });
    syncContentTop = () => {
      if (stage !== 'content' || coverMoving || scrollY > 1) return;
      const previousOffset = offset;
      if (!reducedMotion.matches) root.classList.add('gate-aligning');
      measureLanding();
      if (offset === previousOffset) {
        if (alignmentTimer === undefined) root.classList.remove('gate-aligning');
        return;
      }
      clearTimeout(alignmentTimer);
      if (reducedMotion.matches) refreshContentAnimations();
      else alignmentTimer = setTimeout(finishAlignment, 350);
    };
    addEventListener('scroll', syncContentTop, {passive:true});
    function refreshContentAnimations() {
      requestAnimationFrame(() => window.AOS?.refresh?.());
    }
    function restoreStage(next) {
      if (next === 'content') measureLanding();
      setStage(next);
      measure();
      showContent(next === 'content');
      if (next === 'content') refreshContentAnimations();
    }
    restoreStage(readStage());
    addEventListener('pageshow', event => {
      if (!event.persisted || coverMoving) return;
      const next = readStage();
      if (next === stage) return;
      restoreStage(next);
      scrollTo({top:0, behavior:'instant'});
      pivot = 0;
    });
    const gateResize = new ResizeObserver(measure);
    gateResize.observe(cover);
    gateResize.observe(seam.parentElement);

    function clampGate(value) {
      return Math.min(1, Math.max(0, value));
    }

    function beginGate(down, onArrival) {
      if (coverMoving) return null;
      if (down ? stage !== 'cover' : stage !== 'content') return null;
      coverMoving = true;
      intent = 0;
      root.classList.remove('gate-settling', 'gate-settling-end');
      root.dataset.coverDirection = down ? 'down' : 'up';
      root.style.setProperty('--gate-nav-height', `${collapsed || !nav ? 0 : nav.offsetHeight}px`);
      if (down) measureLanding();
      const boundary = Math.max(0, measure() - offset);
      const contentScroll = down ? 0 : Math.max(0, scrollY);
      if (!down) savedContentScroll = contentScroll;
      const resumeAt = down && !onArrival ? savedContentScroll : 0;
      const origin = down ? 0 : boundary + contentScroll;
      const destination = down ? boundary + resumeAt : 0;
      setStage('moving');
      scrollTo({ top: 0, behavior: 'instant' });
      seam.classList.remove('is-settled', 'is-docking');
      seam.classList.add('is-crossing');
      clearTimeout(glowTimer);
      seam.style.removeProperty('--edge-travel');
      gate = {
        down,
        onArrival,
        boundary,
        origin,
        destination,
        contentScroll,
        resumeAt,
        progress: 0,
        targetProgress: 0,
        velocity: 0,
        lastInputTime: performance.now(),
        dragging: true,
      };
      setGateProgress(0);
      return gate;
    }

    function setGateProgress(progress) {
      if (!gate) return;
      const next = clampGate(progress);
      gate.progress = next;
      const offsetY = gate.origin + (gate.destination - gate.origin) * next;
      for (const target of gateTargets) {
        target.style.transform = `translate3d(0, ${-offsetY}px, 0)`;
      }
      seam.style.setProperty('--edge-travel', String(next));
      seam.style.setProperty('--edge-light', String(0.08 + 0.92 * next));
    }

    function startWheelSmoothing() {
      if (wheelRaf) return;
      const state = gate;
      let last = performance.now();
      function advance(now) {
        if (!state?.dragging || gate !== state) {
          wheelRaf = 0;
          return;
        }
        const elapsed = Math.min(32, Math.max(1, now - last));
        last = now;
        const remaining = state.targetProgress - state.progress;
        if (Math.abs(remaining) < 0.0015) {
          setGateProgress(state.targetProgress);
          wheelRaf = 0;
          return;
        }
        const factor = 1 - Math.exp(-elapsed / 58);
        setGateProgress(state.progress + remaining * factor);
        wheelRaf = requestAnimationFrame(advance);
      }
      wheelRaf = requestAnimationFrame(advance);
    }

    function moveGate(delta, smooth = false) {
      if (!gate?.dragging) return;
      const previous = smooth ? gate.targetProgress : gate.progress;
      const next = clampGate(previous + delta);
      const now = performance.now();
      const elapsed = Math.max(8, now - gate.lastInputTime);
      gate.velocity = (next - previous) / elapsed;
      gate.lastInputTime = now;
      gate.targetProgress = next;
      if (smooth) startWheelSmoothing();
      else setGateProgress(next);
    }

    function arriveGate(commit) {
      if (!gate) return;
      cancelAnimationFrame(gateRaf);
      cancelAnimationFrame(wheelRaf);
      wheelRaf = 0;
      const state = gate;
      gate = null;
      clearTimeout(glowTimer);
      clearTimeout(wheelSettleTimer);
      seam.classList.add('is-settled');
      seam.classList.remove('is-crossing');
      seam.style.removeProperty('--edge-light');
      seam.style.removeProperty('--edge-travel');
      const next = state.down
        ? (commit ? 'content' : 'cover')
        : (commit ? 'cover' : 'content');
      const settlingContent = next === 'content';
      root.classList.toggle('gate-settling', settlingContent);
      if (state.down && commit && state.resumeAt === 0 && !reducedMotion.matches && !state.onArrival) {
        seam.classList.add('is-docking');
      }
      for (const target of gateTargets) target.style.removeProperty('transform');
      setStage(next);
      try { sessionStorage.setItem(stageKey, stage); } catch {}
      delete root.dataset.coverDirection;
      showContent(next === 'content');
      scrollTo({
        top: state.down
          ? (commit ? state.resumeAt : 0)
          : (commit ? 0 : state.contentScroll),
        behavior: 'instant',
      });
      pivot = Math.max(0, scrollY);
      coverMoving = false;
      if (state.down && commit) state.onArrival?.();
      if (settlingContent) {
        requestAnimationFrame(() => {
          window.AOS?.refresh?.();
          root.classList.add('gate-settling-end');
          root.classList.remove('gate-settling');
          requestAnimationFrame(() => root.classList.remove('gate-settling-end'));
        });
      } else if (state.down && commit) {
        refreshContentAnimations();
      }
    }

    function settleGate(commit) {
      if (!gate?.dragging) return;
      const state = gate;
      state.dragging = false;
      cancelAnimationFrame(wheelRaf);
      wheelRaf = 0;
      clearTimeout(wheelSettleTimer);
      const target = commit ? 1 : 0;
      if (reducedMotion.matches) {
        setGateProgress(target);
        arriveGate(commit);
        return;
      }
      // Carry only the component of release velocity that agrees with the
      // chosen target; opposing velocity would move away before reversing.
      let velocity = Math.max(-0.012, Math.min(0.012, state.velocity));
      if (target > state.progress && velocity < 0) velocity = 0;
      if (target < state.progress && velocity > 0) velocity = 0;
      let previous = performance.now();
      const stiffness = 0.00042;
      const damping = 0.041;
      cancelAnimationFrame(gateRaf);
      function advance(now) {
        if (gate !== state) return;
        const elapsed = Math.min(32, Math.max(1, now - previous));
        previous = now;
        velocity += (stiffness * (target - state.progress) - damping * velocity) * elapsed;
        let next = state.progress + velocity * elapsed;
        if (next >= 1) {
          next = 1;
          if (velocity > 0) velocity = 0;
        } else if (next <= 0) {
          next = 0;
          if (velocity < 0) velocity = 0;
        }
        setGateProgress(next);
        if (Math.abs(target - next) < 0.0007 && Math.abs(velocity) < 0.000012) {
          setGateProgress(target);
          arriveGate(commit);
        } else {
          gateRaf = requestAnimationFrame(advance);
        }
      }
      gateRaf = requestAnimationFrame(advance);
    }

    function switchStage(down, onArrival) {
      if (!beginGate(down, onArrival)) return;
      settleGate(true);
    }

    document.querySelector('.nav-wordmark')?.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      switchStage(stage === 'cover');
    });

    function canSwitch(down) {
      return down ? stage === 'cover' : stage === 'content' && scrollY <= 1;
    }
    function pushBoundary(down, amount) {
      if (coverMoving || !canSwitch(down)) return;
      const now = performance.now();
      if (now - lastInput > 700) intent = 0;
      lastInput = now;
      intent += Math.min(48, amount);
      if (intent >= 120) switchStage(down);
      else lightSeam(.24 + .72 * intent / 120);
    }
    function isLocalScroll(target) {
      for (let node = target; node instanceof Element && node !== body; node = node.parentElement) {
        if (node.matches('input, select, textarea, [contenteditable], #header-nav, #mobile-nav')) return true;
        if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return true;
      }
      return body.classList.contains('mobile-nav-on');
    }
    function scheduleWheelSettle() {
      clearTimeout(wheelSettleTimer);
      wheelSettleTimer = setTimeout(() => {
        if (gate?.dragging) settleGate(gate.targetProgress >= GATE_COMMIT);
      }, 150);
    }
    addEventListener('wheel', event => {
      if (event.defaultPrevented || event.ctrlKey || event.shiftKey ||
          Math.abs(event.deltaY) <= Math.abs(event.deltaX) || isLocalScroll(event.target)) return;
      const down = event.deltaY > 0;
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
      const amount = Math.abs(event.deltaY) * units;
      if (gate?.dragging) {
        if (event.cancelable) event.preventDefault();
        moveGate((down === gate.down ? 1 : -1) * amount / gate.boundary, true);
        scheduleWheelSettle();
        return;
      }
      if (coverMoving || !canSwitch(down)) return;
      if (event.cancelable) event.preventDefault();
      const state = beginGate(down);
      if (!state) return;
      moveGate(amount / state.boundary, true);
      scheduleWheelSettle();
    }, {passive:false});

    let touch = null;
    addEventListener('touchstart', event => {
      const canGate = stage === 'cover' || (stage === 'content' && scrollY <= 1);
      if (coverMoving || !canGate || event.touches.length !== 1 || isLocalScroll(event.target)) {
        touch = null;
        return;
      }
      const point = event.touches[0];
      touch = { startX: point.clientX, startY: point.clientY, gate: null, sign: 0 };
    }, {passive:true});
    addEventListener('touchcancel', () => {
      if (touch?.gate && gate === touch.gate) settleGate(false);
      touch = null;
    }, {passive:true});
    addEventListener('touchmove', event => {
      if (!touch || event.touches.length !== 1) return;
      const point = event.touches[0];
      const dy = touch.startY - point.clientY;
      const dx = point.clientX - touch.startX;
      if (!touch.gate) {
        if (Math.max(Math.abs(dy), Math.abs(dx)) < 6) return;
        if (Math.abs(dy) <= Math.abs(dx)) {
          touch = null;
          return;
        }
        const down = dy > 0;
        const allowed = down ? stage === 'cover' : stage === 'content' && scrollY <= 1;
        if (!allowed) {
          touch = null;
          return;
        }
        const state = beginGate(down);
        if (!state) {
          touch = null;
          return;
        }
        touch.gate = state;
        touch.sign = down ? 1 : -1;
      }
      moveGate(touch.sign * dy / touch.gate.boundary - touch.gate.progress);
      if (event.cancelable) event.preventDefault();
    }, {passive:false});
    addEventListener('touchend', event => {
      if (!touch || event.touches.length) {
        touch = null;
        return;
      }
      const state = touch.gate;
      touch = null;
      if (!state || gate !== state) return;
      const now = performance.now();
      const velocity = now - state.lastInputTime < 160 ? state.velocity : 0;
      const phone = innerWidth <= 767;
      const commitThreshold = phone ? 0.08 : GATE_COMMIT;
      const cancelVelocity = phone ? -0.0005 : -0.001;
      const flickVelocity = phone ? 0.0004 : 0.001;
      const commit = velocity < cancelVelocity
        ? false
        : state.progress >= commitThreshold || velocity > flickVelocity;
      settleGate(commit);
    }, {passive:true});
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
          isLocalScroll(event.target) || event.target.closest?.('a, button, summary, [role="button"]')) return;
      const down = ['ArrowDown', 'PageDown', 'End'].includes(event.key) || (event.key === ' ' && !event.shiftKey);
      const up = ['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey);
      if (!(down || up) || (!coverMoving && !canSwitch(down))) return;
      event.preventDefault();
      if (!event.repeat) pushBoundary(down, 48);
    });

    function followFragment(onLoad = false) {
      if (!location.hash || (stage !== 'cover' && !onLoad)) return;
      let target;
      try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { return; }
      if (target && (contentStart.contains(target) || footer?.contains(target))) {
        const jump = () => target.scrollIntoView({behavior:'instant'});
        if (stage === 'content') requestAnimationFrame(jump);
        else switchStage(true, jump);
      }
    }
    addEventListener('hashchange', () => followFragment());
    followFragment(true);
  }

  let resetProgress;
  if (article) {
    const meter = document.createElement('div');
    meter.className = 'letters-progress';
    meter.setAttribute('aria-hidden', 'true');
    body.append(meter);
    let previous;
    let anchor;
    let frame = 0;
    function update() {
      frame = 0;
      const {top, height} = article.getBoundingClientRect();
      const y = Math.max(0, scrollY);
      const start = Math.max(0, y + top - 64);
      const end = Math.max(start + 1, y + top + height - innerHeight);
      // Keep the last reading position fixed across reflows. Interpolate on
      // either side of that anchor so retracing a scroll returns the same value.
      if (!previous || Math.abs(previous.start - start) > .5 || Math.abs(previous.end - end) > .5) {
        anchor = previous && previous.y > start && previous.y < end && previous.progress > 0 && previous.progress < 1
          ? previous : null;
      }
      let progress = (y - start) / (end - start);
      if (anchor) {
        progress = y <= anchor.y
          ? anchor.progress * (y - start) / (anchor.y - start)
          : anchor.progress + (1 - anchor.progress) * (y - anchor.y) / (end - anchor.y);
      }
      progress = Math.max(0, Math.min(1, progress));
      previous = {y, start, end, progress};
      meter.style.transform = `scaleX(${progress})`;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    addEventListener('scroll', schedule, {passive:true});
    addEventListener('resize', schedule);
    addEventListener('pageshow', schedule);
    new ResizeObserver(schedule).observe(article);
    schedule();
    resetProgress = () => {
      previous = undefined;
      schedule();
    };
  }

  if (focusButton) {
    const content = article || document.querySelector('#main .article-entry, #main .archives-outer-wrap') || document.querySelector('#main');
    const focusKey = 'violet:focus';
    function updateFocusButton(active) {
      focusButton.setAttribute('aria-label', active ? 'Exit focus' : 'Focus mode');
      focusButton.setAttribute('aria-pressed', String(active));
    }
    function restoreFocus() {
      let active = body.classList.contains(reading);
      try { active = sessionStorage.getItem(focusKey) === '1'; } catch {}
      if (active !== body.classList.contains(reading)) {
        body.classList.toggle(reading, active);
        resetProgress?.();
      }
      updateFocusButton(active);
    }
    restoreFocus();
    addEventListener('pageshow', restoreFocus);
    focusButton.hidden = false;
    let focusMotion;
    let focusIconMotion;
    focusButton.onclick = event => {
      if (event.detail > 0) focusButton.blur();
      const anchor = Array.from(content?.children || []).find(node => node.getBoundingClientRect().bottom > 64);
      const top = anchor?.getBoundingClientRect().top;
      const active = body.classList.toggle(reading);
      try { sessionStorage.setItem(focusKey, active ? '1' : '0'); } catch {}
      updateFocusButton(active);
      if (anchor && top < innerHeight) scrollBy({top:anchor.getBoundingClientRect().top-top,behavior:'instant'});
      focusMotion?.cancel();
      focusIconMotion?.cancel();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        focusMotion = content?.animate?.(
          [{opacity:.78, translate:`0 ${active ? 6 : -5}px`}, {opacity:1, translate:'0 0'}],
          {duration:280, easing:'cubic-bezier(.22,.61,.36,1)'}
        );
        focusIconMotion = focusButton.querySelector('svg')?.animate?.(
          [{scale:'1'}, {scale:active ? '1.12' : '.92', offset:.4}, {scale:'1'}],
          {duration:230, easing:'ease-out'}
        );
      }
      resetProgress?.();
    };
  }

  document.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.defaultPrevented) return;
    const editing = event.target.isContentEditable || event.target.matches('input, textarea, select');
    if (event.key === 'Escape' && body.classList.contains(reading) && !editing) {
      event.preventDefault();
      focusButton.click();
      return;
    }
    if (event.key === 'Escape' && collapsed && !editing) setHeader(false);
    if (!input || editing) return;
    const mod = event.ctrlKey || event.metaKey;
    if ((mod && event.key.toLowerCase() === 'k') || (!mod && event.key === '/')) {
      event.preventDefault();
      setHeader(false);
      input.focus();
      input.select();
    }
  }, true);

  if (!input || !panel) return;
  const clear = () => panel.querySelector('.letters-selected')?.classList.remove('letters-selected');
  input.addEventListener('input', clear);
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {clear();panel.hidden = true;input.blur();return;}
    if (panel.hidden) return;
    const hits = [...panel.querySelectorAll('a.nav-search-hit')];
    const i = hits.findIndex(a => a.classList.contains('letters-selected'));
    if (event.key === 'Enter' && i >= 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      hits[i].click();
    } else if (hits.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      clear();
      const next = event.key === 'ArrowDown' ? i+1 : (i<=0 ? hits.length-1 : i-1);
      hits[next % hits.length].classList.add('letters-selected');
      hits[next % hits.length].scrollIntoView({block:'nearest'});
    }
  }, true);
})();
