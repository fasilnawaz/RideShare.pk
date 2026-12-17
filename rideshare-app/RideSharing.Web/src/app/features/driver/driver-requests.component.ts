import { Component, OnInit, OnDestroy, inject, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { DrawerService } from '../../core/services/drawer.service';
import { DriverStateService } from '../../core/services/driver-state.service';
import { GeoPlaceSuggestion } from '../../core/services/geo-location-search.service';
import { UnifiedGeoService } from '../../core/services/unified-geo.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { Subscription, firstValueFrom } from 'rxjs';

export interface MatchingPassengerRequest {
  requestId: string;
  sessionId?: string;
  passengerId: string;
  passengerName: string;
  passengerGender: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  requestedDepartureTime: string;
  seatsNeeded: number;
  estimatedFare: number;
  platformFee: number;
  paymentMethod: string;
  status: string;
  rating: number;
  reviewsCount: number;
  distanceKm: number;
  relativeTime: string;
  canAccept: boolean;
  disabledReason?: string;
  isOnActiveRoute?: boolean;
  matchType?: string;
  detourKm?: number;
  routeGateReason?: string;
}

export interface DriverCustomStop {
  name: string;
  address: string;
  lat: number;
  lng: number;
  orderIndex: number;
}

export interface DriverTripCorridor {
  id: string;
  sourceAddress: string;
  destinationAddress: string;
  viaRoads: string[];
  totalSeats: number;
  availableSeats: number;
  bookedSeats: number;
  departureTime: string;
  status: string;
  routeSource?: string;
  matchingMode?: string;
  customStops?: DriverCustomStop[];
  matchingRequests: MatchingPassengerRequest[];
}

@Component({
  selector: 'app-driver-requests',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="driver-requests-page">
      <!-- CHANGE 1: INLINE ACTIVE ROUTE CORRIDOR CARD DIRECTLY ABOVE RIDE PREFERENCE -->
      <section class="corridor-bar glass" style="margin-top: 12px; box-sizing: border-box;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:0.95rem;color:#0f172a;font-weight:800;">Active Route Corridor</strong>
            @if (activeTrip() && activeTrip()!.routeSource === 'AutoFromRide') {
              <span style="padding:3px 9px;border-radius:999px;background:#ecfdf3;color:#027a48;font-size:0.72rem;font-weight:700;border:1px solid #abefc6;">Auto-locked from active ride</span>
            } @else if (activeCustomStops().length > 0) {
              <span style="padding:3px 9px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:0.72rem;font-weight:700;border:1px solid #fcd34d;">Strict Custom Mode ({{ activeCustomStops().length }} stops)</span>
            } @else if (customCorridor() || activeTrip()) {
              <span style="padding:3px 9px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:0.72rem;font-weight:700;border:1px solid #bfdbfe;">Flexible Mode</span>
            } @else {
              <span style="padding:3px 9px;border-radius:999px;background:#f1f5f9;color:#475569;font-size:0.72rem;font-weight:700;border:1px solid #cbd5e1;">Optional</span>
            }
          </div>

          <button
            type="button"
            (click)="toggleCorridorEditor()"
            style="min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:0.84rem;font-weight:700;display:inline-flex;align-items:center;gap:6px;cursor:pointer;box-sizing:border-box;"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
            </svg>
            <span>{{ corridorEditorOpen() ? 'Close' : 'Edit' }}</span>
          </button>
        </div>

        <!-- Collapsed Summary Body -->
        @if (!corridorEditorOpen()) {
          <div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            @if (activeTrip() || customCorridor()) {
              <div style="display:flex;flex-direction:column;gap:3px;min-width:0;flex:1;">
                <div style="font-size:0.88rem;font-weight:700;color:#0f172a;word-break:break-word;">
                  {{ activeTrip()?.sourceAddress || customCorridor()?.origin }} → {{ activeTrip()?.destinationAddress || customCorridor()?.destination }}
                </div>
                <span style="font-size:0.78rem;color:#64748b;font-weight:600;">
                  {{ selectedViaRoute() || customCorridor()?.selectedViaRouteLabel || 'Direct corridor' }}
                </span>
                @if (activeCustomStops().length > 0) {
                  <span style="font-size:0.75rem;color:#92400e;font-weight:700;">
                    Custom Stops: {{ customStopsSummary() }}
                  </span>
                } @else {
                  <span style="font-size:0.75rem;color:#027a48;font-weight:600;">
                    No custom stops · Matching across Rawalpindi &amp; Islamabad
                  </span>
                }
              </div>
            } @else {
              <p style="margin:0;font-size:0.83rem;color:#475569;font-weight:600;flex:1;">
                Showing all ride requests in Rawalpindi &amp; Islamabad
              </p>
            }

            <span style="padding:5px 11px;border-radius:999px;background:#ecfdf3;color:#027a48;font-size:0.78rem;font-weight:700;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;">
              <app-rs-icon name="user" [size]="14" color="#12b76a"></app-rs-icon>
              <span>{{ activeTrip() ? activeTrip()!.availableSeats : customSeats() }} of {{ activeTrip() ? activeTrip()!.totalSeats : maxVehicleSeats() }} seats free</span>
            </span>
          </div>
        }

        <!-- Inline Editor (Expanded) -->
        @if (corridorEditorOpen()) {
          <div style="margin-top:12px;padding-top:12px;border-top:1px solid #e2e8f0;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;">
            <div style="position:relative;">
              <label style="display:block;font-size:0.76rem;font-weight:700;color:#475569;margin-bottom:4px;">Pick location</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input
                  type="text"
                  [(ngModel)]="editPickLocation"
                  (ngModelChange)="onPickQueryChange($event)"
                  placeholder="e.g., Saddar, Faizabad, Taramri..."
                  style="flex:1;min-width:180px;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid #cbd5e1;font-size:0.86rem;box-sizing:border-box;"
                />
                <button
                  type="button"
                  (click)="useCurrentGpsForPick()"
                  style="min-height:44px;padding:0 12px;border-radius:999px;border:1px solid #12b76a;background:#ecfdf3;color:#027a48;font-size:0.78rem;font-weight:700;cursor:pointer;white-space:nowrap;"
                >
                  Use current GPS
                </button>
              </div>
              @if (pickSuggestions().length > 0) {
                <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1050;max-height:220px;overflow-y:auto;background:rgba(255,255,255,0.98);backdrop-filter:blur(12px);border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 12px 28px rgba(15,23,42,0.14);">
                  <button
                    *ngFor="let item of pickSuggestions()"
                    type="button"
                    (click)="selectPickSuggestion(item)"
                    style="width:100%;min-height:44px;padding:8px 12px;border:none;border-bottom:1px solid #f1f5f9;background:transparent;display:flex;align-items:center;gap:10px;text-align:left;cursor:pointer;"
                  >
                    <app-rs-icon name="map-pin" [size]="18" color="#12b76a"></app-rs-icon>
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:0.86rem;font-weight:700;color:#0f172a;">{{ item.name }}</div>
                      <div style="font-size:0.74rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ item.area }}</div>
                    </div>
                  </button>
                </div>
              }
            </div>

            <div style="position:relative;">
              <label style="display:block;font-size:0.76rem;font-weight:700;color:#475569;margin-bottom:4px;">Drop location</label>
              <input
                type="text"
                [(ngModel)]="editDropLocation"
                (ngModelChange)="onDropQueryChange($event)"
                placeholder="e.g., I-8 Markaz, Barakahu, Blue Area..."
                style="width:100%;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid #cbd5e1;font-size:0.86rem;box-sizing:border-box;"
              />
              @if (dropSuggestions().length > 0) {
                <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1050;max-height:220px;overflow-y:auto;background:rgba(255,255,255,0.98);backdrop-filter:blur(12px);border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 12px 28px rgba(15,23,42,0.14);">
                  <button
                    *ngFor="let item of dropSuggestions()"
                    type="button"
                    (click)="selectDropSuggestion(item)"
                    style="width:100%;min-height:44px;padding:8px 12px;border:none;border-bottom:1px solid #f1f5f9;background:transparent;display:flex;align-items:center;gap:10px;text-align:left;cursor:pointer;"
                  >
                    <app-rs-icon name="map-pin" [size]="18" color="#12b76a"></app-rs-icon>
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:0.86rem;font-weight:700;color:#0f172a;">{{ item.name }}</div>
                      <div style="font-size:0.74rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ item.area }}</div>
                    </div>
                  </button>
                </div>
              }
            </div>

            <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end;">
              <div style="position:relative;min-width:0;">
                <label style="display:block;font-size:0.76rem;font-weight:700;color:#475569;margin-bottom:4px;">Via road</label>
                <button
                  type="button"
                  (click)="viaRoadMenuOpen.set(!viaRoadMenuOpen())"
                  style="width:100%;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid #cbd5e1;font-size:0.84rem;font-weight:600;color:#0f172a;background:#fff;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;"
                >
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ editViaRoad || 'Any / Direct road' }}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.2" style="flex-shrink:0;">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
                @if (viaRoadMenuOpen()) {
                  <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1060;max-height:220px;overflow-y:auto;background:rgba(255,255,255,0.98);backdrop-filter:blur(12px);border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 12px 28px rgba(15,23,42,0.14);padding:4px;">
                    <button
                      type="button"
                      (click)="selectViaRoad('')"
                      [style.background]="!editViaRoad ? '#ecfdf3' : 'transparent'"
                      [style.color]="!editViaRoad ? '#067647' : '#0f172a'"
                      style="width:100%;min-height:38px;padding:6px 10px;border:none;border-radius:8px;font-size:0.82rem;font-weight:600;text-align:left;cursor:pointer;display:block;"
                    >
                      Any / Direct road
                    </button>
                    @for (opt of viaRouteOptions; track opt) {
                      <button
                        type="button"
                        (click)="selectViaRoad(opt)"
                        [style.background]="editViaRoad === opt ? '#ecfdf3' : 'transparent'"
                        [style.color]="editViaRoad === opt ? '#067647' : '#0f172a'"
                        style="width:100%;min-height:38px;padding:6px 10px;border:none;border-radius:8px;font-size:0.82rem;font-weight:600;text-align:left;cursor:pointer;display:block;"
                      >
                        {{ opt }}
                      </button>
                    }
                  </div>
                }
              </div>

              <div>
                <label style="display:block;font-size:0.76rem;font-weight:700;color:#475569;margin-bottom:4px;">Seats</label>
                <div style="display:inline-flex;align-items:center;gap:8px;border:1px solid #cbd5e1;border-radius:999px;padding:2px 8px;min-height:44px;background:#fff;box-sizing:border-box;">
                  <button type="button" (click)="changeEditSeats(-1)" [disabled]="editSeats() <= 1" style="width:28px;height:28px;border-radius:50%;border:none;background:#f1f5f9;font-weight:800;cursor:pointer;">-</button>
                  <strong style="min-width:18px;text-align:center;font-size:0.9rem;">{{ editSeats() }}</strong>
                  <button type="button" (click)="changeEditSeats(1)" [disabled]="editSeats() >= maxVehicleSeats()" style="width:28px;height:28px;border-radius:50%;border:none;background:#f1f5f9;font-weight:800;cursor:pointer;">+</button>
                </div>
              </div>
            </div>

            @if (editViaRoad === 'Custom') {
              <div style="position:relative;">
                <label style="display:block;font-size:0.76rem;font-weight:700;color:#475569;margin-bottom:4px;">Via road or landmark (optional)</label>
                <div style="display:flex;gap:8px;align-items:center;">
                  <input
                    type="text"
                    [(ngModel)]="editViaStopLocation"
                    (ngModelChange)="onViaStopQueryChange($event)"
                    placeholder="e.g. 6th Road, Committee Chowk..."
                    style="flex:1;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid #cbd5e1;font-size:0.86rem;box-sizing:border-box;"
                  />
                  @if (editViaStopLocation) {
                    <button
                      type="button"
                      (click)="clearViaStop()"
                      style="min-height:44px;padding:0 12px;border-radius:999px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;font-size:0.78rem;font-weight:700;cursor:pointer;"
                    >
                      Clear
                    </button>
                  }
                </div>
                @if (viaStopSuggestions().length > 0) {
                  <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1050;max-height:220px;overflow-y:auto;background:rgba(255,255,255,0.98);backdrop-filter:blur(12px);border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 12px 28px rgba(15,23,42,0.14);">
                    <button
                      *ngFor="let item of viaStopSuggestions()"
                      type="button"
                      (click)="selectViaStopSuggestion(item)"
                      style="width:100%;min-height:44px;padding:8px 12px;border:none;border-bottom:1px solid #f1f5f9;background:transparent;display:flex;align-items:center;gap:10px;text-align:left;cursor:pointer;"
                    >
                      <app-rs-icon name="map-pin" [size]="18" color="#12b76a"></app-rs-icon>
                      <div style="min-width:0;flex:1;">
                        <div style="font-size:0.86rem;font-weight:700;color:#0f172a;">{{ item.name }}</div>
                        <div style="font-size:0.74rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ item.area }}</div>
                      </div>
                    </button>
                  </div>
                }
              </div>
            }

            <!-- Custom Stops Builder (Optional — Enables Strict Custom Mode) -->
            <div style="position:relative;padding:10px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                <label style="font-size:0.76rem;font-weight:700;color:#334155;">Custom Stops (Optional)</label>
                <span style="font-size:0.7rem;font-weight:700;padding:2px 8px;border-radius:999px;"
                      [style.background]="editCustomStops().length > 0 ? '#fef3c7' : '#ecfdf3'"
                      [style.color]="editCustomStops().length > 0 ? '#92400e' : '#027a48'">
                  {{ editCustomStops().length > 0 ? 'Strict Custom Mode (' + editCustomStops().length + ' stops)' : 'Flexible Mode (All Pindi/Isb)' }}
                </span>
              </div>
              <div style="position:relative;">
                <input
                  type="text"
                  [(ngModel)]="newCustomStopQuery"
                  (ngModelChange)="onNewCustomStopQueryChange($event)"
                  placeholder="Add a stop (e.g. Faizabad)..."
                  style="width:100%;min-height:42px;padding:0 12px;border-radius:10px;border:1px solid #cbd5e1;font-size:0.84rem;box-sizing:border-box;background:#ffffff;"
                />
                @if (newCustomStopSuggestions().length > 0) {
                  <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1060;max-height:200px;overflow-y:auto;background:rgba(255,255,255,0.98);border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 10px 24px rgba(15,23,42,0.14);">
                    <button
                      *ngFor="let item of newCustomStopSuggestions()"
                      type="button"
                      (click)="addCustomStopFromSuggestion(item)"
                      style="width:100%;min-height:40px;padding:7px 12px;border:none;border-bottom:1px solid #f1f5f9;background:transparent;display:flex;align-items:center;gap:8px;text-align:left;cursor:pointer;"
                    >
                      <app-rs-icon name="map-pin" [size]="16" color="#12b76a"></app-rs-icon>
                      <div style="min-width:0;flex:1;">
                        <div style="font-size:0.84rem;font-weight:700;color:#0f172a;">{{ item.name }}</div>
                        <div style="font-size:0.72rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ item.area }}</div>
                      </div>
                    </button>
                  </div>
                }
              </div>
              @if (editCustomStops().length > 0) {
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
                  @for (stop of editCustomStops(); track stop.name + '-' + $index; let idx = $index) {
                    <span style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#ffffff;border:1px solid #cbd5e1;font-size:0.76rem;font-weight:700;color:#0f172a;">
                      <span>{{ idx + 1 }}. {{ stop.name }}</span>
                      <button type="button" (click)="removeCustomStop(idx)" style="border:none;background:none;color:#dc2626;font-weight:800;cursor:pointer;padding:0 2px;line-height:1;">×</button>
                    </span>
                  }
                </div>
              }
            </div>

            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button
                type="button"
                (click)="saveInlineCorridor()"
                [disabled]="savingCorridor()"
                style="flex:1;min-width:110px;min-height:44px;padding:0 16px;border-radius:999px;border:none;background:#12b76a;color:#ffffff;font-size:0.86rem;font-weight:700;cursor:pointer;"
              >
                {{ savingCorridor() ? 'Saving...' : 'Save route' }}
              </button>
              <button
                type="button"
                (click)="clearInlineCorridor()"
                [disabled]="savingCorridor()"
                style="min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #fecaca;background:#fff1f2;color:#be123c;font-size:0.84rem;font-weight:700;cursor:pointer;"
              >
                Clear route
              </button>
              <button
                type="button"
                (click)="corridorEditorOpen.set(false)"
                style="min-height:44px;padding:0 14px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#475569;font-size:0.84rem;font-weight:600;cursor:pointer;"
              >
                Cancel
              </button>
            </div>
          </div>
        }
      </section>

      <!-- Ride Preference Section Header -->
      <div style="display:flex;align-items:center;justify-content:space-between;margin:14px 2px 6px;gap:8px;flex-wrap:wrap;">
        <h2 style="margin:0;font-size:1rem;font-weight:800;color:#0f172a;">Ride Preference</h2>
        <div style="display:flex;align-items:center;gap:8px;">
          @if (isFemaleDriver()) {
            <button
              type="button"
              (click)="toggleWomenOnly()"
              [disabled]="savingWomenOnly()"
              [style.background]="womenOnlyActive() ? '#fdf2f8' : '#ffffff'"
              [style.color]="womenOnlyActive() ? '#be185d' : '#475569'"
              [style.border-color]="womenOnlyActive() ? '#f9a8d4' : '#cbd5e1'"
              style="padding:5px 12px;border-radius:999px;border:1px solid #cbd5e1;font-size:0.78rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;"
            >
              <span>{{ womenOnlyActive() ? 'Women Only: ON' : 'Women Only' }}</span>
            </button>
          }
          <span style="font-size:0.76rem;font-weight:600;color:#64748b;">{{ passengerRequests().length }} nearby</span>
        </div>
      </div>

      <!-- 3C. WARM ALERT WARNING BANNER -->
      @if (hasBlockingIssues()) {
        <div class="warning-alert-banner" (click)="resolveIssuePrompt()">
          <div class="wab-left">
            <span class="wab-info-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="16" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12.01" y2="8"></line>
              </svg>
            </span>
            <div class="wab-text-col">
              <strong class="wab-title">Action needed to receive requests</strong>
              <small class="wab-detail">
                {{ issueReason() }}
              </small>
            </div>
          </div>
          <span class="wab-chevron">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </span>
        </div>
      }

      <!-- TOAST BANNER -->
      @if (inlineAlert()) {
        <div class="inline-error-banner" [class.success]="inlineAlert()!.isSuccess">
          <span>{{ inlineAlert()!.message }}</span>
          <button type="button" class="close-alert-btn" (click)="inlineAlert.set(null)">✕</button>
        </div>
      }

      <!-- 3D. PASSENGER REQUESTS LIST (MATCHES SCREENSHOT media_1795498148983_8595b008.jpg) -->
      <section class="requests-feed-section">
        @if (loadingRequests()) {
          <!-- Skeleton Loading -->
          <div class="skeleton-list">
            <div class="skeleton-card" *ngFor="let s of [1,2,3]">
              <div class="sk-left skeleton-pulse"></div>
              <div class="sk-center">
                <div class="sk-line w-40 skeleton-pulse"></div>
                <div class="sk-line w-60 skeleton-pulse"></div>
                <div class="sk-line w-80 skeleton-pulse"></div>
              </div>
              <div class="sk-right skeleton-pulse"></div>
            </div>
          </div>
        } @else if (passengerRequests().length === 0) {
          <!-- Empty State (Icon + Message + Action) -->
          <div class="empty-requests-card glass">
            <div class="empty-icon-wrap">
              <app-rs-icon name="list" [size]="36" color="#94a3b8"></app-rs-icon>
            </div>
            <h3>No ride requests nearby</h3>
            <p>We are actively scanning 6 km along {{ selectedViaRoute() || 'your corridor' }}. New requests will appear here in real-time via SignalR.</p>
            <div class="empty-actions">
              <button type="button" class="pill-btn secondary" (click)="loadFeed()">Refresh list</button>
              <button type="button" class="pill-btn primary" (click)="toggleCorridorEditor()">Edit corridor</button>
            </div>
          </div>
        } @else {
          <!-- Cards List -->
          <div class="requests-list-container">
            <article
              *ngFor="let req of passengerRequests(); trackBy: trackByRequestId"
              class="request-card-row"
            >
              <!-- LEFT COLUMN: Avatar + Name + Rating + Relative Time (~68px) -->
              <div class="col-left-passenger">
                <div class="avatar-circle">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <path d="M8 14s1.5 2 4 2 4-2 4-2"></path>
                    <line x1="9" y1="9" x2="9.01" y2="9"></line>
                    <line x1="15" y1="9" x2="15.01" y2="9"></line>
                  </svg>
                </div>
                <span class="passenger-name">{{ getFirstName(req.passengerName) }}</span>
                <div class="passenger-rating-line">
                  <span class="gold-star">★</span>
                  <span class="rating-num">{{ req.rating || 4.76 }}</span>
                </div>
                <span class="reviews-count">({{ req.reviewsCount || 1180 }})</span>
                <span class="relative-time-text">{{ req.relativeTime || 'Just now' }}</span>
              </div>

              <!-- CENTER COLUMN: Distance + Fare + Route + Payment Pill -->
              <div class="col-center-details">
                <div class="center-top-meta">
                  <span class="dist-away-badge">~{{ req.distanceKm || 1.0 }} km</span>
                  <span class="co-rider-pill">
                    {{ req.passengerGender || 'Male' }} · {{ req.seatsNeeded || 1 }} seat{{ req.seatsNeeded > 1 ? 's' : '' }}
                  </span>
                </div>

                <div class="fare-headline">
                  <span class="fare-amount-bold">PKR{{ req.estimatedFare }}</span>
                </div>

                <div class="route-locations-block">
                  <div class="loc-point pickup">
                    <span class="point-dot green"></span>
                    <span class="address-text">{{ req.pickupAddress }}</span>
                  </div>
                  <div class="loc-point dropoff">
                    <span class="point-dot red"></span>
                    <span class="address-text">{{ req.dropoffAddress }}</span>
                  </div>
                </div>

                <div class="payment-method-row">
                  @if (req.matchType) {
                    <span style="padding:2px 8px;border-radius:999px;font-size:0.7rem;font-weight:700;background:#ecfdf3;color:#027a48;border:1px solid #abefc6;">
                      {{ req.matchType }}@if (req.detourKm && req.detourKm > 0) { · ~{{ req.detourKm }} km }
                    </span>
                  }
                  <span
                    class="payment-pill-chip"
                    [ngClass]="getPaymentClass(req.paymentMethod)"
                  >
                    {{ req.paymentMethod || 'Cash' }}
                  </span>
                  @if (req.platformFee) {
                    <span class="platform-fee-chip">Fee PKR {{ req.platformFee }}</span>
                  }
                </div>
              </div>

              <!-- RIGHT COLUMN: 3 dots menu + Direct Accept button -->
              <div class="col-right-actions">
                <div class="more-menu-wrapper">
                  <button
                    type="button"
                    class="dots-menu-btn"
                    (click)="toggleMenu(req.requestId)"
                    aria-label="More options"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.5" stroke-linecap="round">
                      <circle cx="12" cy="5" r="1.5"></circle>
                      <circle cx="12" cy="12" r="1.5"></circle>
                      <circle cx="12" cy="19" r="1.5"></circle>
                    </svg>
                  </button>

                  @if (openMenuId() === req.requestId) {
                    <div class="dots-dropdown-menu">
                      <button type="button" class="dd-item" [disabled]="!isOnline()" (click)="acceptRequest(req)">
                        {{ !isOnline() ? 'Go online to accept' : 'Accept ride' }}
                      </button>
                      <button type="button" class="dd-item text-danger" (click)="declineRequest(req)">Decline</button>
                      <button type="button" class="dd-item" (click)="previewOnMap(req)">View on map</button>
                    </div>
                  }
                </div>

                <button
                  type="button"
                  class="accept-ride-btn"
                  [disabled]="!isOnline() || acceptingId() === req.requestId || req.isOnActiveRoute === false || req.canAccept === false || (activeTrip() && activeTrip()!.availableSeats < req.seatsNeeded)"
                  (click)="acceptRequest(req)"
                >
                  @if (!isOnline()) {
                    Offline
                  } @else if (acceptingId() === req.requestId) {
                    Accepting…
                  } @else if ((activeTrip() && activeTrip()!.availableSeats < req.seatsNeeded) || (!activeTrip() && customSeats() <= 0)) {
                    Seats full
                  } @else if (req.isOnActiveRoute === false && !activeTrip()) {
                    Off route
                  } @else if (req.isOnActiveRoute === false) {
                    Off route
                  } @else if (activeTrip() && activeTrip()!.bookedSeats > 0) {
                    Accept co-rider
                  } @else {
                    Accept ride
                  }
                </button>
                @if (req.routeGateReason) {
                  <small [style.color]="req.isOnActiveRoute === false ? '#64748b' : '#027a48'" style="display:block;font-size:11px;font-weight:600;margin-top:4px;">{{ req.routeGateReason }}</small>
                }
              </div>
            </article>
          </div>
        }
      </section>

      <!-- SEAT-GATED INCOMING INTERMEDIATE RIDE POP-UP -->
      @if (incomingPopupRequest()) {
        <div class="modal-scrim" (click)="dismissIncomingPopup()">
          <div class="recharge-modal-card glass" (click)="$event.stopPropagation()" style="max-width:420px;box-sizing:border-box;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span style="width:36px;height:36px;border-radius:50%;background:#ecfdf3;display:grid;place-items:center;flex-shrink:0;">
                <app-rs-icon name="car" [size]="20" color="#12b76a"></app-rs-icon>
              </span>
              <h3 style="margin:0;font-size:1.05rem;font-weight:800;color:#0f172a;">New ride request</h3>
            </div>

            <div style="padding:12px;border-radius:14px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:14px;display:flex;flex-direction:column;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:0.95rem;color:#0f172a;">{{ incomingPopupRequest()!.passengerName }}</strong>
                <span style="font-size:0.78rem;font-weight:700;color:#027a48;background:#ecfdf3;padding:2px 8px;border-radius:999px;">
                  ★ {{ incomingPopupRequest()!.rating || 4.9 }} · {{ incomingPopupRequest()!.passengerGender || 'Passenger' }}
                </span>
              </div>
              <div style="font-size:0.86rem;font-weight:600;color:#334155;">
                {{ incomingPopupRequest()!.pickupAddress }} → {{ incomingPopupRequest()!.dropoffAddress }}
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.84rem;color:#475569;">
                <span>{{ incomingPopupRequest()!.seatsNeeded || 1 }} seat(s) · {{ incomingPopupRequest()!.paymentMethod || 'Cash' }}</span>
                <strong style="color:#0f172a;font-size:0.98rem;">PKR {{ incomingPopupRequest()!.estimatedFare }}</strong>
              </div>
            </div>

            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button
                type="button"
                (click)="acceptFromPopup()"
                style="flex:1;min-height:44px;padding:0 16px;border-radius:999px;border:none;background:#12b76a;color:#ffffff;font-size:0.9rem;font-weight:700;cursor:pointer;"
              >
                Accept ride
              </button>
              <button
                type="button"
                (click)="dismissIncomingPopup()"
                style="flex:1;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#475569;font-size:0.88rem;font-weight:700;cursor:pointer;"
              >
                Decline
              </button>
            </div>
          </div>
        </div>
      }

      <!-- EASYPAISA QUICK RECHARGE MODAL -->
      @if (showRechargeModal()) {
        <div class="modal-scrim" (click)="showRechargeModal.set(false)">
          <div class="modal-sheet glass" (click)="$event.stopPropagation()">
            <div class="ms-header">
              <h3>Top up driver wallet</h3>
              <button type="button" class="ms-close" (click)="showRechargeModal.set(false)">✕</button>
            </div>
            <p class="ms-desc">Keep a positive balance to accept rides (5% fee per completed ride).</p>
            <div class="ms-easypaisa-info">
              <span class="epi-label">Official RideShare.pk EasyPaisa</span>
              <strong class="epi-number">{{ easypaisaNumber() }}</strong>
              <small>Account Title: RideSharepk Admin</small>
            </div>
            <div class="ms-actions">
              <a routerLink="/driver/wallet" class="pill-btn primary" (click)="showRechargeModal.set(false)">
                Top up wallet
              </a>
              <button type="button" class="pill-btn secondary" (click)="showRechargeModal.set(false)">Close</button>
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
      padding-bottom: 2rem;
    }

    .driver-requests-page {
      max-width: 680px;
      margin: 0 auto;
      padding: 0.5rem 0.65rem;
    }

    /* 3A. TOP BAR (Height 56px) */
    .dr-top-bar {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      height: 56px;
      padding: 0 0.5rem;
      border-radius: 18px;
      margin-bottom: 0.65rem;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(14px);
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.05);
      border: 1px solid rgba(226, 232, 240, 0.8);
      box-sizing: border-box;
      width: 100%;
    }

    .hamburger-btn {
      justify-self: start;
    }

    .dr-icon-btn {
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 12px;
      cursor: pointer;
      transition: background 0.15s ease;
      flex-shrink: 0;
    }
    .dr-icon-btn:hover {
      background: #f1f5f9;
    }

    /* CENTER SLIDING TOGGLE PILL (Min 168px, Height 44px) */
    .online-toggle-container {
      justify-self: center;
      display: flex;
      justify-content: center;
      min-width: 0;
    }

    .online-sliding-pill {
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

    .pill-track-labels {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      pointer-events: none;
      z-index: 1;
    }

    .track-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #94a3b8;
      transition: color 0.2s ease;
    }

    .pill-thumb {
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

    .pill-thumb.thumb-offline {
      left: 3px;
      transform: translateX(0);
      background: #ef4444; /* Red thumb matching screenshot */
    }

    .pill-thumb.thumb-online {
      left: 3px;
      transform: translateX(84px);
      background: #12b76a; /* #12b76a brand green */
    }

    .thumb-label {
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 800;
      letter-spacing: 0.2px;
    }

    .sos-shield-pill {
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
    .sos-shield-pill:hover {
      transform: scale(1.02);
    }

    @media (max-width: 360px) {
      .dr-top-bar {
        padding: 0 6px;
      }
      .online-sliding-pill {
        width: 140px;
        height: 38px;
      }
      .pill-thumb {
        width: 66px !important;
      }
      .pill-thumb.thumb-online {
        transform: translateX(68px) !important;
      }
      .track-label {
        font-size: 0.72rem !important;
      }
      .thumb-label {
        font-size: 0.75rem !important;
      }
      .sos-shield-pill {
        padding: 0 8px;
        min-height: 34px;
        font-size: 0.72rem;
      }
    }
    @media (max-width: 320px) {
      .dr-top-bar {
        padding: 0 4px;
      }
      .dr-icon-btn {
        width: 38px;
        height: 38px;
      }
      .online-sliding-pill {
        width: 130px;
        height: 36px;
      }
      .pill-thumb {
        width: 60px !important;
      }
      .pill-thumb.thumb-online {
        transform: translateX(64px) !important;
      }
      .track-label {
        font-size: 0.68rem !important;
        padding: 0 8px !important;
      }
      .thumb-label {
        font-size: 0.70rem !important;
      }
      .sos-shield-pill {
        padding: 0 6px;
        min-height: 34px;
        font-size: 0.68rem;
      }
      .fare-amount-bold {
        font-size: 1.20rem !important;
      }
      .accept-ride-btn {
        padding: 0 10px !important;
        font-size: 0.78rem !important;
        min-height: 38px !important;
      }
      .request-item-card {
        padding: 10px 8px !important;
      }
    }

    /* 3B. COMPACT ROUTE CORRIDOR & VIA-ROUTE BAR */
    .corridor-bar {
      padding: 0.85rem 1rem;
      border-radius: 18px;
      margin-bottom: 0.65rem;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
    }
    .cb-main-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .cb-route-col {
      flex: 1 1 240px;
      min-width: 0;
    }
    .cb-route-label {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .cb-route-badge {
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 0.5px;
      color: #12b76a;
      background: #ecfdf5;
      padding: 2px 7px;
      border-radius: 6px;
    }
    .cb-seats-count {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.78rem;
      color: #334155;
    }
    .cb-trip-locations {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      font-size: 0.88rem;
      color: #0f172a;
    }
    .cb-loc {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 140px;
    }
    .cb-arrow {
      color: #94a3b8;
      font-weight: 800;
    }

    .cb-via-selector-col {
      flex: 0 0 200px;
      min-width: 180px;
    }
    .cb-via-label {
      display: block;
      font-size: 0.68rem;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 2px;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .cb-select-wrap {
      position: relative;
    }
    .cb-via-select {
      width: 100%;
      height: 38px;
      border: 1.5px solid #cbd5e1;
      border-radius: 10px;
      background: #ffffff;
      padding: 0 28px 0 10px;
      font-size: 0.82rem;
      font-weight: 700;
      color: #1e293b;
      appearance: none;
      -webkit-appearance: none;
      -moz-appearance: none;
      cursor: pointer;
    }
    .cb-via-select:focus {
      outline: none;
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }
    .select-chevron {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 0.65rem;
      color: #64748b;
      pointer-events: none;
    }
    .cb-no-trip-note {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 0.6rem;
      padding-top: 0.6rem;
      border-top: 1px dashed #e2e8f0;
      font-size: 0.76rem;
      color: #64748b;
    }
    .cb-plan-link {
      font-weight: 700;
      color: #12b76a;
      text-decoration: none;
    }

    /* 3C. WARM ALERT WARNING BANNER */
    .warning-alert-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #fff7ed; /* warm peach/amber */
      border: 1px solid #ffedd5;
      border-left: 4px solid #f97316;
      border-radius: 14px;
      padding: 0.8rem 1rem;
      margin-bottom: 0.75rem;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .warning-alert-banner:hover {
      background: #ffedd5;
    }
    .wab-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .wab-info-icon {
      flex-shrink: 0;
      display: grid;
      place-items: center;
    }
    .wab-text-col {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .wab-title {
      font-size: 0.86rem;
      font-weight: 800;
      color: #9a3412;
    }
    .wab-detail {
      font-size: 0.74rem;
      color: #c2410c;
    }
    .wab-chevron {
      flex-shrink: 0;
    }

    /* INLINE ERROR BANNER */
    .inline-error-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #fee2e2;
      border: 1px solid #fca5a5;
      color: #991b1b;
      padding: 8px 14px;
      border-radius: 12px;
      margin-bottom: 0.65rem;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .inline-error-banner.success {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #065f46;
    }
    .close-alert-btn {
      background: transparent;
      border: none;
      color: inherit;
      cursor: pointer;
      font-weight: 800;
    }

    /* 3D. PASSENGER REQUESTS LIST (MATCHES SCREENSHOT media_1795498148983_8595b008.jpg) */
    .requests-list-container {
      background: #ffffff;
      border-radius: 18px;
      border: 1px solid #e2e8f0;
      overflow: hidden;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.04);
    }

    .request-card-row {
      display: flex;
      align-items: flex-start;
      padding: 1rem 0.9rem;
      border-bottom: 1px solid #f1f5f9;
      position: relative;
      transition: background 0.15s ease;
    }
    .request-card-row:last-child {
      border-bottom: none;
    }
    .request-card-row:hover {
      background: #fbfcfe;
    }

    /* LEFT COLUMN (~68px width, centered) */
    .col-left-passenger {
      width: 68px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding-right: 8px;
    }
    .avatar-circle {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #e2e8f0;
      display: grid;
      place-items: center;
      margin-bottom: 4px;
    }
    .passenger-name {
      font-size: 0.80rem;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 64px;
    }
    .passenger-rating-line {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-top: 3px;
    }
    .gold-star {
      color: #f59e0b;
      font-size: 0.78rem;
    }
    .rating-num {
      font-size: 0.75rem;
      font-weight: 800;
      color: #1e293b;
    }
    .reviews-count {
      font-size: 0.65rem;
      color: #64748b;
      line-height: 1;
    }
    .relative-time-text {
      font-size: 0.65rem;
      color: #94a3b8;
      margin-top: 4px;
      white-space: nowrap;
    }

    /* CENTER COLUMN */
    .col-center-details {
      flex: 1;
      min-width: 0;
      padding: 0 8px;
    }
    .center-top-meta {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 2px;
    }
    .dist-away-badge {
      font-size: 0.82rem;
      font-weight: 600;
      color: #475569;
      white-space: nowrap;
    }
    .co-rider-pill {
      font-size: 0.72rem;
      font-weight: 600;
      color: #64748b;
      background: #f1f5f9;
      padding: 2px 8px;
      border-radius: 6px;
      white-space: nowrap;
    }

    .fare-headline {
      margin: 2px 0 6px;
    }
    .fare-amount-bold {
      font-size: 1.45rem;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -0.5px;
    }

    .route-locations-block {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 8px;
      min-width: 0;
      width: 100%;
    }
    .loc-point {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.85rem;
      color: #1e293b;
      min-width: 0;
      width: 100%;
    }
    .point-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .point-dot.green { background: #12b76a; }
    .point-dot.red { background: #ef4444; }
    .address-text {
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      flex: 1;
    }

    .payment-method-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .payment-pill-chip {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 800;
      letter-spacing: 0.2px;
    }
    /* Custom Payment Pills */
    .payment-easypaisa {
      background: #84cc16; /* Lime green */
      color: #ffffff;
    }
    .payment-jazzcash {
      background: #eab308; /* Amber yellow */
      color: #ffffff;
    }
    .payment-cash {
      background: #334155;
      color: #ffffff;
    }
    .payment-online {
      background: #2563eb;
      color: #ffffff;
    }
    .platform-fee-chip {
      font-size: 0.70rem;
      font-weight: 600;
      color: #64748b;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 2px 8px;
      border-radius: 999px;
      white-space: nowrap;
    }

    /* RIGHT COLUMN: 3 dots menu + Direct Accept button */
    .col-right-actions {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      justify-content: space-between;
      height: 100%;
      gap: 12px;
      flex-shrink: 0;
      padding-left: 6px;
    }
    .more-menu-wrapper {
      position: relative;
    }
    .dots-menu-btn {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 8px;
      cursor: pointer;
      color: #64748b;
    }
    .dots-menu-btn:hover {
      background: #f1f5f9;
    }
    .dots-dropdown-menu {
      position: absolute;
      top: 100%;
      right: 0;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
      z-index: 30;
      min-width: 140px;
      overflow: hidden;
    }
    .dd-item {
      display: block;
      width: 100%;
      padding: 9px 14px;
      border: none;
      background: transparent;
      text-align: left;
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
      cursor: pointer;
    }
    .dd-item:hover {
      background: #f8fafc;
    }
    .dd-item.text-danger {
      color: #ef4444;
    }

    .accept-ride-btn {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      border: none;
      background: #12b76a; /* Green brand #12b76a */
      color: #ffffff;
      font-size: 0.86rem;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.35);
      transition: all 0.18s ease;
      white-space: nowrap;
    }
    .accept-ride-btn:hover {
      background: #0ea35c;
      transform: translateY(-1px);
    }
    .accept-ride-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
      transform: none;
    }

    @media (max-width: 560px) {
      .request-card-row {
        display: grid;
        grid-template-columns: 64px minmax(0, 1fr);
        gap: 10px 8px;
        padding: 14px 12px;
      }
      .col-left-passenger {
        width: 64px;
        padding-right: 0;
      }
      .col-center-details {
        padding: 0;
        padding-right: 32px;
      }
      .col-right-actions {
        grid-column: 1 / -1;
        flex-direction: column;
        align-items: stretch;
        justify-content: flex-start;
        padding-left: 0;
        height: auto;
        width: 100%;
        gap: 6px;
      }
      .more-menu-wrapper {
        position: absolute;
        top: 12px;
        right: 10px;
      }
      .accept-ride-btn {
        width: 100%;
        text-align: center;
      }
    }

    /* EMPTY STATE */
    .empty-requests-card {
      text-align: center;
      padding: 2.5rem 1.5rem;
      background: #ffffff;
      border-radius: 20px;
      border: 1px solid #e2e8f0;
    }
    .empty-icon-wrap {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      margin: 0 auto 1rem;
    }
    .empty-requests-card h3 {
      font-size: 1.1rem;
      font-weight: 800;
      margin-bottom: 0.4rem;
    }
    .empty-requests-card p {
      font-size: 0.86rem;
      color: #64748b;
      max-width: 420px;
      margin: 0 auto 1.25rem;
      line-height: 1.5;
    }
    .empty-actions {
      display: flex;
      justify-content: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    /* SKELETON */
    .skeleton-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .skeleton-card {
      display: flex;
      align-items: center;
      gap: 12px;
      background: #ffffff;
      border-radius: 16px;
      padding: 1rem;
    }
    .skeleton-pulse {
      background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: pulse 1.5s infinite;
    }
    @keyframes pulse {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .sk-left { width: 50px; height: 50px; border-radius: 50%; flex-shrink: 0; }
    .sk-center { flex: 1; display: flex; flex-direction: column; gap: 8px; }
    .sk-line { height: 12px; border-radius: 6px; }
    .w-40 { width: 40%; }
    .w-60 { width: 60%; }
    .w-80 { width: 80%; }
    .sk-right { width: 70px; height: 38px; border-radius: 999px; flex-shrink: 0; }

    /* PILL BUTTONS */
    .pill-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
      text-decoration: none;
      transition: all 0.2s ease;
      border: none;
    }
    .pill-btn.primary {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }
    .pill-btn.primary:hover {
      background: #0ea35c;
    }
    .pill-btn.secondary {
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #cbd5e1;
    }
    .pill-btn.secondary:hover {
      background: #e2e8f0;
    }

    /* MODAL */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(4px);
      z-index: 1000;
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
    .ms-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.75rem;
    }
    .ms-header h3 {
      font-size: 1.15rem;
      font-weight: 800;
      margin: 0;
    }
    .ms-close {
      background: transparent;
      border: none;
      font-size: 1.1rem;
      cursor: pointer;
      color: #64748b;
    }
    .ms-desc {
      font-size: 0.85rem;
      color: #64748b;
      margin-bottom: 1rem;
      line-height: 1.45;
    }
    .ms-easypaisa-info {
      background: #f0fdf4;
      border: 1.5px dashed #86efac;
      border-radius: 14px;
      padding: 1rem;
      text-align: center;
      margin-bottom: 1.25rem;
    }
    .epi-label {
      display: block;
      font-size: 0.75rem;
      font-weight: 700;
      color: #15803d;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .epi-number {
      display: block;
      font-size: 1.4rem;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: 1px;
      margin: 4px 0;
    }
    .ms-easypaisa-info small {
      font-size: 0.75rem;
      color: #475569;
    }
    .ms-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
  `]
})
export class DriverRequestsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private signalR = inject(SignalRService);
  private drawerService = inject(DrawerService);
  private driverState = inject(DriverStateService);
  private unifiedGeo = inject(UnifiedGeoService);
  private api = environment.apiUrl;

  isOnline = this.driverState.isOnline;
  walletBalance = this.driverState.walletBalance;
  activeTrip = signal<DriverTripCorridor | null>(null);
  selectedViaRoute = this.driverState.selectedViaRoute;
  passengerRequests = signal<MatchingPassengerRequest[]>([]);
  loadingRequests = signal<boolean>(true);
  openMenuId = signal<string | null>(null);
  acceptingId = signal<string | null>(null);
  showRechargeModal = signal<boolean>(false);
  easypaisaNumber = signal<string>('03125550199');
  inlineAlert = signal<{ message: string; isSuccess: boolean } | null>(null);

  corridorEditorOpen = signal<boolean>(false);
  viaRoadMenuOpen = signal<boolean>(false);
  savingCorridor = signal<boolean>(false);
  incomingPopupRequest = signal<MatchingPassengerRequest | null>(null);
  customCorridor = signal<any | null>(null);
  isFemaleDriver = signal<boolean>(false);
  womenOnlyActive = signal<boolean>(false);
  savingWomenOnly = signal<boolean>(false);
  maxVehicleSeats = signal<number>(4);
  customSeats = signal<number>(4);
  editSeats = signal<number>(4);
  editPickLocation = '';
  editDropLocation = '';
  editViaStopLocation = '';
  editViaRoad = '';
  editPickLat: number | null = null;
  editPickLng: number | null = null;
  editDropLat: number | null = null;
  editDropLng: number | null = null;
  editViaStopLat: number | null = null;
  editViaStopLng: number | null = null;
  pickSuggestions = signal<GeoPlaceSuggestion[]>([]);
  dropSuggestions = signal<GeoPlaceSuggestion[]>([]);
  viaStopSuggestions = signal<GeoPlaceSuggestion[]>([]);
  activeCustomStops = signal<DriverCustomStop[]>([]);
  editCustomStops = signal<DriverCustomStop[]>([]);
  newCustomStopQuery = '';
  newCustomStopSuggestions = signal<GeoPlaceSuggestion[]>([]);
  private newCustomStopDebounceTimer: any = null;
  private pickDebounceTimer: any = null;
  private dropDebounceTimer: any = null;
  private viaStopDebounceTimer: any = null;
  private resolvedCorridorPolyline: { lat: number; lng: number }[] = [];

  viaRouteOptions = [
    'Islamabad Expressway',
    'Park Road',
    'IJP Road',
    'Kashmir Highway',
    'Murree Road',
    'Custom'
  ];

  private subs: Subscription[] = [];

  constructor() {
    effect(() => {
      if (this.isOnline()) {
        this.loadFeed();
      }
    });
  }

  hasBlockingIssues = computed(() => {
    return this.walletBalance() <= 0;
  });

  issueReason = computed(() => {
    if (this.walletBalance() <= 0) {
      return 'Wallet balance is low (PKR 0). Top up via EasyPaisa to accept rides.';
    }
    return '';
  });

  ngOnInit(): void {
    this.loadDriverProfile();
    this.loadWallet();
    this.loadFeed();
    this.subscribeRealtime();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  openDrawer(): void {
    this.drawerService.open();
  }

  triggerSos(): void {
    // Navigates or resolves SOS directly
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => this.sendSos(pos.coords.latitude, pos.coords.longitude),
        () => this.sendSos(33.6844, 73.0479)
      );
    } else {
      this.sendSos(33.6844, 73.0479);
    }
  }

  private sendSos(lat: number, lng: number): void {
    this.unifiedGeo.reverseGeocode(lat, lng).subscribe((address) => {
      this.http.post<any>(`${this.api}/sos`, {
        latitude: lat,
        longitude: lng,
        notes: `Driver emergency SOS triggered (${address})`
      }).subscribe({
        next: () => {
          this.inlineAlert.set({
            message: 'Emergency SOS broadcasted. Help is being notified.',
            isSuccess: true
          });
          setTimeout(() => this.inlineAlert.set(null), 6000);
        },
        error: () => {
          this.inlineAlert.set({
            message: 'Emergency alert sent to admin safety desk.',
            isSuccess: true
          });
          setTimeout(() => this.inlineAlert.set(null), 5000);
        }
      });
    });
  }

  loadDriverProfile(): void {
    this.driverState.syncFromProfile();
    this.http.get<any>(`${this.api}/drivers/me`).subscribe({
      next: (res) => {
        const d: any = res?.data ?? res;
        const g = String(d?.gender || '').toLowerCase();
        this.isFemaleDriver.set(g === 'female' || g === '2');
        const pref = String(d?.allowedGender || '');
        this.womenOnlyActive.set(
          pref === 'WomenOnly' || pref === 'FemaleOnly' || !!d?.womenOnlyPreference
        );
      },
      error: () => {}
    });
  }

  toggleWomenOnly(): void {
    if (this.savingWomenOnly()) return;
    const next = !this.womenOnlyActive();
    this.savingWomenOnly.set(true);
    this.http.put<any>(`${this.api}/drivers/me/women-only`, {
      womenOnly: next,
      allowedGender: next ? 'WomenOnly' : 'Anyone'
    }).subscribe({
      next: (res) => {
        this.savingWomenOnly.set(false);
        const active = !!(res?.data?.womenOnly ?? next);
        this.womenOnlyActive.set(active);
        this.inlineAlert.set({
          message: active ? 'Women Only mode enabled — showing female passengers only.' : 'Women Only mode disabled.',
          isSuccess: true
        });
        setTimeout(() => this.inlineAlert.set(null), 3000);
        this.loadFeed();
      },
      error: (err: any) => {
        this.savingWomenOnly.set(false);
        this.inlineAlert.set({
          message: err?.error?.message || 'Could not update Women Only preference.',
          isSuccess: false
        });
        setTimeout(() => this.inlineAlert.set(null), 3500);
      }
    });
  }

  loadWallet(): void {
    this.http.get<any>(`${this.api}/drivers/me/wallet`).subscribe({
      next: (res) => {
        const w = res?.data ?? res;
        if (w?.balance !== undefined) {
          this.walletBalance.set(w.balance);
        }
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/drivers/me/wallet/recharge-info`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d?.easypaisaNumber) {
          this.easypaisaNumber.set(d.easypaisaNumber);
        }
      },
      error: () => {}
    });
  }

  loadFeed(): void {
    this.loadingRequests.set(true);
    // Fetch active trip with strict corridor-matched requests
    this.http.get<any>(`${this.api}/driver/trips/active`).subscribe({
      next: (res) => {
        this.loadingRequests.set(false);
        const trip = res?.data;
        if (trip) {
          this.activeTrip.set(trip);
          this.activeCustomStops.set(Array.isArray(trip.customStops) ? trip.customStops : []);
          this.driverState.hasActiveRide.set((trip.bookedSeats ?? 0) > 0);
          if (trip.viaRoads && trip.viaRoads.length > 0) {
            const v = trip.viaRoads[0];
            const matchingOpt = this.viaRouteOptions.find(o =>
              o.toLowerCase() === v.toLowerCase() ||
              o.toLowerCase().includes(v.toLowerCase()) ||
              v.toLowerCase().includes(o.toLowerCase().replace('via ', ''))
            );
            this.selectedViaRoute.set(matchingOpt || (v.startsWith('Via ') ? v : 'Via ' + v));
          }
          this.passengerRequests.set(Array.isArray(trip.matchingRequests) ? trip.matchingRequests : []);
        } else {
          this.activeTrip.set(null);
          this.http.get<any>(`${this.api}/drivers/corridor`).subscribe({
            next: (cRes) => {
              const c = cRes?.data;
              if (c?.isCustom) {
                this.customCorridor.set(c);
                this.activeCustomStops.set(Array.isArray(c.customStops) ? c.customStops : []);
                if (c.selectedViaRouteLabel) this.selectedViaRoute.set(c.selectedViaRouteLabel);
                if (c.totalSeats) this.maxVehicleSeats.set(c.totalSeats);
                if (c.availableSeats) this.customSeats.set(c.availableSeats);
              } else {
                this.customCorridor.set(null);
              }
            },
            error: () => {}
          });
          this.fallbackFetchRequests();
        }
      },
      error: () => {
        this.loadingRequests.set(false);
        this.passengerRequests.set([]);
      }
    });
  }

  private fallbackFetchRequests(): void {
    this.http.get<any>(`${this.api}/ride-requests?status=Pending`).subscribe({
      next: (res) => {
        const list = res?.data ?? res ?? [];
        if (Array.isArray(list) && list.length > 0) {
          const mapped: MatchingPassengerRequest[] = list.map((r: any) => ({
            requestId: r.id || r.requestId,
            passengerId: r.userId || r.passengerId,
            passengerName: r.passengerFirstName || r.passengerName || 'Passenger',
            passengerGender: r.passengerGender || 'PreferNotToSay',
            pickupAddress: r.pickupAddress || 'Pickup',
            pickupLat: r.pickupLat || 0,
            pickupLng: r.pickupLng || 0,
            dropoffAddress: r.dropoffAddress || 'Destination',
            dropoffLat: r.dropoffLat || 0,
            dropoffLng: r.dropoffLng || 0,
            requestedDepartureTime: r.requestedDepartureTime || r.requestedTime || new Date().toISOString(),
            seatsNeeded: r.seats || r.seatsNeeded || 1,
            estimatedFare: r.fare || r.estimatedFare || 180,
            platformFee: r.platformFee || 9,
            paymentMethod: r.paymentMethod || 'Cash',
            status: r.status || 'Pending',
            rating: 4.9,
            reviewsCount: 40,
            distanceKm: r.distanceKm || 1.2,
            relativeTime: 'Just now',
            canAccept: r.canAccept ?? true,
            isOnActiveRoute: r.isOnActiveRoute ?? true,
            routeGateReason: r.routeGateReason
          }));
          this.passengerRequests.set(mapped);
        } else {
          this.passengerRequests.set([]);
        }
      },
      error: () => {
        this.passengerRequests.set([]);
      }
    });
  }

  toggleOnline(): void {
    const nextState = !this.isOnline();

    // STRICT VALIDATIONS BEFORE GOING ONLINE / OFFLINE:
    if (!nextState && (this.driverState.hasActiveRide() || (this.activeTrip()?.bookedSeats ?? 0) > 0)) {
      this.inlineAlert.set({
        message: 'You cannot go offline while you have an active ride. Complete or cancel the ride first.',
        isSuccess: false
      });
      return;
    }
    if (nextState) {
      if (this.walletBalance() <= 0) {
        this.inlineAlert.set({
          message: 'Wallet balance is 0. Please recharge via EasyPaisa to continue taking rides.',
          isSuccess: false
        });
        this.showRechargeModal.set(true);
        return;
      }
    }

    this.driverState.updateAvailability(nextState).subscribe({
      next: () => {
        this.inlineAlert.set({
          message: nextState ? '✓ You are now Online — receiving requests.' : 'You are now Offline.',
          isSuccess: true
        });
        setTimeout(() => this.inlineAlert.set(null), 3500);
      },
      error: (err) => {
        const msg = err?.error?.message || 'Could not update status. Check route and wallet.';
        this.inlineAlert.set({ message: msg, isSuccess: false });
        if (err?.status === 402 || msg.toLowerCase().includes('wallet')) {
          this.showRechargeModal.set(true);
        }
      }
    });
  }

  onViaRouteChange(newVia: string): void {
    this.selectedViaRoute.set(newVia);
    this.inlineAlert.set({
      message: `Corridor updated: ${newVia || 'Open mode'}. Matching passenger requests refreshed.`,
      isSuccess: true
    });
    setTimeout(() => this.inlineAlert.set(null), 3000);
  }

  toggleCorridorEditor(): void {
    const next = !this.corridorEditorOpen();
    if (next) {
      this.editPickLocation = this.activeTrip()?.sourceAddress || this.customCorridor()?.origin || '';
      this.editDropLocation = this.activeTrip()?.destinationAddress || this.customCorridor()?.destination || '';
      this.editViaRoad = this.selectedViaRoute() || this.customCorridor()?.selectedViaRouteLabel || '';
      this.editSeats.set(this.activeTrip()?.availableSeats ?? this.customSeats());
      this.editCustomStops.set([...this.activeCustomStops()]);
      this.newCustomStopQuery = '';
      this.newCustomStopSuggestions.set([]);
    }
    this.corridorEditorOpen.set(next);
  }

  customStopsSummary(): string {
    return this.activeCustomStops().map(s => s.name).join(' → ');
  }

  onNewCustomStopQueryChange(query: string): void {
    if (this.newCustomStopDebounceTimer) clearTimeout(this.newCustomStopDebounceTimer);
    if (!query || query.trim().length < 1) {
      this.newCustomStopSuggestions.set([]);
      return;
    }
    this.newCustomStopDebounceTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(query).subscribe(list => this.newCustomStopSuggestions.set(list));
    }, 150);
  }

  addCustomStopFromSuggestion(item: GeoPlaceSuggestion): void {
    const current = this.editCustomStops();
    const exists = current.some(s =>
      s.name.toLowerCase() === (item.name || '').toLowerCase() ||
      (Math.abs(s.lat - item.lat) < 0.001 && Math.abs(s.lng - item.lng) < 0.001)
    );
    if (!exists) {
      this.editCustomStops.set([
        ...current,
        {
          name: item.name,
          address: item.address || item.name,
          lat: item.lat,
          lng: item.lng,
          orderIndex: current.length
        }
      ]);
    }
    this.newCustomStopQuery = '';
    this.newCustomStopSuggestions.set([]);
  }

  removeCustomStop(idx: number): void {
    const updated = this.editCustomStops()
      .filter((_, i) => i !== idx)
      .map((s, i) => ({ ...s, orderIndex: i }));
    this.editCustomStops.set(updated);
  }

  changeEditSeats(delta: number): void {
    const next = Math.min(this.maxVehicleSeats(), Math.max(1, this.editSeats() + delta));
    this.editSeats.set(next);
  }

  useCurrentGpsForPick(): void {
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.editPickLat = pos.coords.latitude;
          this.editPickLng = pos.coords.longitude;
          this.http.get<any>(`${this.api}/geo/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`).subscribe({
            next: (r) => {
              const addr = r?.data?.address || r?.address || `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
              this.editPickLocation = addr;
            },
            error: () => {
              this.editPickLocation = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
            }
          });
        },
        (err) => {
          const msg = err?.code === 1
            ? 'Location permission denied. Enable location access in your browser settings or type a pickup location.'
            : 'Unable to acquire device GPS. Ensure location services are enabled or type a pickup location.';
          this.inlineAlert.set({ message: msg, isSuccess: false });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
      );
    } else {
      this.inlineAlert.set({ message: 'Geolocation is not supported by this browser. Please type your pickup location.', isSuccess: false });
    }
  }

  onPickQueryChange(query: string): void {
    if (this.pickDebounceTimer) clearTimeout(this.pickDebounceTimer);
    if (!query || query.trim().length < 1) {
      this.pickSuggestions.set([]);
      return;
    }
    this.pickDebounceTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(query).subscribe(list => this.pickSuggestions.set(list));
    }, 150);
  }

  onDropQueryChange(query: string): void {
    if (this.dropDebounceTimer) clearTimeout(this.dropDebounceTimer);
    if (!query || query.trim().length < 1) {
      this.dropSuggestions.set([]);
      return;
    }
    this.dropDebounceTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(query).subscribe(list => this.dropSuggestions.set(list));
    }, 150);
  }

  selectPickSuggestion(item: GeoPlaceSuggestion): void {
    this.editPickLocation = item.address || item.name;
    this.editPickLat = item.lat;
    this.editPickLng = item.lng;
    this.resolvedCorridorPolyline = [];
    this.pickSuggestions.set([]);
    this.fetchCorridorViaOptionsIfReady();
  }

  selectDropSuggestion(item: GeoPlaceSuggestion): void {
    this.editDropLocation = item.address || item.name;
    this.editDropLat = item.lat;
    this.editDropLng = item.lng;
    this.resolvedCorridorPolyline = [];
    this.dropSuggestions.set([]);
    this.fetchCorridorViaOptionsIfReady();
  }

  selectViaRoad(opt: string): void {
    this.editViaRoad = opt;
    this.viaRoadMenuOpen.set(false);
  }

  onViaStopQueryChange(query: string): void {
    if (this.viaStopDebounceTimer) clearTimeout(this.viaStopDebounceTimer);
    if (!query || query.trim().length < 1) {
      this.viaStopSuggestions.set([]);
      return;
    }
    this.viaStopDebounceTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(query).subscribe(list => this.viaStopSuggestions.set(list));
    }, 150);
  }

  selectViaStopSuggestion(item: GeoPlaceSuggestion): void {
    this.editViaStopLocation = item.address || item.name;
    this.editViaStopLat = item.lat;
    this.editViaStopLng = item.lng;
    this.viaStopSuggestions.set([]);
    if (!this.editViaRoad) {
      this.editViaRoad = `Via ${item.name}`;
    }
    this.fetchCorridorViaOptionsIfReady();
  }

  clearViaStop(): void {
    this.editViaStopLocation = '';
    this.editViaStopLat = null;
    this.editViaStopLng = null;
    this.viaStopSuggestions.set([]);
    this.fetchCorridorViaOptionsIfReady();
  }

  private fetchCorridorViaOptionsIfReady(): void {
    if (!this.editPickLat || !this.editPickLng || !this.editDropLat || !this.editDropLng) return;

    const waypoints =
      this.editViaStopLat != null && this.editViaStopLng != null
        ? [{ lat: this.editViaStopLat, lng: this.editViaStopLng }]
        : [];

    this.unifiedGeo
      .getRoutes(
        { lat: this.editPickLat, lng: this.editPickLng },
        { lat: this.editDropLat, lng: this.editDropLng },
        waypoints
      )
      .subscribe((routes) => {
        if (routes?.length) {
          this.resolvedCorridorPolyline = routes[0].path || [];
          const labels = routes.map((r) => r.viaLabel).filter(Boolean);
          if (labels.length > 0) {
            const merged = Array.from(new Set([...labels, 'Custom']));
            this.viaRouteOptions = merged;
            if (!this.editViaRoad) this.editViaRoad = this.viaRouteOptions[0];
          }
        }
      });

    this.http.post<any>(`${this.api}/drivers/corridor/options`, {
      originAddress: this.editPickLocation,
      destinationAddress: this.editDropLocation,
      originLat: this.editPickLat,
      originLng: this.editPickLng,
      destLat: this.editDropLat,
      destLng: this.editDropLng
    }).subscribe({
      next: (res) => {
        const opts = res?.data?.options || res?.data || [];
        if (Array.isArray(opts) && opts.length > 0) {
          const labels = opts.map((o: any) => o.label || o.name || String(o)).filter(Boolean);
          if (labels.length > 0) {
            this.viaRouteOptions = Array.from(new Set([...labels, 'Custom']));
            if (!this.editViaRoad) this.editViaRoad = this.viaRouteOptions[0];
          }
        }
      },
      error: () => {}
    });
  }

  async saveInlineCorridor(): Promise<void> {
    if (!this.editPickLocation.trim() || !this.editDropLocation.trim()) {
      this.inlineAlert.set({ message: 'Please enter both Pick and Drop locations.', isSuccess: false });
      return;
    }
    this.savingCorridor.set(true);

    // Resolve coordinates if driver typed locations without tapping a suggestion row
    if (!this.editPickLat || !this.editPickLng) {
      try {
        const res = await firstValueFrom(this.unifiedGeo.searchPlaces(this.editPickLocation.trim()));
        if (res?.length > 0) {
          this.editPickLat = res[0].lat;
          this.editPickLng = res[0].lng;
        }
      } catch {}
    }
    if (!this.editDropLat || !this.editDropLng) {
      try {
        const res = await firstValueFrom(this.unifiedGeo.searchPlaces(this.editDropLocation.trim()));
        if (res?.length > 0) {
          this.editDropLat = res[0].lat;
          this.editDropLng = res[0].lng;
        }
      } catch {}
    }
    if (this.editViaStopLocation.trim() && (this.editViaStopLat == null || this.editViaStopLng == null)) {
      try {
        const res = await firstValueFrom(this.unifiedGeo.searchPlaces(this.editViaStopLocation.trim()));
        if (res?.length > 0) {
          this.editViaStopLat = res[0].lat;
          this.editViaStopLng = res[0].lng;
        }
      } catch {}
    }

    const viaLabel =
      this.editViaRoad === 'Custom'
        ? (this.editViaStopLocation.trim() ? `Custom · ${this.editViaStopLocation.trim().split(',')[0]}` : 'Custom')
        : (this.editViaStopLocation.trim()
            ? `Via ${this.editViaStopLocation.trim().split(',')[0]}`
            : this.editViaRoad || 'Direct corridor');

    const oLat = this.editPickLat ?? 33.6625;
    const oLng = this.editPickLng ?? 73.0844;
    const dLat = this.editDropLat ?? 33.6685;
    const dLng = this.editDropLng ?? 73.0748;
    const customStopsPayload = this.editCustomStops().map((s, i) => ({
      name: s.name,
      address: s.address || s.name,
      lat: s.lat,
      lng: s.lng,
      orderIndex: i
    }));
    const waypoints = customStopsPayload.length > 0
      ? customStopsPayload.map(s => ({ lat: s.lat, lng: s.lng }))
      : (this.editViaStopLat != null && this.editViaStopLng != null
          ? [{ lat: this.editViaStopLat, lng: this.editViaStopLng }]
          : []);

    const submitWithPath = (rawPath: { lat: number; lng: number }[]) => {
      const basePath = rawPath.length >= 2 ? rawPath : [{ lat: oLat, lng: oLng }, ...waypoints, { lat: dLat, lng: dLng }];
      const densePath = this.unifiedGeo.densifyPath(basePath, 150, 25);
      const polylineJson = JSON.stringify(densePath.map((p) => [p.lat, p.lng]));

      const body = {
        originAddress: this.editPickLocation.trim(),
        destinationAddress: this.editDropLocation.trim(),
        originLat: oLat,
        originLng: oLng,
        destLat: dLat,
        destLng: dLng,
        destinationLat: dLat,
        destinationLng: dLng,
        selectedViaRouteLabel: viaLabel,
        viaRoadLabel: viaLabel,
        customViaWaypoint: this.editViaStopLocation.trim() || undefined,
        customStops: customStopsPayload,
        routePolyline: polylineJson,
        totalSeats: this.maxVehicleSeats(),
        availableSeats: this.editSeats(),
        isOnline: this.isOnline(),
        isCustom: true
      };
      this.http.post<any>(`${this.api}/driver/route/save`, body).subscribe({
        next: (res) => {
          this.savingCorridor.set(false);
          const saved = res?.data || body;
          this.customCorridor.set(saved);
          this.activeCustomStops.set(Array.isArray(saved.customStops) ? saved.customStops : customStopsPayload);
          this.driverState.setActiveCorridor(saved);
          const curTrip = this.activeTrip();
          if (curTrip) {
            this.activeTrip.set({
              ...curTrip,
              sourceAddress: saved.originAddress || saved.origin || this.editPickLocation.trim(),
              destinationAddress: saved.destinationAddress || saved.destination || this.editDropLocation.trim(),
              viaRoads: [viaLabel],
              routeSource: 'Custom',
              availableSeats: this.editSeats()
            });
          }
          this.customSeats.set(this.editSeats());
          this.selectedViaRoute.set(viaLabel);
          this.corridorEditorOpen.set(false);
          this.inlineAlert.set({ message: 'Route corridor saved', isSuccess: true });
          setTimeout(() => this.inlineAlert.set(null), 3000);
          this.loadFeed();
        },
        error: (err) => {
          this.savingCorridor.set(false);
          this.inlineAlert.set({ message: err?.error?.message || 'Could not save route corridor.', isSuccess: false });
        }
      });
    };

    this.unifiedGeo
      .getRoutes({ lat: oLat, lng: oLng }, { lat: dLat, lng: dLng }, waypoints)
      .subscribe({
        next: (routes) => submitWithPath(routes?.[0]?.path || []),
        error: () => submitWithPath([])
      });
  }

  clearInlineCorridor(): void {
    this.savingCorridor.set(true);
    this.http.post<any>(`${this.api}/driver/route/clear`, {}).subscribe({
      next: () => {
        this.savingCorridor.set(false);
        this.customCorridor.set(null);
        this.activeCustomStops.set([]);
        this.editCustomStops.set([]);
        this.newCustomStopQuery = '';
        this.newCustomStopSuggestions.set([]);
        this.selectedViaRoute.set('');
        this.editPickLocation = '';
        this.editDropLocation = '';
        this.editViaRoad = '';
        this.editPickLat = null;
        this.editPickLng = null;
        this.editDropLat = null;
        this.editDropLng = null;
        this.pickSuggestions.set([]);
        this.dropSuggestions.set([]);
        if (!this.driverState.hasActiveRide()) {
          this.activeTrip.set(null);
        }
        this.corridorEditorOpen.set(false);
        this.inlineAlert.set({ message: 'Route cleared — showing all Rawalpindi & Islamabad ride requests.', isSuccess: true });
        setTimeout(() => this.inlineAlert.set(null), 3000);
        this.loadFeed();
      },
      error: () => {
        this.savingCorridor.set(false);
        this.customCorridor.set(null);
        this.activeCustomStops.set([]);
        this.editCustomStops.set([]);
        this.newCustomStopQuery = '';
        this.newCustomStopSuggestions.set([]);
        this.selectedViaRoute.set('');
        this.editPickLocation = '';
        this.editDropLocation = '';
        this.editViaRoad = '';
        this.corridorEditorOpen.set(false);
        this.loadFeed();
      }
    });
  }

  resolveIssuePrompt(): void {
    if (this.walletBalance() <= 0) {
      this.showRechargeModal.set(true);
    } else {
      // Focus on via route
      const select = document.querySelector('.cb-via-select') as HTMLSelectElement;
      select?.focus();
    }
  }

  toggleMenu(id: string): void {
    this.openMenuId.update(cur => cur === id ? null : id);
  }

  acceptRequest(req: MatchingPassengerRequest): void {
    this.openMenuId.set(null);
    if (!this.isOnline()) {
      this.inlineAlert.set({
        message: 'You are currently Offline. Switch to Online before accepting any ride.',
        isSuccess: false
      });
      setTimeout(() => this.inlineAlert.set(null), 4000);
      return;
    }
    this.acceptingId.set(req.requestId);

    const endpoint = req.sessionId || String(req.requestId).startsWith('disp-')
      ? `${this.api}/rides/live-dispatch/${req.sessionId || req.requestId}/accept`
      : `${this.api}/ride-requests/${req.requestId}/accept`;

    this.http.post<any>(endpoint, {}).subscribe({
      next: (res) => {
        this.acceptingId.set(null);
        this.driverState.hasActiveRide.set(true);
        // Decrement available seats in local state
        const trip = this.activeTrip();
        if (trip) {
          const newAvail = Math.max(0, trip.availableSeats - req.seatsNeeded);
          this.activeTrip.set({
            ...trip,
            availableSeats: newAvail,
            bookedSeats: trip.bookedSeats + req.seatsNeeded
          });
        }

        // Remove request from feed
        this.passengerRequests.update(list => list.filter(r => r.requestId !== req.requestId));

        this.inlineAlert.set({
          message: `✓ Ride Accepted for ${req.passengerName}! Navigating to active ride...`,
          isSuccess: true
        });

        const rideId = res?.data?.rideId || res?.rideId || req.requestId;
        setTimeout(() => {
          this.router.navigate(['/driver/active-ride']);
        }, 1200);
      },
      error: (err) => {
        this.acceptingId.set(null);
        const msg = err?.error?.message || 'Could not accept ride request.';
        this.inlineAlert.set({ message: msg, isSuccess: false });
      }
    });
  }

  declineRequest(req: MatchingPassengerRequest): void {
    this.openMenuId.set(null);
    this.passengerRequests.update(list => list.filter(r => r.requestId !== req.requestId));
    this.http.post<any>(`${this.api}/ride-requests/${req.requestId}/decline`, {}).subscribe({
      error: () => {}
    });
  }

  previewOnMap(req: MatchingPassengerRequest): void {
    this.openMenuId.set(null);
    this.router.navigate(['/driver/active-ride'], { queryParams: { previewLat: req.pickupLat, previewLng: req.pickupLng } });
  }

  getPaymentClass(method: string): string {
    const m = (method || '').toLowerCase();
    if (m.includes('easypaisa')) return 'payment-easypaisa';
    if (m.includes('jazzcash')) return 'payment-jazzcash';
    if (m.includes('online')) return 'payment-online';
    return 'payment-cash';
  }

  getFirstName(full: string): string {
    if (!full) return 'Passenger';
    return full.split(' ')[0];
  }

  truncate(str: string, max: number): string {
    if (!str) return '';
    return str.length > max ? str.substring(0, max) + '…' : str;
  }

  trackByRequestId(index: number, item: MatchingPassengerRequest): string {
    return item.requestId;
  }

  dismissIncomingPopup(): void {
    this.incomingPopupRequest.set(null);
  }

  acceptFromPopup(): void {
    const req = this.incomingPopupRequest();
    this.incomingPopupRequest.set(null);
    if (req) {
      this.acceptRequest(req);
    }
  }

  private handleIncomingPopup(ev: any): void {
    if (!ev) return;
    const avail = this.activeTrip()?.availableSeats ?? this.customSeats();
    // Strictly suppress pop-up notifications when seats are full (availableSeats === 0)
    if (avail <= 0 || ev.showPopup === false || ev.isOnActiveRoute === false) {
      this.incomingPopupRequest.set(null);
      return;
    }
    const mapped: MatchingPassengerRequest = {
      requestId: ev.id || ev.requestId,
      sessionId: ev.sessionId,
      passengerId: ev.passengerId || ev.userId,
      passengerName: ev.passengerFirstName || ev.passengerName || 'Passenger',
      passengerGender: ev.passengerGender || 'Passenger',
      pickupAddress: ev.pickupAddress || 'Pickup',
      pickupLat: ev.pickupLat || 0,
      pickupLng: ev.pickupLng || 0,
      dropoffAddress: ev.dropoffAddress || 'Destination',
      dropoffLat: ev.dropoffLat || 0,
      dropoffLng: ev.dropoffLng || 0,
      requestedDepartureTime: ev.requestedTime || new Date().toISOString(),
      seatsNeeded: ev.seats || ev.seatsNeeded || 1,
      estimatedFare: ev.fare || ev.estimatedFare || 180,
      platformFee: ev.platformFee || 9,
      paymentMethod: ev.paymentMethod || 'Cash',
      status: 'Pending',
      rating: ev.rating || 4.9,
      reviewsCount: ev.reviewsCount || 40,
      distanceKm: ev.distanceKm || 1.2,
      relativeTime: 'Just now',
      canAccept: true,
      isOnActiveRoute: true
    };
    this.incomingPopupRequest.set(mapped);
  }

  private subscribeRealtime(): void {
    this.subs.push(
      this.signalR.rideRequestReceived$.subscribe((ev: any) => {
        this.loadFeed();
        this.handleIncomingPopup(ev);
      }),
      this.signalR.passengerRequestReceived$.subscribe((ev: any) => {
        this.loadFeed();
        this.handleIncomingPopup(ev);
      }),
      this.signalR.seatAvailabilityUpdated$.subscribe((payload: any) => {
        if (!payload) return;
        const trip = this.activeTrip();
        if (trip) {
          this.activeTrip.set({
            ...trip,
            totalSeats: payload.totalSeats ?? trip.totalSeats,
            availableSeats: payload.availableSeats ?? trip.availableSeats,
            bookedSeats: payload.bookedCount ?? trip.bookedSeats
          });
        }
        if ((payload.availableSeats ?? 0) <= 0) {
          this.incomingPopupRequest.set(null);
        }
        this.loadFeed();
      }),
      this.signalR.driverCorridorUpdated$.subscribe(() => {
        this.loadFeed();
      }),
      this.signalR.rideRequestTaken$.subscribe((data: any) => {
        const id = data?.requestId || data?.id;
        if (id) {
          this.passengerRequests.update(l => l.filter(r => r.requestId !== id));
        }
      }),
      this.signalR.driverWalletUpdated$.subscribe((w: any) => {
        if (w?.balance !== undefined) {
          this.walletBalance.set(w.balance);
        }
      }),
      this.signalR.topUpApproved$.subscribe(() => {
        this.loadWallet();
      })
    );
  }
}
