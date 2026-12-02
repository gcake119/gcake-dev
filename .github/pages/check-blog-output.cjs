const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');

const [before, after] = process.argv.slice(2);
const oldSite = 'https://gcake119.github.io/gcake-dev';
const newSite = 'https://blog.gcake119.com';
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const htmlFiles = dir => fs.readdirSync(dir, { recursive: true }).filter(file => file.endsWith('.html')).sort();
const files = htmlFiles(after);
assert.ok(files.length > 0, 'The candidate must contain public pages');
assert.deepEqual(files, htmlFiles(before), 'Public HTML routes changed');
assert.equal(read(after, 'sitemap.xml'), read(before, 'sitemap.xml').replaceAll(oldSite, newSite));
assert.equal(read(after, 'ithome-snapshot.json'), read(before, 'ithome-snapshot.json'));
assert.ok(read(after, 'rss.xml').includes(newSite), 'RSS must refer to the custom domain');
assert.ok(!read(after, 'rss.xml').includes(oldSite), 'RSS contains the retired domain');

let articles = 0;
for (const file of files) {
  const parsed = parseHTML(read(after, file)).document;
  const previous = parseHTML(read(before, file)).document;
  if (file === 'index.html') {
    const stylesheet = parsed.querySelector('link[rel="stylesheet"]');
    assert.ok(stylesheet?.getAttribute('href').startsWith('/_astro/'), 'Homepage stylesheet must use the root asset path');
  }
  const article = parsed.querySelector('article .prose');
  if (article) {
    assert.equal(article.textContent, previous.querySelector('article .prose')?.textContent, `Article body changed: ${file}`);
    articles++;
  }
  const canonical = parsed.querySelector('link[rel="canonical"]');
  const previousCanonical = previous.querySelector('link[rel="canonical"]')?.getAttribute('href');
  assert.equal(canonical?.getAttribute('href'), previousCanonical?.replace(oldSite, newSite), file);
  for (const element of parsed.querySelectorAll('[href], [src]')) {
    const value = element.getAttribute('href') ?? element.getAttribute('src');
    if (!value || value.startsWith('#')) continue;
    const url = new URL(value, newSite + '/' + file);
    assert.ok(!url.href.startsWith(oldSite + '/'), `Retired link in ${file}: ${value}`);
    if (url.origin !== newSite) continue;
    const destination = path.join(after, decodeURIComponent(url.pathname));
    assert.ok(fs.existsSync(destination) || fs.existsSync(destination + '.html'), `Missing asset or page in ${file}: ${value}`);
  }
}
assert.ok(articles > 0, 'The candidate must contain public articles');
console.log(`Verified ${files.length} HTML routes, ${articles} article bodies, and internal link targets`);
