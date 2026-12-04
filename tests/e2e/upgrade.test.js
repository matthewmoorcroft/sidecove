import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';
import {
    cases,
    createWorkSpace,
    folders,
    installPrevious,
    installUpdate,
    manifestVersion,
    newer,
    snapshot,
    updateVersion,
    useUpgradeFolders
} from './helpers/upgrade.js';

// Updating keeps every space, favorite and setting. Each test installs an earlier release
// (helpers/upgrade.js), uses it, closes Chrome, puts this build in its place and starts Chrome
// again on the same profile.
// The first release whose saved tab records note each tab's window and place.
const RECORDS_WITH_WINDOW = '1.4.1';

useUpgradeFolders();

test.each(cases)('a profile from %s keeps its spaces, favorites and settings after updating', async (_, previous) => {
    installPrevious(previous);
    const previousVersion = manifestVersion(folders.extensionDir);
    let { browser, extensionId } = await launchBrowserWithExtension({
        extensionPath: folders.extensionDir,
        userDataDir: folders.profileDir
    });
    let page, before;
    try {
        page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(previous) });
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
            // An archived page, in the shape every release saves.
            await chrome.storage.local.set({
                archivedTabs: [
                    { url: 'https://example.com/archived', name: 'Archived page', spaceId: work.id, archivedAt: 1 }
                ]
            });
        });
        before = await snapshot(page);
        expect(before.spaces.map(space => space.name)).toEqual(expect.arrayContaining(['Home', 'Work']));
        expect(before.archive.map(entry => entry.url)).toEqual(['https://example.com/archived']);
    } finally {
        await browser.close();
    }

    const updatedVersion = updateVersion(previousVersion);
    installUpdate(updatedVersion);
    ({ browser, extensionId } = await launchBrowserWithExtension({
        extensionPath: folders.extensionDir,
        userDataDir: folders.profileDir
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
        installPrevious(previous);
        let { browser, extensionId } = await launchBrowserWithExtension({
            extensionPath: folders.extensionDir,
            userDataDir: folders.profileDir
        });
        try {
            const page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(previous) });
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

        installUpdate(updateVersion(manifestVersion(folders.extensionDir)));
        ({ browser, extensionId } = await launchBrowserWithExtension({
            extensionPath: folders.extensionDir,
            userDataDir: folders.profileDir,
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
            installPrevious(previous);
            let { browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: folders.extensionDir,
                userDataDir: folders.profileDir
            });
            let before;
            try {
                const page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(previous) });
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

            installUpdate(updateVersion(manifestVersion(folders.extensionDir)));
            ({ browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: folders.extensionDir,
                userDataDir: folders.profileDir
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
            installPrevious(previous);
            let { browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: folders.extensionDir,
                userDataDir: folders.profileDir
            });
            let ids;
            try {
                const page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(previous) });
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
                    // A custom name on one tab, and a pinned tab of Work in this window (the panel
                    // pins only tabs of its own window).
                    const [named] = await chrome.tabs.query({ url: `${base}/up-work` });
                    const { tabNameOverridesById = {} } = await chrome.storage.local.get('tabNameOverridesById');
                    await chrome.storage.local.set({
                        tabNameOverridesById: {
                            ...tabNameOverridesById,
                            [named.id]: { name: 'Renamed work page', originalDomain: '127.0.0.1' }
                        }
                    });
                    const pin = await chrome.tabs.create({ url: `${base}/pin-work`, active: false });
                    for (let i = 0; i < 100 && (await chrome.tabs.get(pin.id)).status !== 'complete'; i++)
                        await sleep(100);
                    await chrome.runtime.sendMessage({
                        type: 'spaceStore',
                        action: 'assign',
                        tabId: pin.id,
                        spaceId: ids.workId
                    });
                    await chrome.runtime.sendMessage({ command: 'toggleSpacePin', tabId: pin.id });
                    return { ...ids, pinTabId: pin.id };
                }, base);
                // The pin is made: Work keeps the tab as a pinned tab, bound to a new bookmark.
                await page.waitForFunction(
                    async ({ pinTabId, workId }) => {
                        const { spaces, pinnedTabStatesById = {} } = await chrome.storage.local.get([
                            'spaces',
                            'pinnedTabStatesById'
                        ]);
                        return (
                            spaces.find(s => s.id === workId)?.spaceBookmarks.includes(pinTabId) &&
                            pinnedTabStatesById[pinTabId]?.bookmarkId
                        );
                    },
                    { polling: 100, timeout: 15000 },
                    ids
                );
                ids.pinBookmarkId = await page.evaluate(
                    async id =>
                        (await chrome.storage.local.get('pinnedTabStatesById')).pinnedTabStatesById[id].bookmarkId,
                    ids.pinTabId
                );
                // Each record saved, with the name and the pin, for the restart to bring back.
                await page.waitForFunction(
                    async base => {
                        const { spaceTabSnapshot = [] } = await chrome.storage.local.get('spaceTabSnapshot');
                        const at = path => spaceTabSnapshot.find(record => record.url === `${base}/${path}`);
                        return at('up-work')?.nameOverride && at('pin-work')?.pinnedState;
                    },
                    { polling: 100, timeout: 15000 },
                    base
                );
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

            installUpdate(updateVersion(manifestVersion(folders.extensionDir)));
            ({ browser, extensionId } = await launchBrowserWithExtension({
                extensionPath: folders.extensionDir,
                userDataDir: folders.profileDir,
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
                // The custom name and the pinned tab come back on the tabs Chrome restored.
                const kept = await page.evaluate(
                    async (base, workId) => {
                        const [named] = await chrome.tabs.query({ url: `${base}/up-work` });
                        const [pin] = await chrome.tabs.query({ url: `${base}/pin-work` });
                        const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                        const { tabNameOverridesById = {}, pinnedTabStatesById = {} } = await chrome.storage.local.get([
                            'tabNameOverridesById',
                            'pinnedTabStatesById'
                        ]);
                        return {
                            name: tabNameOverridesById[named.id]?.name,
                            pinned: spaces.find(s => s.id === workId).spaceBookmarks.includes(pin?.id),
                            bookmarkId: pinnedTabStatesById[pin?.id]?.bookmarkId
                        };
                    },
                    base,
                    ids.workId
                );
                expect(kept).toEqual({ name: 'Renamed work page', pinned: true, bookmarkId: ids.pinBookmarkId });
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
