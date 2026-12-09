// Chrome stops an extension's service worker after about 30 seconds with nothing to do, and starts
// it again for the next event. Everything the worker keeps only in memory is lost in between, so
// the tests stop it on purpose between two steps of a flow, as Chrome can at any moment.
// See https://developer.chrome.com/docs/extensions/how-to/test/test-serviceworker-termination-with-puppeteer

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Whether Sidecove's service worker is running. */
export const workerRunning = (browser, extensionId) =>
    browser
        .targets()
        .some(
            target =>
                target.type() === 'service_worker' && target.url() === `chrome-extension://${extensionId}/background.js`
        );

/**
 * Stops Sidecove's service worker, as Chrome does when it has been idle, and waits until it has
 * gone. The next event or message starts it again.
 * @param {import('puppeteer').Browser} browser
 * @param {string} extensionId
 * @param {import('puppeteer').Page} page any page, to reach DevTools through
 */
export async function stopWorker(browser, extensionId, page) {
    // Chrome stops only an idle worker; stopping one while a panel's change is on its way to it
    // makes that panel restore what was saved and show an alert, which no real stop would cause.
    if (page.url().startsWith(`chrome-extension://${extensionId}/`)) await letChangesLand(page);
    const cdp = await page.createCDPSession();
    try {
        await cdp.send('ServiceWorker.enable');
        await cdp.send('ServiceWorker.stopAllWorkers');
    } finally {
        await cdp.detach();
    }
    for (let i = 0; i < 50 && workerRunning(browser, extensionId); i++) await sleep(100);
    if (workerRunning(browser, extensionId)) throw new Error('The service worker did not stop');
}

// Waits until the worker has answered everything sent to it so far (its space requests run one at
// a time) and the saved spaces have stayed the same for a moment.
async function letChangesLand(page) {
    const saved = () =>
        page.evaluate(async () => {
            await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
            return JSON.stringify((await chrome.storage.local.get('spaces')).spaces);
        });
    let before = await saved();
    for (let i = 0; i < 20; i++) {
        await sleep(250);
        const now = await saved();
        if (now === before) return;
        before = now;
    }
}
