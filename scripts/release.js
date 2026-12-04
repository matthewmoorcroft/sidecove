// Sidecove release flow. A release is a pull request; the tag comes after it merges.
//   npm run release <patch|minor|major|x.y.z>   branch release/vX.Y.Z with the version bump
//                                               and the CHANGELOG's Unreleased section renamed
//   npm run release:tag                         after that PR merges: tag main as vX.Y.Z and push
//                                               the tag, which starts .github/workflows/release.yml
//   node scripts/release.js check [vX.Y.Z]      exit 1 unless package.json, manifest.json (and the tag) agree
//   node scripts/release.js notes <x.y.z>       print the release notes for a version
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    nextVersion,
    setJsonVersion,
    promoteUnreleased,
    releaseNotes,
    versionProblems,
    lookSummary
} from './release-lib.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = name => path.join(root, name);
const read = name => fs.readFileSync(file(name), 'utf8');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const repository = process.env.GITHUB_REPOSITORY || 'matthewmoorcroft/sidecove';

function fail(message) {
    console.error(`❌ ${message}`);
    process.exit(1);
}

function versions() {
    return {
        packageVersion: JSON.parse(read('package.json')).version,
        manifestVersion: JSON.parse(read('manifest.json')).version
    };
}

// The newest vX.Y.Z tag in HEAD's history, other than `except`.
function previousRelease(except) {
    return git('tag', '--list', 'v*', '--sort=-v:refname', '--merged', 'HEAD')
        .split('\n')
        .find(name => /^v\d+\.\d+\.\d+$/.test(name) && name !== except);
}

function requireCleanMain() {
    if (git('status', '--porcelain')) fail('The working tree has uncommitted changes.');
    if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail('Run this on main.');
    git('fetch', '--quiet', 'origin', 'main', '--tags');
    if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main'))
        fail('main is not the same as origin/main; pull first.');
}

function prepare(type) {
    if (!type) fail('Usage: npm run release <patch|minor|major|x.y.z>');
    requireCleanMain();
    const { packageVersion } = versions();
    const version = nextVersion(packageVersion, type);
    const previous = previousRelease(`v${version}`);
    const look = lookSummary(
        previous,
        previous ? git('diff', '--name-status', previous, 'HEAD', '--', 'tests/e2e/visual') : ''
    );
    const branch = `release/v${version}`;
    // ls-remote matches the end of ref names, so compare the whole ref.
    const remoteRefs = git('ls-remote', 'origin', `refs/heads/${branch}`).split('\n');
    if (git('branch', '--list', branch) || remoteRefs.some(line => line.split('\t')[1] === `refs/heads/${branch}`)) {
        fail(`Branch ${branch} already exists.`);
    }
    // Work out every new file first, so a problem stops the release before anything changes.
    const lock = JSON.parse(read('package-lock.json'));
    lock.version = version;
    lock.packages[''].version = version;
    const updates = {
        'package.json': setJsonVersion(read('package.json'), version),
        'manifest.json': setJsonVersion(read('manifest.json'), version),
        'package-lock.json': `${JSON.stringify(lock, null, 2)}\n`,
        'CHANGELOG.md': promoteUnreleased(read('CHANGELOG.md'), version)
    };

    git('switch', '--create', branch);
    try {
        for (const [name, text] of Object.entries(updates)) fs.writeFileSync(file(name), text);
        git('add', 'package.json', 'package-lock.json', 'manifest.json', 'CHANGELOG.md');
        git('commit', '--quiet', '--message', `Release ${version}`);
    } catch (error) {
        // Back to a clean main with no release branch, so the command can simply be run again.
        for (const step of [
            ['reset', '--quiet', '--hard', 'HEAD'],
            ['switch', '--quiet', 'main'],
            ['branch', '--delete', '--force', branch]
        ]) {
            try {
                git(...step);
            } catch (undoError) {
                console.error(`⚠️ git ${step.join(' ')} failed while undoing ${branch}: ${undoError.message}`);
            }
        }
        throw error;
    }

    console.log(`✅ ${branch}: version ${packageVersion} -> ${version}, CHANGELOG section "## ${version}".`);
    console.log('Next:');
    console.log(`  1. git push --set-upstream origin ${branch}`);
    console.log(`  2. Open a pull request into main: https://github.com/${repository}/compare/main...${branch}`);
    console.log("  3. Run the checklists in tests/manual/ on the zip from the PR's Release dry run.");
    console.log(`     ${look}`);
    console.log('  4. When CI passes and it merges, run "npm run release:tag" on an up-to-date main.');
}

function tag() {
    requireCleanMain();
    const { manifestVersion } = versions();
    const name = `v${manifestVersion}`;
    const problems = versionProblems({ tag: name, ...versions() });
    if (problems.length) fail(problems.join('\n'));
    releaseNotes(read('CHANGELOG.md'), manifestVersion);
    if (git('tag', '--list', name)) fail(`Tag ${name} already exists. Did the release PR bump the version?`);
    git('tag', '--annotate', name, '--message', `Sidecove ${manifestVersion}`);
    try {
        git('push', 'origin', name);
    } catch (error) {
        // An unpushed tag would make the next attempt fail as "already exists".
        git('tag', '--delete', name);
        throw error;
    }
    console.log(
        `✅ Pushed ${name}. Follow the Release workflow: https://github.com/${repository}/actions/workflows/release.yml`
    );
}

function check(tagName) {
    const problems = versionProblems({ tag: tagName, ...versions() });
    if (problems.length) fail(problems.join('\n'));
    console.log(
        `✅ package.json and manifest.json are ${versions().manifestVersion}${tagName ? `, matching ${tagName}` : ''}.`
    );
}

function notes(version) {
    if (!version) fail('Usage: node scripts/release.js notes <x.y.z>');
    // Only vX.Y.Z tags are releases, as in release.yml's trigger.
    const previous = previousRelease(`v${version}`);
    const lines = [
        releaseNotes(read('CHANGELOG.md'), version),
        '',
        '## Install',
        '',
        '1. Download `sidecove-extension.zip` below and unzip it.',
        '2. Open `chrome://extensions/`, turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder.',
        '',
        'Sidecove needs Chrome 116 or later.',
        '',
        '## Verify the download',
        '',
        '```bash',
        'sha256sum -c sidecove-extension.zip.sha256',
        `gh attestation verify sidecove-extension.zip --repo ${repository}`,
        '```',
        '',
        'The first checks the zip against its published checksum; the second checks that GitHub Actions built it from this repository.'
    ];
    if (previous)
        lines.push('', `**Full changelog:** https://github.com/${repository}/compare/${previous}...v${version}`);
    process.stdout.write(`${lines.join('\n')}\n`);
}

const [command, argument] = process.argv.slice(2);
try {
    if (command === 'prepare') prepare(argument);
    else if (command === 'tag') tag();
    else if (command === 'check') check(argument);
    else if (command === 'notes') notes(argument);
    else fail('Usage: node scripts/release.js <prepare <type>|tag|check [vX.Y.Z]|notes <x.y.z>>');
} catch (error) {
    fail(error.message);
}
