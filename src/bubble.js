/**
 * The floating translation bubble. A single reusable host element with a
 * closed shadow root, styled through a constructable stylesheet so page CSS
 * (and page CSP) cannot affect it. All dynamic positioning goes through
 * CSSOM writes (el.style.x), never through setAttribute('style').
 */
(() => {
  'use strict';

  const scope = typeof globalThis !== 'undefined' ? globalThis : self;
  const ITR = (scope.__ITR = scope.__ITR || {});

  const VIEWPORT_MARGIN = 8;
  const SELECTION_GAP = 10;
  const HIDING_MS = 130;

  const BUBBLE_CSS = `
:host {
  all: initial;
  position: fixed;
  left: 0;
  top: 0;
  display: block;
  z-index: 2147483647;
}

.bubble {
  box-sizing: border-box;
  display: block;
  width: max-content;
  max-width: min(400px, calc(100vw - 24px));
  max-height: min(340px, 48vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 8px 14px 9px;
  border-radius: 14px;
  border: 0.5px solid rgba(0, 0, 0, 0.1);
  background: rgba(250, 250, 252, 0.86);
  -webkit-backdrop-filter: blur(28px) saturate(180%);
  backdrop-filter: blur(28px) saturate(180%);
  color: #1d1d20;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
  font-size: 13.5px;
  line-height: 1.5;
  letter-spacing: -0.005em;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  text-wrap: pretty;
  user-select: text;
  -webkit-user-select: text;
  cursor: default;
  box-shadow:
    0 2px 6px rgba(32, 32, 38, 0.08),
    0 12px 28px rgba(32, 32, 38, 0.14);
  opacity: 0;
  transform: translateY(4px) scale(0.985);
  transform-origin: center top;
  transition:
    opacity 170ms cubic-bezier(0.2, 0.8, 0.2, 1),
    transform 190ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.bubble[data-origin="above"] {
  transform-origin: center bottom;
  transform: translateY(-4px) scale(0.985);
}

.bubble.is-visible {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.bubble.is-hiding {
  opacity: 0;
  transform: translateY(2px) scale(0.99);
  transition-duration: 110ms;
}

.shimmer {
  display: none;
}

.bubble.is-loading .text {
  display: none;
}

.bubble.is-loading .shimmer {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 3px 0 2px;
}

.shimmer i {
  display: block;
  height: 11px;
  border-radius: 5.5px;
  background: linear-gradient(
    90deg,
    rgba(0, 0, 0, 0.06) 25%,
    rgba(0, 0, 0, 0.12) 37%,
    rgba(0, 0, 0, 0.06) 63%
  );
  background-size: 400% 100%;
  animation: itr-shimmer 1.4s ease infinite;
}

.shimmer i:first-child {
  width: 176px;
}

.shimmer i:last-child {
  width: 112px;
  animation-delay: 0.12s;
}

@keyframes itr-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

@media (prefers-color-scheme: dark) {
  .bubble {
    border-color: rgba(255, 255, 255, 0.12);
    background: rgba(32, 32, 36, 0.86);
    color: rgba(240, 240, 244, 0.97);
    box-shadow:
      0 2px 6px rgba(0, 0, 0, 0.28),
      0 12px 28px rgba(0, 0, 0, 0.42);
  }

  .shimmer i {
    background: linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.08) 25%,
      rgba(255, 255, 255, 0.16) 37%,
      rgba(255, 255, 255, 0.08) 63%
    );
    background-size: 400% 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bubble {
    transition: none;
  }

  .shimmer i {
    animation: none;
  }
}
`;

  function createBubble() {
    let host = null;
    let shadowRoot = null;
    let bubbleEl = null;
    let textEl = null;
    let anchorRange = null;
    let hideTimer = 0;

    function ensureDom() {
      if (host) return;

      host = document.createElement('itr-bubble');
      host.style.visibility = 'hidden';
      shadowRoot = host.attachShadow({ mode: 'closed' });

      bubbleEl = document.createElement('div');
      bubbleEl.className = 'bubble';
      textEl = document.createElement('span');
      textEl.className = 'text';
      const shimmer = document.createElement('span');
      shimmer.className = 'shimmer';
      shimmer.appendChild(document.createElement('i'));
      shimmer.appendChild(document.createElement('i'));
      bubbleEl.appendChild(textEl);
      bubbleEl.appendChild(shimmer);
      shadowRoot.appendChild(bubbleEl);

      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(BUBBLE_CSS);
        shadowRoot.adoptedStyleSheets = [sheet];
      } catch {
        // Fallback for exotic environments; constructable sheets are the CSP-safe path.
        const style = document.createElement('style');
        style.textContent = BUBBLE_CSS;
        shadowRoot.appendChild(style);
      }

      (document.documentElement || document.body).appendChild(host);
    }

    function setPlacement(origin) {
      if (origin === 'above') {
        bubbleEl.dataset.origin = 'above';
      } else {
        delete bubbleEl.dataset.origin;
      }
    }

    function place(anchorRect) {
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const box = bubbleEl.getBoundingClientRect();
      const width = box.width;
      const height = box.height;

      let left = anchorRect.left + anchorRect.width / 2 - width / 2;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, viewportWidth - width - VIEWPORT_MARGIN));

      let top;
      if (anchorRect.bottom + SELECTION_GAP + height <= viewportHeight - VIEWPORT_MARGIN) {
        top = anchorRect.bottom + SELECTION_GAP;
        setPlacement('below');
      } else if (anchorRect.top - SELECTION_GAP - height >= VIEWPORT_MARGIN) {
        top = anchorRect.top - SELECTION_GAP - height;
        setPlacement('above');
      } else {
        // Very tall bubble in a short viewport: clamp to whichever side has more room.
        top = Math.max(
          VIEWPORT_MARGIN,
          Math.min(anchorRect.bottom + SELECTION_GAP, viewportHeight - height - VIEWPORT_MARGIN)
        );
        setPlacement(anchorRect.top < viewportHeight / 2 ? 'below' : 'above');
      }

      host.style.left = `${Math.round(left)}px`;
      host.style.top = `${Math.round(top)}px`;
    }

    function reveal(range) {
      clearTimeout(hideTimer);
      anchorRange = range;
      host.style.visibility = 'visible';
      place(range.getBoundingClientRect());
      bubbleEl.classList.remove('is-hiding');
      // Next-frame class toggle so the entry transition replays after a hide.
      requestAnimationFrame(() => {
        if (host.style.visibility === 'visible') {
          bubbleEl.classList.add('is-visible');
        }
      });
    }

    function finalizeHide() {
      if (!host) return;
      bubbleEl.classList.remove('is-visible', 'is-hiding', 'is-loading');
      host.style.visibility = 'hidden';
    }

    function show(translation, range) {
      ensureDom();
      bubbleEl.classList.remove('is-loading');
      textEl.textContent = translation;
      reveal(range);
    }

    function showLoading(range) {
      ensureDom();
      textEl.textContent = '';
      bubbleEl.classList.add('is-loading');
      reveal(range);
    }

    function hide(immediate = false) {
      if (!host || host.style.visibility === 'hidden') {
        if (host) finalizeHide();
        return;
      }
      clearTimeout(hideTimer);
      anchorRange = null;
      if (immediate || !bubbleEl.classList.contains('is-visible')) {
        finalizeHide();
        return;
      }
      bubbleEl.classList.remove('is-visible');
      bubbleEl.classList.add('is-hiding');
      hideTimer = setTimeout(finalizeHide, HIDING_MS);
    }

    function isDetachedRect(rect) {
      return rect.top === 0 && rect.left === 0 && rect.width === 0 && rect.height === 0;
    }

    function isOffscreen(rect) {
      return (
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      );
    }

    /** Keeps the bubble anchored to its selection while the page scrolls. */
    function reposition() {
      if (!host || host.style.visibility === 'hidden' || !anchorRange) return;
      const rect = anchorRange.getBoundingClientRect();
      if (isDetachedRect(rect) || isOffscreen(rect)) {
        hide(true);
        return;
      }
      place(rect);
    }

    /** True when the node lives inside our bubble (crossing the shadow boundary). */
    function isNodeInside(node) {
      if (!host || !node) return false;
      let current = node;
      while (current) {
        if (current === host || current === shadowRoot) return true;
        current = current.parentNode || (current instanceof ShadowRoot ? current.host : undefined);
      }
      return false;
    }

    return { show, showLoading, hide, reposition, isNodeInside };
  }

  ITR.bubble = createBubble();
})();
