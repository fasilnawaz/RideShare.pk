import { inject } from '@angular/core';
import { CanActivateFn, Router, ActivatedRouteSnapshot } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const ROUTE_MODULE_MAP: Record<string, string> = {
  overview: 'live_operations',
  dashboard: 'live_operations',
  'live-monitor': 'live_operations',
  passengers: 'passengers',
  drivers: 'drivers',
  applications: 'drivers',
  rides: 'rides_dispatch',
  sos: 'sos_command',
  support: 'support_faq',
  payments: 'payments_commission',
  wallets: 'wallets_topups',
  reviews: 'reviews_reports',
  reports: 'reviews_reports',
  insights: 'insights',
  broadcast: 'broadcast',
  settings: 'system_settings',
  team: 'admin_team'
};

export const MODULE_ROUTE_MAP: Record<string, string> = {
  live_operations: '/app/admin/overview',
  passengers: '/app/admin/passengers',
  drivers: '/app/admin/drivers',
  rides_dispatch: '/app/admin/rides',
  sos_command: '/app/admin/sos',
  support_faq: '/app/admin/support',
  wallets_topups: '/app/admin/payments',
  payments_commission: '/app/admin/payments',
  reviews_reports: '/app/admin/reviews',
  insights: '/app/admin/insights',
  broadcast: '/app/admin/broadcast',
  system_settings: '/app/admin/settings'
};

const SUPPORT_AGENT_MODULES = ['support_faq', 'passengers', 'reviews_reports', 'live_operations'];

export const adminModuleGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const user = auth.currentUser();
  if (!user || !user.roles?.includes('Admin')) {
    return router.createUrlTree(['/auth/login']);
  }

  // SuperAdmin has full unrestricted access
  if (!user.adminLevel || user.adminLevel === 'SuperAdmin') {
    return true;
  }

  const path = (route.routeConfig?.path || '').split('/')[0];

  // Team, Audit Log, Settings are strictly SuperAdmin only
  if (path === 'team' || path === 'settings') {
    return findFirstPermittedRoute(user.adminLevel === 'SupportAgent' ? SUPPORT_AGENT_MODULES : user.allowedModules, router);
  }

  const requiredModule = ROUTE_MODULE_MAP[path];
  if (!requiredModule) {
    return true;
  }

  if (user.adminLevel === 'SupportAgent') {
    if (SUPPORT_AGENT_MODULES.includes(requiredModule)) {
      return true;
    }
    return router.createUrlTree(['/app/admin/support']);
  }

  const allowedModules = user.allowedModules || [];
  if (allowedModules.includes(requiredModule)) {
    return true;
  }

  return findFirstPermittedRoute(allowedModules, router);
};

export const superAdminOnlyGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const user = auth.currentUser();
  if (!user || !user.roles?.includes('Admin')) {
    return router.createUrlTree(['/auth/login']);
  }

  if (!user.adminLevel || user.adminLevel === 'SuperAdmin') {
    return true;
  }

  return findFirstPermittedRoute(user.allowedModules, router);
};

function findFirstPermittedRoute(allowedModules: string[] | undefined, router: Router) {
  if (allowedModules && allowedModules.length > 0) {
    for (const mod of allowedModules) {
      if (MODULE_ROUTE_MAP[mod]) {
        return router.createUrlTree([MODULE_ROUTE_MAP[mod]]);
      }
    }
  }
  return router.createUrlTree(['/auth/login']);
}
