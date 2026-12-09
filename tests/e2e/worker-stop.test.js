import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar, createSpace } from './helpers/extension-helper.js';
import { stopWorker } from './helpers/worker.js';

// Chrome can stop the service worker between any two steps of a flow (helpers/worker.js). Each
// test here stops it in the middle of one, then lets the next event or message start it again,
// and checks the flow ends as it does when the worker keeps running.
let server, base, browser, extensionId, page;
let spaceCount = 0;
const dialogs = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// The Undo window is 8 seconds and the worker adds half a second before it closes.
const AFTER_UNDO_WINDOW = 9500;

const url = path => `${base}/${path}`;
const ROWS = '.space.active [data-tab-type="temporary"] .tab[data-tab-id]';
const waitForRows = (p, count) =>
    p.waitForFunction(
        (selector, count) => document.querySelectorAll(selector).length === count,
        { polling: 100 },
        ROWS,
        count
    );
const isOpen = (p, id) =>
    p.evaluate(
        id =>
            chrome.tabs.get(id).then(
                () => true,
                () => false
            ),
        id
    );
const muted = (p, ids) =>
    p.evaluate(ids => Promise.all(ids.map(id => chrome.tabs.get(id).then(t => t.mutedInfo.muted))), ids);
const archived = p =>
    p.evaluate(async () =>
        ((await chrome.storage.local.get('archivedTabs')).archivedTabs || []).map(t => [t.url, t.spaceId])
    );
const spaces = p =>
    p.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' })).spaces);
const ownersOf = async (p, address) => {
    const ids = await p.evaluate(async address => (await chrome.tabs.query({ url: address })).map(t => t.id), address);
    return (await spaces(p)).filter(s => ids.some(id => s.temporaryTabs.includes(id))).map(s => s.name);
};
// Any answer means the worker is running again.
const wake = p => p.evaluate(() => chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' }));

async function openTab(p, spaceId, path) {
    const id = await p.evaluate(
        async address => (await chrome.tabs.create({ url: address, active: false })).id,
        url(path)
    );
    await p.waitForFunction(async id => (await chrome.tabs.get(id)).status === 'complete', { polling: 100 }, id);
    await p.evaluate(
        (tabId, spaceId) => chrome.runtime.sendMessage({ type: 'spaceStore', action: 'assign', tabId, spaceId }),
        id,
        spaceId
    );
    return id;
}

// A new space for each Clean All test, so one test's tabs never show in another's list.
async function newSpace() {
    const name = `Stopped ${++spaceCount}`;
    const sidebar = await createSpace(browser, extensionId, name);
    await sidebar.setViewport({ width: 360, height: 800 });
    const spaceId = (await spaces(sidebar)).find(s => s.name === name).id;
    return { sidebar, spaceId };
}

beforeAll(async () => {
    server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('Connection', 'close');
        res.end(`<title>${req.url.slice(1)}</title><p>${req.url}</p>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    ({ browser, extensionId } = await launchBrowserWithExtension());
    // An alert left open stops every Sidecove page, so the rest of the file would only time out.
    // Each one is closed at once and fails the test that raised it.
    const watch = async target => {
        const opened = await target.page().catch(() => null);
        opened?.on('dialog', dialog => {
            dialogs.push(`${dialog.type()}: ${dialog.message()}`);
            dialog.dismiss().catch(() => {});
        });
    };
    for (const target of browser.targets()) await watch(target);
    browser.on('targetcreated', watch);
    page = await openSidebar(browser, extensionId);
}, 60000);

afterEach(() => {
    const raised = dialogs.splice(0);
    expect(raised).toEqual([]);
});

afterAll(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

describe('Clean All', () => {
    const clickClear = p => p.$eval('.space.active .clean-tabs-btn', button => button.click());
    const clickUndo = p => p.$eval('#undoToast .undo-toast-button', button => button.click());

    test('a worker stopped during the Undo window still closes the cleared tabs when it starts again', async () => {
        const { sidebar, spaceId } = await newSpace();
        const ids = [await openTab(sidebar, spaceId, 'clear-one'), await openTab(sidebar, spaceId, 'clear-two')];
        await waitForRows(sidebar, 2);
        // On the sidebar's own tab, which Clean All never touches.
        await sidebar.bringToFront();
        await sleep(500);

        await clickClear(sidebar);
        await waitForRows(sidebar, 0);
        expect(await muted(sidebar, ids)).toEqual([true, true]);
        await stopWorker(browser, extensionId, sidebar);

        await sleep(AFTER_UNDO_WINDOW);
        await wake(sidebar);
        await sidebar.waitForFunction(
            async ids => (await chrome.tabs.query({})).every(t => !ids.includes(t.id)),
            { polling: 100, timeout: 10000 },
            ids
        );
        expect(await archived(sidebar)).toEqual(
            expect.arrayContaining([
                [url('clear-one'), spaceId],
                [url('clear-two'), spaceId]
            ])
        );
        await sidebar.close();
    }, 60000);

    test('Undo after the worker stopped brings back the same tabs, with their sound, and out of Archived', async () => {
        const { sidebar, spaceId } = await newSpace();
        const ids = [await openTab(sidebar, spaceId, 'undo-one'), await openTab(sidebar, spaceId, 'undo-two')];
        await waitForRows(sidebar, 2);
        await sidebar.bringToFront();
        await sleep(500);

        await clickClear(sidebar);
        await waitForRows(sidebar, 0);
        await stopWorker(browser, extensionId, sidebar);

        await clickUndo(sidebar);
        await waitForRows(sidebar, 2);
        expect(await muted(sidebar, ids)).toEqual([false, false]);
        expect(await archived(sidebar)).not.toContainEqual([url('undo-one'), spaceId]);
        expect(await archived(sidebar)).not.toContainEqual([url('undo-two'), spaceId]);
        // The close planned before the stop does not happen later.
        await sleep(AFTER_UNDO_WINDOW);
        expect(await isOpen(sidebar, ids[0])).toBe(true);
        expect(await isOpen(sidebar, ids[1])).toBe(true);
        await sidebar.close();
    }, 60000);
});

describe('the archive', () => {
    test('a tab archived and then restored, each while the worker was stopped, goes back to its space', async () => {
        const homeId = (await spaces(page)).find(s => s.name === 'Home').id;
        const tabId = await openTab(page, homeId, 'archive-stopped');

        await stopWorker(browser, extensionId, page);
        await page.evaluate(
            tabId => chrome.runtime.sendMessage({ type: 'archive', action: 'archiveTab', tabId }),
            tabId
        );
        expect(await isOpen(page, tabId)).toBe(false);
        expect(await archived(page)).toContainEqual([url('archive-stopped'), homeId]);

        await stopWorker(browser, extensionId, page);
        const entry = await page.evaluate(
            async address => (await chrome.storage.local.get('archivedTabs')).archivedTabs.find(t => t.url === address),
            url('archive-stopped')
        );
        await page.evaluate(async entry => {
            const { id: windowId } = await chrome.windows.getCurrent();
            return chrome.runtime.sendMessage({ type: 'archive', action: 'restore', entry, windowId });
        }, entry);
        await page.waitForFunction(
            address => chrome.tabs.query({ url: address }).then(tabs => tabs.length === 1),
            { polling: 100, timeout: 10000 },
            url('archive-stopped')
        );
        await page.waitForFunction(
            async (address, homeId) => {
                const [tab] = await chrome.tabs.query({ url: address });
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                return spaces.find(s => s.id === homeId).temporaryTabs.includes(tab.id);
            },
            { polling: 100, timeout: 10000 },
            url('archive-stopped'),
            homeId
        );
        expect(await ownersOf(page, url('archive-stopped'))).toEqual(['Home']);
        expect(await archived(page)).not.toContainEqual([url('archive-stopped'), homeId]);
    });
});

describe('saved favorites', () => {
    const savedUrls = p =>
        p.evaluate(async () =>
            ((await chrome.storage.local.get('savedFavorites')).savedFavorites || []).map(f => f.url)
        );

    test('a tab pinned while the worker was stopped is saved as a favorite, and closing it then keeps the favorite', async () => {
        await stopWorker(browser, extensionId, page);
        const tabId = await page.evaluate(
            async address => (await chrome.tabs.create({ url: address, pinned: true, active: false })).id,
            url('favorite-stopped')
        );
        await page.waitForFunction(
            async address =>
                ((await chrome.storage.local.get('savedFavorites')).savedFavorites || []).some(f => f.url === address),
            { polling: 100, timeout: 10000 },
            url('favorite-stopped')
        );

        await stopWorker(browser, extensionId, page);
        await page.evaluate(id => chrome.tabs.remove(id), tabId);
        await wake(page);
        // Give a wrong removal time to happen before checking it did not.
        await sleep(1500);
        expect((await savedUrls(page)).filter(address => address === url('favorite-stopped'))).toHaveLength(1);
    });
});

describe('auto-archive', () => {
    afterAll(() => page.evaluate(() => chrome.storage.sync.set({ autoArchiveEnabled: false })));

    test('the alarm wakes a stopped worker, which archives an idle tab and keeps an idle favorite open', async () => {
        const home = (await spaces(page)).find(s => s.name === 'Home');
        const idle = await openTab(page, home.id, 'idle-tab');
        const favorite = await openTab(page, home.id, 'idle-favorite');
        // The favorite is a bookmark under Sidecove, which auto-archive must never close.
        await page.evaluate(
            (parentId, address) => chrome.bookmarks.create({ parentId, title: 'Idle favorite', url: address }),
            home.bookmarkFolderId,
            url('idle-favorite')
        );
        await page.evaluate(
            async (ids, idleSince) => {
                await chrome.storage.sync.set({ autoArchiveEnabled: true, autoArchiveIdleMinutes: 60 });
                const { tabLastActivity = {} } = await chrome.storage.local.get('tabLastActivity');
                for (const id of ids) tabLastActivity[id] = idleSince;
                await chrome.storage.local.set({ tabLastActivity });
            },
            [idle, favorite],
            Date.now() - 2 * 60 * 60 * 1000
        );
        await sleep(500);

        // The check runs on its alarm; this one fires in a moment, with the worker stopped.
        await page.evaluate(() => chrome.alarms.create('autoArchiveTabsAlarm', { when: Date.now() + 2000 }));
        await stopWorker(browser, extensionId, page);

        await page.waitForFunction(
            id =>
                chrome.tabs.get(id).then(
                    () => false,
                    () => true
                ),
            { polling: 200, timeout: 20000 },
            idle
        );
        expect(await archived(page)).toContainEqual([url('idle-tab'), home.id]);
        expect(await isOpen(page, favorite)).toBe(true);
        expect(await archived(page)).not.toContainEqual([url('idle-favorite'), home.id]);
    }, 60000);
});
