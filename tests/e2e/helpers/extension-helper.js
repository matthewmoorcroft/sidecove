/**
 * Extension Helper
 * Utilities for loading and interacting with Chrome extensions in Puppeteer
 */
import puppeteer from 'puppeteer';
import path from 'path';
import { fileURLToPath } from 'url';
import { watchInvariants } from './invariants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Sidecove's worker is background.js; a test extension loaded beside it has none of that name.
const isSidecoveWorker = target =>
    target.type() === 'service_worker' &&
    target.url().startsWith('chrome-extension://') &&
    target.url().endsWith('/background.js');

/**
 * Launch Chrome with the extension loaded
 * @param {Object} options - Launch options
 * @returns {Promise<{browser: Browser, extensionId: string}>}
 */
export async function launchBrowserWithExtension(options = {}) {
    const extensionPath =
        options.extensionPath || process.env.SIDECOVE_TEST_EXTENSION_PATH || path.resolve(__dirname, '../../../dist');
    // Default: headless (uses Chrome's new headless mode which supports extensions)
    // Set DEBUG=true or HEADED=true to see the browser window
    const isDebug = process.env.DEBUG === 'true' || process.env.HEADED === 'true';
    const headless = options.headless !== undefined ? options.headless : !isDebug;
    // Test-only extensions loaded next to Sidecove, such as fixtures/window-helper.
    const extensions = [extensionPath, ...(options.extraExtensions || [])].join(',');

    const browser = await puppeteer.launch({
        headless: headless ? 'new' : false,
        // Reusing a profile keeps the extension's storage, as an update does.
        ...(options.userDataDir ? { userDataDir: options.userDataDir } : {}),
        args: [
            `--disable-extensions-except=${extensions}`,
            `--load-extension=${extensions}`,
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-blink-features=AutomationControlled',
            '--disable-web-security', // For testing purposes
            '--window-size=1920,1080',
            ...(options.args || [])
        ],
        devtools: false
    });

    // Sidecove's worker starts within a fraction of a second; wait for it rather than a fixed pause.
    // If it never appears, the methods below still try to find the extension another way.
    await browser.waitForTarget(isSidecoveWorker, { timeout: 10000 }).catch(() => {});

    // Get extension ID - try multiple methods
    let extensionId = null;

    // Method 1: Look for service worker
    let targets = await browser.targets();
    let extensionTarget = targets.find(isSidecoveWorker);

    if (extensionTarget) {
        const extensionUrl = extensionTarget.url();
        extensionId = extensionUrl.split('/')[2];
    }

    // Method 2: If no service worker found, try background_page or any extension target
    if (!extensionId) {
        extensionTarget = options.extraExtensions?.length
            ? null
            : targets.find(target => target.url().startsWith('chrome-extension://'));

        if (extensionTarget) {
            const extensionUrl = extensionTarget.url();
            extensionId = extensionUrl.split('/')[2];
        }
    }

    // Method 3: Try to get ID from chrome://extensions page
    if (!extensionId) {
        const page = await browser.newPage();
        await page.goto('chrome://extensions/');
        await page.waitForTimeout(1000);

        extensionId = await page.evaluate(() => {
            const cards = document.querySelectorAll('extensions-item');
            for (const card of cards) {
                const nameEl = card.shadowRoot.querySelector('#name');
                if (nameEl && nameEl.textContent.includes('Sidecove')) {
                    return card.id;
                }
            }
            return null;
        });

        await page.close();
    }

    if (!extensionId) {
        throw new Error('Extension not loaded properly. Make sure the extension is built in dist/ directory.');
    }

    // Installing (or updating) opens the setup guide in a tab, and Sidecove lists its own pages
    // like any other tab. Close it so each test starts from the tabs it opens itself, unless the
    // test is about that guide.
    if (!options.keepSetupGuide) await closeSetupGuide(browser, extensionId);

    watchInvariants(browser);
    return { browser, extensionId };
}

/**
 * Close the setup guide (or "What's new") tab that installing, updating or reloading Sidecove opens. Sidecove lists
 * its own pages like any other tab, so a stray guide would show in the space under test. The guide
 * opens a moment after the worker starts, so wait briefly for it.
 * @param {Browser} browser - Puppeteer browser instance
 * @param {string} extensionId - Extension ID
 * @param {number} waitMs - How long to wait for the guide to open
 */
export async function closeSetupGuide(browser, extensionId, waitMs = 3000) {
    // An update for someone who finished setting up opens the "What's new" page instead.
    const pages = ['installation-onboarding.html', 'whats-new.html'].map(
        file => `chrome-extension://${extensionId}/${file}`
    );
    const deadline = Date.now() + waitMs;
    let closedAt = 0;
    for (;;) {
        const open = (await browser.pages()).filter(page => pages.some(url => page.url().startsWith(url)));
        for (const page of open) await page.close();
        if (open.length) closedAt = Date.now();
        // Once a guide has closed, a short quiet spell shows no second one is on its way.
        if (closedAt ? Date.now() - closedAt >= 500 : Date.now() >= deadline) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

/**
 * Open the extension sidebar and wait until it has finished starting: the page sets `data-ready`
 * on its root element once its spaces are drawn and its controls are wired.
 * @param {Browser} browser - Puppeteer browser instance
 * @param {string} extensionId - Extension ID
 * @param {Object} options - `legacyBuild` for an earlier release, which has no ready marker
 * @returns {Promise<Page>}
 */
export async function openSidebar(browser, extensionId, options = {}) {
    const sidebarUrl = `chrome-extension://${extensionId}/sidebar.html`;
    let page = await browser.newPage();
    try {
        await page.goto(sidebarUrl, { waitUntil: 'domcontentloaded' });
    } catch (error) {
        // Now and then Chrome closes the blank tab before the first navigation starts; open another.
        if (!/frame was detached/.test(error.message)) throw error;
        await page.close().catch(() => {});
        page = await browser.newPage();
        await page.goto(sidebarUrl, { waitUntil: 'domcontentloaded' });
    }
    if (options.legacyBuild) {
        // Builds from before the marker can only be waited for with a fixed pause.
        await new Promise(r => setTimeout(r, 2000));
    } else {
        await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', { polling: 50 });
    }
    return page;
}

/**
 * Open a second sidebar, as the active tab of another window, and wait until it has drawn its
 * spaces. Puppeteer must not attach to a tab while Chrome is still loading an extension page into
 * it: on a busy machine the page then starts as an ordinary web page, with no chrome.storage or
 * other extension APIs, until it is reloaded. So this opens a blank tab, attaches once that has
 * loaded, and navigates it to the sidebar, as openSidebar does.
 * @param {Browser} browser - Puppeteer browser instance
 * @param {string} extensionId - Extension ID
 * @param {Page} opener - An extension page, used to open the tab
 * @param {number} windowId - The window to open it in
 * @param {Object} options - `query` to add to the URL, `onPageError` to hear the page's errors
 * @returns {Promise<Page>}
 */
export async function openSidebarInWindow(browser, extensionId, opener, windowId, options = {}) {
    const placeholder = `about:blank#sidebar-in-window-${windowId}`;
    await opener.evaluate(
        (windowId, url) => chrome.tabs.create({ windowId, url, active: true }),
        windowId,
        placeholder
    );
    const page = await (await browser.waitForTarget(target => target.url() === placeholder)).page();
    if (options.onPageError) page.on('pageerror', options.onPageError);
    await page.goto(`chrome-extension://${extensionId}/sidebar.html${options.query || ''}`, {
        waitUntil: 'domcontentloaded'
    });
    // The space list is drawn from storage, so it shows the page has its APIs and has started.
    await page.waitForSelector('.space.active').catch(async error => {
        const apis = await page.evaluate(() => Object.keys(chrome).sort().join(', '));
        throw new Error(`The sidebar in window ${windowId} did not start (chrome has: ${apis}): ${error.message}`);
    });
    return page;
}

/**
 * Open the extension options page
 * @param {Browser} browser - Puppeteer browser instance
 * @param {string} extensionId - Extension ID
 * @returns {Promise<Page>}
 */
export async function openOptionsPage(browser, extensionId) {
    const optionsUrl = `chrome-extension://${extensionId}/options.html`;
    const page = await browser.newPage();
    await page.goto(optionsUrl, { waitUntil: 'networkidle0' });
    return page;
}

/**
 * Get the background service worker page
 * @param {Browser} browser - Puppeteer browser instance
 * @returns {Promise<Target>}
 */
export async function getBackgroundServiceWorker(browser) {
    const targets = await browser.targets();
    const serviceWorkerTarget = targets.find(target => target.type() === 'service_worker');

    if (!serviceWorkerTarget) {
        throw new Error('Service worker not found');
    }

    return serviceWorkerTarget.worker();
}

/**
 * Wait for element with timeout
 * @param {Page} page - Puppeteer page
 * @param {string} selector - CSS selector
 * @param {number} timeout - Timeout in ms
 */
export async function waitForElement(page, selector, timeout = 5000) {
    await page.waitForSelector(selector, { timeout });
}

/**
 * Wait for condition to be true
 * @param {Function} condition - Function that returns boolean
 * @param {number} timeout - Timeout in ms
 * @param {string} errorMsg - Error message if timeout
 */
export async function waitForCondition(condition, timeout = 5000, errorMsg = 'Condition not met') {
    const startTime = Date.now();
    while (Date.now() - startTime < timeout) {
        if (await condition()) {
            return true;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(errorMsg);
}

/**
 * Get all tabs from sidebar
 * @param {Page} sidebarPage - Sidebar page instance
 * @returns {Promise<Array>}
 */
export async function getSidebarTabs(sidebarPage) {
    return await sidebarPage.evaluate(() => {
        const tabElements = document.querySelectorAll('.tab');
        return Array.from(tabElements).map(tab => ({
            title: tab.querySelector('.tab-title-display')?.textContent?.trim(),
            url: tab.dataset.url || '',
            id: tab.dataset.tabId || ''
        }));
    });
}

/**
 * Get all spaces from sidebar
 * @param {Page} sidebarPage - Sidebar page instance
 * @returns {Promise<Array>}
 */
export async function getSidebarSpaces(sidebarPage) {
    return await sidebarPage.evaluate(() => {
        const spaceElements = document.querySelectorAll('.space');
        return Array.from(spaceElements).map(space => ({
            name:
                space.querySelector('.space-name')?.value?.trim() ||
                space.querySelector('.space-name')?.textContent?.trim(),
            color: space.dataset.color || '',
            id: space.dataset.spaceId || '',
            uuid: space.dataset.spaceUuid || ''
        }));
    });
}

/**
 * Click element by selector
 * @param {Page} page - Puppeteer page
 * @param {string} selector - CSS selector
 */
export async function clickElement(page, selector) {
    await page.waitForSelector(selector);
    await page.click(selector);
}

/**
 * Type into input field - clicks the element first to focus it, clears existing text
 * @param {Page} page - Puppeteer page
 * @param {string} selector - CSS selector
 * @param {string} text - Text to type
 */
export async function typeIntoField(page, selector, text) {
    await page.waitForSelector(selector, { visible: true, timeout: 5000 });
    await page.click(selector);
    // Select all existing text and delete it
    await page.keyboard.down('Meta');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Meta');
    await page.keyboard.press('Backspace');
    await page.type(selector, text);
}

/**
 * Create a new extension-owned space through the sidebar UI.
 * Opens a sidebar and uses its Create Space form. DOM clicks avoid depending on
 * compositor frames when Chrome focuses a different tab during the test.
 * @param {object} browser - Puppeteer browser instance
 * @param {string} extensionId - Extension ID
 * @param {string} name - Space name
 * @param {string} color - Space color (default: 'grey')
 * @returns {Promise<Page>} New sidebar page
 */
export async function createSpace(browser, extensionId, name, color = 'grey') {
    const page = await openSidebar(browser, extensionId);
    await page.$eval('#addSpaceBtn', button => button.click());
    await page.type('#newSpaceName', name);
    await page.select('#spaceColor', color);
    await page.$eval('#createSpaceBtn', button => button.click());
    await page.waitForFunction(
        spaceName => [...document.querySelectorAll('.space-name')].some(el => el.value === spaceName),
        { polling: 100 },
        name
    );
    await page.waitForFunction(
        async spaceName => {
            const { spaces = [] } = await chrome.storage.local.get('spaces');
            return spaces.some(s => s.name === spaceName);
        },
        { polling: 100 },
        name
    );
    return page;
}

/**
 * Clear Chrome storage (for clean test state)
 * @param {Page} page - Any page from the browser
 */
export async function clearExtensionStorage(page) {
    await page.evaluate(() => {
        return new Promise(resolve => {
            chrome.storage.local.clear(() => {
                chrome.storage.sync.clear(() => {
                    resolve();
                });
            });
        });
    });
}
