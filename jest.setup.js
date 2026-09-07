import '@testing-library/jest-dom';
import { TextEncoder, TextDecoder } from 'util';

// Force rate limiting onto its in-process fallback for the whole suite.
//
// Next loads `.env` for every NODE_ENV, so real Upstash credentials there point
// the tests at the live store: counters survive between runs behind a 15-minute
// window (making any assertion about limits flaky), and a test run consumes
// real quota and writes real keys.
//
// Deleting the variables here does not work — `src/lib/db.ts` calls
// `dotenv.config()` at import time, which repopulates them from `.env` after
// this file runs. Setting a flag does work, because dotenv never overwrites a
// key that already exists.
//
// The Redis path is covered in rate-limit.test.ts, which manipulates these
// variables directly rather than calling out to a network.
process.env.RATE_LIMIT_FORCE_MEMORY = '1';

// jsdom lacks these web/Node globals that some modules (e.g. jose) rely on.
if (typeof global.TextEncoder === 'undefined') {
  global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === 'undefined') {
  global.TextDecoder = TextDecoder;
}

// Provide a default fetch stub for jsdom (no network in tests). Individual
// tests can override global.fetch with their own jest.fn() as needed.
if (typeof global.fetch === 'undefined') {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true, data: [] }),
      text: () => Promise.resolve(''),
    })
  );
}

// Mock Next.js router
jest.mock('next/navigation', () => ({
  useRouter() {
    return {
      push: jest.fn(),
      replace: jest.fn(),
      prefetch: jest.fn(),
      back: jest.fn(),
      forward: jest.fn(),
      refresh: jest.fn(),
    };
  },
  useSearchParams() {
    return new URLSearchParams();
  },
  usePathname() {
    return '';
  },
}));

// Mock window.matchMedia. Guarded because this setup file also runs for suites
// using the `node` environment (server modules and API route handlers), where
// there is no window.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation(query => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(), // deprecated
      removeListener: jest.fn(), // deprecated
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
}
