/* Packs the app into one HTML file. Run: node tools/build-single.js */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const safe = (js) => js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--');

let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="css\/styles.css">/, () => `<style>\n${read('css/styles.css')}</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => `<script>\n${safe(read(src))}\n</script>`);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/vendor-clearance-desk.html'), html);
console.log('dist/vendor-clearance-desk.html', Math.round(html.length / 1024), 'KB');
