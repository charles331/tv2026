// ESLint flat config (ESLint 9). Replaces the legacy .eslintrc.cjs.
// Mirrors the previous ruleset: TS + React + React Hooks recommended, the
// project's custom rules, and prettier last to disable stylistic conflicts.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import prettier from 'eslint-config-prettier'
import globals from 'globals'

export default tseslint.config(
  {
    // Build output, native/vendored assets, and config files are not linted.
    ignores: [
      'node_modules/',
      'out/',
      'dist/',
      'release/',
      'resources/',
      'tizen-app/dist/',
      'webos-app/dist/',
      '**/*.config.*',
      'eslint.config.mjs'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } }
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', disallowTypeAnnotations: false }
      ],
      'no-console': 'off'
    }
  },
  {
    // Samsung Tizen 5.5 (2020 TU7xxx) runs Chromium 69 — enforce ES2017 syntax!
    // LG webOS shares the same constraint (old webOS Chromium): same rules.
    files: ['tizen-app/js/**/*.js', 'webos-app/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2017,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        webapis: 'readonly',
        tizen: 'readonly',
        webOS: 'readonly',
        TV2026Api: 'writable',
        TV2026Xtream: 'writable',
        TV2026Player: 'writable'
      }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }
      ],
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    // Lu aussi par les navigateurs trop anciens pour la page Zapp : ES5.
    files: ['src/phone/boot.js'],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',
      globals: { ...globals.browser }
    }
  },
  {
    files: ['tizen-app/build-wgt.mjs', 'webos-app/build-ipk.mjs', 'webos-app/webos-assembly.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }
      ]
    }
  },
  prettier
)
