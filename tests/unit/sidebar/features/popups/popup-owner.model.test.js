// A model-based test of the popup owner (fast-check, a development tool only). Random sequences of
// what a user and the panel's code do to popups run against the real owner and against a model of
// one open popup; after every step at most one popup is in the page, and it is the one the latest
// gesture opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { createPopupOwner } from '../../../../../src/sidebar/features/popups/popup-owner.js';

// A page that knows which popups are in it; each popup has one element inside it.
function makePage() {
    const inPage = new Set();
    let made = 0;
    const page = {
        popups: () => [...inPage],
        outside: { name: 'list row' },
        add({ closesOnEscape = true } = {}) {
            const element = {
                name: `popup ${++made}`,
                closesOnEscape,
                get isConnected() {
                    return inPage.has(element);
                },
                remove: () => inPage.delete(element),
                contains: node => node === element || node === element.inside
            };
            element.inside = { name: `${element.name} item` };
            inPage.add(element);
            return element;
        }
    };
    return page;
}

// The model: the popup open now, or null.
const model = () => ({ open: null });

// Each step acts, then checks the invariants against the model.
class Step {
    check() {
        return true;
    }
    run(m, real) {
        this.step(m, real);
        const open = real.page.popups();
        assert.ok(open.length <= 1, `${open.length} popups open`);
        assert.equal(real.owner.current(), m.open);
        if (m.open) assert.deepEqual(open, [m.open]);
        // Listeners last heard the popup open now, or that none is.
        if (real.heard.length) assert.equal(real.heard.at(-1), m.open);
    }
}

class Open extends Step {
    constructor(closesOnEscape) {
        super();
        this.closesOnEscape = closesOnEscape;
    }
    step(m, { owner, page }) {
        const element = page.add({ closesOnEscape: this.closesOnEscape });
        const latest = owner.begin();
        assert.equal(latest(), true);
        owner.open(element, { closesOnEscape: () => element.closesOnEscape });
        m.open = element;
    }
    toString = () => `open(escape closes: ${this.closesOnEscape})`;
}

// A menu still being built when another gesture starts must not open.
class OutdatedBuild extends Step {
    step(m, { owner }) {
        const first = owner.begin();
        owner.begin();
        assert.equal(first(), false);
    }
    toString = () => 'outdated build';
}

class Gesture extends Step {
    constructor(kind, where) {
        super();
        this.kind = kind;
        this.where = where;
    }
    step(m, { owner, page }) {
        const target = this.where === 'inside' && m.open ? m.open.inside : page.outside;
        const shownBefore = Boolean(owner.current());
        if (this.kind === 'press') owner.pressed(target);
        if (this.kind === 'click') owner.clicked(target);
        if (this.kind === 'right-click') owner.rightClicked(target);
        if (this.kind === 'escape') {
            const closed = owner.escape();
            assert.equal(closed, Boolean(m.open && m.open.closesOnEscape));
            if (closed) m.open = null;
            return;
        }
        if (this.kind === 'space switch') {
            owner.close();
            m.open = null;
            return;
        }
        if (target === page.outside) m.open = null;
        assert.equal(Boolean(owner.current()), Boolean(m.open) && shownBefore);
    }
    toString = () => `${this.kind} ${this.where}`;
}

// The popup's own code removes it (a picker's Done button, say).
class RemovesItself extends Step {
    check(m) {
        return Boolean(m.open);
    }
    step(m) {
        m.open.remove();
        m.open = null;
    }
    toString = () => 'removes itself';
}

// A late close of a popup that is no longer the open one leaves the newer one open.
class LateDismiss extends Step {
    step(m, { owner, page }) {
        const old = page.add();
        owner.dismiss(old);
        assert.equal(old.isConnected, false);
    }
    toString = () => 'late dismiss';
}

const commands = fc.commands(
    [
        fc.boolean().map(escape => new Open(escape)),
        fc.constant(new OutdatedBuild()),
        fc
            .tuple(
                fc.constantFrom('press', 'click', 'right-click', 'escape', 'space switch'),
                fc.constantFrom('inside', 'outside')
            )
            .map(([kind, where]) => new Gesture(kind, where)),
        fc.constant(new RemovesItself()),
        fc.constant(new LateDismiss())
    ],
    { maxCommands: 30 }
);

test('at most one popup is open, and it is the one the latest gesture opened', () => {
    fc.assert(
        fc.property(commands, sequence => {
            const setup = () => {
                const owner = createPopupOwner();
                const heard = [];
                owner.onChange(element => heard.push(element));
                return { model: model(), real: { owner, page: makePage(), heard } };
            };
            fc.modelRun(setup, sequence);
        }),
        { numRuns: 300 }
    );
});
