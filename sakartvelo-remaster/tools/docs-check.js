#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — documentation instrument
   -----------------------------------------------------------------------------
   Enforces the two rules in docs/INDEX.md:

     1. One home per fact.
     2. Live or record, never in between.

   Concretely, it fails when:
     - a Markdown file under docs/ cannot be reached from docs/INDEX.md by
       following links (an unrouted document: nobody owns the fact);
     - a relative link in any routed document does not resolve to a file that
       exists (a document pointing at a plan instead of a thing);
     - docs/INDEX.md itself is missing, or the policy it routes to is missing.

   It never repairs anything. A dead reference is a defect in the document, and
   the fix is a human or agent editing the document — not this tool re-pointing
   the link. Regenerating an expectation is not evidence.

   Usage:  node tools/docs-check.js
   Exit:   0 when clean, 1 on any failure.
   ========================================================================== */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const INDEX = path.join(DOCS, 'INDEX.md');

const failures = [];
let documentsScanned = 0;
let linksChecked = 0;
let externalLinks = 0;

function fail(file, line, message) {
  failures.push({ file: rel(file), line, message });
}

function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function exists(p) {
  try { fs.statSync(p); return true; } catch (_) { return false; }
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

/* Every Markdown file under docs/, recursively. */
function listMarkdown(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listMarkdown(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}

/* Markdown links, ignoring fenced code blocks so that a shell command containing
   brackets is not mistaken for a document reference. */
function extractLinks(file) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  const links = [];
  let inFence = false;
  let fence = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!inFence) { inFence = true; fence = fenceMatch[1][0]; }
      else if (fenceMatch[1][0] === fence) { inFence = false; fence = ''; }
      continue;
    }
    if (inFence) continue;

    const re = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      links.push({ target: m[1], line: i + 1 });
    }
  }
  return links;
}

function classify(target) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return 'external'; // http:, https:, mailto:
  if (target.startsWith('#')) return 'anchor';
  return 'relative';
}

function resolveLink(fromFile, target) {
  const withoutAnchor = target.split('#')[0];
  if (withoutAnchor === '') return null; // pure anchor
  let decoded = withoutAnchor;
  try { decoded = decodeURIComponent(withoutAnchor); } catch (_) { /* keep raw */ }
  return path.resolve(path.dirname(fromFile), decoded);
}

/* ---------------------------------------------------------------- checks -- */

if (!exists(INDEX)) {
  fail(INDEX, 0, 'docs/INDEX.md is missing. It is the map every other document is routed from.');
} else {
  const policy = path.join(ROOT, 'AGENTS.md');
  if (!exists(policy)) {
    fail(policy, 0, 'AGENTS.md is missing. docs/INDEX.md routes to it as the policy.');
  }

  /* Walk the graph from the index. */
  const reachable = new Set();
  const queue = [INDEX];
  const seen = new Set();

  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    reachable.add(file);
    documentsScanned++;

    for (const link of extractLinks(file)) {
      const kind = classify(link.target);
      if (kind === 'external') { externalLinks++; continue; }
      if (kind === 'anchor') continue;

      const resolved = resolveLink(file, link.target);
      if (!resolved) continue;
      linksChecked++;

      if (!exists(resolved)) {
        fail(file, link.line,
          'link target does not exist: ' + link.target +
          ' (resolved to ' + rel(resolved) + '). A document may not point at a plan.');
        continue;
      }

      if (isDirectory(resolved)) {
        fail(file, link.line,
          'link target is a directory, not a document: ' + link.target +
          '. Route to the document that owns the fact.');
        continue;
      }

      if (resolved.toLowerCase().endsWith('.md') && !seen.has(resolved)) {
        queue.push(resolved);
      }
    }
  }

  /* Every document under docs/ must have been reached. */
  const all = listMarkdown(DOCS, []);
  for (const doc of all) {
    if (!reachable.has(doc)) {
      fail(doc, 0,
        'document is not reachable from docs/INDEX.md. Either route it from the index or delete it — ' +
        'an unrouted document means a fact with no owner.');
    }
  }

  /* The index must not route to something outside the repository. */
  for (const doc of reachable) {
    const base = path.resolve(ROOT);
    if (!path.resolve(doc).startsWith(base + path.sep)) {
      fail(doc, 0, 'routed document resolves outside the repository root.');
    }
  }
}

/* ---------------------------------------------------------------- report -- */

const width = 78;
console.log('='.repeat(width));
console.log('docs-check — documentation routing and link integrity');
console.log('='.repeat(width));
console.log('documents scanned : ' + documentsScanned);
console.log('relative links    : ' + linksChecked);
console.log('external links    : ' + externalLinks + ' (not verified: no network in the gate)');
console.log('');

if (failures.length === 0) {
  console.log('OK — every document under docs/ is routed from docs/INDEX.md,');
  console.log('     and every relative link resolves to a file that exists.');
  process.exit(0);
}

console.log('FAILED — ' + failures.length + ' problem(s):');
console.log('');
for (const f of failures) {
  console.log('  ' + f.file + (f.line ? ':' + f.line : ''));
  console.log('    ' + f.message);
  console.log('');
}
console.log('Fix the document. This tool does not re-point references.');
process.exit(1);
