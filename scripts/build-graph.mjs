import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
const script = await readFile('node_modules/3d-force-graph/dist/3d-force-graph.min.js', 'utf8');
const result = await build({entryPoints:['scripts/star-visual.mjs'],bundle:true,write:false,format:'iife',minify:true,platform:'browser'});
await writeFile('src/graph-bundle.js', 'export default ' + JSON.stringify(script + '\n' + result.outputFiles[0].text) + ';\n');
