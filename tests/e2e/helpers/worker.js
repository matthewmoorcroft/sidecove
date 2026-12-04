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
