import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'release', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: { globals: { chrome: 'readonly', ImageData: 'readonly', document: 'readonly', window: 'readonly', fetch: 'readonly', URL: 'readonly', Blob: 'readonly', FileReader: 'readonly', createImageBitmap: 'readonly', OffscreenCanvas: 'readonly', MutationObserver: 'readonly', IntersectionObserver: 'readonly', HTMLImageElement: 'readonly', HTMLElement: 'readonly', HTMLCanvasElement: 'readonly', CanvasRenderingContext2D: 'readonly', AbortController: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', performance: 'readonly', crypto: 'readonly' } }
  },
  {
    files: ['vite.config.ts'],
    languageOptions: { globals: { process: 'readonly' } }
  },
  {
    files: ['scripts/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly', document: 'readonly' } }
  }
);
