# Contributing to Sidecove

Thanks for helping. This page covers setting up, building, testing and releasing. User documentation lives in [README.md](README.md).

## Setup

You need Node.js 24 or later (the version in `.nvmrc`, which CI uses), npm, Git and Google Chrome.

```bash
git clone https://github.com/matthewmoorcroft/sidecove.git
cd sidecove
npm ci
```

## Where things live

Extension code is in `src/`, split by the extension context it runs in: `background/` (the service worker), `sidebar/`, `options/`, `onboarding/` and `offscreen/`, with `shared/` for modules two or more of them import. The HTML pages sit at the top of `src/`. Images and the font are in `public/assets/`, copied unchanged to `dist/assets/`; refer to them by absolute path, such as `/assets/icon.png`. Unit tests in `tests/unit/` mirror the `src/` folders. [AGENTS.md](AGENTS.md) has the full rules for where new code goes and what must not change; `CLAUDE.md` links to it.

The service worker's listeners run in the order it registers them, and some depend on that order: [docs/architecture/worker-events.md](docs/architecture/worker-events.md) lists it for each event, and `tests/unit/background/event-order.test.js` fails if it changes. Every message between the pages and the worker is named in `src/shared/messages.js`, with who answers it.

Sidecove checks a few invariants (one popup open at a time; each tab listed once) when debug logging is on or the build is loaded unpacked, in `src/shared/invariants.js`. The end-to-end suite fails any test during which one breaks.

## Build and load

- `npm run build`: production build to `dist/`.
- `npm run dev`: development build to `dist-dev/`, with source maps, rebuilt on every change.
- `npm run verify:dist`: check that every page, stylesheet, script and manifest reference in `dist/` points at a file in the build.
- `npm run build:zip`: production build, then `sidecove-extension.zip` from `dist/`.
- `npm run zip`: package an existing `dist/`.
- `npm run clean`: remove `dist/`, `dist-dev/` and zip files.
- `npm run info`: show versions and which build folders exist.

To try a build, open `chrome://extensions/`, turn on **Developer mode**, click **Load unpacked** and choose `dist/` or `dist-dev/`. After rebuilding, click the reload icon on the Sidecove card. The service worker's console is linked from the same card; the side panel and the settings page have their own DevTools.

## Lint and format

- `npm run lint`: ESLint. It also enforces the folder boundaries in AGENTS.md: a context imports only its own folder and `src/shared/`. CI fails on errors. The files that had warnings when linting was added keep them as warnings, listed in `eslint.config.js`, to tidy when you next touch them; anywhere else they are errors.
- Lint also checks the tests: a test must call `expect`, `assert` or a `waitFor...` that throws (directly or through a function in the same file), and must fail rather than log a warning when what it tests does not happen (`scripts/lint-require-assertion.js`).
- `npm run check:file-growth`: fails if your branch adds lines to a file in `src/` that already had more than 400 (compared with `origin/main`); split the part you change out by feature instead. CI runs it on every pull request.
- `npm run format`: Prettier for JavaScript and CSS (`npm run format:check` is what CI runs). Page markup, JSON, Markdown and YAML are formatted by hand.
- One commit reformatted the whole codebase. To keep `git blame` useful, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

## Tests

- `npm run test:unit`: unit tests with Node's built-in runner, no browser. They take a few seconds; run them before every commit.
- Some unit tests are model-based (`*.model.test.js`): [fast-check](https://fast-check.dev), a development dependency only, runs random sequences of popup gestures or Chrome tab events against the real code and a small model, and checks that the invariants hold after every step. On a failure it prints the shortest sequence it found; that is the bug to fix or the test to add.
- `npm run test:mutation`: mutation testing with [Stryker](https://stryker-mutator.io), a development dependency only. It makes small changes to the pure modules listed in `stryker.config.json` and runs their unit tests; a change no test notices (a survived mutant) is a test to add. It takes a few minutes. `.github/workflows/mutation.yml` runs it once a month and when started by hand, never on pull requests, and keeps the report (`reports/mutation/index.html`) for 30 days. Add a pure module and its test file to the config when you write one.
- `npm run test:e2e` (or `npm test`): builds, then drives real Chrome with Puppeteer and Jest. Slow; it runs locally before a pull request is opened or updated, with the result in the pull request description: `npm run test:e2e:local` runs it the way CI used to and prints the line to paste. `HEADED=true npm run test:e2e` shows the browser. See [tests/README.md](tests/README.md).
- `tests/e2e/upgrade.test.js` installs earlier releases and updates each to your build. `npm run test:e2e:local` builds the latest release and 1.1.0; with plain `npm run test:e2e`, set `SIDECOVE_PREVIOUS_BUILD` to one or more releases' `dist/` folders (separated by `:`, or `;` on Windows), or it relabels your own build as an old version.
- `tests/e2e/rollback.test.js` rehearses a Chrome Web Store rollback: it makes a profile on your build, installs the newest release in `SIDECOVE_PREVIOUS_BUILD` over it under a higher version, and checks that spaces, folders, favorites, settings, Archived and each tab's space are unchanged. Without `SIDECOVE_PREVIOUS_BUILD` it rolls back to your own build.
- `npm run test:visual` compares screenshots of the setup guide, the settings page, the side panel and its menus with the baseline images in `tests/e2e/visual/<platform>/`; the full e2e suite runs it too. On a failure the new image and a diff with the changes in red are in `tests/e2e/screenshots/visual/`. If the change is intended, run `npm run test:visual:update`, look at every changed image and commit the right ones with your change. Fonts differ between systems, so each system keeps its own baselines, and GitHub's runners skip these checks.
- `tests/e2e/setup-guide.test.js` checks that the setup guide names the side panel setting as Chrome for Testing's Appearance settings page does. When Chrome renames it, update the guide and `tests/e2e/helpers/chrome-settings.js`.
- `tests/manual/` holds the checklists for a hands-on pass in Chrome before a release; `RELEASE_CHECKLIST.md` is the one every release runs.

## Pull requests

1. Fork the repository and create a branch, for example `git checkout -b feature/your-feature-name`.
2. Keep each pull request to one change. Follow the style of the code around it and add or update tests.
3. Add a line to `CHANGELOG.md` under `Unreleased`, in plain words. If users will not notice the change, say so in that line, and start it with **Behind the scenes**. Lead each line with a bold headline: the build lists the headlines of the version's section, except the behind-the-scenes ones, on the What's new page an update opens (`scripts/update-notes.js`). A change that adds a keyboard shortcut also adds `<!-- new-shortcuts: CommandName -->` (the command's name in `manifest.json`) to the section, so that page lists it with a button to set it.
4. Open the pull request against `main`, describe what changed and why, and link any related issue. CI must pass.

Never add a permission, host permission or content script without saying so in the pull request title: Sidecove's permissions were approved in a security review, and a new one needs another.

The permission list in `.github/ISSUE_TEMPLATE/feature_request.yml` and in the README's "Feature Requests" section is written out by hand from `manifest.json`. A change that touches the permissions updates both in the same pull request.

## Releases

A release is a pull request; the tag comes after it merges, and GitHub Actions builds and publishes from the tag.

1. On an up-to-date `main`, run `npm run release minor` (or `patch`, `major`, or a version such as `2.0.0`). It creates the branch `release/vX.Y.Z`, sets the version in `package.json`, `package-lock.json` and `manifest.json`, renames the CHANGELOG's `Unreleased` section to `X.Y.Z` and starts a new, empty `Unreleased` above it. If that heading names a planned version, as in `## Unreleased (1.3.0)`, it stops unless the new version is the same. Nothing is pushed.
2. Push the branch and open a pull request into `main`. Read the CHANGELOG section as release notes: users will see it.
3. Run the checklists in `tests/manual/` on the zip from the pull request's **Release dry run** check (its `release` artifact). `tests/manual/RELEASE_CHECKLIST.md` runs on every release, whatever it changes, on a real Mac (about 15 minutes); paste its result block into the pull request.
   Also run `tests/manual/RELEASE_LOOK_QA.md`: it checks the setup guide against current stable Chrome, whether the suite's Chrome for Testing is out of date, and whether the release changes how Sidecove looks: colours, layout, icons, spacing, or new or moved controls. `npm run release` lists the visual baselines that changed since the last release, as a start. Write the answer in the pull request description.
   - If it does, take new screenshots from that build and replace the Chrome Web Store screenshots and the images in `docs/` that the README shows, before the release is submitted to the store. Do not submit with the old ones.
   - If it does not, say "no visual change, screenshots unchanged" in the pull request description.
4. When CI passes and the pull request merges, run `npm run release:tag` on the updated `main`. It checks that the versions agree, then tags `vX.Y.Z` and pushes the tag.
5. The `Release` workflow checks that the tag matches `manifest.json` and `package.json` and is on `main`, runs the unit tests, builds and zips the extension, writes `sidecove-extension.zip.sha256` (check it with `sha256sum -c`), records build provenance (check it with `gh attestation verify sidecove-extension.zip --repo matthewmoorcroft/sidecove`), and publishes a GitHub release whose notes are that CHANGELOG section. Follow it on the [Actions tab](https://github.com/matthewmoorcroft/sidecove/actions).
6. Submitting to the Chrome Web Store is a manual step in the developer dashboard, after the GitHub release exists. Upload the zip, paste the title, summary and description from `docs/store-listing.txt`, and check the screenshots as step 3 says. A pull request that adds or changes a feature edits `docs/store-listing.txt` in the same change; at release, check it against the CHANGELOG section and fix anything stale before pasting.

Every pull request also runs the workflow's build as a **Release dry run**, so a broken release shows up before anything is tagged. Release tags cannot be moved or deleted once pushed. Only `vX.Y.Z` tags start a release: Chrome versions are numbers only, so there are no `-rc` or `-beta` prereleases.
