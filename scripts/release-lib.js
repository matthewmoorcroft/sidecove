// Pure helpers for the release flow (scripts/release.js and .github/workflows/release.yml).

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function nextVersion(current, type) {
    const match = SEMVER.exec(current);
    if (!match) throw new Error(`Current version ${current} is not x.y.z`);
    const [major, minor, patch] = match.slice(1).map(Number);
    if (type === 'major') return `${major + 1}.0.0`;
    if (type === 'minor') return `${major}.${minor + 1}.0`;
    if (type === 'patch') return `${major}.${minor}.${patch + 1}`;
    if (SEMVER.test(type)) {
        const next = SEMVER.exec(type).slice(1).map(Number);
        const higher = next[0] - major || next[1] - minor || next[2] - patch;
        if (higher <= 0) throw new Error(`Version ${type} is not higher than the current ${current}`);
        return type;
    }
    throw new Error(`Version type must be patch, minor, major or x.y.z, not ${type}`);
}

// Sets "version" in a JSON file's text without reformatting the rest of it, so manifest.json
// changes by exactly one line.
export function setJsonVersion(text, version) {
    let replaced = 0;
    const result = text.replace(/^(\s*"version":\s*")[^"]*(")/m, (_, start, end) => {
        replaced++;
        return `${start}${version}${end}`;
    });
    if (!replaced) throw new Error('No "version" field found');
    return result;
}

const UNRELEASED = /^## Unreleased(?: \(([^)]*)\))?[ \t]*$/m;

// Turns the CHANGELOG's Unreleased section into the section for this version, with a fresh,
// empty Unreleased section above it for the next changes. A planned version in the heading,
// as in "## Unreleased (1.3.0)", must be the version being released.
export function promoteUnreleased(changelog, version) {
    const match = UNRELEASED.exec(changelog);
    if (!match) throw new Error('CHANGELOG.md has no "## Unreleased" section');
    // Anything with a dotted number, such as "(1.3)" or "(v1.3.0-rc1)", counts as a planned
    // version and must be written x.y.z; other notes, such as "(next)" or "(2026)", are ignored.
    const note = match[1]?.trim() ?? '';
    if (/\d+\.\d+/.test(note)) {
        const planned = /^[vV]?(\d+\.\d+\.\d+)$/.exec(note)?.[1];
        if (!planned) throw new Error(`Write the planned version in CHANGELOG.md as x.y.z, not "${note}"`);
        if (planned !== version) throw new Error(`CHANGELOG.md plans this release as ${planned}, not ${version}`);
    }
    const notes = sectionBody(changelog, match.index);
    if (!notes) throw new Error('The Unreleased section of CHANGELOG.md is empty');
    if (new RegExp(`^## ${escape(version)}\\s*$`, 'm').test(changelog)) {
        throw new Error(`CHANGELOG.md already has a section for ${version}`);
    }
    return (
        changelog.slice(0, match.index) +
        `## Unreleased\n\n## ${version}` +
        changelog.slice(match.index + match[0].length)
    );
}

// The CHANGELOG text for one released version, without its heading.
export function releaseNotes(changelog, version) {
    const match = new RegExp(`^## ${escape(version)}[ \\t]*$`, 'm').exec(changelog);
    if (!match) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
    const notes = sectionBody(changelog, match.index);
    if (!notes) throw new Error(`The ${version} section of CHANGELOG.md is empty`);
    return notes;
}

// A release tag must name the version that package.json and manifest.json both carry.
export function versionProblems({ tag, packageVersion, manifestVersion }) {
    const problems = [];
    if (packageVersion !== manifestVersion) {
        problems.push(`package.json has ${packageVersion} but manifest.json has ${manifestVersion}`);
    }
    if (!SEMVER.test(manifestVersion)) problems.push(`manifest.json version ${manifestVersion} is not x.y.z`);
    if (tag !== undefined && tag !== `v${manifestVersion}`) {
        problems.push(
            `tag ${tag} does not match manifest.json version ${manifestVersion} (expected v${manifestVersion})`
        );
    }
    return problems;
}

// What a release PR should say about Sidecove's look, from the files changed since the last
// release (`git diff --name-status`). The visual checks' baseline images are the record of how
// Sidecove looks, so a changed one means the store screenshots and README images need a look.
export function lookSummary(previousTag, nameStatus) {
    if (!previousTag) return 'No earlier release tag, so there is nothing to compare the look with.';
    const images = nameStatus
        .split('\n')
        .map(line => line.split('\t'))
        .filter(([status, file]) => status && /^tests\/e2e\/visual\/[^/]+\/[^/]+\.png$/.test(file))
        .map(([status, file]) => `${file.split('/').slice(-2).join('/')}${status === 'A' ? ' (new)' : ''}`);
    if (!images.length) {
        return `No visual baseline changed since ${previousTag}. Check tests/manual/RELEASE_LOOK_QA.md anyway, then say "no visual change, screenshots unchanged" in the PR.`;
    }
    return [
        `${images.length} visual baseline${images.length === 1 ? '' : 's'} changed since ${previousTag}:`,
        ...images.map(image => `     - ${image}`),
        '     If people will see the difference, refresh the store screenshots and the docs/ images (tests/manual/RELEASE_LOOK_QA.md).'
    ].join('\n');
}

function sectionBody(changelog, headingIndex) {
    const end = changelog.indexOf('\n', headingIndex);
    if (end === -1) return ''; // The heading is the last line.
    const start = end + 1;
    const next = changelog.slice(start).search(/^## /m);
    return (next === -1 ? changelog.slice(start) : changelog.slice(start, start + next)).trim();
}

function escape(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
