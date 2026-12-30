// Собирает единственную стороннюю библиотеку сайта: scrypt, которого нет в браузерах.
import { build } from 'esbuild';
await build({
  stdin: { contents: "export { scryptAsync } from '@noble/hashes/scrypt.js';", resolveDir: '.' },
  bundle: true, minify: true, format: 'esm', target: 'es2022',
  banner: { js: '/*! noble-hashes, MIT License, (c) Paul Miller (paulmillr.com) */' },
  outfile: 'public/js/vendor/scrypt.js',
});
