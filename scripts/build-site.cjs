#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const docsDistDir = path.join(rootDir, 'docs', '.vitepress', 'dist');
const studioDistDir = path.join(rootDir, 'playground', 'studio', 'dist');
const targetStudioDir = path.join(docsDistDir, 'studio');
const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

function runStep(label, args, extraEnv) {
  console.log(`\n[site:build] ${label}...`);
  const result = spawnSync(pnpmCmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
    shell: process.platform === 'win32',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Step "${label}" failed with exit code ${result.status}`);
  }
}

function assertFile(filePath, description) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`Expected ${description} at ${path.relative(rootDir, filePath)}`);
  }
  if (fs.statSync(filePath).size === 0) {
    throw new Error(`Expected non-empty ${description} at ${path.relative(rootDir, filePath)}`);
  }
}

function assertDirWithEntries(dirPath, description) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Expected ${description} directory at ${path.relative(rootDir, dirPath)}`);
  }
  if (fs.readdirSync(dirPath).length === 0) {
    throw new Error(`Expected non-empty ${description} directory at ${path.relative(rootDir, dirPath)}`);
  }
}

function main() {
  // 1. Build SDK so Studio bundles against fresh dist/
  runStep('Building ol-plot SDK', ['--filter', 'ol-plot', 'build']);

  // 2. Build VitePress Docs host -> docs/.vitepress/dist/
  runStep('Building VitePress documentation', ['docs:build']);

  // 3. Build Studio sub-app with relative assetPrefix (or explicit STUDIO_BASE)
  runStep('Building Studio sub-application', ['--dir', 'playground/studio', 'build'], {
    STUDIO_BASE: process.env.STUDIO_BASE || './',
  });

  // 4. Cleanly assemble Studio under docs/.vitepress/dist/studio/
  console.log('\n[site:build] Assembling Studio into docs/.vitepress/dist/studio/...');
  assertFile(path.join(docsDistDir, 'index.html'), 'Docs index.html');
  assertFile(path.join(studioDistDir, 'index.html'), 'Studio build index.html');
  assertDirWithEntries(path.join(studioDistDir, 'static'), 'Studio build static assets');

  fs.rmSync(targetStudioDir, { recursive: true, force: true });
  fs.cpSync(studioDistDir, targetStudioDir, { recursive: true });

  // 5. Verify final assembled site layout
  assertFile(path.join(docsDistDir, 'index.html'), 'assembled Docs index.html');
  assertFile(path.join(targetStudioDir, 'index.html'), 'assembled Studio index.html');
  assertDirWithEntries(path.join(targetStudioDir, 'static'), 'assembled Studio static assets');

  console.log(
    '[site:build] OK — Docs host (docs/.vitepress/dist/index.html) + Studio sub-app (docs/.vitepress/dist/studio/index.html) ready.',
  );
}

main();
