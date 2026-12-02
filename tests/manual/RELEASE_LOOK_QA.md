# Release check: does everything still look and read right?

Run this for every release, on the zip from the release pull request's **Release dry run**, and
write the answers in the pull request description. It exists because Chrome 150 renamed the side
panel setting and the setup guide went on naming an option that was gone for five months.

## 1. The automated checks

- [ ] `npm run test:e2e:local` passed on the release commit. It includes:
  - `tests/e2e/visual.test.js`: the setup guide's three steps, the settings page, the side panel and
    two of its menus compared with the baselines in `tests/e2e/visual/<platform>/`.
  - `tests/e2e/setup-guide.test.js`: the setup guide's "Sidebar location" step against the
    Appearance settings of the Chrome for Testing that runs the suite.
- [ ] Note what `npm run release` printed about visual baselines changed since the last release.

## 2. Is the suite's Chrome current?

The automated checks see only the Chrome for Testing that Puppeteer downloads, which can be many
versions behind the Chrome people use.

- [ ] Compare the version in `tests/e2e/visual/<platform>/chrome-version.txt` with the current
  stable Chrome (Chrome menu → About Google Chrome, or https://chromiumdash.appspot.com/releases).
- [ ] If the suite's Chrome is more than two versions behind, update `puppeteer` in its own pull
  request first, run `npm run test:e2e:local`, and look at any baseline that fails: the difference
  is Chrome's, so decide whether Sidecove should change.

## 3. The setup guide against today's Chrome

In current stable Google Chrome, with the release zip loaded unpacked in a fresh profile:

- [ ] Open the setup guide (it opens on install). On each step, press its button and follow the
  words on the Chrome page it opens:
  - Bookmarks: **Open bookmark manager** opens the bookmark manager.
  - Sidebar location: **Open Appearance settings**, then find every word the step names in bold
    (today **Side panel position**, **Chrome Panels**, **Left**), spelled the same. Choose it and
    check that Sidecove's panel moves to that side.
  - Shortcuts: **Customize shortcuts** shows Sidecove's commands with the names the step uses.
- [ ] If Chrome's words have changed, fix the guide and `tests/e2e/helpers/chrome-settings.js`
  before the release.

## 4. Pictures

- [ ] If a visual baseline changed since the last release, or anything else looks different
  (colours, layout, icons, spacing, new or moved controls), take new screenshots from this build:
  replace `docs/screenshot-sidebar.png` and the Chrome Web Store screenshots before submitting.
- [ ] If nothing looks different, write "no visual change, screenshots unchanged" in the pull request.
- [ ] Check that `docs/store-listing.txt` and the README still describe what ships.
