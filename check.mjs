import { readFileSync } from 'node:fs';

const value = readFileSync(new URL('./val.txt', import.meta.url), 'utf8').trim();
if (value === '42') {
  console.log('PASS. val.txt contains 42.');
} else {
  console.error('FAIL. Expected 42 in val.txt.');
  process.exitCode = 1;
}
