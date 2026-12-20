// Builds ONE self-contained HTML file for a private preview (e.g. a Claude artifact on iPhone).
// Same engine/app/demo code, inlined; CSP still forbids every network connection.
// Usage: node mp/price-guard/tools/build-single.mjs <out.html>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => readFileSync(join(root, f), 'utf8');
// Each module keeps its own scope (an IIFE) so top-level names cannot collide after inlining.
const engineSrc = rd('engine.js');
const exp = engineSrc.match(/\nexport \{([\s\S]*?)\};\s*$/);
if (!exp) throw new Error('engine export list not found');
const names = exp[1].split(',').map((x) => x.trim()).filter(Boolean).join(', ');
const engine = `const { ${names} } = (() => {\n${engineSrc.slice(0, exp.index)}\nreturn { ${names} };\n})();`;
const demo = `const { DEMO_OLD, DEMO_NEW } = (() => {\n${rd('demo/demo-data.js').replace(/^export /gm, '')}\nreturn { DEMO_OLD, DEMO_NEW };\n})();`;
const app = `{\n${rd('app.js').replace(/^import .*$/gm, '')}\n}`;
let html = rd('index.html');
const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, `<meta http-equiv="Content-Security-Policy" content="${csp}">`);
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${rd('style.css')}</style>`);
html = html.replace('<script type="module" src="app.js"></script>', () => `<script type="module">\n${engine}\n${demo}\n${app}</script>`);
html = html.replace('</title>', '</title>\n<meta name="claude:search" content="Price Guard compares two CSV price lists by SKU in the browser. Pick columns, see price rises and drops in UAH and percent, new and missing items, duplicates, ambiguous SKUs and price errors, then copy or save a CSV report. Dark mobile-first Ukrainian interface with synthetic demo price lists.">');
if (/src="app\.js"|href="style\.css"|^export /m.test(html)) throw new Error('inline failed');
writeFileSync(process.argv[2] || 'price-guard-preview.html', html);
console.log('written', process.argv[2], html.length, 'bytes');
