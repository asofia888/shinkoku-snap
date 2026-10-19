import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** public/ からそのままコピーされ、オフラインでも必要なファイル */
const PUBLIC_FILES = ['manifest.webmanifest', 'icon.svg'];

/**
 * ビルドしたファイルの一覧とバージョンを埋め込んだ Service Worker(dist/sw.js)を出力する。
 * デプロイごとにバージョンが変わり、新しいファイルをキャッシュして古いキャッシュを消す。
 */
function serviceWorker(): Plugin {
  return {
    name: 'shinkoku-snap-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = [...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...PUBLIC_FILES].sort();
      const hash = createHash('sha256');
      for (const f of files) {
        const out = bundle[f];
        hash.update(f);
        if (out?.type === 'chunk') hash.update(out.code);
        else if (out?.type === 'asset') hash.update(out.source);
      }
      const template = readFileSync(new URL('./sw/sw-template.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .split('__VERSION__')
          .join(hash.digest('hex').slice(0, 12))
          .split('__FILES__')
          .join(JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  base: './',
});
