// Статистика GLB: размер, треугольники, текстуры, расширения. node stats.mjs file1.glb [file2.glb ...]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.decoder': MeshoptDecoder,
});

export async function stats(file) {
  const bytes = fs.readFileSync(file);
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  let tris = 0, verts = 0;
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    const ix = p.getIndices();
    tris += ix ? ix.getCount() / 3 : p.getAttribute('POSITION').getCount() / 3;
    verts += p.getAttribute('POSITION').getCount();
  }
  const textures = root.listTextures().map((t) => {
    const size = t.getSize();
    return { mime: t.getMimeType(), size: size ? size.join('x') : '?', kb: Math.round(t.getImage().byteLength / 1024) };
  });
  const mats = root.listMaterials().map((m) => ({ metallic: m.getMetallicFactor(), roughness: m.getRoughnessFactor() }));
  return {
    file: file.split('/').pop(),
    mb: +(bytes.length / 1048576).toFixed(2),
    gzipMb: +(zlib.gzipSync(bytes, { level: 9 }).length / 1048576).toFixed(2),
    triangles: tris, vertices: verts, textures, materials: mats,
    extensions: root.listExtensionsUsed().map((e) => e.extensionName),
  };
}

if (process.argv[1] && process.argv[1].endsWith('stats.mjs')) {
  for (const f of process.argv.slice(2)) console.log(JSON.stringify(await stats(f)));
}
