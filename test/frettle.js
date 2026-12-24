// Runs the five web/ scripts in index.html's order in one scope, as a
// browser does (so a script using a later one's names at load fails here
// too), and exports what app.js exports for Node.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PARTS = ['music.js', 'state.js', 'takes.js', 'sound.js', 'app.js'];
const exported = { exports: {} };
globalThis.module = exported;   // app.js exports into module when it exists
try {
  for (const part of PARTS) {
    const file = path.join(__dirname, '..', 'web', part);
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
} finally {
  delete globalThis.module;
}
module.exports = exported.exports;
