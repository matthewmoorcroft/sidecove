import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';
import { dragOnto } from './helpers/drag.js';

const pin = id => '#pinnedFavicons .pinned-favicon[data-tab-id="' + id + '"]';

test.each(['pin', 'regular tab'])('dropping a %s in row two previews and persists there', async kind => {
    const { browser, extensionId } = await launchBrowserWithExtension();
    try {
        const page = await openSidebar(browser, extensionId);
        const ids = await page.evaluate(async kind => {
            const ids = [];
            for (let i = 0; i < 7; i++) {
                const tab = await chrome.tabs.create({
                    url: 'https://example.com/pin-' + i,
                    pinned: i < 6 || kind === 'pin',
                    active: false
                });
                ids.push(tab.id);
            }
            return ids;
        }, kind);
        const source = kind === 'pin' ? pin(ids[6]) : '.space.active .tab[data-tab-id="' + ids[6] + '"]';
        await page.waitForSelector(pin(ids[5]));
        await page.waitForSelector(source, { timeout: 5000 });
        // Three columns with exact pixel centres, independent of the test viewport.
        await page.addStyleTag({ content: '#pinnedFavicons { grid-template-columns: repeat(3, 60px); }' });
        // Observe the preview without pausing between events: loading tabs can redraw the bar.
        await page.evaluate(() => {
            document.addEventListener(
                'dragover',
                () => {
                    window.previewPin = document.querySelector('.drop-indicator-vertical')?.dataset.tabId;
                },
                { once: true }
            );
        });
        await dragOnto(page, source, pin(ids[3]));
        expect(await page.evaluate(() => Number(window.previewPin))).toBe(ids[3]);
        const expected = [...ids.slice(0, 4), ids[6], ids[4], ids[5]];
        await page.waitForFunction(
            async expected => {
                const tabs = await chrome.tabs.query({ currentWindow: true, pinned: true });
                return JSON.stringify(tabs.map(t => t.id)) === JSON.stringify(expected);
            },
            { timeout: 5000 },
            expected
        );
    } finally {
        await browser.close();
    }
});
