/**
 * Visual checks: the setup guide, the settings page, the side panel and its menus, compared with
 * the baseline images in tests/e2e/visual/<platform>/ (see helpers/visual.js). A failure means
 * something looks different from the baseline: in Sidecove, or in the Chrome running the suite.
 * Either is worth a look before a release, and a change people will see means new store
 * screenshots and README images (tests/manual/RELEASE_LOOK_QA.md).
 */
import { createServer } from 'node:http';
import { launchBrowserWithExtension, openSidebar } from './helpers/extension-helper.js';
import { VISUAL_CHECKS_RUN, expectToLookTheSame, settle } from './helpers/visual.js';

const visualTest = VISUAL_CHECKS_RUN ? test : test.skip;
let server, origin, browser, extensionId;

beforeAll(async () => {
    server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.setHeader('Connection', 'close');
        res.end(`<title>${decodeURIComponent(req.url.slice(1))}</title>`);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    ({ browser, extensionId } = await launchBrowserWithExtension({
        args: ['--lang=en-US', '--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none']
    }));
});

afterAll(async () => {
    await browser?.close();
    await new Promise(resolve => server?.close(resolve));
});

async function openPage(file, viewport) {
    const page = await browser.newPage();
    await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([
        { name: 'prefers-color-scheme', value: 'light' },
        { name: 'prefers-reduced-motion', value: 'reduce' }
    ]);
    await page.goto(`chrome-extension://${extensionId}/${file}`, { waitUntil: 'load' });
    return page;
}

describe('setup guide', () => {
    let guide;
    beforeAll(async () => {
        guide = await openPage('installation-onboarding.html', { width: 1280, height: 960 });
        // The shortcuts step lists each command's current key, read when the page loads.
        await guide.waitForSelector('#shortcuts .shortcut-card');
    });
    afterAll(() => guide?.close());

    for (const [step, name] of [
        [0, 'bookmarks'],
        [1, 'sidebar-location'],
        [2, 'shortcuts']
    ]) {
        visualTest(`step ${step + 1}, ${name}, looks the same`, async () => {
            await guide.click(`[data-setup-step="${step}"]`);
            await guide.mouse.move(0, 0);
            await settle(guide);
            await expectToLookTheSame(guide, guide, `setup-guide-${step + 1}-${name}`);
        });
    }
});

visualTest('the settings page looks the same', async () => {
    const options = await openPage('options.html', { width: 1280, height: 900 });
    await options.waitForSelector('#spaceSwitcherStyle');
    await settle(options);
    await expectToLookTheSame(options, options, 'settings');
    await options.close();
});

describe('side panel', () => {
    let sidebar;
    beforeAll(async () => {
        for (const title of ['Reading list', 'Project notes']) {
            const page = await browser.newPage();
            await page.goto(`${origin}/${encodeURIComponent(title)}`, { waitUntil: 'domcontentloaded' });
        }
        sidebar = await openSidebar(browser, extensionId);
        await sidebar.setViewport({ width: 360, height: 800, deviceScaleFactor: 1 });
        await sidebar.emulateMediaFeatures([
            { name: 'prefers-color-scheme', value: 'light' },
            { name: 'prefers-reduced-motion', value: 'reduce' }
        ]);
        await sidebar.waitForFunction(
            () =>
                ['Reading list', 'Project notes'].every(title =>
                    [...document.querySelectorAll('.space.active .tab[data-tab-id]')].some(row =>
                        row.textContent.includes(title)
                    )
                ),
            { polling: 100, timeout: 10000 }
        );
    });
    afterEach(async () => {
        await sidebar.keyboard.press('Escape');
        await sidebar.evaluate(() => document.getElementById('tab-context-menu')?.remove());
        await sidebar.mouse.move(0, 0);
    });

    visualTest('the space with its tabs looks the same', async () => {
        await sidebar.mouse.move(0, 0);
        await settle(sidebar);
        await expectToLookTheSame(sidebar, sidebar, 'side-panel');
    });

    visualTest("a tab's right-click menu looks the same", async () => {
        const row = await sidebar.evaluateHandle(() =>
            [...document.querySelectorAll('.space.active .tab[data-tab-id]')].find(row =>
                row.textContent.includes('Reading list')
            )
        );
        const box = await row.boundingBox();
        await sidebar.mouse.click(box.x + 40, box.y + box.height / 2, { button: 'right' });
        await sidebar.waitForSelector('#tab-context-menu .context-menu-item', { visible: true });
        await sidebar.mouse.move(0, 0);
        await settle(sidebar);
        await expectToLookTheSame(sidebar, await sidebar.$('#tab-context-menu'), 'tab-menu');
    });

    visualTest("a space's options menu looks the same", async () => {
        await sidebar.hover('.space.active .space-options');
        const menu = await sidebar.waitForSelector('.space.active .space-options-dropdown', { visible: true });
        await settle(sidebar);
        await expectToLookTheSame(sidebar, menu, 'space-menu');
    });
});
