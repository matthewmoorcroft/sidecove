# E2E Testing Guide

This directory contains end-to-end (E2E) tests for the Sidecove sidebar extension using Puppeteer and Jest.

## 🚀 Quick Start

```bash
# Run all E2E tests
npm test

# Run specific test suites
npm run test:spaces      # Test space management
npm run test:tabs        # Test tab management
npm run test:bookmarks   # Test pinned tabs/bookmarks
npm run test:drag        # Test drag-and-drop

# Run tests with visible browser (non-headless)
HEADED=true npm run test:e2e

# Watch mode for development
npm run test:e2e:watch
```

## 📁 Project Structure

```
tests/
├── e2e/
│   ├── helpers/
│   │   ├── chrome-settings.js     # What Chrome's Appearance settings call the side panel setting
│   │   ├── contrast.js            # WCAG contrast of the text a page shows
│   │   ├── extension-helper.js    # Extension-specific utilities
│   │   ├── png.js                 # Reads and writes the PNGs the visual checks compare
│   │   ├── test-utils.js          # Common test utilities
│   │   └── visual.js              # Screenshot comparison with committed baselines
│   ├── screenshots/                # Test failure screenshots (not committed)
│   ├── visual/<platform>/          # Baseline images for visual.test.js (committed)
│   ├── setup-guide.test.js        # The setup guide names Chrome's side panel setting as Chrome does
│   ├── visual.test.js             # Pages and menus look the same as their baselines
│   ├── spaces.test.js             # Space management tests
│   ├── tabs.test.js               # Tab management tests
│   ├── bookmarks.test.js          # Bookmark/pinned tab tests
│   ├── drag-drop.test.js          # Drag and drop tests
│   ├── dark-contrast.test.js      # Dark-mode text meets WCAG AA in every space colour (the 11 of the menu and extreme custom colours); light mode no worse than today's eight
│   ├── space-colors.test.js       # The colour menu, its Custom color circle and picker and dark-mode swatches
│   ├── upgrade.test.js            # Updating from the latest release keeps user data
│   ├── rollback.test.js           # Rolling back from this build to the latest release keeps user data
│   ├── *.test.js                  # Other feature suites
│   ├── setup.js                   # Per-suite setup
│   ├── global-setup.js            # Global setup
│   └── global-teardown.js         # Global teardown
├── manual/                         # Checklists for a hands-on pass in Chrome
├── unit/                           # Unit tests (node:test), run with npm run test:unit
└── README.md                       # This file
```

## 🧪 Test Suites

### Space Management (`spaces.test.js`)
- Space creation
- Space renaming
- Space deletion
- Space color changes
- Multiple space handling

### Tab Management (`tabs.test.js`)
- Tab display and rendering
- Tab switching/activation
- Tab closing
- Tab organization within spaces
- Context menu interactions

### Bookmarks (`bookmarks.test.js`)
- Tab pinning/unpinning
- Keyboard shortcut (Alt+D) for quick pin
- Pinned tabs display
- Space bookmark management
- Bookmark persistence

### Drag and Drop (`drag-drop.test.js`)
- Tab dragging and reordering
- Folder reordering and nesting
- Moving tabs between spaces
- Space reordering
- Visual feedback during drag
- Drop zone indicators
- Drag event handling

## 🛠️ Helper Functions

### Extension Helpers (`extension-helper.js`)
- `launchBrowserWithExtension()` - Launch Chrome with extension loaded
- `openSidebar()` - Open the extension sidebar
- `openOptionsPage()` - Open extension options
- `getSidebarTabs()` - Get all tabs from sidebar
- `getSidebarSpaces()` - Get all spaces from sidebar
- `clickElement()` - Click an element by selector
- `typeIntoField()` - Type text into input field
- `clearExtensionStorage()` - Clear extension storage for clean tests

### Contrast (`contrast.js`)
- `lowContrastText(page, roots)` - Visible text in the page, or in the elements matching `roots`, below WCAG AA (4.5:1, or 3:1 for large text; placeholders count as normal text). Disabled controls, emoji and screen-reader-only text are left out.
- `collectText()`, `shortfalls()`, `contrastRatio()` - The parts it is built from; the maths is unit tested in `tests/unit/e2e/helpers/`.

### Visual checks (`visual.js`)
- `expectToLookTheSame(page, target, name)` - Screenshots a page or element and compares it with `tests/e2e/visual/<platform>/<name>.png`. `npm run test:visual:update` writes new baselines instead.
- `settle(page)` - Stops animations and the caret and waits for fonts, so screenshots repeat.
- `compareImages()` - The comparison itself, unit tested in `tests/unit/e2e/helpers/`.

### Test Utilities (`test-utils.js`)
- `delay()` - Create async delay
- `randomString()` - Generate random strings
- `generateTestTabs()` - Generate test tab data
- `generateTestSpaces()` - Generate test space data
- `takeScreenshotOnFailure()` - Capture screenshots on failures
- `retry()` - Retry function with exponential backoff
- `waitForElementCount()` - Wait for specific element count

## 🎯 Writing Tests

### Basic Test Structure

```javascript
import {
  launchBrowserWithExtension,
  openSidebar,
} from './helpers/extension-helper.js';
import { delay, logTestStep } from './helpers/test-utils.js';

describe('Feature Name', () => {
  let browser, extensionId, sidebarPage;

  beforeAll(async () => {
    const result = await launchBrowserWithExtension();
    browser = result.browser;
    extensionId = result.extensionId;
  });

  afterAll(async () => {
    if (browser) await browser.close();
  });

  beforeEach(async () => {
    sidebarPage = await openSidebar(browser, extensionId);
    await delay(1000);
  });

  afterEach(async () => {
    if (sidebarPage) await sidebarPage.close();
  });

  test('should do something', async () => {
    logTestStep('Testing feature...');
    // Test implementation
  });
});
```

### Best Practices

1. **Always add delays** after actions - Chrome extensions need time to update UI
2. **Use helper functions** - Don't duplicate selector logic
3. **Take screenshots on failure** - Use `takeScreenshotOnFailure()` in catch blocks
4. **Log test steps** - Use `logTestStep()` for better debugging
5. **Clean up resources** - Close pages, clear storage when needed
6. **Handle missing elements gracefully** - Extension UI might vary
7. **Use data attributes** - Prefer `data-*` selectors over classes

### Example Test

```javascript
test('should create a new space', async () => {
  try {
    logTestStep('Creating new space...');

    await clickElement(sidebarPage, '#createSpaceBtn');
    await delay(500);

    await typeIntoField(sidebarPage, '#spaceNameInput', 'Test Space');
    await sidebarPage.keyboard.press('Enter');
    await delay(1000);

    const spaces = await getSidebarSpaces(sidebarPage);
    const newSpace = spaces.find(s => s.name === 'Test Space');

    expect(newSpace).toBeDefined();
    logTestStep('✓ Space created successfully');
  } catch (error) {
    await takeScreenshotOnFailure(sidebarPage, 'create-space-failure');
    throw error;
  }
});
```

## 🔧 Configuration

### Environment Variables

- `HEADED=true` (or `DEBUG=true`) - Show the browser instead of running headless
- `SIDECOVE_TEST_EXTENSION_PATH` - Path to the built extension for suites that launch through `launchBrowserWithExtension()` (default: `./dist`). `global-setup.js` and `upgrade.test.js` always use `./dist`.
- `SIDECOVE_PREVIOUS_BUILD` - `dist/` folders of earlier releases for `upgrade.test.js` and `rollback.test.js` (which rolls back to the newest of them), separated by the path delimiter (`:` on macOS and Linux, `;` on Windows)
- `CI` - Running in CI environment

### Jest Configuration

See `jest.config.js` in project root for Jest settings.

## 🐛 Debugging

### Run Tests with Visible Browser

```bash
HEADED=true npm run test:e2e
```

### Run Single Test File

```bash
npx jest tests/e2e/spaces.test.js
```

### Enable Chrome DevTools

In `extension-helper.js`, set `devtools: true` in launch options.

### Check Screenshots

Failed tests automatically save screenshots to `tests/e2e/screenshots/`.

## 📊 CI/CD Integration

The suite runs locally with `npm run test:e2e:local` before a pull request is opened or updated, with its result in the PR description. The workflow can still be started by hand (`workflow_dispatch`).

See `.github/workflows/e2e-tests.yml` for the workflow.

## 🔍 Troubleshooting

### Tests Timeout
- Increase timeout in `jest.config.js`
- Add more delays after actions
- Check if extension loaded properly

### Element Not Found
- Verify selectors match current DOM structure
- Add wait for element with `waitForElement()`
- Check if element is in iframe or shadow DOM

### Extension Not Loading
- Ensure `npm run build` completed successfully
- Check `dist/` directory exists
- Verify manifest.json is valid

### Drag and Drop Not Working
- Puppeteer's drag API can be finicky
- Try increasing `steps` in mouse movements
- Add delays between drag actions
- Verify elements have `draggable` attribute

## 📚 Resources

- [Puppeteer Documentation](https://pptr.dev/)
- [Jest Documentation](https://jestjs.io/)
- [Chrome Extension Testing Guide](https://developer.chrome.com/docs/extensions/mv3/tut_testing/)

## 🤝 Contributing

When adding new tests:
1. Follow existing test structure
2. Add helper functions for reusable logic
3. Include descriptive test names
4. Add error handling with screenshots
5. Update this README if adding new test suites
