# Chat interface verification

The conversation uses a fixed viewport shell with `100dvh` fallback. Visual Viewport resize/scroll events update its height and top offset; listeners and scheduled frames are removed on unmount. Only the message list scrolls in the normal conversation layout. Long drafts, expanded menus, notices and dialogs have bounded overflow. Scenery still follows Bangladesh time.

## Local browser checks

Headless desktop Chrome with mobile viewport emulation passed at 320, 360, 375, 390 and 430px widths (780px height), and 1280px desktop width:

- No horizontal document overflow; header and composer remain inside the viewport.
- Long Bengali, English, unbroken words and emoji render inside message bubbles.
- Enter and Shift+Enter insert native newlines without sending. The send button preserves internal line breaks.
- Drafts grow with explicit newlines, wrapped Bengali/English text and paste, then shrink when shortened or sent. Height is capped at 160px and adapts to 30% of the visible viewport (with a one-line minimum); longer drafts scroll inside the input.
- Existing drafts reflow when width changes without another keystroke. A 350px simulated keyboard viewport keeps the composer visible, and restoring height expands the draft again. Typing preserves both latest-message following and the position when reading older messages.
- Reducing viewport height to 420px keeps the composer visible; restoring 780px restores the layout. This simulates viewport changes, not a physical mobile keyboard.
- Sending clears the draft; received messages follow the bottom. Reading older messages preserves scroll position and shows the latest-message button, which returns to the bottom.
- Header menu remains inside the viewport. Save Stranger opens and submits, report opens and submits, next confirms and clears the conversation, and end returns to an inactive composer.

These UI checks mounted the real Chat component with an in-memory controller fixture and a mocked Saved Strangers endpoint. They verify UI wiring/layout, not live browser-to-browser delivery or database persistence. Temporary fixtures were removed after checking. The existing automated suite separately exercises socket delivery, isolation, reconnection, blocking, reports and Saved Strangers authorization.

## Device acceptance still required

Use two real guests with the feature appropriately configured. On Android Chrome, iOS Safari and mobile in-app browsers, at the five mobile widths where available:

1. Open/close the keyboard, rotate the device, expand/collapse browser chrome and type a multiline Bengali/English draft. Check the placeholder, safe areas, caret and send button, including landscape.
2. Exchange messages, scroll upward while receiving, then return to latest. Check delivered remains distinct from read.
3. Toggle emoji and starter suggestions; check keyboard focus, screen reader labels and reduced motion.
4. Save a stranger with the feature enabled; submit a report, block, switch partners and end. Confirm the peer updates and reconnection behavior using real sockets.
5. Open scenery credits and safety information from the menu. Verify notices and restrictions leave end/block/report accessible.

No physical mobile devices, Safari engine or in-app browser were available in this environment. Deployment status is tracked by the GitHub Actions workflow.

## Repository checks

- `npm run lint`: passed.
- `npm run typecheck`: passed.
- `npm test`: 78 passed, zero failures or skips (local socket access required).
- `npm run build`: passed.
- `npm run format:check`: passed after formatting the four deployment diagnostic source files that blocked the initial CI run. Formatting changes do not alter configuration values or runtime behavior.
