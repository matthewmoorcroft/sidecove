import { launchBrowserWithExtension } from './helpers/extension-helper.js';
import { SIDE_PANEL_LAYOUTS, guideNames, readSidePanelSetting, sidePanelLayout } from './helpers/chrome-settings.js';

// The setup guide's "Sidebar location" step names Chrome's own settings. Chrome 150 renamed
// them, and the guide went on naming an option that no longer existed, so its words are checked
// here against the settings page of the Chrome running the suite.
let browser, extensionId, guide;

beforeAll(async () => {
    ({ browser, extensionId } = await launchBrowserWithExtension({ args: ['--lang=en-US'] }));
    guide = await browser.newPage();
    await guide.goto(`chrome-extension://${extensionId}/installation-onboarding.html`, {
        waitUntil: 'domcontentloaded'
    });
    await guide.click('[data-setup-step="1"]');
    await guide.waitForSelector('#step-placement:not([hidden])');
});

afterAll(async () => {
    await browser?.close();
});

const placementText = () => guide.$eval('#step-placement', el => el.innerText);

test.each(SIDE_PANEL_LAYOUTS.map(layout => [layout.name, layout]))(
    'the sidebar location step tells people on %s what to choose',
    async (_name, layout) => {
        expect(guideNames(await placementText(), layout)).toBe(true);
    }
);

test('the sidebar location step shows its path in Chrome Settings and no out-of-date animation', async () => {
    expect(await guide.$eval('#placement-path', el => el.innerText.replace(/\s+/g, ' '))).toBe(
        'Chrome Settings → Appearance → Side panel position Chrome Panels → Left'
    );
    expect(await guide.$$eval('#step-placement img, #step-placement video', nodes => nodes.length)).toBe(0);
});

test("the guide's words match the side panel setting in this Chrome's Appearance settings", async () => {
    const settings = await browser.newPage();
    const setting = await readSidePanelSetting(settings);
    await settings.close();
    const layout = sidePanelLayout(setting);
    // Neither layout: Chrome changed the setting again. Update the guide and SIDE_PANEL_LAYOUTS.
    expect({ chrome: await browser.version(), setting, known: Boolean(layout) }).toEqual({
        chrome: await browser.version(),
        setting,
        known: true
    });
    expect(guideNames(await placementText(), layout)).toBe(true);
});
