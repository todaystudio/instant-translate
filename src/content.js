/**
 * Orchestrator: stable selection → translate (with a stale-result guard)
 * → bubble. Every state change bumps requestSeq, so results that arrive
 * late can never overwrite newer ones.
 */
(() => {
  'use strict';

  const ITR = globalThis.__ITR;

  const LOADING_HINT_DELAY_MS = 650;

  let requestSeq = 0;
  let loadingTimer = 0;

  function cancelPending() {
    requestSeq += 1;
    clearTimeout(loadingTimer);
    loadingTimer = 0;
  }

  function handleStableSelection({ text, range }) {
    const id = requestSeq + 1;
    requestSeq = id;
    clearTimeout(loadingTimer);

    loadingTimer = setTimeout(() => {
      loadingTimer = 0;
      if (id === requestSeq) ITR.bubble.showLoading(range);
    }, LOADING_HINT_DELAY_MS);

    (async () => {
      try {
        const translation = await ITR.translator.translate(text);
        if (id !== requestSeq) return;
        clearTimeout(loadingTimer);
        loadingTimer = 0;
        if (translation) {
          ITR.bubble.show(translation, range);
        } else {
          ITR.bubble.hide();
        }
      } catch (error) {
        if (id !== requestSeq) return;
        clearTimeout(loadingTimer);
        loadingTimer = 0;
        ITR.bubble.hide();
        console.warn('[Instant Translate] translation failed:', error?.message || error);
      }
    })();
  }

  function handleClear() {
    cancelPending();
    ITR.bubble.hide();
  }

  ITR.createSelectionWatcher({
    onSelection: handleStableSelection,
    onClear: handleClear,
    onSelectionChanged: handleClear,
    onOutsidePointerDown: handleClear,
  });

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') handleClear();
    },
    true
  );

  // Keep the bubble anchored to its selection while the page scrolls or
  // the window resizes; hide it once the selection leaves the viewport.
  // requestAnimationFrame is the pacing tool, but it pauses in unfocused
  // windows — the timer fallback keeps the follow working there too.
  let followHandle = 0;
  function runFollow() {
    if (!followHandle) return;
    followHandle = 0;
    ITR.bubble.reposition();
  }
  function followAnchor() {
    if (followHandle) return;
    followHandle = requestAnimationFrame(runFollow);
    setTimeout(runFollow, 120);
  }
  window.addEventListener('scroll', followAnchor, { capture: true, passive: true });
  window.addEventListener('resize', followAnchor, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ITR.bubble.hide(true);
  });
})();
