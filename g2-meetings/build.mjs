import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
await mkdir(new URL('./dist/', import.meta.url), { recursive: true });
await build({ entryPoints: [new URL('./src/main.js', import.meta.url).pathname], bundle: true, format: 'esm', outfile: new URL('./dist/app.js', import.meta.url).pathname });
await copyFile(new URL('./index.html', import.meta.url), new URL('./dist/index.html', import.meta.url));
