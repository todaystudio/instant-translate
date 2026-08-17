/**
 * Offscreen document: owns a persistent on-device Translator instance so the
 * language pack downloads once and stays warm for every tab. Receives relayed
 * requests from the service worker.
 */
(() => {
  'use strict';

  const ITR = globalThis.__ITR;

  // Terminal executor: never message the background from here (that would loop).
  ITR.translator.forceLocalAdapter();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'itr:offscreen-translate') return false;
    (async () => {
      try {
        const translation = await ITR.translator.translate(message.text ?? '');
        sendResponse({ ok: true, text: translation });
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message || error) });
      }
    })();
    return true; // keep the message channel open for the async sendResponse
  });
})();
