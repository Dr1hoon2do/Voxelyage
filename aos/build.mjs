import * as esbuild from 'esbuild';
import fs from 'fs';
import zlib from 'zlib';
fs.mkdirSync('assets/gz', { recursive: true });
for (const f of fs.readdirSync('assets')) {
  if (!/\.(glb|vrm)$/.test(f)) continue;
  fs.writeFileSync(`assets/gz/${f}.gz`, zlib.gzipSync(fs.readFileSync(`assets/${f}`), { level: 9 }));
}
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, minify: !process.env.NOMIN, format: 'iife', target: 'es2020', write: false, loader: { '.gz': 'binary' }, legalComments: 'none' });
let js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = fs.readFileSync('src/template.html', 'utf8');
fs.mkdirSync('dist', { recursive: true });
const out = tpl.replace('/*BUNDLE*/', () => js);
fs.writeFileSync('dist/index.html', out);
console.log('built', (out.length / 1e6).toFixed(2), 'MB');
