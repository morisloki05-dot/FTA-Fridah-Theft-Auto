#!/usr/bin/env node
/**
 * Build script.
 *  1. Bundles src/main.js -> dist/game.js (IIFE, minified)
 *  2. Inlines that bundle into a single self-contained HTML file that can be
 *     double-clicked and played offline: dist/FTA-Fridah-Theft-Auto.html
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = __dirname;
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

const esbuild = path.join(root, 'node_modules', '.bin', 'esbuild');
const args = [
  path.join('src', 'main.js'),
  '--bundle',
  '--format=iife',
  '--target=es2020',
  '--outfile=' + path.join('dist', 'game.js'),
  '--minify',
  '--legal-comments=none',
];
console.log('· bundling with esbuild…');
execFileSync(esbuild, args, { cwd: root, stdio: 'inherit' });

const bundle = fs.readFileSync(path.join(dist, 'game.js'), 'utf8');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const tag = '<script src="./dist/game.js"></script>';
if (!html.includes(tag)) {
  console.error('! Could not find the game script tag in index.html');
  process.exit(1);
}

// Escape any closing script tags inside the bundle (there are none, but be safe).
const safe = bundle.replace(/<\/script>/gi, '<\\/script>');
// NB: use a replacer function — the bundle contains "$&" and "$`" sequences
// which String.replace would otherwise treat as substitution patterns.
html = html.replace(tag, () => '<script>\n' + safe + '\n</script>');

const outFile = path.join(dist, 'FTA-Fridah-Theft-Auto.html');
fs.writeFileSync(outFile, html);
const kb = (fs.statSync(outFile).size / 1024).toFixed(0);
console.log(`✓ dist/game.js        ${(bundle.length / 1024).toFixed(0)} KB`);
console.log(`✓ ${path.relative(root, outFile)}  ${kb} KB (single file, no server needed)`);
