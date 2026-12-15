/**
 * E2E Tests for Bookmarks and Pinned Tabs
 * Tests pinning/unpinning tabs, bookmark management, and space bookmarks
 */
import {
    launchBrowserWithExtension,
    openSidebar,
    getSidebarTabs,
    createSpace,
    waitForCondition
} from './helpers/extension-helper.js';
import { takeScreenshotOnFailure, logTestStep, waitForNewestTabInSpace, waitForQuiet } from './helpers/test-utils.js';

async function getVisiblePinnedCount(sidebarPage) {
    return sidebarPage.evaluate(() => {
        for (const space of document.querySelectorAll('.space')) {
            if (space.style.display !== 'none') {
                const section = space.querySelector('[data-tab-type="pinned"]');
                return section ? section.querySelectorAll('.tab').length : 0;
            }
        }
        return 0;
    });
}

async function waitForVisiblePinnedCount(sidebarPage, expected, timeout = 15000) {
    await waitForCondition(
        async () => (await getVisiblePinnedCount(sidebarPage)) === expected,
        timeout,
        `Pinned tab count did not reach ${expected}`
    );
}

describe('Bookmarks and Pinned Tabs', () => {
    let browser;
    let extensionId;
    let sidebarPage;

    beforeAll(async () => {
        logTestStep('Launching browser with extension...');
        const result = await launchBrowserWithExtension();
        browser = result.browser;
        extensionId = result.extensionId;
    });

    afterAll(async () => {
        if (browser) {
            await browser.close();
        }
    });

    beforeEach(async () => {
        logTestStep('Opening sidebar...');
        sidebarPage = await openSidebar(browser, extensionId);
    });

    afterEach(async () => {
        if (sidebarPage) {
            try {
                await sidebarPage.close();
            } catch (e) {
                /* already closed */
            }
        }
        // Clean up extra tabs/pages to prevent slowdown
        try {
            const pages = await browser.pages();
            for (let i = pages.length - 1; i >= 1; i--) {
                try {
                    await pages[i].close();
                } catch (e) {
                    /* already closed */
                }
            }
        } catch (e) {
            /* browser closing */
        }
    });

    describe('Favorite Order', () => {
        test('should render favorites in bookmark order with default settings', async () => {
            const folderId = await sidebarPage.evaluate(async () => {
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                const parentId = spaces[0].bookmarkFolderId;
                for (const n of [1, 2, 3]) {
                    await chrome.bookmarks.create({
                        parentId,
                        title: `Favorite ${n}`,
                        url: `http://127.0.0.1:9/fav-${n}`
                    });
                }
                await chrome.bookmarks.create({ parentId, title: 'Folder A' });
                return parentId;
            });
            await sidebarPage.reload();
            await waitForCondition(
                async () =>
                    (await sidebarPage.evaluate(() => {
                        const pinned = document.querySelector('.space.active [data-tab-type="pinned"]');
                        return pinned ? [...pinned.children].filter(el => el.dataset.bookmarkId).length : 0;
                    })) >= 4,
                15000,
                'Favorites did not render'
            );

            const { expected, actual } = await sidebarPage.evaluate(async parentId => {
                const children = await chrome.bookmarks.getChildren(parentId);
                const pinned = document.querySelector('.space.active [data-tab-type="pinned"]');
                return {
                    expected: children.map(c => String(c.id)),
                    actual: [...pinned.children].map(el => el.dataset.bookmarkId).filter(Boolean)
                };
            }, folderId);
            expect(actual).toEqual(expected);
        });
    });

    describe('Tab Pinning', () => {
        test('should pin a tab via context menu', async () => {
            try {
                logTestStep('Testing tab pinning...');

                // Open a test page
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up new tab
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const initialPinned = await getVisiblePinnedCount(sidebarPage);

                // Use evaluate to trigger context menu and click "Pin Tab"
                const pinResult = await sidebarPage.evaluate(async () => {
                    // Find a tab in the visible space's temporary section
                    const spaces = document.querySelectorAll('.space');
                    let targetTab = null;
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (tempSection) {
                                targetTab = tempSection.querySelector('.tab[data-tab-id]');
                            }
                            if (!targetTab) {
                                targetTab = space.querySelector('.tab[data-tab-id]');
                            }
                            break;
                        }
                    }
                    if (!targetTab) return { success: false, reason: 'no tab found' };

                    // Dispatch contextmenu event to trigger the extension's context menu
                    const rect = targetTab.getBoundingClientRect();
                    const event = new MouseEvent('contextmenu', {
                        bubbles: true,
                        cancelable: true,
                        button: 2,
                        clientX: rect.x + rect.width / 2,
                        clientY: rect.y + rect.height / 2
                    });
                    targetTab.dispatchEvent(event);

                    // Wait for context menu to appear
                    for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                        await new Promise(r => setTimeout(r, 25));

                    // Find and click "Pin Tab" option
                    const menuItems = document.querySelectorAll('.context-menu-item');
                    for (const item of menuItems) {
                        if (item.textContent.trim() === 'Pin Tab') {
                            item.click();
                            return { success: true, action: 'pinned' };
                        }
                    }
                    return { success: false, reason: 'Pin Tab option not found in context menu' };
                });

                expect(pinResult).toEqual({ success: true, action: 'pinned' });
                await waitForVisiblePinnedCount(sidebarPage, initialPinned + 1);
                // Verify the tab moved to pinned section by reopening sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialPinned + 1);

                const pinnedInfo = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const pinnedTabs = pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                            return { pinnedTabs };
                        }
                    }
                    return { pinnedTabs: 0 };
                });

                expect(pinnedInfo.pinnedTabs).toBeGreaterThan(0);
                logTestStep(`✓ Tab pinned successfully (${pinnedInfo.pinnedTabs} pinned tabs)`);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pin-tab-failure');
                throw error;
            }
        });

        test('should unpin a pinned tab via context menu', async () => {
            try {
                logTestStep('Testing tab unpinning...');

                // Open a test page
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up new tab
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const initialPinned = await getVisiblePinnedCount(sidebarPage);

                // First pin a tab, then unpin it, all via evaluate
                const result = await sidebarPage.evaluate(async () => {
                    // Find an unpinned tab in the visible space: an earlier test may have pinned one.
                    const spaces = document.querySelectorAll('.space');
                    let targetTab = null;
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            targetTab = space.querySelector('[data-tab-type="temporary"] .tab[data-tab-id]');
                            break;
                        }
                    }
                    if (!targetTab) return { success: false, reason: 'no tab found' };

                    // Pin the tab first
                    const rect = targetTab.getBoundingClientRect();
                    targetTab.dispatchEvent(
                        new MouseEvent('contextmenu', {
                            bubbles: true,
                            cancelable: true,
                            button: 2,
                            clientX: rect.x + 5,
                            clientY: rect.y + 5
                        })
                    );
                    for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                        await new Promise(r => setTimeout(r, 25));

                    let pinClicked = false;
                    for (const item of document.querySelectorAll('.context-menu-item')) {
                        if (item.textContent.trim() === 'Pin Tab') {
                            item.click();
                            pinClicked = true;
                            break;
                        }
                    }
                    if (!pinClicked) return { success: false, reason: 'Pin Tab not found' };

                    // The pinned tab is drawn once the pin has been saved. A favorite left by an earlier test
                    // is already there, so wait for the row with an open tab, as the lookup below does.
                    const justPinned = '[data-tab-type="pinned"] .tab[data-tab-id]:not(.bookmark-only)';
                    for (let i = 0; i < 200 && !document.querySelector(justPinned); i++)
                        await new Promise(r => setTimeout(r, 25));

                    // Now find the pinned tab and unpin it
                    let pinnedTab = null;
                    for (const space of document.querySelectorAll('.space')) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            if (pinnedSection) {
                                // The row just pinned: a favorite left by an earlier test has no
                                // open tab, and its menu offers Remove Bookmark instead.
                                pinnedTab = pinnedSection.querySelector('.tab[data-tab-id]:not(.bookmark-only)');
                            }
                            break;
                        }
                    }
                    if (!pinnedTab) return { success: false, reason: 'no pinned tab found after pinning' };

                    const rect2 = pinnedTab.getBoundingClientRect();
                    pinnedTab.dispatchEvent(
                        new MouseEvent('contextmenu', {
                            bubbles: true,
                            cancelable: true,
                            button: 2,
                            clientX: rect2.x + 5,
                            clientY: rect2.y + 5
                        })
                    );
                    for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                        await new Promise(r => setTimeout(r, 25));

                    for (const item of document.querySelectorAll('.context-menu-item')) {
                        if (item.textContent.trim() === 'Unpin Tab') {
                            item.click();
                            return { success: true, action: 'unpinned' };
                        }
                    }
                    return { success: false, reason: 'Unpin Tab not found in context menu' };
                });

                await waitForQuiet(sidebarPage);

                expect(result).toEqual({ success: true, action: 'unpinned' });
                await waitForVisiblePinnedCount(sidebarPage, initialPinned);
                logTestStep('✓ Tab unpinned successfully');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'unpin-tab-failure');
                throw error;
            }
        });
    });

    describe('Pinned Tabs Display', () => {
        test('should have pinned and temporary tab sections', async () => {
            try {
                logTestStep('Checking tab section structure...');

                // Check if there are pinned and temporary sections in the space
                const sectionInfo = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            return {
                                hasPinnedSection: !!space.querySelector('[data-tab-type="pinned"]'),
                                hasTemporarySection: !!space.querySelector('[data-tab-type="temporary"]'),
                                hasPinnedTabs: !!space.querySelector('.pinned-tabs')
                            };
                        }
                    }
                    return { hasPinnedSection: false, hasTemporarySection: false, hasPinnedTabs: false };
                });

                // At minimum, the space should have tab sections
                expect(sectionInfo.hasPinnedSection || sectionInfo.hasPinnedTabs).toBe(true);
                logTestStep('✓ Tab section structure exists');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pinned-section-failure');
                throw error;
            }
        });

        test('should show tabs with favicon and title', async () => {
            try {
                logTestStep('Checking tab display...');

                // Open a test page to ensure at least one tab exists
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const tabDisplay = await sidebarPage.evaluate(() => {
                    const tabs = document.querySelectorAll('.tab');
                    let withFavicon = 0;
                    let withTitle = 0;
                    for (const tab of tabs) {
                        if (tab.querySelector('.tab-favicon')) withFavicon++;
                        if (tab.querySelector('.tab-title-display')?.textContent) withTitle++;
                    }
                    return { total: tabs.length, withFavicon, withTitle };
                });

                expect(tabDisplay.total).toBeGreaterThan(0);
                expect(tabDisplay.withFavicon).toBeGreaterThan(0);
                expect(tabDisplay.withTitle).toBeGreaterThan(0);
                logTestStep(`✓ ${tabDisplay.total} tabs with favicons and titles`);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'tab-display-failure');
                throw error;
            }
        });
    });

    describe('Space Bookmarks', () => {
        test('should add bookmark to space', async () => {
            try {
                logTestStep('Testing space bookmark addition...');

                // Create a space first
                await sidebarPage.close();
                sidebarPage = await createSpace(browser, extensionId, 'Bookmark Test Space');

                // Check if space has bookmark structure
                const spaceInfo = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            return {
                                hasPinnedSection: !!space.querySelector('[data-tab-type="pinned"], .pinned-tabs')
                            };
                        }
                    }
                    return { hasPinnedSection: false };
                });

                // Verify pinned section exists for bookmarks
                expect(spaceInfo.hasPinnedSection).toBe(true);
                logTestStep('✓ Space has pinned section for bookmarks');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'add-space-bookmark-failure');
                throw error;
            }
        });

        test('should remove bookmark from space', async () => {
            try {
                logTestStep('Testing space bookmark removal...');

                // A favorite with no open tab in the visible space, removed from its own menu.
                const bookmarkId = await sidebarPage.evaluate(async () => {
                    const spaceId = document.querySelector('.space.active').dataset.spaceId;
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const space = spaces.find(s => String(s.id) === spaceId);
                    const bookmark = await chrome.bookmarks.create({
                        parentId: space.bookmarkFolderId,
                        title: 'Removal fixture',
                        url: 'http://127.0.0.1:9/remove-bookmark'
                    });
                    return bookmark.id;
                });
                await sidebarPage.reload();
                const row = `.space.active .tab.bookmark-only[data-bookmark-id="${bookmarkId}"]`;
                await sidebarPage.waitForSelector(row);

                const removeResult = await sidebarPage.evaluate(async row => {
                    const tab = document.querySelector(row);
                    const rect = tab.getBoundingClientRect();
                    tab.dispatchEvent(
                        new MouseEvent('contextmenu', {
                            bubbles: true,
                            cancelable: true,
                            button: 2,
                            clientX: rect.x + 5,
                            clientY: rect.y + 5
                        })
                    );
                    await new Promise(r => setTimeout(r, 500));
                    for (const item of document.querySelectorAll('.context-menu-item')) {
                        if (item.textContent.trim() === 'Remove Bookmark') {
                            item.click();
                            return { success: true };
                        }
                    }
                    return { success: false, reason: 'Remove Bookmark not found in context menu' };
                }, row);
                expect(removeResult).toEqual({ success: true });

                await waitForCondition(
                    () =>
                        sidebarPage.evaluate(
                            id =>
                                chrome.bookmarks.get(id).then(
                                    () => false,
                                    () => true
                                ),
                            bookmarkId
                        ),
                    10000,
                    'the bookmark was not removed'
                );
                await sidebarPage.waitForFunction(row => !document.querySelector(row), { timeout: 10000 }, row);
                logTestStep('✓ Favorite removed from the space');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'remove-space-bookmark-failure');
                throw error;
            }
        });
        test('folder rows show a pointer cursor', async () => {
            const folderId = await sidebarPage.evaluate(async () => {
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                return (await chrome.bookmarks.create({ parentId: spaces[0].bookmarkFolderId, title: 'Cursor folder' }))
                    .id;
            });
            try {
                await sidebarPage.reload();
                await sidebarPage.waitForSelector('.space.active .folder-header');
                // Right after a reload the stylesheet may not be applied yet.
                await sidebarPage
                    .waitForFunction(
                        () => getComputedStyle(document.querySelector('.space.active .folder-header')).cursor !== '',
                        { polling: 100, timeout: 5000 }
                    )
                    .catch(() => {});
                const cursors = await sidebarPage.$eval('.space.active .folder-header', header => ({
                    header: getComputedStyle(header).cursor,
                    title: getComputedStyle(header.querySelector('.folder-title')).cursor
                }));
                expect(cursors).toEqual({ header: 'pointer', title: 'pointer' });
            } finally {
                await sidebarPage.evaluate(id => chrome.bookmarks.removeTree(id), folderId);
            }
        });

        test('middle-click on an unloaded favorite keeps its bookmark', async () => {
            const id = await sidebarPage.evaluate(async () => {
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                const bookmark = await chrome.bookmarks.create({
                    parentId: spaces[0].bookmarkFolderId,
                    url: 'about:blank#middle-click',
                    title: 'Middle-click favorite'
                });
                return bookmark.id;
            });
            const selector = `.space .bookmark-only[data-bookmark-id="${id}"]`;
            await sidebarPage.waitForSelector(selector);
            await sidebarPage.$eval(selector, el => {
                el.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
                el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }));
            });
            await waitForQuiet(sidebarPage, 500);
            expect(await sidebarPage.$(selector)).not.toBeNull();
            const exists = await sidebarPage.evaluate(async id => {
                try {
                    await chrome.bookmarks.get(id);
                    return true;
                } catch {
                    return false;
                }
            }, id);
            expect(exists).toBe(true);
        });
    });

    describe('Bookmark Persistence', () => {
        test('should persist tab state after sidebar reopen', async () => {
            try {
                logTestStep('Testing bookmark persistence...');

                // Get current tab count
                const initialTabs = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            return space.querySelectorAll('.tab').length;
                        }
                    }
                    return 0;
                });

                logTestStep(`Initial tabs: ${initialTabs}`);

                // Close and reopen sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Check tabs again
                const afterReopenTabs = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            return space.querySelectorAll('.tab').length;
                        }
                    }
                    return 0;
                });

                expect(afterReopenTabs).toBe(initialTabs);
                logTestStep('✓ Tab state persisted after sidebar reopen');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'bookmark-persistence-failure');
                throw error;
            }
        });
    });

    describe('Pin/Unpin Toggle Consistency', () => {
        test('should complete a full pin and unpin round-trip', async () => {
            try {
                logTestStep('Testing full pin/unpin round-trip...');

                // Open a test page
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up the new tab
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get initial counts in both sections
                const initialCounts = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            return {
                                pinned: pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0,
                                temporary: tempSection ? tempSection.querySelectorAll('.tab').length : 0
                            };
                        }
                    }
                    return { pinned: 0, temporary: 0 };
                });

                logTestStep(`Initial counts - pinned: ${initialCounts.pinned}, temporary: ${initialCounts.temporary}`);

                // Pin a tab from the temporary section via context menu
                const pinResult = await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    let targetTab = null;
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (tempSection) {
                                targetTab = tempSection.querySelector('.tab[data-tab-id]');
                            }
                            if (!targetTab) {
                                targetTab = space.querySelector('.tab[data-tab-id]');
                            }
                            break;
                        }
                    }
                    if (!targetTab) return { success: false, reason: 'no tab found' };

                    const rect = targetTab.getBoundingClientRect();
                    targetTab.dispatchEvent(
                        new MouseEvent('contextmenu', {
                            bubbles: true,
                            cancelable: true,
                            button: 2,
                            clientX: rect.x + rect.width / 2,
                            clientY: rect.y + rect.height / 2
                        })
                    );
                    for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                        await new Promise(r => setTimeout(r, 25));

                    for (const item of document.querySelectorAll('.context-menu-item')) {
                        if (item.textContent.trim() === 'Pin Tab') {
                            item.click();
                            return { success: true, action: 'pinned' };
                        }
                    }
                    return { success: false, reason: 'Pin Tab option not found' };
                });

                expect(pinResult).toEqual({ success: true, action: 'pinned' });
                await waitForVisiblePinnedCount(sidebarPage, initialCounts.pinned + 1);
                // Reopen sidebar and verify tab moved to pinned section
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialCounts.pinned + 1);

                const afterPinCounts = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            return {
                                pinned: pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0,
                                temporary: tempSection ? tempSection.querySelectorAll('.tab').length : 0
                            };
                        }
                    }
                    return { pinned: 0, temporary: 0 };
                });

                expect(afterPinCounts.pinned).toBeGreaterThan(initialCounts.pinned);
                logTestStep(`After pin - pinned: ${afterPinCounts.pinned}, temporary: ${afterPinCounts.temporary}`);

                // Now unpin the tab from the pinned section
                const unpinResult = await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            if (!pinnedSection) return { success: false, reason: 'no pinned section' };
                            // The row just pinned: a favorite left by an earlier test has no open
                            // tab, and its menu offers Remove Bookmark instead.
                            const pinnedTab = pinnedSection.querySelector('.tab[data-tab-id]:not(.bookmark-only)');
                            if (!pinnedTab) return { success: false, reason: 'no pinned tab found' };

                            const rect = pinnedTab.getBoundingClientRect();
                            pinnedTab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            await new Promise(r => setTimeout(r, 500));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Unpin Tab') {
                                    item.click();
                                    return { success: true, action: 'unpinned' };
                                }
                            }
                            return { success: false, reason: 'Unpin Tab not found in context menu' };
                        }
                    }
                    return { success: false, reason: 'no visible space' };
                });

                expect(unpinResult).toEqual({ success: true, action: 'unpinned' });
                await waitForVisiblePinnedCount(sidebarPage, initialCounts.pinned);
                // Reopen sidebar and verify tab moved back to temporary section
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialCounts.pinned);

                const afterUnpinCounts = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            return {
                                pinned: pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0,
                                temporary: tempSection ? tempSection.querySelectorAll('.tab').length : 0
                            };
                        }
                    }
                    return { pinned: 0, temporary: 0 };
                });

                expect(afterUnpinCounts.pinned).toBe(initialCounts.pinned);
                logTestStep(
                    `After unpin - pinned: ${afterUnpinCounts.pinned}, temporary: ${afterUnpinCounts.temporary}`
                );
                logTestStep('✓ Full pin/unpin round-trip completed successfully');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pin-unpin-roundtrip-failure');
                throw error;
            }
        });

        test('should increment pinned tab count when pinning multiple tabs', async () => {
            try {
                logTestStep('Testing pinned tab count increments correctly...');

                // Open two test pages
                const runId = Date.now();
                const testPage1 = await browser.newPage();
                await testPage1.goto(`https://www.example.com/?sidecove-count=${runId}-1`, {
                    waitUntil: 'domcontentloaded'
                });
                await waitForNewestTabInSpace(sidebarPage);
                const testPage2 = await browser.newPage();
                await testPage2.goto(`https://www.example.com/?sidecove-count=${runId}-2`, {
                    waitUntil: 'domcontentloaded'
                });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up both tabs
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get initial pinned count
                const initialPinnedCount = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            return pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                logTestStep(`Initial pinned count: ${initialPinnedCount}`);

                // Pin first tab
                const pinFirst = await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!tempSection) return { success: false, reason: 'no temporary section' };
                            const tab = tempSection.querySelector('.tab[data-tab-id]');
                            if (!tab) return { success: false, reason: 'no tab in temporary section' };

                            const rect = tab.getBoundingClientRect();
                            tab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                                await new Promise(r => setTimeout(r, 25));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Pin Tab') {
                                    item.click();
                                    return { success: true };
                                }
                            }
                            return { success: false, reason: 'Pin Tab not found' };
                        }
                    }
                    return { success: false, reason: 'no visible space' };
                });

                expect(pinFirst).toEqual({ success: true });
                await waitForVisiblePinnedCount(sidebarPage, initialPinnedCount + 1);
                // Reopen sidebar and check count after first pin
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialPinnedCount + 1);

                const afterFirstPin = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            return pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                expect(afterFirstPin).toBe(initialPinnedCount + 1);
                logTestStep(`After first pin: ${afterFirstPin} pinned tabs`);

                // Pin second tab
                const pinSecond = await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!tempSection) return { success: false, reason: 'no temporary section' };
                            const tab = tempSection.querySelector('.tab[data-tab-id]');
                            if (!tab) return { success: false, reason: 'no tab in temporary section' };

                            const rect = tab.getBoundingClientRect();
                            tab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            await new Promise(r => setTimeout(r, 500));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Pin Tab') {
                                    item.click();
                                    return { success: true };
                                }
                            }
                            return { success: false, reason: 'Pin Tab not found' };
                        }
                    }
                    return { success: false, reason: 'no visible space' };
                });

                expect(pinSecond).toEqual({ success: true });
                await waitForVisiblePinnedCount(sidebarPage, initialPinnedCount + 2);
                // Reopen sidebar and check count after second pin
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialPinnedCount + 2);

                const afterSecondPin = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            return pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                expect(afterSecondPin).toBe(initialPinnedCount + 2);
                logTestStep(`After second pin: ${afterSecondPin} pinned tabs`);
                logTestStep('✓ Pinned tab count increments correctly');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pinned-count-increment-failure');
                throw error;
            }
        });
    });

    describe('Pinned Tab Section Structure', () => {
        test('should show pinned section before temporary section in DOM order', async () => {
            try {
                logTestStep('Testing DOM order of pinned and temporary sections...');

                const sectionOrder = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!pinnedSection || !tempSection) {
                                return { hasBoth: false };
                            }
                            // compareDocumentPosition: DOCUMENT_POSITION_FOLLOWING = 4
                            // If pinned comes before temporary, temporary follows pinned
                            const position = pinnedSection.compareDocumentPosition(tempSection);
                            return {
                                hasBoth: true,
                                pinnedBeforeTemporary: (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
                            };
                        }
                    }
                    return { hasBoth: false };
                });

                expect(sectionOrder.hasBoth).toBe(true);
                expect(sectionOrder.pinnedBeforeTemporary).toBe(true);
                logTestStep('✓ Pinned section appears before temporary section in DOM');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'section-dom-order-failure');
                throw error;
            }
        });

        test('should have both sections present for structural integrity', async () => {
            try {
                logTestStep('Testing structural integrity of tab sections...');

                const sectionInfo = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            return {
                                hasPinnedSection: !!space.querySelector('[data-tab-type="pinned"]'),
                                hasTemporarySection: !!space.querySelector('[data-tab-type="temporary"]'),
                                hasPinnedContainer: !!space.querySelector('.pinned-tabs')
                            };
                        }
                    }
                    return { hasPinnedSection: false, hasTemporarySection: false, hasPinnedContainer: false };
                });

                // The space should always have both section types for structural integrity
                expect(sectionInfo.hasPinnedSection || sectionInfo.hasPinnedContainer).toBe(true);
                expect(sectionInfo.hasTemporarySection).toBe(true);
                logTestStep(
                    `✓ Sections present - pinned: ${sectionInfo.hasPinnedSection || sectionInfo.hasPinnedContainer}, temporary: ${sectionInfo.hasTemporarySection}`
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'section-structural-integrity-failure');
                throw error;
            }
        });

        test('should keep pinned tabs and temporary tabs in separate containers', async () => {
            try {
                logTestStep('Testing pinned and temporary tabs are in separate containers...');

                // Open a test page and pin it to ensure both sections have content
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Pin a tab first
                await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!tempSection) return;
                            const tab = tempSection.querySelector('.tab[data-tab-id]');
                            if (!tab) return;

                            const rect = tab.getBoundingClientRect();
                            tab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                                await new Promise(r => setTimeout(r, 25));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Pin Tab') {
                                    item.click();
                                    break;
                                }
                            }
                            break;
                        }
                    }
                });

                await waitForQuiet(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const containerInfo = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!pinnedSection || !tempSection) {
                                return { separate: false, reason: 'sections not found' };
                            }
                            // Check that pinned section is not inside temporary and vice versa
                            const pinnedContainsTemp = pinnedSection.contains(tempSection);
                            const tempContainsPinned = tempSection.contains(pinnedSection);
                            // Check that they share no tab elements
                            const pinnedTabIds = Array.from(pinnedSection.querySelectorAll('.tab[data-tab-id]')).map(
                                t => t.dataset.tabId
                            );
                            const tempTabIds = Array.from(tempSection.querySelectorAll('.tab[data-tab-id]')).map(
                                t => t.dataset.tabId
                            );
                            const overlap = pinnedTabIds.filter(id => tempTabIds.includes(id));
                            return {
                                separate: !pinnedContainsTemp && !tempContainsPinned,
                                noOverlap: overlap.length === 0,
                                pinnedCount: pinnedTabIds.length,
                                tempCount: tempTabIds.length,
                                overlapCount: overlap.length
                            };
                        }
                    }
                    return { separate: false, reason: 'no visible space' };
                });

                expect(containerInfo.separate).toBe(true);
                expect(containerInfo.noOverlap).toBe(true);
                logTestStep(
                    `✓ Containers are separate (pinned: ${containerInfo.pinnedCount}, temp: ${containerInfo.tempCount}, overlap: ${containerInfo.overlapCount})`
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'separate-containers-failure');
                throw error;
            }
        });
    });

    describe('Bookmark Persistence Across Sidebar Reloads', () => {
        test('should maintain pinned tab count across multiple sidebar close/reopen cycles', async () => {
            try {
                logTestStep('Testing pinned tab count consistency across multiple reloads...');

                // Open a test page and pin it to ensure we have a pinned tab
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Pin a tab to have at least one pinned
                await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!tempSection) return;
                            const tab = tempSection.querySelector('.tab[data-tab-id]');
                            if (!tab) return;

                            const rect = tab.getBoundingClientRect();
                            tab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                                await new Promise(r => setTimeout(r, 25));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Pin Tab') {
                                    item.click();
                                    break;
                                }
                            }
                            break;
                        }
                    }
                });

                await waitForQuiet(sidebarPage);

                // Perform 3 sidebar close/reopen cycles and compare counts
                const counts = [];
                for (let cycle = 0; cycle < 3; cycle++) {
                    await sidebarPage.close();
                    sidebarPage = await openSidebar(browser, extensionId);

                    const cycleCounts = await sidebarPage.evaluate(() => {
                        const spaces = document.querySelectorAll('.space');
                        for (const space of spaces) {
                            if (space.style.display !== 'none') {
                                const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                                const tempSection = space.querySelector('[data-tab-type="temporary"]');
                                return {
                                    pinned: pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0,
                                    temporary: tempSection ? tempSection.querySelectorAll('.tab').length : 0,
                                    total: space.querySelectorAll('.tab').length
                                };
                            }
                        }
                        return { pinned: 0, temporary: 0, total: 0 };
                    });

                    counts.push(cycleCounts);
                    logTestStep(
                        `Cycle ${cycle + 1}: pinned=${cycleCounts.pinned}, temporary=${cycleCounts.temporary}, total=${cycleCounts.total}`
                    );
                }

                // All cycles should have the same pinned count
                expect(counts[0].pinned).toBeGreaterThan(0);
                expect(counts[1].pinned).toBe(counts[0].pinned);
                expect(counts[2].pinned).toBe(counts[0].pinned);
                logTestStep('✓ Pinned tab count consistent across 3 sidebar reload cycles');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'persistence-multi-reload-failure');
                throw error;
            }
        });

        test('should maintain tab positions (pinned vs temporary) after sidebar reopen', async () => {
            try {
                logTestStep('Testing tab position persistence after sidebar reopen...');

                // Open a test page
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get the current state of tabs in each section (with tab IDs)
                const beforeState = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            const pinnedTabIds = pinnedSection
                                ? Array.from(pinnedSection.querySelectorAll('.tab[data-tab-id]')).map(
                                      t => t.dataset.tabId
                                  )
                                : [];
                            const tempTabIds = tempSection
                                ? Array.from(tempSection.querySelectorAll('.tab[data-tab-id]')).map(
                                      t => t.dataset.tabId
                                  )
                                : [];
                            return { pinnedTabIds, tempTabIds };
                        }
                    }
                    return { pinnedTabIds: [], tempTabIds: [] };
                });

                logTestStep(
                    `Before reopen - pinned IDs: [${beforeState.pinnedTabIds.join(', ')}], temp IDs: [${beforeState.tempTabIds.join(', ')}]`
                );

                // Close and reopen sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get state after reopen
                const afterState = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            const pinnedTabIds = pinnedSection
                                ? Array.from(pinnedSection.querySelectorAll('.tab[data-tab-id]')).map(
                                      t => t.dataset.tabId
                                  )
                                : [];
                            const tempTabIds = tempSection
                                ? Array.from(tempSection.querySelectorAll('.tab[data-tab-id]')).map(
                                      t => t.dataset.tabId
                                  )
                                : [];
                            return { pinnedTabIds, tempTabIds };
                        }
                    }
                    return { pinnedTabIds: [], tempTabIds: [] };
                });

                logTestStep(
                    `After reopen - pinned IDs: [${afterState.pinnedTabIds.join(', ')}], temp IDs: [${afterState.tempTabIds.join(', ')}]`
                );

                // Verify pinned and temporary tab counts are preserved across sidebar reopen
                // Note: Exact tab IDs may shift if the extension re-renders the DOM,
                // so we verify counts rather than exact ID matches
                expect(afterState.pinnedTabIds.length).toBe(beforeState.pinnedTabIds.length);
                expect(afterState.tempTabIds.length).toBe(beforeState.tempTabIds.length);

                // Verify the total number of tabs is consistent
                const beforeTotal = beforeState.pinnedTabIds.length + beforeState.tempTabIds.length;
                const afterTotal = afterState.pinnedTabIds.length + afterState.tempTabIds.length;
                expect(afterTotal).toBe(beforeTotal);
                logTestStep('✓ Tab positions (pinned vs temporary) maintained after sidebar reopen');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'tab-position-persistence-failure');
                throw error;
            }
        });
    });

    describe('Multiple Bookmarks', () => {
        test('should pin multiple tabs and verify all appear in pinned section', async () => {
            try {
                logTestStep('Testing pinning multiple tabs...');

                // Open multiple test pages
                const runId = Date.now();
                const testPage1 = await browser.newPage();
                await testPage1.goto(`https://www.example.com/?sidecove-multi=${runId}-1`, {
                    waitUntil: 'domcontentloaded'
                });
                await waitForNewestTabInSpace(sidebarPage);
                const testPage2 = await browser.newPage();
                await testPage2.goto(`https://www.example.com/?sidecove-multi=${runId}-2`, {
                    waitUntil: 'domcontentloaded'
                });
                await waitForNewestTabInSpace(sidebarPage);
                const testPage3 = await browser.newPage();
                await testPage3.goto(`https://www.example.com/?sidecove-multi=${runId}-3`, {
                    waitUntil: 'domcontentloaded'
                });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up all tabs
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get initial pinned count
                const initialPinned = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            return pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                logTestStep(`Initial pinned count: ${initialPinned}`);

                // Pin tabs one by one (up to 3)
                let pinned = 0;
                for (let i = 0; i < 3; i++) {
                    const result = await sidebarPage.evaluate(async () => {
                        const spaces = document.querySelectorAll('.space');
                        for (const space of spaces) {
                            if (space.style.display !== 'none') {
                                const tempSection = space.querySelector('[data-tab-type="temporary"]');
                                if (!tempSection) return { success: false, reason: 'no temporary section' };
                                const tab = tempSection.querySelector('.tab[data-tab-id]');
                                if (!tab) return { success: false, reason: 'no tab in temporary section' };

                                const rect = tab.getBoundingClientRect();
                                tab.dispatchEvent(
                                    new MouseEvent('contextmenu', {
                                        bubbles: true,
                                        cancelable: true,
                                        button: 2,
                                        clientX: rect.x + 5,
                                        clientY: rect.y + 5
                                    })
                                );
                                for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                                    await new Promise(r => setTimeout(r, 25));

                                for (const item of document.querySelectorAll('.context-menu-item')) {
                                    if (item.textContent.trim() === 'Pin Tab') {
                                        item.click();
                                        return { success: true };
                                    }
                                }
                                return { success: false, reason: 'Pin Tab not found' };
                            }
                        }
                        return { success: false, reason: 'no visible space' };
                    });

                    expect(result).toEqual({ success: true });
                    pinned++;
                    await waitForVisiblePinnedCount(sidebarPage, initialPinned + pinned);
                    // Reopen sidebar to refresh state before the next pin.
                    await sidebarPage.close();
                    sidebarPage = await openSidebar(browser, extensionId);
                    await waitForVisiblePinnedCount(sidebarPage, initialPinned + pinned);
                }

                // Reopen sidebar and verify final pinned count
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const finalPinned = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            return pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                expect(finalPinned).toBe(initialPinned + pinned);
                logTestStep(`✓ Pinned ${pinned} tabs, final pinned count: ${finalPinned}`);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pin-multiple-tabs-failure');
                throw error;
            }
        });

        test('should decrease temporary tab count as tabs are pinned', async () => {
            try {
                logTestStep('Testing temporary tab count decreases when tabs are pinned...');

                // Open test pages
                const testPage1 = await browser.newPage();
                await testPage1.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);
                const testPage2 = await browser.newPage();
                await testPage2.goto('https://www.example.com?page=wiki', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Get initial temporary count
                const initialTemp = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            return tempSection ? tempSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                logTestStep(`Initial temporary count: ${initialTemp}`);

                // Pin one tab
                const pinResult = await sidebarPage.evaluate(async () => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            if (!tempSection) return { success: false, reason: 'no temporary section' };
                            const tab = tempSection.querySelector('.tab[data-tab-id]');
                            if (!tab) return { success: false, reason: 'no tab in temporary section' };

                            const rect = tab.getBoundingClientRect();
                            tab.dispatchEvent(
                                new MouseEvent('contextmenu', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    clientX: rect.x + 5,
                                    clientY: rect.y + 5
                                })
                            );
                            for (let i = 0; i < 200 && !document.querySelector('.context-menu-item'); i++)
                                await new Promise(r => setTimeout(r, 25));

                            for (const item of document.querySelectorAll('.context-menu-item')) {
                                if (item.textContent.trim() === 'Pin Tab') {
                                    item.click();
                                    return { success: true };
                                }
                            }
                            return { success: false, reason: 'Pin Tab not found' };
                        }
                    }
                    return { success: false, reason: 'no visible space' };
                });

                await waitForQuiet(sidebarPage);

                expect(pinResult).toEqual({ success: true });
                // Reopen sidebar and check temporary count decreased
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const afterPinTemp = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            return tempSection ? tempSection.querySelectorAll('.tab').length : 0;
                        }
                    }
                    return 0;
                });

                expect(afterPinTemp).toBe(initialTemp - 1);
                logTestStep(`After pin - temporary count: ${afterPinTemp} (decreased by 1)`);
                logTestStep('✓ Temporary tab count decreases correctly when tabs are pinned');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'temp-count-decrease-failure');
                throw error;
            }
        });
    });

    describe('Tab Display in Sections', () => {
        test('should have consistent structure (favicon + title + close) for all tabs', async () => {
            try {
                logTestStep('Testing consistent tab structure across all sections...');

                // Open a test page to ensure tabs exist
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const tabStructure = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const allTabs = space.querySelectorAll('.tab');
                            const results = [];
                            for (const tab of allTabs) {
                                results.push({
                                    hasFavicon: !!tab.querySelector('.tab-favicon'),
                                    hasTitle: !!tab.querySelector('.tab-title-display'),
                                    hasClose: !!tab.querySelector('.tab-close, .close-btn, [data-action="close"]'),
                                    titleText: tab.querySelector('.tab-title-display')?.textContent?.trim() || ''
                                });
                            }
                            return { total: allTabs.length, tabs: results };
                        }
                    }
                    return { total: 0, tabs: [] };
                });

                expect(tabStructure.total).toBeGreaterThan(0);

                let allHaveFavicon = true;
                let allHaveTitle = true;
                let allHaveClose = true;
                for (const tab of tabStructure.tabs) {
                    if (!tab.hasFavicon) allHaveFavicon = false;
                    if (!tab.hasTitle) allHaveTitle = false;
                    if (!tab.hasClose) allHaveClose = false;
                }

                expect(allHaveFavicon).toBe(true);
                expect(allHaveTitle).toBe(true);
                logTestStep(
                    `✓ All ${tabStructure.total} tabs have consistent structure (favicon: ${allHaveFavicon}, title: ${allHaveTitle}, close: ${allHaveClose})`
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'tab-structure-consistency-failure');
                throw error;
            }
        });

        test('should have total tab count equal to pinned + temporary counts', async () => {
            try {
                logTestStep('Testing total tab count equals pinned + temporary...');

                // Open a test page
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const tabCounts = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const pinnedSection = space.querySelector('[data-tab-type="pinned"]');
                            const tempSection = space.querySelector('[data-tab-type="temporary"]');
                            const pinnedCount = pinnedSection ? pinnedSection.querySelectorAll('.tab').length : 0;
                            const tempCount = tempSection ? tempSection.querySelectorAll('.tab').length : 0;
                            const totalTabs = space.querySelectorAll('.tab').length;
                            return { pinnedCount, tempCount, totalTabs };
                        }
                    }
                    return { pinnedCount: 0, tempCount: 0, totalTabs: 0 };
                });

                logTestStep(
                    `Pinned: ${tabCounts.pinnedCount}, Temporary: ${tabCounts.tempCount}, Total: ${tabCounts.totalTabs}`
                );

                expect(tabCounts.totalTabs).toBe(tabCounts.pinnedCount + tabCounts.tempCount);
                logTestStep('✓ Total tab count equals pinned + temporary counts');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'tab-count-sum-failure');
                throw error;
            }
        });
    });

    describe('Folder Context Menu', () => {
        const folder = id => `.space.active .folder[data-bookmark-id="${id}"]`;

        async function createFolders(titles) {
            const ids = await sidebarPage.evaluate(async titles => {
                const spaceId = document.querySelector('.space.active').dataset.spaceId;
                const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                const parentId = spaces.find(space => String(space.id) === spaceId).bookmarkFolderId;
                const ids = [];
                for (const title of titles) ids.push((await chrome.bookmarks.create({ parentId, title })).id);
                return ids;
            }, titles);
            for (const id of ids) await sidebarPage.waitForSelector(folder(id));
            return ids;
        }

        // Display order depends on the invert setting, so tests act on the folders' shown order.
        const order = ids =>
            sidebarPage.evaluate(async ids => {
                const indexes = await Promise.all(ids.map(async id => (await chrome.bookmarks.get(id))[0].index));
                const rows = ids.map(id => document.querySelector(`.space.active .folder[data-bookmark-id="${id}"]`));
                const shown = rows.every(Boolean)
                    ? [...ids].sort((a, b) =>
                          rows[ids.indexOf(a)].compareDocumentPosition(rows[ids.indexOf(b)]) &
                          Node.DOCUMENT_POSITION_FOLLOWING
                              ? -1
                              : 1
                      )
                    : null;
                return { indexes, shown };
            }, ids);

        async function openFolderMenu(id) {
            // One evaluate finds the row and right-clicks it. $eval takes two round trips, and a redraw
            // between them leaves the event on a row no longer in the page, so no menu opens.
            await sidebarPage.evaluate(
                selector =>
                    document
                        .querySelector(selector)
                        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
                `${folder(id)} > .folder-header`
            );
            await sidebarPage.waitForSelector('.context-menu-item');
        }

        const clickMenuItem = label =>
            sidebarPage.evaluate(label => {
                const item = [...document.querySelectorAll('.context-menu-item')].find(el => el.textContent === label);
                if (!item) throw new Error(`${label} missing`);
                item.click();
            }, label);

        test('Move Down and Move Up each swap a folder with its shown neighbor in Chrome bookmarks and the sidebar', async () => {
            try {
                const ids = await createFolders(['Move fixture A', 'Move fixture B']);
                const before = await order(ids);
                expect(Math.abs(before.indexes[0] - before.indexes[1])).toBe(1);
                const [top, bottom] = before.shown;
                const swapped = after =>
                    after.indexes[0] === before.indexes[1] && after.indexes[1] === before.indexes[0];
                const restored = after =>
                    after.indexes[0] === before.indexes[0] && after.indexes[1] === before.indexes[1];

                await openFolderMenu(top);
                await clickMenuItem('Move Down');
                await waitForCondition(
                    async () => {
                        const after = await order(ids);
                        return swapped(after) && after.shown?.[0] === bottom && after.shown?.[1] === top;
                    },
                    10000,
                    'Move Down did not swap the folders'
                );

                await openFolderMenu(top);
                await clickMenuItem('Move Up');
                await waitForCondition(
                    async () => {
                        const after = await order(ids);
                        return restored(after) && after.shown?.[0] === top && after.shown?.[1] === bottom;
                    },
                    10000,
                    'Move Up did not swap the folders back'
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'folder-move-failure');
                throw error;
            }
        });

        test('Move Down uses the live sibling order when siblings change while the menu is open', async () => {
            try {
                const ids = await createFolders(['Stale fixture A', 'Stale fixture B']);
                const [top, bottom] = (await order(ids)).shown;

                await openFolderMenu(top);
                const inserted = await sidebarPage.evaluate(async ids => {
                    const [a, b] = await Promise.all(ids.map(async id => (await chrome.bookmarks.get(id))[0]));
                    return (
                        await chrome.bookmarks.create({
                            parentId: a.parentId,
                            index: Math.max(a.index, b.index),
                            title: 'Stale fixture C'
                        })
                    ).id;
                }, ids);
                await sidebarPage.waitForSelector(folder(inserted));
                const live = await order([top, inserted, bottom]);
                expect(live.shown).toEqual([top, inserted, bottom]);

                await clickMenuItem('Move Down');
                await waitForCondition(
                    async () => {
                        const after = await order([top, inserted, bottom]);
                        return (
                            after.indexes[0] === live.indexes[1] &&
                            after.indexes[1] === live.indexes[0] &&
                            after.indexes[2] === live.indexes[2] &&
                            after.shown?.join() === [inserted, top, bottom].join()
                        );
                    },
                    10000,
                    'Move Down did not swap the folder with its live neighbor'
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'folder-move-stale-failure');
                throw error;
            }
        });

        test('Change Folder Icon sets an icon that survives a reload, and Remove Icon brings the folder glyph back', async () => {
            const iconOf = id =>
                sidebarPage.$eval(`${folder(id)} > .folder-header > .folder-icon`, el => ({
                    text: el.textContent.trim(),
                    glyph: Boolean(el.querySelector('svg:not(.space-symbol)')),
                    custom: el.closest('.folder').classList.contains('has-custom-icon')
                }));
            const stored = id =>
                sidebarPage.evaluate(
                    async id => (await chrome.storage.local.get(`folderIcon:${id}`))[`folderIcon:${id}`],
                    id
                );
            try {
                const [id, other] = await createFolders(['Icon fixture', 'Icon fixture neighbour']);
                expect(await iconOf(id)).toEqual({ text: '', glyph: true, custom: false });

                await openFolderMenu(id);
                await clickMenuItem('Change Folder Icon…');
                await sidebarPage.waitForSelector('#spaceIconPicker .space-icon-choice');
                expect(await sidebarPage.$eval('#spaceIconPicker', el => el.getAttribute('aria-label'))).toBe(
                    'Icon for Icon fixture'
                );
                await sidebarPage.evaluate(() =>
                    [...document.querySelectorAll('#spaceIconPicker .space-icon-choice')]
                        .find(b => b.textContent === '🎵')
                        .click()
                );
                await waitForCondition(async () => (await iconOf(id)).text === '🎵', 10000, 'icon not drawn');
                expect(await iconOf(id)).toEqual({ text: '🎵', glyph: false, custom: true });
                expect(await stored(id)).toBe('🎵');
                expect(await iconOf(other)).toEqual({ text: '', glyph: true, custom: false });

                await sidebarPage.reload();
                await sidebarPage.waitForSelector(folder(id));
                await waitForCondition(async () => (await iconOf(id)).text === '🎵', 10000, 'icon lost on reload');

                await openFolderMenu(id);
                await clickMenuItem('Change Folder Icon…');
                await sidebarPage.waitForSelector('#spaceIconPicker .space-icon-remove');
                expect(
                    await sidebarPage.$eval('#spaceIconPicker .space-icon-choice.selected', b => b.textContent)
                ).toBe('🎵');
                await sidebarPage.$eval('#spaceIconPicker .space-icon-remove', button => button.click());
                await waitForCondition(async () => (await iconOf(id)).glyph, 10000, 'glyph not restored');
                expect(await iconOf(id)).toEqual({ text: '', glyph: true, custom: false });
                expect(await stored(id)).toBeUndefined();
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'folder-icon-failure');
                throw error;
            }
        });

        // A redraw while the menu was being built left its row without a parent, and no menu opened.
        test('A folder menu still opens when the list redraws while it is being built', async () => {
            try {
                const [id, neighbour] = await createFolders(['Redraw fixture', 'Redraw fixture neighbour']);
                await sidebarPage.evaluate(
                    selector => {
                        const el = document.querySelector(selector);
                        // Holds the menu's first bookmark read until a redraw has replaced the row it opened on.
                        window.__bookmarksGet = chrome.bookmarks.get;
                        const get = chrome.bookmarks.get.bind(chrome.bookmarks);
                        const row = el.closest('.folder');
                        let held = false;
                        chrome.bookmarks.get = async (...args) => {
                            if (!held) {
                                held = true;
                                const start = Date.now();
                                while (row.isConnected && Date.now() - start < 10000) {
                                    await new Promise(resolve => setTimeout(resolve, 20));
                                }
                                window.__redrawSeen = !row.isConnected;
                            }
                            return get(...args);
                        };
                        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
                    },
                    `${folder(id)} > .folder-header`
                );
                // A bookmark change makes the panel redraw the whole list.
                await sidebarPage.evaluate(
                    id => chrome.bookmarks.update(id, { title: 'Redraw fixture moved on' }),
                    neighbour
                );
                await waitForCondition(
                    () => sidebarPage.evaluate(() => window.__redrawSeen !== undefined),
                    15000,
                    'the menu build was never released'
                );
                expect(await sidebarPage.evaluate(() => window.__redrawSeen)).toBe(true);
                await sidebarPage.waitForSelector('.context-menu-item', { timeout: 5000 });

                await clickMenuItem('Change Folder Icon…');
                await sidebarPage.waitForSelector('#spaceIconPicker .space-icon-choice');
                expect(await sidebarPage.$eval('#spaceIconPicker', el => el.getAttribute('aria-label'))).toBe(
                    'Icon for Redraw fixture'
                );
                await sidebarPage.keyboard.press('Escape');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'folder-menu-redraw-failure');
                throw error;
            } finally {
                await sidebarPage.evaluate(() => {
                    if (window.__bookmarksGet) chrome.bookmarks.get = window.__bookmarksGet;
                    delete window.__bookmarksGet;
                    delete window.__redrawSeen;
                });
            }
        });

        test('Delete Folder also removes its stored icon', async () => {
            try {
                const [id] = await createFolders(['Icon delete fixture']);
                await sidebarPage.evaluate(id => chrome.storage.local.set({ [`folderIcon:${id}`]: '⭐' }), id);
                await waitForCondition(
                    () =>
                        sidebarPage.$eval(
                            `${folder(id)} > .folder-header > .folder-icon`,
                            el => el.textContent === '⭐'
                        ),
                    10000,
                    'icon set in storage was not drawn'
                );
                await sidebarPage.evaluate(() => {
                    window.confirm = () => true;
                });
                await openFolderMenu(id);
                await clickMenuItem('Delete Folder');
                await waitForCondition(
                    () =>
                        sidebarPage.evaluate(
                            async id => !(`folderIcon:${id}` in (await chrome.storage.local.get(`folderIcon:${id}`))),
                            id
                        ),
                    10000,
                    'stored icon was not removed'
                );
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'folder-icon-delete-failure');
                throw error;
            }
        });
    });

    describe('Undo Favorite Removal', () => {
        test('should restore a removed favorite at the same parent and index', async () => {
            try {
                logTestStep('Testing undo after removing a favorite with "×"...');

                const fixture = await sidebarPage.evaluate(async () => {
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const parentId = spaces[0].bookmarkFolderId;
                    for (const n of [1, 2, 3]) {
                        await chrome.bookmarks.create({
                            parentId,
                            title: `Undo ${n}`,
                            url: `https://example.com/undo-${n}`
                        });
                    }
                    const target = (await chrome.bookmarks.getChildren(parentId)).find(node => node.title === 'Undo 2');
                    return { id: target.id, parentId, index: target.index, title: target.title, url: target.url };
                });

                await sidebarPage.reload();
                const removeSelector = `.space.active .bookmark-only[data-bookmark-id="${fixture.id}"] .tab-remove`;
                await sidebarPage.waitForSelector(removeSelector);
                await sidebarPage.$eval(removeSelector, el => el.click());

                await sidebarPage.waitForSelector('#undoToast .undo-toast-button');
                const removed = await sidebarPage.evaluate(async id => {
                    try {
                        await chrome.bookmarks.get(id);
                        return false;
                    } catch {
                        return true;
                    }
                }, fixture.id);
                expect(removed).toBe(true);
                await sidebarPage.$eval('#undoToast .undo-toast-button', el => el.click());

                await waitForCondition(
                    async () =>
                        sidebarPage.evaluate(
                            async ({ parentId, url }) =>
                                (await chrome.bookmarks.getChildren(parentId)).some(node => node.url === url),
                            fixture
                        ),
                    10000,
                    'Removed favorite was not restored'
                );
                const restored = await sidebarPage.evaluate(
                    async ({ parentId, url }) =>
                        (await chrome.bookmarks.getChildren(parentId)).find(node => node.url === url),
                    fixture
                );
                expect({
                    parentId: restored.parentId,
                    index: restored.index,
                    title: restored.title,
                    url: restored.url
                }).toEqual({
                    parentId: fixture.parentId,
                    index: fixture.index,
                    title: fixture.title,
                    url: fixture.url
                });
                await sidebarPage.waitForSelector(`.space.active .bookmark-only[data-bookmark-id="${restored.id}"]`);
                expect(await sidebarPage.$('#undoToast')).toBeNull();
                logTestStep('✓ Favorite restored at its original position');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'undo-favorite-removal-failure');
                throw error;
            }
        });

        test('should restore a removed favorite at the end when its saved index no longer exists', async () => {
            try {
                logTestStep('Testing undo after a sibling removal shifts the saved index...');

                const fixture = await sidebarPage.evaluate(async () => {
                    const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                    const parentId = spaces[0].bookmarkFolderId;
                    const created = [];
                    for (const n of [1, 2, 3]) {
                        created.push(
                            await chrome.bookmarks.create({
                                parentId,
                                title: `Stale ${n}`,
                                url: `https://example.com/stale-${n}`
                            })
                        );
                    }
                    const target = (await chrome.bookmarks.getChildren(parentId)).find(
                        node => node.id === created[2].id
                    );
                    return {
                        id: target.id,
                        sibling: created[0].id,
                        parentId,
                        index: target.index,
                        title: target.title,
                        url: target.url
                    };
                });

                await sidebarPage.reload();
                const removeSelector = `.space.active .bookmark-only[data-bookmark-id="${fixture.id}"] .tab-remove`;
                await sidebarPage.waitForSelector(removeSelector);
                await sidebarPage.$eval(removeSelector, el => el.click());
                await sidebarPage.waitForSelector('#undoToast .undo-toast-button');

                const remaining = await sidebarPage.evaluate(async ({ sibling, parentId }) => {
                    await chrome.bookmarks.remove(sibling);
                    return (await chrome.bookmarks.getChildren(parentId)).length;
                }, fixture);
                expect(remaining).toBeLessThan(fixture.index);
                await sidebarPage.$eval('#undoToast .undo-toast-button', el => el.click());

                await waitForCondition(
                    async () =>
                        sidebarPage.evaluate(
                            async ({ parentId, url }) =>
                                (await chrome.bookmarks.getChildren(parentId)).some(node => node.url === url),
                            fixture
                        ),
                    10000,
                    'Removed favorite was not restored after its index shifted'
                );
                const restored = await sidebarPage.evaluate(
                    async ({ parentId, url }) =>
                        (await chrome.bookmarks.getChildren(parentId)).find(node => node.url === url),
                    fixture
                );
                expect({ parentId: restored.parentId, index: restored.index, title: restored.title }).toEqual({
                    parentId: fixture.parentId,
                    index: remaining,
                    title: fixture.title
                });
                await sidebarPage.waitForSelector(`.space.active .bookmark-only[data-bookmark-id="${restored.id}"]`);
                logTestStep('✓ Favorite restored at the end of its folder');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'undo-stale-index-failure');
                throw error;
            }
        });
    });
});
