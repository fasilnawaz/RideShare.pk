import { inject } from '@angular/core';
import { Routes, CanActivateFn, Router } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { roleGuard, passengerOnlyGuard, adminRoleGuard } from './core/guards/role.guard';
import { AuthService } from './core/services/auth.service';

export const roleRedirectGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return router.createUrlTree([auth.getDefaultRouteForUser()]);
};

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./features/dashboard/landing.component').then(m => m.LandingComponent),
    title: 'RideSharing – Home'
  },
  {
    path: 'auth',
    loadChildren: () =>
      import('./features/auth/auth.routes').then(m => m.AUTH_ROUTES)
  },
  {
    path: 'app/admin',
    canActivate: [authGuard, adminRoleGuard],
    data: { roles: ['Admin'] },
    loadComponent: () =>
      import('./features/admin/admin-shell.component').then(m => m.AdminShellComponent),
    loadChildren: () =>
      import('./features/admin/admin.routes').then(m => m.ADMIN_ROUTES)
  },
  {
    path: 'app',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./layout/app-shell.component').then(m => m.AppShellComponent),
    children: [
      { path: '', pathMatch: 'full', canActivate: [roleRedirectGuard], children: [] },
      { path: 'dashboard', canActivate: [roleRedirectGuard], children: [] },
      {
        path: 'driver-dashboard',
        redirectTo: '/driver/dashboard',
        pathMatch: 'full'
      },
      {
        path: 'find-ride',
        canActivate: [passengerOnlyGuard],
        loadComponent: () =>
          import('./features/rides/find-ride.component').then(m => m.FindRideComponent),
        title: 'Find a Ride'
      },
      {
        path: 'history',
        loadComponent: () =>
          import('./features/history/history.component').then(m => m.HistoryComponent),
        title: 'Ride & Payment History'
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/profile.component').then(m => m.ProfileComponent),
        title: 'My Profile'
      },
      {
        path: 'driver-profile',
        canActivate: [roleGuard],
        data: { roles: ['Driver', 'Admin'] },
        loadComponent: () =>
          import('./features/profile/driver-profile.component').then(m => m.DriverProfileComponent),
        title: 'Driver Profile'
      },
      {
        path: 'vehicles',
        loadComponent: () =>
          import('./features/vehicle/vehicle-list.component').then(m => m.VehicleListComponent),
        title: 'My Vehicles'
      },
      {
        path: 'vehicles/add',
        canActivate: [roleGuard],
        data: { roles: ['Driver', 'Admin'] },
        loadComponent: () =>
          import('./features/vehicle/vehicle-form.component').then(m => m.VehicleFormComponent),
        title: 'Add Vehicle'
      },
      {
        path: 'vehicles/edit/:id',
        canActivate: [roleGuard],
        data: { roles: ['Driver', 'Admin'] },
        loadComponent: () =>
          import('./features/vehicle/vehicle-form.component').then(m => m.VehicleFormComponent),
        title: 'Edit Vehicle'
      },
      {
        path: 'routes',
        loadComponent: () =>
          import('./features/routes/route-list.component').then(m => m.RouteListComponent),
        title: 'My Routes'
      },
      {
        path: 'routes/add',
        loadComponent: () =>
          import('./features/routes/route-form.component').then(m => m.RouteFormComponent),
        title: 'Add Route'
      },
      {
        path: 'routes/edit/:id',
        loadComponent: () =>
          import('./features/routes/route-form.component').then(m => m.RouteFormComponent),
        title: 'Edit Route'
      },
     {
  path: 'rides',
  loadComponent: () =>
    import('./features/rides/ride-list.component')
      .then(m => m.RideListComponent),
  title: 'Ride Requests'
},

{
  path: 'rides/find',
  redirectTo: 'find-ride',
  pathMatch: 'full'
},

{
  path: 'rides/lifecycle',
  redirectTo: 'history',
  pathMatch: 'full'
},

{
  path: 'rides/lifecycle/:id',
  loadComponent: () =>
    import('./features/rides/ride-detail.component')
      .then(m => m.RideDetailComponent),
  title: 'Ride Details'
},


{
  path: 'rides/request/:matchId',
  loadComponent: () =>
    import('./features/rides/ride-request-detail.component')
      .then(m => m.RideRequestDetailComponent),
  title: 'Ride Request Details'
},
{
  path: 'rides/:id',
  loadComponent: () =>
    import('./features/rides/ride-detail.component')
      .then(m => m.RideDetailComponent),
  title: 'Ride Details'
},

{
  path: 'rides/:id/matches',
  loadComponent: () =>
    import('./features/rides/match-results.component')
      .then(m => m.MatchResultsComponent),
  title: 'Match Results'
},
      {
        path: 'notifications/settings',
        loadComponent: () =>
          import('./features/notifications/notification-settings.component').then(m => m.NotificationSettingsComponent),
        title: 'Notification Settings'
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/notifications/notifications.component').then(m => m.NotificationsComponent),
        title: 'Notifications'
      },
      {
        path: 'gps',
        redirectTo: 'dashboard'
      },
      {
        path: 'chat',
        loadComponent: () =>
          import('./features/chat/chat-page.component').then(m => m.ChatComponent || m.ChatPageComponent),
        title: 'Chat'
      },
      {
        path: 'chat/:rideId',
        loadComponent: () =>
          import('./features/chat/chat-page.component').then(m => m.ChatComponent || m.ChatPageComponent),
        title: 'Conversation'
      },
      {
        path: 'wallet',
        redirectTo: () => '/app/history?tab=payments',
        pathMatch: 'full'
      },
      {
        path: 'driver/wallet',
        redirectTo: () => '/driver/wallet',
        pathMatch: 'full'
      },
      {
        path: 'driver/trip/new',
        canActivate: [roleGuard],
        data: { roles: ['Driver', 'Admin'] },
        loadComponent: () =>
          import('./features/driver/driver-trip-stepper.component').then(m => m.DriverTripStepperComponent),
        title: 'Declare Trip'
      },
      {
        path: 'payments',
        redirectTo: () => '/app/history?tab=payments',
        pathMatch: 'full'
      },
      {
        path: 'safety',
        loadComponent: () =>
          import('./features/safety/safety-page.component').then(m => m.SafetyPageComponent),
        title: 'Safety'
      },
      {
        path: 'verification',
        loadComponent: () =>
          import('./features/verification/verification-page.component').then(m => m.VerificationPageComponent),
        title: 'Verification'
      },
      {
        path: 'support/contact',
        loadComponent: () =>
          import('./features/support/contact-support.component').then(m => m.ContactSupportComponent),
        title: 'Contact Support'
      },
      {
        path: 'support',
        redirectTo: 'support/contact',
        pathMatch: 'full'
      },
      {
        path: 'faq',
        loadComponent: () =>
          import('./features/faq/faq.component').then(m => m.FaqComponent),
        title: 'Frequently Asked Questions'
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings.component').then(m => m.SettingsComponent),
        title: 'Settings'
      }
    ]
  },
  {
    path: 'driver',
    canActivate: [authGuard, roleGuard],
    data: { roles: ['Driver', 'Admin'] },
    loadComponent: () =>
      import('./layout/app-shell.component').then(m => m.AppShellComponent),
    children: [
      { path: '', redirectTo: 'requests', pathMatch: 'full' },
      {
        path: 'requests',
        loadComponent: () =>
          import('./features/driver/driver-requests.component').then(m => m.DriverRequestsComponent),
        title: 'Ride Requests – Driver'
      },
      {
        path: 'performance',
        loadComponent: () =>
          import('./features/driver/driver-performance.component').then(m => m.DriverPerformanceComponent),
        title: 'Driver Performance'
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/driver/driver-settings.component').then(m => m.DriverSettingsComponent),
        title: 'Driver Settings'
      },
      {
        path: 'my-rides',
        loadComponent: () =>
          import('./features/driver/driver-rides.component').then(m => m.DriverRidesComponent),
        title: 'My Rides'
      },
      {
        path: 'alerts',
        loadComponent: () =>
          import('./features/notifications/notifications.component').then(m => m.NotificationsComponent),
        title: 'Notifications'
      },
      {
        path: 'safety',
        loadComponent: () =>
          import('./features/safety/safety-page.component').then(m => m.SafetyPageComponent),
        title: 'Safety'
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/driver/driver-dashboard.component').then(m => m.DriverDashboardComponent),
        title: 'Driver Dashboard'
      },
      {
        path: 'trip/new',
        loadComponent: () =>
          import('./features/driver/driver-trip-stepper.component').then(m => m.DriverTripStepperComponent),
        title: 'Declare Trip'
      },
      {
        path: 'routes',
        redirectTo: '/app/routes',
        pathMatch: 'full'
      },
      {
        path: 'active-ride',
        loadComponent: () =>
          import('./features/driver/driver-active-ride.component').then(m => m.DriverActiveRideComponent),
        title: 'Live Active Ride'
      },
      {
        path: 'rides',
        loadComponent: () =>
          import('./features/driver/driver-rides.component').then(m => m.DriverRidesComponent),
        title: 'Driver Rides & Earnings'
      },
      {
        path: 'chat',
        loadComponent: () =>
          import('./features/driver/driver-chat.component').then(m => m.DriverChatComponent),
        title: 'Driver Messages'
      },
      {
        path: 'chat/:rideId',
        loadComponent: () =>
          import('./features/driver/driver-chat.component').then(m => m.DriverChatComponent),
        title: 'Driver Conversation'
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/driver-profile.component').then(m => m.DriverProfileComponent),
        title: 'Driver Profile'
      },
      {
        path: 'wallet',
        loadComponent: () =>
          import('./features/driver/driver-wallet.component').then(m => m.DriverWalletComponent),
        title: 'Driver Wallet & Recharge'
      },
      {
        path: 'support',
        loadComponent: () =>
          import('./features/support/contact-support.component').then(m => m.ContactSupportComponent),
        title: 'Driver Support'
      }
    ]
  },
  {
    path: 'admin',
    canActivate: [authGuard, adminRoleGuard],
    data: { roles: ['Admin'] },
    loadComponent: () =>
      import('./features/admin/admin-shell.component').then(m => m.AdminShellComponent),
    loadChildren: () =>
      import('./features/admin/admin.routes').then(m => m.ADMIN_ROUTES)
  },
  // Legacy redirects so old bookmarks still work
  { path: 'dashboard', redirectTo: 'app/dashboard' },
  { path: 'profile', redirectTo: 'app/profile' },
  { path: 'routes', redirectTo: 'app/routes' },
  { path: 'rides', redirectTo: 'app/rides' },
  { path: 'vehicles', redirectTo: 'app/vehicles' },
  { path: '**', redirectTo: '' }
];
