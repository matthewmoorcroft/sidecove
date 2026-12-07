// Sidecove checks its invariants in an unpacked build and keeps each break on the page or worker
// that saw it (src/shared/invariants.js). The suite reads them from every browser a test launched
// after each test, and fails the test on any.
const KEY = '__sidecoveInvariantBreaks';
const browsers = new Set();

export const watchInvariants = browser => browsers.add(browser);

const take = (target, kind) =>
    Promise.race([
        target
            .evaluate(key => (globalThis[key] || []).splice(0), KEY)
            .then(breaks => breaks.map(b => ({ ...b, kind }))),
        new Promise(resolve => setTimeout(() => resolve([]), 2000))
    ]).catch(() => []);

// Chrome does not stop a service worker while DevTools is attached to it, and `target.worker()`
// stays attached, which would keep the worker running through tests that stop it. A session of
// our own is detached as soon as the breaks are read.
async function takeFromWorker(target) {
    let session;
    try {
        session = await target.createCDPSession();
        const breaks = await Promise.race([
            session
                .send('Runtime.evaluate', {
                    expression: `(globalThis[${JSON.stringify(KEY)}] || []).splice(0)`,
                    returnByValue: true
                })
                .then(({ result }) => result.value || []),
            new Promise(resolve => setTimeout(() => resolve([]), 2000))
        ]);
        return breaks.map(b => ({ ...b, kind: 'service worker' }));
    } catch {
        return [];
    } finally {
        await session?.detach().catch(() => {});
    }
}

export async function takeInvariantBreaks() {
    const found = [];
    for (const browser of [...browsers]) {
        if (!browser.connected) {
            browsers.delete(browser);
            continue;
        }
        for (const target of browser.targets()) {
            if (!target.url().startsWith('chrome-extension://')) continue;
            if (target.type() === 'page') {
                const page = await target.page().catch(() => null);
                if (page) found.push(...(await take(page, target.url())));
            } else if (target.type() === 'service_worker') {
                found.push(...(await takeFromWorker(target)));
            }
        }
    }
    return found;
}
