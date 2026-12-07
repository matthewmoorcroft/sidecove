# The service worker's event order

Chrome calls an event's listeners in the order they were added. The worker adds them all at start-up, in the
order `src/background/background.js` registers its modules, so that order is part of how Sidecove behaves.
This page writes it down. `tests/unit/background/event-order.test.js` loads the whole worker and fails if the
order changes; change this page and that test together, on purpose.

Most handlers queue their work rather than doing it at once. The space store's handlers
(`shared/space-store-events.js`) and the links-from-pinned-tabs handlers (`shared/pinned-tab-links.js`) run in
the space store's queue, one after another, in the order below. Saved favorites, Clean All and the tab
records writer have queues of their own. Closed-window copies, Empty New Tab and recent-tab order act at once.

## Tab and window events

| Event | Listeners, in order | Why the order matters |
|---|---|---|
| `tabs.onCreated` | 1. space store: duplicate check, then file the tab into a space. 2. links from pinned tabs. 3. saved favorites. 4. closed-window copies. 5. Empty New Tab. | The store marks a tab Chrome made as a copy of another (`duplicate-tab.js`); the links handler reads that mark on the same event, so it must come after. Both run in the store's queue. |
| `tabs.onUpdated` | 1. space store: a new address or a pin change. 2. links from pinned tabs. 3. space store: a split view change. 4. saved favorites. 5. Empty New Tab. 6. auto-archive idle time. | The links handler pins a link the store has just filed. |
| `tabs.onRemoved` | 1. space store: forget the tab; for a window close, keep the page's place and queue its reopen record (and tell closed-window copies through the store's `onTabRemoved` hook). 2. saved favorites. 3. recent-tab order. 4. Empty New Tab. 5. the tab's custom name and idle time (`background.js`). | The window-close record is made while the store still lists the tab. |
| `tabs.onReplaced` | 1. space store: spaces, last tab, hidden tabs, link stacks, link pins, and the tab's favorite link, custom name and idle time. 2. saved favorites. 3. closed-window copies. 4. recent-tab order. 5. Clean All. 6. Empty New Tab. | Each moves only its own records, so the order does not matter, but every one must move the id: the tab-swap inventory test in `background-lifecycle.test.js` fails if any record keeps the old one. |
| `tabs.onActivated` | 1. space store: link stacks start again; last tab, the window's space, the last-used space. 2. closed-window copies: a visited copy is yours. 3. recent-tab order. 4. Empty New Tab: closes the empty tab you left. 5. auto-archive idle time. | Empty New Tab closes the tab you left only after the store has recorded the switch. |
| `tabs.onMoved` | 1. space store: redraw the tab groups. | |
| `tabs.onAttached` | 1. saved favorites. 2. closed-window copies: note what each window holds. | |
| `windows.onCreated` | 1. closed-window copies. | |
| `windows.onFocusChanged` | 1. space store: the last-used space. 2. closed-window copies: focus time. | |
| `windows.onRemoved` | 1. closed-window copies: reopen the window's pages. 2. Empty New Tab: forget the window. | Chrome reports a window removed after each of its tabs; the reopen runs in the store's queue, so every tab removal is done first. |

## Other events

| Event | Listeners, in order |
|---|---|
| `alarms.onAlarm` | 1. auto-archive. |
| `storage.onChanged` | 1. settings cache (`shared/utils.js`). 2. space store: favorite links and names saved again; settings. 3. saved favorites: follows the stored spaces. 4. auto-archive: its settings. 5. debug logging setting (`shared/logger.js`). |

Messages are in one table, `src/shared/messages.js`, with who answers each.
