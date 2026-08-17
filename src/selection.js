/**
 * Selection monitoring. Fires onSelection once a selection has been stable
 * for ~800 ms after mouse-up (or keyboard selection), postponing while the
 * user keeps moving the mouse, and reports clears/changes separately so the
 * orchestrator can drop stale results.
 */
(() => {
  'use strict';

  const scope = typeof globalThis !== 'undefined' ? globalThis : self;
  const ITR = (scope.__ITR = scope.__ITR || {});

  const STABLE_DELAY_MS = 800;
  const MOUSE_DRIFT_RESET_PX = 5;
  const CHANGE_DEBOUNCE_MS = 150;

  const KEYBOARD_SELECTION_KEYS = new Set([
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'PageUp',
    'PageDown',
  ]);

  function isTranslatableText(text) {
    if (text.length < 2 || text.length > ITR.translator.MAX_TEXT_LENGTH) return false;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    if (latin < 2) return false;
    const cyrillic = (text.match(/[\u0400-\u04FF]/g) || []).length;
    return latin > cyrillic;
  }

  function normalizeSelectionText(raw) {
    return raw
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function createSelectionWatcher(handlers) {
    const { onSelection, onClear, onSelectionChanged, onOutsidePointerDown } = handlers;

    let stableTimer = 0;
    let changeTimer = 0;
    let referenceX = 0;
    let referenceY = 0;
    let pointerDownInBubble = false;
    let watchingMouse = false;
    let committedRaw = '';

    function isInsideBubble(node) {
      return typeof ITR.bubble !== 'undefined' && ITR.bubble.isNodeInside(node);
    }

    function isEditable(node) {
      let current = node;
      while (current) {
        if (current.nodeType === Node.ELEMENT_NODE) {
          const name = current.nodeName;
          if (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT') return true;
          if (current.isContentEditable) return true;
        }
        current = current.parentNode;
      }
      return false;
    }

    function captureSelection() {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
      if (
        isInsideBubble(selection.anchorNode) ||
        isInsideBubble(selection.focusNode) ||
        isEditable(selection.anchorNode) ||
        isEditable(selection.focusNode)
      ) {
        return null;
      }
      const text = normalizeSelectionText(selection.toString());
      if (!isTranslatableText(text)) return null;
      const range = selection.getRangeAt(0).cloneRange();
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return null;
      return { text, range, raw: selection.toString() };
    }

    function stopWatchingMouse() {
      if (!watchingMouse) return;
      watchingMouse = false;
      document.removeEventListener('mousemove', onMouseMove, true);
    }

    function cancelStable() {
      if (stableTimer) clearTimeout(stableTimer);
      stableTimer = 0;
      stopWatchingMouse();
    }

    function scheduleStable() {
      cancelStable();
      stableTimer = setTimeout(() => {
        stableTimer = 0;
        stopWatchingMouse();
        const info = captureSelection();
        if (info) {
          committedRaw = info.raw;
          onSelection(info);
        }
      }, STABLE_DELAY_MS);
      if (!watchingMouse) {
        watchingMouse = true;
        document.addEventListener('mousemove', onMouseMove, true);
      }
    }

    function onMouseMove(event) {
      if (!stableTimer) return;
      const dx = event.clientX - referenceX;
      const dy = event.clientY - referenceY;
      if (dx * dx + dy * dy < MOUSE_DRIFT_RESET_PX * MOUSE_DRIFT_RESET_PX) return;
      // The user is still actively moving: restart the stability countdown.
      referenceX = event.clientX;
      referenceY = event.clientY;
      clearTimeout(stableTimer);
      stableTimer = setTimeout(() => {
        stableTimer = 0;
        stopWatchingMouse();
        const info = captureSelection();
        if (info) {
          committedRaw = info.raw;
          onSelection(info);
        }
      }, STABLE_DELAY_MS);
    }

    function onMouseDown(event) {
      pointerDownInBubble = isInsideBubble(event.target);
      if (event.button !== 0 || pointerDownInBubble) return;
      cancelStable();
      onOutsidePointerDown();
    }

    function onMouseUp(event) {
      pointerDownInBubble = false;
      if (event.button !== 0) return;
      if (isInsideBubble(event.target)) return;
      referenceX = event.clientX;
      referenceY = event.clientY;
      scheduleStable();
      // Start the engine while the user gesture is freshest — on first run
      // this kicks off the language pack download without waiting for the
      // debounce (create() requires a user gesture until the pack exists).
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed) ITR.translator.prewarm();
    }

    function onKeyUp(event) {
      if (event.altKey) return;
      const isSelectAll = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a';
      const isShiftNavigation = event.shiftKey && KEYBOARD_SELECTION_KEYS.has(event.key);
      if (!isSelectAll && !isShiftNavigation) return;
      scheduleStable();
    }

    function onSelectionChange() {
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => {
        const selection = document.getSelection();
        if (
          isInsideBubble(selection?.anchorNode) ||
          isInsideBubble(selection?.focusNode) ||
          pointerDownInBubble
        ) {
          return;
        }
        const raw = selection ? selection.toString() : '';
        const text = raw.trim();
        if (text.length > 0) {
          // A different selection started: drop anything tied to the old one.
          if (raw !== committedRaw) onSelectionChanged();
          return;
        }
        cancelStable();
        committedRaw = '';
        onClear();
      }, CHANGE_DEBOUNCE_MS);
    }

    function start() {
      document.addEventListener('mousedown', onMouseDown, true);
      document.addEventListener('mouseup', onMouseUp, true);
      document.addEventListener('keyup', onKeyUp, true);
      document.addEventListener('selectionchange', onSelectionChange);
    }

    function destroy() {
      cancelStable();
      clearTimeout(changeTimer);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('mouseup', onMouseUp, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('selectionchange', onSelectionChange);
    }

    start();
    return { destroy };
  }

  ITR.createSelectionWatcher = createSelectionWatcher;
  ITR.normalizeSelectionText = normalizeSelectionText;
  ITR.isTranslatableText = isTranslatableText;
})();
