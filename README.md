<p align="center">
  <img src="public/assets/icon.png" alt="Sidecove logo" width="96" height="96">
  <br>
  <strong>Sidecove</strong>
</p>

# Sidecove: Arc-style spaces and vertical tabs for Chrome

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)

Sidecove brings Arc-style spaces, pinned tabs and favourites to Chrome's side panel, for people moving from Arc and anyone who wants vertical tabs in Chrome. It organises your tabs into spaces, each with its own pinned tabs, folders and colour. Spaces and pinned tabs are stored as ordinary Chrome bookmarks, so they sync with your Google account. Nothing is sent to any server.

Sidecove is an independent project, not affiliated with or endorsed by The Browser Company or the Arc browser.

![Sidecove sidebar](docs/screenshot-sidebar.png)

## Features

- Vertical tabs in Chrome's side panel, organised into spaces with their own colour and icon. Pick one of 11 colours, or any colour at all with the **Custom color** circle beside them, in the space menu, the New Space form and **Theme Color** on the space's right-click menu (right-click the space itself, empty space below its tabs, or its icon at the bottom, for the same menu); Sidecove keeps the text readable on it in light and dark mode
- Pinned tabs, favorites and nested folders, stored as ordinary Chrome bookmarks
- A top icon bar of Chrome-pinned favorites, shared across spaces in this Chrome profile by default. Enable **Settings → Separate favorites for each space** for a different top bar in each space. Switching this setting keeps your pins and their space assignments. Chrome still shows all native pins in its own tab strip. Right-click a favorite in the top bar to copy its link, mute, duplicate or close its tab, or remove it from the bar.
- Drag tabs, favorites and folders between sections, folders and spaces; drop one tab on a favorite to make a folder
- Drag a link or some selected text from a page onto the sidebar to open it in a new tab of the current space; text opens a Google search for it. Drop it between two tabs of the list to open it right there (between the two tabs of a split pair, it opens above the pair)
- Multi-select with Cmd or Ctrl click and Shift click to move, pin, archive, close or file several tabs at once
- Split view, as in Arc, using Chrome's own (Chrome 155 or later): right-click a tab and choose **Split View with…**, select two tabs and choose **Open in Split View**, or drag a tab onto another and hold it over the middle of that tab until **Split View** shows. The pair shows as one block in the list, also when you split two tabs from Chrome's own tab strip: Sidecove moves them next to each other, and into the space you are in if they were in two spaces. While either half is in use, both halves stay lit, the one in use brightest. **Separate Split View** (or dragging one half away) takes it apart. The entries are hidden on older Chrome; from Chrome 140, a split made in Chrome still shows as one block, without the **Separate** button.
- Search open tabs and favorites across spaces (Cmd or Ctrl+F)
- One list across windows: each window's sidebar shows the open tabs of all your windows, one entry per page, and whatever you choose opens in the window you are in (on by default; turn it off at **Settings → Show tabs and favorites from all windows**). Each window keeps its own space. The top-bar favorites are a saved list shown in every window: one with no tab in a window shows dimmed there, loads nothing until you pick it, and stays when you close its tab. Unpin it, or right-click a dimmed one and choose Remove from Favorites, to remove it everywhere.
- Back, forward and reload buttons at the top of the sidebar, acting on the tab you are looking at (Shift-click reload skips the cache). Command-[, Command-] and Command-R (Alt+Left, Alt+Right and Ctrl+R on Windows and Linux) do the same while the sidebar has focus. Hide the buttons at **Settings → Show back, forward and reload buttons**.
- Keyboard and mouse side-button space switching
- A shortcut for the most recently used tab in the current space, like Arc's Ctrl+Tab (assign a key at `chrome://extensions/shortcuts`; Chrome keeps Ctrl+Tab for itself)
- A link you open from a pinned tab opens at the top of the space's tab list. To keep it with the tab it came from, choose **Settings → Links opened from a pinned tab → Open as a new pinned tab**: it becomes a pinned tab right under that one (in the same folder), saved as a bookmark like any pinned tab. Links opened from a top-bar favorite always open in the tab list.
- A new tab you leave empty closes by itself, as in Arc (turn it off at **Settings → Close new tabs you leave empty**)
- Closing a window while another is open moves its pages into that window as tabs, in the same spaces and places, unloaded until you go to them. Pinned tabs, favorites and private windows are left out. Reopening the closed window with Cmd+Shift+T leaves each page open once.
- Auto-archive for idle tabs, and "↓ Clear" (on the divider above New Tab) with Undo
- **Import from Arc**: bring your Arc spaces, pinned tabs and folders across from Arc's own sidebar file, read in your browser and sent nowhere (see [Import from Arc](#import-from-arc))

After an update, if you have already finished the setup guide, Sidecove opens a short **What's new** page for the new version instead of the guide: what changed, any new keyboard shortcuts with a button to set them, and a link to replay the guide. It opens once per version, also across your synced devices, and not at all for a release with nothing you would notice. See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## Install

Install Sidecove from the [Chrome Web Store](https://chromewebstore.google.com/detail/sidecove/gaiffdmopglchnjigmifboiikpaappdo). This is the way to install it, and the store keeps it up to date for you.

Sidecove needs Chrome 116 or later, for the side panel features it uses.

## Install for development or testing

Only needed if you want to try an unreleased change, test a release before it reaches the store, or work on the code. Everyone else should use the store.

1. Download `sidecove-extension.zip` from the latest [GitHub release](https://github.com/matthewmoorcroft/sidecove/releases/latest) and unzip it.
2. Open `chrome://extensions/` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.

To update, unzip the new release over the same folder and click the reload icon on the Sidecove card in `chrome://extensions/`. Chrome identifies an unpacked extension by its folder, so loading a copy from a new folder starts with empty spaces and settings.

To build and load from source instead, see [CONTRIBUTING.md](CONTRIBUTING.md).

An unpacked copy is a separate extension from the store version: Chrome gives it its own id, so it has its own settings and its own record of which tabs belong to which space. Both read and write the same `Sidecove` bookmarks folder in your profile, so pinned tabs and favorites would show in both. Settings and space records do not carry over from one copy to the other. Running both at once is not recommended; turn one off in `chrome://extensions/` first.

## Issues and Feature Requests

We use GitHub Issues to track bugs and feature requests. Before creating a new issue:

1. Search existing issues to avoid duplicates
2. Use our issue templates: choose "Bug Report" or "Feature Request" when you click "New Issue"

### Reporting Bugs 🐛

1. Go to the [Issues](https://github.com/matthewmoorcroft/sidecove/issues) page
2. Click "New Issue"
3. Choose the "Bug Report" template
4. Include:
   - Clear description of the bug
   - Steps to reproduce
   - Expected vs actual behavior
   - Sidecove version, Chrome version and OS
   - The settings that could matter, such as "Show new tabs at the top" and "Sync spaces to Chrome tab groups"
   - Screenshots or a short video if applicable

### Feature Requests 💡

1. Go to the [Issues](https://github.com/matthewmoorcroft/sidecove/issues) page
2. Click "New Issue"
3. Choose the "Feature Request" template
4. Tick the box saying you understand the permissions rule below
5. Include:
   - Clear description of the feature
   - Use cases
   - Potential implementation ideas (optional)
   - Mock-ups or examples (if applicable)

Sidecove only adds features that work with the permissions it has today. It can see your tabs' titles and addresses, use the side panel, save settings, keep spaces and favorites in a Sidecove bookmarks folder, run a timer for auto-archive, show tab icons and copy a tab's address. It has no access to websites, no content scripts and no network access. A request that needs more than this cannot be done and will be closed as not possible.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, building, testing and opening a pull request.

## License

This project is licensed under the GNU General Public License v3.0 - see the [LICENSE](LICENSE) file for details.

### What this means:

- You can freely use, modify, and distribute this software
- If you modify and distribute this software, you must:
  - Make your modifications available under the GPL
  - Include the original copyright notice
  - Provide access to the source code
  - Include the full license text

## Contact

If you have any questions or suggestions, please open an issue on GitHub.

## Privacy

Sidecove reads your tabs' titles and URLs only to show and manage them in the sidebar. Spaces and pinned tabs are kept in Chrome bookmarks and settings in `chrome.storage`, which Chrome may sync through your Google account. Nothing is sent anywhere else: there are no analytics, no tracking and no third parties. See [PRIVACY.md](PRIVACY.md).

## Acknowledgments

- The sidebar, spaces and pinned-tab workflow was inspired by the Arc browser. Arc is a trademark of The Browser Company; Sidecove is not affiliated with it.
- Thanks to all contributors who help improve this project

### Independent spaces

Spaces and their tab order are stored by the extension, independently of Chrome tab
groups. Closing the last tab keeps the space and its bookmarks. Moving, renaming,
recoloring, or removing a native group does not change a space. The background
service worker tracks new and closed tabs even when the sidebar is closed; new
tabs inherit their opener's space, or the active space for their window. A window
with no space yet, such as one Chrome opens for a link from another app, uses the
space you used last.

Existing spaces from earlier versions migrate automatically to stable IDs. On a fresh setup with
native groups, the sidebar offers an optional **Create spaces** import; declining
leaves those groups alone. Import copies group names, colors, and current members.

### Import from Arc

Open a space's options menu (the ⋯ next to its name) and choose **Import from Arc…**, or use
**Import from Arc** on the first step of the setup guide. An extension cannot open your files
by itself, so you pick Arc's sidebar file, `StorableSidebar.json`, with the file picker. The
panel shows the steps for the system you are on (both, on Linux):

- **On a Mac** it is `~/Library/Application Support/Arc/StorableSidebar.json`. Finder hides the
  Library folder: in the file window, press Command-Shift-G, paste that path and press Return
  (Command-Shift-period also shows hidden folders).
- **On Windows** it is under `%LOCALAPPDATA%\Packages`, in the folder whose name starts with
  `TheBrowserCompany.Arc`, then `LocalCache\Local\Arc`.

Sidecove reads the file in the sidebar; nothing leaves your computer, and Sidecove does not
keep the file. It lists the spaces it found, with their pinned tabs and folders, and you
choose which to import. Each one becomes a **new** space after yours, so your own spaces are
never changed or merged; a name you already use gets "(Arc)" after it. Importing the same file
again brings in only what is not in Sidecove yet: spaces you imported before are marked and
cannot be ticked, and Arc's favorites come in once. Delete an imported space to import it again.
What carries over:

- Spaces, in Arc's order, with their names, their icon when Sidecove has a matching symbol or
  it is an emoji, and their colour as a custom colour.
- Pinned tabs and folders, in order, with the names you gave them. Folders more than four
  levels deep, deeper than Sidecove allows, go into the folder above with everything in them.
  With **Sync spaces to Chrome tab groups** on, which allows no folder inside a folder, each
  space keeps only its top folders, holding everything that was inside them.
  A split view becomes its two pinned tabs, next to each other.
- Arc's favorites go in a folder, **Favorites from Arc**, at the top of the first space you
  import. Sidecove's favorites bar holds open pinned tabs, so the import saves them there
  instead of opening them.

Left out: today tabs (Arc keeps them open rather than saved), Arc's archive (it is in another
file), notes, easels and other things Sidecove has no place for, and Arc's own `arc://`
pages, and any address that is not a web page or a file. The import ends with a summary of what it brought in and what it left out. A file that
is not Arc's is refused before anything is created, and if creating the spaces fails part way,
Sidecove removes what it made. Arc does not document this file, so a later version of Arc may
store things Sidecove does not yet recognise; those are left out and counted.

**Settings → Sync Spaces to Chrome Tab Groups** is off by default. Enabling it
mirrors extension membership, names, colors, and order into per-window groups.
Extension data remains authoritative, so native group edits are overwritten while
sync is enabled. Disabling it leaves the current native groups unchanged.

Chrome tab IDs change across browser sessions. Live IDs are kept in extension
storage during a session; after a browser restart, saved URL records reconnect
restored tabs and recover space order. Identical URLs in different spaces are
matched in saved occurrence order because Chrome does not expose a durable tab ID.
Space definitions and bookmarks remain available even when tabs are not restored.

Pinned tabs are backed by bookmarks in **Sidecove → space name**, regardless of the
tab-group sync setting. Startup and opening the sidebar discover existing space
folders, including folders synced by Chrome, and display their bookmarks as saved
pins. Pinning adds a bookmark; unpinning removes its saved bookmark even if the tab
has navigated to another URL. After removing a favorite, the brief Undo prompt can
restore its bookmark in the same folder and position, and an unpinned tab that is still
open becomes that favorite's tab again. **Move to Space** on a pinned tab, open or unloaded,
moves its bookmark into the target space's folder and keeps it pinned. Nested bookmark folders remain nested in the space.
Deleting a space also deletes its bookmark folder and all bookmarks inside it.

Space chips follow the order of the space folders under **Sidecove**: moving a folder
in Chrome's bookmark manager reorders the chips, and dragging a chip moves its
folder. On the first load after updating, space order follows the bookmark folder
order, so a chip order set by dragging before this change resets once; dragging
chips afterwards moves the folders and the order sticks.

Right-click a folder and choose **Rename Folder**, or double-click its name, to rename it in place: Enter saves the new name to the folder's bookmark, and Escape keeps the old one.

With **Sync spaces to Chrome tab groups** off, right-click a folder and choose **New Folder** to create a child folder. Spaces support up to four folder levels. Turning sync on disables new nested-folder creation and preserves existing folders.

Right-click a folder and choose **Change Folder Icon…** to give it a line symbol or emoji from the same picker spaces use; **Remove Icon** brings the folder symbol back. Chrome bookmark folders have no place for an icon, so a folder's icon is kept by Sidecove on this computer, like a space's icon, and does not sync to your other computers.

Right-click a folder and choose **Move Up** or **Move Down** to swap it with the item shown above or below it within its space or parent folder. Each option is hidden when the folder has no neighbor in that direction.

Drag a folder by its header to reorder it among its siblings, move it to the space's top level, or drop it into an open folder's content to nest it. A folder cannot be dropped into itself or its own subfolders. Nesting by drag follows the same rules as **New Folder**: sync must be off, and the result must stay within four folder levels; a folder that contains subfolders can only be reordered or moved to the space's top level. Reordering within the folder's current parent works in either sync mode.
