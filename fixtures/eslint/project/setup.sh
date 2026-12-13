#!/bin/sh
# Downloads ESLint 10.17.0 and what its rule tests need, always the same versions.
set -eu
commit=730fb46b00b2ab6dc1b977b685972d8b6389950a
curl -fsSL "https://codeload.github.com/eslint/eslint/tar.gz/$commit" | tar xz --strip-components=1
# Only slows down copying.
rm -rf docs .github

install="npm install --before=2026-12-12 --ignore-scripts --no-audit --no-fund --no-save"
node -e '
  const fs = require("fs");
  const pkg = JSON.parse(fs.readFileSync("package.json"));
  const needed = ["mocha", "chai", "sinon", "globals", "@typescript-eslint/parser", "typescript"];
  pkg.devDependencies = Object.fromEntries(needed.map((name) => [name, pkg.devDependencies[name]]));
  pkg.scripts = { test: "mocha \"tests/lib/rules/*.js\" --reporter dot" };
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
'
$install
rm setup.sh
