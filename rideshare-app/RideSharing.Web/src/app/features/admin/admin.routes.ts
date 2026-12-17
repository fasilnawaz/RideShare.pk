import { Routes } from '@angular/router';
import { adminModuleGuard, superAdminOnlyGuard } from '../../core/guards/admin-module.guard';

export const ADMIN_ROUTES: Routes = [
  { path: '', redirectTo: 'overview', pathMatch: 'full' },
  {
    path: 'overview',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-overview.component').then(m => m.AdminOverviewComponent),
    title: 'Overview – Admin'
  },
  {
    path: 'dashboard',
    redirectTo: 'overview',
    pathMatch: 'full'
  },
  {
    path: 'operations',
    redirectTo: 'live-monitor',
    pathMatch: 'full'
  },
  {
    path: 'live-monitor',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-operations.component').then(m => m.AdminOperationsComponent),
    title: 'Live monitor – Admin'
  },
  {
    path: 'passengers',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-passengers.component').then(m => m.AdminPassengersComponent),
    title: 'Passengers – Admin'
  },
  {
    path: 'passengers/:id',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-passenger-detail.component').then(m => m.AdminPassengerDetailComponent),
    title: 'Passenger details – Admin'
  },
  {
    path: 'drivers',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-drivers.component').then(m => m.AdminDriversComponent),
    title: 'Drivers – Admin'
  },
  {
    path: 'drivers/:id',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-driver-detail.component').then(m => m.AdminDriverDetailComponent),
    title: 'Driver details – Admin'
  },
  {
    path: 'applications',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-applications.component').then(m => m.AdminApplicationsComponent),
    title: 'Driver applications – Admin'
  },
  {
    path: 'verification',
    redirectTo: 'applications',
    pathMatch: 'full'
  },
  {
    path: 'rides',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-rides.component').then(m => m.AdminRidesComponent),
    title: 'Rides – Admin'
  },
  {
    path: 'rides/:id',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-ride-detail.component').then(m => m.AdminRideDetailComponent),
    title: 'Ride details – Admin'
  },
  {
    path: 'sos',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-sos.component').then(m => m.AdminSosComponent),
    title: 'SOS center – Admin'
  },
  {
    path: 'support',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-support.component').then(m => m.AdminSupportComponent),
    title: 'Support inbox – Admin'
  },
  {
    path: 'payments',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-payments.component').then(m => m.AdminPaymentsComponent),
    title: 'Payments and wallets – Admin'
  },
  {
    path: 'wallets',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-wallets.component').then(m => m.AdminWalletsComponent),
    title: 'Driver wallets & top-ups – Admin'
  },
  {
    path: 'reviews',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-reviews.component').then(m => m.AdminReviewsComponent),
    title: 'Reviews – Admin'
  },
  {
    path: 'reports',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-reports.component').then(m => m.AdminReportsComponent),
    title: 'Reports – Admin'
  },
  {
    path: 'insights',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-insights.component').then(m => m.AdminInsightsComponent),
    title: 'Insights – Admin'
  },
  {
    path: 'broadcast',
    canActivate: [adminModuleGuard],
    loadComponent: () => import('./admin-broadcast.component').then(m => m.AdminBroadcastComponent),
    title: 'Broadcast – Admin'
  },
  {
    path: 'settings',
    canActivate: [superAdminOnlyGuard],
    loadComponent: () => import('./admin-settings.component').then(m => m.AdminSettingsComponent),
    title: 'Settings – Admin'
  },
  {
    path: 'fare-settings',
    redirectTo: 'settings',
    pathMatch: 'full'
  },
  {
    path: 'team',
    canActivate: [superAdminOnlyGuard],
    loadComponent: () => import('./admin-team.component').then(m => m.AdminTeamComponent),
    title: 'Admins and audit log – Admin'
  },
  {
    path: 'audit-logs',
    redirectTo: 'team',
    pathMatch: 'full'
  }
];
