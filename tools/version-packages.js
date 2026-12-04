'use strict';

// `yarn version-packages`: what the release pull request runs (release.yml hands it to
// changesets/action). `changeset version` moves package.json and writes CHANGELOG.md; the files
// in PINNED quote the running version too, and a release that missed one fails the suite on the
// release pull request. The skill quotes it as well and is regenerated from package.json.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const PINNED = [
  'data/docs/automation.md',
  'test/fixtures/cli/usage-error.json',
  'test/fixtures/cli/handlers/team.json',
];

/**
 * Moves the version these files quote, and nothing else: a `houston_version` value (plain or
 * JSON-escaped) and a `houston X.Y.Z` stdout line. Prose such as "houston 2.1.8 or earlier"
 * keeps its number. Returns the new text and how many places moved.
 */
function pin(text, from, to) {
  const version = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    String.raw`(houston_version\\?"\s*:\s*\\?"|"houston )${version}(?=\\?"|\\n")`,
    'g',
  );
  let count = 0;
  const moved = text.replace(pattern, (_match, lead) => {
    count += 1;
    return lead + to;
  });
  return { text: moved, count };
}

function versionOf() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
}

function main() {
  const from = versionOf();
  execFileSync(path.join(ROOT, 'node_modules', '.bin', 'changeset'), ['version'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const to = versionOf();
  if (to === from) {
    console.log(
      `version-packages: no changeset moved the version from ${from}; nothing else to change.`,
    );
    return;
  }
  for (const file of PINNED) {
    const full = path.join(ROOT, file);
    const { text, count } = pin(fs.readFileSync(full, 'utf8'), from, to);
    // A pin that matches nothing means the file changed shape: stop before a release PR ships it stale.
    if (count === 0)
      throw new Error(`version-packages: ${file} does not quote ${from}; update PINNED or pin()`);
    fs.writeFileSync(full, text);
    console.log(`version-packages: ${file}: ${count} × ${from} -> ${to}`);
  }
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'skill-generate.js')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

if (require.main === module) main();

module.exports = { PINNED, pin };
