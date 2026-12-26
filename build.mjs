// Builds a static site into dist/. Every path is relative, so it works under any repository name.
// Usage: node build.mjs [--base=name] [--version=1.2.3]
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = arg('version', pkg.version);
const base = arg('base', (process.env.GITHUB_REPOSITORY ?? 'x/crime-board').split('/')[1]);

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });

const common = { bundle: true, minify: true, outdir: 'dist', entryNames: '[name]-[hash]', assetNames: '[name]-[hash]', metafile: true, logLevel: 'warning', legalComments: 'none', jsx: 'automatic', loader: { '.woff': 'file', '.png': 'file' }, define: { 'process.env.NODE_ENV': '"production"', __VERSION__: JSON.stringify(version) } };
const phone = await build({ ...common, entryPoints: { app: 'src/main.tsx' }, format: 'esm', target: ['safari15.4', 'chrome100', 'firefox100'] });
// Tvs run browsers that are years behind: LG from 2018 has Chrome 53, Samsung Chrome 56.
// Destructuring works in all of them; esbuild is stricter because of a corner case in old Safari.
const tv = await build({ ...common, entryPoints: { tv: 'src/tv/main.tsx' }, format: 'iife', target: ['chrome53', 'safari12'], supported: { destructuring: true } });
const out = (m, ext) => Object.keys(m.metafile.outputs).find((f) => f.endsWith(ext)).replace('dist/', '');
const fill = (file, m) => writeFileSync(file, readFileSync(file, 'utf8').replace('__JS__', out(m, '.js')).replace('__CSS__', out(m, '.css')));
fill('dist/index.html', phone);
fill('dist/tv/index.html', tv);
writeFileSync('dist/404.html', readFileSync('dist/404.html', 'utf8').replaceAll('__BASE__', base));
writeFileSync('dist/.nojekyll', '');
writeFileSync('dist/version.json', JSON.stringify({ version }) + '\n');

const files = readdirSync('dist').filter((f) => !['404.html', '.nojekyll', 'version.json', 'tv'].includes(f)).sort();
const hash = createHash('sha256');
for (const f of [...files, 'tv/index.html']) hash.update(f).update(readFileSync('dist/' + f));
const list = ['./', './tv/', ...files.filter((f) => f !== 'index.html').map((f) => './' + f)];
writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__SWVERSION__', `${version}-${hash.digest('hex').slice(0, 10)}`).replace('__FILES__', JSON.stringify(list)));
console.log(`Crime board ${version}: ${files.map((f) => `${f} ${Math.round(readFileSync('dist/' + f).length / 1024)} kB`).join(', ')}`);
