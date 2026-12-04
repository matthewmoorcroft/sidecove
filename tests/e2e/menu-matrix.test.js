import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar, createSpace } from './helpers/extension-helper.js';
import {
    POPUPS,
    closeAll,
    lastShowedPageMenu,
    openMenus,
    openPopupCount,
    pointIn,
    rightClick,
    rightClickAt,
    sleep,
    watchPageMenu
} from './helpers/menus.js';

// The panel's menus as one table: every kind of item, in every place it can sit, against every
// gesture that should open, replace or close a menu. After each gesture exactly one Sidecove menu
// is open, of the right kind, or none; Chrome's own page menu (Back, Reload, Inspect) never shows
// outside a text box. Everything is done with the real mouse and keyboard.
let server, base, browser, page, homeId, otherId, ids;

const folderRow = id => `.space.active .folder[data-bookmark-id="${id}"]`;
const rowFor = name => `.tab[data-url="${base}/${name}"]`;
const pinnedLoose = name => `.space.active .tabs-container[data-tab-type="pinned"] > ${rowFor(name)}`;
// The favorites bar at the top holds Chrome's pinned tabs, found by tab id.
const topIds = {};
const topIcon = name => `#pinnedFavicons .pinned-favicon[data-tab-id="${topIds[name]}"]`;
const pinTop = async name =>
    (topIds[name] = await page.evaluate(
        async url => (await chrome.tabs.create({ url, pinned: true, active: false })).id,
        `${base}/${name}`
    ));
const dimmedIcon = '#pinnedFavicons .pinned-favicon.saved-favorite';
// A point below the last row, beside any open menu, since a right-click on the menu is the menu's.
const emptyListPoint = () =>
    page.$eval('#spacesList', list => {
        const rect = list.getBoundingClientRect();
        const point = { x: rect.left + rect.width / 2, y: rect.bottom - 8 };
        const menu = document.querySelector('body > .context-menu')?.getBoundingClientRect();
        if (menu && point.x >= menu.left && point.x <= menu.right && point.y >= menu.top && point.y <= menu.bottom) {
            point.x = menu.left - rect.left > 24 ? menu.left - 12 : menu.right + 12;
        }
        return point;
    });
// The icon button shows only while the pointer is over the space's name, as for a person.
async function clickSpaceIcon() {
    const name = await pointIn(page, '.space.active .space-name');
    await page.mouse.move(name.x, name.y);
    await sleep(300);
    const icon = await pointIn(page, '.space.active .space-icon-button');
    await page.mouse.click(icon.x, icon.y);
}

const MENU = {
    tab: labels => labels.includes('Pin Tab'),
    pinned: labels => labels.includes('Unpin Tab'),
    saved: labels => labels.includes('Remove Bookmark') && !labels.includes('Close Tab'),
    folder: labels => labels.includes('Delete Folder'),
    // A favorite in the top bar: its tab, and its way out of the bar.
    favorite: labels => labels.includes('Close Tab') && labels.includes('Remove from Favorites'),
    // A favorite in the top bar with no tab in this window.
    dimmed: labels => labels.join() === 'Remove from Favorites',
    space: labels => labels.includes('Rename Space…')
};

// Each item kind in each place it can sit, and the menu it must open.
const TARGETS = [
    { name: 'an open tab', kind: 'tab', selector: () => `.space.active ${rowFor('plain')}[data-tab-id]` },
    {
        name: 'a favorite with an open tab',
        kind: 'pinned',
        selector: () => `${pinnedLoose('loose-open')}[data-tab-id]`
    },
    { name: 'a favorite with no open tab', kind: 'saved', selector: () => pinnedLoose('loose') },
    {
        name: 'a favorite with an open tab in a folder',
        kind: 'pinned',
        selector: () => `${folderRow(ids.outer)} ${rowFor('opened')}[data-tab-id]`
    },
    {
        name: 'a favorite with no open tab in a folder',
        kind: 'saved',
        selector: () => `${folderRow(ids.outer)} ${rowFor('inside')}`
    },
    {
        name: 'a row in a folder inside a folder',
        kind: 'saved',
        selector: () => `${folderRow(ids.inner)} ${rowFor('deep')}`
    },
    {
        name: "an open tab shown in a collapsed folder's strip",
        kind: 'pinned',
        selector: () => `${folderRow(ids.strip)} > .folder-collapsed-tabs ${rowFor('stripped')}`
    },
    { name: 'a folder', kind: 'folder', selector: () => `${folderRow(ids.outer)} > .folder-header` },
    { name: 'a folder inside a folder', kind: 'folder', selector: () => `${folderRow(ids.inner)} > .folder-header` },
    // 1.4.3 opened no menu here at all: the icon had no menu, and Chrome's page menu was gone.
    { name: 'a favorite in the top bar', kind: 'favorite', selector: () => topIcon('top') },
    { name: 'a favorite in the top bar with no open tab', kind: 'dimmed', selector: () => dimmedIcon },
    { name: 'the space header', kind: 'space', selector: () => '.space.active .space-header' },
    { name: "the space's chip", kind: 'space', selector: () => `#spaceSwitcher button[data-space-id="${homeId}"]` }
];

// Places with no Sidecove menu: a right-click there opens nothing and closes what is open.
const NO_MENU = [
    { name: 'the divider above Clear', point: () => pointIn(page, '.space.active .temp-header .divider-line') },
    { name: 'the Clear button', point: () => pointIn(page, '.space.active .clean-tabs-btn') },
    { name: 'the New Tab row', point: () => pointIn(page, '.space.active .new-tab-btn') },
    {
        name: 'the empty part of the favorites bar',
        // The icons stretch to fill the bar, so the empty part is the gap between two of them.
        point: async () => {
            const point = await page.$eval('#pinnedFavicons', bar => {
                const rect = bar.getBoundingClientRect();
                const y = rect.top + rect.height / 2;
                for (let x = rect.left + 1; x < rect.right; x++) {
                    const hit = document.elementFromPoint(x, y);
                    if (bar.contains(hit) && !hit.closest('.pinned-favicon')) return { x, y };
                }
                return null;
            });
            expect(point).not.toBeNull();
            return point;
        }
    },
    {
        name: 'the empty part of the navigation bar',
        point: () =>
            page.$eval('#navRow', bar => {
                const rect = bar.getBoundingClientRect();
                return { x: rect.right - 10, y: rect.top + rect.height / 2 };
            })
    }
];

// Right-clicks `selector` beside the open menu, as a person would: a right-click on the menu is
// the menu's. A long menu, such as a favorite's with no open tab, can cover the next row.
async function rightClickBeside(selector) {
    await page.waitForSelector(selector);
    const point = await page.$eval(selector, row => {
        const rect = row.getBoundingClientRect();
        const point = { x: rect.left + Math.min(40, rect.width / 2), y: rect.top + rect.height / 2 };
        const menu = document.querySelector('body > .context-menu')?.getBoundingClientRect();
        if (menu && point.x >= menu.left && point.x <= menu.right && point.y >= menu.top && point.y <= menu.bottom) {
            point.x = menu.left - rect.left > 12 ? rect.left + (menu.left - rect.left) / 2 : menu.right + 8;
        }
        return point;
    });
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await page.waitForSelector('body > .context-menu .context-menu-item', { timeout: 3000 });
    await sleep(500);
}

async function chooseItem(label) {
    const point = await page.$$eval(
        '#tab-context-menu > .context-menu-item',
        (items, label) => {
            const rect = items.find(item => item.firstChild.textContent.trim() === label).getBoundingClientRect();
            return { x: rect.left + 20, y: rect.top + rect.height / 2 };
        },
        label
    );
    await page.mouse.click(point.x, point.y);
}

async function expectOnly(kind) {
    const menus = await openMenus(page);
    expect(menus).toHaveLength(1);
    // The labels are part of the check, so a wrong menu shows which one opened.
    expect({ kind, labels: menus[0], right: MENU[kind](menus[0]) }).toEqual({ kind, labels: menus[0], right: true });
    expect(await openPopupCount(page)).toBe(1);
}

async function expectNone() {
    await page.waitForFunction(selector => !document.querySelector(selector), { timeout: 3000 }, POPUPS);
    await sleep(300);
    expect(await openPopupCount(page)).toBe(0);
}

// Switching space makes Sidecove open and activate tabs a moment later, which can put another tab in
// front of the panel; a hidden page draws no frames, so clicks on it hang. Bring it back after they land.
async function showPanel() {
    for (let attempt = 0; attempt < 2; attempt++) {
        await page.bringToFront();
        await sleep(500);
    }
    await page.waitForFunction(() => document.visibilityState === 'visible');
}

async function whileVisible(selector) {
    await page.waitForSelector(selector, { visible: true });
}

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
    const extensionId = launched.extensionId;

    // A second space, to switch to and to move to, then back to the first.
    const first = await openSidebar(browser, extensionId);
    await first.waitForSelector('.space.active');
    homeId = await first.$eval('.space.active', el => el.dataset.spaceId);
    await first.close();
    const other = await createSpace(browser, extensionId, 'Other');
    otherId = await other.evaluate(
        async () => (await chrome.storage.local.get('spaces')).spaces.find(s => s.name === 'Other').id
    );
    await other.$eval(`#spaceSwitcher button[data-space-id="${homeId}"]`, b => b.click());
    await other.waitForFunction(
        id => document.querySelector('.space.active')?.dataset.spaceId === id,
        { polling: 100 },
        homeId
    );
    const { spaces } = await other.evaluate(() => chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' }));
    const home = spaces.find(space => space.id === homeId);
    ids = await other.evaluate(
        async ({ parentId, base }) => {
            const add = (parent, title, url) =>
                chrome.bookmarks.create({ parentId: parent, title, ...(url && { url }) });
            await add(parentId, 'Loose', `${base}/loose`);
            await add(parentId, 'Loose open', `${base}/loose-open`);
            const spare = await add(parentId, 'Spare', `${base}/spare`);
            const outer = await add(parentId, 'Outer');
            await add(outer.id, 'Inside', `${base}/inside`);
            await add(outer.id, 'Opened', `${base}/opened`);
            await add(outer.id, 'Second', `${base}/second`);
            const inner = await add(outer.id, 'Inner');
            await add(inner.id, 'Deep', `${base}/deep`);
            const strip = await add(parentId, 'Strip');
            await add(strip.id, 'Stripped', `${base}/stripped`);
            await chrome.storage.sync.set({ showAllOpenTabsInCollapsedFolders: true });
            return { outer: outer.id, inner: inner.id, strip: strip.id, spare: spare.id };
        },
        { parentId: home.bookmarkFolderId, base }
    );
    await other.close();

    page = await openSidebar(browser, extensionId);
    await page.bringToFront();
    await page.setViewport({ width: 400, height: 1000 });
    await page.waitForFunction(
        id => document.querySelector('.space.active')?.dataset.spaceId === id,
        { polling: 100 },
        homeId
    );
    await page.waitForSelector(`${folderRow(ids.inner)} ${rowFor('deep')}`);
    for (const id of [ids.outer, ids.inner]) {
        // Click only while it is still collapsed: a redraw just after start can undo a single click.
        await page.waitForFunction(
            selector => {
                const folder = document.querySelector(selector);
                if (!folder) return false;
                if (!folder.classList.contains('collapsed')) return true;
                folder.querySelector(':scope > .folder-header')?.click();
                return false;
            },
            { polling: 250 },
            folderRow(id)
        );
    }
    // Favorites get their tabs the way a person opens them; Strip stays collapsed, so its open
    // tab shows in the folder's strip.
    for (const name of ['loose-open', 'opened', 'stripped']) {
        await page.$eval(`.space.active ${rowFor(name)}`, row => row.click());
        await page.waitForSelector(`.space.active ${rowFor(name)}[data-tab-id]`);
    }
    await page.waitForSelector(`${folderRow(ids.strip)} > .folder-collapsed-tabs ${rowFor('stripped')}`);
    for (const name of ['plain', 'plain2']) {
        await page.evaluate(url => chrome.tabs.create({ url, active: false }), `${base}/${name}`);
        await page.waitForSelector(`.space.active ${rowFor(name)}[data-tab-id]`);
    }
    await pinTop('top');
    await page.waitForSelector(topIcon('top'));
    // A favorite whose tab is closed stays in the top bar, dimmed.
    await pinTop('top-closed');
    await page.waitForSelector(topIcon('top-closed'));
    await page.evaluate(id => chrome.tabs.remove(id), topIds['top-closed']);
    await page.waitForSelector(dimmedIcon);
    await page.bringToFront();
    await watchPageMenu(page);
}, 90000);

afterAll(async () => {
    await browser?.close();
    server?.close();
});

beforeEach(async () => {
    await page.bringToFront();
    await closeAll(page);
    await page.mouse.move(5, 995);
});

describe.each(TARGETS.map((target, index) => ({ ...target, next: TARGETS[(index + 1) % TARGETS.length] })))(
    'right-clicking $name',
    ({ selector, kind, next }) => {
        test('opens its own menu only, and never Chrome’s page menu', async () => {
            await rightClick(page, selector());
            await expectOnly(kind);
            expect(await lastShowedPageMenu(page)).toBe(false);
        });

        test('twice leaves one menu', async () => {
            await rightClick(page, selector());
            await rightClick(page, selector());
            await expectOnly(kind);
        });

        test('then Escape closes the menu', async () => {
            await rightClick(page, selector());
            await page.keyboard.press('Escape');
            await expectNone();
        });

        test('then a click on a control that stops the click closes the menu', async () => {
            await rightClick(page, selector());
            // The section chevron stops its click; a second click opens the section again.
            const chevron = await pointIn(page, '.space.active .space-toggle-chevron', { dx: 6 });
            await page.mouse.click(chevron.x, chevron.y);
            await expectNone();
            await page.mouse.click(chevron.x, chevron.y);
            await page.waitForSelector('.space.active .pinned-tabs:not(.collapsed)');
            await whileVisible(`${folderRow(ids.outer)} ${rowFor('inside')}`);
        });

        test('then on empty space leaves only the space menu', async () => {
            await rightClick(page, selector());
            await rightClickAt(page, await emptyListPoint());
            await expectOnly('space');
            expect(await lastShowedPageMenu(page)).toBe(false);
        });

        test(`then on ${next.name} leaves only that menu`, async () => {
            await rightClick(page, selector());
            await rightClickBeside(next.selector());
            await expectOnly(next.kind);
        });
    }
);

// As in Arc, empty space in the list is the space's own: it opens the menu the space header opens.
describe('right-clicking empty space below the list', () => {
    test('opens the space menu only, and never Chrome’s page menu', async () => {
        await rightClickAt(page, await emptyListPoint());
        await expectOnly('space');
        expect(await lastShowedPageMenu(page)).toBe(false);
    });

    test('twice leaves one menu', async () => {
        await rightClickAt(page, await emptyListPoint());
        await rightClickAt(page, await emptyListPoint());
        await expectOnly('space');
    });

    test('then Escape closes the menu', async () => {
        await rightClickAt(page, await emptyListPoint());
        await page.keyboard.press('Escape');
        await expectNone();
    });

    test('then on a tab leaves only the tab menu', async () => {
        await rightClickAt(page, await emptyListPoint());
        await rightClick(page, `.space.active ${rowFor('plain')}[data-tab-id]`);
        await expectOnly('tab');
    });

    test('offers New Folder, which adds a folder to this space', async () => {
        const before = await page.$$eval('.space.active .folder', folders => folders.length);
        await rightClickAt(page, await emptyListPoint());
        await expectOnly('space');
        await chooseItem('New Folder');
        await page.waitForFunction(
            count => document.querySelectorAll('.space.active .folder').length === count + 1,
            {},
            before
        );
        // Escape leaves the new folder's name as it is; the folder is then removed again.
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.activeElement?.blur());
        const added = await (
            await page.waitForFunction(
                known =>
                    [...document.querySelectorAll('.space.active .folder[data-bookmark-id]')]
                        .map(folder => folder.dataset.bookmarkId)
                        .find(id => !known.includes(id)),
                { polling: 100 },
                Object.values(ids)
            )
        ).jsonValue();
        await page.evaluate(id => chrome.bookmarks.removeTree(id), added);
        await page.waitForFunction(
            count => document.querySelectorAll('.space.active .folder').length === count,
            {},
            before
        );
    });
});

describe.each(NO_MENU)('right-clicking $name', ({ point }) => {
    test('opens no menu, closes the open one, and keeps Chrome’s page menu away', async () => {
        await rightClick(page, `.space.active ${rowFor('plain')}[data-tab-id]`);
        await rightClickAt(page, await point());
        await expectNone();
        expect(await lastShowedPageMenu(page)).toBe(false);
    });
});

describe('the close rule', () => {
    test('a right-click on an item of the open menu keeps that menu and no page menu', async () => {
        await rightClick(page, `.space.active ${rowFor('plain')}[data-tab-id]`);
        await rightClickAt(page, await pointIn(page, '#tab-context-menu > .context-menu-item', { dx: 20 }));
        await expectOnly('tab');
        expect(await lastShowedPageMenu(page)).toBe(false);
    });

    test('a menu still being built when you click away never opens', async () => {
        const away = await emptyListPoint();
        for (let run = 0; run < 5; run++) {
            const row = await pointIn(page, `${folderRow(ids.outer)} > .folder-header`);
            await page.mouse.click(row.x, row.y, { button: 'right' });
            await page.mouse.click(away.x, away.y);
            await sleep(600);
            expect(await openPopupCount(page)).toBe(0);
        }
    });

    test('switching space closes the menu', async () => {
        await rightClick(page, `.space.active ${rowFor('plain')}[data-tab-id]`);
        await page.keyboard.down('Control');
        await page.keyboard.press('Digit2');
        await page.keyboard.up('Control');
        await page.waitForFunction(
            id => document.querySelector('.space.active')?.dataset.spaceId === id,
            { polling: 100 },
            otherId
        );
        expect(await openPopupCount(page)).toBe(0);
        await page.$eval(`#spaceSwitcher button[data-space-id="${homeId}"]`, b => b.click());
        await page.waitForFunction(
            id => document.querySelector('.space.active')?.dataset.spaceId === id,
            { polling: 100 },
            homeId
        );
        await showPanel();
        await whileVisible(`.space.active ${rowFor('plain')}[data-tab-id]`);
    });

    test('a tab menu left open over a redraw acts on the row shown now', async () => {
        const row = `.space.active ${rowFor('plain')}[data-tab-id]`;
        await page.$eval(row, el => (el.dataset.before = 'redraw'));
        await rightClick(page, row);
        await page.evaluate(() => chrome.storage.sync.set({ invertTabOrder: true }));
        try {
            await page.waitForFunction(selector => !document.querySelector(selector)?.dataset.before, {}, row);
            await expectOnly('tab');
            // Rename Tab used to do nothing here: it renamed the row the redraw had removed.
            await page.evaluate(() =>
                [...document.querySelectorAll('#tab-context-menu > .context-menu-item')]
                    .find(item => item.firstChild.textContent.trim() === 'Rename Tab')
                    .click()
            );
            const input = `${row} .tab-title-input`;
            await page.waitForFunction(
                selector => document.activeElement === document.querySelector(selector),
                {},
                input
            );
            await page.keyboard.press('Escape');
        } finally {
            await page.evaluate(() => chrome.storage.sync.set({ invertTabOrder: false }));
            await sleep(800);
        }
        await whileVisible(row);
    });

    test('a folder menu left open over a redraw acts on the folder shown now', async () => {
        await page.$eval(folderRow(ids.inner), el => (el.dataset.before = 'redraw'));
        await rightClick(page, `${folderRow(ids.inner)} > .folder-header`);
        const added = await page.evaluate(
            async (parentId, url) => (await chrome.bookmarks.create({ parentId, title: 'Added', url })).id,
            ids.inner,
            `${base}/added`
        );
        await page.waitForSelector(`${folderRow(ids.inner)} ${rowFor('added')}`);
        expect(await page.$eval(folderRow(ids.inner), el => el.dataset.before ?? null)).toBeNull();
        await expectOnly('folder');
        // The icon picker opens at the folder on screen; at a replaced one it would open at the top.
        const item = (await page.$$('#tab-context-menu > .context-menu-item')).at(-3);
        expect(await item.evaluate(el => el.textContent)).toBe('Change Folder Icon…');
        await item.click();
        await page.waitForSelector('#spaceIconPicker');
        const pickerTop = await page.$eval('#spaceIconPicker', el => el.getBoundingClientRect().top);
        expect(pickerTop).toBeGreaterThan(40);
        await page.keyboard.press('Escape');
        await expectNone();
        await page.evaluate(id => chrome.bookmarks.remove(id), added);
        await page.waitForFunction(selector => !document.querySelector(selector), {}, rowFor('added'));
    });

    test('a folder menu near the bottom of a short panel stays inside it', async () => {
        await page.setViewport({ width: 400, height: 420 });
        try {
            const folder = `${folderRow(ids.strip)} > .folder-header`;
            await page.$eval(folder, el => el.scrollIntoView({ block: 'end' }));
            await sleep(300);
            await rightClick(page, folder);
            await expectOnly('folder');
            const bottom = await page.$eval('#tab-context-menu', menu => menu.getBoundingClientRect().bottom);
            expect(bottom).toBeLessThanOrEqual(420);
        } finally {
            await closeAll(page);
            await page.setViewport({ width: 400, height: 1000 });
            await page.$eval('.space.active .space-content', el => el.scrollTo(0, 0));
        }
    });

    test('a right-click on the options button shows the space menu without the options dropdown', async () => {
        const button = await pointIn(page, '.space.active .space-options', { dx: 10 });
        await page.mouse.move(button.x, button.y);
        await sleep(300);
        await rightClickAt(page, button);
        await expectOnly('space');
        expect(await page.$eval('.space.active .space-options-dropdown', el => getComputedStyle(el).display)).toBe(
            'none'
        );
        // The press focused the button, which would keep its dropdown open for the next tests.
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.activeElement?.blur());
    });
});

describe('one popup at a time', () => {
    test('the icon picker replaces an open menu, and a right-click replaces the picker', async () => {
        await rightClick(page, `.space.active ${rowFor('plain')}[data-tab-id]`);
        await clickSpaceIcon();
        await page.waitForSelector('#spaceIconPicker');
        await sleep(300);
        expect(await openMenus(page)).toHaveLength(0);
        expect(await openPopupCount(page)).toBe(1);
        // A row below the picker: a right-click on the picker itself keeps it open.
        await rightClick(page, `.space.active ${rowFor('plain2')}[data-tab-id]`);
        await expectOnly('tab');
    });

    test('Escape in the icon picker closes it', async () => {
        await clickSpaceIcon();
        await page.waitForSelector('#spaceIconPicker .space-icon-custom');
        await page.keyboard.press('Escape');
        await expectNone();
    });

    test('Theme Color replaces the space menu, and Escape closes it', async () => {
        await rightClick(page, '.space.active .space-header');
        const item = await page.$$eval('#tab-context-menu > .context-menu-item', items =>
            items.findIndex(item => item.firstChild.textContent.trim() === 'Theme Color')
        );
        const items = await page.$$('#tab-context-menu > .context-menu-item');
        await items[item].click();
        await page.waitForSelector('#spaceColorPopover');
        await sleep(300);
        expect(await openMenus(page)).toHaveLength(0);
        expect(await openPopupCount(page)).toBe(1);
        await page.keyboard.press('Escape');
        await expectNone();
    });
});

describe('text boxes keep the browser’s text menu', () => {
    test('the search box', async () => {
        const prevented = await page.$eval('#tabSearchInput', input => {
            const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
            input.dispatchEvent(event);
            return event.defaultPrevented;
        });
        expect(prevented).toBe(false);
        expect(await openPopupCount(page)).toBe(0);
    });

    test('a tab’s name while it is being renamed', async () => {
        const row = `.space.active ${rowFor('plain2')}[data-tab-id]`;
        await page.$eval(`${row} .tab-details`, el => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
        const input = `${row} .tab-title-input`;
        await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, input);
        await rightClickAt(page, await pointIn(page, input, { dx: 20 }));
        expect(await lastShowedPageMenu(page)).toBe(true);
        expect(await openPopupCount(page)).toBe(0);
        await page.keyboard.press('Escape');
        await page.waitForFunction(selector => document.activeElement !== document.querySelector(selector), {}, input);
    });
});

// A favorite in the top bar is a pinned tab: its menu acts on that tab, and a Control-click on a
// Mac opens the menu without also switching to the tab.
describe('a favorite in the top bar', () => {
    test('Remove from Favorites takes it out of the top bar and keeps its tab', async () => {
        const tabId = await pinTop('top-removed');
        await rightClick(page, topIcon('top-removed'));
        await expectOnly('favorite');
        await chooseItem('Remove from Favorites');
        await page.waitForFunction(selector => !document.querySelector(selector), {}, topIcon('top-removed'));
        await expectNone();
        expect((await page.evaluate(id => chrome.tabs.get(id), tabId)).pinned).toBe(false);
        await page.evaluate(id => chrome.tabs.remove(id), tabId);
    });

    test('a Control-click on a Mac opens its menu and stays on the tab you are on', async () => {
        const isMac = await page.evaluate(() => /Mac/i.test(navigator.platform));
        const activeBefore = await page.evaluate(
            async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id
        );
        const icon = await pointIn(page, topIcon('top'));
        await page.keyboard.down('Control');
        await page.mouse.click(icon.x, icon.y);
        await page.keyboard.up('Control');
        await sleep(800);
        const activeAfter = await page.evaluate(
            async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id
        );
        if (isMac) {
            expect(activeAfter).toBe(activeBefore);
            await expectOnly('favorite');
        } else {
            // Elsewhere a Control-click is a click: it switches to the favorite's tab.
            expect(activeAfter).not.toBe(activeBefore);
            await page.bringToFront();
        }
    });
});

// A favorite with no open tab has a link and a name but no tab: it opens, is renamed, and goes to
// the top bar from its menu. Each item is chosen as a person would, then the row is put back.
describe('a favorite with no open tab', () => {
    const spare = () => pinnedLoose('spare');
    const notOpen = () => `${spare()}.bookmark-only`;

    test('offers Open, Rename Tab and Add to Favorites besides its link, move and removal', async () => {
        await rightClick(page, notOpen());
        const [labels] = await openMenus(page);
        expect(labels).toEqual([
            'Open',
            'Copy Link',
            'Rename Tab',
            'Add to Favorites',
            'Move to Space',
            'Remove Bookmark'
        ]);
    });

    test('Open opens its page in a tab of its own row', async () => {
        await rightClick(page, notOpen());
        await chooseItem('Open');
        await page.waitForSelector(`${spare()}[data-tab-id]`);
        await expectNone();
        const tabId = await page.$eval(`${spare()}[data-tab-id]`, row => Number(row.dataset.tabId));
        const tab = await page.evaluate(id => chrome.tabs.get(id), tabId);
        expect(tab.url).toBe(`${base}/spare`);
        // Closing the tab leaves the favorite with no open tab again.
        await page.evaluate(id => chrome.tabs.remove(id), tabId);
        await page.waitForSelector(notOpen());
    });

    test('Rename Tab renames its bookmark', async () => {
        await rightClick(page, notOpen());
        await chooseItem('Rename Tab');
        const input = `${notOpen()} .tab-title-input`;
        await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, input);
        await page.keyboard.type('Renamed spare');
        await page.keyboard.press('Enter');
        await page.waitForFunction(
            async id => (await chrome.bookmarks.get(id))[0].title === 'Renamed spare',
            { polling: 100 },
            ids.spare
        );
        await page.waitForFunction(
            selector => document.querySelector(selector)?.textContent === 'Renamed spare',
            {},
            `${notOpen()} .tab-title-display`
        );
        // Still a favorite with no open tab: renaming opened nothing.
        expect(await page.$(`${spare()}[data-tab-id]`)).toBeNull();
    });

    test('Escape while renaming keeps the name', async () => {
        await rightClick(page, notOpen());
        await chooseItem('Rename Tab');
        const input = `${notOpen()} .tab-title-input`;
        await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, input);
        await page.keyboard.type('Not kept');
        await page.keyboard.press('Escape');
        await page.waitForFunction(selector => document.activeElement !== document.querySelector(selector), {}, input);
        await sleep(500);
        expect((await page.evaluate(id => chrome.bookmarks.get(id), ids.spare))[0].title).toBe('Renamed spare');
    });

    test('Add to Favorites puts it in the top bar and keeps it in the space', async () => {
        const before = await page.$$eval('#pinnedFavicons .pinned-favicon[data-tab-id]', icons => icons.length);
        await rightClick(page, notOpen());
        await chooseItem('Add to Favorites');
        await page.waitForFunction(
            count => document.querySelectorAll('#pinnedFavicons .pinned-favicon[data-tab-id]').length === count + 1,
            { polling: 100 },
            before
        );
        const pinned = await page.evaluate(
            async url =>
                (await chrome.tabs.query({ pinned: true })).filter(tab => tab.url === url || tab.pendingUrl === url),
            `${base}/spare`
        );
        expect(pinned).toHaveLength(1);
        await sleep(500);
        expect(await page.$(notOpen())).not.toBeNull();
        await page.evaluate(id => chrome.tabs.remove(id), pinned[0].id);
        await page.waitForFunction(
            count => document.querySelectorAll('#pinnedFavicons .pinned-favicon[data-tab-id]').length === count,
            { polling: 100 },
            before
        );
    });
});
