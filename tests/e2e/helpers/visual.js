/**
 * Visual checks: screenshots of Sidecove's pages compared with committed baseline images, so a
 * release shows whether anything looks different, in Sidecove or in the Chrome that runs it.
 *
 * Fonts and anti-aliasing differ between systems, so baselines are kept per system in
 * tests/e2e/visual/<platform>/ and made on the machine that runs the suite before a pull
 * request. GitHub's runners have no baselines of their own, so the checks skip there.
 *
 * To accept a change, run `npm run test:visual:update`, look at every changed image, and commit
 * the ones that are right.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './png.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BASELINE_DIR = path.resolve(here, '../visual', process.platform);
const FAILURE_DIR = path.resolve(here, '../screenshots/visual');
const UPDATE = process.env.SIDECOVE_UPDATE_VISUALS === '1';

/** False on GitHub's runners, which have no baselines of their own. */
export const VISUAL_CHECKS_RUN = !process.env.GITHUB_ACTIONS;

/**
 * Compares two RGBA images. A pixel counts as different when any channel moves by more than
 * `tolerance`; the images match when no more than `maxShare` of the pixels differ, which leaves
 * room for a stray anti-aliased edge but not for a moved control or a changed colour.
 * @returns {{ ok: boolean, sameSize: boolean, different: number, share: number, diff?: object }}
 */
export function compareImages(expected, actual, { tolerance = 24, maxShare = 0.001 } = {}) {
    if (expected.width !== actual.width || expected.height !== actual.height) {
        return { ok: false, sameSize: false, different: NaN, share: 1 };
    }
    const { width, height } = actual;
    const diff = new Uint8Array(width * height * 4);
    let different = 0;
    for (let i = 0; i < diff.length; i += 4) {
        let moved = 0;
        for (let c = 0; c < 4; c++) moved = Math.max(moved, Math.abs(expected.data[i + c] - actual.data[i + c]));
        if (moved > tolerance) {
            different++;
            diff.set([230, 0, 60, 255], i);
        } else {
            // A faint copy of the new image, so the red marks have something to sit on.
            const grey = (actual.data[i] + actual.data[i + 1] + actual.data[i + 2]) / 3;
            diff.set([grey, grey, grey, 60], i);
        }
    }
    const share = different / (width * height);
    return { ok: share <= maxShare, sameSize: true, different, share, diff: { width, height, data: diff } };
}

/** Stops animations, transitions and the text caret, and waits for fonts, so frames repeat. */
export async function settle(page) {
    await page.addStyleTag({
        content:
            '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }'
    });
    await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
}

function chromeNote(version) {
    const file = path.join(BASELINE_DIR, 'chrome-version.txt');
    const made = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : 'an unknown Chrome';
    return made === version ? `Chrome is the same (${version}).` : `Baselines: ${made}; this run: ${version}.`;
}

/**
 * Screenshots `target` (a page, or an element handle for just that element) and compares it with
 * the baseline called `name`. Throws with the share of pixels that changed and where to look.
 */
export async function expectToLookTheSame(page, target, name) {
    const baseline = path.join(BASELINE_DIR, `${name}.png`);
    const version = await page.browser().version();
    const shot = Buffer.from(await target.screenshot({ type: 'png' }));
    if (UPDATE) {
        fs.mkdirSync(BASELINE_DIR, { recursive: true });
        fs.writeFileSync(baseline, shot);
        fs.writeFileSync(path.join(BASELINE_DIR, 'chrome-version.txt'), `${version}\n`);
        return;
    }
    const shown = path.relative(process.cwd(), baseline);
    if (!fs.existsSync(baseline)) {
        throw new Error(`No baseline ${shown}. Run "npm run test:visual:update", check the image, and commit it.`);
    }
    const result = compareImages(decodePng(fs.readFileSync(baseline)), decodePng(shot));
    if (result.ok) return;
    fs.mkdirSync(FAILURE_DIR, { recursive: true });
    const actualFile = path.join(FAILURE_DIR, `${name}.actual.png`);
    fs.writeFileSync(actualFile, shot);
    let detail = 'The size changed.';
    if (result.sameSize) {
        const diffFile = path.join(FAILURE_DIR, `${name}.diff.png`);
        fs.writeFileSync(diffFile, encodePng(result.diff));
        detail = `${(result.share * 100).toFixed(2)}% of pixels changed (red in ${path.relative(process.cwd(), diffFile)}).`;
    }
    throw new Error(
        `"${name}" no longer looks like ${shown}. ${detail} New image: ${path.relative(process.cwd(), actualFile)}. ` +
            `${chromeNote(version)} If the change is intended, run "npm run test:visual:update" and commit the new baseline.`
    );
}
