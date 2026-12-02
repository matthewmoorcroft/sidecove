import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';

// Updating keeps every space, favorite and setting. An unpacked extension's ID comes from its
// folder, so the update replaces the files in one folder and reuses the profile.
// SIDECOVE_PREVIOUS_BUILD lists earlier builds' dist/ folders, separated by the path
// delimiter; CI sets it to the latest release and to 1.1.0. Without it, the current build
// is installed first, relabelled as FALLBACK_PREVIOUS_VERSION.
const FALLBACK_PREVIOUS_VERSION = '1.1.0';
// The first release whose saved tab records note each tab's window and place.
const RECORDS_WITH_WINDOW = '1.4.1';
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
const manifestVersion = dir => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;
const currentVersion = manifestVersion(dist);
const previousBuilds = (process.env.SIDECOVE_PREVIOUS_BUILD || '').split(path.delimiter).filter(Boolean);
// CI always provides real release builds; relabelling the current build there would hide a broken setup.
if (!previousBuilds.length && process.env.CI) {
    throw new Error('SIDECOVE_PREVIOUS_BUILD is empty in CI: the workflow did not build any earlier release.');
}
if (!previousBuilds.length) {
    console.warn(
        `SIDECOVE_PREVIOUS_BUILD is not set, so this relabels the current build as ${FALLBACK_PREVIOUS_VERSION} instead of installing a release.`
    );
}

const parts = version => version.split('.').map(Number);
const newer = (a, b) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
};
// Chrome only runs its update path for a higher version. Until the version is bumped for the
// next release, the latest release has this build's version, so the update is labelled one step up.
// A build older than the release would be a downgrade, which proves nothing about updating.
const updateVersion = previous => {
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

let root, extensionDir, profileDir;

function install(from, version = null) {
    fs.rmSync(extensionDir, { recursive: true, force: true });
    fs.cpSync(from, extensionDir, { recursive: true });
    if (version) {
        const manifestPath = path.join(extensionDir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, version }, null, 2));
    }
}

// Puts this build in place of the previous one, as an update.
function installUpdate(version) {
    install(dist, version);
    // Chrome keeps the service worker it cached for the profile when an unpacked folder is
    // replaced, so the new background code would not run. A store update installs the new
    // worker; dropping the cache gives the same here. Settings and bookmarks live elsewhere.
    fs.rmSync(path.join(profileDir, 'Default', 'Service Worker'), { recursive: true, force: true });
}

// Everything a user would lose: spaces, the bookmark tree under Sidecove, and settings.
const snapshot = page =>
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
            settings: await chrome.storage.sync.get(null)
        };
    });

// Makes a space called Work in the panel, in a way every release's panel supports.
async function createWorkSpace(page) {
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

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecove-upgrade-'));
    extensionDir = path.join(root, 'extension');
    profileDir = path.join(root, 'profile');
});

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

const cases = previousBuilds.length
    ? previousBuilds.map(dir => [manifestVersion(dir), dir])
    : [[`${FALLBACK_PREVIOUS_VERSION} (relabelled current build)`, null]];

test.each(cases)('a profile from %s keeps its spaces, favorites and settings after updating', async (_, previous) => {
    install(previous || dist, previous ? null : FALLBACK_PREVIOUS_VERSION);
    const previousVersion = manifestVersion(extensionDir);
    let { browser, extensionId } = await launchBrowserWithExtension({
        extensionPath: extensionDir,
        userDataDir: profileDir
    });
    let page, before;
    try {
        page = await openSidebar(browser, extensionId);
        expect(await page.evaluate(() => chrome.runtime.getManifest().version)).toBe(previousVersion);
        await createWorkSpace(page);
        await page.evaluate(async () => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const work = spaces.find(space => space.name === 'Work');
            const folder = await chrome.bookmarks.create({ parentId: work.bookmarkFolderId, title: 'Projects' });
            await chrome.bookmarks.create({
                parentId: folder.id,
                title: 'Roadmap',
                url: 'https://example.com/roadmap'
            });
            await chrome.bookmarks.create({
                parentId: work.bookmarkFolderId,
                title: 'Docs',
                url: 'https://example.com/docs'
            });
            await chrome.storage.sync.set({
                defaultSpaceName: 'Work',
                autoArchiveEnabled: true,
                autoArchiveIdleMinutes: 90
            });
        });
        before = await snapshot(page);
        expect(before.spaces.map(space => space.name)).toEqual(expect.arrayContaining(['Home', 'Work']));
    } finally {
        await browser.close();
    }

    const updatedVersion = updateVersion(previousVersion);
    installUpdate(updatedVersion);
    ({ browser, extensionId } = await launchBrowserWithExtension({
        extensionPath: extensionDir,
        userDataDir: profileDir
    }));
    try {
        page = await openSidebar(browser, extensionId);
        expect(await page.evaluate(() => chrome.runtime.getManifest().version)).toBe(updatedVersion);
        // Chrome can keep running the old worker; only the new one answers this.
        expect(await page.evaluate(() => chrome.runtime.sendMessage({ action: 'workerVersion' }))).toEqual({
            version: updatedVersion
        });
        expect(await snapshot(page)).toEqual(before);
        const chips = await page.$$eval('#spaceSwitcher button[data-space-id]', buttons =>
            buttons.map(button => button.textContent.trim())
        );
        expect(chips.some(text => text.endsWith('Work'))).toBe(true);
    } finally {
        await browser.close();
    }
});

// Favorites used to be Chrome pins with nothing saved behind them. With "Show tabs and favorites
// from all windows" on (the default), the update saves them as one list, each page once, even when
// two windows pin the same page; with it off, nothing is saved. The update restarts Chrome, which
// brings the pins back as it does when you continue where you left off.
describe('favorites saved on update', () => {
    let server, base;
    beforeAll(async () => {
        server = createServer((req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(`<title>Page ${req.url.slice(1)}</title>`);
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${server.address().port}`;
    });
    afterAll(() => new Promise(resolve => server.close(resolve)));

    const favoriteCases = [...cases.map(([label, dir]) => [label, 'on', dir]), [cases[0][0], 'off', cases[0][1]]];

    test.each(favoriteCases)('a profile from %s keeps its favorites, all windows %s', async (_, setting, previous) => {
        const on = setting === 'on';
        install(previous || dist, previous ? null : FALLBACK_PREVIOUS_VERSION);
        let { browser, extensionId } = await launchBrowserWithExtension({
            extensionPath: extensionDir,
            userDataDir: profileDir
        });
        try {
            const page = await openSidebar(browser, extensionId);
            await page.evaluate(
                async (base, on) => {
                    if (!on) await chrome.storage.sync.set({ showTabsFromAllWindows: false });
                    const other = await chrome.windows.create({ url: `${base}/plain`, focused: false });
                    for (const path of ['a', 'shared'])
                        await chrome.tabs.create({ url: `${base}/${path}`, pinned: true, active: false });
                    for (const path of ['shared', 'b'])
                        await chrome.tabs.create({ windowId: other.id, url: `${base}/${path}`, pinned: true });
                },
                base,
                on
            );
            await page.waitForFunction(
                async () => (await chrome.tabs.query({ pinned: true })).every(tab => tab.status === 'complete'),
                { polling: 100, timeout: 10000 }
            );
            // Give Chrome a moment to write the session it restores.
            await new Promise(resolve => setTimeout(resolve, 1500));
        } finally {
            await browser.close();
        }

        installUpdate(updateVersion(manifestVersion(extensionDir)));
        ({ browser, extensionId } = await launchBrowserWithExtension({
            extensionPath: extensionDir,
            userDataDir: profileDir,
            args: ['--restore-last-session']
        }));
        try {
            const page = await openSidebar(browser, extensionId);
            await page.waitForFunction(async () => (await chrome.tabs.query({ pinned: true })).length >= 4, {
                polling: 100,
                timeout: 15000
            });
            const savedUrls = () =>
                page.evaluate(async () =>
                    ((await chrome.storage.local.get('savedFavorites')).savedFavorites || []).map(f => f.url).sort()
                );
            if (on) {
                const expected = ['a', 'b', 'shared'].map(path => `${base}/${path}`);
                await page.waitForFunction(
                    async expected => {
                        const list = (await chrome.storage.local.get('savedFavorites')).savedFavorites || [];
                        return JSON.stringify(list.map(f => f.url).sort()) === JSON.stringify(expected);
                    },
                    { polling: 100, timeout: 10000 },
                    expected
                );
                await page.waitForFunction(
                    () => document.querySelectorAll('#pinnedFavicons .pinned-favicon[data-favorite-id]').length === 3,
                    { polling: 100, timeout: 10000 }
                );
                // Settled, it is still each page once.
                await new Promise(resolve => setTimeout(resolve, 1000));
                expect(await savedUrls()).toEqual(expected);
            } else {
                await new Promise(resolve => setTimeout(resolve, 2000));
                expect(await savedUrls()).toEqual([]);
                expect(await page.evaluate(() => chrome.storage.local.get('savedFavorites'))).toEqual({});
                expect(await page.$$('#pinnedFavicons .saved-favorite')).toHaveLength(0);
            }
        } finally {
            await browser.close();
        }
    });

    // Updating changes none of the data, and from then on closing a window reopens its pages as
    // tabs in the window that stays.
    test.each(cases)(
        'a profile from %s keeps its data and reopens a closed window after updating',
        async (_, previous) => {
            install(previous || dist, previous ? null : FALLBACK_PREVIOUS_VERSION);
            let { browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: extensionDir,
                userDataDir: profileDir
            });
            let before;
            try {
                const page = await openSidebar(browser, extensionId);
                await page.evaluate(async () => {
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    await chrome.bookmarks.create({
                        parentId: spaces[0].bookmarkFolderId,
                        title: 'Docs',
                        url: 'https://example.com/docs'
                    });
                });
                before = await snapshot(page);
            } finally {
                await browser.close();
            }

            installUpdate(updateVersion(manifestVersion(extensionDir)));
            ({ browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: extensionDir,
                userDataDir: profileDir
            }));
            try {
                const page = await openSidebar(browser, extensionId);
                expect(await snapshot(page)).toEqual(before);
                const closedUrl = `${base}/after-update`;
                const mainWindowId = await page.evaluate(async () => (await chrome.windows.getCurrent()).id);
                const windowId = await page.evaluate(async url => {
                    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
                    const win = await chrome.windows.create({ url, focused: false });
                    for (let i = 0; i < 100; i++) {
                        const [tab] = await chrome.tabs.query({ windowId: win.id });
                        const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                        if (tab?.status === 'complete' && spaces.some(s => s.temporaryTabs.includes(tab.id))) break;
                        await sleep(100);
                    }
                    return win.id;
                }, closedUrl);
                await page.evaluate(id => chrome.windows.remove(id), windowId);
                await page.waitForFunction(
                    async (url, mainWindowId) => {
                        const [tab] = await chrome.tabs.query({ url });
                        return tab?.windowId === mainWindowId;
                    },
                    { polling: 100, timeout: 10000 },
                    closedUrl,
                    mainWindowId
                );
                expect(await snapshot(page)).toEqual(before);
            } finally {
                await browser.close();
            }
        }
    );

    // The tabs' saved records changed shape in 1.4.1 (each also notes its window and place). A profile
    // saved by an earlier release has the old records, and one saved by 1.4.1 or later the new ones;
    // either way, after updating and restarting, each tab is back in its space, and the next save
    // writes the new shape.
    test.each(cases)(
        'a profile from %s brings each tab back to its space after updating and restarting',
        async (_, previous) => {
            install(previous || dist, previous ? null : FALLBACK_PREVIOUS_VERSION);
            let { browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: extensionDir,
                userDataDir: profileDir
            });
            let ids;
            try {
                const page = await openSidebar(browser, extensionId);
                await createWorkSpace(page);
                ids = await page.evaluate(async base => {
                    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const ids = {
                        homeId: spaces.find(s => s.name !== 'Work').id,
                        workId: spaces.find(s => s.name === 'Work').id
                    };
                    for (const [paths, spaceId] of [
                        [['up-work', 'up-same'], ids.workId],
                        [['up-home', 'up-same'], ids.homeId]
                    ]) {
                        const win = await chrome.windows.create({
                            url: paths.map(path => `${base}/${path}`),
                            focused: false
                        });
                        for (let i = 0; i < 100; i++) {
                            const tabs = await chrome.tabs.query({ windowId: win.id });
                            if (tabs.length === paths.length && tabs.every(tab => tab.status === 'complete')) break;
                            await sleep(100);
                        }
                        for (const tab of await chrome.tabs.query({ windowId: win.id }))
                            await chrome.runtime.sendMessage({
                                type: 'spaceStore',
                                action: 'assign',
                                tabId: tab.id,
                                spaceId
                            });
                    }
                    return ids;
                }, base);
                // Give Chrome a moment to write the session it restores.
                await new Promise(resolve => setTimeout(resolve, 1500));
                const saved = await page.evaluate(
                    async () => (await chrome.storage.local.get('spaceTabSnapshot')).spaceTabSnapshot
                );
                const records = saved.filter(record => record.url.includes('/up-'));
                expect(records).toHaveLength(4);
                // Prove which shape the update starts from, so both shapes are shown to come back.
                if (previous) {
                    const newShape = !newer(RECORDS_WITH_WINDOW, manifestVersion(previous));
                    expect(records.map(record => Number.isInteger(record.windowId))).toEqual(
                        records.map(() => newShape)
                    );
                    expect(records.map(record => Number.isInteger(record.index))).toEqual(records.map(() => newShape));
                }
            } finally {
                await browser.close();
            }

            installUpdate(updateVersion(manifestVersion(extensionDir)));
            ({ browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: extensionDir,
                userDataDir: profileDir,
                args: ['--restore-last-session']
            }));
            try {
                const page = await openSidebar(browser, extensionId);
                const urls = ['up-work', 'up-home', 'up-same'].map(path => `${base}/${path}`);
                await page.waitForFunction(
                    async urls => (await Promise.all(urls.map(url => chrome.tabs.query({ url })))).every(t => t.length),
                    { polling: 100, timeout: 15000 },
                    urls
                );
                await new Promise(resolve => setTimeout(resolve, 2500));
                const owners = await page.evaluate(async urls => {
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const ownerOf = id => spaces.find(s => s.temporaryTabs.includes(id))?.id;
                    const [work, home, same] = await Promise.all(urls.map(url => chrome.tabs.query({ url })));
                    return {
                        work: work.map(tab => ownerOf(tab.id)),
                        home: home.map(tab => ownerOf(tab.id)),
                        same: same.map(tab => ownerOf(tab.id)).sort()
                    };
                }, urls);
                expect(owners).toEqual({
                    work: [ids.workId],
                    home: [ids.homeId],
                    same: [ids.homeId, ids.workId].sort()
                });
                const saved = await page.evaluate(
                    async () => (await chrome.storage.local.get('spaceTabSnapshot')).spaceTabSnapshot
                );
                expect(
                    saved
                        .filter(record => record.url.includes('/up-'))
                        .every(record => Number.isInteger(record.windowId))
                ).toBe(true);
            } finally {
                await browser.close();
            }
        },
        120000
    );
});
