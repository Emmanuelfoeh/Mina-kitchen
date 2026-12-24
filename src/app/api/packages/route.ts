import { sendData } from '@/lib/api-response';
import { listPackages } from '@/lib/package-view';
import { withVendor } from '@/lib/request-context';
import type { Package } from '@/types';

export const GET = withVendor({}, async (_request, { db }) =>
  sendData<Package[]>(await listPackages(db))
);
