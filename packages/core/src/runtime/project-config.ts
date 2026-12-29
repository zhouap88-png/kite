import fs from 'node:fs';
import { TextDecoder } from 'node:util';

/** Windows PowerShell can emit UTF-8 or UTF-16LE with a BOM. Invalid text is
 * never repaired into an executable command. JSON validation stays with the caller. */
export function readProjectConfig(file: string): string {
  const bytes = fs.readFileSync(file);
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  return new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes);
}
