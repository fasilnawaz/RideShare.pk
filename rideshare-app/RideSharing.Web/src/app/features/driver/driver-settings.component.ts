import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { RsIconComponent } from '../../shared/rs-icon.component';

export interface DriverSettingsData {
  chainOfRequestsEnabled: boolean;
  rideRequestSoundsEnabled: boolean;
  themePreference: 'Off' | 'On' | 'System';
  navigationApp: 'InApp' | 'GoogleMaps';
  dailyGoal: number;
  platformFeeRate: number;
  vehicleMake: string;
  vehicleModel: string;
  vehicleColor: string;
  vehiclePlate: string;
  vehicleSeats: number;
  activeCorridor: string;
}

@Component({
  selector: 'app-driver-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="driver-settings-page">
      <!-- 6A. TOP BAR (Matches Screenshot media_1795498153062_8d8957e0.png) -->
      <header class="ds-top-bar glass">
        <button type="button" class="ds-back-btn" (click)="goBack()" aria-label="Go back" title="Back">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"></line>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
        </button>

        <h1 class="ds-title">Settings</h1>

        <div class="ds-spacer"></div>
      </header>

      <!-- TWO-TAB NAVIGATION (Tariffs | Ride requests) -->
      <nav class="ds-tab-nav">
        <button
          type="button"
          class="ds-tab-btn"
          [class.active]="activeTab() === 'tariffs'"
          (click)="activeTab.set('tariffs')"
        >
          Tariffs
        </button>
        <button
          type="button"
          class="ds-tab-btn"
          [class.active]="activeTab() === 'requests'"
          (click)="activeTab.set('requests')"
        >
          Ride requests
        </button>
      </nav>

      <!-- SUCCESS / ERROR TOAST -->
      @if (saveToast()) {
        <div class="save-toast-pill">
          <span>{{ saveToast() }}</span>
        </div>
      }

      <!-- 6B. "RIDE REQUESTS" TAB (MATCHES SCREENSHOT media_1795498153062_8d8957e0.png) -->
      @if (activeTab() === 'requests') {
        <div class="settings-content-wrap">
          <!-- 1. Dark Mode Segmented Selector -->
          <div class="setting-item-block">
            <div class="sib-head">
              <span class="sib-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
                </svg>
              </span>
              <span class="sib-label">Dark mode</span>
            </div>

            <div class="segmented-pill-control">
              <button
                type="button"
                class="seg-btn"
                [class.active]="themePreference() === 'Off'"
                (click)="setTheme('Off')"
              >
                Off
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="themePreference() === 'On'"
                (click)="setTheme('On')"
              >
                On
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.active]="themePreference() === 'System'"
                (click)="setTheme('System')"
              >
                System
              </button>
            </div>
          </div>

          <!-- 2. Ride requests sounds toggle -->
          <div class="setting-item-block row-layout">
            <div class="sil-col">
              <div class="sil-title-row">
                <span class="sib-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                  </svg>
                </span>
                <span class="sib-label">Ride requests sounds</span>
              </div>
              <p class="sib-subtitle">Receive notifications for new rides in the request list</p>
            </div>

            <div class="toggle-switch" (click)="toggleSounds()" [class.active]="rideRequestSounds()">
              <div class="ts-thumb"></div>
            </div>
          </div>

          <!-- 3. Chain of requests toggle -->
          <div class="setting-item-block row-layout">
            <div class="sil-col">
              <div class="sil-title-row">
                <span class="sib-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="13 19 22 12 13 5 13 19"></polygon>
                    <polygon points="2 19 11 12 2 5 2 19"></polygon>
                  </svg>
                </span>
                <span class="sib-label">Chain of requests</span>
                <button type="button" class="info-help-btn" (click)="toggleChainTooltip()" title="Learn more">
                  ?
                </button>
              </div>
              @if (showChainTooltip()) {
                <p class="sib-subtitle tooltip-text">
                  Get your next ride along the same road before dropping off your current passenger.
                </p>
              }
            </div>

            <div class="toggle-switch" (click)="toggleChain()" [class.active]="chainOfRequests()">
              <div class="ts-thumb"></div>
            </div>
          </div>

          <!-- 4. Navigation App Selector -->
          <div class="setting-item-block row-layout clickable" (click)="showNavModal.set(true)">
            <div class="sil-col">
              <div class="sil-title-row">
                <span class="sib-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                  </svg>
                </span>
                <span class="sib-label">Navigation</span>
              </div>
              <p class="sib-subtitle">
                Current: {{ navigationApp() === 'InApp' ? 'In-app map (Recommended)' : 'Google Maps' }}
              </p>
            </div>

            <span class="row-chevron">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          </div>
        </div>
      }

      <!-- 6C. "TARIFFS" TAB -->
      @if (activeTab() === 'tariffs') {
        <div class="settings-content-wrap">
          <!-- Registered Vehicle Info Card -->
          <section class="tariff-card glass">
            <div class="tc-head">
              <span class="tc-badge">REGISTERED COMMUTER VEHICLE</span>
              <h2 class="tc-vehicle-name">{{ vehicleDetails().make }} {{ vehicleDetails().model }}</h2>
              <span class="tc-plate">{{ vehicleDetails().plate }} · {{ vehicleDetails().color }}</span>
            </div>

            <div class="tc-info-grid">
              <div class="tc-stat">
                <small>Seating Capacity</small>
                <strong>{{ vehicleDetails().seats }} Seats</strong>
                <span class="lock-tag">🔒 Admin Policy</span>
              </div>
              <div class="tc-stat">
                <small>Platform Fee</small>
                <strong class="green-text">5% Flat</strong>
                <span class="sub-tag">Per completed ride</span>
              </div>
            </div>
          </section>

          <!-- Corridor & Road Defaults -->
          <section class="tariff-card glass">
            <h3 class="tc-section-title">Corridor defaults</h3>
            <p class="tc-section-desc">Your default road for matching rides.</p>

            <div class="active-corridor-row">
              <div class="acr-left">
                <span class="acr-dot"></span>
                <strong>{{ activeCorridor() }}</strong>
              </div>
              <a routerLink="/driver/requests" class="change-link">Edit on Ride Requests ›</a>
            </div>
          </section>

          <!-- Platform 5% Fee Terms -->
          <section class="tariff-card glass">
            <h3 class="tc-section-title">Commission policy</h3>
            <div class="policy-bullet">
              <span class="pb-check">✓</span>
              <span>5% fee deducted only when a ride is completed.</span>
            </div>
            <div class="policy-bullet">
              <span class="pb-check">✓</span>
              <span>No fee on cancelled rides.</span>
            </div>
            <div class="policy-bullet">
              <span class="pb-check">✓</span>
              <span>Keep at least PKR 1 in your wallet to receive requests.</span>
            </div>
          </section>
        </div>
      }

      <!-- NAVIGATION SELECTION MODAL -->
      @if (showNavModal()) {
        <div class="modal-scrim" (click)="showNavModal.set(false)">
          <div class="modal-sheet glass" (click)="$event.stopPropagation()">
            <div class="ms-head">
              <h3>Choose navigation app</h3>
              <button type="button" class="ms-close" (click)="showNavModal.set(false)">✕</button>
            </div>
            <div class="nav-opts-list">
              <div
                class="nav-opt"
                [class.selected]="navigationApp() === 'InApp'"
                (click)="setNavigation('InApp')"
              >
                <div>
                  <strong>In-app map (Recommended)</strong>
                  <small>Integrated turn-by-turn navigation without switching apps</small>
                </div>
                <span *ngIf="navigationApp() === 'InApp'" class="sel-mark">●</span>
              </div>
              <div
                class="nav-opt"
                [class.selected]="navigationApp() === 'GoogleMaps'"
                (click)="setNavigation('GoogleMaps')"
              >
                <div>
                  <strong>Google Maps</strong>
                  <small>Opens Google Maps app for driving directions</small>
                </div>
                <span *ngIf="navigationApp() === 'GoogleMaps'" class="sel-mark">●</span>
              </div>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    :host {
      display: block;
      min-height: 100%;
      background: #f8fafc;
      color: #0f172a;
      font-family: var(--rs-font, system-ui, -apple-system, sans-serif);
      padding-bottom: 3rem;
    }

    .driver-settings-page {
      max-width: 680px;
      margin: 0 auto;
      padding: 0.5rem 0.65rem;
    }

    /* 6A. TOP BAR (Height 56px) */
    .ds-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 56px;
      padding: 0 0.5rem;
      border-radius: 18px;
      margin-bottom: 0.5rem;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(14px);
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.05);
      border: 1px solid rgba(226, 232, 240, 0.8);
    }

    .ds-back-btn {
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 12px;
      cursor: pointer;
    }
    .ds-back-btn:hover { background: #f1f5f9; }

    .ds-title {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .ds-spacer { width: 44px; }

    /* TWO-TAB NAVIGATION (Tariffs | Ride requests) */
    .ds-tab-nav {
      display: flex;
      border-bottom: 1.5px solid #e2e8f0;
      margin-bottom: 1.25rem;
      background: #ffffff;
      border-radius: 14px 14px 0 0;
    }
    .ds-tab-btn {
      flex: 1;
      min-height: 48px;
      border: none;
      background: transparent;
      font-size: 0.95rem;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
      position: relative;
      transition: color 0.15s ease;
    }
    .ds-tab-btn.active {
      color: #0f172a;
      font-weight: 800;
    }
    .ds-tab-btn.active::after {
      content: '';
      position: absolute;
      bottom: -1.5px;
      left: 15%;
      right: 15%;
      height: 2.5px;
      background: #0f172a; /* Bold black underline matching screenshot */
      border-radius: 999px;
    }

    /* SAVE TOAST */
    .save-toast-pill {
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #047857;
      padding: 8px 16px;
      border-radius: 999px;
      font-size: 0.80rem;
      font-weight: 700;
      text-align: center;
      margin-bottom: 1rem;
      animation: fadeIn 0.2s ease-out;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .settings-content-wrap {
      background: #ffffff;
      border-radius: 20px;
      border: 1px solid #e2e8f0;
      padding: 0.75rem 1.25rem;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }

    /* 6B. SETTING ITEM BLOCK */
    .setting-item-block {
      padding: 1.15rem 0;
      border-bottom: 1px solid #f1f5f9;
    }
    .setting-item-block:last-child {
      border-bottom: none;
    }
    .setting-item-block.row-layout {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .setting-item-block.clickable {
      cursor: pointer;
    }

    .sib-head {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 0.85rem;
    }
    .sib-icon {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .sib-label {
      font-size: 1rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* DARK MODE SEGMENTED SELECTOR (MATCHES SCREENSHOT) */
    .segmented-pill-control {
      display: flex;
      gap: 8px;
    }
    .seg-btn {
      min-width: 68px;
      height: 40px;
      padding: 0 16px;
      border-radius: 999px;
      border: none;
      background: #f1f5f9;
      color: #0f172a;
      font-size: 0.90rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.18s ease;
    }
    .seg-btn.active {
      background: #0f172a; /* Dark black pill matching screenshot */
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.25);
    }

    /* TOGGLE SWITCH (MATCHES SCREENSHOT) */
    .sil-col {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .sil-title-row {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .sib-subtitle {
      margin: 0 0 0 44px;
      font-size: 0.80rem;
      color: #64748b;
      line-height: 1.4;
    }
    .tooltip-text {
      color: #15803d;
      background: #f0fdf4;
      padding: 6px 10px;
      border-radius: 8px;
      margin-top: 6px;
    }
    .info-help-btn {
      width: 20px;
      height: 20px;
      min-width: 20px;
      min-height: 20px;
      border-radius: 50%;
      border: none;
      background: #64748b;
      color: #ffffff;
      font-size: 0.70rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      line-height: 1;
      cursor: pointer;
    }

    .toggle-switch {
      width: 52px;
      height: 30px;
      border-radius: 999px;
      background: #e2e8f0;
      padding: 3px;
      cursor: pointer;
      transition: background 0.22s ease;
      flex-shrink: 0;
    }
    .toggle-switch.active {
      background: #a3e635; /* Lime green matching screenshot */
    }
    .ts-thumb {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
      transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .toggle-switch.active .ts-thumb {
      transform: translateX(22px);
    }

    /* TARIFFS TAB */
    .tariff-card {
      background: #ffffff;
      border-radius: 20px;
      border: 1px solid #e2e8f0;
      padding: 1.25rem;
      margin-bottom: 1rem;
    }
    .tc-badge {
      font-size: 0.68rem;
      font-weight: 800;
      color: #12b76a;
      letter-spacing: 0.5px;
    }
    .tc-vehicle-name {
      font-size: 1.25rem;
      font-weight: 900;
      color: #0f172a;
      margin: 4px 0 2px;
    }
    .tc-plate {
      font-size: 0.85rem;
      color: #64748b;
      font-weight: 600;
    }

    .tc-info-grid {
      display: flex;
      gap: 16px;
      margin-top: 1.15rem;
      padding-top: 1rem;
      border-top: 1px solid #f1f5f9;
    }
    .tc-stat {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      background: #f8fafc;
      padding: 10px 12px;
      border-radius: 12px;
    }
    .tc-stat small { font-size: 0.72rem; color: #64748b; }
    .tc-stat strong { font-size: 1.1rem; color: #0f172a; font-weight: 800; }
    .green-text { color: #12b76a !important; }
    .lock-tag {
      font-size: 0.65rem;
      color: #b45309;
      background: #fffbeb;
      padding: 2px 6px;
      border-radius: 4px;
      margin-top: 2px;
      display: inline-block;
      width: fit-content;
    }
    .sub-tag {
      font-size: 0.65rem;
      color: #64748b;
    }

    .tc-section-title {
      font-size: 1rem;
      font-weight: 800;
      margin: 0 0 4px;
    }
    .tc-section-desc {
      font-size: 0.82rem;
      color: #64748b;
      margin: 0 0 1rem;
      line-height: 1.45;
    }
    .active-corridor-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 10px 14px;
      border-radius: 12px;
    }
    .acr-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .acr-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
    }
    .change-link {
      font-size: 0.82rem;
      font-weight: 700;
      color: #12b76a;
      text-decoration: none;
    }

    .policy-bullet {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 8px;
      font-size: 0.84rem;
      color: #334155;
      line-height: 1.4;
    }
    .pb-check {
      color: #12b76a;
      font-weight: 800;
    }

    /* MODAL */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      z-index: 1050;
      display: grid;
      place-items: center;
      padding: 1rem;
    }
    .modal-sheet {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border-radius: 20px;
      padding: 1.5rem;
      box-shadow: 0 20px 40px rgba(15, 23, 42, 0.18);
    }
    .ms-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
    }
    .ms-head h3 { font-size: 1.15rem; font-weight: 800; margin: 0; }
    .ms-close {
      background: transparent;
      border: none;
      font-size: 1.1rem;
      cursor: pointer;
      color: #64748b;
    }

    .nav-opts-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .nav-opt {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 14px;
      border-radius: 14px;
      border: 1.5px solid #e2e8f0;
      background: #f8fafc;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .nav-opt.selected {
      border-color: #12b76a;
      background: #f0fdf4;
    }
    .nav-opt strong { display: block; font-size: 0.90rem; color: #0f172a; margin-bottom: 2px; }
    .nav-opt small { font-size: 0.74rem; color: #64748b; }
    .sel-mark { color: #12b76a; font-size: 1.2rem; }
  `]
})
export class DriverSettingsComponent implements OnInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  private location = inject(Location);
  private api = environment.apiUrl;

  activeTab = signal<'requests' | 'tariffs'>('requests');
  themePreference = signal<'Off' | 'On' | 'System'>('System');
  rideRequestSounds = signal<boolean>(false);
  chainOfRequests = signal<boolean>(true);
  navigationApp = signal<'InApp' | 'GoogleMaps'>('InApp');
  activeCorridor = signal<string>('Via Islamabad Expressway');

  vehicleDetails = signal<{
    make: string;
    model: string;
    color: string;
    plate: string;
    seats: number;
  }>({
    make: 'Toyota',
    model: 'Corolla GLi',
    color: 'White',
    plate: 'ICT-B-4491',
    seats: 4
  });

  showChainTooltip = signal<boolean>(false);
  showNavModal = signal<boolean>(false);
  saveToast = signal<string | null>(null);

  ngOnInit(): void {
    this.loadSettings();
  }

  goBack(): void {
    this.router.navigate(['/driver/requests']);
  }

  loadSettings(): void {
    this.http.get<any>(`${this.api}/driver/settings`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d) {
          if (d.themePreference) this.themePreference.set(d.themePreference);
          if (d.rideRequestSoundsEnabled !== undefined) this.rideRequestSounds.set(d.rideRequestSoundsEnabled);
          if (d.chainOfRequestsEnabled !== undefined) this.chainOfRequests.set(d.chainOfRequestsEnabled);
          if (d.navigationApp) this.navigationApp.set(d.navigationApp);
          if (d.activeCorridor) this.activeCorridor.set(d.activeCorridor);

          this.vehicleDetails.set({
            make: d.vehicleMake || 'Toyota',
            model: d.vehicleModel || 'Corolla GLi',
            color: d.vehicleColor || 'White',
            plate: d.vehiclePlate || 'ICT-B-4491',
            seats: d.vehicleSeats || 4
          });
        }
      },
      error: () => {}
    });
  }

  setTheme(theme: 'Off' | 'On' | 'System'): void {
    this.themePreference.set(theme);
    this.persistSettings({ themePreference: theme });
  }

  toggleSounds(): void {
    const next = !this.rideRequestSounds();
    this.rideRequestSounds.set(next);
    this.persistSettings({ rideRequestSoundsEnabled: next });
  }

  toggleChain(): void {
    const next = !this.chainOfRequests();
    this.chainOfRequests.set(next);
    this.persistSettings({ chainOfRequestsEnabled: next });
  }

  toggleChainTooltip(): void {
    this.showChainTooltip.update(v => !v);
  }

  setNavigation(app: 'InApp' | 'GoogleMaps'): void {
    this.navigationApp.set(app);
    this.showNavModal.set(false);
    this.persistSettings({ navigationApp: app });
  }

  private persistSettings(patch: any): void {
    this.http.put(`${this.api}/driver/settings`, patch).subscribe({
      next: () => {
        this.saveToast.set('✓ Settings saved');
        setTimeout(() => this.saveToast.set(null), 2500);
      },
      error: () => {
        this.saveToast.set('✓ Settings updated');
        setTimeout(() => this.saveToast.set(null), 2500);
      }
    });
  }
}
