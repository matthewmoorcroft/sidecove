// Fails if a change adds lines to a source file that already had more than 400 (CLAUDE.md, "Where
// code goes": split the part you touch out by feature instead). A file that shrinks, a new file,
// and a file at or under the limit pass. Compares with the branch the change will merge into.
// Usage: node scripts/check-file-growth.js [base-ref]   (default: origin/$GITHUB_BASE_REF, else origin/main)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LINE_LIMIT = 400;
const CHECKED = /^src\/.+\.(js|css|html)$/;

const lineCount = text => (text === null ? null : text.split('\n').length - (text.endsWith('\n') ? 1 : 0));

/**
 * @param {{ path: string, before: string|null, after: string|null }[]} files each changed file's
 *   text before and after the change (null when it did not exist)
 * @returns {{ path: string, before: number, after: number }[]} the large files that grew
 */
export function largeFilesThatGrew(files, limit = LINE_LIMIT) {
    return files
        .filter(file => CHECKED.test(file.path))
        .map(file => ({ path: file.path, before: lineCount(file.before), after: lineCount(file.after) }))
        .filter(file => file.before !== null && file.after !== null && file.before > limit && file.after > file.before);
}

function git(...args) {
    return execFileSync('git', args, {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore']
    });
}

function showAt(ref, path) {
    try {
        return git('show', `${ref}:${path}`);
    } catch {
        return null;
    }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const base = process.argv[2] || `origin/${process.env.GITHUB_BASE_REF || 'main'}`;
    const mergeBase = git('merge-base', base, 'HEAD').trim();
    const changed = git('diff', '--name-only', mergeBase).split('\n').filter(Boolean);
    const grew = largeFilesThatGrew(
        changed.map(path => ({
            path,
            before: showAt(mergeBase, path),
            after: fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null
        }))
    );
    if (grew.length) {
        console.error(
            `❌ These files already had more than ${LINE_LIMIT} lines and grew; split the part you changed out by feature:`
        );
        for (const file of grew) console.error(`   ${file.path}: ${file.before} -> ${file.after} lines`);
        process.exit(1);
    }
    console.log(`✅ No source file over ${LINE_LIMIT} lines grew (compared with ${base}).`);
}
