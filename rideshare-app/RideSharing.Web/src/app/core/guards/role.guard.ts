import { inject } from '@angular/core';
import { CanActivateFn, Router, ActivatedRouteSnapshot } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const roleGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const requiredRoles = route.data['roles'] as string[] | undefined;

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/auth']);
  }

  if (!requiredRoles || requiredRoles.length === 0) {
    return true;
  }

  const hasRole = requiredRoles.some(role => auth.hasRole(role));
  if (hasRole) {
    return true;
  }

  return router.createUrlTree([auth.getDefaultRouteForUser()]);
};

export const passengerOnlyGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/auth']);
  }

  if (auth.hasRole('Admin') && !auth.hasRole('Passenger')) {
    return router.createUrlTree(['/app/admin']);
  }

  if (auth.hasRole('Driver') && !auth.hasRole('Admin')) {
    return router.createUrlTree(['/driver/requests']);
  }

  return true;
};

export const adminRoleGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/auth']);
  }

  if (auth.hasRole('Admin')) {
    return true;
  }

  return router.createUrlTree(['/app/dashboard']);
};

