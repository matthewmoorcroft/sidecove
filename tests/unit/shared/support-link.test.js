import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORT_URL, supportLine, supportUrl } from '../../../src/shared/support-link.js';

// Just enough of a document to build the line.
const doc = {
    createElement: tag => ({
        tag,
        children: [],
        append(...nodes) {
            this.children.push(...nodes);
        }
    })
};

test('with no support address, no line is shown', () => {
    assert.equal(supportUrl(''), null);
    assert.equal(supportLine(doc, 'small', ''), null);
});

test('the line links to the GitHub Sponsors page by default', () => {
    assert.equal(SUPPORT_URL, 'https://github.com/sponsors/matthewmoorcroft');
    assert.equal(supportLine(doc, 'small').children[2].href, 'https://github.com/sponsors/matthewmoorcroft');
});

test('with a support address, one quiet line links "say thanks" to it in a new tab', () => {
    const line = supportLine(doc, 'small feedback', 'https://ko-fi.com/example');
    assert.equal(line.tag, 'p');
    assert.equal(line.className, 'small feedback');
    const [cup, before, link, after] = line.children;
    assert.deepEqual(
        { tag: cup.tag, text: cup.textContent, hidden: cup.ariaHidden },
        { tag: 'span', text: '☕ ', hidden: 'true' }
    );
    assert.equal(before, 'Enjoying Sidecove? You can ');
    assert.deepEqual(
        { tag: link.tag, href: link.href, target: link.target, rel: link.rel, text: link.textContent },
        { tag: 'a', href: 'https://ko-fi.com/example', target: '_blank', rel: 'noopener', text: 'say thanks' }
    );
    assert.equal(after, ' with a coffee.');
});

test('only an https address is linked', () => {
    for (const url of ['http://ko-fi.com/example', 'javascript:alert(1)', 'not a url']) {
        assert.equal(supportLine(doc, 'small', url), null);
    }
});
