import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeInvariantBreaks, watchInvariants } from '../../../e2e/helpers/invariants.js';

// A target whose page or worker holds `breaks` in the global Sidecove keeps them in. The worker is
// read through a DevTools session of its own, which must be let go again.
const detached = [];
function target(url, type, breaks) {
    const holding = run => {
        globalThis.__sidecoveInvariantBreaks = breaks;
        try {
            return run();
        } finally {
            delete globalThis.__sidecoveInvariantBreaks;
        }
    };
    const page = { evaluate: async (fn, key) => holding(() => fn(key)) };
    const createCDPSession = async () => ({
        send: async (method, { expression }) => {
            assert.equal(method, 'Runtime.evaluate');
            return { result: { value: holding(() => (0, eval)(expression)) } };
        },
        detach: async () => detached.push(url)
    });
    return { url: () => url, type: () => type, page: async () => page, createCDPSession };
}

test("the suite collects each break from Sidecove's pages and worker once, lets go of the worker, and ignores web pages", async () => {
    const panelBreaks = [{ name: 'one popup open at a time', details: { open: 2 } }];
    const workerBreaks = [{ name: 'each tab is listed once, and no hidden tab is', details: null }];
    const browser = {
        connected: true,
        targets: () => [
            target('chrome-extension://id/sidebar.html', 'page', panelBreaks),
            target('chrome-extension://id/background.js', 'service_worker', workerBreaks),
            target('https://example.com/', 'page', [{ name: 'not ours' }])
        ]
    };
    watchInvariants(browser);
    assert.deepEqual(
        (await takeInvariantBreaks()).map(b => [b.name, b.kind]),
        [
            ['one popup open at a time', 'chrome-extension://id/sidebar.html'],
            ['each tab is listed once, and no hidden tab is', 'service worker']
        ]
    );
    assert.deepEqual(detached, ['chrome-extension://id/background.js']);
    assert.deepEqual(await takeInvariantBreaks(), []);
    browser.connected = false;
    assert.deepEqual(await takeInvariantBreaks(), []);
});
