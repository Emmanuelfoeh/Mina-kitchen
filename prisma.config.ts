import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'npx tsx prisma/seed.ts',
  },
  datasource: {
    // `import 'dotenv/config'` above loads DATABASE_URL from .env; the fallback
    // is only a last resort for a bare local Postgres.
    url:
      process.env.DATABASE_URL ||
      'postgresql://postgres@localhost:5432/mina_kitchen?schema=public',
  },
});
