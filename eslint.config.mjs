export default [
  { ignores: ['web/vendor/**', 'web/dist/**', 'native/**'] },
  {
    files: ['web/src/**/*.js', 'web/tests/**/*.cjs', 'tools/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script' },
    rules: {
      'no-unreachable': 'error',
      'no-dupe-args': 'error',
      'no-duplicate-case': 'error',
      'no-const-assign': 'error',
      'no-func-assign': 'error',
      'no-import-assign': 'error',
      'no-invalid-regexp': 'error',
      'no-unexpected-multiline': 'error',
    },
  },
  { files: ['**/*.mjs'], languageOptions: { sourceType: 'module' } },
];
