import { createServer } from 'node:http';
import { openSidebar } from './helpers/extension-helper.js';
import {
    dist,
    folders,
    install,
    installBuild,
    launchUpdatable,
    manifestVersion,
    updateVersion,
    useUpgradeFolders
} from './helpers/upgrade.js';

// Clean All keeps the tabs it clears open and hidden for its 8-second Undo window, then closes
// them; the worker keeps that batch in session storage, which an update clears. Here an update
// arrives inside the window. The tabs must still end up closed and in Archived once each, and
// none may come back into the list still open.
useUpgradeFolders();

const PATHS = ['clear-one', 'clear-two', 'clear-three'];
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

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('an update inside the Undo window of a Clear still closes the cleared tabs, each in Archived once', async () => {
    install(dist);
    const { browser, extensionId } = await launchUpdatable();
    try {
        let page = await openSidebar(browser, extensionId);
        await page.evaluate(
            async (base, paths) => {
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                for (const path of paths) {
                    const tab = await chrome.tabs.create({ url: `${base}/${path}`, active: false });
                    for (let i = 0; i < 100 && (await chrome.tabs.get(tab.id)).status !== 'complete'; i++)
                        await new Promise(resolve => setTimeout(resolve, 100));
                    await chrome.runtime.sendMessage({
                        type: 'spaceStore',
                        action: 'assign',
                        tabId: tab.id,
                        spaceId: spaces[0].id
                    });
                }
            },
            base,
            PATHS
        );
        const rows = () =>
            page.$$eval(
                '.space.active [data-tab-type="temporary"] .tab[data-tab-id]',
                (els, base) => els.filter(el => (el.dataset.url || '').startsWith(base)).length,
                base
            );
        await page.waitForFunction(
            (base, n) =>
                [...document.querySelectorAll('.space.active [data-tab-type="temporary"] .tab[data-tab-id]')].filter(
                    el => (el.dataset.url || '').startsWith(base)
                ).length === n,
            { polling: 100 },
            base,
            PATHS.length
        );

        await page.$eval('.space.active .clean-tabs-btn', button => button.click());
        await page.waitForFunction(
            async () => (await chrome.storage.session.get('pendingCleans')).pendingCleans?.length > 0,
            {
                polling: 50,
                timeout: 5000
            }
        );
        expect(await rows()).toBe(0);

        // The update lands well inside the 8-second window.
        const version = updateVersion(manifestVersion(dist));
        installBuild(dist, version);
        expect((await browser.installExtension(folders.extensionDir)).id).toBe(extensionId);
        page = await openSidebar(browser, extensionId);
        await page.waitForFunction(
            async version =>
                (await chrome.runtime.sendMessage({ action: 'workerVersion' }).catch(() => null))?.version === version,
            { polling: 200, timeout: 20000 },
            version
        );

        // Past the window, the cleared pages are closed, in Archived once each, and not listed.
        await sleep(12000);
        const after = await page.evaluate(
            async (base, paths) => {
                const urls = paths.map(path => `${base}/${path}`);
                const open = (await chrome.tabs.query({})).filter(t => urls.includes(t.url || t.pendingUrl)).length;
                const { archivedTabs = [] } = await chrome.storage.local.get('archivedTabs');
                return { open, archived: urls.map(url => archivedTabs.filter(t => t.url === url).length) };
            },
            base,
            PATHS
        );
        expect({ ...after, listed: await rows() }).toEqual({ open: 0, archived: [1, 1, 1], listed: 0 });
    } finally {
        await browser.close();
    }
}, 120000);
