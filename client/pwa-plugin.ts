import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
export function privateSafePwa(): Plugin {
  return {
    name: 'private-safe-pwa',
    apply: 'build',
    writeBundle(options, bundle) {
      if (!options.dir) return;
      for (const item of Object.values(bundle)) {
        if (!/\.(js|css)$/.test(item.fileName)) continue;
        const path = resolve(options.dir, item.fileName);
        writeFileSync(path + '.gz', gzipSync(readFileSync(path), { level: 9 }));
      }
    },
    generateBundle(_options, bundle) {
      const core = [
        '/offline.html',
        '/offline.js',
        '/manifest.webmanifest',
        '/icons/brand.svg',
        '/icons/icon-192.png',
        '/icons/icon-512.png',
        '/icons/maskable-512.png',
        '/icons/apple-touch-icon.png',
      ];
      const assets = Object.values(bundle)
        .filter((item) => !/(?:AdminApp|admin-)/i.test(item.fileName))
        .map((item) => '/' + item.fileName)
        .filter((path) => path.startsWith('/assets/'));
      const template = readFileSync(
        new URL('./pwa/sw-template.js', import.meta.url),
        'utf8',
      );
      const hash = createHash('sha256')
        .update(template)
        .update(JSON.stringify(assets));
      for (const path of core)
        hash.update(readFileSync(new URL('./public' + path, import.meta.url)));
      const source = template
        .replaceAll(
          '__CACHE_VERSION__',
          JSON.stringify(hash.digest('hex').slice(0, 16)),
        )
        .replaceAll('__STATIC_URLS__', JSON.stringify([...core, ...assets]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
