/**
 * Service worker. Only job: relay translation requests from content scripts
 * to an offscreen document, because Chrome's built-in Translator API is not
 * available in extension service workers.
 */

const OFFSCREEN_DOCUMENT_URL = 'offscreen/offscreen.html';
let creatingOffscreenDocument = null;

async function hasOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [OFFSCREEN_DOCUMENT_URL],
  });
  return contexts.length > 0;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!creatingOffscreenDocument) {
    creatingOffscreenDocument = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_DOCUMENT_URL,
        reasons: [chrome.offscreen.Reason.DOM_SCRAPING],
        justification:
          "Hosts Chrome's built-in Translator API, which cannot run in extension service workers.",
      })
      .catch(async (error) => {
        if (await hasOffscreenDocument()) return; // another request won the race
        throw error;
      });
  }
  try {
    await creatingOffscreenDocument;
  } finally {
    creatingOffscreenDocument = null;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'itr:translate') return false;
  (async () => {
    try {
      await ensureOffscreenDocument();
      const response = await chrome.runtime.sendMessage({
        type: 'itr:offscreen-translate',
        text: message.text,
      });
      sendResponse(response ?? { ok: false, error: 'offscreen document returned no response' });
    } catch (error) {
      sendResponse({ ok: false, error: String(error?.message || error) });
    }
  })();
  return true; // keep the message channel open for the async sendResponse
});
