import { isSidePanelPage } from './extension-pages.js';
import { syncSpaceGroups } from './tab-group-sync.js';
import { LinkTails } from './link-tab-placement.js';
import { filedAtStart, unpinnedCopyPlaced } from './duplicate-tab.js';
import { placeNewTab } from './space-tab-placement.js';
import { LinkPins } from './pinned-tab-links.js';
import { readStoreSettings } from './space-store-settings.js';
import { installSpaceStoreEvents } from './space-store-events.js';
import { applySpacePatch } from './space-patch.js';
import { LocalStorage } from './localstorage.js';

import { sections, ownerOf, updateNativePinSection, spaceForActivation } from './space-membership.js';
import { hideTabs, showTabs } from './hidden-tabs.js';
import { importSpaces } from './import-spaces.js';
import {
    forNewSession,
    forSnapshot,
    noteReopened,
    noteRestarted,
    restoreRecordFor,
    sameSessionAs,
    stillWaiting
} from './restore-records.js';
import { alignSplitsInSpaces } from './split-pair-sync.js';
import { Logger } from './logger.js';
import { TAB_LINKS_KEY, TAB_NAMES_KEY, createTabRecordWriter } from './tab-records.js';
export { tabIds, ownerOf } from './space-membership.js';
// Moved to space-patch.js; still exported from here for the panels and tests that import it.
export { applySpacePatch };
const clone = value => structuredClone(value);

export class SpaceStore {
    constructor() {
        this.chain = Promise.resolve();
        this.initialized = false;
        // Tabs Clean All is hiding until its Undo toast ends. They are open but belong to no space.
        this.hidden = new Set();
        // Tabs Chrome has just created as copies of another (see duplicate-tab.js).
        this.copies = new Set();
        // Copies of a pinned tab that arrived pinned, by the tab each copies.
        this.pinnedCopies = new Map();
        // Called for each tab that closes (see space-tab-removal.js), and after each save with the
        // open tabs; background/closed-window-reopen.js uses them to know what each window holds.
        this.onTabRemoved = null;
        this.onPersisted = null;
        // The only writer of favorite links, custom tab names and idle times (tab-records.js).
        this.tabRecords = createTabRecordWriter({ store: this });
    }
    run(operation) {
        const pending = this.chain.then(async () => {
            await this.initialize();
            return operation();
        });
        this.chain = pending.catch(console.error);
        return pending;
    }
    async makeSpace(name, color = 'grey', folder = null) {
        folder ||= await LocalStorage.getOrCreateSpaceFolder(name);
        const entry = await LocalStorage.getOrCreateSpaceRegistryEntry(folder.id, { name, color });
        return {
            id: entry.spaceUuid,
            spaceUuid: entry.spaceUuid,
            uuid: entry.spaceUuid,
            bookmarkFolderId: folder.id,
            name,
            color: entry.color || color,
            ...(entry.shade ? { shade: entry.shade } : {}),
            ...(entry.icon ? { icon: entry.icon } : {}),
            spaceBookmarks: [],
            temporaryTabs: [],
            pinnedTabs: []
        };
    }
    async initialize() {
        if (this.initialized) return;
        const data = await chrome.storage.local.get([
            'spaces',
            'spaceModelVersion',
            'spaceTabSnapshot',
            'archivedTabs'
        ]);
        const session = await chrome.storage.session.get([
            'spaceSession',
            'spaceRestoreQueue',
            'activeSpaces',
            'lastActiveSpace',
            'restoredTabRanks',
            'hiddenTabs',
            'linkTails',
            'linkPins'
        ]);
        this.spaces = data.spaces || [];
        this.snapshotByTab = new Map((data.spaceTabSnapshot || []).filter(t => t.tabId).map(t => [t.tabId, t]));
        this.provisional = new Set();
        this.restoredMetadata = [];
        // Window Chrome reopened -> the closed window it brought back, and window after a restart
        // -> the window it was before (restore-records.js).
        this.reopenedWindows = new Map();
        this.restartedWindows = new Map();
        this.restoredRanks = new Map(session.restoredTabRanks || []);
        this.active = session.activeSpaces || {};
        this.lastActive = session.lastActiveSpace || null;
        await readStoreSettings(this);
        const live = await chrome.tabs.query({});
        // Opener tab -> the links opened from it since the user last switched to it.
        this.linkTails = new LinkTails(session.linkTails);
        this.linkPins = new LinkPins(session.linkPins);
        let newSession = false;
        if (data.spaceModelVersion !== 2) {
            newSession = true;
            const idMap = new Map();
            const migrated = [];
            const legacyGroups = this.spaces.length ? await chrome.tabGroups.query({}) : [];
            for (const old of this.spaces) {
                const space = await this.makeSpace(old.name, old.color);
                idMap.set(old.id, space.id);
                // Legacy groups are read once to preserve existing users' membership.
                const namedGroups = legacyGroups.filter(g => g.title === old.name);
                const legacyIds = new Set(namedGroups.length ? namedGroups.map(g => g.id) : [old.id]);
                const members = live.filter(t => legacyIds.has(t.groupId) && !t.pinned);
                const pinned = old.spaceBookmarks || [];
                space.spaceBookmarks = members.filter(t => pinned.includes(t.id)).map(t => t.id);
                space.temporaryTabs = members.filter(t => !pinned.includes(t.id)).map(t => t.id);
                const existing = migrated.find(s => s.id === space.id);
                if (existing) {
                    for (const key of sections) existing[key].push(...space[key]);
                } else migrated.push(space);
            }
            this.spaces = migrated;
            if (migrated.length) await chrome.storage.local.set({ tabGroupImportDismissed: true });
            if (data.archivedTabs)
                await chrome.storage.local.set({
                    archivedTabs: data.archivedTabs.map(t => ({ ...t, spaceId: idMap.get(t.spaceId) || t.spaceId }))
                });
            this.restoreQueue = [];
        } else if (!session.spaceSession && sameSessionAs(data.spaceTabSnapshot || [], live)) {
            // Sidecove updated (or reloaded) while Chrome ran: every tab keeps its id, so its
            // space, section, name and favorite link stay as saved. Only the idle times start
            // again, as at a restart.
            this.restoreQueue = stillWaiting(data.spaceTabSnapshot);
            await this.tabRecords.apply({ op: 'resetActivity' });
        } else if (!session.spaceSession) {
            newSession = true;
            // Chrome tab IDs are session-local. Never accept an old ID after restart.
            this.restoreQueue = forNewSession(data.spaceTabSnapshot || []);
            this.spaces.forEach(s => {
                s.spaceBookmarks = [];
                s.temporaryTabs = [];
                s.pinnedTabs = [];
                delete s.lastTab;
            });
            this.active = {};
            this.lastActive = null;
            this.restoredRanks.clear();
            await this.tabRecords.apply({ op: 'reset' });
        } else {
            this.restoreQueue = session.spaceRestoreQueue || [];
        }
        await this.discoverBookmarkSpaces();
        if (!this.spaces.length) {
            this.spaces.push(await this.makeSpace(this.defaultSpaceName));
        }
        const valid = new Set(live.map(t => t.id));
        // A worker that restarts while Clean All is waiting must not take its tabs back in.
        this.hidden = new Set((session.hiddenTabs || []).filter(id => valid.has(id)));
        for (const space of this.spaces)
            for (const key of sections) space[key] = (space[key] || []).filter(id => valid.has(id));
        for (const tab of filedAtStart(this, live)) this.track(tab, { created: true });
        // Pair up the split views Chrome restored. A worker restart keeps the order the user chose.
        if (data.spaceModelVersion !== 2 || newSession)
            alignSplitsInSpaces(this.spaces, live, { shownSpaces: this.active });
        this.initialized = true;
        await this.persist();
    }
    // Bookmark folders are durable space definitions regardless of Chrome group sync.
    // Run on every worker startup and sidebar read, including version-2 installations.
    async discoverBookmarkSpaces() {
        const before = JSON.stringify(this.spaces);
        const root = await LocalStorage.getOrCreateSidecoveFolder();
        const folders = (await chrome.bookmarks.getChildren(root.id)).filter(node => !node.url);
        for (const folder of folders) {
            let space = this.spaces.find(space => space.bookmarkFolderId === folder.id);
            if (!space) {
                // Recover a missing/stale folder association without duplicating the space.
                space = this.spaces.find(
                    space => space.name === folder.title && !folders.some(node => node.id === space.bookmarkFolderId)
                );
                if (space) space.bookmarkFolderId = folder.id;
                else {
                    this.spaces.push(await this.makeSpace(folder.title, 'grey', folder));
                    continue;
                }
            }
            space.name = folder.title;
        }
        // Bookmark folders are durable, so discovery also restores their order in the switcher.
        const rank = new Map(folders.map((folder, index) => [folder.id, index]));
        this.spaces.sort(
            (a, b) =>
                (rank.get(a.bookmarkFolderId) ?? folders.length) - (rank.get(b.bookmarkFolderId) ?? folders.length)
        );
        return before !== JSON.stringify(this.spaces);
    }
    // `created`: Chrome has just created or listed the tab, rather than its address changing.
    track(tab, { created = false } = {}) {
        if (this.hidden.has(tab.id)) return;
        const url = tab.url || tab.pendingUrl;
        // The side panel's own page is not a tab the user reads, so it never joins a space (tests
        // and debugging open it in a tab). Every other Sidecove page, such as settings or the
        // setup guide shown after an update, is listed like any other tab.
        if (isSidePanelPage(url)) {
            for (const space of this.spaces)
                for (const key of sections) space[key] = space[key].filter(id => id !== tab.id);
            return;
        }
        const existing = ownerOf(this.spaces, tab.id);
        // Native pins keep their space, but live in the top favicon bar rather than
        // either list. Unpinning returns them to that same space as ordinary tabs.
        if (existing && !unpinnedCopyPlaced(this, existing, tab)) updateNativePinSection(existing, tab);
        if (existing) {
            if (!this.provisional.has(tab.id) || !url) return;
            this.provisional.delete(tab.id);
            if (this.restoreRecordIndex(tab, url, created) < 0) return;
            for (const key of sections) existing[key] = existing[key].filter(id => id !== tab.id);
        }
        if (!url) this.provisional.add(tab.id);
        const restoredIndex = this.restoreRecordIndex(tab, url, created);
        const restored = restoredIndex >= 0 ? this.restoreQueue.splice(restoredIndex, 1)[0] : null;
        noteReopened(this.reopenedWindows, tab, restored);
        noteRestarted(this.restartedWindows, tab, restored);
        // Chrome can attach the current tab as opener even for Cmd/Ctrl+T.
        // A blank new-tab page belongs to the selected space, not that incidental opener.
        const isNewTabPage = !url || /^(chrome:\/\/(newtab|new-tab-page)\/?|about:blank)$/.test(url);
        const openerSpace = isNewTabPage
            ? null
            : spaceForActivation(this.spaces, tab.openerTabId, this.perSpacePinnedFavorites);
        // A window with no space of its own yet (such as one Chrome opens for a link from another
        // app) uses the space last in use in any window; the default space is for when there
        // is none yet.
        const space =
            this.spaces.find(s => s.id === restored?.spaceId) ||
            openerSpace ||
            this.spaces.find(s => s.id === this.active[tab.windowId]) ||
            this.spaces.find(s => s.id === this.lastActive) ||
            this.spaces.find(s => s.name === this.defaultSpaceName) ||
            this.spaces[0];
        if (!space) return;
        const key = tab.pinned ? 'pinnedTabs' : restored?.section || 'temporaryTabs';
        placeNewTab(this, space, key, tab, { restored, url, isNewTabPage });
    }
    restoreRecordIndex(tab, url, created) {
        const spaceIds = new Set(this.spaces.map(s => s.id));
        return restoreRecordFor(this.restoreQueue, tab, {
            url,
            created,
            spaceIds,
            reopened: this.reopenedWindows,
            restarted: this.restartedWindows
        });
    }
    async persist() {
        const tabs = new Map((await chrome.tabs.query({})).map(t => [t.id, t]));
        this.restoreQueue = this.restoreQueue.filter(t => this.spaces.some(s => s.id === t.spaceId));
        if (this.restoredMetadata.length) {
            const records = this.restoredMetadata;
            this.restoredMetadata = [];
            await this.tabRecords.apply({ op: 'restore', records });
        }
        const metadata = await chrome.storage.local.get([TAB_LINKS_KEY, TAB_NAMES_KEY]);
        const pinnedStates = metadata[TAB_LINKS_KEY] || {};
        const overrides = metadata[TAB_NAMES_KEY] || {};
        const snapshot = [];
        for (const space of this.spaces)
            for (const section of sections) {
                space[section] = [...new Set(space[section])].filter(id => tabs.has(id));
                space[section].forEach((id, order) => {
                    const tab = tabs.get(id);
                    const record = {
                        tabId: id,
                        spaceId: space.id,
                        section,
                        order: this.restoredRanks.get(id) ?? order,
                        url: tab.url || tab.pendingUrl || '',
                        windowId: tab.windowId,
                        index: tab.index,
                        ...(pinnedStates[id] ? { pinnedState: pinnedStates[id] } : {}),
                        ...(overrides[id] ? { nameOverride: overrides[id] } : {})
                    };
                    snapshot.push(record);
                    this.snapshotByTab.set(id, record);
                });
            }
        await chrome.storage.local.set({
            spaces: clone(this.spaces),
            spaceModelVersion: 2,
            spaceTabSnapshot: [...snapshot, ...forSnapshot(this.restoreQueue)]
        });
        await chrome.storage.session.set({
            spaceSession: true,
            activeSpaces: this.active,
            lastActiveSpace: this.lastActive,
            spaceRestoreQueue: this.restoreQueue,
            restoredTabRanks: [...this.restoredRanks],
            hiddenTabs: [...this.hidden],
            linkTails: this.linkTails.entries(),
            linkPins: this.linkPins.entries()
        });
        try {
            await this.onPersisted?.([...tabs.values()]);
        } catch (error) {
            Logger.warn('Could not note what each window holds:', error);
        }
        try {
            await syncSpaceGroups(this.spaces, this.active);
        } catch (error) {
            console.warn('Tab group sync deferred:', error);
        }
    }
    async dispatch(message) {
        return this.run(async () => {
            switch (message.action) {
                case 'get':
                    if (await this.discoverBookmarkSpaces()) await this.persist();
                    break;
                case 'patch':
                    for (const next of message.after) {
                        const prev = message.before.find(s => s.id === next.id);
                        for (const key of sections)
                            if (JSON.stringify(next[key]) !== JSON.stringify(prev?.[key])) {
                                for (const id of next[key] || []) this.restoredRanks.delete(id);
                            }
                    }
                    this.spaces = applySpacePatch(this.spaces, message.before, message.after);
                    if (!this.spaces.length) this.spaces.push(await this.makeSpace(this.defaultSpaceName));
                    // Shared pins survive deleting a space; give any orphan a remaining owner.
                    for (const tab of await chrome.tabs.query({ pinned: true })) {
                        if (tab.pinned && !ownerOf(this.spaces, tab.id)) this.track(tab);
                    }
                    break;
                case 'activate':
                    this.active[message.windowId] = message.spaceId;
                    // A panel starting up reports its window's space; only a real switch is "last used".
                    if (!message.initial) this.lastActive = message.spaceId;
                    break;
                case 'hide':
                    hideTabs(this.spaces, message.tabIds);
                    for (const id of message.tabIds) this.hidden.add(id);
                    break;
                case 'unhide': {
                    for (const id of message.tabIds) this.hidden.delete(id);
                    const target = this.spaces.find(s => s.id === message.spaceId);
                    // Nothing to show again: leave the list in the order it is in now.
                    if (!message.tabIds.length) break;
                    if (target) {
                        const pinnedIds = new Set(
                            (await chrome.tabs.query({})).filter(tab => tab.pinned).map(tab => tab.id)
                        );
                        showTabs(this.spaces, target, { tabIds: message.tabIds, order: message.order, pinnedIds });
                    } else {
                        // The space is gone: the tabs join whichever space a new tab would.
                        for (const tab of await chrome.tabs.query({})) {
                            if (message.tabIds.includes(tab.id)) this.track(tab);
                        }
                    }
                    break;
                }
                case 'assignPin':
                case 'assign': {
                    const target = this.spaces.find(s => s.id === message.spaceId);
                    if (target) {
                        this.provisional.delete(message.tabId);
                        for (const space of this.spaces)
                            for (const key of sections) space[key] = space[key].filter(id => id !== message.tabId);
                        target[
                            message.action === 'assignPin'
                                ? 'pinnedTabs'
                                : message.pinned
                                  ? 'spaceBookmarks'
                                  : 'temporaryTabs'
                        ].push(message.tabId);
                    }
                    break;
                }
                case 'import': {
                    const groups = await chrome.tabGroups.query({ windowId: message.windowId });
                    const tabs = await chrome.tabs.query({ windowId: message.windowId });
                    for (const group of groups) {
                        let name = group.title || 'Imported space';
                        const base = name;
                        for (let i = 2; this.spaces.some(s => s.name === name); i++) name = `${base} ${i}`;
                        const space = await this.makeSpace(name, group.color);
                        const ids = tabs.filter(t => t.groupId === group.id && !t.pinned).map(t => t.id);
                        for (const old of this.spaces)
                            for (const key of sections) old[key] = old[key].filter(id => !ids.includes(id));
                        space.temporaryTabs = ids;
                        this.spaces.push(space);
                    }
                    await chrome.storage.local.set({ tabGroupImportDismissed: true });
                    break;
                }
                case 'importSpaces':
                    await importSpaces(this, message.plan, { chrome, storage: LocalStorage });
                    break;
                default:
                    throw new Error('Unknown space action');
            }
            if (message.action !== 'get') await this.persist();
            return clone(this.spaces);
        });
    }
    install() {
        installSpaceStoreEvents(this);
    }
}
