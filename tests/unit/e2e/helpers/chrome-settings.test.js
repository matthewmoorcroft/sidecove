import test from 'node:test';
import assert from 'node:assert/strict';
import { SIDE_PANEL_LAYOUTS, guideNames, sidePanelLayout } from '../../../e2e/helpers/chrome-settings.js';

const [current, older] = SIDE_PANEL_LAYOUTS;

test('Chrome 150 and later: the Chrome Panels row with Left and Right', () => {
    // As Chrome 157 for Testing shows it, with a lower-case "panels".
    assert.equal(
        sidePanelLayout({ label: 'Chrome panels Side panel position', options: ['Left', 'Right', 'Customised'] }),
        current
    );
});

test('Chrome 149 and earlier: one dropdown with Show on left', () => {
    assert.equal(sidePanelLayout({ label: 'Side panel position', options: ['Show on right', 'Show on left'] }), older);
});

test('a settings page that matches neither layout is reported as unknown', () => {
    assert.equal(sidePanelLayout({ label: 'Side panel position', options: ['Left', 'Right'] }), undefined);
    assert.equal(sidePanelLayout({ label: 'Extension panels Side panel position', options: ['Left'] }), undefined);
    assert.equal(sidePanelLayout({ label: 'Chrome Panels Side panel position', options: ['Start', 'End'] }), undefined);
    assert.equal(sidePanelLayout({ label: '', options: [] }), undefined);
});

test("the guide's sentence is found whatever its spacing or case", () => {
    assert.ok(guideNames('find Side panel position.  Next to\n Chrome Panels, choose Left. Sidecove', current));
    assert.ok(guideNames('On Chrome 149 or older, choose Show on left next to it', older));
    assert.ok(!guideNames('find Side panel position and choose Show on left.', current));
});
