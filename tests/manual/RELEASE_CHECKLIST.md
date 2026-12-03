# Release checklist: 15 minutes on a real Mac

Run this on every release, whatever the release changes, before it is submitted to the Chrome
Web Store. It covers what the end-to-end suite cannot see: Chrome's real side panel, a Mac
trackpad and mouse, and the menus as a person uses them. Copy the result block at the end into
the release pull request.

## Before you start

- Install the zip from the release pull request's **Release dry run** check (its `release`
  artifact): unzip it, open `chrome://extensions`, turn on Developer mode, **Load unpacked**.
- Use a Chrome profile that already has Sidecove data, ideally one upgraded from the last release.
- Open the side panel and make it short: drag the window so the panel is about 450 px tall.
- Set up two spaces. In the first, have: a loose favorite with its tab open, one with its tab
  closed, a folder with a favorite (tab open and tab closed) and a folder inside it, and two or
  three ordinary tabs below **Clear**.

## Menus (about 8 minutes)

For each item, right-click it once with the trackpad (two-finger click), once with Control-click,
and once with a mouse if you have one. Exactly one Sidecove menu opens, of the right kind, and
never Chrome's own page menu (Back, Forward, Reload, Inspect).

- [ ] An ordinary tab: the tab menu.
- [ ] A favorite with its tab open, and one with its tab closed, outside any folder.
- [ ] The same two inside a folder, and a favorite in the folder inside it: only the row's menu,
      never the folder's as well.
- [ ] Two rows selected with Command-click inside a folder, then a right-click on one of them:
      only the selection's menu (**New Folder with 2 Tabs** and so on).
- [ ] A folder header, and the folder inside it: the folder menu.
- [ ] The space header (its icon, its name, the empty part), the space's chip at the bottom and
      empty space below the last tab: the space menu.
- [ ] A favorite with its tab closed: **Open**, **Rename Favorite** and **Add to Favorites** each
      work (it opens; its name changes; it shows in the top bar and stays in the space).
- [ ] A favorite in the favorites bar at the top, right-click and Control-click: **Copy Link**,
      **Mute Tab**, **Duplicate Tab**, **Close Tab** and **Remove from Favorites**; the
      Control-click does not switch to its tab. A dimmed one (tab closed): **Remove from Favorites**.
- [ ] Other empty parts of the panel (the line above **Clear**, **Clear**, **New Tab**, the empty
      part of the favorites bar, the back and reload bar): no Sidecove menu and no Chrome page menu.
- [ ] The search box and a tab name being renamed: Chrome's text menu (Copy, Paste) still shows.

With a menu open, each of these closes it, and leaves no other menu open:

- [ ] Escape.
- [ ] A click on an empty part of the panel, and a click on the pinned section's arrow.
- [ ] A right-click on something else: that item's menu replaces it.
- [ ] Switching space by a two-finger swipe and by Control-2.
- [ ] Clicking into the web page beside the panel.

Placement:

- [ ] Scroll so a folder sits at the very bottom of the short panel, right-click it: the whole
      menu, **Delete Folder** included, is inside the panel. The same for a tab at the bottom.
- [ ] **Move to Space** opens its list inside the panel, also near the right edge.

Popups:

- [ ] **Change Space Icon…** and **Theme Color** each open one popup and replace the menu; Escape
      closes them. Right-clicking a tab while one is open closes it and opens the tab's menu.

## Everyday use (about 5 minutes)

- [ ] Open, close and rename a tab; pin and unpin it; drag it into a folder and out again.
- [ ] Drag a tab onto another space's chip; it moves there.
- [ ] Undo after **Clear** brings the tabs back.
- [ ] Close Chrome and open it again: spaces, favorites and folders are all there.

## Result block for the release pull request

```
Release checklist (tests/manual/RELEASE_CHECKLIST.md): <version>, <date>, Chrome <version>, macOS <version>
Menus: <all passed | which failed>
Everyday use: <all passed | which failed>
Notes: <anything odd, even if it passed>
```
