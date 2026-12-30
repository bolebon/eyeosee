// Entry for tools that do not read the "exports" field of package.json,
// such as TypeScript with `moduleResolution: node`.
module.exports = require("./dist/generator/bundler.js");
