/**
 * @jest-environment node
 */

import { seedRefusal } from '../../../prisma/seed-guard';

const LOCAL = 'postgresql://dev@localhost:5432/mina';
const HOSTED = 'postgresql://owner:placeholder@db.example.com/app';

describe('seedRefusal', () => {
  it.each([
    LOCAL,
    'postgresql://dev@127.0.0.1:5432/mina',
    'postgresql://dev@[::1]:5432/mina',
  ])('allows a database on this machine: %s', url => {
    expect(seedRefusal({ DATABASE_URL: url })).toBeNull();
  });

  it('refuses a hosted database even when nothing says production', () => {
    const reason = seedRefusal({
      DATABASE_URL: HOSTED,
      NODE_ENV: 'development',
    });

    expect(reason).toContain('db.example.com');
    // The message is printed, so it must not carry the credentials.
    expect(reason).not.toContain('placeholder');
  });

  it('is not fooled by a hosted name that starts like a local one', () => {
    expect(
      seedRefusal({ DATABASE_URL: 'postgresql://o@localhost.example.com/db' })
    ).not.toBeNull();
  });

  it.each(['NODE_ENV', 'VERCEL_ENV'])(
    'refuses when %s is production, wherever the database is',
    name => {
      expect(
        seedRefusal({ DATABASE_URL: LOCAL, [name]: 'production' })
      ).not.toBeNull();
    }
  );

  it('refuses when there is no usable DATABASE_URL', () => {
    expect(seedRefusal({})).not.toBeNull();
    expect(seedRefusal({ DATABASE_URL: 'not a url' })).not.toBeNull();
  });
});
