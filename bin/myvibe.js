#!/usr/bin/env node

const { main } = require('../src/cli');

const exitCode = main(process.argv.slice(2));
if (typeof exitCode === 'number') {
  process.exitCode = exitCode;
}
