import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openOnboardingIfDue } from '../../../src/background/onboarding-lifecycle.js';

const NOTES = { notes: ['Rename a folder from its right-click menu.'], shortcuts: [] };

function background(synced = {}, version = '5.1.0') {
    const opened = [];
    const sync = { ...synced };
    globalThis.chrome = {
        runtime: { getManifest: () => ({ version }) },
        storage: {
            sync: {
                get: async keys => Object.fromEntries(keys.filter(key => key in sync).map(key => [key, sync[key]])),
                set: async values => Object.assign(sync, values)
            }
        },
        tabs: { create: async tab => opened.push(tab) }
    };
    return { opened, sync };
}

const onboarded = { onboardingCompleted: true, onboardingVersion: '5.0.0' };

test('a fresh install opens the setup guide once', async () => {
    const app = background();
    await openOnboardingIfDue({ reason: 'install' }, NOTES);
    assert.deepEqual(app.opened, [{ url: 'installation-onboarding.html', active: true }]);
});

test('a fresh install on a device synced with a finished setup opens nothing', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'install' }, NOTES);
    assert.deepEqual(app.opened, []);
});

test('an update after setup was finished opens the What’s new page instead of the guide', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    assert.deepEqual(app.opened, [{ url: 'whats-new.html', active: true }]);
    assert.equal(app.sync.updateNotesVersion, '5.1.0');
});

test('an update when setup was never finished opens the setup guide, as before', async () => {
    const app = background();
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    assert.deepEqual(app.opened, [{ url: 'installation-onboarding.html', active: true }]);
    assert.equal(app.sync.updateNotesVersion, undefined);
});

test('the What’s new page opens once per version, also when another device showed it', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    assert.equal(app.opened.length, 1);

    const synced = background({ ...onboarded, updateNotesVersion: '5.1.0' });
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    assert.deepEqual(synced.opened, []);

    const next = background({ ...onboarded, updateNotesVersion: '5.1.0' }, '5.2.0');
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.1.0' }, NOTES);
    assert.deepEqual(next.opened, [{ url: 'whats-new.html', active: true }]);
});

test('an update to a version whose setup guide was already seen opens nothing', async () => {
    const app = background({ onboardingCompleted: true, onboardingVersion: '5.1.0' });
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, NOTES);
    assert.deepEqual(app.opened, []);
});

test('an update that only adds a shortcut opens the What’s new page', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, { notes: [], shortcuts: ['NextSpace'] });
    assert.deepEqual(app.opened, [{ url: 'whats-new.html', active: true }]);
});

test('an update with no notes for users opens nothing and records nothing', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'update', previousVersion: '5.0.0' }, { notes: [], shortcuts: [] });
    assert.deepEqual(app.opened, []);
    assert.equal(app.sync.updateNotesVersion, undefined);
});

test('a Chrome update opens nothing', async () => {
    const app = background(onboarded);
    await openOnboardingIfDue({ reason: 'chrome_update' }, NOTES);
    assert.deepEqual(app.opened, []);
});
