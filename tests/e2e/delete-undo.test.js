import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';

// Delete Folder and Delete Space offer Undo, which brings back what they removed.
let browser, page, server, base;

const request = (action, args = {}) =>
    page.evaluate(
        async (action, args) => {
            const response = await chrome.runtime.sendMessage({ type: 'spaceStore', action, ...args });
            if (!response.success) throw new Error(response.error);
            return response.spaces;
        },
        action,
        args
    );
const children = id => page.evaluate(async id => (await chrome.bookmarks.getChildren(id)).map(n => n.title), id);
const pressUndo = async text => {
    await page.waitForFunction(text => document.querySelector('#undoToast')?.textContent.includes(text), {}, text);
    await page.$eval('#undoToast .undo-toast-button', button => button.click());
};

beforeAll(async () => {
    // /slow answers after 8 seconds, so a tab opened on it is still loading, with no address yet.
    server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        const reply = () => res.end(`<title>${req.url}</title>`);
        if (req.url.startsWith('/slow')) setTimeout(reply, 8000);
        else reply();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    const launched = await launchBrowserWithExtension();
    browser = launched.browser;
    page = await openSidebar(browser, launched.extensionId);
    page.on('dialog', dialog => dialog.accept());
});
afterAll(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

test('Undo after Delete Folder brings the folder back in its place, with its favorites and its icon', async () => {
    const [space] = await request('get');
    const ids = await page.evaluate(async parentId => {
        const before = await chrome.bookmarks.create({ parentId, title: 'Before', url: 'https://before.test/' });
        const folder = await chrome.bookmarks.create({ parentId, title: 'Reading' });
        await chrome.bookmarks.create({ parentId: folder.id, title: 'Article', url: 'https://article.test/' });
        const inner = await chrome.bookmarks.create({ parentId: folder.id, title: 'Later' });
        await chrome.bookmarks.create({ parentId: inner.id, title: 'Deep', url: 'https://deep.test/' });
        await chrome.bookmarks.create({ parentId, title: 'After', url: 'https://after.test/' });
        await chrome.storage.local.set({ [`folderIcon:${folder.id}`]: '⭐' });
        return { before: before.id, folder: folder.id };
    }, space.bookmarkFolderId);
    const folderRow = `.space.active .folder[data-bookmark-id="${ids.folder}"]`;
    await page.waitForSelector(folderRow);
    const order = await children(space.bookmarkFolderId);

    await page.$eval(`${folderRow} > .folder-header`, header =>
        header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    );
    await page.waitForFunction(() =>
        [...document.querySelectorAll('.context-menu .context-menu-item')].some(i => i.textContent === 'Delete Folder')
    );
    await page.evaluate(() =>
        [...document.querySelectorAll('.context-menu .context-menu-item')]
            .find(i => i.textContent === 'Delete Folder')
            .click()
    );
    await page.waitForFunction(sel => !document.querySelector(sel), {}, folderRow);
    expect(await children(space.bookmarkFolderId)).toEqual(order.filter(title => title !== 'Reading'));

    await pressUndo('Deleted folder "Reading"');
    await page.waitForFunction(
        async parentId => (await chrome.bookmarks.getChildren(parentId)).some(n => n.title === 'Reading'),
        { polling: 100, timeout: 5000 },
        space.bookmarkFolderId
    );
    expect(await children(space.bookmarkFolderId)).toEqual(order);
    const restored = await page.evaluate(async parentId => {
        const [folder] = (await chrome.bookmarks.getChildren(parentId)).filter(n => n.title === 'Reading');
        const [tree] = await chrome.bookmarks.getSubTree(folder.id);
        const icon = (await chrome.storage.local.get(`folderIcon:${folder.id}`))[`folderIcon:${folder.id}`];
        const names = node => [node.title, ...(node.children || []).flatMap(names)];
        return { names: names(tree), icon };
    }, space.bookmarkFolderId);
    expect(restored).toEqual({ names: ['Reading', 'Article', 'Later', 'Deep'], icon: '⭐' });
    await page.waitForSelector(`.space.active .folder .folder-title`);
});

test('Undo after Delete Space brings the space back with its id, its favorites and its open tabs, also one still loading', async () => {
    const { spaceId } = await page.evaluate(async () => {
        const [first] = (await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' })).spaces;
        const [folder] = await chrome.bookmarks.get(first.bookmarkFolderId);
        const created = await chrome.bookmarks.create({ parentId: folder.parentId, title: 'Undo me' });
        await chrome.bookmarks.create({ parentId: created.id, title: 'Kept favorite', url: 'https://favorite.test/' });
        for (let i = 0; i < 50; i++) {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const space = spaces.find(s => s.bookmarkFolderId === created.id);
            if (space) return { spaceId: space.id, folderId: created.id };
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw new Error('The new space did not appear');
    });
    const openTab = await page.evaluate(
        async (spaceId, url) => {
            const tab = await chrome.tabs.create({ url, active: false });
            await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'assign', tabId: tab.id, spaceId });
            return tab.id;
        },
        spaceId,
        `${base}/slow#space-tab`
    );
    await page.reload();
    // Delete closes the tabs the panel lists for the space, so let the panel finish loading
    // them first; the button is drawn a moment before that.
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', { polling: 50 });
    await page.waitForSelector(`.space[data-space-id="${spaceId}"] .delete-space-btn`);
    await page.$eval(`.space[data-space-id="${spaceId}"] .delete-space-btn`, el => el.click());
    await page.waitForFunction(
        async id => !(await chrome.storage.local.get('spaces')).spaces.some(s => s.id === id),
        { polling: 100 },
        spaceId
    );
    expect(
        await page.evaluate(
            id =>
                chrome.tabs.get(id).then(
                    () => true,
                    () => false
                ),
            openTab
        )
    ).toBe(false);

    await pressUndo('Deleted space "Undo me"');
    await page.waitForFunction(
        async id => {
            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            const space = spaces.find(s => s.id === id);
            return space && space.bookmarkFolderId && space.temporaryTabs.length === 1;
        },
        { polling: 100, timeout: 10000 },
        spaceId
    );
    const back = await page.evaluate(async id => {
        const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
        const space = spaces.find(s => s.id === id);
        const [folder] = await chrome.bookmarks.get(space.bookmarkFolderId);
        const favorites = (await chrome.bookmarks.getChildren(folder.id)).map(n => n.title);
        const [tab] = await Promise.all(space.temporaryTabs.map(tabId => chrome.tabs.get(tabId)));
        return { name: space.name, folder: folder.title, favorites, url: tab.url || tab.pendingUrl };
    }, spaceId);
    expect(back).toEqual({
        name: 'Undo me',
        folder: 'Undo me',
        favorites: ['Kept favorite'],
        url: `${base}/slow#space-tab`
    });
    await page.waitForSelector(`.space.active[data-space-id="${spaceId}"]`);
});
