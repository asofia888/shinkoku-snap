import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist', '.vercel']),
  {
    // アプリ本体(ブラウザで動く)
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // サーバーレス関数・ビルド設定(Node.jsで動く)
    files: ['api/**/*.ts', 'vite.config.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['eslint.config.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    // Service Worker のひな形。__FILES__ はビルド時にファイルの一覧に置き換わる
    files: ['sw/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.serviceworker, __FILES__: 'readonly' } },
  },
]);
