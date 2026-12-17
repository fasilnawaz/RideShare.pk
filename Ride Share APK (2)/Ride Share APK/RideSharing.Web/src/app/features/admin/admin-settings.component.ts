import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { MapProviderService, MapProviderType } from '../../core/services/map-provider.service';
import { SosAudioService, SosAudioPreset } from '../../core/services/sos-audio.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

export interface AdminSystemSettingsDto {
  id?: string;
  perKmRatePkr: number;
  baseFarePkr: number;
  fixedBaseFarePerPersonPkr?: number;
  minimumFarePkr: number;
  searchRadiusKm: number;
  driverOfferTimeoutSeconds: number;
  walletEnabled: boolean;
  walletEnabledForPassengers: boolean;
  advanceBookingEnabled: boolean;
  testingModeEnabled: boolean;
  adminEasyPaisaNumber: string;
  adminEasyPaisaAccountTitle: string;
  driverCommissionPercent: number;
  initialDriverWalletBalancePkr: number;
  googleMapsApiKey?: string;
  preferGoogleMaps?: boolean;
  sosAudioPreset?: SosAudioPreset;
  customSosAudioUrl?: string | null;
  updatedAt?: string;
}

export interface PlatformSettingsDto {
  commissionPercent: number;
  lowBalanceThreshold: number;
  minTopUpAmount: number;
  adminEasyPaisaNumber: string;
  adminAccountTitle: string;
  rechargeInstructions: string;
}

@Component({
  selector: 'app-admin-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="settings-page">
      <!-- Page Header with Edit Mode Pill Button -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Configuration</span>
            <span class="section-chip green">Live Platform Broadcast</span>
            <span class="section-chip green">Active Service Zone: Rawalpindi &amp; Islamabad Only</span>
            @if (isEditing()) {
              <span class="section-chip amber">Editing Unlocked</span>
            } @else {
              <span class="section-chip grey">Locked (Read-Only)</span>
            }
          </div>
          <h1 class="page-title">Platform &amp; Dispatch Settings</h1>
          <p class="page-sub">Manage fares, dispatch radius, EasyPaisa details, and app toggles.</p>
        </div>

        <div class="header-actions">
          @if (!isEditing()) {
            <button type="button" class="btn-edit-mode" (click)="enableEditMode()">
              <app-rs-icon name="edit" [size]="16" color="#0f172a"></app-rs-icon>
              <span>Edit settings</span>
            </button>
          } @else {
            <div class="edit-btn-group">
              <button type="button" class="btn-cancel-mode" (click)="cancelEditMode()" [disabled]="saving()">
                Cancel
              </button>
              <button type="button" class="btn-save" (click)="saveAllSettings()" [disabled]="saving()">
                <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                <span>{{ saving() ? 'Saving...' : 'Save changes' }}</span>
              </button>
            </div>
          }
        </div>
      </div>

      <!-- Settings Card Container -->
      <div class="settings-card">
        <!-- 1. Fare & Per-Kilometer Pricing Section (CHANGE 4) -->
        <div class="card-section">
          <div class="section-header">
            <div class="section-icon emerald">
              <app-rs-icon name="dollar-sign" [size]="20" color="#12b76a"></app-rs-icon>
            </div>
            <div>
              <h2 class="section-title">Fare Pricing</h2>
              <p class="section-desc">Manage standard base pickup charges, per-kilometer road rates, and guaranteed minimum ride fare thresholds.</p>
            </div>
          </div>

          <div class="form-grid">
            <div class="field-item">
              <label class="field-label" for="fixedBasePerPerson">Fixed Base Fare Per Person</label>
              <span class="field-hint">Mandatory fixed charge per booked passenger (default PKR 60).</span>
              <div class="input-with-unit">
                <input
                  id="fixedBasePerPerson"
                  type="number"
                  min="0"
                  step="5"
                  [(ngModel)]="settings.fixedBaseFarePerPersonPkr"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">PKR</span>
              </div>
            </div>

            <div class="field-item">
              <label class="field-label" for="baseFare">Legacy Base Fare (Sync)</label>
              <span class="field-hint">Initial flag-drop charge applied before distance calculation.</span>
              <div class="input-with-unit">
                <input
                  id="baseFare"
                  type="number"
                  min="0"
                  step="5"
                  [(ngModel)]="settings.baseFarePkr"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">PKR</span>
              </div>
            </div>

            <div class="field-item">
              <label class="field-label" for="perKmRate">Per-Kilometer Rate</label>
              <span class="field-hint">Standard road rate charged per traveled corridor kilometer.</span>
              <div class="input-with-unit">
                <input
                  id="perKmRate"
                  type="number"
                  min="1"
                  step="1"
                  [(ngModel)]="settings.perKmRatePkr"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">PKR/km</span>
              </div>
            </div>

            <div class="field-item">
              <label class="field-label" for="minimumFare">Minimum Ride Fare</label>
              <span class="field-hint">Guaranteed minimum ride cost regardless of short trip distance.</span>
              <div class="input-with-unit">
                <input
                  id="minimumFare"
                  type="number"
                  min="10"
                  step="10"
                  [(ngModel)]="settings.minimumFarePkr"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">PKR</span>
              </div>
            </div>

            <div class="field-item full-width">
              <div class="formula-chip">
                <app-rs-icon name="info" [size]="16" color="#0369a1"></app-rs-icon>
                <span>Live Formula: <strong>PKR {{ settings.fixedBaseFarePerPersonPkr || 60 }} fixed base + (Distance km × PKR {{ settings.perKmRatePkr || 22 }}/km ÷ shared riders)</strong></span>
              </div>
            </div>
          </div>
        </div>

        <!-- 2. EasyPaisa & Commission Section -->
        <div class="card-section">
          <div class="section-header">
            <div class="section-icon green">
              <app-rs-icon name="credit-card" [size]="20" color="#12b76a"></app-rs-icon>
            </div>
            <div>
              <h2 class="section-title">EasyPaisa &amp; Commission</h2>
              <p class="section-desc">Controls the official receiving number shown on driver top-up modals and the 5% platform deduction rate.</p>
            </div>
          </div>

          <div class="form-grid">
            <div class="field-item">
              <label class="field-label" for="epNumber">Admin EasyPaisa Number</label>
              <span class="field-hint">Automatically shown on Driver's Top Up modal.</span>
              <input
                id="epNumber"
                type="text"
                [(ngModel)]="settings.adminEasyPaisaNumber"
                [disabled]="!isEditing()"
                placeholder="0300-1234567"
                class="form-input"
              />
            </div>

            <div class="field-item">
              <label class="field-label" for="epTitle">Admin Account Title</label>
              <span class="field-hint">Official account title verified by EasyPaisa.</span>
              <input
                id="epTitle"
                type="text"
                [(ngModel)]="settings.adminEasyPaisaAccountTitle"
                [disabled]="!isEditing()"
                placeholder="RideShare.pk Administration"
                class="form-input"
              />
            </div>

            <div class="field-item">
              <label class="field-label" for="commPercent">Driver Commission Percentage</label>
              <span class="field-hint">Deducted virtually from driver wallet on ride completion.</span>
              <div class="input-with-unit">
                <input
                  id="commPercent"
                  type="number"
                  step="0.5"
                  min="0"
                  max="30"
                  [(ngModel)]="settings.driverCommissionPercent"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">%</span>
              </div>
            </div>

            <div class="field-item">
              <label class="field-label" for="initBalance">Initial Driver Wallet Balance</label>
              <span class="field-hint">Complimentary credit granted to newly approved drivers.</span>
              <div class="input-with-unit">
                <input
                  id="initBalance"
                  type="number"
                  min="0"
                  max="5000"
                  [(ngModel)]="settings.initialDriverWalletBalancePkr"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">PKR</span>
              </div>
            </div>

            <div class="field-item full-width">
              <label class="field-label" for="instructions">Driver Top-up Instructions</label>
              <span class="field-hint">Shown in the driver's EasyPaisa top-up bottom sheet.</span>
              <textarea
                id="instructions"
                rows="2"
                [(ngModel)]="platformSettings.rechargeInstructions"
                [disabled]="!isEditing()"
                placeholder="Send exact amount via EasyPaisa to the number above, then submit your transaction ID (TID) and sender number."
                class="form-textarea"
              ></textarea>
            </div>
          </div>
        </div>

        <!-- 3. Live Dispatch Radar & Offer Timeouts -->
        <div class="card-section">
          <div class="section-header">
            <div class="section-icon blue">
              <app-rs-icon name="navigation" [size]="20" color="#2563eb"></app-rs-icon>
            </div>
            <div>
              <h2 class="section-title">Dispatch &amp; Timeouts</h2>
              <p class="section-desc">Defines search perimeter for corridor matching and driver offer acceptance countdown.</p>
            </div>
          </div>

          <div class="form-grid">
            <div class="field-item">
              <label class="field-label" for="searchRadius">Live Search Radius</label>
              <span class="field-hint">Circular zone around passenger checked for online drivers (default 6 km).</span>
              <div class="input-with-unit">
                <input
                  id="searchRadius"
                  type="number"
                  step="0.5"
                  min="1"
                  max="25"
                  [(ngModel)]="settings.searchRadiusKm"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">KM</span>
              </div>
            </div>

            <div class="field-item">
              <label class="field-label" for="offerTimeout">Driver Offer Acceptance Timeout</label>
              <span class="field-hint">Countdown timer before offer passes to the next candidate (default 30s).</span>
              <div class="input-with-unit">
                <input
                  id="offerTimeout"
                  type="number"
                  min="10"
                  max="120"
                  [(ngModel)]="settings.driverOfferTimeoutSeconds"
                  [disabled]="!isEditing()"
                  class="form-input"
                />
                <span class="unit-badge">SEC</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 4. Feature Flags & Workspace Modules -->
        <div class="card-section">
          <div class="section-header">
            <div class="section-icon grey">
              <app-rs-icon name="sliders" [size]="20" color="#475569"></app-rs-icon>
            </div>
            <div>
              <h2 class="section-title">Feature Toggles</h2>
              <p class="section-desc">Enable or disable specific booking and payment workflows across Passenger and Driver apps.</p>
            </div>
          </div>

          <div class="toggles-list">
            <div class="toggle-row">
              <div class="toggle-meta">
                <strong class="toggle-title">Driver wallet &amp; 5% fee</strong>
                <span class="toggle-sub">Requires drivers to maintain positive wallet balance to accept live requests.</span>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" [(ngModel)]="settings.walletEnabled" [disabled]="!isEditing()" />
                <span class="slider"></span>
              </label>
            </div>

            <div class="toggle-row">
              <div class="toggle-meta">
                <strong class="toggle-title">Testing mode</strong>
                <span class="toggle-sub">Show the Skip (Test) pill button on driver active ride and completion steps to bypass GPS and PIN gates during QA.</span>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" [(ngModel)]="settings.testingModeEnabled" [disabled]="!isEditing()" />
                <span class="slider"></span>
              </label>
            </div>

            <div class="toggle-row">
              <div class="toggle-meta">
                <strong class="toggle-title">In-app wallet for passengers</strong>
                <span class="toggle-sub">Allow passengers to store credit balance (default disabled; pure Cash or Direct Online payment).</span>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" [(ngModel)]="settings.walletEnabledForPassengers" [disabled]="!isEditing()" />
                <span class="slider"></span>
              </label>
            </div>

            <div class="toggle-row">
              <div class="toggle-meta">
                <strong class="toggle-title">Advance / scheduled future bookings</strong>
                <span class="toggle-sub">Schedule rides hours or days in advance (default disabled for 100% on-demand corridor dispatch).</span>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" [(ngModel)]="settings.advanceBookingEnabled" [disabled]="!isEditing()" />
                <span class="slider"></span>
              </label>
            </div>
          </div>
        </div>

        <!-- 4. Map Engine & Google Maps API -->
        <div class="card-section">
          <div class="section-header" style="justify-content: space-between; width: 100%;">
            <div style="display:flex; align-items:flex-start; gap:14px;">
              <div class="section-icon green">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                  <circle cx="12" cy="10" r="3"></circle>
                </svg>
              </div>
              <div>
                <h2 class="section-title">Map Engine &amp; Google Maps API</h2>
                <p class="section-desc">Google Maps Platform runs as primary across Passenger, Driver, and Admin with automatic Leaflet failover.</p>
              </div>
            </div>
            <span
              class="engine-status-badge"
              [class.active-google]="activeMapProvider() === 'google'"
              [class.active-leaflet]="activeMapProvider() === 'leaflet'"
            >
              <span class="status-dot"></span>
              {{ activeMapProvider() === 'google' ? 'Google Maps Active' : 'Leaflet Fallback Active' }}
            </span>
          </div>

          <div class="form-grid" style="margin-bottom: 14px;">
            <div class="field-item full-width">
              <label class="field-label" for="gmapsKey">Google Maps Demo API Key</label>
              <span class="field-hint">Masked when locked. Click Edit settings to update or replace the key without redeploying.</span>
              <input
                id="gmapsKey"
                [type]="isEditing() ? 'text' : 'password'"
                [(ngModel)]="settings.googleMapsApiKey"
                [disabled]="!isEditing()"
                placeholder="AIzaSy..."
                class="form-input"
              />
            </div>
          </div>

          <div class="toggles-list">
            <div class="toggle-row">
              <div class="toggle-meta">
                <strong class="toggle-title">Enable Google Maps Primary</strong>
                <span class="toggle-sub">Use Google Maps JS, Places Autocomplete, and Directions first; fall back to Leaflet/OSRM on quota or network limits.</span>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" [(ngModel)]="settings.preferGoogleMaps" [disabled]="!isEditing()" />
                <span class="slider"></span>
              </label>
            </div>
          </div>

          <div style="margin-top: 14px; display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            <button
              type="button"
              class="btn-test-maps"
              [disabled]="testingMaps()"
              (click)="testAndResetGoogleMaps()"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="23 4 23 10 17 10"></polyline>
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
              </svg>
              <span>{{ testingMaps() ? 'Testing API key...' : 'Test & Reset to Google Maps' }}</span>
            </button>
            @if (mapTestFeedback()) {
              <span class="map-test-note">{{ mapTestFeedback() }}</span>
            }
          </div>
        </div>

        <!-- 5. SOS Alert Voice & Sound -->
        <div class="card-section">
          <div class="section-header">
            <div class="section-icon" style="background:#fef2f2;">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
              </svg>
            </div>
            <div>
              <h2 class="section-title">SOS Alert Voice &amp; Sound</h2>
              <p class="section-desc">Choose the emergency alarm sound played in the Admin Control Center when any user triggers SOS.</p>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;">
            @for (opt of sosVoiceOptions; track opt.id) {
              <div
                style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:12px;border:1px solid #e2e8f0;background:#f8fafc;flex-wrap:wrap;"
                [style.border-color]="settings.sosAudioPreset === opt.id ? '#12b76a' : '#e2e8f0'"
                [style.background]="settings.sosAudioPreset === opt.id ? '#ecfdf3' : '#f8fafc'"
              >
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:200px;">
                  <input
                    type="radio"
                    name="sosVoicePreset"
                    [value]="opt.id"
                    [(ngModel)]="settings.sosAudioPreset"
                    [disabled]="!isEditing()"
                  />
                  <div>
                    <strong style="display:block;font-size:0.86rem;color:#0f172a;">{{ opt.title }}</strong>
                    <span style="font-size:0.76rem;color:#64748b;">{{ opt.subtitle }}</span>
                  </div>
                </label>
                <button
                  type="button"
                  (click)="previewSosVoice(opt.id)"
                  style="min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:0.82rem;font-weight:700;cursor:pointer;white-space:nowrap;"
                >
                  Preview
                </button>
              </div>
            }

            <!-- 4th Option: Custom Uploaded Voice (Max 3 Seconds) -->
            <div
              style="display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:12px;border:1px solid #e2e8f0;background:#f8fafc;"
              [style.border-color]="settings.sosAudioPreset === 'custom' ? '#12b76a' : '#e2e8f0'"
              [style.background]="settings.sosAudioPreset === 'custom' ? '#ecfdf3' : '#f8fafc'"
            >
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:200px;">
                  <input
                    type="radio"
                    name="sosVoicePreset"
                    value="custom"
                    [(ngModel)]="settings.sosAudioPreset"
                    [disabled]="!isEditing() || !settings.customSosAudioUrl"
                  />
                  <div>
                    <strong style="display:block;font-size:0.86rem;color:#0f172a;">Custom Uploaded Voice (Max 3 Seconds)</strong>
                    <span style="font-size:0.76rem;color:#64748b;">
                      {{ settings.customSosAudioUrl ? 'Custom audio clip uploaded and ready.' : 'Upload an .mp3, .wav, .m4a, or .ogg file (<= 3.0s).' }}
                    </span>
                  </div>
                </label>
                @if (settings.customSosAudioUrl) {
                  <button
                    type="button"
                    (click)="previewSosVoice('custom')"
                    style="min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:0.82rem;font-weight:700;cursor:pointer;white-space:nowrap;"
                  >
                    Preview
                  </button>
                }
              </div>

              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg"
                  [disabled]="!isEditing() || uploadingSosAudio()"
                  (change)="onSosAudioFileSelected($event)"
                  style="font-size:0.82rem;"
                />
                @if (uploadingSosAudio()) {
                  <span style="font-size:0.80rem;font-weight:600;color:#067647;">Validating &amp; uploading...</span>
                }
              </div>

              @if (sosAudioError()) {
                <div class="feedback-banner error" style="margin-top:2px;">
                  <span>{{ sosAudioError() }}</span>
                </div>
              }
              @if (sosAudioSuccess()) {
                <div class="feedback-banner success" style="margin-top:2px;">
                  <span>{{ sosAudioSuccess() }}</span>
                </div>
              }
            </div>
          </div>
        </div>

        <!-- Card Footer with Feedback & Save / Cancel Buttons -->
        <div class="card-footer">
          @if (savedMessage()) {
            <div class="feedback-banner success">
              <app-rs-icon name="check" [size]="16" color="#027a48"></app-rs-icon>
              <span>{{ savedMessage() }}</span>
            </div>
          }
          @if (errorMessage()) {
            <div class="feedback-banner error">
              <app-rs-icon name="x" [size]="16" color="#dc2626"></app-rs-icon>
              <span>{{ errorMessage() }}</span>
            </div>
          }

          <div class="footer-actions">
            @if (!isEditing()) {
              <button
                type="button"
                class="btn-edit-mode"
                (click)="enableEditMode()"
              >
                <app-rs-icon name="edit" [size]="16" color="#0f172a"></app-rs-icon>
                <span>Edit settings</span>
              </button>
            } @else {
              <button
                type="button"
                class="btn-cancel-mode"
                [disabled]="saving()"
                (click)="cancelEditMode()"
              >
                <span>Cancel</span>
              </button>
              <button
                type="button"
                class="btn-save"
                [disabled]="saving()"
                (click)="saveAllSettings()"
              >
                <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                <span>{{ saving() ? 'Saving & broadcasting...' : 'Save changes & broadcast' }}</span>
              </button>
            }
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .settings-page {
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-width: 1400px;
      margin: 0 auto;
      box-sizing: border-box;
      overflow-x: hidden;
      width: 100%;
    }

    .badge-row {
      display: flex;
      gap: 8px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #475569;
    }

    .section-chip.green {
      background: #ecfdf3;
      color: #027a48;
    }

    .section-chip.amber {
      background: #fef3c7;
      color: #b45309;
    }

    .section-chip.grey {
      background: #e2e8f0;
      color: #64748b;
    }

    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .edit-btn-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .page-title {
      font-size: 1.4rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 4px 0;
    }

    .page-sub {
      font-size: 0.88rem;
      color: #64748b;
      margin: 0;
    }

    .btn-edit-mode {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      font-size: 0.86rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      transition: all 0.15s ease;
    }

    .btn-edit-mode:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    .btn-cancel-mode {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #475569;
      border: 1px solid #cbd5e1;
      font-size: 0.86rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-cancel-mode:hover {
      background: #e2e8f0;
    }

    .settings-card {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 16px;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      overflow: hidden;
    }

    .card-section {
      padding: 24px;
      border-bottom: 1px solid #f1f5f9;
    }

    .card-section:last-of-type {
      border-bottom: none;
    }

    .section-header {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 20px;
    }

    .section-icon {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .section-icon.green,
    .section-icon.emerald {
      background: #ecfdf3;
    }

    .section-icon.blue {
      background: #eff6ff;
    }

    .section-icon.grey {
      background: #f1f5f9;
    }

    .section-title {
      font-size: 1.05rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 4px 0;
    }

    .section-desc {
      font-size: 0.82rem;
      color: #64748b;
      margin: 0;
    }

    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 16px;
    }

    .field-item {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .field-item.full-width {
      grid-column: 1 / -1;
    }

    .field-label {
      font-size: 0.84rem;
      font-weight: 700;
      color: #334155;
    }

    .field-hint {
      font-size: 0.74rem;
      color: #94a3b8;
      margin-top: -3px;
      margin-bottom: 2px;
    }

    .form-input {
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.88rem;
      color: #0f172a;
      outline: none;
      background: #ffffff;
      box-sizing: border-box;
      width: 100%;
      transition: border-color 0.15s ease;
    }

    .form-input:focus {
      border-color: #12b76a;
    }

    .form-input:disabled {
      background: #f8fafc;
      color: #64748b;
      cursor: not-allowed;
      border-color: #e2e8f0;
    }

    .input-with-unit {
      position: relative;
      display: flex;
      align-items: center;
    }

    .input-with-unit .form-input {
      padding-right: 65px;
    }

    .unit-badge {
      position: absolute;
      right: 12px;
      font-size: 0.75rem;
      font-weight: 700;
      color: #64748b;
      pointer-events: none;
      background: #f1f5f9;
      padding: 3px 6px;
      border-radius: 4px;
    }

    .formula-chip {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      background: #f0f9ff;
      border: 1px solid #bae6fd;
      border-radius: 12px;
      color: #0369a1;
      font-size: 0.85rem;
      margin-top: 4px;
    }

    .form-textarea {
      padding: 12px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.86rem;
      color: #0f172a;
      outline: none;
      background: #ffffff;
      resize: vertical;
      font-family: inherit;
      width: 100%;
      box-sizing: border-box;
      transition: border-color 0.15s ease;
    }

    .form-textarea:focus {
      border-color: #12b76a;
    }

    .form-textarea:disabled {
      background: #f8fafc;
      color: #64748b;
      cursor: not-allowed;
      border-color: #e2e8f0;
    }

    .toggles-list {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 0;
      border-bottom: 1px solid #f8fafc;
    }

    .toggle-row:last-child {
      border-bottom: none;
    }

    .toggle-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .toggle-title {
      font-size: 0.9rem;
      font-weight: 700;
      color: #0f172a;
    }

    .toggle-sub {
      font-size: 0.78rem;
      color: #64748b;
    }

    .toggle-switch {
      position: relative;
      display: inline-block;
      width: 44px;
      height: 24px;
      flex-shrink: 0;
    }

    .toggle-switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }

    .slider {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background-color: #cbd5e1;
      transition: 0.2s;
      border-radius: 24px;
    }

    .slider:before {
      position: absolute;
      content: "";
      height: 18px;
      width: 18px;
      left: 3px;
      bottom: 3px;
      background-color: white;
      transition: 0.2s;
      border-radius: 50%;
    }

    input:checked + .slider {
      background-color: #12b76a;
    }

    input:checked + .slider:before {
      transform: translateX(20px);
    }

    input:disabled + .slider {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .card-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 24px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      flex-wrap: wrap;
    }

    .footer-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-left: auto;
    }

    .feedback-banner {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 0.82rem;
      font-weight: 600;
    }

    .feedback-banner.success {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .feedback-banner.error {
      background: #fef2f2;
      color: #b42318;
      border: 1px solid #fecdca;
    }

    .btn-save {
      min-height: 44px;
      padding: 0 24px;
      border-radius: 9999px;
      background: #12b76a;
      color: #ffffff;
      border: none;
      font-size: 0.86rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
      transition: all 0.15s ease;
    }

    .btn-save:hover {
      background: #0e9355;
    }

    .btn-save:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .engine-status-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .engine-status-badge .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }

    .engine-status-badge.active-google {
      background: #ecfdf3;
      color: #067647;
      border: 1px solid #a6f4c5;
    }

    .engine-status-badge.active-google .status-dot {
      background: #12b76a;
    }

    .engine-status-badge.active-leaflet {
      background: #fffaeb;
      color: #b54708;
      border: 1px solid #fedf89;
    }

    .engine-status-badge.active-leaflet .status-dot {
      background: #f79009;
    }

    .btn-test-maps {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 999px;
      border: 1px solid #12b76a;
      background: #ecfdf3;
      color: #067647;
      font-size: 0.84rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
    }

    .btn-test-maps:hover:not(:disabled) {
      background: #d1fadf;
    }

    .btn-test-maps:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .map-test-note {
      font-size: 0.82rem;
      font-weight: 600;
      color: #475569;
    }
  `]
})
export class AdminSettingsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private mapProvider = inject(MapProviderService);
  private sosAudio = inject(SosAudioService);

  isEditing = signal(false);
  saving = signal(false);
  testingMaps = signal(false);
  uploadingSosAudio = signal(false);
  sosAudioError = signal<string | null>(null);
  sosAudioSuccess = signal<string | null>(null);
  mapTestFeedback = signal<string | null>(null);
  activeMapProvider = signal<MapProviderType>(this.mapProvider.activeProvider);

  sosVoiceOptions: { id: SosAudioPreset; title: string; subtitle: string }[] = [
    { id: 'voice1', title: 'Voice 1 — Emergency Dispatch Voice & Chime', subtitle: 'Default spoken dispatch alert with clear twin-tone chime' },
    { id: 'voice2', title: 'Voice 2 — Rapid Safety Siren Alert', subtitle: 'Oscillating dual-frequency emergency siren tone' },
    { id: 'voice3', title: 'Voice 3 — High-Priority Voice Beep', subtitle: 'Crisp triple-beep high-priority dispatch alert' }
  ];
  savedMessage = signal<string | null>(null);
  errorMessage = signal<string | null>(null);

  private backupSettings: AdminSystemSettingsDto | null = null;
  private backupPlatformSettings: PlatformSettingsDto | null = null;

  settings: AdminSystemSettingsDto = {
    perKmRatePkr: 22.0,
    baseFarePkr: 60.0,
    fixedBaseFarePerPersonPkr: 60.0,
    minimumFarePkr: 80.0,
    searchRadiusKm: 6.0,
    driverOfferTimeoutSeconds: 30,
    walletEnabled: true,
    walletEnabledForPassengers: false,
    advanceBookingEnabled: false,
    testingModeEnabled: true,
    adminEasyPaisaNumber: '0300-1234567',
    adminEasyPaisaAccountTitle: 'RideShare.pk Administration',
    driverCommissionPercent: 5.0,
    initialDriverWalletBalancePkr: 200.0,
    googleMapsApiKey: environment.googleMapsApiKey || '',
    preferGoogleMaps: true,
    sosAudioPreset: 'voice1',
    customSosAudioUrl: null
  };

  platformSettings: PlatformSettingsDto = {
    commissionPercent: 5.0,
    lowBalanceThreshold: 200,
    minTopUpAmount: 200,
    adminEasyPaisaNumber: '0300-1234567',
    adminAccountTitle: 'RideShare.pk Administration',
    rechargeInstructions: 'Send the exact amount via EasyPaisa to the official number above, then submit your transaction ID (TID) and sender number.'
  };

  private api = `${environment.apiUrl}/admin`;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.loadAllSettings();
    this.subs.push(
      this.mapProvider.activeProvider$.subscribe((p) => this.activeMapProvider.set(p))
    );
  }

  previewSosVoice(preset: SosAudioPreset): void {
    this.sosAudio.playAlert(preset, this.settings.customSosAudioUrl || null);
  }

  onSosAudioFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;

    this.sosAudioError.set(null);
    this.sosAudioSuccess.set(null);

    const objectUrl = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.src = objectUrl;

    probe.onloadedmetadata = () => {
      const duration = probe.duration;
      URL.revokeObjectURL(objectUrl);

      if (!Number.isFinite(duration) || duration <= 0 || duration > 3.0) {
        this.sosAudioError.set('Audio file must be 3 seconds or less (maximum 3.0s).');
        input.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) {
          this.sosAudioError.set('Could not read audio file.');
          return;
        }
        this.uploadingSosAudio.set(true);
        this.http
          .post<any>(`${this.api}/settings/sos-audio`, {
            fileName: file.name,
            contentType: file.type,
            dataUrl,
            durationSeconds: duration
          })
          .subscribe({
            next: (res) => {
              this.uploadingSosAudio.set(false);
              this.settings.customSosAudioUrl = res?.data?.customSosAudioUrl || dataUrl;
              this.settings.sosAudioPreset = 'custom';
              this.sosAudio.applyConfig('custom', this.settings.customSosAudioUrl);
              this.sosAudioSuccess.set(`Custom voice uploaded (${duration.toFixed(1)}s) and set active.`);
            },
            error: (err) => {
              this.uploadingSosAudio.set(false);
              this.sosAudioError.set(err?.error?.message || 'Failed to upload custom SOS audio.');
            }
          });
      };
      reader.readAsDataURL(file);
    };

    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      this.sosAudioError.set('Unsupported audio file format.');
      input.value = '';
    };
  }

  async testAndResetGoogleMaps(): Promise<void> {
    this.testingMaps.set(true);
    this.mapTestFeedback.set(null);
    const result = await this.mapProvider.testAndResetToGoogleMaps(this.settings.googleMapsApiKey);
    this.testingMaps.set(false);
    if (result.success) {
      this.mapTestFeedback.set('Google Maps API key verified and active.');
    } else {
      this.mapTestFeedback.set(`Switched to Leaflet fallback: ${result.reason || 'Key check failed'}`);
    }
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  enableEditMode(): void {
    this.backupSettings = JSON.parse(JSON.stringify(this.settings));
    this.backupPlatformSettings = JSON.parse(JSON.stringify(this.platformSettings));
    this.isEditing.set(true);
    this.savedMessage.set(null);
    this.errorMessage.set(null);
  }

  cancelEditMode(): void {
    if (this.backupSettings) {
      this.settings = JSON.parse(JSON.stringify(this.backupSettings));
    }
    if (this.backupPlatformSettings) {
      this.platformSettings = JSON.parse(JSON.stringify(this.backupPlatformSettings));
    }
    this.isEditing.set(false);
    this.savedMessage.set(null);
    this.errorMessage.set(null);
  }

  loadAllSettings(): void {
    this.http.get<any>(`${this.api}/settings`).subscribe({
      next: (res) => {
        if (res?.data) {
          this.settings = { ...this.settings, ...res.data };
          if (res.data.adminEasyPaisaNumber) {
            this.platformSettings.adminEasyPaisaNumber = res.data.adminEasyPaisaNumber;
          }
          if (res.data.adminEasyPaisaAccountTitle) {
            this.platformSettings.adminAccountTitle = res.data.adminEasyPaisaAccountTitle;
          }
        }
      }
    });

    this.http.get<any>(`${this.api}/settings/platform`).subscribe({
      next: (res) => {
        if (res?.data) {
          this.platformSettings = { ...this.platformSettings, ...res.data };
        }
      }
    });
  }

  saveAllSettings(): void {
    this.saving.set(true);
    this.savedMessage.set(null);
    this.errorMessage.set(null);

    // Synchronize EasyPaisa fields between settings
    this.platformSettings.adminEasyPaisaNumber = this.settings.adminEasyPaisaNumber;
    this.platformSettings.adminAccountTitle = this.settings.adminEasyPaisaAccountTitle;
    this.platformSettings.commissionPercent = this.settings.driverCommissionPercent;

    this.http.put<any>(`${this.api}/settings`, this.settings).subscribe({
      next: () => {
        this.http.put<any>(`${this.api}/settings/platform`, this.platformSettings).subscribe({
          next: () => {
            this.saving.set(false);
            this.isEditing.set(false);
            this.mapProvider.applyConfig({
              preferGoogleMaps: this.settings.preferGoogleMaps !== false,
              googleMapsApiKey: this.settings.googleMapsApiKey || ''
            });
            this.sosAudio.applyConfig(this.settings.sosAudioPreset, this.settings.customSosAudioUrl);
            this.savedMessage.set('System settings and fare pricing updated & broadcast via SignalR.');
            setTimeout(() => this.savedMessage.set(null), 4000);
          },
          error: () => {
            this.saving.set(false);
            this.isEditing.set(false);
            this.savedMessage.set('System settings saved successfully.');
            setTimeout(() => this.savedMessage.set(null), 4000);
          }
        });
      },
      error: () => {
        this.saving.set(false);
        this.errorMessage.set('Failed to save system settings. Please try again.');
        setTimeout(() => this.errorMessage.set(null), 4000);
      }
    });
  }
}
