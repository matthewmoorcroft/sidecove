// Menus as a person meets them: a real right-click with the mouse, then every popup that is open
// afterwards, not only the one a test expects. Menus build after awaits, so each helper gives the
// panel a moment in which a second menu would have appeared too.

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SETTLE_MS = 500;

// Every popup the panel can float: right-click menus, the icon picker and the colour popover.
export const POPUPS = 'body > .context-menu, #spaceIconPicker, #spaceColorPopover';

// The item labels of every open menu, one list per menu.
export const openMenus = page =>
    page.$$eval('body > .context-menu', menus =>
        menus.map(menu =>
            [...menu.querySelectorAll(':scope > .context-menu-item')].map(item => item.firstChild.textContent.trim())
        )
    );

export const openPopupCount = page => page.$$eval(POPUPS, popups => popups.length);

// Records, for each right-click that reaches the window, whether Chrome's own menu would show.
// The window hears it after every Sidecove listener.
export async function watchPageMenu(page) {
    await page.evaluate(() => {
        window.__pageMenus = [];
        window.addEventListener('contextmenu', event => window.__pageMenus.push(!event.defaultPrevented));
    });
}

export const lastShowedPageMenu = page => page.evaluate(() => window.__pageMenus.at(-1) ?? null);

export async function pointIn(page, selector, { dx = null, dy = null } = {}) {
    const element = await page.waitForSelector(selector);
    const box = await element.boundingBox();
    return { x: box.x + (dx ?? Math.min(40, box.width / 2)), y: box.y + (dy ?? box.height / 2) };
}

export async function rightClickAt(page, point) {
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await sleep(SETTLE_MS);
}

// Right-clicks `selector` with the real mouse, waits for a menu, and returns every open menu.
export async function rightClick(page, selector, options) {
    const { x, y } = await pointIn(page, selector, options);
    await page.mouse.click(x, y, { button: 'right' });
    await page.waitForSelector('body > .context-menu .context-menu-item', { timeout: 3000 });
    await sleep(SETTLE_MS);
    return openMenus(page);
}

export async function closeAll(page) {
    await page.$$eval(POPUPS, popups => popups.forEach(popup => popup.remove()));
}
