/**
 * What Chrome's Appearance settings call the side panel setting, so the setup guide's
 * "Sidebar location" step can be checked against the Chrome that runs the suite.
 *
 * Chrome 150 turned the single "Side panel position" dropdown into one row per panel. Extension
 * panels, Sidecove included, follow the "Chrome Panels" row. Each layout lists the words Chrome
 * shows and the sentence the guide uses for it. When Chrome for Testing shows neither layout,
 * the check fails: Chrome changed its settings page and the guide needs a look.
 */

export const SIDE_PANEL_LAYOUTS = [
    {
        name: 'Chrome 150 and later',
        heading: 'Side panel position',
        row: 'Chrome Panels',
        choice: 'Left',
        guide: 'Next to Chrome Panels, choose Left'
    },
    {
        name: 'Chrome 149 and earlier',
        heading: 'Side panel position',
        row: null,
        choice: 'Show on left',
        guide: 'On Chrome 149 or older, choose Show on left'
    }
];

const words = text =>
    String(text ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

/**
 * The layout that matches what the settings page shows, or undefined.
 * `label` is the accessible label of Chrome's side panel dropdown: the row name and the heading
 * on Chrome 150 and later ("Chrome Panels Side panel position"), the heading alone before that.
 * Chrome has changed the row's capitals between versions, so case is ignored.
 * @param {{ label: string, options: string[] }} setting
 */
export function sidePanelLayout({ label, options }) {
    const choices = (options || []).map(words);
    return SIDE_PANEL_LAYOUTS.find(
        layout =>
            words(label) === words(layout.row ? `${layout.row} ${layout.heading}` : layout.heading) &&
            choices.includes(words(layout.choice))
    );
}

/** Whether the guide's text carries the layout's sentence, ignoring spacing and case. */
export function guideNames(guideText, layout) {
    return words(guideText).includes(words(layout.guide));
}

/**
 * Reads the side panel dropdown from chrome://settings/appearance in `page`.
 * Settings is built from nested shadow roots, so the search walks into each one.
 * @returns {Promise<{ label: string, options: string[] } | null>}
 */
export async function readSidePanelSetting(page) {
    await page.goto('chrome://settings/appearance', { waitUntil: 'load' });
    const handle = await page.waitForFunction(
        () => {
            const find = root => {
                const hit = root.querySelector('settings-dropdown-menu#sidePanelPosition');
                if (hit) return hit;
                for (const el of root.querySelectorAll('*')) {
                    const inner = el.shadowRoot && find(el.shadowRoot);
                    if (inner) return inner;
                }
                return null;
            };
            const menu = find(document);
            const select = menu?.shadowRoot?.querySelector('select');
            if (!select?.options.length) return null;
            return {
                label: menu.getAttribute('label') || select.getAttribute('aria-label') || '',
                options: [...select.options].map(option => option.textContent)
            };
        },
        { polling: 100, timeout: 10000 }
    );
    return handle.jsonValue();
}
