// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const source = process.argv[2];
const base = source ? join(source, 'crates/larp-hle/src/mouselook/apexlook') : 'build/native';
await mkdir(join(base, 'desk'), { recursive: true });
for (const file of [
  'desktop.html',
  'desktop.mjs',
  'theme.css',
  'link.mjs',
  'icon.svg',
  'vendor/peer.js',
  'vendor/qr.mjs',
]) {
  await copyFile(
    (file.startsWith('vendor/') ? 'dist/' : 'web/') + file,
    join(base, 'desk', file.split('/').pop()),
  );
}
await copyFile('native/server.rs', join(base, 'server.rs'));
if (source) await copyFile('integrations/vodka/apexlook.rs', base + '.rs');
else await copyFile('native/main.rs', join(base, 'main.rs'));
