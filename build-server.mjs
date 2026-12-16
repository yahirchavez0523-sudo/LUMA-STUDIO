import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  packages: 'external',
  keepNames: true,
  target: `node${process.versions.node.split('.')[0]}`,
  format: 'esm',
  sourcemap: true,
  logLevel: 'warning',
  outfile: '.build/index.mjs',
});
