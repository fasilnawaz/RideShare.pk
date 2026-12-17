import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { SosAudioService } from '../../core/services/sos-audio.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

interface NavItem {
  path: string;
  label: string;
  icon: string;
  moduleKey?: string;
  badgeKey?: 'sos' | 'support' | 'applications' | 'topups';
}

@Component({
  selector: 'app-admin-shell',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive, RouterOutlet, RsIconComponent],
  template: `
    <div class="admin-layout">
      <!-- Top Bar -->
      <header class="admin-topbar">
        <div class="topbar-left">
          <button type="button" class="mobile-toggle" (click)="drawerOpen.set(!drawerOpen())" aria-label="Toggle navigation">
            <app-rs-icon name="menu" [size]="20" color="#0f172a"></app-rs-icon>
          </button>
          <a routerLink="/app/admin/overview" class="admin-brand">
            <img src="assets/logo.png" alt="RideShare.pk" style="width:30px;height:30px;border-radius:8px;object-fit:contain;display:block;flex-shrink:0;" />
            <div class="brand-text">
              <span class="brand-title">RideShare.pk</span>
              <span class="brand-badge">Admin control</span>
            </div>
          </a>
        </div>

        <!-- Global Search (name, phone, email, ride id) -->
        <div class="topbar-search desk-only">
          <app-rs-icon name="search" [size]="16" color="#64748b"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="globalQuery"
            (ngModelChange)="onGlobalSearch($event)"
            placeholder="Search name, phone, email, or ride id..."
            class="global-search-input"
          />
          @if (globalQuery) {
            <button type="button" class="search-clear" (click)="clearSearch()" aria-label="Clear search">
              <app-rs-icon name="x" [size]="14" color="#64748b"></app-rs-icon>
            </button>
          }
          @if (searchOpen() && globalResults()) {
            <div class="search-popover">
              @if (globalResults()!.passengers.length === 0 && globalResults()!.drivers.length === 0 && globalResults()!.rides.length === 0) {
                <div class="sp-empty">No matching passengers, drivers, or rides.</div>
              } @else {
                @if (globalResults()!.passengers.length > 0) {
                  <div class="sp-group">Passengers</div>
                  @for (p of globalResults()!.passengers; track p.id) {
                    <a [routerLink]="['/app/admin/passengers', p.id]" (click)="clearSearch()" class="sp-item">
                      <span>{{ p.fullName }}</span>
                      <small>{{ p.phoneNumber || p.email }}</small>
                    </a>
                  }
                }
                @if (globalResults()!.drivers.length > 0) {
                  <div class="sp-group">Drivers</div>
                  @for (d of globalResults()!.drivers; track d.id) {
                    <a [routerLink]="['/app/admin/drivers', d.id]" (click)="clearSearch()" class="sp-item">
                      <span>{{ d.fullName }}</span>
                      <small>{{ d.phoneNumber || d.email }}</small>
                    </a>
                  }
                }
                @if (globalResults()!.rides.length > 0) {
                  <div class="sp-group">Rides</div>
                  @for (r of globalResults()!.rides; track r.id) {
                    <a [routerLink]="['/app/admin/rides', r.id]" (click)="clearSearch()" class="sp-item">
                      <span>{{ r.source }} → {{ r.destination }}</span>
                      <small>{{ r.status }} · {{ r.id.slice(0, 8) }}</small>
                    </a>
                  }
                }
              }
            </div>
          }
        </div>

        <div class="topbar-right">
          <div class="live-pill" [class.connected]="hubConnected()" [title]="hubConnected() ? 'Real-time sync active' : 'Connecting...'">
            <span class="live-dot"></span>
            <span class="live-text">{{ hubConnected() ? 'Live' : 'Sync...' }}</span>
          </div>

          <a routerLink="/app/admin/sos" class="sos-pill" [class.has-alerts]="openSosCount() > 0" title="Emergency alerts">
            <app-rs-icon name="shield" [size]="15" color="#ffffff"></app-rs-icon>
            <span>SOS ({{ openSosCount() }})</span>
            @if (openSosCount() > 0) {
              <span class="pulse-beacon"></span>
            }
          </a>

          <a routerLink="/app/admin/support" class="btn-bell" title="Notifications & alerts">
            <app-rs-icon name="bell" [size]="18" color="#475569"></app-rs-icon>
            @if (openSosCount() > 0 || pendingTopUpsCount() > 0 || openSupportCount() > 0) {
              <span class="bell-dot"></span>
            }
          </a>

          <div class="admin-user-pill desk-only">
            <div class="avatar-circle">
              <app-rs-icon name="user" [size]="16" color="#12b76a"></app-rs-icon>
            </div>
            <span class="admin-name">{{ adminName() }}</span>
          </div>
        </div>
      </header>

      <div class="admin-body">
        <!-- Desktop Sidebar & Mobile Slide-Out Drawer -->
        <aside class="admin-sidebar" [class.drawer-open]="drawerOpen()">
          <div class="sidebar-header mob-only">
            <div class="drawer-brand-block">
              <img src="assets/logo.png" alt="RideShare.pk" style="width:28px;height:28px;border-radius:7px;object-fit:contain;display:block;flex-shrink:0;" />
              <div class="drawer-brand-text">
                <span class="drawer-brand-name">RideShare.pk</span>
                <span class="drawer-brand-sub">Admin Control</span>
              </div>
            </div>
            <button type="button" class="drawer-close" (click)="drawerOpen.set(false)" aria-label="Close menu">
              <app-rs-icon name="x" [size]="20" color="#475569"></app-rs-icon>
            </button>
          </div>

          <nav class="sidebar-nav">
            @for (item of visibleNavItems(); track item.path) {
              <a
                [routerLink]="item.path"
                routerLinkActive="active"
                [routerLinkActiveOptions]="{ exact: item.path === '/app/admin/overview' }"
                class="nav-link"
                (click)="drawerOpen.set(false)"
              >
                <app-rs-icon [name]="item.icon" [size]="20" class="nav-icon"></app-rs-icon>
                <span class="nav-label">{{ item.label }}</span>
                @if (item.badgeKey === 'sos' && openSosCount() > 0) {
                  <span class="alert-count-pill">{{ openSosCount() }}</span>
                }
                @if (item.badgeKey === 'support' && openSupportCount() > 0) {
                  <span class="amber-count-pill">{{ openSupportCount() }}</span>
                }
                @if (item.badgeKey === 'applications' && pendingApplicationsCount() > 0) {
                  <span class="amber-count-pill">{{ pendingApplicationsCount() }}</span>
                }
                @if (item.badgeKey === 'topups' && pendingTopUpsCount() > 0) {
                  <span class="amber-count-pill">{{ pendingTopUpsCount() }}</span>
                }
              </a>
            }
          </nav>

          <div class="sidebar-footer">
            <button type="button" class="logout-btn" (click)="confirmLogout()">
              <app-rs-icon name="logout" [size]="18" color="#ef4444"></app-rs-icon>
              <span>Log out</span>
            </button>
          </div>
        </aside>

        <!-- Main Content Area -->
        <main class="admin-main">
          <router-outlet></router-outlet>
        </main>
      </div>

      <!-- Scrim for mobile drawer -->
      @if (drawerOpen()) {
        <div class="drawer-scrim mob-only" (click)="drawerOpen.set(false)"></div>
      }

      <!-- Logout Confirmation Modal -->
      @if (logoutModalOpen()) {
        <div class="modal-scrim" (click)="logoutModalOpen.set(false)">
          <div class="logout-modal" (click)="$event.stopPropagation()">
            <div class="logout-modal-header">
              <div class="logout-icon-circle">
                <app-rs-icon name="logout" [size]="20" color="#dc2626"></app-rs-icon>
              </div>
              <div>
                <h3 class="logout-title">Log out of Admin Control</h3>
                <p class="logout-sub">Log out of the admin panel?</p>
              </div>
            </div>
            <div class="logout-actions">
              <button type="button" class="btn-cancel-logout" (click)="logoutModalOpen.set(false)">Cancel</button>
              <button type="button" class="btn-confirm-logout" (click)="performLogout()">Log out</button>
            </div>
          </div>
        </div>
      }

      <!-- Emergency SOS Audible & Visual Alarm Modal -->
      @if (activeEmergency(); as alert) {
        <div class="sos-alarm-scrim">
          <div class="sos-alarm-modal">
            <div class="alarm-header">
              <div class="alarm-badge">
                <span class="flashing-dot"></span>
                <span>EMERGENCY SOS ALERT</span>
              </div>
              @if (isAlarmSounding()) {
                <button type="button" class="mute-btn" (click)="muteAlarm()">
                  <app-rs-icon name="bell" [size]="16"></app-rs-icon>
                  <span>Mute alarm</span>
                </button>
              } @else {
                <button type="button" class="mute-btn" (click)="enableAlarmSound()">
                  <app-rs-icon name="bell" [size]="16"></app-rs-icon>
                  <span>Enable alarm sound</span>
                </button>
              }
            </div>

            <div class="alarm-content">
              <h2>Emergency triggered by {{ alert.userName || 'User' }} ({{ alert.userRole || 'Passenger' }})</h2>
              <p class="alarm-meta">
                Phone: <a [href]="'tel:' + alert.userPhone" class="phone-link">{{ alert.userPhone }}</a>
                @if (alert.vehiclePlate) {
                  · Vehicle: <strong>{{ alert.vehiclePlate }}</strong>
                }
              </p>
              @if (alert.routeDescription) {
                <div class="alarm-route">
                  <app-rs-icon name="route" [size]="16" color="#12b76a"></app-rs-icon>
                  <span>{{ alert.routeDescription }}</span>
                </div>
              }
              <div class="alarm-coords">
                GPS: {{ alert.latitude }}, {{ alert.longitude }}
              </div>
            </div>

            <div class="alarm-actions">
              <button type="button" class="btn-acknowledge" (click)="acknowledgeSos(alert.id)">
                Acknowledge
              </button>
              <a [routerLink]="['/app/admin/sos']" (click)="dismissAlarmModal()" class="btn-view-map">
                View incident map
              </a>
              <button type="button" class="btn-dismiss" (click)="dismissAlarmModal()">
                Dismiss window
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .admin-layout {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
      background: #f8fafc;
      font-family: inherit;
    }

    .admin-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 56px;
      padding: 0 16px;
      background: rgba(255, 255, 255, 0.98);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid rgba(15, 23, 42, 0.08);
      position: sticky;
      top: 0;
      z-index: 1000;
      width: 100%;
      box-sizing: border-box;
      overflow-x: hidden;
    }

    .topbar-left {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-shrink: 0;
    }

    .mobile-toggle {
      display: none;
      width: 44px;
      height: 44px;
      min-width: 44px;
      min-height: 44px;
      border-radius: 50%;
      border: 1px solid rgba(15, 23, 42, 0.12);
      background: #ffffff;
      color: #0f172a;
      cursor: pointer;
      padding: 0;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
      transition: all 0.15s ease;
    }

    .mobile-toggle:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }

    .admin-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
      flex-shrink: 0;
    }

    .brand-text {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }

    .brand-title {
      font-weight: 800;
      font-size: 0.98rem;
      color: #0f172a;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }

    .brand-badge {
      font-size: 0.62rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #12b76a;
      font-weight: 800;
      white-space: nowrap;
    }

    .topbar-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .live-pill {
      white-space: nowrap;
      height: 34px;
      padding: 0 10px;
      font-size: 12px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #64748b;
      border: 1px solid rgba(15, 23, 42, 0.08);
      box-sizing: border-box;
      flex-shrink: 0;
    }

    .live-pill.connected {
      background: #ecfdf3;
      color: #027a48;
      border-color: #a6f4c5;
    }

    .live-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #94a3b8;
      flex-shrink: 0;
    }

    .live-pill.connected .live-dot {
      background: #12b76a;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.25);
      animation: pulseDot 2s infinite;
    }

    @keyframes pulseDot {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.3); opacity: 0.7; }
    }

    .sos-pill {
      white-space: nowrap;
      height: 44px;
      min-height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ef4444;
      color: #ffffff;
      border: none;
      text-decoration: none;
      line-height: normal;
      box-sizing: border-box;
      flex-shrink: 0;
      transition: all 0.15s ease;
    }

    .sos-pill.has-alerts {
      animation: pulseAlert 2s infinite;
    }

    @keyframes pulseAlert {
      0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.4); }
      50% { box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
    }

    .pulse-beacon {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #ffffff;
      animation: ping 1.2s infinite;
      flex-shrink: 0;
    }

    .btn-bell {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.12);
      border-radius: 50%;
      width: 38px;
      height: 38px;
      min-width: 38px;
      min-height: 38px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      cursor: pointer;
      flex-shrink: 0;
    }

    .bell-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #ef4444;
      position: absolute;
      top: 6px;
      right: 6px;
    }

    .app-switch-btn {
      display: inline-flex;
      align-items: center;
      padding: 0 14px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      color: #334155;
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: none;
      height: 36px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .app-switch-btn:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    .admin-user-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px 3px 4px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 9999px;
      height: 36px;
      box-sizing: border-box;
      flex-shrink: 0;
    }

    .avatar-circle {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #e7f8ef;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .admin-name {
      font-size: 0.8rem;
      font-weight: 600;
      color: #1e293b;
      white-space: nowrap;
    }

    .admin-body {
      display: flex;
      flex: 1;
    }

    .admin-sidebar {
      width: 260px;
      background: #ffffff;
      border-right: 1px solid #e2e8f0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: sticky;
      top: 56px;
      height: calc(100vh - 56px);
      padding: 16px 14px;
      flex-shrink: 0;
      box-sizing: border-box;
      overflow-y: auto;
    }

    .sidebar-nav {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
    }

    .nav-link {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 12px;
      color: #475569;
      text-decoration: none;
      font-size: 0.88rem;
      font-weight: 600;
      min-height: 44px;
      transition: all 0.15s ease;
      position: relative;
    }

    .nav-link:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    .nav-link.active {
      background: #e7f8ef;
      color: #027a48;
      font-weight: 700;
    }

    .nav-icon {
      color: inherit;
    }

    .alert-count-pill {
      margin-left: auto;
      background: #ef4444;
      color: #ffffff;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 9999px;
    }

    .amber-count-pill {
      margin-left: auto;
      background: #f59e0b;
      color: #ffffff;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 9999px;
    }

    .btn-bell {
      background: none;
      border: 1px solid #e2e8f0;
      border-radius: 50%;
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      cursor: pointer;
    }

    .bell-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #ef4444;
      position: absolute;
      top: 6px;
      right: 6px;
    }

    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(6px);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .logout-modal {
      background: #ffffff;
      border-radius: 20px;
      max-width: calc(100vw - 24px);
      width: 420px;
      box-sizing: border-box;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
      animation: modalPop 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .logout-modal-header {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      margin-bottom: 20px;
    }

    .logout-icon-circle {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #fee2e2;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .logout-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 4px 0;
    }

    .logout-sub {
      font-size: 0.85rem;
      color: #64748b;
      margin: 0;
      line-height: 1.4;
    }

    .logout-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 12px;
    }

    .btn-cancel-logout {
      background: #f1f5f9;
      color: #475569;
      border: none;
      padding: 10px 18px;
      border-radius: 9999px;
      font-weight: 600;
      font-size: 0.88rem;
      min-height: 44px;
      cursor: pointer;
    }

    .btn-confirm-logout {
      background: #dc2626;
      color: #ffffff;
      border: none;
      padding: 10px 22px;
      border-radius: 9999px;
      font-weight: 700;
      font-size: 0.88rem;
      min-height: 44px;
      cursor: pointer;
    }

    .sidebar-footer {
      padding-top: 16px;
      border-top: 1px solid #f1f5f9;
    }

    .logout-btn {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 10px;
      border: 1px solid #fee2e2;
      border-radius: 9999px;
      background: #fff;
      color: #ef4444;
      font-size: 0.88rem;
      font-weight: 600;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .logout-btn:hover {
      background: #fef2f2;
      border-color: #fca5a5;
    }

    .admin-main {
      flex: 1;
      padding: 24px;
      max-width: 1600px;
      margin: 0 auto;
      width: 100%;
      box-sizing: border-box;
      overflow-x: hidden;
    }

    .mob-only {
      display: none;
    }

    /* Alarm Modal */
    .sos-alarm-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.75);
      backdrop-filter: blur(8px);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .sos-alarm-modal {
      background: #ffffff;
      border: 2px solid #ef4444;
      border-radius: 20px;
      max-width: 540px;
      width: 100%;
      padding: 24px;
      box-shadow: 0 25px 50px -12px rgba(239, 68, 68, 0.35);
      animation: modalPop 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes modalPop {
      0% { transform: scale(0.95); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
    }

    .alarm-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
    }

    .alarm-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #fee2e2;
      color: #b91c1c;
      font-weight: 800;
      font-size: 0.8rem;
      padding: 6px 14px;
      border-radius: 9999px;
      letter-spacing: 0.04em;
    }

    .flashing-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ef4444;
      animation: ping 1s infinite;
    }

    .mute-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid #cbd5e1;
      background: #fff;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .alarm-content h2 {
      margin: 0 0 8px 0;
      font-size: 1.25rem;
      color: #0f172a;
    }

    .alarm-meta {
      font-size: 0.9rem;
      color: #475569;
      margin: 0 0 12px 0;
    }

    .phone-link {
      color: #027a48;
      font-weight: 700;
      text-decoration: none;
    }

    .alarm-route {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 0.85rem;
      color: #334155;
      margin-bottom: 10px;
    }

    .alarm-coords {
      font-size: 0.78rem;
      color: #64748b;
      font-family: monospace;
      margin-bottom: 20px;
    }

    .alarm-actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .btn-acknowledge {
      width: 100%;
      min-height: 46px;
      border-radius: 9999px;
      background: #ef4444;
      color: #ffffff;
      border: none;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-acknowledge:hover {
      background: #dc2626;
    }

    .btn-view-map {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 44px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #1e293b;
      font-size: 0.88rem;
      font-weight: 600;
      text-decoration: none;
    }

    .btn-dismiss {
      background: none;
      border: none;
      color: #64748b;
      font-size: 0.82rem;
      cursor: pointer;
      padding: 6px;
    }

    .topbar-search {
      position: relative;
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      max-width: 380px;
      margin: 0 16px;
      background: #f1f5f9;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 999px;
      padding: 6px 14px;
    }

    .global-search-input {
      border: none;
      background: transparent;
      outline: none;
      width: 100%;
      font-size: 0.85rem;
      color: #0f172a;
    }

    .search-clear {
      border: none;
      background: transparent;
      cursor: pointer;
      padding: 2px;
      display: inline-flex;
    }

    .search-popover {
      position: absolute;
      top: calc(100% + 8px);
      left: 0;
      right: 0;
      max-height: 360px;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.1);
      border-radius: 16px;
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.16);
      padding: 8px;
      z-index: 1500;
    }

    .sp-group {
      font-size: 0.72rem;
      font-weight: 700;
      color: #64748b;
      padding: 6px 10px 4px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .sp-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px 10px;
      border-radius: 10px;
      text-decoration: none;
      color: #0f172a;
      font-size: 0.85rem;
      font-weight: 600;
    }

    .sp-item:hover { background: rgba(18, 183, 106, 0.08); }
    .sp-item small { color: #64748b; font-weight: 400; font-size: 0.76rem; }
    .sp-empty { padding: 14px; text-align: center; color: #64748b; font-size: 0.84rem; }

    .desk-only {
      display: inline-flex;
    }

    @media (max-width: 992px) {
      .mobile-toggle {
        display: inline-flex;
      }

      .admin-sidebar {
        position: fixed;
        left: -300px;
        top: 0;
        bottom: 0;
        width: 280px;
        height: 100vh;
        z-index: 2000;
        transition: left 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        box-shadow: 4px 0 24px rgba(15, 23, 42, 0.15);
        padding: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }

      .admin-sidebar.drawer-open {
        left: 0;
      }

      .mob-only {
        display: flex;
      }

      .sidebar-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px;
        margin: 0;
        border-bottom: 1px solid rgba(15, 23, 42, 0.08);
      }

      .drawer-brand-block {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .drawer-brand-text {
        display: flex;
        flex-direction: column;
        line-height: 1.15;
      }

      .drawer-brand-name {
        font-weight: 800;
        font-size: 0.95rem;
        color: #0f172a;
      }

      .drawer-brand-sub {
        font-size: 0.65rem;
        font-weight: 700;
        color: #12b76a;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .drawer-close {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: #f1f5f9;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: #475569;
      }

      .sidebar-nav {
        padding: 12px;
        gap: 4px;
        overflow-y: auto;
        flex: 1;
      }

      .sidebar-footer {
        padding: 16px 12px;
        margin: 0;
        border-top: 1px solid rgba(15, 23, 42, 0.08);
      }

      .drawer-scrim {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.5);
        backdrop-filter: blur(4px);
        z-index: 1999;
      }

      .admin-main {
        padding: 14px;
      }
    }

    @media (max-width: 600px) {
      .admin-topbar {
        padding: 0 8px !important;
        gap: 6px;
        max-width: 100vw;
        overflow: hidden;
        box-sizing: border-box;
      }
      .topbar-left {
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      .brand-sub,
      .admin-chip {
        display: none !important;
      }
      .topbar-right {
        gap: 6px;
        flex-shrink: 0;
      }
      .sos-pill {
        padding: 6px 10px !important;
        font-size: 0.75rem !important;
      }
    }

    @media (max-width: 768px) {
      .topbar-search {
      position: relative;
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      max-width: 380px;
      margin: 0 16px;
      background: #f1f5f9;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 999px;
      padding: 6px 14px;
    }

    .global-search-input {
      border: none;
      background: transparent;
      outline: none;
      width: 100%;
      font-size: 0.85rem;
      color: #0f172a;
    }

    .search-clear {
      border: none;
      background: transparent;
      cursor: pointer;
      padding: 2px;
      display: inline-flex;
    }

    .search-popover {
      position: absolute;
      top: calc(100% + 8px);
      left: 0;
      right: 0;
      max-height: 360px;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.1);
      border-radius: 16px;
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.16);
      padding: 8px;
      z-index: 1500;
    }

    .sp-group {
      font-size: 0.72rem;
      font-weight: 700;
      color: #64748b;
      padding: 6px 10px 4px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .sp-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px 10px;
      border-radius: 10px;
      text-decoration: none;
      color: #0f172a;
      font-size: 0.85rem;
      font-weight: 600;
    }

    .sp-item:hover { background: rgba(18, 183, 106, 0.08); }
    .sp-item small { color: #64748b; font-weight: 400; font-size: 0.76rem; }
    .sp-empty { padding: 14px; text-align: center; color: #64748b; font-size: 0.84rem; }

    .desk-only {
        display: none !important;
      }
    }
  `]
})
export class AdminShellComponent implements OnInit, OnDestroy {
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private sosAudio = inject(SosAudioService);

  drawerOpen = signal(false);
  hubConnected = signal(false);
  openSosCount = signal(0);
  openSupportCount = signal(0);
  pendingApplicationsCount = signal(0);
  pendingTopUpsCount = signal(0);
  logoutModalOpen = signal(false);
  activeEmergency = signal<any | null>(null);
  isAlarmSounding = signal(false);

  globalQuery = '';
  searchOpen = signal(false);
  globalResults = signal<{ passengers: any[]; drivers: any[]; rides: any[] } | null>(null);
  private searchTimer: any = null;

  private audioInterval: any = null;
  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  allNavItems: NavItem[] = [
    { path: '/app/admin/overview', label: 'Overview', icon: 'grid', moduleKey: 'live_operations' },
    { path: '/app/admin/live-monitor', label: 'Live monitor', icon: 'activity', moduleKey: 'live_operations' },
    { path: '/app/admin/passengers', label: 'Passengers', icon: 'users', moduleKey: 'passengers' },
    { path: '/app/admin/drivers', label: 'Drivers', icon: 'user', moduleKey: 'drivers' },
    { path: '/app/admin/applications', label: 'Driver applications', icon: 'file-text', moduleKey: 'drivers', badgeKey: 'applications' },
    { path: '/app/admin/rides', label: 'Rides', icon: 'car', moduleKey: 'rides_dispatch' },
    { path: '/app/admin/sos', label: 'SOS center', icon: 'shield', moduleKey: 'sos_command', badgeKey: 'sos' },
    { path: '/app/admin/support', label: 'Support inbox', icon: 'headset', moduleKey: 'support_faq', badgeKey: 'support' },
    { path: '/app/admin/payments', label: 'Payments and wallets', icon: 'wallet', moduleKey: 'payments_commission', badgeKey: 'topups' },
    { path: '/app/admin/reviews', label: 'Reviews', icon: 'star', moduleKey: 'reviews_reports' },
    { path: '/app/admin/reports', label: 'Reports', icon: 'flag', moduleKey: 'reviews_reports' },
    { path: '/app/admin/insights', label: 'Insights', icon: 'bar-chart', moduleKey: 'insights' },
    { path: '/app/admin/broadcast', label: 'Broadcast', icon: 'megaphone', moduleKey: 'broadcast' },
    { path: '/app/admin/settings', label: 'Settings', icon: 'sliders', moduleKey: 'system_settings' },
    { path: '/app/admin/team', label: 'Admins and audit log', icon: 'lock', moduleKey: 'admin_team' }
  ];

  visibleNavItems = computed(() => {
    const user: any = this.auth.currentUser();
    const isSuperAdmin = !user?.adminLevel || user?.adminLevel === 'SuperAdmin';
    if (isSuperAdmin) {
      return this.allNavItems;
    }
    if (user?.adminLevel === 'SupportAgent') {
      const supportMods = ['support_faq', 'passengers', 'reviews_reports'];
      return this.allNavItems.filter(item => item.moduleKey && supportMods.includes(item.moduleKey));
    }
    const allowed: string[] = user?.allowedModules || [];
    return this.allNavItems.filter(item => item.moduleKey && allowed.includes(item.moduleKey) && item.moduleKey !== 'admin_team' && item.moduleKey !== 'system_settings');
  });

  adminName = signal<string>('Admin');

  ngOnInit(): void {
    const u: any = this.auth.currentUser();
    if (u) {
      this.adminName.set(`${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Admin');
    }

    this.checkHubStatus();
    this.refreshNavBadges();
    this.refreshOpenSosCount();

    // SignalR listeners
    this.subs.push(
      this.signalR.sosAlert$.subscribe((alert: any) => {
        if (alert) {
          this.openSosCount.update(c => c + 1);
          this.activeEmergency.set(alert);
          this.startAudibleAlarm();
        }
      })
    );

    this.subs.push(
      this.signalR.sosStatusChanged$.subscribe((status: any) => {
        if (status?.status === 'Resolved') {
          if (this.activeEmergency()?.id === status.id) {
            this.dismissAlarmModal();
          }
          this.openSosCount.update(c => Math.max(0, c - 1));
        } else if (status?.status === 'Acknowledged') {
          this.muteAlarm();
        }
      })
    );

    this.subs.push(
      this.signalR.topUpRequested$.subscribe(() => {
        this.refreshPendingTopUpsCount();
      }),
      this.signalR.sosCancelledSafe$.subscribe((ev: any) => {
        const cancelledId = ev?.alertId || ev?.id;
        if (!cancelledId || this.activeEmergency()?.id === cancelledId) {
          this.dismissAlarmModal();
        } else {
          this.muteAlarm();
        }
        this.openSosCount.update(c => Math.max(0, c - 1));
      }),
      this.signalR.systemSettingsUpdated$.subscribe((s: any) => {
        if (s) {
          this.sosAudio.applyConfig(s.sosAudioPreset, s.customSosAudioUrl);
        }
      })
    );
    void this.sosAudio.refreshFromAdminSettings();

    this.subs.push(
      this.signalR.topUpApproved$.subscribe(() => {
        this.refreshPendingTopUpsCount();
      })
    );

    this.subs.push(
      this.signalR.topUpRejected$.subscribe(() => {
        this.refreshPendingTopUpsCount();
      })
    );
  }

  ngOnDestroy(): void {
    this.muteAlarm();
    this.subs.forEach(s => s.unsubscribe());
  }

  private async checkHubStatus(): Promise<void> {
    try {
      await this.signalR.connect();
      this.hubConnected.set(this.signalR.connectionState() === 'connected');
    } catch {
      this.hubConnected.set(false);
    }
  }

  refreshOpenSosCount(): void {
    this.http.get<any>(`${this.api}/sos?status=Active`).subscribe({
      next: (res) => {
        const list = res?.data || [];
        this.openSosCount.set(Array.isArray(list) ? list.length : 0);
        if (list.length > 0 && !this.activeEmergency()) {
          this.activeEmergency.set(list[0]);
          this.startAudibleAlarm();
        }
      },
      error: () => {}
    });
  }

  refreshNavBadges(): void {
    this.http.get<any>(`${this.api}/nav-badges`).subscribe({
      next: (res) => {
        const d = res?.data;
        if (!d) return;
        this.openSosCount.set(d.activeSos ?? 0);
        this.openSupportCount.set(d.openSupport ?? 0);
        this.pendingApplicationsCount.set(d.pendingApplications ?? 0);
        this.pendingTopUpsCount.set(d.pendingTopUps ?? 0);
      },
      error: () => {}
    });
  }

  onGlobalSearch(q: string): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (!q || q.trim().length < 2) {
      this.searchOpen.set(false);
      this.globalResults.set(null);
      return;
    }
    this.searchTimer = setTimeout(() => {
      this.http.get<any>(`${this.api}/global-search?q=${encodeURIComponent(q.trim())}`).subscribe({
        next: (res) => {
          this.globalResults.set(res?.data || { passengers: [], drivers: [], rides: [] });
          this.searchOpen.set(true);
        },
        error: () => {}
      });
    }, 250);
  }

  clearSearch(): void {
    this.globalQuery = '';
    this.searchOpen.set(false);
    this.globalResults.set(null);
  }

  enableAlarmSound(): void {
    this.startAudibleAlarm();
  }

  refreshPendingTopUpsCount(): void {
    this.refreshNavBadges();
  }

  private startAudibleAlarm(): void {
    if (this.audioInterval) return;
    this.isAlarmSounding.set(true);
    this.playToneSequence();
    this.audioInterval = setInterval(() => {
      this.playToneSequence();
    }, 1800);
  }

  private playToneSequence(): void {
    this.sosAudio.playAlert();
  }

  muteAlarm(): void {
    if (this.audioInterval) {
      clearInterval(this.audioInterval);
      this.audioInterval = null;
    }
    this.sosAudio.stopPlayback();
    this.isAlarmSounding.set(false);
  }

  dismissAlarmModal(): void {
    this.muteAlarm();
    this.activeEmergency.set(null);
  }

  acknowledgeSos(id: string): void {
    this.muteAlarm();
    this.http.post<any>(`${this.api}/sos/${id}/acknowledge`, { notes: 'Help dispatched via admin emergency trigger.' }).subscribe({
      next: () => {
        this.activeEmergency.set(null);
        this.refreshOpenSosCount();
      },
      error: () => {
        this.activeEmergency.set(null);
      }
    });
  }

  confirmLogout(): void {
    this.logoutModalOpen.set(true);
  }

  performLogout(): void {
    this.logoutModalOpen.set(false);
    void this.auth.logout();
  }
}
