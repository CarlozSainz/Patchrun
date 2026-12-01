#!/usr/bin/env node
const { extractHeaders } = require('./src/dep-scan.js');

try {
  console.log('Testing extractHeaders with null content...');
  extractHeaders(null);
  console.log('Success (unexpected)');
} catch (e) {
  console.log('Caught expected error:', e.message);
}
