import { Component, OnDestroy, OnInit, HostListener, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService } from '../core/services/auth.service';
import { SignalRService } from '../core/services/signalr.service';
import { DrawerService } from '../core/services/drawer.service';
import { DriverStateService } from '../core/services/driver-state.service';
import { RsIconComponent } from '../shared/rs-icon.component';
import { UnifiedGeoService } from '../core/services/unified-geo.service';
import { environment } from '../../environments/environment';

/**
 * Working SignalR shell + SIDEBAR + mobile-friendly header
 */
@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, RsIconComponent],
  template: `
    <div class="shell">
      @if (true) {
        <header class="top glass" [class.driver-top-bar-shell]="isDriver()">
          @if (isDriver()) {
            <!-- Left: hamburger button (justify-self: start) -->
            <button
              type="button"
              class="dr-icon-btn hamburger-btn"
              (click)="drawerOpen.set(true)"
              aria-label="Open menu"
              title="Open menu"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round">
                <line x1="4" y1="6" x2="20" y2="6"></line>
                <line x1="4" y1="12" x2="20" y2="12"></line>
                <line x1="4" y1="18" x2="20" y2="18"></line>
              </svg>
            </button>

            <!-- Center: Offline/Online sliding toggle -->
            <div class="online-toggle-container">
              <div
                class="online-sliding-pill"
                [class.is-online]="isOnline()"
                [class.is-locked]="isOnline() && hasActiveRide()"
                (click)="toggleOnline()"
                role="button"
                tabindex="0"
                [title]="(isOnline() && hasActiveRide()) ? 'Active ride — complete or cancel before going offline' : (isOnline() ? 'You are Online — tap to go Offline' : 'You are Offline — tap to go Online')"
              >
                <div class="pill-thumb" [class.thumb-online]="isOnline()" [class.thumb-offline]="!isOnline()">
                  <span class="thumb-label">{{ isOnline() ? 'Online' : 'Offline' }}</span>
                </div>
                <div class="pill-track-labels">
                  <span class="track-label offline-label" [class.active-text]="!isOnline()">Offline</span>
                  <span class="track-label online-label" [class.active-text]="isOnline()">Online</span>
                </div>
              </div>
            </div>

            <!-- Right: SOS button (justify-self: end) -->
            <button
              type="button"
              class="sos-shield-pill"
              (click)="triggerSosImmediate()"
              title="Emergency SOS"
            >
              <app-rs-icon name="shield" [size]="14" color="#fff"></app-rs-icon>
              <span class="sos-pill-label">SOS</span>
            </button>
          } @else {
            <div class="tl">
              <a [routerLink]="homeLink()" class="brand">
                <img src="assets/logo.png" alt="RideShare.pk" style="width:34px;height:34px;border-radius:9px;object-fit:contain;display:block;flex-shrink:0;" />
                <span class="bn">
                  <strong>RideShare.pk</strong>
                  <small>Daily shared rides</small>
                </span>
              </a>
              <span class="role-pill">{{ roleLabel() }}</span>
            </div>
            <div class="tr">
              @if (hubState() === 'connected') {
                <div class="live-status" title="Real-time connected">
                  <span class="live-dot-pulse"></span>
                  <span class="live-text">Live</span>
                </div>
              }
              <button type="button" class="sos-btn" (click)="triggerSosImmediate()" title="SOS Emergency">
                <app-rs-icon name="shield" [size]="14" color="#fff"></app-rs-icon>
                <span class="sos-text">SOS</span>
              </button>
              <a routerLink="/app/notifications" class="bell-btn" title="Alerts" (click)="refreshUnread()">
                <app-rs-icon name="bell" [size]="18" color="#374151"></app-rs-icon>
                @if (unread() > 0) {
                  <span class="bell-badge">{{ unread() > 9 ? '9+' : unread() }}</span>
                }
              </a>
              <button type="button" class="menu-btn mob-only" (click)="drawerOpen.set(true)" aria-label="Open menu" title="Menu">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1f2937" stroke-width="2.2" stroke-linecap="round">
                  <line x1="4" y1="6" x2="20" y2="6"></line>
                  <line x1="4" y1="12" x2="20" y2="12"></line>
                  <line x1="4" y1="18" x2="20" y2="18"></line>
                </svg>
              </button>
            </div>
          }
        </header>
      }

      <!-- Logout confirmation modal -->
      @if (showLogoutModal()) {
        <div class="rs-modal-scrim" (click)="closeLogoutModal()">
          <div class="rs-modal-dialog" (click)="$event.stopPropagation()">
            <div class="dialog-icon-warn">
              <app-rs-icon name="logout" [size]="28" color="#ef4444"></app-rs-icon>
            </div>
            <h3>Are you sure you want to log out?</h3>
            <p>Sign in again to see your rides and bookings.</p>
            <div class="dialog-actions">
              <button type="button" class="btn-outline" (click)="closeLogoutModal()">Cancel</button>
              <button type="button" class="btn-danger" (click)="confirmLogout()">Yes, log out</button>
            </div>
          </div>
        </div>
      }

      <!-- SOS Immediate Confirmation Modal (CHANGE 7) -->
      @if (showSosModal()) {
        <div class="rs-modal-scrim sos-scrim" (click)="onSosScrimClick()">
          <div class="rs-modal-dialog sos-dialog" (click)="$event.stopPropagation()">
            <div class="sos-active-badge">
              <span class="pulsing-red-dot"></span>
              <strong>EMERGENCY ALERT SENT</strong>
            </div>
            <h3 class="sos-active-title">Alert sent. Help is being notified.</h3>
            <p class="sos-active-desc">Our safety team now has your live location and ride details.</p>

            <div class="emergency-helplines">
              <a href="tel:15" class="helpline-chip police">
                <span class="hl-icon"><app-rs-icon name="shield" [size]="20" color="#2563eb"></app-rs-icon></span>
                <div class="hl-info">
                  <strong>15 - Police Assistance</strong>
                  <small>Tap to call directly</small>
                </div>
              </a>
              <a href="tel:1122" class="helpline-chip rescue">
                <span class="hl-icon"><app-rs-icon name="activity" [size]="20" color="#dc2626"></app-rs-icon></span>
                <div class="hl-info">
                  <strong>1122 - Emergency Rescue</strong>
                  <small>Tap to call directly</small>
                </div>
              </a>
              <a href="tel:+92511117433" class="helpline-chip hotline">
                <span class="hl-icon"><app-rs-icon name="phone" [size]="20" color="#12b76a"></app-rs-icon></span>
                <div class="hl-info">
                  <strong>RideShare.pk Safety Hotline</strong>
                  <small>+92 51 111 7433</small>
                </div>
              </a>
            </div>

            <div class="sos-resolve-wrap">
              <button type="button" class="btn-cancel-safe" (click)="stopAndResolveSos()">
                I'm safe
              </button>
            </div>
          </div>
        </div>
      }

      @if (isDriver() && driverMatchNotification()) {
        <div class="driver-match-toast">
          <div class="dmt-head">
            <span class="dmt-title">
              <app-rs-icon name="bell" [size]="16" color="#027a48"></app-rs-icon>
              New ride request
            </span>
            <div class="dmt-timer-close">
              <span class="dmt-timer">({{ driverMatchNotification()!.secondsLeft }}s)</span>
              <button type="button" class="dmt-close" (click)="dismissDriverMatch()">✕</button>
            </div>
          </div>
          <div class="dmt-passenger">{{ driverMatchNotification()!.passengerName }} wants to join your ride</div>
          <div class="dmt-route">{{ driverMatchNotification()!.route }}</div>
          @if (driverMatchNotification()!.fare) {
            <div class="dmt-meta">
              <span class="offer-payment-badge-pill" [class.online]="driverMatchNotification()!.paymentMethod === 'OnlinePayment'">
                <svg *ngIf="driverMatchNotification()!.paymentMethod !== 'OnlinePayment'" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <rect x="2" y="6" width="20" height="12" rx="2"></rect>
                  <circle cx="12" cy="12" r="2"></circle>
                </svg>
                <svg *ngIf="driverMatchNotification()!.paymentMethod === 'OnlinePayment'" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                  <line x1="2" y1="10" x2="22" y2="10"></line>
                </svg>
                <span>{{ driverMatchNotification()!.paymentMethod === 'OnlinePayment' ? 'Online payment' : 'Cash' }} · PKR {{ driverMatchNotification()!.fare }}</span>
              </span>
              @if (driverMatchNotification()!.gender) {
                <span class="dmt-dot">•</span>
                <span>{{ driverMatchNotification()!.gender }}</span>
              }
            </div>
          }
          <div class="dmt-actions">
            <button type="button" class="dmt-btn outline" (click)="viewDriverMatchDetails()">Details</button>
            <button type="button" class="dmt-btn primary" [disabled]="driverMatchAccepting()" (click)="acceptDriverMatch()">
              {{ driverMatchAccepting() ? 'Accepting…' : 'Accept ride' }}
            </button>
          </div>
        </div>
      }

      @if (toast()) {
        <div class="toast" (click)="toast.set(null)">
          <strong>{{ toast()!.title }}</strong>
          <span>{{ toast()!.body }}</span>
        </div>
      }

      <!-- URGENT DRIVER INCOMING OFFER MODAL / BOTTOM SHEET (PART 2) -->
      @if (isDriver() && incomingLiveOffer()) {
        <div class="rs-modal-scrim live-offer-scrim">
          <div class="live-offer-dialog glass" (click)="$event.stopPropagation()">
            <div class="live-offer-header">
              <div class="live-pulse-badge">
                <span class="live-dot-pulse"></span>
                <strong>Incoming ride request</strong>
              </div>
              <div class="live-hdr-right">
                @if (pendingRequests().length > 1) {
                  <a [routerLink]="['/driver/requests']" class="more-requests-link" (click)="skipOffer()">
                    +{{ pendingRequests().length - 1 }} more requests
                  </a>
                }
                <span class="offer-countdown-text">
                  00:{{ offerSecondsRemaining() < 10 ? '0' : '' }}{{ offerSecondsRemaining() }}
                </span>
              </div>
            </div>

            <!-- 30s countdown bar -->
            <div class="offer-countdown-bar">
              <div class="offer-countdown-fill" [style.width.%]="(offerSecondsRemaining() / 30) * 100"></div>
            </div>

            <!-- 1. Pickup distance & ETA badge -->
            <div class="offer-eta-bar">
              <span class="eta-pill">
                <app-rs-icon name="map-pin" [size]="13" color="#12b76a"></app-rs-icon>
                {{ incomingLiveOffer()!.distanceKm || 1.2 }} km · {{ incomingLiveOffer()!.etaMinutes || getEstimatedArrivalMin(incomingLiveOffer()!.distanceKm || 1.2) }} mins away
              </span>
            </div>

            <!-- 2. Passenger & Preferences (Strictly NO passenger rating!) -->
            <div class="offer-passenger-row">
              <div class="offer-av">{{ (incomingLiveOffer()!.passengerFirstName || incomingLiveOffer()!.passengerName || 'P').charAt(0) }}</div>
              <div class="offer-p-info">
                <strong>{{ incomingLiveOffer()!.passengerFirstName || incomingLiveOffer()!.passengerName }}</strong>
                <div class="offer-p-meta">
                  <span class="p-seats">{{ incomingLiveOffer()!.seats || 1 }} seat(s)</span>
                  <span class="gender-pill">{{ incomingLiveOffer()!.paymentMethod || 'Cash' }}</span>
                </div>
              </div>
            </div>

            <!-- 3. Small Route Map Preview -->
            <div class="mini-map-preview">
              <svg viewBox="0 0 360 60" class="mini-map-svg" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="liveMapGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#12b76a" />
                    <stop offset="100%" stop-color="#10b981" />
                  </linearGradient>
                </defs>
                <path d="M 15 30 Q 90 15, 180 30 T 345 30" fill="none" stroke="#e2e8f0" stroke-width="6" stroke-linecap="round" />
                <path d="M 25 30 Q 110 18, 190 32 T 335 30" fill="none" stroke="url(#liveMapGrad)" stroke-width="4" stroke-dasharray="5 3" />
                <circle cx="25" cy="30" r="7" fill="#12b76a" stroke="#ffffff" stroke-width="2.5" />
                <circle cx="335" cy="30" r="7" fill="#ef4444" stroke="#ffffff" stroke-width="2.5" />
              </svg>
              <div class="mini-map-labels">
                <span class="map-label-pickup">{{ incomingLiveOffer()!.pickupAddress }}</span>
                <span class="map-label-dropoff">{{ incomingLiveOffer()!.dropoffAddress }}</span>
              </div>
            </div>

            <!-- 4. Route Pins -->
            <div class="offer-route-card">
              <div class="offer-point">
                <span class="offer-dot pickup">●</span>
                <div class="offer-addr-col">
                  <small>Pickup point</small>
                  <strong>{{ incomingLiveOffer()!.pickupAddress }}</strong>
                </div>
              </div>
              <div class="offer-route-divider"></div>
              <div class="offer-point">
                <span class="offer-dot dropoff">
                  <app-rs-icon name="map-pin" [size]="14" color="#ef4444"></app-rs-icon>
                </span>
                <div class="offer-addr-col">
                  <small>Dropoff point</small>
                  <strong>{{ incomingLiveOffer()!.dropoffAddress }}</strong>
                </div>
              </div>
              <div class="offer-route-meta">
                <app-rs-icon name="route" [size]="13" color="#64748b"></app-rs-icon>
                <span>{{ incomingLiveOffer()!.tripDistanceKm || incomingLiveOffer()!.distanceKm || 8.5 }} km total trip</span>
              </div>
            </div>

            <!-- 5. Fare & Platform Fee highlight -->
            <div class="offer-payment-highlight-pill" [class.online]="incomingLiveOffer()!.paymentMethod === 'OnlinePayment'">
              <div class="fare-main">
                <app-rs-icon name="wallet" [size]="16" [color]="incomingLiveOffer()!.paymentMethod === 'OnlinePayment' ? '#1d4ed8' : '#027a48'"></app-rs-icon>
                <strong>{{ incomingLiveOffer()!.paymentMethod === 'OnlinePayment' ? 'Online payment' : 'Cash' }} · PKR {{ incomingLiveOffer()!.fare || incomingLiveOffer()!.estimatedFare }}</strong>
              </div>
              <span class="fee-badge">
                Fee PKR {{ incomingLiveOffer()!.platformFee || ((incomingLiveOffer()!.fare || incomingLiveOffer()!.estimatedFare) * 0.05 | number:'1.0-0') }}
              </span>
            </div>

            <!-- 6. Insufficient Wallet Error Banner -->
            @if (offerWalletInsufficient()) {
              <div class="wallet-error-banner">
                <div class="w-err-hdr">
                  <app-rs-icon name="alert-triangle" [size]="18" color="#b91c1c"></app-rs-icon>
                  <strong>Your wallet balance is too low</strong>
                </div>
                <p>Recharge your wallet with EasyPaisa to accept this ride.</p>
                <a routerLink="/driver/wallet" class="btn-recharge-pill" (click)="skipOffer()">
                  Recharge wallet
                </a>
              </div>
            }

            <!-- 7. Action Buttons -->
            @if (!offerWalletInsufficient()) {
              <div class="offer-actions">
                <button
                  type="button"
                  class="btn-offer-decline"
                  (click)="declineLiveOffer()">
                  Decline
                </button>
                <button
                  type="button"
                  class="btn-offer-accept"
                  [disabled]="offerAccepting()"
                  (click)="acceptLiveOffer()">
                  {{ offerAccepting() ? 'Accepting…' : 'Accept ride' }}
                </button>
              </div>
            }
          </div>
        </div>
      }

      <div class="body">
        <aside class="side glass desk">
          <nav>
            @for (t of tabs(); track t.path) {
              <a [routerLink]="t.path" routerLinkActive="on" class="ni">
                <span class="tile">
                  <app-rs-icon [name]="t.icon" [size]="16" color="#fff"></app-rs-icon>
                </span>
                <span class="lb">{{ t.label }}</span>
                @if (tabBadge(t.path) > 0) {
                  <span class="nb">{{ tabBadge(t.path) > 9 ? '9+' : tabBadge(t.path) }}</span>
                }
              </a>
            }
          </nav>
          <div class="side-footer">
            <button type="button" class="side-logout-btn" (click)="openLogoutModal()">
              <app-rs-icon name="logout" [size]="16" color="#dc2626"></app-rs-icon>
              <span>Logout</span>
            </button>
          </div>
        </aside>

        <main class="main">
          <router-outlet />
        </main>
      </div>

      <nav class="bot glass mob" [class.driver-bot]="isDriver()">
        @if (isDriver()) {
          @if (hasActiveTrip()) {
            <a routerLink="/driver/active-ride" class="driver-pinned-ride-pill">
              <span class="dprp-pulse"><app-rs-icon name="activity" [size]="14" color="#fff"></app-rs-icon></span>
              <span class="dprp-text">Active ride</span>
              <span class="dprp-arrow">→</span>
            </a>
          }
          <a routerLink="/driver/requests" routerLinkActive="on" class="tab drv-tab">
            <span class="btile"><app-rs-icon name="list" [size]="18"></app-rs-icon></span>
            <span class="tab-label">Requests</span>
          </a>
          <a routerLink="/driver/performance" routerLinkActive="on" class="tab drv-tab">
            <span class="btile"><app-rs-icon name="grid" [size]="18"></app-rs-icon></span>
            <span class="tab-label">Performance</span>
          </a>
          <a routerLink="/driver/wallet" routerLinkActive="on" class="tab drv-tab">
            <span class="btile"><app-rs-icon name="wallet" [size]="18"></app-rs-icon></span>
            <span class="tab-label">Wallet</span>
          </a>
          <a routerLink="/driver/profile" routerLinkActive="on" class="tab drv-tab">
            <span class="btile"><app-rs-icon name="user" [size]="18"></app-rs-icon></span>
            <span class="tab-label">Profile</span>
          </a>
        } @else {
          <a routerLink="/app/find-ride" routerLinkActive="on" class="tab">
            <span class="btile"><app-rs-icon name="search" [size]="14"></app-rs-icon></span>
            <span>Find ride</span>
          </a>
          <a routerLink="/app/history" routerLinkActive="on" class="tab">
            <span class="btile"><app-rs-icon name="clock" [size]="14"></app-rs-icon></span>
            <span>History</span>
          </a>
          <a routerLink="/app/support" routerLinkActive="on" class="tab">
            <span class="btile"><app-rs-icon name="headset" [size]="14"></app-rs-icon></span>
            <span>Support</span>
          </a>
          <a routerLink="/app/chat" routerLinkActive="on" class="tab">
            <span class="btile"><app-rs-icon name="chat" [size]="14"></app-rs-icon></span>
            <span>Chat</span>
            @if (chatUnread() > 0) {
              <span class="bb">{{ chatUnread() > 9 ? '9+' : chatUnread() }}</span>
            }
          </a>
          <a routerLink="/app/profile" routerLinkActive="on" class="tab">
            <span class="btile"><app-rs-icon name="user" [size]="14"></app-rs-icon></span>
            <span>Profile</span>
          </a>
        }
      </nav>

      <!-- REQUIREMENTS 9 & 10: SLIDING DRAWER -->
      @if (drawerOpen()) {
        <div class="drawer-scrim" (click)="drawerOpen.set(false)"></div>
        <aside class="right-drawer" [class.driver-drawer]="isDriver()">
          @if (isDriver()) {
            <div class="drawer-driver-header" (click)="drawerOpen.set(false)" routerLink="/driver/profile">
              <div class="ddh-avatar">
                {{ initials() }}
              </div>
              <div class="ddh-info">
                <span class="ddh-name">{{ displayName() }}</span>
                <div class="ddh-rating">
                  <span class="ddh-stars">★★★★★</span>
                  <span class="ddh-score">{{ (driverRating() || 5.0).toFixed(2) }}</span>
                  <span class="ddh-count">({{ driverRidesCount() || 18 }})</span>
                </div>
              </div>
              <div class="ddh-chevron">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </div>
            </div>
          } @else {
            <div class="drawer-header">
              <span class="drawer-brand">
                <strong class="brand-text">RideShare<span class="brand-dot">.pk</span></strong>
              </span>
              <button type="button" class="drawer-close-btn" (click)="drawerOpen.set(false)" aria-label="Close menu">✕</button>
            </div>
          }

          <div class="drawer-scroll">
            <nav class="drawer-nav">
              @for (t of drawerTabs(); track t.path) {
                <a [routerLink]="t.path" routerLinkActive="active" (click)="drawerOpen.set(false)" class="drawer-item">
                  <span class="drawer-item-icon">
                    <app-rs-icon [name]="t.icon" [size]="18"></app-rs-icon>
                  </span>
                  <span class="drawer-item-label">{{ t.label }}</span>
                  @if (tabBadge(t.path) > 0) {
                    <span class="drawer-item-badge">{{ tabBadge(t.path) > 9 ? '9+' : tabBadge(t.path) }}</span>
                  }
                </a>
              }
            </nav>
          </div>

          <div class="drawer-footer">
            <button type="button" class="drawer-logout-btn" (click)="openLogoutModal()">
              <app-rs-icon name="logout" [size]="16" color="#dc2626"></app-rs-icon>
              <span>Logout</span>
            </button>
          </div>
        </aside>
      }
    </div>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    .shell {
      min-height: 100dvh; display: flex; flex-direction: column;
      font-family: var(--rs-font, system-ui, sans-serif); color: #0f172a;
      background: linear-gradient(165deg, #e8faf3 0%, #eef6ff 40%, #f8fafc 100%);
      padding-top: env(safe-area-inset-top);
    }
    .glass {
      background: rgba(255,255,255,.78);
      backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(255,255,255,.75);
      box-shadow: 0 10px 36px rgba(15,23,42,.07);
    }
    .top {
      position: sticky; top: 0; z-index: 40; min-height: 56px;
      margin: 0.55rem 0.75rem 0; padding: 0.4rem 0.75rem; border-radius: 18px;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .top.driver-top-bar-shell {
      display: grid !important;
      grid-template-columns: 1fr auto 1fr !important;
      align-items: center !important;
      height: 56px;
      padding: 0 0.5rem;
    }
    .driver-top-bar-shell .hamburger-btn {
      justify-self: start;
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 12px;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.15s ease;
    }
    .driver-top-bar-shell .hamburger-btn:hover { background: #f1f5f9; }
    .driver-top-bar-shell .online-toggle-container {
      justify-self: center;
      display: flex;
      justify-content: center;
      min-width: 0;
    }
    .driver-top-bar-shell .online-sliding-pill {
      position: relative;
      width: 172px;
      height: 44px;
      background: #f1f5f9;
      border-radius: 999px;
      padding: 3px;
      cursor: pointer;
      user-select: none;
      display: flex;
      align-items: center;
      border: 1px solid #e2e8f0;
      transition: all 0.25s ease;
      overflow: hidden;
    }
    .driver-top-bar-shell .pill-track-labels {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      pointer-events: none;
      z-index: 1;
    }
    .driver-top-bar-shell .track-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #94a3b8;
    }
    .driver-top-bar-shell .track-label.active-text { color: transparent; }
    .driver-top-bar-shell .pill-thumb {
      position: absolute;
      top: 3px;
      bottom: 3px;
      width: 82px;
      border-radius: 999px;
      display: grid;
      place-items: center;
      z-index: 2;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
      transition: transform 0.26s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease;
    }
    .driver-top-bar-shell .pill-thumb.thumb-offline {
      left: 3px;
      transform: translateX(0);
      background: #ef4444;
    }
    .driver-top-bar-shell .pill-thumb.thumb-online {
      left: 3px;
      transform: translateX(84px);
      background: #12b76a;
    }
    .driver-top-bar-shell .thumb-label {
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 800;
      letter-spacing: 0.2px;
    }
    .driver-top-bar-shell .sos-shield-pill {
      justify-self: end;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-height: 36px;
      padding: 0 14px;
      background: #ef4444;
      color: #ffffff;
      border-radius: 999px;
      border: none;
      font-weight: 800;
      font-size: 0.80rem;
      white-space: nowrap;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(239, 68, 68, 0.35);
      transition: transform 0.15s ease;
    }
    .driver-top-bar-shell .sos-shield-pill:hover { transform: scale(1.02); }
    @media (max-width: 360px) {
      .top.driver-top-bar-shell { padding: 0 6px; }
      .driver-top-bar-shell .online-sliding-pill { width: 140px; height: 38px; }
      .driver-top-bar-shell .pill-thumb { width: 66px !important; }
      .driver-top-bar-shell .pill-thumb.thumb-online { transform: translateX(68px) !important; }
      .driver-top-bar-shell .track-label { font-size: 0.72rem !important; }
      .driver-top-bar-shell .thumb-label { font-size: 0.75rem !important; }
      .driver-top-bar-shell .sos-shield-pill { padding: 0 8px; min-height: 34px; font-size: 0.72rem; }
    }
    @media (max-width: 320px) {
      .top.driver-top-bar-shell { padding: 0 4px; }
      .driver-top-bar-shell .hamburger-btn { width: 38px; height: 38px; }
      .driver-top-bar-shell .online-sliding-pill { width: 130px; height: 36px; }
      .driver-top-bar-shell .pill-thumb { width: 60px !important; }
      .driver-top-bar-shell .pill-thumb.thumb-online { transform: translateX(64px) !important; }
      .driver-top-bar-shell .track-label { font-size: 0.68rem !important; padding: 0 8px !important; }
      .driver-top-bar-shell .thumb-label { font-size: 0.70rem !important; }
      .driver-top-bar-shell .sos-shield-pill { padding: 0 6px; min-height: 34px; font-size: 0.68rem; }
    }
    .tl { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    .tr {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
      justify-content: flex-end;
      flex-wrap: nowrap;
    }
    .tr > * {
      flex-shrink: 0;
    }
    .brand {
      display: flex; align-items: center; gap: 8px; text-decoration: none; color: inherit;
      flex-shrink: 0;
    }
    .logo {
      width: 36px; height: 36px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      background: linear-gradient(145deg, #34d399, #12b76a, #0d9f6e);
      box-shadow: 0 1px 0 rgba(255,255,255,.4) inset, 0 6px 14px rgba(18,183,106,.35);
    }
    .bn { min-width: 0; }
    .bn strong {
      display: block; font-size: 0.98rem; font-weight: 800; color: #0d9f6e; line-height: 1.15;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .bn small { display: block; font-size: 0.65rem; color: #64748b; font-weight: 600; }
    .role-pill {
      background: #f0fdf4;
      color: #15803d;
      border: 1px solid #bbf7d0;
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.3px;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .live-status {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: #6b7280;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .live-dot-pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
      animation: pulse-green 2s infinite;
      display: inline-block;
      flex-shrink: 0;
    }
    .sos-btn {
      background: linear-gradient(135deg, #ef4444, #dc2626);
      color: white !important;
      border: none;
      border-radius: 999px;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 5px;
      min-height: 44px;
      box-shadow: 0 2px 8px rgba(220,38,38,0.3);
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .bell-btn {
      background: transparent;
      border: none;
      cursor: pointer;
      position: relative;
      padding: 6px;
      border-radius: 50%;
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      text-decoration: none;
      flex-shrink: 0;
      transition: background 0.15s ease;
    }
    .bell-btn:hover { background: rgba(15,23,42,.05); }
    .bell-badge {
      position: absolute;
      top: 0;
      right: 0;
      background: #ef4444;
      color: white;
      border-radius: 50%;
      width: 16px;
      height: 16px;
      font-size: 9px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      line-height: 1;
    }
    .user-profile-badge {
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      text-decoration: none;
      flex-shrink: 0;
    }
    .avatar-circle {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #12b76a;
      color: white;
      font-weight: 600;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .user-name-meta {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }
    .user-full-name {
      font-size: 12px;
      font-weight: 600;
      color: #374151;
      white-space: nowrap;
    }
    .menu-btn {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1.5px solid #e5e7eb;
      background: rgba(255, 255, 255, 0.9);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: #1f2937;
      padding: 0;
      flex-shrink: 0;
      transition: all 0.2s ease;
    }
    .menu-btn:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .mob-only {
      display: none !important;
    }
    @media (max-width: 991px) {
      .mob-only {
        display: inline-flex !important;
      }
    }
    .side-footer {
      padding-top: 0.75rem;
      border-top: 1px solid rgba(15, 23, 42, 0.08);
      margin-top: auto;
    }
    .side-logout-btn {
      width: 100%;
      min-height: 44px;
      border: 1.5px solid #fecdd3;
      border-radius: 999px;
      background: #ffffff;
      color: #dc2626;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      transition: all 0.2s ease;
    }
    .side-logout-btn:hover {
      background: #fee2e2;
      border-color: #fca5a5;
    }
    .rs-modal-scrim {
      position: fixed;
      inset: 0;
      z-index: 2000;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      animation: scrimFade 0.2s ease;
    }
    .rs-modal-dialog {
      background: #ffffff;
      border-radius: 20px;
      max-width: 420px;
      width: 100%;
      padding: 1.5rem;
      box-shadow: 0 20px 48px rgba(15, 23, 42, 0.2);
      text-align: center;
      animation: slideDown 0.25s ease;
    }
    .dialog-icon-warn {
      font-size: 2.2rem;
      margin-bottom: 0.5rem;
    }
    .rs-modal-dialog h3 {
      font-size: 1.15rem;
      font-weight: 800;
      color: #111827;
      margin: 0 0 0.5rem;
    }
    .rs-modal-dialog p {
      font-size: 0.9rem;
      color: #64748b;
      margin: 0 0 1.25rem;
      line-height: 1.45;
    }
    .dialog-actions {
      display: flex;
      gap: 10px;
      justify-content: center;
    }
    .dialog-actions button {
      flex: 1;
    }
    .sos-dialog {
      border: 2px solid #ef4444;
      max-width: 460px;
    }
    .sos-pulse-ring {
      width: 72px;
      height: 72px;
      border-radius: 50%;
      background: #fee2e2;
      border: 3px solid #ef4444;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 1rem;
      animation: pulse 1.5s infinite;
    }
    .sos-big-num {
      font-size: 2rem;
      font-weight: 900;
      color: #dc2626;
    }
    .sos-alert-title {
      color: #dc2626 !important;
      font-size: 1.2rem !important;
    }
    .sos-actions {
      display: flex;
      gap: 12px;
      margin-top: 1rem;
    }
    .sos-actions button {
      flex: 1;
    }
    .sos-active-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #fef2f2;
      color: #b91c1c;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.85rem;
      margin-bottom: 0.75rem;
      border: 1px solid #fca5a5;
    }
    .pulsing-red-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #dc2626;
      animation: pulse 1s infinite;
    }
    .emergency-helplines {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 1.25rem 0;
      text-align: left;
    }
    .helpline-chip {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 14px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      text-decoration: none;
      color: #1e293b;
      transition: all 0.15s ease;
    }
    .helpline-chip:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .hl-icon {
      font-size: 1.4rem;
    }
    .hl-info {
      display: flex;
      flex-direction: column;
    }
    .hl-info strong {
      font-size: 0.9rem;
      color: #0f172a;
    }
    .hl-info small {
      font-size: 0.75rem;
      color: #64748b;
    }
    .sos-resolve-wrap {
      margin-top: 1rem;
    }
    .btn-cancel-safe {
      width: 100%;
      background: #ffffff;
      border: 1.5px solid #dc2626;
      color: #dc2626;
      border-radius: 999px;
      padding: 10px 18px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      min-height: 44px;
      transition: all 0.2s ease;
    }
    .btn-cancel-safe:hover {
      background: #fee2e2;
    }
    .availability-dot-wrapper {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .availability-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      cursor: pointer;
      display: inline-block;
      margin-right: 4px;
    }
    .availability-dot.online {
      background: #12b76a;
      box-shadow: 0 0 0 0 rgba(18, 183, 106, 0.4);
      animation: pulse-green 2s infinite;
    }
    .availability-dot.offline {
      background: #9ca3af;
    }
    @keyframes pulse-green {
      0% { box-shadow: 0 0 0 0 rgba(18, 183, 106, 0.4); }
      70% { box-shadow: 0 0 0 8px rgba(18, 183, 106, 0); }
      100% { box-shadow: 0 0 0 0 rgba(18, 183, 106, 0); }
    }
    .availability-dropdown {
      position: absolute;
      top: 100%;
      left: 0;
      margin-top: 6px;
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
      z-index: 50;
      overflow: hidden;
      min-width: 130px;
    }
    .drop-opt {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.55rem 0.85rem;
      border: none;
      background: transparent;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
      text-align: left;
      color: #334155;
    }
    .drop-opt:hover { background: #f8fafc; }
    .drop-opt .dot-g { color: #12b76a; font-size: 0.95rem; }
    .drop-opt .dot-gr { color: #94a3b8; font-size: 0.95rem; }

    .avail-pill {
      display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.85rem;
      border-radius: 999px; font-size: 0.82rem; font-weight: 700; border: 1px solid transparent;
      cursor: pointer; transition: all 0.2s ease; min-height: 44px;
    }
    .avail-online { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .avail-online:hover { background: #d1fae5; }
    .avail-offline { background: #f1f5f9; color: #64748b; border-color: #cbd5e1; }
    .avail-offline:hover { background: #e2e8f0; }
    .avail-dot { font-size: 0.75rem; line-height: 1; }
    .avail-online .avail-dot { color: #10b981; }
    .avail-offline .avail-dot { color: #94a3b8; }
    .live-dot { font-size: 0.68rem; font-weight: 800; color: #0d9f6e; white-space: nowrap; }
    .sos {
      display: inline-flex; align-items: center; gap: 0.3rem; height: 38px; min-width: 38px;
      padding: 0 0.85rem; border-radius: 999px; background: linear-gradient(180deg, #fb7185, #e11d48);
      color: #fff !important; font-weight: 800; font-size: 0.75rem; text-decoration: none;
      box-shadow: 0 6px 14px rgba(225,29,72,.35); white-space: nowrap; flex-shrink: 0;
    }
    .ib {
      position: relative; width: 38px; height: 38px; border-radius: 12px;
      border: 1px solid rgba(15,23,42,.07); background: rgba(255,255,255,.85);
      display: grid; place-items: center; cursor: pointer; text-decoration: none; flex-shrink: 0;
    }
    .ib i {
      position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; padding: 0 4px;
      border-radius: 999px; background: #e11d48; color: #fff; font-size: 0.62rem; font-weight: 800;
      font-style: normal; display: grid; place-items: center;
    }
    .user { display: flex; align-items: center; gap: 0.4rem; padding: 0.15rem 0.5rem 0.15rem 0.15rem; border-radius: 999px; background: rgba(255,255,255,.55); }
    .av {
      width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center;
      font-weight: 800; font-size: 0.72rem; color: #fff;
      background: linear-gradient(145deg, #0d9f6e, #14b8a6);
    }
    .um { display: flex; flex-direction: column; line-height: 1.15; }
    .um strong { font-size: 0.8rem; }
    .um small { font-size: 0.65rem; color: #64748b; }
    .out {
      height: 38px; border-radius: 999px; border: 1px solid rgba(15,23,42,.08);
      background: rgba(255,255,255,.9); padding: 0 0.85rem; font-weight: 700; font-size: 0.75rem; cursor: pointer;
    }
    .body { display: flex; flex: 1; min-height: 0; padding: 0.7rem 0.75rem; }
    .side {
      width: 250px; flex-shrink: 0; border-radius: 20px; margin-right: 0.75rem;
      display: flex; flex-direction: column; padding: 0.55rem 0.45rem;
      position: sticky; top: 72px; height: calc(100dvh - 96px);
    }
    .side nav { flex: 1; overflow: auto; }
    .ni {
      display: flex; align-items: center; gap: 0.65rem; min-height: 46px;
      padding: 0.3rem 0.5rem; margin-bottom: 0.18rem; border-radius: 14px;
      font-weight: 600; font-size: 0.88rem; color: #475569; text-decoration: none;
    }
    .ni:hover { background: rgba(18,183,106,.08); }
    .ni.on {
      background: rgba(18,183,106,.14); color: #0d9f6e; font-weight: 800;
      box-shadow: inset 0 0 0 1px rgba(18,183,106,.18);
    }
    .tile {
      width: 36px; height: 36px; border-radius: 12px; flex-shrink: 0; display: grid; place-items: center;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow: 0 1px 0 rgba(255,255,255,.45) inset, 0 -2px 5px rgba(0,0,0,.12) inset, 0 6px 14px rgba(22,163,74,.35);
      position: relative;
    }
    .tile::before {
      content: ''; position: absolute; left: 3px; right: 3px; top: 2px; height: 40%;
      border-radius: 10px 10px 40% 40%; background: linear-gradient(180deg, rgba(255,255,255,.45), transparent); pointer-events: none;
    }
    .ni.on .tile { transform: translateY(-1px); filter: brightness(1.05); }
    .lb { flex: 1; min-width: 0; }
    .nb {
      min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
      background: #e11d48; color: #fff; font-size: 0.65rem; font-weight: 800;
      display: grid; place-items: center;
    }
    .safe-card {
      margin: 0.4rem; padding: 0.8rem; border-radius: 14px;
      background: rgba(255,255,255,.55); border: 1px solid rgba(255,255,255,.85);
    }
    .safe-card strong { font-size: 0.82rem; }
    .safe-card p { margin: 0.25rem 0 0.35rem; font-size: 0.72rem; color: #64748b; }
    .safe-card a { font-size: 0.78rem; font-weight: 700; color: #12b76a; text-decoration: none; }
    .main { flex: 1; min-width: 0; padding: 0.15rem 0.15rem 1rem; }
    .bot {
      position: sticky; bottom: 0; z-index: 40; display: flex;
      margin: 0 0.55rem calc(0.3rem + env(safe-area-inset-bottom));
      border-radius: 18px; padding: 0.3rem 0.2rem;
    }
    .driver-pinned-ride-pill {
      position: fixed;
      bottom: calc(4.75rem + env(safe-area-inset-bottom));
      left: 12px;
      right: 12px;
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 18px rgba(18, 183, 106, 0.45);
      display: flex;
      align-items: center;
      justify-content: space-between;
      text-decoration: none;
      font-weight: 700;
      font-size: 0.92rem;
      z-index: 999;
    }
    .dprp-pulse { font-size: 1.15rem; }
    .dprp-arrow { font-size: 1.25rem; }
    .tab {
      position: relative; flex: 1; min-width: 0; min-height: 54px; border: 0; background: transparent; cursor: pointer;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.1rem;
      font-size: 0.62rem; font-weight: 700; color: #94a3b8; text-decoration: none; border-radius: 12px;
      padding: 2px 2px;
    }
    .tab span:last-child {
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%;
    }
    .tab.on { color: #0d9f6e; background: rgba(18,183,106,.1); }
    .btile {
      width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center;
      background: linear-gradient(145deg, #f8fafc, #e2e8f0); color: #64748b;
    }
    .tab.on .btile {
      background: linear-gradient(145deg, #4ade80, #16a34a); color: #fff;
      box-shadow: 0 4px 10px rgba(22,163,74,.3);
    }
    .bb {
      position: absolute; top: 6px; right: calc(50% - 18px); min-width: 14px; height: 14px;
      padding: 0 3px; border-radius: 999px; background: #e11d48; color: #fff;
      font-size: 0.58rem; font-weight: 800; display: grid; place-items: center;
    }
    /* REQUIREMENTS 9 & 10: SLIDING DRAWER */
    .drawer-scrim {
      position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
      z-index: 1050; animation: scrimFade 0.22s ease-out;
    }
    .right-drawer {
      position: fixed; top: 0; right: 0; bottom: 0;
      width: min(80vw, 360px); background: #ffffff;
      box-shadow: -8px 0 32px rgba(15, 23, 42, 0.16);
      z-index: 1060; display: flex; flex-direction: column;
      animation: drawerSlide 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .right-drawer.driver-drawer {
      left: 0; right: auto;
      box-shadow: 8px 0 32px rgba(15, 23, 42, 0.16);
      animation: drawerSlideLeft 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes drawerSlideLeft {
      from { transform: translateX(-100%); }
      to { transform: translateX(0); }
    }
    .drawer-driver-header {
      display: flex; align-items: center; gap: 0.85rem;
      padding: 1.25rem 1.15rem; border-bottom: 1px solid #f1f5f9; background: #f8fafc;
      cursor: pointer; text-decoration: none; color: inherit; transition: background 0.15s ease;
    }
    .drawer-driver-header:hover { background: #f1f5f9; }
    .ddh-avatar {
      width: 48px; height: 48px; border-radius: 50%;
      background: linear-gradient(145deg, #34d399, #12b76a);
      color: #fff; display: grid; place-items: center;
      font-weight: 800; font-size: 1.1rem; flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.25);
    }
    .ddh-info { flex: 1; min-width: 0; }
    .ddh-name {
      display: block; font-size: 1rem; font-weight: 800; color: #0f172a;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .ddh-rating { display: flex; align-items: center; gap: 0.25rem; margin-top: 0.2rem; font-size: 0.8rem; }
    .ddh-stars { color: #f59e0b; font-size: 0.85rem; }
    .ddh-score { font-weight: 800; color: #0f172a; }
    .ddh-count { color: #64748b; font-weight: 600; }
    .ddh-chevron { flex-shrink: 0; display: grid; place-items: center; }

    .bot.driver-bot {
      display: flex; justify-content: stretch; align-items: center; padding: 0.35rem 0.25rem calc(0.35rem + env(safe-area-inset-bottom));
    }
    .bot .drv-tab {
      flex: 1 1 0; min-width: 0; padding: 0.35rem 0.1rem; text-align: center;
    }
    .bot .drv-tab .tab-label {
      font-size: 0.70rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;
      display: block;
    }
    .bot .drv-tab.on {
      color: #12b76a;
    }
    .bot .drv-tab.on .btile {
      background: #ecfdf5; color: #12b76a; border-radius: 999px;
      padding: 2px 12px;
    }
    .drawer-header {
      display: flex; align-items: center; justify-content: space-between;
      gap: 0.75rem; padding: 1.25rem 1.15rem; border-bottom: 1px solid #f1f5f9; background: #f8fafc;
    }
    .drawer-user { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
    .drawer-user .av {
      width: 44px; height: 44px; border-radius: 50%;
      background: linear-gradient(145deg, #34d399, #12b76a);
      color: #fff; display: grid; place-items: center; font-weight: 800; font-size: 1rem; flex-shrink: 0;
    }
    .drawer-user-info strong {
      display: block; font-size: 0.95rem; color: #0f172a;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 170px;
    }
    .drawer-role-badge {
      display: inline-block; font-size: 0.7rem; font-weight: 800;
      text-transform: uppercase; color: #047857; background: #ecfdf5;
      padding: 0.15rem 0.5rem; border-radius: 999px; margin-top: 0.2rem;
    }
    .drawer-close-btn {
      width: 36px; height: 36px; border-radius: 50%;
      border: 1px solid #e2e8f0; background: #fff; font-size: 1rem; font-weight: 700;
      color: #64748b; cursor: pointer; display: grid; place-items: center;
      transition: all 0.15s ease; flex-shrink: 0;
    }
    .drawer-close-btn:hover { background: #f1f5f9; color: #0f172a; }
    .drawer-scroll { flex: 1; overflow-y: auto; padding: 0.75rem 0.5rem; }
    .drawer-nav { display: flex; flex-direction: column; gap: 0.25rem; }
    .drawer-item {
      display: flex; align-items: center; gap: 0.85rem; padding: 0.75rem 0.9rem;
      border-radius: 12px; text-decoration: none; color: #334155;
      font-weight: 700; font-size: 0.92rem; transition: all 0.15s ease;
    }
    .drawer-item:hover { background: #f8fafc; color: #12b76a; }
    .drawer-item.active { background: #ecfdf5; color: #047857; }
    .drawer-item-icon { width: 24px; height: 24px; display: grid; place-items: center; flex-shrink: 0; }
    .drawer-item-label { flex: 1; }
    .drawer-item-badge {
      background: #12b76a; color: #fff; font-size: 0.72rem; font-weight: 800;
      padding: 0.15rem 0.45rem; border-radius: 999px;
    }
    .drawer-footer { padding: 1rem; border-top: 1px solid #f1f5f9; background: #ffffff; }
    .drawer-logout-btn {
      width: 100%; min-height: 44px; border: 1.5px solid #fecdd3;
      border-radius: 999px; background: #ffffff; color: #dc2626;
      font-weight: 700; font-size: 0.9rem; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem;
      transition: all 0.2s ease;
    }
    .drawer-logout-btn:hover { background: #fee2e2; border-color: #fca5a5; }
    @keyframes scrimFade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes drawerSlide { from { transform: translateX(100%); } to { transform: translateX(0); } }
    .driver-match-toast {
      position: fixed; top: 5rem; right: 1.5rem; z-index: 1050; max-width: 400px; width: calc(100vw - 2rem);
      background: rgba(255, 255, 255, 0.98); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      border: 1.5px solid #12b76a; border-radius: 20px; padding: 1.1rem 1.25rem;
      box-shadow: 0 16px 48px rgba(18, 183, 106, 0.22), 0 4px 16px rgba(15, 23, 42, 0.1);
      display: flex; flex-direction: column; gap: 0.45rem; animation: slideDown 0.3s ease-out;
    }
    @keyframes slideDown { from { opacity: 0; transform: translateY(-16px); } to { opacity: 1; transform: translateY(0); } }
    .dmt-head { display: flex; justify-content: space-between; align-items: center; }
    .dmt-title { font-size: 0.95rem; font-weight: 800; color: #027a48; }
    .dmt-timer-close { display: flex; align-items: center; gap: 0.5rem; }
    .dmt-timer { font-size: 0.8rem; font-weight: 700; color: #dc2626; background: #fef2f2; padding: 0.15rem 0.5rem; border-radius: 999px; }
    .dmt-close { background: none; border: none; font-size: 1rem; color: #94a3b8; cursor: pointer; padding: 0.2rem; }
    .dmt-close:hover { color: #0f172a; }
    .dmt-passenger { font-size: 0.9rem; font-weight: 700; color: #0f172a; }
    .dmt-route { font-size: 0.82rem; color: #475569; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dmt-meta { display: flex; align-items: center; gap: 0.45rem; font-size: 0.82rem; color: #027a48; }
    .dmt-dot { color: #cbd5e1; }
    .dmt-actions { display: flex; gap: 0.6rem; margin-top: 0.35rem; }
    .dmt-btn {
      flex: 1; padding: 0.55rem 0.8rem; border-radius: 999px; font-size: 0.82rem; font-weight: 700;
      cursor: pointer; text-align: center; border: none; transition: all 0.15s ease;
    }
    .dmt-btn.outline { background: #f0fdf4; border: 1.5px solid #12b76a; color: #027a48; }
    .dmt-btn.outline:hover { background: #dcfce7; }
    .dmt-btn.primary { background: linear-gradient(180deg, #34d399 0%, #12b76a 100%); color: #fff; box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3); }
    .dmt-btn.primary:hover { filter: brightness(1.05); }
    .dmt-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    @media (max-width: 640px) {
      .driver-match-toast { top: calc(4.25rem + env(safe-area-inset-top)); right: 1rem; left: 1rem; width: auto; max-width: none; }
    }

    .toast {
      position: fixed; right: 1rem; bottom: 1rem; z-index: 100; max-width: 320px;
      padding: 0.85rem 1rem; border-radius: 14px; background: rgba(15,23,42,.92); color: #fff;
      box-shadow: 0 12px 40px rgba(0,0,0,.25); cursor: pointer; display: flex; flex-direction: column; gap: 0.25rem;
    }
    .toast strong { font-size: 0.85rem; }
    .toast span { font-size: 0.78rem; opacity: 0.9; }

    .live-offer-scrim {
      position: fixed; inset: 0; z-index: 2500;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      display: flex; align-items: flex-end; justify-content: center;
      padding: 1rem;
      animation: scrimFade 0.2s ease-out;
    }
    @media (min-width: 640px) {
      .live-offer-scrim { align-items: center; }
    }
    .live-offer-dialog {
      background: rgba(255, 255, 255, 0.98);
      border-radius: 24px;
      border: 1.5px solid rgba(18, 183, 106, 0.25);
      box-shadow: 0 25px 60px rgba(15, 23, 42, 0.25), 0 0 0 1px rgba(18, 183, 106, 0.15);
      max-width: 480px; width: 100%;
      padding: 1.5rem; display: flex; flex-direction: column; gap: 1rem;
      animation: slideUpModal 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes slideUpModal {
      from { transform: translateY(30px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    .live-offer-header {
      display: flex; align-items: center; justify-content: space-between;
    }
    .live-hdr-right {
      display: flex; align-items: center; gap: 8px;
    }
    .more-requests-link {
      font-size: 11px; font-weight: 700; color: #12b76a;
      text-decoration: underline; cursor: pointer;
    }
    .more-requests-link:hover {
      color: #027a48;
    }
    .live-pulse-badge {
      display: inline-flex; align-items: center; gap: 8px;
      color: #027a48; font-weight: 800; font-size: 0.95rem;
    }
    .offer-countdown-text {
      font-size: 1.1rem; font-weight: 800; color: #12b76a;
      font-variant-numeric: tabular-nums;
      background: #ecfdf5; padding: 4px 10px; border-radius: 999px;
    }
    .offer-countdown-bar {
      width: 100%; height: 6px; background: #e2e8f0; border-radius: 999px; overflow: hidden;
    }
    .offer-countdown-fill {
      height: 100%; background: linear-gradient(90deg, #12b76a, #10b981);
      transition: width 1s linear;
      border-radius: 999px;
    }
    .offer-passenger-row {
      display: flex; align-items: center; gap: 12px;
      padding: 10px 14px; background: #f8fafc; border-radius: 16px; border: 1px solid #f1f5f9;
    }
    .offer-eta-bar {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .eta-pill {
      font-size: 11px;
      font-weight: 700;
      color: #027a48;
      background: #ecfdf5;
      padding: 3px 12px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: 1px solid #a7f3d0;
    }
    .offer-p-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      color: #64748b;
    }
    .gender-pill {
      background: #f1f5f9;
      color: #475569;
      font-size: 11px;
      padding: 1px 8px;
      border-radius: 999px;
    }
    .mini-map-preview {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 8px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mini-map-svg {
      width: 100%;
      height: 34px;
      overflow: visible;
    }
    .mini-map-labels {
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
    }
    .map-label-pickup {
      color: #027a48;
      max-width: 48%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-label-dropoff {
      color: #dc2626;
      max-width: 48%;
      text-align: right;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fare-main {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .fee-badge {
      font-size: 11px;
      font-weight: 700;
      background: rgba(18, 183, 106, 0.15);
      color: #027a48;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .wallet-error-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .w-err-hdr {
      display: flex;
      align-items: center;
      gap: 8px;
      color: #b91c1c;
      font-size: 13px;
    }
    .wallet-error-banner p {
      margin: 0;
      font-size: 12px;
      color: #7f1d1d;
    }
    .btn-recharge-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      font-size: 13px;
      border-radius: 999px;
      text-decoration: none;
      margin-top: 4px;
    }
    .btn-recharge-pill:hover {
      background: #0ea35c;
    }
    .offer-route-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: #64748b;
      padding-top: 4px;
      border-top: 1px solid #f1f5f9;
    }
    .offer-payment-highlight-pill {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 14px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #027a48;
      font-size: 14px;
    }
    .offer-payment-highlight-pill.online {
      background: #eff6ff;
      border-color: #bfdbfe;
      color: #1d4ed8;
    }
    .offer-av {
      width: 44px; height: 44px; border-radius: 50%;
      background: linear-gradient(135deg, #12b76a, #059669);
      color: #fff; font-weight: 800; font-size: 1.1rem;
      display: grid; place-items: center; flex-shrink: 0;
    }
    .offer-p-info {
      flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px;
    }
    .offer-p-info strong { font-size: 0.95rem; color: #0f172a; }
    .offer-p-info span { font-size: 0.78rem; color: #64748b; }
    .offer-payment-badge-pill {
      font-size: 0.85rem; font-weight: 700; color: #027a48;
      background: #ecfdf5; padding: 6px 12px; border-radius: 999px;
      border: 1px solid #a7f3d0; white-space: nowrap;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .offer-payment-badge-pill.online {
      color: #1d4ed8; background: #eff6ff; border-color: #bfdbfe;
    }
    .offer-fare-badge {
      font-size: 1.05rem; font-weight: 800; color: #027a48;
      background: #ecfdf5; padding: 6px 12px; border-radius: 12px;
      border: 1px solid #a7f3d0; white-space: nowrap;
    }
    .offer-route-card {
      display: flex; flex-direction: column; gap: 8px;
      padding: 12px 14px; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0;
    }
    .offer-point {
      display: flex; align-items: flex-start; gap: 10px;
    }
    .offer-dot.pickup { color: #12b76a; font-size: 1rem; line-height: 1.2; }
    .offer-dot.dropoff { font-size: 0.95rem; }
    .offer-addr-col {
      display: flex; flex-direction: column; gap: 1px; min-width: 0;
    }
    .offer-addr-col small { font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase; }
    .offer-addr-col strong { font-size: 0.88rem; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .offer-route-divider {
      height: 1px; background: #f1f5f9; margin-left: 20px;
    }
    .offer-meta-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 4px; font-size: 0.82rem; font-weight: 600; color: #64748b;
    }
    .offer-actions {
      display: flex; gap: 12px; margin-top: 4px;
    }
    .btn-offer-decline {
      flex: 0 0 35%; min-height: 44px; border-radius: 999px;
      border: 1.5px solid #cbd5e1; background: #ffffff;
      color: #64748b; font-weight: 700; font-size: 0.92rem;
      cursor: pointer; transition: all 0.2s ease;
    }
    .btn-offer-decline:hover {
      background: #f1f5f9; color: #334155; border-color: #94a3b8;
    }
    .btn-offer-accept {
      flex: 0 0 calc(65% - 12px); min-height: 44px; border-radius: 999px;
      border: none; background: #12b76a;
      color: #ffffff; font-weight: 800; font-size: 0.95rem;
      cursor: pointer; box-shadow: 0 4px 14px rgba(18, 183, 106, 0.4);
      transition: all 0.2s ease;
    }
    .btn-offer-accept:hover {
      background: #0fa45d;
      transform: translateY(-1px);
    }
    .btn-offer-accept:disabled {
      opacity: 0.6; cursor: not-allowed; transform: none;
    }

    .mob { display: none !important; }
    .desk { display: flex; }

    @media (max-width: 991px) {
      .desk { display: none !important; }
      .desk-only { display: none !important; }
      .mob { display: flex !important; }
      .side { display: none !important; }
      .body { padding: 0.5rem 0.55rem 0; }
      .main { padding-bottom: calc(4.75rem + env(safe-area-inset-bottom)); }
      .top {
        margin: 0.4rem 0.5rem 0;
        padding: 0.35rem 0.55rem;
        gap: 0.35rem;
      }
      .bn small { display: none; }
      .bn strong { font-size: 0.88rem; max-width: 9.5rem; }
    }

    @media (max-width: 767px) {
      .brand .bn {
        display: none !important;
      }
      .top {
        margin: 0.35rem 0.4rem 0;
        padding: 0.35rem 0.5rem;
        gap: 6px !important;
      }
      .tl {
        gap: 6px !important;
        flex-shrink: 0 !important;
      }
      .tr {
        gap: 6px !important;
        flex-shrink: 0 !important;
      }
      .live-text {
        display: none !important;
      }
      .sos-btn {
        padding: 6px 12px !important;
        min-height: 44px !important;
        font-size: 12px !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 4px !important;
        border-radius: 999px !important;
      }
      .sos-text {
        display: inline !important;
        font-weight: 800 !important;
      }
      .role-pill {
        padding: 3px 8px !important;
        font-size: 11px !important;
        flex-shrink: 0 !important;
      }
      .avail-pill {
        min-height: 44px;
        padding: 4px 10px;
        font-size: 12px;
      }
    }
    @media (min-width: 992px) {
      .bot { display: none !important; }
      .mask, .sheet { display: none !important; }
    }
  `]
})
export class AppShellComponent implements OnInit, OnDestroy {
  private auth = inject(AuthService);
  private router = inject(Router);
  private http = inject(HttpClient);
  private unifiedGeo = inject(UnifiedGeoService);
  private signalR = inject(SignalRService);
  private drawerService = inject(DrawerService);
  private driverState = inject(DriverStateService);

  unread = signal(0);
  rideUnread = signal(0);
  chatUnread = signal(0);
  hubState = this.signalR.connectionState;
  private recentToastKeys = new Map<string, number>();
  toast = signal<{ title: string; body: string } | null>(null);
  drawerOpen = this.drawerService.isOpen;
  isOnline = this.driverState.isOnline;
  hasActiveRide = this.driverState.hasActiveRide;
  driverRating = signal(5.0);
  driverRidesCount = signal(18);

  homeLink = computed(() => {
    if (this.isDriver()) return '/driver/requests';
    if (this.isAdmin()) return '/admin/dashboard';
    return '/app/find-ride';
  });

  isDriverWorkspaceRoute = computed(() => {
    const url = this.router.url;
    return this.isDriver() && (
      url.includes('/driver/requests') ||
      url.includes('/driver/performance') ||
      url.includes('/driver/wallet') ||
      url.includes('/driver/settings') ||
      url.includes('/driver/trip/new')
    );
  });

  driverMatchNotification = signal<{
    matchId: string;
    passengerName: string;
    route: string;
    fare?: number;
    paymentMethod?: string;
    gender?: string;
    secondsLeft: number;
  } | null>(null);
  driverMatchAccepting = signal(false);
  private matchTimer: any = null;

  incomingLiveOffer = signal<any | null>(null);
  offerSecondsRemaining = signal(30);
  offerAccepting = signal(false);
  offerWalletInsufficient = signal(false);
  pendingRequests = signal<any[]>([]);
  private offerInterval: any = null;

  private subs: Subscription[] = [];
  private api = environment.apiUrl;

  async ngOnInit(): Promise<void> {
    this.refreshUnread();
    if (this.isDriver()) {
      this.loadDriverAvailability();
    }
    try {
      await this.signalR.connect();
    } catch {
      setTimeout(() => {
        if (this.auth.getAccessToken() && this.signalR.connectionState() === 'disconnected') {
          void this.signalR.connect().catch(() => {});
        }
      }, 3000);
    }

    this.subs.push(
      this.signalR.reconnected$.subscribe(() => {
        this.refreshUnread();
        if (this.isDriver()) {
          this.loadDriverAvailability();
          this.checkActiveTrip();
        }
      })
    );

    this.subs.push(
      this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e: any) => {
        this.drawerOpen.set(false);
        const url = String(e.urlAfterRedirects || e.url || '');
        if (url.includes('/notifications')) this.refreshUnread();
        if (url.includes('/rides')) this.rideUnread.set(0);
        if (url.includes('/chat')) this.chatUnread.set(0);
      })
    );

    this.subs.push(
      this.signalR.userNotification$.subscribe((n: any) => {
        const key = `un:${n?.id || n?.Id || ''}:${n?.title || n?.Title || ''}:${n?.body || n?.Body || n?.message || ''}`;
        if (this.isDuplicateToast(key)) return;
        this.unread.update((c) => c + 1);
        this.bumpTypeBadges(n);
        this.checkMatchNotification(n);
        this.showShellToast(
          n?.title || n?.Title || 'Notification',
          n?.body || n?.Body || n?.message || ''
        );
      })
    );

    this.subs.push(
      this.signalR.notification$.subscribe((n: any) => {
        const key = `rn:${n?.rideId || ''}:${n?.type || ''}:${n?.title || n?.Title || ''}:${n?.message || ''}`;
        if (this.isDuplicateToast(key)) return;
        this.unread.update((c) => c + 1);
        this.rideUnread.update((c) => c + 1);
        this.checkMatchNotification(n);
        this.showShellToast(
          n?.title || n?.Title || 'Ride update',
          n?.body || n?.Body || n?.message || ''
        );
      })
    );

    this.subs.push(
      this.signalR.sosAlert$.subscribe((sos: any) => {
        if (!this.isAdmin()) return;
        this.unread.update((c) => c + 1);
        this.showShellToast('SOS Emergency Alert', sos?.userName ? `${sos.userName} triggered an SOS alert` : 'New active SOS alert');
      }),
      this.signalR.supportTicketUpdated$.subscribe((t: any) => {
        this.unread.update((c) => c + 1);
        this.showShellToast('Support Update', t?.subject ? `Ticket updated: ${t.subject}` : 'Support ticket updated');
      }),
      this.signalR.driverStatusUpdated$.subscribe((d: any) => {
        if (this.isDriver()) {
          this.loadDriverAvailability();
        }
        this.showShellToast('Account Status Updated', d?.message || `Status: ${d?.status || 'Updated'}`);
      })
    );

    this.subs.push(
      this.signalR.chatMessage$.subscribe(() => {
        this.chatUnread.update((c) => c + 1);
      })
    );

    this.subs.push(
      this.signalR.liveRideOffer$.subscribe((offer: any) => {
        if (!this.isDriver()) return;
        this.playAudioChime();
        this.incomingLiveOffer.set(offer);
        this.offerSecondsRemaining.set(offer.secondsRemaining || 30);
        if (this.offerInterval) clearInterval(this.offerInterval);
        this.offerInterval = setInterval(() => {
          const current = this.offerSecondsRemaining();
          if (current <= 1) {
            clearInterval(this.offerInterval);
            this.incomingLiveOffer.set(null);
          } else {
            this.offerSecondsRemaining.set(current - 1);
          }
        }, 1000);
      })
    );

    this.subs.push(
      this.signalR.offerExpired$.subscribe((exp: any) => {
        if (this.incomingLiveOffer()?.sessionId === exp?.sessionId) {
          if (this.offerInterval) clearInterval(this.offerInterval);
          this.incomingLiveOffer.set(null);
        }
      })
    );

    this.subs.push(
      this.signalR.dispatchCancelled$.subscribe((can: any) => {
        if (this.incomingLiveOffer()?.sessionId === can?.sessionId) {
          if (this.offerInterval) clearInterval(this.offerInterval);
          this.incomingLiveOffer.set(null);
        }
      })
    );

    this.subs.push(
      this.signalR.rideRequestReceived$.subscribe((req: any) => {
        if (!this.isDriver() || !this.isOnline()) return;
        this.handleIncomingRequest(req);
      })
    );

    this.subs.push(
      this.signalR.rideRequestTaken$.subscribe((taken: any) => {
        this.handleRequestTaken(taken);
      })
    );
  }

  ngOnDestroy(): void {
    if (this.offerInterval) clearInterval(this.offerInterval);
    if (this.sosPingInterval) clearInterval(this.sosPingInterval);
    this.subs.forEach((s) => s.unsubscribe());
  }

  @HostListener('window:resize') onResize(): void {
    if (typeof window !== 'undefined' && window.innerWidth >= 992) this.drawerOpen.set(false);
  }

  private isDuplicateToast(key: string): boolean {
    const now = Date.now();
    const prev = this.recentToastKeys.get(key);
    if (prev && now - prev < 3000) return true;
    this.recentToastKeys.set(key, now);
    if (this.recentToastKeys.size > 50) {
      for (const [k, t] of this.recentToastKeys.entries()) {
        if (now - t > 10000) this.recentToastKeys.delete(k);
      }
    }
    return false;
  }

  private showShellToast(title: string, body: string): void {
    this.toast.set({ title, body });
    setTimeout(() => this.toast.set(null), 6000);
  }

  private bumpTypeBadges(n: any): void {
    const t = `${n?.type || ''} ${n?.title || ''} ${n?.body || ''} ${n?.message || ''}`.toLowerCase();
    if (t.includes('chat') || t.includes('message')) {
      this.chatUnread.update((c) => c + 1);
    } else if (
      t.includes('ride') || t.includes('match') || t.includes('driver') ||
      t.includes('passenger') || t.includes('arriv') || t.includes('confirm')
    ) {
      this.rideUnread.update((c) => c + 1);
    }
  }

  private checkMatchNotification(n: any): void {
    if (!n) return;
    const title = String(n.title || n.Title || '').toLowerCase();
    const type = String(n.type || n.Type || '').toLowerCase();
    const isMatch = type.includes('match') || type.includes('request') || title.includes('request') || title.includes('match') || !!n.matchId || !!n.MatchId || !!n.data?.matchId || !!n.data?.MatchId;
    const matchId = n.matchId || n.MatchId || n.data?.matchId || n.data?.MatchId;
    if (isMatch && matchId && this.isDriver()) {
      this.triggerDriverMatch({
        matchId: String(matchId),
        passengerName: n.passengerName || n.PassengerName || n.userName || 'Passenger',
        route: n.route || (n.pickupAddress && n.dropoffAddress ? `${n.pickupAddress} → ${n.dropoffAddress}` : (n.body || n.Body || 'Wants to join your route')),
        fare: n.fare || n.Fare || n.fareAmount || n.FareAmount,
        paymentMethod: n.paymentMethod || n.PaymentMethod || 'Cash',
        gender: n.gender || n.Gender || n.allowedGender || n.passengerGender
      });
    }
  }

  triggerDriverMatch(info: any): void {
    if (this.matchTimer) clearInterval(this.matchTimer);
    this.driverMatchNotification.set({ ...info, secondsLeft: 60 });
    this.matchTimer = setInterval(() => {
      const cur = this.driverMatchNotification();
      if (!cur || cur.secondsLeft <= 1) {
        this.dismissDriverMatch();
      } else {
        this.driverMatchNotification.set({ ...cur, secondsLeft: cur.secondsLeft - 1 });
      }
    }, 1000);
  }

  dismissDriverMatch(): void {
    if (this.matchTimer) {
      clearInterval(this.matchTimer);
      this.matchTimer = null;
    }
    this.driverMatchNotification.set(null);
  }

  viewDriverMatchDetails(): void {
    const cur = this.driverMatchNotification();
    if (!cur) return;
    this.dismissDriverMatch();
    this.router.navigate(['/app/rides/request', cur.matchId]);
  }

  acceptDriverMatch(): void {
    const cur = this.driverMatchNotification();
    if (!cur) return;
    this.driverMatchAccepting.set(true);
    this.http.post<any>(`${this.api}/matches/${cur.matchId}/accept`, {}).subscribe({
      next: (res) => {
        this.driverMatchAccepting.set(false);
        const rideId = res?.data?.rideId || res?.rideId || cur.matchId;
        this.dismissDriverMatch();
        this.toast.set({ title: '✓ Ride Accepted', body: 'Ride started with passenger' });
        setTimeout(() => this.toast.set(null), 4000);
        this.router.navigate(['/app/rides', rideId]);
      },
      error: (err) => {
        this.driverMatchAccepting.set(false);
        this.toast.set({ title: 'Accept Failed', body: err?.error?.message || 'Could not accept ride' });
        setTimeout(() => this.toast.set(null), 4000);
      }
    });
  }

  getEstimatedArrivalMin(distKm: number): number {
    return Math.max(2, Math.round((distKm || 1.5) * 2.5));
  }

  private playAudioChime(): void {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.55);
    } catch { }
  }

  hasActiveTrip = signal<boolean>(false);

  checkActiveTrip(): void {
    if (!this.isDriver()) return;
    this.http.get<any>(`${this.api}/driver/active-ride`).subscribe({
      next: (res) => {
        this.hasActiveTrip.set(!!res?.data);
      },
      error: () => this.hasActiveTrip.set(false)
    });
  }

  handleIncomingRequest(req: any): void {
    if (!req) return;
    if (req.showPopup === false || req.isOnActiveRoute === false) return;
    // DriverRequestsComponent renders the dedicated incoming pop-up on /driver/requests
    if (this.router.url.includes('/driver/requests')) return;
    const reqId = req.id || req.requestId;
    if (!reqId) return;

    this.pendingRequests.update(list => {
      const exists = list.some(r => (r.id || r.requestId) === reqId);
      if (exists) return list;
      return [...list, req];
    });

    // Best request: nearest pickup (distanceKm), ties broken by newest requestedTime
    const sorted = [...this.pendingRequests()].sort((a, b) => {
      const distA = a.distanceKm ?? 999;
      const distB = b.distanceKm ?? 999;
      if (distA !== distB) return distA - distB;
      const timeA = new Date(a.requestedTime || a.createdAt || 0).getTime();
      const timeB = new Date(b.requestedTime || b.createdAt || 0).getTime();
      return timeB - timeA;
    });

    const best = sorted[0];
    if (best) {
      this.playAudioChime();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try { navigator.vibrate([200, 100, 200]); } catch { }
      }
      this.offerWalletInsufficient.set(false);
      this.incomingLiveOffer.set(best);
      this.startOfferCountdown(30);
    }
  }

  handleRequestTaken(taken: any): void {
    const takenId = taken?.requestId || taken?.id;
    if (!takenId) return;

    this.pendingRequests.update(list => list.filter(r => (r.id || r.requestId) !== takenId));
    const cur = this.incomingLiveOffer();
    if (cur && (cur.id === takenId || cur.requestId === takenId)) {
      if (this.offerInterval) clearInterval(this.offerInterval);
      this.incomingLiveOffer.set(null);
      this.toast.set({ title: 'Request taken', body: 'This request was just accepted by another driver.' });
      setTimeout(() => this.toast.set(null), 4000);
    }
  }

  startOfferCountdown(seconds = 30): void {
    this.offerSecondsRemaining.set(seconds);
    if (this.offerInterval) clearInterval(this.offerInterval);
    this.offerInterval = setInterval(() => {
      const current = this.offerSecondsRemaining();
      if (current <= 1) {
        clearInterval(this.offerInterval);
        // Timing out = skip, request stays visible in the list
        this.incomingLiveOffer.set(null);
      } else {
        this.offerSecondsRemaining.set(current - 1);
      }
    }, 1000);
  }

  skipOffer(): void {
    if (this.offerInterval) clearInterval(this.offerInterval);
    this.offerWalletInsufficient.set(false);
    this.incomingLiveOffer.set(null);
  }

  acceptLiveOffer(): void {
    if (!this.isDriver()) return;
    const offer = this.incomingLiveOffer();
    if (!offer) return;
    this.offerAccepting.set(true);

    const reqId = offer.id || offer.requestId;
    if (reqId) {
      this.http.post<any>(`${this.api}/ride-requests/${reqId}/accept`, {}).subscribe({
        next: (res) => {
          this.offerAccepting.set(false);
          if (this.offerInterval) clearInterval(this.offerInterval);
          this.pendingRequests.update(list => list.filter(r => (r.id || r.requestId) !== reqId));
          this.incomingLiveOffer.set(null);
          this.hasActiveTrip.set(true);
          this.toast.set({ title: 'Ride accepted!', body: `Proceed to pickup point: ${offer.pickupAddress}` });
          setTimeout(() => this.toast.set(null), 5000);
          const rideId = res?.data?.rideId || res?.rideId;
          if (rideId) {
            this.router.navigate(['/app/rides', rideId]);
          } else {
            this.router.navigate(['/driver/profile']);
          }
        },
        error: (err) => {
          this.offerAccepting.set(false);
          if (err?.status === 402 || err?.error?.code === 'WALLET_INSUFFICIENT') {
            this.offerWalletInsufficient.set(true);
          } else if (err?.status === 409 || err?.error?.code === 'RIDE_ALREADY_TAKEN') {
            if (this.offerInterval) clearInterval(this.offerInterval);
            this.pendingRequests.update(list => list.filter(r => (r.id || r.requestId) !== reqId));
            this.incomingLiveOffer.set(null);
            this.toast.set({ title: 'Ride taken', body: 'This request was already accepted by another driver.' });
            setTimeout(() => this.toast.set(null), 4000);
          } else {
            this.toast.set({ title: 'Accept failed', body: err?.error?.message || 'Could not accept ride offer' });
            setTimeout(() => this.toast.set(null), 4000);
          }
        }
      });
      return;
    }

    if (offer.sessionId) {
      this.http.post<any>(`${this.api}/rides/live-dispatch/${offer.sessionId}/accept`, {}).subscribe({
        next: (res) => {
          this.offerAccepting.set(false);
          if (this.offerInterval) clearInterval(this.offerInterval);
          this.incomingLiveOffer.set(null);
          this.hasActiveTrip.set(true);
          this.toast.set({ title: 'Ride accepted!', body: `Proceed to pickup point: ${offer.pickupAddress}` });
          setTimeout(() => this.toast.set(null), 5000);
          this.router.navigate(['/driver/active-ride']);
        },
        error: (err) => {
          this.offerAccepting.set(false);
          this.toast.set({ title: 'Accept failed', body: err?.error?.message || 'Could not accept ride offer' });
          setTimeout(() => this.toast.set(null), 4000);
        }
      });
    }
  }

  declineLiveOffer(): void {
    if (!this.isDriver()) return;
    const offer = this.incomingLiveOffer();
    if (!offer) return;
    const reqId = offer.id || offer.requestId;
    if (reqId) {
      this.http.post<any>(`${this.api}/ride-requests/${reqId}/decline`, {}).subscribe({
        next: () => this.skipOffer(),
        error: () => this.skipOffer()
      });
      return;
    }
    if (offer.sessionId) {
      this.http.post<any>(`${this.api}/rides/live-dispatch/${offer.sessionId}/decline`, {}).subscribe({
        next: () => this.skipOffer(),
        error: () => this.skipOffer()
      });
    }
  }

  tabBadge(path: string): number {
    if (path.includes('/rides')) return this.rideUnread();
    if (path.includes('/chat')) return this.chatUnread();
    if (path.includes('/notifications') || path.includes('/alerts')) return this.unread();
    return 0;
  }

  refreshUnread(): void {
    this.http.get<any>(`${this.api}/notifications/unread-count`).subscribe({
      next: (r) => {
        const n = r?.data?.count ?? r?.data ?? r?.count ?? 0;
        this.unread.set(Number(n) || 0);
      },
      error: () => {
        this.http.get<any>(`${this.api}/notifications`).subscribe({
          next: (r) => {
            const list = r?.data ?? r ?? [];
            const arr = Array.isArray(list) ? list : list?.items ?? [];
            this.unread.set(arr.filter((x: any) => !x.isRead).length);
          },
          error: () => {}
        });
      }
    });
  }

  private roles(): string[] {
    const a: any = this.auth;
    const fromSignal = a.roles?.();
    if (Array.isArray(fromSignal)) return fromSignal;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.roles ?? [];
  }

  isAdmin(): boolean { return this.roles().includes('Admin'); }
  isDriver(): boolean {
    if (this.router.url.includes('/driver')) return true;
    if (this.roles().includes('Driver')) return true;
    const stored = localStorage.getItem('rs_user') || localStorage.getItem('user');
    return !!stored && /driver/i.test(stored);
  }

  tabs(): { path: string; label: string; icon: string }[] {
    const isDrv = this.isDriver();
    const items: { path: string; label: string; icon: string }[] = [];
    if (isDrv) {
      items.push({ path: '/driver/dashboard', label: 'Dashboard', icon: 'grid' });
      items.push({ path: '/driver/requests', label: 'Requests', icon: 'list' });
      items.push({ path: '/driver/performance', label: 'Performance', icon: 'grid' });
      items.push({ path: '/driver/wallet', label: 'Wallet', icon: 'wallet' });
      items.push({ path: '/driver/profile', label: 'Profile', icon: 'user' });
      items.push({ path: '/driver/my-rides', label: 'My Rides', icon: 'car' });
      items.push({ path: '/driver/chat', label: 'Chat', icon: 'chat' });
      items.push({ path: '/driver/alerts', label: 'Notifications', icon: 'bell' });
      items.push({ path: '/driver/safety', label: 'Safety', icon: 'shield' });
      items.push({ path: '/driver/settings', label: 'Settings', icon: 'settings' });
      items.push({ path: '/driver/support', label: 'Support', icon: 'headset' });
    } else {
      items.push({ path: '/app/find-ride', label: 'Find ride', icon: 'search' });
      items.push({ path: '/app/history', label: 'History', icon: 'clock' });
      items.push({ path: '/app/chat', label: 'Chat', icon: 'chat' });
      items.push({ path: '/app/notifications', label: 'Alerts', icon: 'bell' });
      items.push({ path: '/app/safety', label: 'Safety', icon: 'shield' });
      items.push({ path: '/app/support', label: 'Support', icon: 'headset' });
      items.push({ path: '/app/faq', label: 'FAQ', icon: 'help-circle' });
      items.push({ path: '/app/profile', label: 'Profile', icon: 'user' });
      items.push({ path: '/app/settings', label: 'Settings', icon: 'settings' });
    }
    if (this.isAdmin()) {
      items.push(
        { path: '/admin/dashboard', label: 'Live Operations', icon: 'activity' },
        { path: '/admin/rides', label: 'Rides & Dispatch', icon: 'car' },
        { path: '/admin/drivers', label: 'Drivers', icon: 'user' },
        { path: '/admin/passengers', label: 'Passengers', icon: 'users' },
        { path: '/admin/payments', label: 'Payments', icon: 'wallet' },
        { path: '/admin/sos', label: 'SOS Command', icon: 'shield' },
        { path: '/admin/support', label: 'Support & FAQ', icon: 'headset' },
        { path: '/admin/settings', label: 'Settings', icon: 'settings' }
      );
    }
    return items;
  }

  drawerTabs(): { path: string; label: string; icon: string }[] {
    if (this.isDriver()) {
      return [
        { path: '/driver/dashboard', label: 'Dashboard', icon: 'grid' },
        { path: '/driver/requests', label: 'Requests', icon: 'list' },
        { path: '/driver/my-rides', label: 'My Rides', icon: 'car' },
        { path: '/driver/chat', label: 'Chat', icon: 'chat' },
        { path: '/driver/performance', label: 'Performance', icon: 'grid' },
        { path: '/driver/wallet', label: 'Wallet', icon: 'wallet' },
        { path: '/driver/alerts', label: 'Notifications', icon: 'bell' },
        { path: '/app/safety', label: 'Safety', icon: 'shield' },
        { path: '/app/settings', label: 'Settings', icon: 'settings' },
        { path: '/app/support', label: 'Support', icon: 'headset' }
      ];
    }
    return this.tabs().filter(t => t.path !== '/app/chat');
  }

  displayName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    if (!u) return 'User';
    const n = `${u.firstName || ''} ${u.lastName || ''}`.trim();
    return n || u.email || 'User';
  }
  shortName(): string { return this.displayName().split(/\s+/)[0] || 'User'; }
  initials(): string {
    return this.displayName().split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase() || '').join('') || 'U';
  }
  roleLabel(): string {
    if (this.isAdmin()) return 'Admin';
    if (this.isDriver()) return 'Driver';
    return 'Passenger';
  }
  showAvailDropdown = signal(false);

  driverIsAvailable(): boolean {
    return this.isOnline();
  }

  toggleAvailabilityDropdown(): void {
    this.showAvailDropdown.update((v) => !v);
  }

  setAvailability(value: boolean): void {
    this.showAvailDropdown.set(false);
    if (!value && this.driverState.hasActiveRide()) {
      this.toast.set({
        title: 'Active Ride in Progress',
        body: 'Finish or cancel your active ride before going offline.'
      });
      setTimeout(() => this.toast.set(null), 4000);
      return;
    }
    this.http.put<any>(`${this.api}/drivers/me/availability`, { isAvailable: value }).subscribe({
      next: () => {
        this.isOnline.set(value);
        this.toast.set({
          title: 'Availability Updated',
          body: value ? '✓ You are online — riders can see you' : 'You are offline'
        });
        setTimeout(() => this.toast.set(null), 3500);
      },
      error: (err) => {
        const msg = err?.error?.message || 'Unable to update availability';
        this.toast.set({
          title: 'Availability Status',
          body: msg
        });
        setTimeout(() => this.toast.set(null), 4000);
      }
    });
  }

  loadDriverAvailability(): void {
    this.http.get<any>(`${this.api}/drivers/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.isOnline.set(!!(d?.isAvailable ?? d?.available));
        if (d?.rating) this.driverRating.set(d.rating);
        if (d?.totalRides ?? d?.ridesCount) this.driverRidesCount.set(d.totalRides ?? d.ridesCount);
      },
      error: () => {}
    });
  }

  toggleOnline(): void {
    const next = !this.isOnline();
    if (!next && this.driverState.hasActiveRide()) {
      this.toast.set({
        title: 'Active Ride in Progress',
        body: 'Finish or cancel your active ride before going offline.'
      });
      setTimeout(() => this.toast.set(null), 4000);
      return;
    }
    if (next) {
      if (this.driverState.walletBalance() <= 0) {
        this.toast.set({ title: 'Low wallet balance', body: 'Wallet balance must be above PKR 0 to go online.' });
        setTimeout(() => this.toast.set(null), 4000);
        return;
      }
    }
    this.driverState.updateAvailability(next).subscribe({
      next: () => {
        this.toast.set({
          title: 'Availability Updated',
          body: next ? 'You are now Online and accepting ride requests.' : 'You are now Offline.'
        });
        setTimeout(() => this.toast.set(null), 3500);
      },
      error: (err) => {
        const msg = err?.error?.message || 'Unable to update availability';
        this.toast.set({
          title: 'Availability Status',
          body: msg
        });
        setTimeout(() => this.toast.set(null), 4000);
      }
    });
  }

  showLogoutModal = signal(false);
  openLogoutModal(): void { this.showLogoutModal.set(true); }
  closeLogoutModal(): void { this.showLogoutModal.set(false); }
  confirmLogout(): void {
    this.showLogoutModal.set(false);
    this.logout();
  }

  showSosModal = signal(false);
  private sosPingInterval: any = null;
  private currentSosId: string | null = null;

  triggerSosImmediate(): void {
    this.showSosModal.set(true);

    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => this.sendSosRequest(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
        () => this.sendSosRequest(33.6844, 73.0479, 10),
        { timeout: 6000, enableHighAccuracy: true }
      );
    } else {
      this.sendSosRequest(33.6844, 73.0479, 10);
    }
  }

  onSosScrimClick(): void {
    // Keep dialog open or allow closing only via "I'm safe"
  }

  private sendSosRequest(lat: number, lng: number, acc?: number): void {
    this.unifiedGeo.reverseGeocode(lat, lng).subscribe((address) => {
      this.http.post<any>(`${this.api}/sos`, {
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        notes: `Immediate SOS triggered near ${address}`
      }).subscribe({
        next: (res) => {
          const id = res?.data?.id ?? res?.id;
          if (id) {
            this.currentSosId = id;
            this.startSosPingInterval();
          }
        },
        error: () => {}
      });
    });
  }

  private startSosPingInterval(): void {
    if (this.sosPingInterval) clearInterval(this.sosPingInterval);
    this.sosPingInterval = setInterval(() => {
      if (!this.currentSosId) return;
      if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition((pos) => {
          this.http.post(`${this.api}/sos/${this.currentSosId}/location`, {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy
          }).subscribe({ error: () => {} });
        }, () => {});
      }
    }, 10000);
  }

  stopAndResolveSos(): void {
    if (this.sosPingInterval) {
      clearInterval(this.sosPingInterval);
      this.sosPingInterval = null;
    }
    if (this.currentSosId) {
      this.http.post(`${this.api}/sos/${this.currentSosId}/cancel-safe`, {}).subscribe({ error: () => {} });
      this.currentSosId = null;
    }
    this.showSosModal.set(false);
  }

  logout(): void {
    try { this.signalR.disconnect?.(); } catch { /* */ }
    this.drawerOpen.set(false);
    (this.auth as any).logout?.();
    this.router.navigateByUrl('/auth');
  }
}
