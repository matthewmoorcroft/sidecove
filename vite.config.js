import { readFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import { staticCopy } from './scripts/vite-static-copy.js';
import { updateNotes } from './scripts/update-notes.js';

// Extension source lives in src/; the HTML pages at its top level build to the root of dist/.
// `vite build` is the production build to dist/; `vite build --mode development` (npm run dev)
// watches and builds unminified, with source maps, to dist-dev/.
const srcDir = resolve(process.cwd(), 'src');

const inputs = {
    sidebar: resolve(srcDir, 'sidebar.html'),
    'tutorial-practice': resolve(srcDir, 'tutorial-practice.html'),
    options: resolve(srcDir, 'options.html'),
    'installation-onboarding': resolve(srcDir, 'installation-onboarding.html'),
    'whats-new': resolve(srcDir, 'whats-new.html'),
    background: resolve(srcDir, 'background/background.js'),
    'sidebar-script': resolve(srcDir, 'sidebar/sidebar.js'),
    'options-script': resolve(srcDir, 'options/options.js'),
    'installation-onboarding-script': resolve(srcDir, 'onboarding/installation-onboarding.js'),
    offscreen: resolve(srcDir, 'offscreen.html')
};

// Entry scripts keep fixed names at the top of dist/: the manifest points at background.js.
const entryNames = {
    background: 'background.js',
    'sidebar-script': 'sidebar.js',
    'options-script': 'options.js',
    'installation-onboarding-script': 'installation-onboarding.js'
};

// The development build has the production layout without the hashes. Other chunks stay in
// assets/, where an HTML page's chunk cannot take an entry script's name, such as sidebar.js.
function output(isDev) {
    const name = isDev ? 'assets/[name]' : 'assets/[name]-[hash]';
    return {
        entryFileNames: chunk => entryNames[chunk.name] || `${name}.js`,
        chunkFileNames: `${name}.js`,
        assetFileNames: asset => {
            if (asset.name?.endsWith('.css') || asset.name?.endsWith('.html')) return '[name][extname]';
            return `${name}[extname]`;
        }
    };
}

export default defineConfig(({ mode }) => {
    const isDev = mode === 'development';
    const outDir = isDev ? 'dist-dev' : 'dist';
    // The "What's new" page lists this version's CHANGELOG headlines and new shortcuts
    // (src/shared/update-notes.js). SIDECOVE_CHANGELOG lets the end-to-end test build from its own.
    const { version, commands } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    const changelog = readFileSync(process.env.SIDECOVE_CHANGELOG || 'CHANGELOG.md', 'utf8');
    const notes = updateNotes(changelog, version, commands);
    return {
        root: srcDir,
        publicDir: resolve(process.cwd(), 'public'),
        build: {
            outDir: resolve(process.cwd(), outDir),
            emptyOutDir: true,
            rollupOptions: { input: inputs, output: output(isDev) },
            target: 'es2020',
            minify: !isDev,
            sourcemap: isDev,
            // The static-copy plugin adds the files outside the module graph to the watch.
            ...(isDev && { watch: {} })
        },
        define: { __SIDECOVE_UPDATE_NOTES__: JSON.stringify(notes) },
        plugins: [staticCopy()]
    };
});
