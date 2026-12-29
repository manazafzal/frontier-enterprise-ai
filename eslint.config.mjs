export default [
  { ignores: ['fixtures/**', 'supporting-browser/fixtures/**', 'verification/**'] },
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-invalid-regexp': 'error',
      'no-empty': 'error',
    },
  },
];
