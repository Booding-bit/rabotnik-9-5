// KTX2 без KTX-Software: кодировщик basis в WASM (npm ktx2-encoder) — только чтобы проверить сторону страницы (KTX2Loader).
// node ktx2-variant.mjs in.glb out.glb etc1s|uastc
import fs from 'node:fs';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ktx2 } from 'ktx2-encoder/gltf-transform';

const [input, output, mode = 'etc1s'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const t0 = Date.now();
await doc.transform(ktx2({ isUASTC: mode === 'uastc', generateMipmap: true, needSupercompression: mode === 'uastc', isSetKTX2SRGBTransferFunc: true, imageDecoder }));
await io.write(output, doc);
console.log(JSON.stringify({ output, mode, seconds: (Date.now() - t0) / 1000, mb: +(fs.statSync(output).size / 1048576).toFixed(2) }));
