# Instant Translate

**Read this in Russian: [README.ru.md](README.ru.md)**

Select English text on any page — about a second later a small floating bubble gently appears next to the selection with the Russian translation. Just the translation: no buttons, no extra clicks, no popups in your way.

[![Chrome 138+](https://img.shields.io/badge/Chrome-138%2B-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/chrome-ai/translator-api)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/todaystudio/instant-translate?include_prereleases)](https://github.com/todaystudio/instant-translate/releases)
[![No dependencies](https://img.shields.io/badge/dependencies-0-6f42c1)]()

## Why this one

- **Truly private.** Translation runs on Chrome's built-in [Translator API](https://developer.chrome.com/docs/chrome-ai/translator-api) — entirely on your device. The selected text never leaves your browser: no server, no API key, no third-party service.
- **Zero friction.** No hotkeys, no context menu, no icon to click. Select text and read. The bubble follows the selection while the page scrolls and disappears the moment you click elsewhere or press `Esc`.
- **Fast after the first run.** Recent translations are cached, and once the language pack is installed everything works offline in ~0.5 s.
- **Clean by design.** Manifest V3, vanilla JS, closed Shadow DOM (page styles and CSP can't break the bubble), zero external dependencies. No analytics, no translation history.

## Install

**From a release (recommended):**

1. Download `instant-translate-<version>.zip` from the [latest release](https://github.com/todaystudio/instant-translate/releases) and unzip it.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the unzipped folder.

**From source:**

Clone the repo and do the same, selecting the cloned folder instead.

Requires Chrome **138+** on desktop (any recent stable Chrome works). No flags needed.

## First run

On the first translation Chrome downloads the English → Russian language pack (~100 MB, usually 1–3 minutes depending on your network). While it downloads you'll see a minimal skeleton bubble next to the selection and a `[Instant Translate] first run: downloading…` note in the page console. Nothing else to do:

- The extension waits for the pack and then shows the translation by itself.
- If the attempt gives up (a safety timeout of ~10 minutes), just select the text again — the download resumes where it stopped; no page reload needed.
- If the pack looks stuck, open `chrome://components`, find the translation component and click "Check for update" (with a VPN on if Google servers are blocked in your region).

Every translation after that is ~0.5 s and fully offline.

## How it works

| File | Role |
|------|------|
| `src/selection.js` | Selection monitoring: ~800 ms debounce after mouse-up, postponed while the mouse keeps moving, ignores whitespace-only / too short / Russian / editable-field selections. |
| `src/translator.js` | Translation core: LRU cache for 100 translations, deduplication of parallel requests, runtime adapter selection. |
| `src/bubble.js` | The floating bubble: closed Shadow DOM, constructable stylesheet (immune to page CSP), viewport clamping, follows the selection on scroll, light/dark theme, `prefers-reduced-motion`. |
| `src/content.js` | Orchestrator: guards against stale async results with a request generation counter. |
| `src/background.js` + `offscreen/` | Fallback: if the Translator API is unavailable in a content script (e.g. the page restricted it via Permissions Policy), the request goes to the service worker → offscreen document, where the API is always available. |

## Limitations

- Doesn't translate inside `input`, `textarea` and `contenteditable`.
- Selections longer than 3000 characters are ignored.
- In cross-origin iframes without `allow="translator"` translation goes through the offscreen path; in very small iframes the bubble is constrained by the frame bounds.
- Translates one direction only: English → Russian. If Chrome reports the en→ru pair is unavailable on your device, the bubble simply doesn't appear (the reason is logged to the page console).

## Development

No build step: the loaded extension folder *is* the source. After editing files, hit reload on `chrome://extensions` and refresh the target page.

Regenerate icons: `python3 tools/generate_icons.py` (Python 3 only).

## License

[MIT](LICENSE)
