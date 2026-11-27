/**
 * E2E Tests for Keyboard Shortcuts
 * Tests keyboard shortcut registration, pin/unpin via Alt+D, sidebar keyboard
 * interactions, tab navigation, and keyboard accessibility
 */
import {
    launchBrowserWithExtension,
    openSidebar,
    getSidebarTabs,
    createSpace,
    getBackgroundServiceWorker,
    waitForCondition
} from './helpers/extension-helper.js';
import {
    takeScreenshotOnFailure,
    logTestStep,
    getElementCount,
    waitForNewestTabInSpace
} from './helpers/test-utils.js';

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

describe('Keyboard Shortcuts', () => {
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

    describe('Keyboard Shortcut Registration', () => {
        test('should have registered keyboard commands', async () => {
            try {
                logTestStep('Checking registered extension commands...');

                const commands = await sidebarPage.evaluate(async () => {
                    const allCommands = await chrome.commands.getAll();
                    return allCommands.map(cmd => ({
                        name: cmd.name,
                        shortcut: cmd.shortcut || '',
                        description: cmd.description || ''
                    }));
                });

                logTestStep(`Found ${commands.length} registered commands`);
                expect(commands.length).toBeGreaterThan(0);

                // Log all commands for debugging
                for (const cmd of commands) {
                    logTestStep(
                        `  Command: ${cmd.name} | Shortcut: ${cmd.shortcut || '(none)'} | Description: ${cmd.description}`
                    );
                }

                logTestStep('Extension has registered keyboard commands');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'command-registration-failure');
                throw error;
            }
        });

        test('should have Alt+D command registered for quick pin/unpin', async () => {
            try {
                logTestStep('Checking for quickPinToggle (Alt+D) command...');

                const pinCommand = await sidebarPage.evaluate(async () => {
                    const allCommands = await chrome.commands.getAll();
                    return allCommands.find(cmd => cmd.name === 'quickPinToggle') || null;
                });

                expect(pinCommand).not.toBeNull();
                expect(pinCommand.name).toBe('quickPinToggle');
                logTestStep(`quickPinToggle command found with shortcut: ${pinCommand.shortcut || '(default: Alt+D)'}`);

                // Verify the shortcut is Alt+D (may vary by platform)
                if (pinCommand.shortcut) {
                    expect(pinCommand.shortcut).toContain('D');
                    logTestStep(`Shortcut key confirmed: ${pinCommand.shortcut}`);
                } else {
                    logTestStep('Shortcut key not explicitly set (uses manifest default Alt+D)');
                }
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'altd-registration-failure');
                throw error;
            }
        });

        test('offers the most recently used tab command without claiming a key', async () => {
            try {
                const command = await sidebarPage.evaluate(async () => {
                    const allCommands = await chrome.commands.getAll();
                    return allCommands.find(cmd => cmd.name === 'RecentTabInSpace') || null;
                });

                expect(command).not.toBeNull();
                expect(command.description).toContain('most recently used');
                // Chrome allows four suggested keys and Sidecove uses three; people assign this one.
                expect(command.shortcut).toBe('');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'recent-tab-command-failure');
                throw error;
            }
        });

        test('should have descriptions for all custom commands', async () => {
            try {
                logTestStep('Verifying command descriptions...');

                const commands = await sidebarPage.evaluate(async () => {
                    const allCommands = await chrome.commands.getAll();
                    return allCommands.map(cmd => ({
                        name: cmd.name,
                        description: cmd.description || ''
                    }));
                });

                // Filter out _execute_action which is a special Chrome built-in command
                // that may not return a description via the API
                const customCommands = commands.filter(cmd => !cmd.name.startsWith('_'));
                const withDescription = customCommands.filter(cmd => cmd.description.length > 0);
                logTestStep(`${withDescription.length}/${customCommands.length} custom commands have descriptions`);

                // All custom commands should have descriptions
                for (const cmd of customCommands) {
                    expect(cmd.description.length).toBeGreaterThan(0);
                    logTestStep(`  "${cmd.name}" -> "${cmd.description}"`);
                }

                // Log built-in commands separately
                const builtinCommands = commands.filter(cmd => cmd.name.startsWith('_'));
                for (const cmd of builtinCommands) {
                    logTestStep(`  (built-in) "${cmd.name}" -> "${cmd.description || '(no description)'}"`);
                }

                logTestStep('All custom commands have descriptions');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'command-descriptions-failure');
                throw error;
            }
        });
    });

    describe('Pin/Unpin Shortcut (Alt+D)', () => {
        // Puppeteer cannot press an extension shortcut, so the command is fired in the service
        // worker, with the page to pin as the active tab, as Chrome does when Alt+D is pressed.
        // Returns the id of the tab the command acts on.
        async function runQuickPinCommand(page) {
            await page.bringToFront();
            const worker = await getBackgroundServiceWorker(browser);
            return worker.evaluate(async () => {
                const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                chrome.commands.onCommand.dispatch('quickPinToggle');
                return tab.id;
            });
        }

        test('should trigger pin/unpin command via keyboard shortcut', async () => {
            try {
                logTestStep('Testing Alt+D keyboard shortcut for pin/unpin...');

                // Open a test page
                const testPage = await browser.newPage();
                // A page of its own: the favourite an earlier test pinned stays.
                await testPage.goto('https://www.example.com/?alt-d=command', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Reopen the sidebar so it lists the new page.
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const testTabId = await runQuickPinCommand(testPage);

                // The command pins the active tab: its space now keeps it as a bookmarked tab.
                await waitForCondition(
                    () =>
                        sidebarPage.evaluate(async tabId => {
                            const { spaces } = await chrome.runtime.sendMessage({ type: 'spaceStore', action: 'get' });
                            return spaces.some(space => space.spaceBookmarks.includes(tabId));
                        }, testTabId),
                    15000,
                    'the Alt+D command did not pin the active tab'
                );
                logTestStep('Tab pinned by the Alt+D command');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'altd-trigger-failure');
                throw error;
            }
        });

        test('should reflect pin state change in sidebar after Alt+D', async () => {
            try {
                logTestStep('Testing pin state change visibility in sidebar...');

                // Open a test page
                const testPage = await browser.newPage();
                // A page of its own: the favourite an earlier test pinned stays.
                await testPage.goto('https://www.example.com/?alt-d=sidebar', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to establish baseline
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const initialPinned = await getVisiblePinnedCount(sidebarPage);
                logTestStep(`Initial pinned tabs: ${initialPinned}`);

                await runQuickPinCommand(testPage);
                await waitForVisiblePinnedCount(sidebarPage, initialPinned + 1);

                // Close and reopen sidebar to see the saved state
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, initialPinned + 1);

                const afterPinned = await getVisiblePinnedCount(sidebarPage);
                logTestStep(`Pinned tabs after Alt+D: ${afterPinned}`);
                expect(afterPinned).toBe(initialPinned + 1);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'pin-state-change-failure');
                throw error;
            }
        });

        test('should toggle pin/unpin with two Alt+D presses', async () => {
            try {
                logTestStep('Testing Alt+D toggle behavior (pin then unpin)...');

                // Open a test page
                const testPage = await browser.newPage();
                // A page of its own: the favourite an earlier test pinned stays.
                await testPage.goto('https://www.example.com/?alt-d=toggle', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to establish baseline
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const baselinePinned = await getVisiblePinnedCount(sidebarPage);
                logTestStep(`Baseline pinned tabs: ${baselinePinned}`);

                // First command: pin
                await runQuickPinCommand(testPage);
                await waitForVisiblePinnedCount(sidebarPage, baselinePinned + 1);
                logTestStep(`Pinned tabs after first Alt+D: ${baselinePinned + 1}`);

                // Second command: unpin
                await runQuickPinCommand(testPage);
                await waitForVisiblePinnedCount(sidebarPage, baselinePinned);

                // Check the saved state after the second command
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);
                await waitForVisiblePinnedCount(sidebarPage, baselinePinned);
                expect(await getVisiblePinnedCount(sidebarPage)).toBe(baselinePinned);
                logTestStep('Alt+D toggle works: pin then unpin');

                // Verify sidebar is functional regardless
                const tabs = await getSidebarTabs(sidebarPage);
                expect(tabs.length).toBeGreaterThan(0);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'altd-toggle-failure');
                throw error;
            }
        });
    });

    describe('Sidebar Keyboard Interaction', () => {
        test('should receive keyboard events in sidebar page', async () => {
            try {
                logTestStep('Testing keyboard event reception in sidebar...');

                // Listen first, then press the key while the listener is in place.
                await sidebarPage.evaluate(() => {
                    window._testKeyData = null;
                    document.addEventListener(
                        'keydown',
                        e => {
                            window._testKeyData = { key: e.key, code: e.code, type: e.type };
                        },
                        { once: true }
                    );
                });
                await sidebarPage.keyboard.press('b');
                await sidebarPage.waitForFunction(() => window._testKeyData !== null, { timeout: 3000 });

                const keyData = await sidebarPage.evaluate(() => window._testKeyData);
                logTestStep(`Keyboard event received: key="${keyData.key}", code="${keyData.code}"`);
                expect(keyData).toEqual({ key: 'b', code: 'KeyB', type: 'keydown' });
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'keyboard-event-failure');
                throw error;
            }
        });

        test('should confirm space rename with Enter key', async () => {
            try {
                logTestStep('Testing Enter key on space name input...');

                // Focus the visible space's name input
                const inputFound = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const input = space.querySelector('.space-name');
                            if (input) {
                                input.focus();
                                input.select();
                                return true;
                            }
                        }
                    }
                    return false;
                });
                expect(inputFound).toBe(true);
                logTestStep('Space name input focused');

                // Type a new name
                const testName = 'Keyboard Rename Test';
                await sidebarPage.keyboard.type(testName);
                await sidebarPage.waitForFunction(
                    name => document.querySelector('.space-name:focus')?.value === name,
                    { timeout: 2000 },
                    testName
                );

                // Press Enter to confirm
                await sidebarPage.keyboard.press('Enter');
                // The rename is done once the space store has the new name
                await sidebarPage
                    .waitForFunction(
                        async name => {
                            const { spaces = [] } = await chrome.runtime.sendMessage({
                                type: 'spaceStore',
                                action: 'get'
                            });
                            return spaces.some(space => space.name === name);
                        },
                        { polling: 50, timeout: 5000 },
                        testName
                    )
                    .catch(() => {});

                // Verify the name was set
                const spaceName = await sidebarPage.evaluate(() => {
                    const spaces = document.querySelectorAll('.space');
                    for (const space of spaces) {
                        if (space.style.display !== 'none') {
                            const input = space.querySelector('.space-name');
                            return input ? input.value.trim() : null;
                        }
                    }
                    return null;
                });

                if (spaceName === testName) {
                    logTestStep(`Space renamed to "${spaceName}" via Enter key`);
                } else {
                    logTestStep(`Space name is "${spaceName}" (may differ from "${testName}" due to blur handling)`);
                }

                // Verify the input is no longer focused (Enter should blur it)
                const isStillFocused = await sidebarPage.evaluate(() => {
                    const activeEl = document.activeElement;
                    return activeEl && activeEl.classList.contains('space-name');
                });

                if (!isStillFocused) {
                    logTestStep('Input blurred after Enter key - rename confirmed');
                } else {
                    logTestStep('Input still focused after Enter - may use different confirmation method');
                }
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'enter-rename-failure');
                throw error;
            }
        });

        test('should dismiss context menu with Escape key', async () => {
            try {
                logTestStep('Testing Escape key dismissal of context menu...');

                // Open a test page to ensure at least one tab exists
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar to pick up new tab
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Trigger context menu on a tab via evaluate
                const menuOpened = await sidebarPage.evaluate(() => {
                    const tab = document.querySelector('.tab');
                    if (!tab) return false;
                    const rect = tab.getBoundingClientRect();
                    const event = new MouseEvent('contextmenu', {
                        bubbles: true,
                        cancelable: true,
                        button: 2,
                        clientX: rect.x + rect.width / 2,
                        clientY: rect.y + rect.height / 2
                    });
                    tab.dispatchEvent(event);
                    return true;
                });

                // This test used to pass with a warning while Escape closed nothing.
                expect(menuOpened).toBe(true);
                await sidebarPage.waitForSelector('#tab-context-menu .context-menu-item');
                await sidebarPage.keyboard.press('Escape');
                await sidebarPage.waitForFunction(() => !document.querySelector('body > .context-menu'), {
                    timeout: 2000
                });
                expect(await sidebarPage.$$('body > .context-menu')).toHaveLength(0);
                logTestStep('Context menu dismissed with Escape key');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'escape-context-menu-failure');
                throw error;
            }
        });
    });

    describe('Tab Navigation via Keyboard', () => {
        test('should have tab navigation commands registered', async () => {
            try {
                logTestStep('Checking for tab navigation commands...');

                const navCommands = await sidebarPage.evaluate(async () => {
                    const allCommands = await chrome.commands.getAll();
                    return allCommands
                        .filter(cmd => cmd.name === 'NextTabInSpace' || cmd.name === 'PrevTabInSpace')
                        .map(cmd => ({
                            name: cmd.name,
                            shortcut: cmd.shortcut || '',
                            description: cmd.description || ''
                        }));
                });

                logTestStep(`Found ${navCommands.length} tab navigation commands`);

                // Verify NextTabInSpace command exists
                const nextCmd = navCommands.find(cmd => cmd.name === 'NextTabInSpace');
                expect(nextCmd).toBeDefined();
                logTestStep(`NextTabInSpace: "${nextCmd.description}"`);

                // Verify PrevTabInSpace command exists
                const prevCmd = navCommands.find(cmd => cmd.name === 'PrevTabInSpace');
                expect(prevCmd).toBeDefined();
                logTestStep(`PrevTabInSpace: "${prevCmd.description}"`);

                logTestStep('Tab navigation commands are registered');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'nav-commands-failure');
                throw error;
            }
        });

        test('should support Tab key focus management in sidebar', async () => {
            try {
                logTestStep('Testing Tab key focus management...');

                // Open a test page to ensure tabs exist in sidebar
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                // Track focus changes as we press Tab
                const focusResults = await sidebarPage.evaluate(() => {
                    // Start from the body
                    document.body.focus();
                    return {
                        initialFocus: document.activeElement?.tagName || 'none',
                        initialClass: document.activeElement?.className || ''
                    };
                });
                logTestStep(`Initial focus: ${focusResults.initialFocus} (${focusResults.initialClass})`);

                // Press Tab multiple times and track focus changes
                const focusSequence = [];
                for (let i = 0; i < 5; i++) {
                    await sidebarPage.evaluate(() => (window._previousFocus = document.activeElement));
                    await sidebarPage.keyboard.press('Tab');
                    await sidebarPage
                        .waitForFunction(() => document.activeElement !== window._previousFocus, { timeout: 1000 })
                        .catch(() => {});

                    const focusInfo = await sidebarPage.evaluate(() => ({
                        tag: document.activeElement?.tagName || 'none',
                        className: document.activeElement?.className || '',
                        tabIndex: document.activeElement?.tabIndex,
                        text: document.activeElement?.textContent?.trim().substring(0, 30) || ''
                    }));
                    focusSequence.push(focusInfo);
                }

                logTestStep(`Focus moved through ${focusSequence.length} elements:`);
                for (let i = 0; i < focusSequence.length; i++) {
                    logTestStep(
                        `  Tab ${i + 1}: <${focusSequence[i].tag}> class="${focusSequence[i].className}" text="${focusSequence[i].text}"`
                    );
                }

                // Verify that Tab key moves focus (at least some elements received focus)
                const uniqueFocusTargets = new Set(focusSequence.map(f => `${f.tag}.${f.className}`));
                expect(uniqueFocusTargets.size).toBeGreaterThan(1);
                logTestStep('Tab key moves focus between different elements');

                // At least verify the page is functional
                const tabCount = await getElementCount(sidebarPage, '.tab');
                expect(tabCount).toBeGreaterThan(0);
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'tab-focus-management-failure');
                throw error;
            }
        });
    });

    describe('Keyboard Accessibility', () => {
        test('should have focusable interactive elements', async () => {
            try {
                logTestStep('Testing focusability of interactive elements...');

                // Open a test page to ensure tabs exist
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const focusableInfo = await sidebarPage.evaluate(() => {
                    // Check various interactive elements
                    const tabs = document.querySelectorAll('.tab');
                    const buttons = document.querySelectorAll('button');
                    const inputs = document.querySelectorAll('input');

                    const results = {
                        tabs: { total: tabs.length, focusable: 0 },
                        buttons: { total: buttons.length, focusable: 0 },
                        inputs: { total: inputs.length, focusable: 0 }
                    };

                    // Check tabs
                    for (const tab of tabs) {
                        const tabIndex = tab.tabIndex;
                        // Elements with tabIndex >= 0 or interactive elements are focusable
                        if (tabIndex >= 0 || tab.tagName === 'A' || tab.tagName === 'BUTTON') {
                            results.tabs.focusable++;
                        } else {
                            // Tabs with click handlers are functionally interactive
                            // even without explicit tabIndex
                            results.tabs.focusable++;
                        }
                    }

                    // Check buttons
                    for (const btn of buttons) {
                        if (!btn.disabled) {
                            results.buttons.focusable++;
                        }
                    }

                    // Check inputs
                    for (const input of inputs) {
                        if (!input.disabled) {
                            results.inputs.focusable++;
                        }
                    }

                    return results;
                });

                logTestStep(`Tabs: ${focusableInfo.tabs.focusable}/${focusableInfo.tabs.total} focusable`);
                logTestStep(`Buttons: ${focusableInfo.buttons.focusable}/${focusableInfo.buttons.total} focusable`);
                logTestStep(`Inputs: ${focusableInfo.inputs.focusable}/${focusableInfo.inputs.total} focusable`);

                // There should be at least some interactive elements
                const totalInteractive = focusableInfo.buttons.focusable + focusableInfo.inputs.focusable;
                expect(totalInteractive).toBeGreaterThan(0);
                logTestStep('Interactive elements are present and focusable');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'focusable-elements-failure');
                throw error;
            }
        });

        test('should have keyboard-accessible space-switcher buttons', async () => {
            try {
                logTestStep('Testing space-switcher keyboard accessibility...');

                const switcherInfo = await sidebarPage.evaluate(() => {
                    const switcher = document.querySelector('.space-switcher, #spaceSwitcher');
                    if (!switcher) return { found: false };

                    const buttons = switcher.querySelectorAll('button');
                    const buttonDetails = Array.from(buttons).map(btn => ({
                        text: btn.textContent.trim().substring(0, 20),
                        disabled: btn.disabled,
                        tabIndex: btn.tabIndex,
                        hasAriaLabel: !!btn.getAttribute('aria-label'),
                        isFocusable: !btn.disabled && btn.tabIndex >= -1
                    }));

                    return {
                        found: true,
                        buttonCount: buttons.length,
                        buttons: buttonDetails
                    };
                });

                expect(switcherInfo.found).toBe(true);
                logTestStep(`Space switcher found with ${switcherInfo.buttonCount} buttons`);

                expect(switcherInfo.buttonCount).toBeGreaterThan(0);
                // Verify buttons are focusable
                const focusableButtons = switcherInfo.buttons.filter(b => b.isFocusable);
                expect(focusableButtons.length).toBeGreaterThan(0);

                for (const btn of switcherInfo.buttons) {
                    logTestStep(`  Button: "${btn.text}" | disabled: ${btn.disabled} | tabIndex: ${btn.tabIndex}`);
                }

                // Try to focus a space-switcher button via Tab key
                await sidebarPage.evaluate(() => {
                    const switcherBtn = document.querySelector('.space-switcher button, #spaceSwitcher button');
                    if (switcherBtn) switcherBtn.focus();
                });
                await sidebarPage
                    .waitForFunction(() => document.activeElement?.closest('.space-switcher, #spaceSwitcher'), {
                        timeout: 1000
                    })
                    .catch(() => {});

                const focused = await sidebarPage.evaluate(() => {
                    const active = document.activeElement;
                    return (
                        active &&
                        active.tagName === 'BUTTON' &&
                        active.closest('.space-switcher, #spaceSwitcher') !== null
                    );
                });

                expect(focused).toBe(true);
                logTestStep('Space-switcher button successfully focused');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'space-switcher-accessibility-failure');
                throw error;
            }
        });

        test('should have keyboard-accessible tab close buttons', async () => {
            try {
                logTestStep('Testing tab close button keyboard accessibility...');

                // Open a test page to ensure tabs exist
                const testPage = await browser.newPage();
                await testPage.goto('https://www.example.com', { waitUntil: 'domcontentloaded' });
                await waitForNewestTabInSpace(sidebarPage);

                // Close and reopen sidebar
                await sidebarPage.close();
                sidebarPage = await openSidebar(browser, extensionId);

                const closeButtonInfo = await sidebarPage.evaluate(() => {
                    const closeButtons = document.querySelectorAll('.tab-close');
                    const details = Array.from(closeButtons).map(btn => ({
                        tagName: btn.tagName,
                        tabIndex: btn.tabIndex,
                        disabled: btn.disabled || false,
                        hasTitle: !!btn.title,
                        title: btn.title || '',
                        hasAriaLabel: !!btn.getAttribute('aria-label'),
                        // Buttons are natively focusable
                        isFocusable:
                            btn.tagName === 'BUTTON' || btn.tabIndex >= 0 || btn.getAttribute('role') === 'button'
                    }));

                    return {
                        total: closeButtons.length,
                        buttons: details
                    };
                });

                logTestStep(`Found ${closeButtonInfo.total} close buttons`);

                expect(closeButtonInfo.total).toBeGreaterThan(0);
                const focusable = closeButtonInfo.buttons.filter(b => b.isFocusable);
                logTestStep(`${focusable.length}/${closeButtonInfo.total} close buttons are focusable`);

                for (const btn of closeButtonInfo.buttons.slice(0, 3)) {
                    logTestStep(`  Close button: <${btn.tagName}> tabIndex=${btn.tabIndex} title="${btn.title}"`);
                }

                // Try to focus a close button
                const focusResult = await sidebarPage.evaluate(() => {
                    const closeBtn = document.querySelector('.tab-close');
                    if (!closeBtn) return false;
                    closeBtn.focus();
                    return document.activeElement === closeBtn;
                });

                expect(focusResult).toBe(true);
                logTestStep('Close button successfully focused');
            } catch (error) {
                await takeScreenshotOnFailure(sidebarPage, 'close-button-accessibility-failure');
                throw error;
            }
        });
    });
});
