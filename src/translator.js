/**
 * Translation core. Loaded both into content scripts and the offscreen
 * document, so it must not touch the DOM or assume a chrome.* context.
 *
 * Adapter choice happens at runtime:
 *  - content script: use the page's built-in Translator API when it is
 *    exposed there, otherwise route through the background service worker
 *    (which relays to an offscreen document that owns a Translator).
 *  - offscreen document: always use the local Translator API
 *    (forceLocalAdapter), never message the background again.
 *
 * First-run reality (measured on Chrome 151): when the language pack is not
 * installed yet, availability() reports 'downloadable', Translator.create()
 * requires a user gesture and silently downloads ~100 MB for a few minutes
 * — downloadprogress events may never fire — and may even reject once the
 * pack has landed. We therefore wrap every stage in timeouts, retry create
 * once when the pack became available, and let a failed engine reset so the
 * next selection tries again.
 */
(() => {
  'use strict';

  const scope = typeof globalThis !== 'undefined' ? globalThis : self;
  const ITR = (scope.__ITR = scope.__ITR || {});

  const SOURCE_LANGUAGE = 'en';
  const TARGET_LANGUAGE = 'ru';
  const MAX_TEXT_LENGTH = 3000;
  const CACHE_LIMIT = 100;
  const AVAILABILITY_TIMEOUT_MS = 15000;
  const CREATE_TIMEOUT_MS = 10 * 60000; // first-run pack download can take minutes
  const RETRY_CREATE_TIMEOUT_MS = 30000;

  const cache = new Map();
  const inFlight = new Map();
  let enginePromise = null;
  let localOnly = false;
  let downloadNoticeShown = false;

  function hasBuiltInTranslator() {
    return typeof scope.Translator !== 'undefined';
  }

  /** Marks this context as a terminal translation executor (no background fallback). */
  function forceLocalAdapter() {
    localOnly = true;
  }

  function withTimeout(promise, ms, message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }

  function checkAvailability() {
    const languagePair = { sourceLanguage: SOURCE_LANGUAGE, targetLanguage: TARGET_LANGUAGE };
    return withTimeout(
      scope.Translator.availability(languagePair),
      AVAILABILITY_TIMEOUT_MS,
      'Translator.availability() timed out'
    );
  }

  function instantiateTranslator(withMonitor) {
    const languagePair = { sourceLanguage: SOURCE_LANGUAGE, targetLanguage: TARGET_LANGUAGE };
    const options = { ...languagePair };
    if (withMonitor) {
      options.monitor = (m) => {
        m.addEventListener('downloadprogress', (event) => {
          console.debug(
            '[Instant Translate] language pack download:',
            `${Math.round(event.loaded * 100)}%`
          );
        });
      };
    }
    return scope.Translator.create(options);
  }

  async function createEngine() {
    if (!hasBuiltInTranslator()) {
      throw new Error('Translator API is not exposed in this context');
    }
    const availability = await checkAvailability();
    if (availability === 'unavailable') {
      throw new Error(
        `on-device ${SOURCE_LANGUAGE} → ${TARGET_LANGUAGE} translation is unavailable on this device`
      );
    }
    if (availability === 'downloadable' || availability === 'downloading') {
      if (!downloadNoticeShown) {
        downloadNoticeShown = true;
        console.info(
          '[Instant Translate] first run: downloading the on-device language pack (~100 MB). ' +
            'It may take a few minutes, one time only. No page reload needed — just select text again if the first attempt gives up.'
        );
      }
    }
    try {
      return await withTimeout(
        instantiateTranslator(true),
        CREATE_TIMEOUT_MS,
        'language pack download did not finish in time; select the text again to retry'
      );
    } catch (error) {
      // Chrome may reject the first create() right after the pack has landed.
      // If the pack is now available, retry once — that path needs no user gesture.
      const availabilityNow = await checkAvailability();
      if (availabilityNow !== 'available') throw error;
      return await withTimeout(
        instantiateTranslator(false),
        RETRY_CREATE_TIMEOUT_MS,
        'Translator.create() timed out after the language pack was installed'
      );
    }
  }

  function getEngine() {
    if (!enginePromise) {
      enginePromise = createEngine();
      // Allow a later selection to retry after a failure.
      enginePromise.catch(() => {
        enginePromise = null;
      });
    }
    return enginePromise;
  }

  /**
   * Kick off engine creation early (called right after a user gesture) so the
   * first-run download starts immediately; errors stay silent here — they
   * surface through translate() when there is something to translate.
   */
  function prewarm() {
    if (localOnly || !hasBuiltInTranslator()) return;
    getEngine().catch(() => {});
  }

  async function translateDirect(text) {
    const engine = await getEngine();
    return engine.translate(text);
  }

  async function translateViaBackground(text) {
    const response = await chrome.runtime.sendMessage({ type: 'itr:translate', text });
    if (!response) throw new Error('translation worker returned no response');
    if (response.ok) return response.text;
    throw new Error(response.error || 'translation failed');
  }

  function remember(text, translation) {
    cache.set(text, translation);
    if (cache.size > CACHE_LIMIT) {
      cache.delete(cache.keys().next().value);
    }
  }

  async function translate(text) {
    if (text.length > MAX_TEXT_LENGTH) {
      throw new Error(`selection is longer than ${MAX_TEXT_LENGTH} characters`);
    }
    if (cache.has(text)) {
      const hit = cache.get(text);
      cache.delete(text);
      cache.set(text, hit);
      return hit;
    }
    const pending = inFlight.get(text);
    if (pending) return pending;

    const request = (async () => {
      try {
        const translation =
          localOnly || hasBuiltInTranslator()
            ? await translateDirect(text)
            : await translateViaBackground(text);
        remember(text, translation);
        return translation;
      } finally {
        inFlight.delete(text);
      }
    })();

    inFlight.set(text, request);
    return request;
  }

  ITR.translator = {
    translate,
    prewarm,
    forceLocalAdapter,
    hasBuiltInTranslator,
    MAX_TEXT_LENGTH,
    SOURCE_LANGUAGE,
    TARGET_LANGUAGE,
  };
})();
