"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Only immediate files in an explicitly selected test directory. Never recurse
// into fixtures, snapshots, output directories or a second source tree.
function testFiles(dir, suffixes = [".test.js", ".test.cjs", ".test.mjs"]) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true})
    .filter(entry => entry.isFile() && suffixes.some(suffix => entry.name.endsWith(suffix)))
    .map(entry => path.join(dir, entry.name)).sort();
}

function pluginTestFiles(root, plugins) {
  return [
    ...plugins.flatMap(id => testFiles(path.join(root, id, "tests"), [".test.js"])),
    ...testFiles(path.join(root, "tools", "tests"), [".test.js"]),
  ];
}

module.exports = {testFiles, pluginTestFiles};
