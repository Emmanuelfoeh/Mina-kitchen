import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

type PrismaClientType = InstanceType<typeof PrismaClient>;

// Money columns are Decimal. By default a Prisma.Decimal serializes to a JSON
// *string*; the API contract (and the frontend) expect JSON *numbers*. Make
// Decimal serialize as a number so every NextResponse.json(...) that returns a
// price/total stays numeric. Decimal(10,2) values fit exactly in a JS number.
const decimalProto = Prisma?.Decimal?.prototype as unknown as
  | { toJSON?: () => number; __toJSONPatched?: boolean; toNumber: () => number }
  | undefined;
if (decimalProto && !decimalProto.__toJSONPatched) {
  decimalProto.toJSON = function toJSON(this: { toNumber: () => number }) {
    return this.toNumber();
  };
  decimalProto.__toJSONPatched = true;
}

// Environment variables are deliberately NOT loaded here.
//
// Next loads .env files itself for every runtime, and the standalone scripts
// that import this module (`prisma/seed.ts`, `scripts/*`) load dotenv at their
// own entry point. Calling `dotenv.config()` at import time meant any process
// touching the database client silently re-read .env into its environment —
// which, among other things, repopulated credentials that a test had
// deliberately cleared, so the suite talked to real infrastructure.

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClientType | undefined;
  prismaPool: Pool | undefined;
};

let db: PrismaClientType;

if (globalForPrisma.prisma) {
  db = globalForPrisma.prisma;
} else {
  // Create PostgreSQL connection pool
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });

  // Create Prisma adapter
  const adapter = new PrismaPg(pool);

  db = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  if (process.env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = db;
    globalForPrisma.prismaPool = pool;
  }
}

/**
 * Release the client and the underlying connection pool.
 *
 * Only for short-lived processes that must exit cleanly — test runs and
 * one-off scripts. `$disconnect()` alone leaves the pg pool's sockets open,
 * which holds the process alive. Never call this from a request handler.
 */
export async function closeDb(): Promise<void> {
  await db.$disconnect();
  await globalForPrisma.prismaPool?.end();
  globalForPrisma.prismaPool = undefined;
}

export { db };
