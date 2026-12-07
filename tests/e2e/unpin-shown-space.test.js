import { launchBrowserWithExtension, openSidebar, getBackgroundServiceWorker } from './helpers/extension-helper.js';

// A top-bar favorite pinned in one space and unpinned in Chrome's tab strip while another space is
// shown goes to the space shown, whether or not the side panel is open.
let browser, extensionId, page, home, elsewhere;

// The space store's answer, from a Sidecove page.
const spacesFrom = target =>
    target.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' })).spaces);
const listedIn = (spaces, tabId) =>
    spaces
        .filter(space => space.temporaryTabs.includes(tabId))
        .map(space => space.id)
        .join();

beforeAll(async () => {
    ({ browser, extensionId } = await launchBrowserWithExtension());
    page = await openSidebar(browser, extensionId);
    ({ home, elsewhere } = await page.evaluate(async () => {
        const request = async (action, args = {}) => {
            const response = await chrome.runtime.sendMessage({ type: 'spaceStore', action, ...args });
            if (!response.success) throw new Error(response.error);
            return response.spaces;
        };
        const spaces = await request('get');
        const [folder] = await chrome.bookmarks.get(spaces[0].bookmarkFolderId);
        await chrome.bookmarks.create({ parentId: folder.parentId, title: 'Elsewhere' });
        const next = await request('get');
        return { home: spaces[0].id, elsewhere: next.find(space => space.name === 'Elsewhere').id };
    }));
});
afterAll(async () => {
    await browser?.close();
});

// Pins a new tab in `home`, then shows `elsewhere` in the window; returns the pinned tab's id.
const pinInHomeThenShowElsewhere = (target, url) =>
    target.evaluate(
        async (home, elsewhere, url) => {
            const request = async (action, args = {}) => {
                const response = await chrome.runtime.sendMessage({ type: 'spaceStore', action, ...args });
                if (!response.success) throw new Error(response.error);
                return response.spaces;
            };
            const { id: windowId } = await chrome.windows.getCurrent();
            await request('activate', { windowId, spaceId: home });
            const pinned = await chrome.tabs.create({ url, pinned: true, active: false });
            for (let i = 0; i < 50; i++) {
                const spaces = await request('get');
                if (spaces.find(s => s.id === home)?.pinnedTabs.includes(pinned.id)) break;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            await request('activate', { windowId, spaceId: elsewhere });
            return pinned.id;
        },
        home,
        elsewhere,
        url
    );

test('with the side panel open, a favorite unpinned while another space is shown joins the space shown', async () => {
    const tabId = await pinInHomeThenShowElsewhere(page, 'https://example.com/#unpin-open');
    // The panel shows the other space, as a click on its icon does. The space was made from a
    // bookmark folder just before, so wait for the panel to draw its icon.
    await page.waitForSelector(`#spaceSwitcher button[data-space-id="${elsewhere}"]`);
    await page.evaluate(
        id => document.querySelector(`#spaceSwitcher button[data-space-id="${id}"]`).click(),
        elsewhere
    );
    await page.waitForSelector(`.space.active[data-space-id="${elsewhere}"]`);
    await page.evaluate(id => chrome.tabs.update(id, { pinned: false }), tabId);
    await page.waitForSelector(`.space.active[data-space-id="${elsewhere}"] .tab[data-tab-id="${tabId}"]`);
    await page.waitForFunction(
        async (id, elsewhere) => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            return spaces.find(s => s.id === elsewhere).temporaryTabs.includes(id);
        },
        { polling: 100, timeout: 5000 },
        tabId,
        elsewhere
    );
    expect(listedIn(await spacesFrom(page), tabId)).toBe(elsewhere);
});

test('with the side panel closed, a favorite unpinned while another space is shown joins the space shown', async () => {
    const tabId = await pinInHomeThenShowElsewhere(page, 'https://example.org/#unpin-closed');
    // A tab of the space shown, for Chrome to show once the panel's page is gone.
    const shownTab = await page.evaluate(async elsewhere => {
        const tab = await chrome.tabs.create({ url: 'https://example.net/#shown', active: false });
        await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'assign', tabId: tab.id, spaceId: elsewhere });
        return tab.id;
    }, elsewhere);
    await page.close();

    const worker = await getBackgroundServiceWorker(browser);
    await worker.evaluate(async id => chrome.tabs.update(id, { active: true }), shownTab);
    await worker.evaluate(async id => chrome.tabs.update(id, { pinned: false }), tabId);
    // The worker saves the spaces after each change; wait for this one.
    const filed = await worker.evaluate(
        async (id, elsewhere) => {
            for (let i = 0; i < 50; i++) {
                const { spaces = [] } = await chrome.storage.local.get('spaces');
                const space = spaces.find(s => s.temporaryTabs.includes(id));
                if (space) return space.id === elsewhere ? space.id : `${space.id} (not ${elsewhere})`;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            return null;
        },
        tabId,
        elsewhere
    );
    expect(filed).toBe(elsewhere);

    // The panel opened again lists it there too.
    page = await openSidebar(browser, extensionId);
    expect(listedIn(await spacesFrom(page), tabId)).toBe(elsewhere);
});
