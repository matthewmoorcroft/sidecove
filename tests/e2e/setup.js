/**
 * Setup file for each test suite
 * Runs before each test file
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { takeInvariantBreaks } from './helpers/invariants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Global test constants
global.EXTENSION_PATH = path.resolve(__dirname, '../../dist');
global.TEST_TIMEOUT = 30000;

// A test that broke one of Sidecove's invariants fails, whatever it checked itself.
afterEach(async () => {
    const breaks = await takeInvariantBreaks();
    if (breaks.length)
        throw new Error(
            `Sidecove broke an invariant during this test:\n${breaks.map(b => `  ${b.name} (${b.kind}): ${JSON.stringify(b.details)}`).join('\n')}`
        );
});
