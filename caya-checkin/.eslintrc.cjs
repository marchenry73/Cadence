module.exports = {
  root: true,
  env: { browser: true, es2022: true },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: ['./tsconfig.app.json', './tsconfig.node.json', './tsconfig.e2e.json'],
  },
  plugins: ['@typescript-eslint', 'react-hooks', 'react-refresh', 'jsx-a11y'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended-type-checked',
    'plugin:react-hooks/recommended',
    'plugin:jsx-a11y/recommended',
    'prettier',
  ],
  // supabase/ is server code (Deno, SQL), not part of the app bundle.
  ignorePatterns: ['dist', 'coverage', 'android', 'node_modules', '.eslintrc.cjs', 'supabase'],
  overrides: [
    {
      // The router deliberately exports a provider, a hook and a pure helper from
      // one file. Fast refresh is a dev-only concern and this file is stable.
      files: [
        'src/router.tsx',
        'src/store/StoreProvider.tsx',
        'src/store/AuthProvider.tsx',
        'src/components/Toast.tsx',
        'src/components/UpdateToast.tsx',
        'src/store/KeyProvider.tsx',
        'src/sync/SyncProvider.tsx',
      ],
      rules: { 'react-refresh/only-export-components': 'off' },
    },
    {
      /**
       * The ONE file allowed to use the network, so that sharing with another
       * device works. It may only reach SYNC_URL — the page's security policy
       * blocks every other address, and src/security/egress.test.ts fails if
       * this list of files grows or that address changes unnoticed.
       */
      files: ['src/sync/api.ts'],
      rules: { 'no-restricted-globals': 'off' },
    },
  ],
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/consistent-type-imports': 'error',
    'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    'no-restricted-globals': [
      'error',
      { name: 'fetch', message: 'No network requests: all data stays on the device.' },
    ],
    'no-restricted-properties': [
      'error',
      { object: 'window', property: 'fetch', message: 'No network requests.' },
      { object: 'navigator', property: 'sendBeacon', message: 'No telemetry.' },
    ],
    'no-restricted-syntax': [
      'error',
      {
        selector: "NewExpression[callee.name='XMLHttpRequest']",
        message: 'No network requests: all data stays on the device.',
      },
      {
        selector: "NewExpression[callee.name='WebSocket']",
        message: 'No network requests: all data stays on the device.',
      },
    ],
  },
}
