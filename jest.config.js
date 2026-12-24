const nextJest = require('next/jest'); // eslint-disable-line @typescript-eslint/no-require-imports

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files
  dir: './',
});

// Packages published as ESM only, which Jest has to transform rather than skip
// with the rest of node_modules. `jose` is used by the auth layer, and route
// tests sign and verify real tokens instead of mocking it.
const ESM_PACKAGES = ['geist', 'jose'];

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testEnvironment: 'jsdom',
  // Map the "@/" path alias for runtime module resolution in tests.
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // Only real test files. The previous '**/__tests__/**/*' also matched
  // fixtures and helpers living beside tests, which Jest then failed for
  // containing no tests.
  testMatch: ['**/*.(test|spec).(ts|tsx|js)'],
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/*.stories.{js,jsx,ts,tsx}',
    '!src/test/**',
  ],
  testPathIgnorePatterns: [
    '<rootDir>/.next/',
    '<rootDir>/node_modules/',
    // Playwright's, run by `pnpm test:e2e`.
    '<rootDir>/e2e/',
  ],
};

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
module.exports = async () => {
  const config = await createJestConfig(customJestConfig)();

  // next/jest hardcodes its own transformIgnorePatterns (allowing only the
  // packages Next itself transpiles through the pnpm store), and appends ours
  // rather than replacing them — and any pattern matching is enough to skip
  // transformation. Replace the list outright so ESM_PACKAGES gets through.
  config.transformIgnorePatterns = [
    `/node_modules/\\.pnpm/(?!(${ESM_PACKAGES.join('|')})@)`,
    `/node_modules/(?!\\.pnpm)(?!(${ESM_PACKAGES.join('|')})/)`,
    '^.+\\.module\\.(css|sass|scss)$',
  ];

  return config;
};
