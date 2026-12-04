// ESLint rule: every test must check something. A test whose body never reaches a check passes
// whatever the code does, so it proves nothing.
//
// A check is a call whose name starts with `expect`, `assert` or `waitFor` (`expect(x)`,
// `assert.equal()`, `t.assert.ok()`, `page.waitForSelector()`, `waitForCondition()`): the waits
// throw when what they wait for never happens. `waitForTimeout` is a pause, not a check. A call to
// a function declared in the same file counts when that function checks something, directly or
// through other such functions. Helpers imported from another file are not followed, so give them
// one of those names.
const TEST_NAMES = new Set(['test', 'it']);
const SKIPPED = new Set(['skip', 'todo']);

// The names a call goes by: `assert.equal` gives ['equal', 'assert'], so either can mark a check.
// `expect(x).toBe(y)` is a call on the result of expect(), which is found as a call of its own.
function calleeNames(callee) {
    if (callee.type === 'Identifier') return [callee.name];
    if (callee.type === 'MemberExpression' && !callee.computed) {
        return [callee.property.name, ...calleeNames(callee.object)];
    }
    return [];
}

function isCheckName(name) {
    return /^(expect|assert|waitFor)/.test(name) && name !== 'waitForTimeout';
}

function testCallback(node) {
    const callee = node.callee;
    let base = callee;
    if (callee.type === 'MemberExpression' && !callee.computed) {
        if (SKIPPED.has(callee.property.name)) return null;
        base = callee.object;
    }
    if (base.type !== 'Identifier' || !TEST_NAMES.has(base.name)) return null;
    const fn = node.arguments.findLast(
        arg => arg.type === 'ArrowFunctionExpression' || arg.type === 'FunctionExpression'
    );
    return fn ?? null;
}

// Calls made anywhere inside `node`, without descending into nested test() calls.
function callsWithin(node, visitorKeys) {
    const names = [];
    const stack = [node];
    while (stack.length) {
        const current = stack.pop();
        if (!current || typeof current.type !== 'string') continue;
        if (current.type === 'CallExpression') names.push(calleeNames(current.callee));
        for (const key of visitorKeys[current.type] ?? []) {
            const child = current[key];
            if (Array.isArray(child)) stack.push(...child);
            else if (child) stack.push(child);
        }
    }
    return names;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            noAssertion:
                'This test never calls expect(), assert() or a waitFor...() that throws, so it cannot fail. Check the behaviour it is named for.'
        }
    },
    create(context) {
        const sourceCode = context.sourceCode;
        const visitorKeys = sourceCode.visitorKeys;
        const helpers = new Map();
        const tests = [];

        const remember = (name, fn) => {
            if (name && fn) helpers.set(name, fn);
        };

        return {
            FunctionDeclaration(node) {
                remember(node.id?.name, node);
            },
            VariableDeclarator(node) {
                const init = node.init;
                if (
                    node.id.type === 'Identifier' &&
                    init &&
                    (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')
                ) {
                    remember(node.id.name, init);
                }
            },
            CallExpression(node) {
                const fn = testCallback(node);
                if (fn) tests.push({ node, fn });
            },
            'Program:exit'() {
                const checks = new Map();
                const checksSomething = (fn, seen) => {
                    if (checks.has(fn)) return checks.get(fn);
                    if (seen.has(fn)) return false;
                    seen.add(fn);
                    const result = callsWithin(fn.body, visitorKeys).some(names =>
                        names.some(
                            name => isCheckName(name) || (helpers.has(name) && checksSomething(helpers.get(name), seen))
                        )
                    );
                    checks.set(fn, result);
                    return result;
                };
                for (const { node, fn } of tests) {
                    if (!checksSomething(fn, new Set())) {
                        context.report({ node: node.callee, messageId: 'noAssertion' });
                    }
                }
            }
        };
    }
};
