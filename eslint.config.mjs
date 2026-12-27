import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['.vite/**', 'coverage/**', 'dist/**', 'node_modules/**', 'public/**', 'src/station/drafts*/**'],
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
  {
    files: ['src/engine/loaders/occtWorker.js'],
    languageOptions: {
      globals: {
        importScripts: 'readonly',
      },
    },
  },
];
