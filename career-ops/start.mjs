#!/usr/bin/env node
/**
 * start.mjs — Start both API server and UI dev server
 * Run: npm start
 */
import { spawn } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = dirname(fileURLToPath(import.meta.url));

function run(cmd, args, cwd, label) {
  const proc = spawn(cmd, args, { cwd, stdio: 'pipe', shell: true });
  proc.stdout.on('data', d => process.stdout.write(`[${label}] ${d}`));
  proc.stderr.on('data', d => process.stderr.write(`[${label}] ${d}`));
  return proc;
}

console.log('🚀 Starting Career-Ops...\n');
const server = run('node', ['index.js'],    join(ROOT, 'server'), 'API');
const ui     = run('npm',  ['run', 'dev'],  join(ROOT, 'ui'),     'UI');

process.on('SIGINT', () => { server.kill(); ui.kill(); process.exit(0); });
console.log('  API → http://localhost:3001');
console.log('  UI  → http://localhost:5173\n');
