import { createServer } from 'node:http';
import { openSidebar } from './helpers/extension-helper.js';
import {
    createWorkSpace,
    dist,
    folders,
    install,
    installBuild,
    launchUpdatable,
    manifestVersion,
    newer,
    previousBuilds,
    snapshot,
    updateVersion,
    useUpgradeFolders
} from './helpers/upgrade.js';

// A Chrome Web Store rollback publishes the previous release's files again under a higher version,
// so Chrome installs them as an update. This is that: a profile made on this build is updated to
// the latest earlier release's files, labelled one step up, and must keep what a user would lose.
// Without SIDECOVE_PREVIOUS_BUILD the earlier build is this one, which still checks the path.
useUpgradeFolders();

const latest = previousBuilds.reduce(
    (best, dir) => (!best || newer(manifestVersion(dir), manifestVersion(best)) ? dir : best),
    null
);
const rollbackTo = latest || dist;
const PATHS = ['back-home', 'back-work', 'back-pin'];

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

// Which space and section each page's tab is in.
const placed = page =>
    page.evaluate(
        async (base, paths) => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const result = {};
            for (const path of paths) {
                const [tab] = await chrome.tabs.query({ url: `${base}/${path}` });
                const space = spaces.find(s => ['spaceBookmarks', 'temporaryTabs'].some(k => s[k].includes(tab?.id)));
                result[path] = {
                    space: space?.name ?? null,
                    section: space ? ['spaceBookmarks', 'temporaryTabs'].find(k => space[k].includes(tab.id)) : null
                };
            }
            return result;
        },
        base,
        PATHS
    );

test(`rolling back to ${manifestVersion(rollbackTo)} keeps spaces, folders, favorites, settings, the archive and each tab's space`, async () => {
    install(dist);
    const { browser, extensionId } = await launchUpdatable();
    try {
        let page = await openSidebar(browser, extensionId);
        await createWorkSpace(page);
        await page.evaluate(
            async (base, paths) => {
                const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                const home = spaces.find(s => s.name !== 'Work');
                const work = spaces.find(s => s.name === 'Work');
                const tabs = {};
                for (const path of paths) {
                    tabs[path] = await chrome.tabs.create({ url: `${base}/${path}`, active: false });
                    for (let i = 0; i < 100 && (await chrome.tabs.get(tabs[path].id)).status !== 'complete'; i++)
                        await sleep(100);
                }
                for (const [path, space] of [
                    ['back-home', home],
                    ['back-work', work],
                    ['back-pin', work]
                ])
                    await chrome.runtime.sendMessage({
                        type: 'spaceStore',
                        action: 'assign',
                        tabId: tabs[path].id,
                        spaceId: space.id
                    });
                // A folder with a favorite, a setting and an archived page, in shapes every release saves.
                const folder = await chrome.bookmarks.create({ parentId: work.bookmarkFolderId, title: 'Reading' });
                await chrome.bookmarks.create({ parentId: folder.id, title: 'Article', url: `${base}/article` });
                await chrome.storage.sync.set({ invertTabOrder: true });
                await chrome.storage.local.set({
                    archivedTabs: [
                        { url: 'https://example.com/archived', name: 'Archived page', spaceId: work.id, archivedAt: 1 }
                    ]
                });
                await chrome.runtime.sendMessage({ command: 'toggleSpacePin', tabId: tabs['back-pin'].id });
            },
            base,
            PATHS
        );
        await page.waitForFunction(
            async base => {
                const { spaceTabSnapshot = [] } = await chrome.storage.local.get('spaceTabSnapshot');
                const at = path => spaceTabSnapshot.find(record => record.url === `${base}/${path}`);
                return at('back-home') && at('back-work') && at('back-pin')?.pinnedState;
            },
            { polling: 100, timeout: 15000 },
            base
        );
        const before = { data: await snapshot(page), tabs: await placed(page) };
        expect(before.tabs).toEqual({
            'back-home': { space: expect.any(String), section: 'temporaryTabs' },
            'back-work': { space: 'Work', section: 'temporaryTabs' },
            'back-pin': { space: 'Work', section: 'spaceBookmarks' }
        });

        const version = updateVersion(manifestVersion(dist));
        installBuild(rollbackTo, version);
        expect((await browser.installExtension(folders.extensionDir)).id).toBe(extensionId);
        page = await openSidebar(browser, extensionId, { legacyBuild: Boolean(latest) });
        await page.waitForFunction(
            async version =>
                (await chrome.runtime.sendMessage({ action: 'workerVersion' }).catch(() => null))?.version === version,
            { polling: 200, timeout: 20000 },
            version
        );
        // Each page's tab is filed again before the comparison.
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
        expect(await placed(page)).toEqual(before.tabs);
        expect(await snapshot(page)).toEqual(before.data);
    } finally {
        await browser.close();
    }
}, 120000);
