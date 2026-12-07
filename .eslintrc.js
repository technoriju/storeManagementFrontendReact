module.exports = {
  root: true,
  extends: '@react-native',
  env: {
    es2020: true, // globalThis
  },
  // Build output (vite/workbox), not source
  ignorePatterns: ['dist/'],
  rules: {
    '@react-native/no-deep-imports': 'error',
    // React's recommended level. The RN preset makes it an error; the remaining
    // cases are mount-only effects calling plain load functions, where adding the
    // function as a dependency would re-run the effect every render. Fix each with
    // useCallback when that screen is next touched.
    'react-hooks/exhaustive-deps': 'warn',
  },
  overrides: [
    {
      files: ['*.ts', '*.tsx'],
      rules: {
        // Same options as @react-native/eslint-config, plus ignoreRestSiblings
        // (the preset's JS rule already uses it): `const { id, ...rest } = x`
        // deliberately drops fields.
        '@typescript-eslint/no-unused-vars': [
          'error',
          {
            argsIgnorePattern: '^_',
            destructuredArrayIgnorePattern: '^_',
            ignoreRestSiblings: true,
          },
        ],
      },
    },
  ],
};
