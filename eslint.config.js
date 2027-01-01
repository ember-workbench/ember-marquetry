import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import ember from 'eslint-plugin-ember/recommended'
import emberTemplates from 'eslint-plugin-ember/configs/template-lint-migration'
import prettier from 'eslint-config-prettier'
import globals from 'globals'

const emberFiles = [
  'packages/ember/**',
  'packages/chat/**',
  'packages/formwright/**',
  'packages/inspector/**',
  'packages/joinery/**',
  'packages/test-support/**',
  'test-app/**',
  'docs-app/**',
]

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-jig/**',
      '**/declarations/**',
      '**/*.d.ts',
      'docs/**',
      // The set-up files of the examples. Their templates and tests (.gjs) are linted.
      'examples/**/*.{js,mjs,ts}',
      'test-app/config/**',
      'docs-app/config/**',
      'docs-app/tmp/**',
      'test-app/tmp/**',
      '**/*.cjs',
      // Build output of the copy CLI: copies of the Joinery package sources.
      'packages/cli/registry/**',
      // Written by scripts/workbench-footer/footer.mjs: the kit, and the header and the
      // footer of the guide and the demo.
      'scripts/workbench-footer/**',
      'scripts/release-kit/**',
      '*-app/app/components/workbench-footer.gts',
      '*-app/app/components/workbench-header.gts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests and build tooling are not in the publishable projects, so they use the tools project.
    files: [
      '*.config.ts',
      'eslint.config.js',
      'packages/*/tsup.config.ts',
      'packages/*/tests/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.tools.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // The Ember packages: `.gts` needs the Ember parser. These rules do not use type information.
  ...[ember.configs.base, ember.configs.gts].map(config => ({ ...config, files: emberFiles })),
  {
    files: emberFiles.map(glob => `${glob}/*.{ts,gts}`),
    languageOptions: {
      parser: ember.parser,
      parserOptions: { projectService: false, project: null },
      globals: globals.browser,
    },
  },
  {
    // The templates of the example apps.
    ...ember.configs.gjs,
    files: ['examples/**/*.gjs'],
    languageOptions: {
      parser: ember.parser,
      parserOptions: { projectService: false, project: null },
      globals: globals.browser,
    },
  },
  // The rules of ember-template-lint, as rules of eslint-plugin-ember.
  ...emberTemplates.map(config => ({ ...config, files: ['**/*.{gjs,gts}'] })),
  {
    // An argument that holds a component has the name of a component: `<Render @Confirm={{X}}>`.
    files: ['**/*.{gjs,gts}'],
    rules: { 'ember/template-no-capital-arguments': 'off' },
  },
  {
    // These packages have no stylesheet, so an app imports no CSS for them. The tests and the
    // stories give their component a box of a fixed size, for that file only.
    files: [
      'packages/{chat,inspector}/src/components/*.gts',
      'test-app/tests/{integration,stories}/**/*.gts',
    ],
    rules: { 'ember/template-no-inline-styles': 'off' },
  },
  {
    // The Video and the AudioPlayer of A2UI have no property for a captions file, so there is no
    // source for a <track>.
    files: ['packages/joinery/src/add-ons/a2ui/content.gts'],
    rules: { 'ember/template-require-media-caption': 'off' },
  },
  {
    // The scripts are plain Node modules. No TypeScript project has them.
    files: ['scripts/**/*.mjs', 'packages/cli/**/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: globals.node,
    },
  },
  {
    // Node tests that drive a browser: the functions for `page.evaluate` run in the page.
    files: ['packages/*/tests-browser/**/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: emberFiles.map(glob => `${glob}/*.mjs`),
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: globals.node,
    },
  },
  prettier,
)
