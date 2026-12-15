import { createServer } from 'node:http';
import puppeteer from 'puppeteer';
import { openSidebar } from './helpers/extension-helper.js';
import {
    cases,
    createWorkSpace,
    dist,
    folders,
    install,
    installPrevious,
    manifestVersion,
    snapshot,
    updateVersion,
    useUpgradeFolders
} from './helpers/upgrade.js';

// Chrome installs an extension update while the browser runs, once the service worker is idle;
// most people get updates this way rather than at a restart. It clears session storage, but every
// tab keeps its id. Here the new files go into the extension's folder and DevTools loads that folder
// again (Extensions.loadUnpacked), which for an unpacked extension is the same update: the same id,
// the new worker, session storage cleared, everything else kept. chrome.runtime.reload() does not
// do: in Chrome for Testing it leaves an extension loaded with --load-extension unreachable.
useUpgradeFolders();

let server, base;
beforeAll(async () => {
    server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('Connection', 'close');
        res.end(`<title>Page ${req.url.slice(1)}</title>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise(resolve => server.close(resolve)));

const PATHS = ['mid-home', 'mid-work', 'mid-pin'];

// Chrome with the extension loaded through DevTools, so the test can load its folder again later.
async function launchUpdatable() {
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

// Where each page's tab is: its id, its space and section, its custom name and its favorite link.
const layout = (page, base) =>
    page.evaluate(
        async (base, paths) => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const { tabNameOverridesById = {}, pinnedTabStatesById = {} } = await chrome.storage.local.get([
                'tabNameOverridesById',
                'pinnedTabStatesById'
            ]);
            const result = {};
            for (const path of paths) {
                const [tab] = await chrome.tabs.query({ url: `${base}/${path}` });
                const space = spaces.find(s =>
                    ['spaceBookmarks', 'temporaryTabs'].some(key => s[key].includes(tab?.id))
                );
                result[path] = {
                    tabId: tab?.id,
                    space: space?.name,
                    section: space && ['spaceBookmarks', 'temporaryTabs'].find(key => space[key].includes(tab.id)),
                    name: tabNameOverridesById[tab?.id]?.name ?? null,
                    bookmarkId: pinnedTabStatesById[tab?.id]?.bookmarkId ?? null
                };
            }
            return result;
        },
        base,
        PATHS
    );

test.each(cases)(
    'a profile from %s keeps its tabs, names, favorite links and archive when it updates while Chrome runs',
    async (_, previous) => {
        installPrevious(previous);
        const { browser, extensionId } = await launchUpdatable();
        try {
            let page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(previous) });
            await createWorkSpace(page);
            const workId = await page.evaluate(async base => {
                const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                const homeId = spaces.find(s => s.name !== 'Work').id;
                const workId = spaces.find(s => s.name === 'Work').id;
                // Three pages in this window (the panel pins only tabs of its own window).
                const tabs = {};
                for (const path of ['mid-home', 'mid-work', 'mid-pin']) {
                    tabs[path] = await chrome.tabs.create({ url: `${base}/${path}`, active: false });
                    for (let i = 0; i < 100 && (await chrome.tabs.get(tabs[path].id)).status !== 'complete'; i++)
                        await sleep(100);
                }
                for (const [path, spaceId] of [
                    ['mid-home', homeId],
                    ['mid-work', workId],
                    ['mid-pin', workId]
                ])
                    await chrome.runtime.sendMessage({
                        type: 'spaceStore',
                        action: 'assign',
                        tabId: tabs[path].id,
                        spaceId
                    });
                const { tabNameOverridesById = {} } = await chrome.storage.local.get('tabNameOverridesById');
                await chrome.storage.local.set({
                    tabNameOverridesById: {
                        ...tabNameOverridesById,
                        [tabs['mid-work'].id]: { name: 'Renamed work page', originalDomain: '127.0.0.1' }
                    },
                    // An archived page, in the shape every release saves.
                    archivedTabs: [
                        { url: 'https://example.com/archived', name: 'Archived page', spaceId: workId, archivedAt: 1 }
                    ]
                });
                await chrome.runtime.sendMessage({ command: 'toggleSpacePin', tabId: tabs['mid-pin'].id });
                return workId;
            }, base);
            // The pin is made, and each tab's record is saved with its name and favorite link.
            await page.waitForFunction(
                async base => {
                    const { spaceTabSnapshot = [] } = await chrome.storage.local.get('spaceTabSnapshot');
                    const at = path => spaceTabSnapshot.find(record => record.url === `${base}/${path}`);
                    return at('mid-home') && at('mid-work')?.nameOverride && at('mid-pin')?.pinnedState;
                },
                { polling: 100, timeout: 15000 },
                base
            );
            const before = { data: await snapshot(page), tabs: await layout(page, base) };
            expect(before.tabs).toEqual({
                'mid-home': expect.objectContaining({ space: before.data.spaces.find(s => s.id !== workId).name }),
                'mid-work': expect.objectContaining({
                    space: 'Work',
                    section: 'temporaryTabs',
                    name: 'Renamed work page'
                }),
                'mid-pin': expect.objectContaining({
                    space: 'Work',
                    section: 'spaceBookmarks',
                    bookmarkId: expect.any(String)
                })
            });
            // Something only this session knows, to show the update clears session storage.
            await page.evaluate(() => chrome.storage.session.set({ beforeUpdate: true }));

            const updatedVersion = updateVersion(manifestVersion(folders.extensionDir));
            install(dist, updatedVersion);
            expect((await browser.installExtension(folders.extensionDir)).id).toBe(extensionId);
            // The old panel page closed with the old version.
            page = await openSidebar(browser, extensionId);
            await page.waitForFunction(
                async version =>
                    (await chrome.runtime.sendMessage({ action: 'workerVersion' }).catch(() => null))?.version ===
                    version,
                { polling: 200, timeout: 20000 },
                updatedVersion
            );
            expect(await page.evaluate(() => chrome.runtime.getManifest().version)).toBe(updatedVersion);
            expect(await page.evaluate(() => chrome.storage.session.get('beforeUpdate'))).toEqual({});

            // Today: each tab is filed again from its saved record, so it keeps its id, its space and
            // section, its custom name and its favorite link; spaces, favorites, settings and the
            // archive are unchanged.
            await page.waitForFunction(
                async (base, paths) => {
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const tabs = await Promise.all(paths.map(path => chrome.tabs.query({ url: `${base}/${path}` })));
                    return tabs.every(
                        ([tab]) => tab && spaces.some(s => s.temporaryTabs.concat(s.spaceBookmarks).includes(tab.id))
                    );
                },
                { polling: 100, timeout: 15000 },
                base,
                PATHS
            );
            expect(await layout(page, base)).toEqual(before.tabs);
            expect(await snapshot(page)).toEqual(before.data);
        } finally {
            await browser.close();
        }
    },
    120000
);
