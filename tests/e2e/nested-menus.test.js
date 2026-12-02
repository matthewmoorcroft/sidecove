import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';

// Right-clicking a row that sits inside a folder opens that row's menu only, never the folder's
// menu as well. Every kind of row a folder can hold is right-clicked with the real mouse: a
// favorite with no open tab, an open tab, a row in a folder inside a folder, a multi-selection,
// and a folder inside a folder. Rows outside any folder are the control.
let server, base, browser, page, home, ids;

const folderRow = id => `.space.active .folder[data-bookmark-id="${id}"]`;
const rowFor = name => `.tab[data-url="${base}/${name}"]`;
const looseRow = name => `.space.active ${rowFor(name)}`;
const openMenus = () =>
    page.$$eval('body > .context-menu', menus =>
        menus.map(menu =>
            [...menu.querySelectorAll(':scope > .context-menu-item')].map(item => item.firstChild.textContent.trim())
        )
    );
const closeMenus = () => page.$$eval('body > .context-menu', menus => menus.forEach(menu => menu.remove()));

// A real right-click, as a person makes it. Both menus build after awaits, so after the first
// appears the panel gets a moment in which a second one would have appeared too.
async function rightClickOnly(selector) {
    const box = await (await page.$(selector)).boundingBox();
    await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + box.height / 2, { button: 'right' });
}

async function rightClick(selector) {
    await closeMenus();
    const element = await page.waitForSelector(selector);
    const box = await element.boundingBox();
    await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + box.height / 2, { button: 'right' });
    await page.waitForSelector('body > .context-menu .context-menu-item');
    await new Promise(resolve => setTimeout(resolve, 500));
    return openMenus();
}

const isTabMenu = labels => labels.includes('Copy Link');
const isFolderMenu = labels => labels.includes('Delete Folder');
const isBulkMenu = labels => labels.some(label => label.startsWith('New Folder with'));

beforeAll(async () => {
    server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('Connection', 'close');
        res.end(`<title>${req.url.slice(1)} page</title><p>${req.url}</p>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    const launched = await launchBrowserWithExtension();
    browser = launched.browser;
    page = await openSidebar(browser, launched.extensionId);
    // Side-panel shaped and tall enough that every row shows without scrolling.
    await page.setViewport({ width: 400, height: 1000 });
    await page.waitForSelector('.space.active');
    const { spaces } = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' }));
    home = spaces[0];

    ids = await page.evaluate(
        async ({ parentId, base }) => {
            const add = (parent, title, url) =>
                chrome.bookmarks.create({ parentId: parent, title, ...(url && { url }) });
            const loose = await add(parentId, 'Loose', `${base}/loose`);
            const outer = await add(parentId, 'Outer');
            await add(outer.id, 'Inside', `${base}/inside`);
            await add(outer.id, 'Opened', `${base}/opened`);
            await add(outer.id, 'Second', `${base}/second`);
            const inner = await add(outer.id, 'Inner');
            await add(inner.id, 'Deep', `${base}/deep`);
            return { loose: loose.id, outer: outer.id, inner: inner.id };
        },
        { parentId: home.bookmarkFolderId, base }
    );
    await page.waitForSelector(`${folderRow(ids.inner)} ${rowFor('deep')}`);
    // Open both folders, as a person would, so every row in them shows.
    for (const id of [ids.outer, ids.inner]) {
        if (await page.$eval(folderRow(id), el => el.classList.contains('collapsed'))) {
            await page.click(`${folderRow(id)} > .folder-header`);
        }
        await page.waitForSelector(`${folderRow(id)}:not(.collapsed)`);
    }

    // One favorite in the folder gets an open tab, the way a person opens it.
    await page.$eval(looseRow('opened'), row => row.click());
    await page.waitForSelector(`${folderRow(ids.outer)} ${rowFor('opened')}[data-tab-id]`);
    // And one ordinary tab sits in the space, outside every folder.
    await page.evaluate(url => chrome.tabs.create({ url, active: false }), `${base}/plain`);
    await page.waitForSelector(`.space.active .tab[data-url="${base}/plain"][data-tab-id]`);
    await page.bringToFront();
}, 60000);

afterAll(async () => {
    await browser?.close();
    server?.close();
});

describe('right-clicking a row inside a folder', () => {
    test('rows outside a folder open their own menu only', async () => {
        for (const name of ['loose', 'plain']) {
            const menus = await rightClick(looseRow(name));
            expect(menus).toHaveLength(1);
            expect(isTabMenu(menus[0])).toBe(true);
        }
    });

    test('a folder header opens the folder menu only', async () => {
        const menus = await rightClick(`${folderRow(ids.outer)} > .folder-header`);
        expect(menus).toHaveLength(1);
        expect(isFolderMenu(menus[0])).toBe(true);
    });

    test('a favorite with no open tab in a folder opens its own menu only', async () => {
        const menus = await rightClick(`${folderRow(ids.outer)} ${rowFor('inside')}`);
        expect(menus).toHaveLength(1);
        expect(isTabMenu(menus[0])).toBe(true);
    });

    test('an open tab in a folder opens its own menu only', async () => {
        const menus = await rightClick(`${folderRow(ids.outer)} ${rowFor('opened')}[data-tab-id]`);
        expect(menus).toHaveLength(1);
        expect(isTabMenu(menus[0])).toBe(true);
    });

    test('a row in a folder inside a folder opens its own menu only', async () => {
        const menus = await rightClick(`${folderRow(ids.inner)} ${rowFor('deep')}`);
        expect(menus).toHaveLength(1);
        expect(isTabMenu(menus[0])).toBe(true);
    });

    test('a folder inside a folder opens its own menu only', async () => {
        const menus = await rightClick(`${folderRow(ids.inner)} > .folder-header`);
        expect(menus).toHaveLength(1);
        expect(isFolderMenu(menus[0])).toBe(true);
    });

    test('a multi-selection inside a folder opens the selection menu only', async () => {
        await page.keyboard.down('Meta');
        await page.click(`${folderRow(ids.outer)} ${rowFor('inside')}`);
        await page.click(`${folderRow(ids.outer)} ${rowFor('second')}`);
        await page.keyboard.up('Meta');
        await page.waitForFunction(() => document.querySelectorAll('.space.active .tab.selected').length >= 2);
        const menus = await rightClick(`${folderRow(ids.outer)} ${rowFor('second')}`);
        expect(menus).toHaveLength(1);
        expect(isBulkMenu(menus[0])).toBe(true);
        // The first Escape closes the menu and keeps the selection, as on a Mac; the second
        // clears the selection.
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('body > .context-menu'));
        expect(await page.$$('.space.active .tab.selected')).toHaveLength(2);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.space.active .tab.selected'));
    });
});

describe('one menu at a time', () => {
    // The first menu opens below the second click, so it does not cover what is clicked next.
    test('right-clicking a folder while a row menu is open replaces that menu', async () => {
        await rightClick(looseRow('plain'));
        await rightClickOnly(`${folderRow(ids.outer)} > .folder-header`);
        await page.waitForFunction(() =>
            [...document.querySelectorAll('body > .context-menu .context-menu-item')].some(
                item => item.textContent.trim() === 'Delete Folder'
            )
        );
        await new Promise(resolve => setTimeout(resolve, 500));
        const menus = await openMenus();
        expect(menus).toHaveLength(1);
        expect(isFolderMenu(menus[0])).toBe(true);
    });

    test('right-clicking a row while a folder menu is open replaces that menu', async () => {
        await rightClick(`${folderRow(ids.inner)} > .folder-header`);
        await rightClickOnly(looseRow('loose'));
        await page.waitForFunction(() =>
            [...document.querySelectorAll('body > .context-menu .context-menu-item')].some(
                item => item.textContent.trim() === 'Copy Link'
            )
        );
        await new Promise(resolve => setTimeout(resolve, 500));
        const menus = await openMenus();
        expect(menus).toHaveLength(1);
        expect(isTabMenu(menus[0])).toBe(true);
    });

    test('two quick right-clicks leave the menu of the second one', async () => {
        for (const [first, second, isSecond] of [
            [`${folderRow(ids.inner)} > .folder-header`, looseRow('loose'), isTabMenu],
            [looseRow('plain'), `${folderRow(ids.outer)} > .folder-header`, isFolderMenu]
        ]) {
            await closeMenus();
            await rightClickOnly(first);
            await rightClickOnly(second);
            await page.waitForSelector('body > .context-menu .context-menu-item');
            await new Promise(resolve => setTimeout(resolve, 500));
            const menus = await openMenus();
            expect(menus).toHaveLength(1);
            expect(isSecond(menus[0])).toBe(true);
        }
    });

    test('right-clicking the same item again leaves one menu', async () => {
        for (const [selector, isOwn] of [
            [`${folderRow(ids.outer)} > .folder-header`, isFolderMenu],
            [`${folderRow(ids.outer)} ${rowFor('inside')}`, isTabMenu]
        ]) {
            await rightClick(selector);
            await rightClickOnly(selector);
            await page.waitForSelector('body > .context-menu .context-menu-item');
            await new Promise(resolve => setTimeout(resolve, 500));
            const menus = await openMenus();
            expect(menus).toHaveLength(1);
            expect(isOwn(menus[0])).toBe(true);
        }
    });

    // Empty space is the space's own, as in Arc: its menu replaces the row's or folder's.
    test('right-clicking empty space replaces the open menu with the space menu', async () => {
        // A point below the last row of the space's list, with no row, folder or header there.
        const point = await page.$eval('#spacesList', list => {
            const rect = list.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.bottom - 8 };
        });
        const hit = await page.evaluate(
            ({ x, y }) => document.elementFromPoint(x, y)?.closest('.tab, .folder, .space-header, button') ?? null,
            point
        );
        expect(hit).toBeNull();
        for (const selector of [
            `${folderRow(ids.outer)} > .folder-header`,
            `${folderRow(ids.outer)} ${rowFor('inside')}`
        ]) {
            await rightClick(selector);
            await page.mouse.click(point.x, point.y, { button: 'right' });
            await page.waitForFunction(() =>
                [...document.querySelectorAll('body > .context-menu .context-menu-item')].some(
                    item => item.firstChild.textContent.trim() === 'Rename Space…'
                )
            );
            await new Promise(resolve => setTimeout(resolve, 500));
            const menus = await openMenus();
            expect(menus).toHaveLength(1);
            expect(menus[0]).toContain('Rename Space…');
        }
    });
});
