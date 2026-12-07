import path from 'node:path';
import js from '@eslint/js';
import globals from 'globals';
import requireAssertion from './scripts/lint-require-assertion.js';

// Folder boundaries (see AGENTS.md): a context may import its own folder and src/shared/,
// shared/ imports no context, and contexts never import each other. The rule resolves each
// relative import (static, re-export or dynamic) to the src/ folder it lands in, so a feature
// subfolder that happens to share a context's name is not mistaken for that context.
const contexts = ['background', 'sidebar', 'options', 'onboarding', 'offscreen', 'content'];
const srcDir = path.resolve(import.meta.dirname, 'src');
const contextOf = file => {
    const [top] = path.relative(srcDir, file).split(path.sep);
    return contexts.includes(top) || top === 'shared' ? top : null;
};
const boundaries = {
    rules: {
        'import-boundaries': {
            meta: { type: 'problem', schema: [] },
            create(context) {
                const from = contextOf(context.filename);
                if (!from) return {};
                const check = node => {
                    const spec = node.source?.type === 'Literal' ? node.source.value : null;
                    if (typeof spec !== 'string' || !spec.startsWith('.')) return;
                    const to = contextOf(path.resolve(path.dirname(context.filename), spec));
                    if (!to || to === from || to === 'shared') return;
                    context.report({
                        node,
                        message: `src/${from}/ may not import src/${to}/: contexts import only their own folder and src/shared/ (see AGENTS.md).`
                    });
                };
                return {
                    ImportDeclaration: check,
                    ExportNamedDeclaration: check,
                    ExportAllDeclaration: check,
                    ImportExpression: check
                };
            }
        }
    }
};

// Older code that already had warnings when linting was added. New files get these as errors.
const legacy = [
    'src/background/auto-archive.js',
    'src/background/background.js',
    'src/shared/bookmark-utils.js',
    'src/shared/utils.js',
    'src/sidebar/dom-manager.js',
    'src/sidebar/sidebar.js',
    'src/sidebar/space-icons.js',
    'tests/e2e/**/*.test.js'
];

export default [
    {
        // ESLint does not read .gitignore; these are the ignored folders that can hold JavaScript.
        ignores: [
            'dist/',
            'dist-dev/',
            'node_modules/',
            'coverage/',
            '.stryker-tmp/',
            'reports/',
            '.arc-migration/',
            '.claude/',
            '.config/',
            '.vite/',
            'test-results/'
        ]
    },
    js.configs.recommended,
    {
        languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        plugins: { sidecove: boundaries },
        rules: { 'sidecove/import-boundaries': 'error' }
    },
    {
        files: legacy,
        rules: { 'no-unused-vars': 'warn', 'no-useless-assignment': 'warn', 'no-control-regex': 'warn' }
    },
    {
        // Pages: the side panel, settings, onboarding and offscreen documents have a DOM.
        files: ['src/sidebar/**/*.js', 'src/options/**/*.js', 'src/onboarding/**/*.js', 'src/offscreen/**/*.js'],
        languageOptions: { globals: { ...globals.browser, ...globals.webextensions } }
    },
    {
        // The service worker has no DOM.
        files: ['src/background/**/*.js'],
        languageOptions: { globals: { ...globals.serviceworker, ...globals.webextensions } }
    },
    {
        // Shared code runs in the service worker too. It may reach for the DOM inside functions
        // that only pages call, but never at import time (see AGENTS.md).
        files: ['src/shared/**/*.js'],
        languageOptions: { globals: { ...globals.browser, ...globals.serviceworker, ...globals.webextensions } }
    },
    {
        // One rule places every submenu (position-submenu.js). A menu file that measures its own
        // submenu would bring back a second rule that can clip at the panel's edge.
        files: ['src/sidebar/features/context-menu/**/*.js'],
        ignores: ['src/sidebar/features/context-menu/position-submenu.js'],
        rules: {
            'no-restricted-properties': [
                'error',
                {
                    property: 'getBoundingClientRect',
                    message:
                        'Place submenus with positionSubmenu() from position-submenu.js instead of measuring them here.'
                }
            ]
        }
    },
    {
        // Every space is a copy of the space template, so these ids repeat once per space and
        // getElementById would find the first space's copy (F13). Look inside the space instead.
        files: ['src/**/*.js'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector:
                        "CallExpression[callee.property.name='getElementById'] > Literal[value=/^(archive-button|space-options|space-content|archived-tabs-popup|spaceColorSelect|spaceOptionColorSwatch)$/]",
                    message:
                        'This id repeats in every space. Find the element inside its space (spaceElement.querySelector) instead.'
                }
            ]
        }
    },
    {
        files: ['*.js', 'scripts/**/*.js', 'tests/**/*.js'],
        languageOptions: { globals: { ...globals.node } }
    },
    {
        // Browser tests: Jest globals, and page callbacks that run inside the extension.
        files: ['tests/e2e/**/*.js', 'tests/manual/**/*.js'],
        languageOptions: { globals: { ...globals.jest, ...globals.browser, ...globals.webextensions } }
    },
    {
        files: ['tests/unit/**/*.js'],
        languageOptions: { globals: { ...globals.webextensions } }
    },
    {
        // A test must be able to fail: it checks something, and a problem fails it rather than
        // printing a warning and passing.
        files: ['tests/**/*.test.js'],
        plugins: { tests: { rules: { 'require-assertion': requireAssertion } } },
        rules: {
            'tests/require-assertion': 'error',
            'no-restricted-syntax': [
                'error',
                {
                    selector: "CallExpression[callee.name='logTestStep'] > Literal[value=/^(⚠|WARNING)/]",
                    message: 'Fail the test with expect() instead of logging a warning and passing.'
                },
                {
                    selector:
                        "CallExpression[callee.name='logTestStep'] > TemplateLiteral > TemplateElement:first-child[value.raw=/^(⚠|WARNING)/]",
                    message: 'Fail the test with expect() instead of logging a warning and passing.'
                }
            ]
        }
    },
    {
        // Open pull request #119 rewrites drag-drop.test.js. Make these errors there once it has merged.
        files: ['tests/e2e/drag-drop.test.js'],
        rules: { 'tests/require-assertion': 'warn', 'no-restricted-syntax': 'warn' }
    }
];
