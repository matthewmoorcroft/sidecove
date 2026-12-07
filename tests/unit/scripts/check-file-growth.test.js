import test from 'node:test';
import assert from 'node:assert/strict';
import { largeFilesThatGrew } from '../../../scripts/check-file-growth.js';

const lines = n => 'x\n'.repeat(n);

test('a source file over the limit that grows fails, and one that shrinks or stays passes', () => {
    const grew = largeFilesThatGrew([
        { path: 'src/sidebar/sidebar.js', before: lines(500), after: lines(501) },
        { path: 'src/shared/styles.css', before: lines(450), after: lines(440) },
        { path: 'src/sidebar.html', before: lines(410), after: lines(410) }
    ]);
    assert.deepEqual(grew, [{ path: 'src/sidebar/sidebar.js', before: 500, after: 501 }]);
});

test('files at or under the limit, new files, deleted files and files outside src/ pass', () => {
    assert.deepEqual(
        largeFilesThatGrew([
            { path: 'src/shared/small.js', before: lines(400), after: lines(460) },
            { path: 'src/shared/new.js', before: null, after: lines(900) },
            { path: 'src/shared/gone.js', before: lines(900), after: null },
            { path: 'tests/e2e/tabs.test.js', before: lines(900), after: lines(950) },
            { path: 'src/assets/data.json', before: lines(900), after: lines(950) }
        ]),
        []
    );
});

test('a last line without a newline counts as a line', () => {
    assert.deepEqual(largeFilesThatGrew([{ path: 'src/a.js', before: 'a\nb', after: 'a\nb\nc' }], 1), [
        { path: 'src/a.js', before: 2, after: 3 }
    ]);
});
