import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';
import { rightClick } from './helpers/menus.js';

// Rename Folder in a folder's right-click menu opens the same inline editor a double-click on its
// name does: Enter saves the new name to the bookmark folder, Escape keeps the old one.
let browser, page, folderId;

const spacesInStore = () =>
    page.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' })).spaces);
const folderRow = () => `.space.active .folder[data-bookmark-id="${folderId}"]`;
const bookmarkTitle = () => page.evaluate(async id => (await chrome.bookmarks.get(id))[0].title, folderId);
// A real right-click and a real click, so the panel's mousedown handlers run as they do for a person.
const openFolderMenu = () => rightClick(page, `${folderRow()} > .folder-header`);
const chooseRename = async () => {
    const entry = await page.evaluateHandle(() =>
        [...document.querySelectorAll('.context-menu > .context-menu-item')].find(
            item => item.textContent.trim() === 'Rename Folder'
        )
    );
    await entry.asElement().click();
    await page.waitForFunction(
        selector => document.activeElement === document.querySelector(`${selector} > .folder-header .folder-name`),
        { polling: 100, timeout: 5000 },
        folderRow()
    );
};
const editorState = () =>
    page.$eval(`${folderRow()} > .folder-header`, header => {
        const input = header.querySelector('.folder-name');
        return {
            editing: getComputedStyle(input).display !== 'none' && !input.disabled,
            selected: input.value.slice(input.selectionStart, input.selectionEnd),
            titleShown: getComputedStyle(header.querySelector('.folder-title')).display !== 'none'
        };
    });

beforeAll(async () => {
    const launched = await launchBrowserWithExtension();
    browser = launched.browser;
    page = await openSidebar(browser, launched.extensionId);
    const [home] = await spacesInStore();
    folderId = await page.evaluate(
        async parentId => (await chrome.bookmarks.create({ parentId, title: 'Reading' })).id,
        home.bookmarkFolderId
    );
    await page.waitForSelector(folderRow());
}, 60000);
afterAll(async () => {
    await browser?.close();
});

describe('Rename Folder in the folder menu', () => {
    test('is the first entry of the folder menu', async () => {
        const menus = await openFolderMenu();
        expect(menus).toHaveLength(1);
        const [labels] = menus;
        expect(labels[0]).toBe('Rename Folder');
        expect(labels.filter(label => label === 'Rename Folder')).toHaveLength(1);
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.querySelectorAll('.context-menu').forEach(menu => menu.remove()));
    });

    test('opens the inline editor with the name selected, and Enter saves the new name', async () => {
        await openFolderMenu();
        await chooseRename();
        expect(await page.$('.context-menu')).toBeNull();
        expect(await editorState()).toEqual({ editing: true, selected: 'Reading', titleShown: false });

        await page.keyboard.type('Research');
        await page.keyboard.press('Enter');
        await page.waitForFunction(
            async id => (await chrome.bookmarks.get(id))[0].title === 'Research',
            { polling: 100, timeout: 5000 },
            folderId
        );
        await page.waitForFunction(
            selector =>
                document.querySelector(`${selector} > .folder-header .folder-title`)?.textContent === 'Research',
            { polling: 100, timeout: 5000 },
            folderRow()
        );
        expect((await editorState()).titleShown).toBe(true);
    });

    test('Escape leaves the name as it was', async () => {
        await openFolderMenu();
        await chooseRename();
        await page.keyboard.type('Discarded');
        await page.keyboard.press('Escape');
        await page.waitForFunction(
            selector => {
                const header = document.querySelector(`${selector} > .folder-header`);
                return header && getComputedStyle(header.querySelector('.folder-title')).display !== 'none';
            },
            { polling: 100, timeout: 5000 },
            folderRow()
        );
        expect(await bookmarkTitle()).toBe('Research');
        expect(await page.$eval(`${folderRow()} > .folder-header .folder-title`, el => el.textContent)).toBe(
            'Research'
        );
    });
});
