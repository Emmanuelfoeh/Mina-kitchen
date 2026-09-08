import { Metadata } from 'next';
import { generateVendorMetadata } from '@/lib/vendor-metadata';
import { VendorDashboardFeatures } from '@/components/vendor';

export async function generateMetadata(): Promise<Metadata> {
  return generateVendorMetadata(
    'Dashboard - Vendor Features',
    'Manage your restaurant with vendor-specific features'
  );
}

export default function AdminDashboard() {
  return (
    <div className="container mx-auto px-4 py-6">
      <VendorDashboardFeatures />
    </div>
  );
}
