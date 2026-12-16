// Installing an earlier release and updating it to this build, for the upgrade tests.
// An unpacked extension's ID comes from its folder, so an update replaces the files in one folder
// and reuses the profile.
// SIDECOVE_PREVIOUS_BUILD lists earlier builds' dist/ folders, separated by the path delimiter;
// `npm run test:e2e:local` sets it to the latest release and to 1.1.0. Without it, the current
// build is installed first, relabelled as FALLBACK_PREVIOUS_VERSION.
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

export const FALLBACK_PREVIOUS_VERSION = '1.1.0';
export const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../dist');
export const manifestVersion = dir => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;
const currentVersion = manifestVersion(dist);
export const previousBuilds = (process.env.SIDECOVE_PREVIOUS_BUILD || '').split(path.delimiter).filter(Boolean);
// CI always provides real release builds; relabelling the current build there would hide a broken setup.
if (!previousBuilds.length && process.env.CI) {
    throw new Error('SIDECOVE_PREVIOUS_BUILD is empty in CI: the workflow did not build any earlier release.');
}
if (!previousBuilds.length) {
    console.warn(
        `SIDECOVE_PREVIOUS_BUILD is not set, so this relabels the current build as ${FALLBACK_PREVIOUS_VERSION} instead of installing a release.`
    );
}

// [label, the release's dist/ folder or null for the relabelled current build], for test.each.
export const cases = previousBuilds.length
    ? previousBuilds.map(dir => [manifestVersion(dir), dir])
    : [[`${FALLBACK_PREVIOUS_VERSION} (relabelled current build)`, null]];

const parts = version => version.split('.').map(Number);
export const newer = (a, b) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
};
// Chrome only runs its update path for a higher version. Until the version is bumped for the
// next release, the latest release has this build's version, so the update is labelled one step up.
// A build older than the release would be a downgrade, which proves nothing about updating.
export const updateVersion = previous => {
    if (newer(currentVersion, previous)) return currentVersion;
    if (newer(previous, currentVersion)) {
        throw new Error(
            `This build (${currentVersion}) is older than release ${previous}; update the branch from main.`
        );
    }
    const next = parts(previous);
    if (next.length < 4) next.push(1);
    else next[3]++;
    return next.join('.');
};

// The extension folder and profile of the current test, new for each test.
export const folders = { root: null, extensionDir: null, profileDir: null };

/** Gives each test of the file its own extension folder and profile. */
export function useUpgradeFolders() {
    beforeEach(() => {
        folders.root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecove-upgrade-'));
        folders.extensionDir = path.join(folders.root, 'extension');
        folders.profileDir = path.join(folders.root, 'profile');
    });
    afterEach(() => {
        fs.rmSync(folders.root, { recursive: true, force: true });
    });
}

export function install(from, version = null) {
    fs.rmSync(folders.extensionDir, { recursive: true, force: true });
    fs.cpSync(from, folders.extensionDir, { recursive: true });
    if (version) {
        const manifestPath = path.join(folders.extensionDir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, version }, null, 2));
    }
}

/** Installs a case's release: its own build, or this build relabelled. */
export const installPrevious = previous => install(previous || dist, previous ? null : FALLBACK_PREVIOUS_VERSION);

// Puts this build in place of the previous one, as an update.
export const installUpdate = version => installBuild(dist, version);

// Puts any build's files in place as an update to the given version. A store rollback is this:
// an earlier build under a higher version.
export function installBuild(from, version) {
    install(from, version);
    // Chrome keeps the service worker it cached for the profile when an unpacked folder is
    // replaced, so the new background code would not run. A store update installs the new
    // worker; dropping the cache gives the same here. Settings and bookmarks live elsewhere.
    fs.rmSync(path.join(folders.profileDir, 'Default', 'Service Worker'), { recursive: true, force: true });
}

// A local server whose every path answers a small page titled after it, so tests need no network.
// pageServer.base is its address once the file's beforeAll has run.
export const pageServer = { base: null };

export function usePageServer() {
    let server;
    beforeAll(async () => {
        server = createServer((req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.setHeader('Connection', 'close');
            res.end(`<title>Page ${req.url.slice(1)}</title>`);
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        pageServer.base = `http://127.0.0.1:${server.address().port}`;
    });
    afterAll(() => new Promise(resolve => server.close(resolve)));
}

// After an update the worker files each open tab again; waits until every page's tab is in a space.
export const waitForFiledAgain = (page, base, paths) =>
    page.waitForFunction(
        async (base, paths) => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const tabs = await Promise.all(paths.map(path => chrome.tabs.query({ url: `${base}/${path}` })));
            return tabs.every(
                ([tab]) => tab && spaces.some(s => s.temporaryTabs.concat(s.spaceBookmarks).includes(tab.id))
            );
        },
        { polling: 100, timeout: 15000 },
        base,
        paths
    );

// Chrome with the extension loaded through DevTools, so the test can load its folder again later.
export async function launchUpdatable() {
    const browser = await puppeteer.launch({
        headless: process.env.HEADED === 'true' || process.env.DEBUG === 'true' ? false : 'new',
        pipe: true,
        enableExtensions: [folders.extensionDir],
        userDataDir: folders.profileDir,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080']
    });
    const worker = await browser.waitForTarget(
        target => target.type() === 'service_worker' && target.url().endsWith('/background.js'),
        { timeout: 20000 }
    );
    return { browser, extensionId: new URL(worker.url()).host };
}

// Makes a space called Work in the panel, in a way every release's panel supports.
export async function createWorkSpace(page) {
    await page.$eval('#addSpaceBtn', button => button.click());
    await page.$eval('#newSpaceName', input => {
        input.value = 'Work';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.$eval('#spaceColor', select => {
        select.value = 'blue';
    });
    await page.$eval('#createSpaceBtn', button => button.click());
    await page.waitForFunction(
        () => document.querySelector('#spaceSwitcher button.active')?.textContent.includes('Work'),
        { polling: 100 }
    );
}

// Everything a user would lose: spaces, the bookmark tree under Sidecove, settings and the archive.
export const snapshot = page =>
    page.evaluate(async () => {
        const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
        const [root] = (await chrome.bookmarks.search({ title: 'Sidecove' })).filter(node => !node.url);
        const tree = async id =>
            Promise.all(
                (await chrome.bookmarks.getChildren(id)).map(async node =>
                    node.url
                        ? { title: node.title, url: node.url }
                        : { title: node.title, children: await tree(node.id) }
                )
            );
        return {
            spaces: spaces.map(({ id, name, color, bookmarkFolderId }) => ({ id, name, color, bookmarkFolderId })),
            bookmarks: root ? await tree(root.id) : null,
            settings: await chrome.storage.sync.get(null),
            archive: (await chrome.storage.local.get('archivedTabs')).archivedTabs || []
        };
    });
