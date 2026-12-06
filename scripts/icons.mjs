// Rasteriza el icono SVG propio a los PNG que piden iOS y el manifiesto.
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT } from './lib.mjs';

const dir = join(ROOT, 'web', 'public', 'icons');
const svg = join(dir, 'icon.svg');
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
  await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(dir, name));
  console.log(`✓ ${name} (${size} px)`);
}
