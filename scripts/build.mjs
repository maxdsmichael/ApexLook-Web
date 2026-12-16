// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const vendor = 'dist/vendor';
await mkdir(vendor, { recursive: true });
for (const f of await readdir('web')) {
  if (
    ['index.html', 'theme.css', 'icon.svg', 'link.mjs', 'phone.mjs', 'head.mjs', 'motion.mjs'].includes(
      f,
    )
  )
    await copyFile('web/' + f, 'dist/' + f);
}
for (const [src, dst] of [
  ['peerjs/dist/peerjs.min.js', 'peer.js'],
  ['qrcode-generator/dist/qrcode.mjs', 'qr.mjs'],
  ['@mediapipe/tasks-vision/vision_bundle.mjs', 'vision.mjs'],
]) {
  const data = await readFile('node_modules/' + src, 'utf8');
  await writeFile(vendor + '/' + dst, data.replace(/\/\/# sourceMappingURL=.*$/gm, ''));
}
for (const f of await readdir('node_modules/@mediapipe/tasks-vision/wasm')) {
  if (/^vision_wasm_(module_|nosimd_)?internal\.(js|wasm)$/.test(f))
    await copyFile('node_modules/@mediapipe/tasks-vision/wasm/' + f, vendor + '/' + f);
}
await copyFile('THIRD_PARTY.md', 'dist/THIRD_PARTY.md');
await copyFile('LICENSE', 'dist/LICENSE.txt');
await writeFile('dist/.nojekyll', '');
console.log('Built phone site and desktop assets.');
