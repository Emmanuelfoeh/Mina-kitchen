import { adminNavItems } from '@/components/admin/admin-nav';
import { useLaunch } from '@/components/providers/launch-provider';
import { useCapabilities } from '@/hooks/use-capabilities';

/** The destinations to show this person, for the sidebar and the mobile bar. */
export function useAdminNav() {
  const { can, isLoading } = useCapabilities();
  const launch = useLaunch();

  return adminNavItems.filter(
    item =>
      (!item.launch || launch[item.launch]) &&
      // Shown while the role is still loading: a menu that pops items in a
      // moment after paint reads as broken.
      (isLoading || can(item.capability))
  );
}
