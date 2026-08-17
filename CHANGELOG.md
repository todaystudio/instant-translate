# Changelog

## 1.0.0 — 2026-08-17

First public release.

- Select English text on any page → a floating bubble with the Russian translation appears next to the selection.
- On-device translation via Chrome's built-in Translator API (Chrome 138+); the text never leaves the browser.
- One-time ~100 MB language pack download on first use, with automatic retry on the next selection.
- LRU cache for 100 recent translations; parallel request deduplication.
- Shadow DOM bubble: light/dark theme, viewport clamping, follows the selection on scroll, `prefers-reduced-motion`.
- Offscreen-document fallback for pages that restrict the Translator API via Permissions Policy.
- No analytics, no translation history, no server, zero dependencies.
