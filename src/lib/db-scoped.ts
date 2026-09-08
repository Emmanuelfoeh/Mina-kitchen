import { Prisma } from '@prisma/client';

import { db } from '@/lib/db';

/**
 * A Prisma client permanently bound to one vendor.
 *
 * Until now every query added `where: { vendorId }` by hand. That is a rule
 * enforced by discipline, and discipline has already failed once here: the
 * menu-item detail page queried across all vendors with no filter, so one
 * store could render another store's dish. It was caught. The next omission
 * might not be.
 *
 * This inverts the default. `forVendor(id)` returns a client on which every
 * operation against a vendor-owned model is scoped automatically — reads
 * filtered, writes filtered, creates stamped. Forgetting is no longer possible,
 * because there is nothing to forget. A genuinely cross-vendor query now has to
 * reach for the unscoped `db` explicitly, which makes it visible in review.
 *
 * Three limits worth knowing, none of them silent:
 *
 *  - **Nested relation filters are not rewritten.** Only the top-level `where`
 *    and `data` are touched. In practice a relation reached from a scoped root
 *    is already constrained by the foreign-key graph (a category's items belong
 *    to the category, which belongs to this vendor), so this is safe — but a
 *    nested `where` you write yourself is yours to get right.
 *  - **Raw SQL is passed through untouched.** `$queryRaw` has no model, so the
 *    extension cannot scope it. Raw queries must carry their own predicate.
 *  - **`Vendor` itself is scoped by `id`**, so a vendor can read and update its
 *    own record and no other. Creating a vendor through a scoped client is a
 *    category error and throws.
 */

/** Raised when a caller tries to escape, or contradict, the bound scope. */
export class VendorScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VendorScopeError';
  }
}

const LOGICAL_OPERATORS = new Set(['AND', 'OR', 'NOT']);

/**
 * Which models carry a `vendorId`, and what each model's field names are —
 * both read from the generated schema rather than maintained by hand, so
 * adding a vendor-scoped model to `schema.prisma` is enough to scope it.
 */
const SCOPED_MODELS = new Set<string>();
const FIELD_NAMES = new Map<string, Set<string>>();

for (const model of Prisma.dmmf.datamodel.models) {
  FIELD_NAMES.set(model.name, new Set(model.fields.map(field => field.name)));
  if (
    model.fields.some(
      field => field.name === 'vendorId' && field.kind === 'scalar'
    )
  ) {
    SCOPED_MODELS.add(model.name);
  }
}

const FIND_UNIQUE_OPS = new Set(['findUnique', 'findUniqueOrThrow']);

/** Operations whose top-level `where` selects the rows they act on. */
const WHERE_OPS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

/** Operations that insert rows, and so must stamp the vendor on. */
const CREATE_OPS = new Set(['create', 'createMany', 'createManyAndReturn']);

/** Anything that alters or removes an existing row. */
const MUTATING_OPS = new Set([
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

type Args = Record<string, unknown>;

/**
 * What Prisma hands `$allOperations`. Spelled out rather than imported: the
 * generated union of every operation's argument type is what makes `$extends`
 * inference collapse, and this hook only ever touches `where` and `data`.
 */
interface OperationParams {
  model?: string;
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<unknown>;
}

function isPlainObject(value: unknown): value is Args {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

/**
 * Expand a compound-unique shorthand into its component fields.
 *
 * `findUnique` accepts `{ vendorId_slug: { vendorId, slug } }`, but `findFirst`
 * — which is what a scoped `findUnique` becomes — does not. A key that is not a
 * field of the model, is not a logical operator, and holds an object can only
 * be that shorthand, so its members are lifted into the where directly.
 */
function flattenCompoundUnique(model: string, where: Args): Args {
  const fields = FIELD_NAMES.get(model);
  const flattened: Args = {};

  for (const [key, value] of Object.entries(where)) {
    const isCompoundKey =
      !fields?.has(key) && !LOGICAL_OPERATORS.has(key) && isPlainObject(value);

    if (isCompoundKey) Object.assign(flattened, value);
    else flattened[key] = value;
  }

  return flattened;
}

/**
 * Pin `field` to `vendorId`, refusing rather than overriding when the caller
 * asked for a different one. Silently rewriting it would hide the bug; the
 * caller believes they are querying another vendor and gets this one's rows.
 */
function pinScope(
  where: Args | undefined,
  field: string,
  vendorId: string,
  model: string,
  operation: string
): Args {
  const existing = where?.[field];

  if (existing !== undefined && existing !== vendorId) {
    throw new VendorScopeError(
      `${model}.${operation} was given ${field}=${JSON.stringify(existing)} on ` +
        `a client scoped to ${vendorId}. Use the unscoped \`db\` if the query ` +
        `is genuinely cross-vendor.`
    );
  }

  return { ...where, [field]: vendorId };
}

/**
 * Small cache so the hot path does not rebuild the extension proxy on every
 * request. The closure captures nothing but the id, so a cached client is
 * exactly as safe as a fresh one. The cap keeps a platform with a long tail of
 * vendors from growing this without bound; it is a cache, not a registry.
 */
const MAX_CACHED_CLIENTS = 256;
const clientCache = new Map<string, ScopedDb>();

/**
 * Bind a Prisma client to one vendor for the life of a request.
 *
 * ```ts
 * const tx = forVendor(vendor.id);
 * const items = await tx.menuItem.findMany();   // already scoped
 * await tx.menuItem.create({ data });           // vendorId stamped on
 * ```
 */
export function forVendor(vendorId: string): ScopedDb {
  if (!vendorId) {
    throw new VendorScopeError('forVendor() requires a vendor id');
  }

  const cached = clientCache.get(vendorId);
  if (cached) return cached;

  const client = buildScopedClient(vendorId);

  if (clientCache.size >= MAX_CACHED_CLIENTS) clientCache.clear();
  clientCache.set(vendorId, client);

  return client;
}

/**
 * The extension is declared with an untyped `$allOperations`, which is enough
 * to make Prisma's inference for `$extends` give up and hand back delegates
 * typed `unknown`. The runtime object is a full client, so it is asserted back
 * to `typeof db`: callers get the real model types, and the only thing the
 * assertion hides is that `tx.vendor.create()` throws instead of failing to
 * compile — which the doc comment above states.
 */
function buildScopedClient(vendorId: string): ScopedDb {
  return db.$extends({
    name: 'vendor-scope',
    query: {
      $allModels: {
        async $allOperations({
          model,
          operation,
          args,
          query,
        }: OperationParams): Promise<unknown> {
          // No model means a raw or client-level operation. Nothing to scope.
          if (!model) return query(args);

          const isVendorModel = model === 'Vendor';
          if (!isVendorModel && !SCOPED_MODELS.has(model)) {
            return query(args);
          }

          // The audit log is append-only by design — it exists to outlive the
          // records it describes, and a log that can be edited proves nothing.
          if (model === 'AuditLog' && MUTATING_OPS.has(operation)) {
            throw new VendorScopeError(
              `AuditLog is append-only; ${operation} is not permitted.`
            );
          }

          if (isVendorModel && CREATE_OPS.has(operation)) {
            throw new VendorScopeError(
              'A vendor cannot be created through a vendor-scoped client. ' +
                'Use the unscoped `db` in a platform-admin handler.'
            );
          }

          const scopeField = isVendorModel ? 'id' : 'vendorId';
          const next: Args = { ...(args as Args) };

          if (FIND_UNIQUE_OPS.has(operation)) {
            // `findUnique` only accepts unique fields in its where, so it
            // cannot take an extra `vendorId` predicate. Downgrade it to the
            // equivalent `findFirst`, which can. The lookup stays exact: the
            // unique fields are still all present.
            const where = flattenCompoundUnique(
              model,
              (next.where as Args) ?? {}
            );
            next.where = pinScope(
              where,
              scopeField,
              vendorId,
              model,
              operation
            );
            const downgraded =
              operation === 'findUnique' ? 'findFirst' : 'findFirstOrThrow';
            // Re-dispatched on the unscoped client on purpose: the scope is
            // already pinned into `next.where` above, and going back through
            // the extension would only re-derive the same predicate — while
            // making this function reference the client it is defining.
            const delegate = (
              db as unknown as Record<
                string,
                Record<string, (a: unknown) => Promise<unknown>>
              >
            )[lowerFirst(model)];
            return delegate[downgraded](next);
          }

          if (WHERE_OPS.has(operation)) {
            // `update`, `delete` and `upsert` keep any compound-unique
            // shorthand intact — flattening it would strip the unique field
            // Prisma requires. Extended where-unique lets the scope predicate
            // sit beside it.
            next.where = pinScope(
              next.where as Args | undefined,
              scopeField,
              vendorId,
              model,
              operation
            );
          }

          if (operation === 'upsert' && isPlainObject(next.create)) {
            next.create = stampCreate(
              next.create,
              scopeField,
              vendorId,
              model,
              operation
            );
          }

          if (CREATE_OPS.has(operation)) {
            const data = next.data;
            if (Array.isArray(data)) {
              next.data = data.map(row =>
                stampCreate(row as Args, scopeField, vendorId, model, operation)
              );
            } else if (isPlainObject(data)) {
              next.data = stampCreate(
                data,
                scopeField,
                vendorId,
                model,
                operation
              );
            }
          }

          return query(next);
        },
      },
    },
  }) as unknown as ScopedDb;
}

/**
 * Stamp the vendor onto a row being created.
 *
 * A `vendor: { connect: ... }` in the same payload is rejected rather than
 * merged: Prisma refuses the scalar and the relation together, and the connect
 * could name a different vendor — exactly what the scope exists to prevent.
 */
function stampCreate(
  data: Args,
  scopeField: string,
  vendorId: string,
  model: string,
  operation: string
): Args {
  if ('vendor' in data) {
    throw new VendorScopeError(
      `${model}.${operation} passed a \`vendor\` relation on a scoped client. ` +
        'Omit it — the scope sets the vendor.'
    );
  }

  return pinScope(data, scopeField, vendorId, model, operation);
}

function lowerFirst(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

/** A Prisma client with every vendor-owned model bound to one vendor. */
export type ScopedDb = typeof db;
