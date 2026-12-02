import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import requireAssertion from '../../../scripts/lint-require-assertion.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } });
const noAssertion = [{ messageId: 'noAssertion' }];

ruleTester.run('require-assertion', requireAssertion, {
    valid: [
        "test('a', () => { expect(1).toBe(1); });",
        "it('a', async () => { await expect(p).rejects.toThrow(); });",
        "test('a', () => { assert.equal(1, 1); });",
        "test('a', () => { assert(true); });",
        "test('a', t => { t.assert.ok(true); });",
        "test('a', async () => { await page.waitForSelector('.tab'); });",
        "test('a', async () => { await waitForCondition(() => true, 1000, 'never'); });",
        "test('a', async () => { await expectTabsInSpace(['x']); });",
        // A check inside a callback still runs as part of the test.
        "test('a', async () => { for (const x of xs) { expect(x).toBe(1); } });",
        // A helper declared in the file counts, directly or through another helper.
        "function check() { expect(1).toBe(1); } test('a', () => { check(); });",
        "const check = () => assert.ok(1); const outer = async () => { await check(); }; test('a', () => outer());",
        // Skipped and to-do tests do not run.
        "test.skip('a', () => {});",
        "it.todo('a');",
        "test('a', { timeout: 5 }, () => { expect(1).toBe(1); });"
    ],
    invalid: [
        { code: "test('a', () => {});", errors: noAssertion },
        { code: "it('a', async () => { await page.click('.tab'); });", errors: noAssertion },
        {
            code: "test('a', async () => { if (ok) { log('fine'); } else { log('⚠ not checked'); } });",
            errors: noAssertion
        },
        // A pause is not a check.
        { code: "test('a', async () => { await page.waitForTimeout(500); });", errors: noAssertion },
        // A helper that checks nothing does not make the test check something.
        { code: "function open() { return page.goto('x'); } test('a', () => open());", errors: noAssertion },
        { code: "test.only('a', () => {});", errors: noAssertion },
        // Helpers that call each other without checking must not loop forever.
        { code: 'function a() { b(); } function b() { a(); } test("a", () => a());', errors: noAssertion }
    ]
});
