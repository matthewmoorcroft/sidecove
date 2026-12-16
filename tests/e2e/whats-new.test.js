import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { launchBrowserWithExtension } from './helpers/extension-helper.js';
import { dist, folders, install, manifestVersion, updateVersion, useUpgradeFolders } from './helpers/upgrade.js';

// Someone who has finished setting up gets a short "What's new" page when Sidecove updates, in place
// of the whole setup guide. The page lists this version's CHANGELOG headlines and the keyboard
// shortcuts it adds, each with a button to Chrome's shortcut settings.
useUpgradeFolders();

const root = path.resolve(dist, '..');
const pageUrl = extensionId => `chrome-extension://${extensionId}/whats-new.html`;

// Chrome with the extension loaded through DevTools, so the test can install an update while it runs
// (see update-without-restart.test.js for why chrome.runtime.reload() is not used).
async function launchUpdatable() {
    const browser = await puppeteer.launch({
        headless: process.env.HEADED === 'true' || process.env.DEBUG === 'true' ? false : 'new',
        pipe: true,
        enableExtensions: [folders.extensionDir],
        userDataDir: folders.profileDir,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080']
    });
    const worker = await browser.waitForTarget(
        target => target.type() === 'service_worker' && target.url().endsWith('/background.js'),
        { timeout: 20000 }
    );
    return { browser, worker, extensionId: new URL(worker.url()).host };
}

const openPages = async (browser, url) => (await browser.pages()).filter(page => page.url().startsWith(url));

test('an update after setup was finished opens the What’s new page once, not the setup guide', async () => {
    install(dist);
    const { browser, worker, extensionId } = await launchUpdatable();
    try {
        const guide = `chrome-extension://${extensionId}/installation-onboarding.html`;
        // The fresh install opens the setup guide; finishing it is what marks setup as done.
        await browser.waitForTarget(target => target.url().startsWith(guide), { timeout: 10000 });
        for (const page of await openPages(browser, guide)) await page.close();
        const sw = await worker.worker();
        await sw.evaluate(() =>
            chrome.storage.sync.set({
                onboardingCompleted: true,
                onboardingVersion: chrome.runtime.getManifest().version
            })
        );

        const updated = updateVersion(manifestVersion(folders.extensionDir));
        install(dist, updated);
        expect((await browser.installExtension(folders.extensionDir)).id).toBe(extensionId);
        const target = await browser.waitForTarget(target => target.url().startsWith(pageUrl(extensionId)), {
            timeout: 15000
        });
        const page = await target.page();
        await page.waitForSelector('#whats-new-notes li');
        expect(await page.$eval('#whats-new-title', el => el.textContent)).toBe(`What's new in ${updated}`);
        // This version's notes have eleven headlines: the page shows the first five and points to the changelog for the rest.
        expect(await page.$$eval('#whats-new-notes li', items => items.length)).toBe(5);
        expect(await page.$eval('#whats-new-more', el => el.textContent)).toBe(
            'And 6 more changes. See the full changelog'
        );
        // This version adds no shortcuts, so the page has no shortcut section.
        expect(await page.$eval('#whats-new-shortcuts', el => el.hidden)).toBe(true);
        expect(await page.$eval('#replay', el => el.getAttribute('href'))).toBe(
            'installation-onboarding.html?replay=1'
        );
        expect(await openPages(browser, guide)).toEqual([]);
        // One quiet thank-you line under the intro, a plain link to the Sponsors page in a new tab.
        expect(await page.$('.welcome > #support')).not.toBeNull();
        expect(
            await page.$eval('#support', el => ({
                text: el.textContent,
                href: el.querySelector('a').href,
                target: el.querySelector('a').target,
                rel: el.querySelector('a').rel
            }))
        ).toEqual({
            text: '☕ Enjoying Sidecove? You can say thanks with a coffee.',
            href: 'https://github.com/sponsors/matthewmoorcroft',
            target: '_blank',
            rel: 'noopener'
        });
        expect(await page.evaluate(() => chrome.storage.sync.get('updateNotesVersion'))).toEqual({
            updateNotesVersion: updated
        });
    } finally {
        await browser.close();
    }
}, 90000);

describe('a version that adds keyboard shortcuts', () => {
    let browser, extensionId, buildDir;

    // A build whose CHANGELOG section for this version adds two shortcuts: one with a suggested key
    // and one without.
    beforeAll(async () => {
        buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecove-whats-new-'));
        const version = manifestVersion(dist);
        const changelog = path.join(buildDir, 'CHANGELOG.md');
        fs.writeFileSync(
            changelog,
            `# Changelog\n\n## Unreleased\n\n## ${version}\n\n<!-- new-shortcuts: copyCurrentUrl, NextSpace -->\n\n- **Switch spaces from the keyboard.** Words.\n`
        );
        const out = path.join(buildDir, 'dist');
        execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out], {
            cwd: root,
            env: { ...process.env, SIDECOVE_CHANGELOG: changelog },
            stdio: 'ignore'
        });
        ({ browser, extensionId } = await launchBrowserWithExtension({ extensionPath: out }));
    }, 60000);

    afterAll(async () => {
        await browser?.close();
        fs.rmSync(buildDir, { recursive: true, force: true });
    });

    const cards = page =>
        page.$$eval('#new-shortcuts .shortcut-row', items =>
            items.map(item => ({
                name: item.dataset.command,
                key: item.querySelector('.shortcut-row-key').textContent,
                title: item.querySelector('.shortcut-row-title').textContent,
                suggested: item.querySelector('.shortcut-row-suggested').textContent,
                button: item.querySelector('button').textContent
            }))
        );

    test('each new shortcut shows its key now, the suggested key Mac first, and a Set shortcut button', async () => {
        const page = await browser.newPage();
        try {
            await page.goto(pageUrl(extensionId), { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('#whats-new-shortcuts:not([hidden]) .shortcut-row');
            const current = await page.evaluate(async () =>
                Object.fromEntries((await chrome.commands.getAll()).map(command => [command.name, command.shortcut]))
            );
            expect(await cards(page)).toEqual([
                {
                    name: 'copyCurrentUrl',
                    key: current.copyCurrentUrl || 'Not set',
                    title: 'Copy current tab URL',
                    suggested: 'Suggested: Option+Shift+C on Mac, Alt+Shift+C on Windows and Linux',
                    button: 'Set shortcut ↗'
                },
                {
                    name: 'NextSpace',
                    key: 'Not set',
                    title: 'Switch to the next space',
                    suggested: 'Suggested: No suggested key',
                    button: 'Set shortcut ↗'
                }
            ]);
            expect(await page.$$eval('#whats-new-notes li', items => items.map(item => item.textContent))).toEqual([
                'Switch spaces from the keyboard.'
            ]);
            expect(await page.$eval('#whats-new-more', el => el.textContent)).toBe('See the full changelog');

            await page.click('[data-command="NextSpace"] button');
            const settings = await browser.waitForTarget(
                target => target.url().startsWith('chrome://extensions/shortcuts'),
                { timeout: 10000 }
            );
            await (await settings.page())?.close();
        } finally {
            await page.close();
        }
    });

    test('coming back to the page shows the key that was set meanwhile', async () => {
        const page = await browser.newPage();
        try {
            await page.goto(pageUrl(extensionId), { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('[data-command="NextSpace"]');
            // Chrome has no API to set a shortcut, so the test stands in for its settings page.
            await page.evaluate(() => {
                const getAll = chrome.commands.getAll.bind(chrome.commands);
                chrome.commands.getAll = async () =>
                    (await getAll()).map(command =>
                        command.name === 'NextSpace' ? { ...command, shortcut: 'Alt+N' } : command
                    );
                window.dispatchEvent(new Event('focus'));
            });
            await page.waitForFunction(
                () => document.querySelector('[data-command="NextSpace"] .shortcut-row-key')?.textContent === 'Alt+N',
                { timeout: 5000 }
            );
        } finally {
            await page.close();
        }
    });
});
