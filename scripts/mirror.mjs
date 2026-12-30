// Собирает запасной сайт без аккаунтов для GitHub Pages: node scripts/mirror.mjs <папка>
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../public/', import.meta.url));
const to = process.argv[2];
if (!to) throw new Error('Укажите папку: node scripts/mirror.mjs mirror');

const main = /SERVER = '([^']+)'/.exec(readFileSync(join(from, 'js/config.js'), 'utf8'))[1];
// Вход и кабинет работают только рядом с сервером, поэтому ссылки на них ведут на основной сайт.
const ONLY_MAIN = ['account.html', 'account.js', 'oauth.js', 'picture.js'];
const SAFE = "default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; base-uri 'none'; form-action 'self'";

cpSync(from, to, { recursive: true, filter: (path) => !ONLY_MAIN.includes(basename(path)) });
const files = readdirSync(to, { recursive: true }).filter((f) => /\.(html|js)$/.test(f) && !f.includes('vendor'));
for (const name of files) {
  const path = join(to, name);
  let text = readFileSync(path, 'utf8').replaceAll('account.html', `${main}/account.html`);
  if (name.endsWith('.html')) {
    const page = name === 'index.html' ? '' : name;
    text = text.replace(/(<meta charset="[^"]+">)/i, `$1\n<meta http-equiv="content-security-policy" content="${SAFE}">\n<link rel="canonical" href="${main}/${page}">`);
  }
  writeFileSync(path, text);
}
console.log(`Готово: ${to}, файлов со ссылками ${files.length}`);
