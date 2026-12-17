import { Component, OnInit, OnDestroy, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { DriverStateService } from '../../core/services/driver-state.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import {
  UnifiedMapComponent,
  UnifiedMapMarker,
  UnifiedMapPolyline
} from '../../shared/components/unified-map/unified-map.component';
import { UnifiedGeoService, LatLngPoint } from '../../core/services/unified-geo.service';
import { GeolocationService } from '../../core/services/geolocation.service';

declare const L: any;

@Component({
  selector: 'app-driver-active-ride',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, UnifiedMapComponent],
  template: `
    <div class="active-ride-page">
      <!-- Loading State -->
      <div *ngIf="loading()" class="loading-wrap glass">
        <div class="spinner"></div>
        <p class="loading-text">Loading your trip...</p>
      </div>

      <!-- No Active Ride State -->
      <div *ngIf="!loading() && !ride()" class="empty-wrap glass">
        <div class="empty-icon-wrap">
          <app-rs-icon name="car" [size]="48" color="#12b76a"></app-rs-icon>
        </div>
        <h2 class="empty-title">No active ride</h2>
        <p class="empty-sub">
          Go online on your route to start getting ride requests.
        </p>
        <a routerLink="/driver/routes" class="pill-btn primary">Open map</a>
      </div>

      <!-- Active Ride Screen (48vh Split View + Glass Bottom Sheet) -->
      <div *ngIf="!loading() && ride()" class="active-ride-layout">
        <!-- 4A. Live Map Container (min-height: 48vh) -->
        <div class="map-section glass">
          <div class="map-hud-bar glass">
            <div class="mh-status">
              <span class="status-pulse-dot"></span>
              <strong>{{ statusLabel() }}</strong>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:1.35rem;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">{{ formattedTimer() }}</span>
              <button type="button" (click)="openCancelModal()" style="background:none;border:none;color:#0f172a;font-size:0.85rem;font-weight:700;cursor:pointer;padding:4px 8px;">Cancel ride</button>
            </div>
          </div>

          <!-- Authentic GPS Status / Permission Alert -->
          <div *ngIf="gpsStatusText()" style="position:absolute;top:64px;left:14px;z-index:460;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.95);border:1px solid #e2e8f0;box-shadow:0 4px 12px rgba(15,23,42,0.08);font-size:0.75rem;font-weight:700;" [style.color]="gpsPermissionDenied() ? '#dc2626' : '#047857'">
            <span style="width:7px;height:7px;border-radius:50%;" [style.background]="gpsPermissionDenied() ? '#dc2626' : '#12b76a'"></span>
            <span>{{ gpsStatusText() }}</span>
          </div>

          <!-- Passenger Live Location Sharing Badge -->
          <div *ngIf="passengerSharingLocation()" class="passenger-sharing-badge glass" style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="blue-pulse-dot"></span>
              <span>Passenger location live</span>
            </div>
            <small *ngIf="passengerLat() && passengerLng()" style="font-size:0.7rem;color:#334155;font-weight:600;">
              {{ passengerLat() | number:'1.4-4' }}, {{ passengerLng() | number:'1.4-4' }}
              <span *ngIf="passengerAccuracy()"> · ±{{ passengerAccuracy() | number:'1.0-0' }}m</span>
              <span *ngIf="passengerUpdatedAt()"> · {{ formatPassengerTime(passengerUpdatedAt()!) }}</span>
            </small>
          </div>

          <!-- Route Unavailable / Retry Banner -->
          <div *ngIf="routeError()" style="position:absolute;top:54px;left:14px;right:14px;z-index:460;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:0.8rem;">
            <span>{{ routeError() }}</span>
            <button type="button" (click)="recalculateDriverRoute(true)" style="border:1px solid #fca5a5;background:#fff;color:#991b1b;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer;">Retry</button>
          </div>

          <!-- Mid-Route Stop Added Notification Banner -->
          <div *ngIf="newStopBanner()" class="stop-added-banner glass">
            <app-rs-icon name="map-pin" [size]="14" color="#d97706"></app-rs-icon>
            <span>Passenger added a stop: <strong>{{ newStopBanner() }}</strong></span>
            <button type="button" class="btn-dismiss-banner" (click)="newStopBanner.set(null)">✕</button>
          </div>

          <!-- Safety Banner Pill over Map -->
          <button type="button" (click)="showSafetySheet.set(true)" style="position:absolute;bottom:14px;left:14px;right:78px;z-index:450;display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:999px;background:rgba(255,255,255,0.95);border:1px solid #e2e8f0;box-shadow:0 6px 18px rgba(15,23,42,0.1);cursor:pointer;text-align:left;">
            <span style="width:28px;height:28px;border-radius:50%;background:#bef264;display:grid;place-items:center;flex-shrink:0;">
              <app-rs-icon name="shield" [size]="15" color="#14532d"></app-rs-icon>
            </span>
            <span style="font-size:0.82rem;font-weight:600;color:#0f172a;flex:1;">How we keep you safe</span>
            <span style="font-size:1rem;color:#64748b;font-weight:700;">›</span>
          </button>

          <!-- Floating Recenter Button Inside Map Container -->
          <button type="button" class="map-recenter-float glass" (click)="recenterMap()" title="Recenter ride route">
            <app-rs-icon name="crosshair" [size]="15" color="#12b76a"></app-rs-icon>
            <span>Recenter</span>
          </button>

          <app-unified-map
            #unifiedMap
            class="leaflet-active-ride-map"
            id="driver-trip-map"
            [center]="unifiedCenter()"
            [zoom]="13"
            [markers]="unifiedMarkers()"
            [polylines]="unifiedPolylines()"
            [showProviderBadge]="true"
          ></app-unified-map>
        </div>

        <!-- Draggable Glass Control Sheet -->
        <div class="bottom-control-sheet glass">
          <!-- Reference-Style 3-Column Passenger + Route + Call/Chat Card -->
          <div style="display:grid;grid-template-columns:64px 1fr 48px;gap:12px;align-items:start;padding:4px 0 10px;">
            <!-- Left: Avatar + Name + Rating -->
            <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;">
              <div class="p-avatar" style="width:46px;height:46px;font-size:0.95rem;">
                <span>{{ getInitials(ride().passengerName) }}</span>
              </div>
              <strong style="font-size:0.78rem;color:#0f172a;line-height:1.2;">{{ ride().passengerName }}</strong>
              <span style="font-size:0.74rem;font-weight:700;color:#475569;">★ {{ ride().passengerRating || '4.9' }}</span>
            </div>

            <!-- Middle: A (Pickup) & B (Dropoff) -->
            <div style="display:flex;flex-direction:column;gap:8px;min-width:0;">
              <div style="display:flex;align-items:flex-start;gap:8px;">
                <span style="width:20px;height:20px;border-radius:50%;background:#3b82f6;color:#fff;font-size:0.7rem;font-weight:800;display:grid;place-items:center;flex-shrink:0;margin-top:2px;">A</span>
                <div style="min-width:0;">
                  <div style="font-size:0.68rem;font-weight:700;color:#64748b;text-transform:uppercase;">Original Pickup</div>
                  <strong style="font-size:0.86rem;color:#0f172a;line-height:1.3;word-break:break-word;">{{ ride().pickupAddress }}</strong>
                </div>
              </div>
              <div *ngFor="let stop of midRouteStops(); let i = index" style="display:flex;align-items:flex-start;gap:8px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:6px 8px;">
                <span style="width:20px;height:20px;border-radius:50%;background:#f59e0b;color:#fff;font-size:0.7rem;font-weight:800;display:grid;place-items:center;flex-shrink:0;margin-top:2px;">{{ stop.sequence || (i + 1) }}</span>
                <div style="min-width:0;">
                  <div style="font-size:0.68rem;font-weight:700;color:#b45309;text-transform:uppercase;">Additional Stop {{ stop.sequence || (i + 1) }}</div>
                  <strong style="font-size:0.82rem;color:#0f172a;line-height:1.3;display:block;">{{ stop.name || stop.address || stop }}</strong>
                  <span *ngIf="stop.address && stop.address !== stop.name" style="font-size:0.72rem;color:#64748b;display:block;">{{ stop.address }}</span>
                </div>
              </div>
              <div style="display:flex;align-items:flex-start;gap:8px;">
                <span style="width:20px;height:20px;border-radius:50%;background:#12b76a;color:#fff;font-size:0.7rem;font-weight:800;display:grid;place-items:center;flex-shrink:0;margin-top:2px;">B</span>
                <div style="min-width:0;">
                  <div style="font-size:0.68rem;font-weight:700;color:#64748b;text-transform:uppercase;">Final Destination</div>
                  <strong style="font-size:0.86rem;color:#0f172a;line-height:1.3;word-break:break-word;">{{ ride().dropoffAddress }}</strong>
                </div>
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:0.72rem;font-weight:700;color:#475569;padding-top:2px;">
                <span>Additional Stops: {{ midRouteStops().length }}</span>
                <span>•</span>
                <span>Total Journey Stops: {{ midRouteStops().length + 2 }}</span>
              </div>
            </div>

            <!-- Right: Circular Green Call & Chat Buttons -->
            <div style="display:flex;flex-direction:column;gap:10px;align-items:center;">
              <button type="button" (click)="openPhoneSheet()" title="Call passenger" style="width:44px;height:44px;border-radius:50%;border:none;background:#bef264;display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 10px rgba(15,23,42,0.08);">
                <app-rs-icon name="phone" [size]="18" color="#14532d"></app-rs-icon>
              </button>
              <a [routerLink]="['/driver/chat']" [queryParams]="{ rideId: ride().id, userId: ride().passengerId }" title="Chat with passenger" style="width:44px;height:44px;border-radius:50%;background:#bef264;display:grid;place-items:center;box-shadow:0 4px 10px rgba(15,23,42,0.08);">
                <app-rs-icon name="chat" [size]="18" color="#14532d"></app-rs-icon>
              </a>
            </div>
          </div>

          <!-- Passenger On My Way Alert Banner -->
          <div *ngIf="passengerOnMyWay()" class="passenger-on-way-pill">
            <app-rs-icon name="user" [size]="15" color="#059669"></app-rs-icon>
            <span>Passenger is on the way</span>
          </div>

          <!-- Fare & Payment Summary Pill -->
          <div class="fare-payment-pill" [class.online]="isOnlinePayment()">
            <div class="fp-left">
              <app-rs-icon name="wallet" [size]="16" [color]="isOnlinePayment() ? '#1d4ed8' : '#027a48'"></app-rs-icon>
              <span>{{ isOnlinePayment() ? 'Online payment' : 'Cash' }}</span>
              <span *ngIf="sharedPassengerCount() > 1" style="font-size:0.74rem;color:#059669;font-weight:700;margin-left:6px;">
                ({{ sharedPassengerCount() }} passengers sharing)
              </span>
            </div>
            <strong class="fp-amount">PKR {{ ride().fare }}</strong>
          </div>

          <!-- Private Shared Journey / Remaining Seat Lock Control -->
          <div *ngIf="seatLockStatus() === 'PendingDriverApproval'" style="background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:10px 12px;margin-bottom:8px;">
            <strong style="display:block;font-size:0.84rem;color:#92400e;">Passengers Request a Private Shared Journey</strong>
            <span style="display:block;font-size:0.76rem;color:#78350f;margin:2px 0 8px;">All passengers consented to keep remaining seats empty.</span>
            <div style="display:flex;gap:8px;">
              <button type="button" (click)="decideSeatLock(true)" [disabled]="seatLockBusy()" style="flex:1;padding:7px 10px;border-radius:8px;border:none;background:#12b76a;color:#fff;font-size:0.78rem;font-weight:700;cursor:pointer;">Accept Request</button>
              <button type="button" (click)="decideSeatLock(false)" [disabled]="seatLockBusy()" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid #fca5a5;background:#fff;color:#dc2626;font-size:0.78rem;font-weight:700;cursor:pointer;">Decline Request</button>
            </div>
          </div>

          <div *ngIf="remainingSeatsLocked()" style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:8px 12px;margin-bottom:8px;">
            <div>
              <strong style="display:block;font-size:0.82rem;color:#065f46;">Remaining Seats Locked</strong>
              <span style="font-size:0.74rem;color:#047857;">New bookings blocked for this shared journey.</span>
            </div>
            <button type="button" (click)="reopenLockedSeats()" [disabled]="seatLockBusy()" style="border:1px solid #059669;background:#fff;color:#047857;border-radius:999px;padding:5px 12px;font-size:0.75rem;font-weight:700;cursor:pointer;">Reopen Seats</button>
          </div>

          <!-- 4B. Compact Quick Navigate / Safety Strip -->
          <div style="display:flex;gap:8px;margin-bottom:8px;">
            <button type="button" (click)="launchNavigation()" style="flex:1;min-height:44px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:0.82rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;padding:0 12px;">
              <app-rs-icon name="route" [size]="14" color="#12b76a"></app-rs-icon>
              <span>Navigate</span>
            </button>
            <button type="button" (click)="openSafetySheet()" style="flex:1;min-height:44px;border-radius:999px;border:1px solid #fecaca;background:#fff1f2;color:#be123c;font-size:0.82rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;padding:0 12px;">
              <app-rs-icon name="shield" [size]="14" color="#e11d48"></app-rs-icon>
              <span>Safety</span>
            </button>
          </div>

          <!-- CHANGE 2A: Collapsible Corridor Requests Drawer (when seats available) -->
          <div *ngIf="availableSeats() > 0" class="corridor-drawer-wrap">
            <button type="button" class="corridor-drawer-pill" (click)="corridorDrawerOpen.set(!corridorDrawerOpen())">
              <div class="cdp-left">
                <app-rs-icon name="route" [size]="18" color="#12b76a"></app-rs-icon>
                <span>Corridor Requests ({{ corridorRequests().length }})</span>
              </div>
              <app-rs-icon name="chevron-down" [size]="16" color="#475569"></app-rs-icon>
            </button>
            <div *ngIf="corridorDrawerOpen()" class="corridor-drawer-body">
              <div *ngIf="corridorRequests().length === 0" class="cd-empty">
                No ride requests on your route right now.
              </div>
              <div *ngFor="let req of corridorRequests()" class="cd-card">
                <div class="cd-info">
                  <strong>{{ req.passengerName || 'Passenger' }}</strong>
                  <span class="cd-route">{{ req.pickupAddress }} → {{ req.dropoffAddress }}</span>
                  <span class="cd-meta">{{ req.paymentMethod || 'Cash' }} · PKR {{ req.estimatedFare || 180 }} · {{ req.seatsNeeded || 1 }} seat</span>
                </div>
                <button type="button" class="btn-accept-corridor" [disabled]="actionLoading()" (click)="acceptCorridorRequest(req)">
                  Accept passenger
                </button>
              </div>
            </div>
          </div>

          <!-- CHANGE 2B: Top Passenger Selector Dropdown + Persistent Multi-Rider List -->
          @if (manifestRiders().length > 0) {
            <div class="manifest-wrap">
              <div class="manifest-head">
                <div>
                  <strong>Riders on This Trip ({{ manifestRiders().length }})</strong>
                  <div style="font-size:0.74rem;color:#475569;margin-top:2px;">
                    {{ seatedOnboardCount() }} onboard · {{ completedRidersCount() }} dropped off
                  </div>
                </div>
                <span class="manifest-avail">{{ availableSeats() }} seats left</span>
              </div>

              <!-- Top Passenger Selector Dropdown -->
              <div style="position:relative;margin-bottom:10px;">
                <button
                  type="button"
                  (click)="riderDropdownOpen.set(!riderDropdownOpen())"
                  style="width:100%;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;font-size:0.82rem;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;"
                >
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ selectedRiderLabel() }}</span>
                  <app-rs-icon name="chevron-down" [size]="16" color="#475569"></app-rs-icon>
                </button>
                @if (riderDropdownOpen()) {
                  <div style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:1060;max-height:220px;overflow-y:auto;background:rgba(255,255,255,0.98);backdrop-filter:blur(12px);border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 12px 28px rgba(15,23,42,0.14);padding:4px;">
                    <button
                      type="button"
                      (click)="selectRiderFilter('all')"
                      style="width:100%;min-height:40px;padding:6px 10px;border:none;border-radius:8px;font-size:0.82rem;font-weight:700;text-align:left;cursor:pointer;display:block;"
                      [style.background]="selectedRiderId() === 'all' ? '#ecfdf3' : 'transparent'"
                      [style.color]="selectedRiderId() === 'all' ? '#067647' : '#0f172a'"
                    >
                      All Riders ({{ manifestRiders().length }})
                    </button>
                    @for (mr of manifestRiders(); track mr.rideId; let idx = $index) {
                      <button
                        type="button"
                        (click)="selectRiderFilter(mr.rideId, mr)"
                        style="width:100%;min-height:40px;padding:6px 10px;border:none;border-radius:8px;font-size:0.80rem;font-weight:600;text-align:left;cursor:pointer;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"
                        [style.background]="selectedRiderId() === mr.rideId ? '#ecfdf3' : 'transparent'"
                        [style.color]="selectedRiderId() === mr.rideId ? '#067647' : '#0f172a'"
                      >
                        {{ idx + 1 }}. {{ mr.name }} · {{ mr.pickupAddress }} → {{ mr.dropoffAddress }} ({{ mr.status }})
                      </button>
                    }
                  </div>
                }
              </div>

              <!-- Complete Seated Riders List Below (All Riders Permanently Visible) -->
              @for (mr of manifestRiders(); track mr.rideId) {
                <div
                  class="manifest-card"
                  [style.border-color]="selectedRiderId() === mr.rideId ? '#12b76a' : '#e2e8f0'"
                  [style.box-shadow]="selectedRiderId() === mr.rideId ? '0 0 0 2px rgba(18,183,106,0.2)' : 'none'"
                >
                  <div class="mc-top">
                    <div class="mc-avatar">{{ getInitials(mr.name) }}</div>
                    <div class="mc-details">
                      <div class="mc-name-row">
                        <strong>{{ mr.name }}</strong>
                        @if (mr.pnrCode) {
                          <span style="font-size:0.70rem;font-weight:700;padding:2px 7px;border-radius:6px;background:#eff6ff;color:#1d4ed8;">{{ mr.pnrCode }}</span>
                        }
                        <span class="gender-badge" [class.female]="mr.gender === 'Female'">{{ mr.gender || 'Rider' }}</span>
                        <span
                          style="font-size:0.70rem;font-weight:700;padding:2px 8px;border-radius:999px;"
                          [style.background]="mr.status === 'Completed' ? '#ecfdf3' : mr.status === 'InProgress' ? '#eff6ff' : '#fffbeb'"
                          [style.color]="mr.status === 'Completed' ? '#067647' : mr.status === 'InProgress' ? '#1d4ed8' : '#b45309'"
                        >
                          {{ mr.status }}
                        </span>
                      </div>
                      <div class="mc-route">{{ mr.pickupAddress }} → {{ mr.dropoffAddress }}</div>
                      <div class="mc-pay">
                        {{ mr.paymentMethod }} · PKR {{ mr.fare }} · {{ mr.seatsBooked || 1 }} seat(s)
                        @if (mr.boardingOtp && (mr.status === 'Arrived' || mr.status === 'DriverArrived')) {
                          · <strong style="color:#0369a1;">OTP: {{ mr.boardingOtp }}</strong>
                        }
                      </div>
                    </div>
                  </div>
                  <div class="mc-actions" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                    @if (mr.status === 'Confirmed' || mr.status === 'DriverArriving') {
                      <button type="button" class="mc-pill primary" style="min-height:44px;white-space:nowrap;background:#12b76a;color:#fff;border:none;border-radius:999px;padding:0 14px;font-weight:700;" [disabled]="actionLoading()" (click)="markRiderArrived(mr)">I am arrived</button>
                      <button *ngIf="testingModeEnabled()" type="button" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;" [disabled]="actionLoading()" (click)="markRiderArrived(mr)">Skip (Test)</button>
                    } @else if (mr.status === 'Arrived' || mr.status === 'DriverArrived') {
                      <button type="button" class="mc-pill primary" style="min-height:44px;white-space:nowrap;background:#12b76a;color:#fff;border:none;border-radius:999px;padding:0 14px;font-weight:700;" [disabled]="actionLoading()" (click)="markRiderPickedUp(mr)">Start ride</button>
                      <button *ngIf="testingModeEnabled()" type="button" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;" [disabled]="actionLoading()" (click)="markRiderPickedUp(mr, true)">Skip (Test)</button>
                    } @else if (mr.status === 'InProgress') {
                      <button type="button" class="mc-pill primary" style="min-height:44px;white-space:nowrap;background:#12b76a;color:#fff;border:none;border-radius:999px;padding:0 14px;font-weight:700;" [disabled]="actionLoading()" (click)="dropOffRider(mr)">End ride</button>
                      <button *ngIf="testingModeEnabled()" type="button" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;" [disabled]="actionLoading()" (click)="dropOffRider(mr, true)">Skip (Test)</button>
                    } @else {
                      <span style="min-height:36px;padding:0 12px;border-radius:999px;background:#ecfdf3;color:#067647;font-size:0.78rem;font-weight:700;display:inline-flex;align-items:center;white-space:nowrap;">
                        Completed · PKR {{ mr.fare }}
                      </span>
                    }
                    <a *ngIf="mr.phone" [href]="'tel:' + mr.phone" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;display:inline-flex;align-items:center;">Call</a>
                    <a [routerLink]="['/driver/chat']" [queryParams]="{ rideId: mr.rideId, userId: mr.passengerId }" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;display:inline-flex;align-items:center;">Chat</a>
                    @if (mr.status !== 'Completed' && mr.status !== 'Cancelled') {
                      <button type="button" class="mc-pill ghost" style="min-height:44px;white-space:nowrap;color:#dc2626;border-color:#fecaca;" [disabled]="actionLoading()" (click)="cancelSingleRider(mr)">Cancel</button>
                    }
                  </div>
                </div>
              }
            </div>
          }

          <!-- 4C. Step-by-Step Trip Progression + CHANGE 3A Skip (Test) Button -->
          <div class="progression-action-wrap">
            <!-- Step 1: I'm here (Arrived at pickup) -->
            <button
              *ngIf="currentStep() === 1"
              type="button"
              class="btn-trip-progression arrived"
              style="background:#12b76a;min-height:48px;"
              [disabled]="actionLoading()"
              (click)="markArrived()">
              <app-rs-icon name="map-pin" [size]="18" color="#ffffff"></app-rs-icon>
              <span>{{ actionLoading() ? 'Notifying...' : "I'm here" }}</span>
            </button>

            <!-- Step 2: Start ride -->
            <button
              *ngIf="currentStep() === 2"
              type="button"
              class="btn-trip-progression start"
              style="min-height:48px;"
              [disabled]="actionLoading()"
              (click)="startTrip()">
              <app-rs-icon name="activity" [size]="18" color="#ffffff"></app-rs-icon>
              <span>{{ actionLoading() ? 'Starting...' : 'Start ride' }}</span>
            </button>

            <!-- Step 3: Complete ride -->
            <button
              *ngIf="currentStep() === 3"
              type="button"
              class="btn-trip-progression complete"
              [disabled]="actionLoading()"
              (click)="openCompleteModal()">
              <app-rs-icon name="check" [size]="18" color="#ffffff"></app-rs-icon>
              <span>Complete ride</span>
            </button>

            <!-- CHANGE 5A: One-tap Complete Ride -->
            <button
              *ngIf="currentStep() < 3"
              type="button"
              class="btn-trip-progression complete"
              [disabled]="actionLoading()"
              (click)="openTestSkipForRide(ride().id)">
              <app-rs-icon name="check" [size]="18" color="#ffffff"></app-rs-icon>
              <span>Complete Ride</span>
            </button>

            <!-- CHANGE 3A: QA / Testing Skip (Test) pill button -->
            <button
              *ngIf="testingModeEnabled()"
              type="button"
              class="btn-skip-test"
              [disabled]="actionLoading()"
              (click)="openTestSkipForRide(ride().id)">
              <app-rs-icon name="fast-forward" [size]="18" color="#b45309"></app-rs-icon>
              <span>Skip (Test)</span>
            </button>
          </div>

          <!-- 1-Tap Skip (Test) Confirmation Modal -->
          <div *ngIf="showSkipConfirmModal()" class="modal-scrim" (click)="showSkipConfirmModal.set(false)">
            <div class="skip-modal-card glass" (click)="$event.stopPropagation()">
              <h3>Complete ride now (Test)?</h3>
              <p>Skips GPS and PIN checks, settles the fare, and frees your seats.</p>
              <div class="skip-modal-actions">
                <button type="button" class="skip-btn-cancel" (click)="showSkipConfirmModal.set(false)">Cancel</button>
                <button type="button" class="skip-btn-confirm" [disabled]="actionLoading()" (click)="confirmTestSkip()">
                  {{ actionLoading() ? 'Completing...' : 'Skip & Complete' }}
                </button>
              </div>
            </div>
          </div>

          <!-- Discrete Cancel Ride Link -->
          <div class="cancel-link-wrap">
            <button type="button" class="btn-cancel-link" (click)="openCancelModal()">
              Cancel ride
            </button>
          </div>
        </div>
      </div>

      <!-- 4C. FARE SETTLEMENT & RATING MODAL -->
      <div *ngIf="showCompleteModal()" class="modal-scrim" (click)="showCompleteModal.set(false)">
        <div class="modal-card glass" (click)="$event.stopPropagation()">
          <div class="mc-head">
            <app-rs-icon name="wallet" [size]="24" color="#12b76a"></app-rs-icon>
            <h3>Trip completion & fare settlement</h3>
          </div>
          <div class="mc-body">
            <!-- Cash vs Online Settlement Info -->
            <div *ngIf="!isOnlinePayment()" class="settlement-box cash">
              <span class="st-label">COLLECT CASH AT DESTINATION</span>
              <strong class="st-amount">PKR {{ ride()?.fare }}</strong>
              <p class="st-hint">Collect cash from the passenger before ending the ride.</p>
            </div>

            <div *ngIf="isOnlinePayment()" class="settlement-box online">
              <span class="st-label">ONLINE PAYMENT VERIFIED</span>
              <strong class="st-amount">PKR {{ ride()?.fare }}</strong>
              <p class="st-hint">Fare credited to your wallet.</p>
            </div>

            <!-- Optional 1-5 Star Passenger Rating -->
            <div class="passenger-rating-box">
              <span class="pr-title">Rate passenger (optional)</span>
              <div class="stars-row">
                <button
                  type="button"
                  *ngFor="let s of [1, 2, 3, 4, 5]"
                  class="star-btn"
                  [class.active]="passengerRating() >= s"
                  (click)="passengerRating.set(s)">
                  ★
                </button>
              </div>
            </div>
          </div>

          <div class="mc-actions">
            <button type="button" class="pill-btn cancel" (click)="showCompleteModal.set(false)">Back</button>
            <button
              type="button"
              class="pill-btn primary"
              [disabled]="actionLoading()"
              (click)="confirmComplete()">
              {{ isOnlinePayment() ? 'Confirm payment' : 'Cash collected' }}
            </button>
          </div>
        </div>
      </div>

      <!-- 4D. TWO-WAY CANCEL MODAL (Driver Initiated) -->
      <div *ngIf="showCancelModal()" class="modal-scrim" (click)="showCancelModal.set(false)">
        <div class="modal-card glass" (click)="$event.stopPropagation()">
          <div class="mc-head">
            <app-rs-icon name="alert-triangle" [size]="24" color="#ef4444"></app-rs-icon>
            <h3>Cancel active ride</h3>
          </div>
          <div class="mc-body">
            <p>Pick a reason. We'll notify the passenger.</p>
            <select class="glass-select" [(ngModel)]="cancelReason">
              <option value="Passenger did not show up">Passenger did not show up</option>
              <option value="Vehicle issue or flat tire">Vehicle issue or flat tire</option>
              <option value="Route road closure or heavy traffic">Route road closure or heavy traffic</option>
              <option value="Personal emergency">Personal emergency</option>
              <option value="Other">Other reason</option>
            </select>

            <div class="custom-note-wrap">
              <input
                type="text"
                class="glass-input-note"
                [(ngModel)]="cancelNote"
                placeholder="Optional note for passenger & admin"
              />
            </div>
          </div>
          <div class="mc-actions">
            <button type="button" class="pill-btn cancel" (click)="showCancelModal.set(false)">Keep ride</button>
            <button type="button" class="pill-btn danger" [disabled]="actionLoading()" (click)="confirmCancel()">
              Confirm cancel
            </button>
          </div>
        </div>
      </div>

      <!-- 4D. PASSENGER CANCELLED NOTICE MODAL -->
      <div *ngIf="cancellationNotice()" class="modal-scrim">
        <div class="modal-card glass alert-modal" (click)="$event.stopPropagation()">
          <div class="cancel-badge-circle">
            <app-rs-icon name="x" [size]="24" color="#dc2626"></app-rs-icon>
          </div>
          <h3>Ride cancelled by passenger</h3>
          <div class="cancel-details-box">
            <div class="cancel-reason-label">REASON</div>
            <strong class="cancel-reason-val">{{ cancellationNotice()?.reason }}</strong>
            <p *ngIf="cancellationNotice()?.note" class="cancel-note-val">
              "{{ cancellationNotice()?.note }}"
            </p>
          </div>
          <div class="mc-actions">
            <button type="button" class="pill-btn primary cancel-dismiss-btn" (click)="dismissCancellation()">
              Back to map
            </button>
          </div>
        </div>
      </div>

      <!-- Call Sheet Modal -->
      <div *ngIf="showPhoneSheet()" class="modal-scrim" (click)="showPhoneSheet.set(false)">
        <div class="modal-card glass phone-dialog" (click)="$event.stopPropagation()">
          <div class="mc-head">
            <app-rs-icon name="phone" [size]="22" color="#12b76a"></app-rs-icon>
            <h3>Contact passenger</h3>
          </div>
          <div class="mc-body">
            <p>Call passenger directly or copy number to dial:</p>
            <div class="phone-display-box">
              <strong>{{ ride()?.passengerPhone || '0300 1234567' }}</strong>
            </div>
          </div>
          <div class="mc-actions">
            <button type="button" class="pill-btn cancel" (click)="copyPhone()">Copy number</button>
            <a [href]="'tel:' + (ride()?.passengerPhone || '03001234567')" class="pill-btn primary">
              Call now
            </a>
          </div>
        </div>
      </div>

      <!-- Safety SOS Sheet Modal -->
      <div *ngIf="showSafetySheet()" class="modal-scrim" (click)="showSafetySheet.set(false)">
        <div class="modal-card glass safety-dialog" (click)="$event.stopPropagation()">
          <div class="mc-head">
            <app-rs-icon name="shield" [size]="24" color="#dc2626"></app-rs-icon>
            <h3>Emergency assistance</h3>
          </div>
          <div class="mc-body">
            <p>Call for help or alert our safety team:</p>
            <div class="emergency-options">
              <a href="tel:15" class="emerg-btn police">
                <app-rs-icon name="shield" [size]="18" color="#2563eb"></app-rs-icon>
                <span>Call Police 15</span>
              </a>
              <a href="tel:1122" class="emerg-btn rescue">
                <app-rs-icon name="activity" [size]="18" color="#dc2626"></app-rs-icon>
                <span>Call Rescue 1122</span>
              </a>
              <button type="button" class="emerg-btn admin-sos" (click)="triggerInstantSos()">
                <app-rs-icon name="alert-triangle" [size]="18" color="#dc2626"></app-rs-icon>
                <span>Alert safety team</span>
              </button>
            </div>
          </div>
          <div class="mc-actions">
            <button type="button" class="pill-btn cancel" (click)="showSafetySheet.set(false)">Close</button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .active-ride-page {
      max-width: 1080px;
      margin: 0 auto;
      padding: 0.5rem 0.5rem 2.5rem;
    }

    .glass {
      background: rgba(255, 255, 255, 0.88);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(226, 232, 240, 0.9);
      border-radius: 20px;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.05);
    }

    .loading-wrap, .empty-wrap {
      padding: 3rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      max-width: 520px;
      margin: 2rem auto;
    }

    .spinner {
      width: 40px;
      height: 40px;
      border: 3px solid #e2e8f0;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .loading-text {
      color: #64748b;
      font-size: 0.95rem;
      margin: 0;
    }

    .empty-title {
      font-size: 1.35rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }

    .empty-sub {
      color: #64748b;
      font-size: 0.92rem;
      margin: 0;
      line-height: 1.5;
    }

    .active-ride-layout {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    /* 4A. Map Section (min-height: 48vh) */
    .map-section {
      position: relative;
      overflow: hidden;
      border-radius: 20px;
    }

    .leaflet-active-ride-map {
      width: 100%;
      min-height: 48vh;
      height: 48vh;
      border-radius: 20px;
      z-index: 1;
    }

    .map-hud-bar {
      position: absolute;
      top: 12px;
      left: 12px;
      right: 12px;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 14px;
      border-radius: 999px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
    }

    .mh-status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: #065f46;
    }

    .status-pulse-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.3);
    }

    .mh-otp {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .otp-lbl {
      font-size: 10px;
      font-weight: 700;
      color: #64748b;
    }
    .otp-code {
      font-size: 12px;
      font-weight: 800;
      color: #0f172a;
      background: #f1f5f9;
      padding: 2px 8px;
      border-radius: 6px;
      letter-spacing: 0.05em;
    }

    .passenger-sharing-badge {
      position: absolute;
      top: 56px;
      left: 12px;
      z-index: 10;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      color: #1d4ed8;
      background: rgba(239, 246, 255, 0.95);
      border: 1px solid #bfdbfe;
    }

    .blue-pulse-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #2563eb;
      animation: pulseBlue 1.6s infinite;
    }

    @keyframes pulseBlue {
      0% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.7); }
      70% { transform: scale(1.1); box-shadow: 0 0 0 6px rgba(37, 99, 235, 0); }
      100% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
    }

    .stop-added-banner {
      position: absolute;
      top: 56px;
      right: 12px;
      z-index: 10;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      color: #92400e;
      background: rgba(254, 243, 199, 0.95);
      border: 1px solid #fde68a;
    }
    .btn-dismiss-banner {
      background: transparent;
      border: none;
      cursor: pointer;
      color: #92400e;
      font-size: 12px;
    }

    .map-recenter-float {
      position: absolute;
      bottom: 14px;
      right: 14px;
      z-index: 10;
      min-height: 40px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 700;
      color: #1e293b;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
      transition: all 0.15s ease;
    }
    .map-recenter-float:hover {
      background: #ffffff;
      transform: translateY(-1px);
    }

    /* Bottom Control Sheet */
    .bottom-control-sheet {
      padding: 1.25rem 1.25rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .passenger-card {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .p-avatar {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: linear-gradient(135deg, #12b76a, #059669);
      color: #fff;
      font-weight: 800;
      font-size: 1.1rem;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .p-info {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .p-name-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .p-name {
      font-size: 1.05rem;
      color: #0f172a;
    }
    .p-rating {
      font-size: 0.85rem;
      font-weight: 800;
      color: #d97706;
    }
    .p-meta {
      font-size: 0.8rem;
      color: #64748b;
    }

    .passenger-on-way-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 999px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      font-size: 11px;
      font-weight: 700;
      color: #059669;
    }

    .route-stops-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px 14px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
    }

    .route-stop-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }

    .stop-dot.pickup { color: #12b76a; font-size: 1rem; line-height: 1.2; }
    .stop-dot.waypoint { color: #d97706; font-size: 0.9rem; line-height: 1.2; }
    .stop-dot.dropoff { font-size: 0.95rem; }

    .stop-info-col {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .stop-info-col small { font-size: 0.7rem; font-weight: 700; color: #94a3b8; text-transform: uppercase; }
    .stop-info-col strong { font-size: 0.88rem; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .route-stop-divider {
      height: 1px;
      background: #e2e8f0;
      margin-left: 20px;
    }

    .fare-payment-pill {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      border-radius: 14px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #027a48;
    }
    .fare-payment-pill.online {
      background: #eff6ff;
      border-color: #bfdbfe;
      color: #1d4ed8;
    }
    .fp-left {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
    }
    .fp-amount {
      font-size: 1.1rem;
      font-weight: 800;
    }

    /* 4B. 4-Column Action Bar (360px Safe) */
    .quick-action-bar {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }

    .qa-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      background: transparent;
      border: none;
      cursor: pointer;
      text-decoration: none;
      padding: 4px;
    }

    .qa-icon-circle {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      transition: transform 0.15s ease;
    }
    .qa-icon-circle:hover {
      transform: scale(1.05);
    }

    .call-circle { background: #12b76a; box-shadow: 0 4px 12px rgba(18, 183, 106, 0.35); }
    .chat-circle { background: #0284c7; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.35); }
    .nav-circle { background: #4f46e5; box-shadow: 0 4px 12px rgba(79, 70, 229, 0.35); }
    .safety-circle { background: #dc2626; box-shadow: 0 4px 12px rgba(220, 38, 38, 0.35); }

    .qa-label {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
    }

    /* 4C. Primary Progression Button */
    .progression-action-wrap {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .btn-trip-progression {
      width: 100%;
      min-height: 48px;
      border-radius: 999px;
      border: none;
      color: #ffffff;
      font-size: 1rem;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: all 0.2s ease;
    }

    .btn-trip-progression.arrived {
      background: #12b76a;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.4);
    }
    .btn-trip-progression.start {
      background: #0284c7;
      box-shadow: 0 4px 16px rgba(2, 132, 199, 0.4);
    }
    .btn-trip-progression.complete {
      background: #12b76a;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.4);
    }
    .btn-trip-progression:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .cancel-link-wrap {
      text-align: center;
    }
    .btn-cancel-link {
      background: transparent;
      border: none;
      color: #dc2626;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      padding: 6px 12px;
      border-radius: 8px;
    }
    .btn-cancel-link:hover {
      background: #fee2e2;
    }

    /* Modals */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(4px);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .modal-card {
      width: 100%;
      max-width: 440px;
      padding: 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
      background: #ffffff;
      border-radius: 20px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
    }

    .mc-head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .mc-head h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }

    .settlement-box {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 14px;
      border-radius: 14px;
      margin-bottom: 12px;
    }
    .settlement-box.cash {
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #065f46;
    }
    .settlement-box.online {
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #1e40af;
    }
    .st-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
    }
    .st-amount {
      font-size: 1.5rem;
      font-weight: 900;
    }
    .st-hint {
      margin: 4px 0 0;
      font-size: 12px;
      line-height: 1.4;
    }

    .passenger-rating-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding-top: 8px;
    }
    .pr-title {
      font-size: 12px;
      font-weight: 700;
      color: #64748b;
    }
    .stars-row {
      display: flex;
      gap: 8px;
    }
    .star-btn {
      background: transparent;
      border: none;
      font-size: 26px;
      color: #cbd5e1;
      cursor: pointer;
      transition: color 0.15s;
    }
    .star-btn.active {
      color: #f59e0b;
    }

    .glass-select {
      width: 100%;
      min-height: 44px;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      padding: 0 1rem;
      font-size: 0.95rem;
      color: #0f172a;
      outline: none;
    }

    .custom-note-wrap {
      margin-top: 8px;
    }
    .glass-input-note {
      width: 100%;
      min-height: 44px;
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      font-size: 13px;
      outline: none;
    }

    .mc-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
    }

    .pill-btn {
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      font-size: 0.92rem;
      font-weight: 700;
      cursor: pointer;
      border: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      text-decoration: none;
    }
    .pill-btn.primary { background: #12b76a; color: #fff; box-shadow: 0 4px 14px rgba(18, 183, 106, 0.3); }
    .pill-btn.danger { background: #dc2626; color: #fff; box-shadow: 0 4px 14px rgba(220, 38, 38, 0.3); }
    .pill-btn.cancel { background: #f1f5f9; color: #475569; }

    .cancel-badge-circle {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #fee2e2;
      display: grid;
      place-items: center;
      margin: 0 auto 0.75rem;
    }
    .cancel-details-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1rem;
      margin: 0.5rem 0 1rem;
      text-align: left;
    }
    .cancel-reason-label {
      font-size: 0.72rem;
      font-weight: 700;
      color: #94a3b8;
      letter-spacing: 0.05em;
      margin-bottom: 4px;
    }
    .cancel-reason-val {
      font-size: 0.95rem;
      color: #0f172a;
      display: block;
    }
    .cancel-note-val {
      font-size: 0.85rem;
      color: #475569;
      font-style: italic;
      margin: 6px 0 0;
    }
    .cancel-dismiss-btn {
      width: 100%;
    }

    .phone-display-box {
      padding: 12px;
      background: #f8fafc;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      text-align: center;
      font-size: 1.25rem;
      color: #0f172a;
    }

    .emergency-options {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 12px 0;
    }
    .emerg-btn {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      border-radius: 14px;
      font-size: 14px;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      border: none;
    }
    .emerg-btn.police {
      background: #eff6ff;
      color: #1d4ed8;
      border: 1px solid #bfdbfe;
    }
    .emerg-btn.rescue {
      background: #fef2f2;
      color: #dc2626;
      border: 1px solid #fecaca;
    }
    .emerg-btn.admin-sos {
      background: #dc2626;
      color: #ffffff;
    }

    /* CHANGE 2A & 2B & 3A Styles */
    .corridor-drawer-wrap { margin: 10px 0; }
    .corridor-drawer-pill {
      width: 100%;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      border: 1px solid rgba(18, 183, 106, 0.35);
      background: rgba(18, 183, 106, 0.08);
      color: #067647;
      font-weight: 700;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
    }
    .cdp-left { display: flex; align-items: center; gap: 8px; }
    .corridor-drawer-body {
      margin-top: 8px;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 16px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
    }
    .cd-empty { font-size: 12px; color: #64748b; text-align: center; padding: 8px; }
    .cd-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px;
      border-radius: 12px;
      background: #f8fafc;
      flex-wrap: wrap;
    }
    .cd-info { display: flex; flex-direction: column; gap: 2px; font-size: 12px; flex: 1; min-width: 160px; }
    .cd-route { color: #334155; font-weight: 500; }
    .cd-meta { color: #64748b; font-size: 11px; }
    .btn-accept-corridor {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .manifest-wrap {
      margin: 10px 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .manifest-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 13px;
      color: #0f172a;
    }
    .manifest-avail {
      padding: 2px 10px;
      border-radius: 999px;
      background: #ecfdf3;
      color: #067647;
      font-size: 11px;
      font-weight: 700;
    }
    .manifest-card {
      background: #f8fafc;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 14px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mc-top { display: flex; gap: 10px; align-items: center; }
    .mc-avatar {
      width: 36px; height: 36px; border-radius: 50%;
      background: rgba(18, 183, 106, 0.14); color: #067647;
      font-weight: 800; font-size: 13px; display: grid; place-items: center; flex-shrink: 0;
    }
    .mc-details { flex: 1; min-width: 0; }
    .mc-name-row { display: flex; align-items: center; gap: 6px; font-size: 13px; }
    .gender-badge {
      padding: 2px 8px; border-radius: 999px; background: #e0f2fe; color: #0369a1;
      font-size: 10px; font-weight: 700;
    }
    .gender-badge.female { background: #fce7f3; color: #be185d; }
    .mc-route { font-size: 12px; color: #475569; margin-top: 2px; }
    .mc-pay { font-size: 11px; color: #067647; font-weight: 600; margin-top: 2px; }
    .mc-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .mc-pill {
      min-height: 44px; padding: 0 14px; border-radius: 999px; border: none;
      font-size: 12px; font-weight: 600; cursor: pointer; text-decoration: none;
      display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
    }
    .mc-pill.green { background: #12b76a; color: #ffffff; }
    .mc-pill.primary { background: #0f172a; color: #ffffff; }
    .mc-pill.ghost { background: #ffffff; color: #334155; border: 1px solid rgba(15, 23, 42, 0.12); }

    .progression-action-wrap {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
    }
    .progression-action-wrap .btn-trip-progression { flex: 1; min-width: 170px; }
    .btn-skip-test {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      border: 1.5px solid #d97706;
      background: #fffbeb;
      color: #b45309;
      font-weight: 700;
      font-size: 13px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      white-space: nowrap;
    }
    .skip-modal-card {
      width: 400px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      background: #ffffff;
      border-radius: 20px;
      padding: 20px;
      box-shadow: 0 20px 48px rgba(15, 23, 42, 0.22);
    }
    .skip-modal-card h3 { margin: 0 0 8px; font-size: 16px; color: #0f172a; }
    .skip-modal-card p { margin: 0 0 16px; font-size: 13px; color: #64748b; line-height: 1.45; }
    .skip-modal-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
    .skip-btn-cancel {
      min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid rgba(15, 23, 42, 0.14);
      background: #f8fafc; color: #334155; font-weight: 600; cursor: pointer;
    }
    .skip-btn-confirm {
      min-height: 44px; padding: 0 18px; border-radius: 999px; border: none;
      background: #d97706; color: #ffffff; font-weight: 700; cursor: pointer;
    }
  `]
})
export class DriverActiveRideComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private driverState = inject(DriverStateService);
  private router = inject(Router);
  timerSeconds = signal<number>(300);
  private timerInterval: any = null;

  @ViewChild('mapContainer', { static: false }) mapElement!: ElementRef;

  loading = signal<boolean>(true);
  ride = signal<any>(null);
  actionLoading = signal<boolean>(false);
  showCompleteModal = signal<boolean>(false);
  showCancelModal = signal<boolean>(false);
  showPhoneSheet = signal<boolean>(false);
  showSafetySheet = signal<boolean>(false);
  cancelReason = 'Passenger did not show up';
  cancelNote = '';

  passengerOnMyWay = signal<boolean>(false);
  passengerSharingLocation = signal<boolean>(false);
  passengerLat = signal<number | null>(null);
  passengerLng = signal<number | null>(null);
  passengerAccuracy = signal<number | null>(null);
  passengerUpdatedAt = signal<string | null>(null);
  newStopBanner = signal<string | null>(null);
  cancellationNotice = signal<{ reason: string; note?: string } | null>(null);

  midRouteStops = signal<any[]>([]);
  passengerRating = signal<number>(5);
  routeError = signal<string | null>(null);
  sharedPassengerCount = signal<number>(1);
  remainingSeatsLocked = signal<boolean>(false);
  seatLockStatus = signal<string>('None');
  seatLockBusy = signal<boolean>(false);
  private driverToPickupPts: LatLngPoint[] = [];
  private lastRoutedDriverPos: LatLngPoint | null = null;
  private lastDriverRouteAt = 0;

  // CHANGE 2 & 3 signals
  testingModeEnabled = signal<boolean>(true);
  showSkipConfirmModal = signal<boolean>(false);
  skipTargetRideId = signal<string | null>(null);
  corridorDrawerOpen = signal<boolean>(false);
  corridorRequests = signal<any[]>([]);
  manifestRiders = signal<any[]>([]);
  selectedRiderId = signal<string>('all');
  riderDropdownOpen = signal<boolean>(false);
  totalSeats = signal<number>(4);
  bookedCount = signal<number>(1);
  availableSeats = signal<number>(3);

  @ViewChild('unifiedMap', { static: false }) unifiedMap?: UnifiedMapComponent;
  private unifiedGeo = inject(UnifiedGeoService);

  unifiedCenter = signal<LatLngPoint>({ lat: 33.6625, lng: 73.0844 });
  unifiedMarkers = signal<UnifiedMapMarker[]>([]);
  unifiedPolylines = signal<UnifiedMapPolyline[]>([]);
  private activeRoutePts: LatLngPoint[] = [];
  private driverPos: LatLngPoint | null = null;
  private passengerPos: LatLngPoint | null = null;

  private map: any = null;
  private routeLine: any = null;
  private carMarker: any = null;
  private passengerMarker: any = null;
  private pickupMarker: any = null;
  private dropoffMarker: any = null;
  private stopMarkers: any[] = [];
  private geo = inject(GeolocationService);
  private stopGpsWatch: (() => void) | null = null;
  private lastPersistedGpsAt = 0;
  gpsStatusText = signal<string>('');
  gpsPermissionDenied = signal(false);
  private subs: Subscription[] = [];

  ngOnInit(): void {
    void this.fetchActiveRide();
    this.loadTestingMode();
    this.loadManifestAndCorridor();
    this.subs.push(
      this.signalR.systemSettingsUpdated$.subscribe((s: any) => {
        if (s && typeof s.testingModeEnabled === 'boolean') {
          this.testingModeEnabled.set(s.testingModeEnabled);
        }
      }),
      this.signalR.rideRequestReceived$.subscribe(() => {
        this.loadManifestAndCorridor();
      }),
      this.signalR.seatAvailabilityUpdated$.subscribe(() => {
        this.loadManifestAndCorridor();
      })
    );
    this.setupSignalRListeners();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    if (this.stopGpsWatch) {
      this.stopGpsWatch();
      this.stopGpsWatch = null;
    }
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.map) this.map.remove();
  }

  formattedTimer(): string {
    const s = Math.max(0, this.timerSeconds());
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem < 10 ? '0' + rem : rem}`;
  }

  getInitials(name: string): string {
    if (!name) return 'P';
    const parts = name.trim().split(' ');
    return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
  }

  statusLabel(): string {
    const r = this.ride();
    if (!r) return 'Trip';
    if (r.status === 'InProgress') return 'Trip in progress';
    if (r.status === 'Arrived' || r.status === 'DriverArrived' || !!r.arrivedAt || (r.notes && r.notes.includes('DriverArrived'))) return 'Arrived at pickup';
    return 'Confirmed · Heading to pickup';
  }

  currentStep(): number {
    const r = this.ride();
    if (!r) return 1;
    if (r.status === 'InProgress') return 3; // next is complete
    if (r.status === 'Arrived' || r.status === 'DriverArrived' || !!r.arrivedAt || (r.notes && r.notes.includes('DriverArrived'))) return 2; // next is start
    return 1; // next is arrive
  }

  isOnlinePayment(): boolean {
    const m = this.ride()?.paymentMethod;
    return typeof m === 'string' && m.toLowerCase().includes('online');
  }

  recenterMap(): void {
    this.unifiedMap?.recenter();
  }

  openPhoneSheet(): void {
    this.showPhoneSheet.set(true);
  }

  copyPhone(): void {
    const p = this.ride()?.passengerPhone || '03001234567';
    if (navigator.clipboard) {
      navigator.clipboard.writeText(p);
    }
    this.showPhoneSheet.set(false);
  }

  launchNavigation(): void {
    const r = this.ride();
    if (!r) return;
    const destLat = this.currentStep() === 1 ? (r.pickupLat || 33.6625) : (r.dropoffLat || 33.6938);
    const destLng = this.currentStep() === 1 ? (r.pickupLng || 73.0844) : (r.dropoffLng || 73.0163);
    const url = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}`;
    window.open(url, '_blank');
  }

  openSafetySheet(): void {
    this.showSafetySheet.set(true);
  }

  triggerInstantSos(): void {
    this.showSafetySheet.set(false);
    this.http.post<any>(`${environment.apiUrl}/sos`, {
      rideId: this.ride()?.id,
      latitude: this.ride()?.pickupLat || 33.6625,
      longitude: this.ride()?.pickupLng || 73.0844,
      notes: 'Driver triggered emergency assistance from active ride'
    }).subscribe({
      next: () => {},
      error: () => {}
    });
    window.location.href = 'tel:15';
  }

  private async fetchActiveRide(): Promise<void> {
    this.loading.set(true);
    try {
      const res: any = await this.http.get(`${environment.apiUrl}/driver/active-ride`).toPromise();
      if (res?.data) {
        this.ride.set(res.data);
        void this.signalR.joinRide(res.data.id);
        if (res.data.passengerLocationSharingEnabled && res.data.passengerCurrentLat && res.data.passengerCurrentLng) {
          this.passengerSharingLocation.set(true);
          this.passengerLat.set(res.data.passengerCurrentLat);
          this.passengerLng.set(res.data.passengerCurrentLng);
          this.passengerAccuracy.set(res.data.passengerLocationAccuracy ?? null);
          this.passengerUpdatedAt.set(res.data.passengerLocationUpdatedAt ?? null);
          this.passengerPos = { lat: res.data.passengerCurrentLat, lng: res.data.passengerCurrentLng };
        } else {
          this.passengerSharingLocation.set(false);
          this.passengerPos = null;
        }
        if (res.data.stops) {
          try {
            const parsed = typeof res.data.stops === 'string' ? JSON.parse(res.data.stops) : res.data.stops;
            this.midRouteStops.set(Array.isArray(parsed) ? parsed : []);
          } catch {}
        }
        this.sharedPassengerCount.set(res.data.sharedPassengerCount || 1);
        this.remainingSeatsLocked.set(!!res.data.remainingSeatsLocked);
        this.seatLockStatus.set(res.data.seatLockStatus || 'None');
        setTimeout(() => this.initMap(), 150);
        this.startGpsUpdates();
      } else {
        this.ride.set(null);
      }
    } catch {
      this.ride.set(null);
    } finally {
      this.loading.set(false);
    }
  }

  dismissCancellation(): void {
    this.cancellationNotice.set(null);
    void this.router.navigate(['/driver/routes']);
  }

  private setupSignalRListeners(): void {
    // Passenger location update & Passenger On My Way & Cancellation
    this.subs.push(
      this.signalR.passengerLocationUpdated$.subscribe(data => {
        if (data && data.lat && data.lng) {
          if (data.rideId && this.ride()?.id && data.rideId !== this.ride().id) return;
          this.passengerSharingLocation.set(true);
          this.passengerLat.set(data.lat);
          this.passengerLng.set(data.lng);
          this.passengerAccuracy.set(data.accuracy ?? null);
          this.passengerUpdatedAt.set(data.at || new Date().toISOString());
          this.updatePassengerLocationOnMap(data.lat, data.lng);
        }
      }),
      this.signalR.passengerLocationStopped$.subscribe(data => {
        if (data?.rideId && this.ride()?.id && data.rideId !== this.ride().id) return;
        this.passengerSharingLocation.set(false);
        this.passengerLat.set(null);
        this.passengerLng.set(null);
        this.passengerAccuracy.set(null);
        this.passengerUpdatedAt.set(null);
        this.passengerPos = null;
        this.syncActiveRideOverlays();
      }),
      this.signalR.passengerOnMyWay$.subscribe(() => {
        this.passengerOnMyWay.set(true);
      }),
      this.signalR.rideCancelled$.subscribe(data => {
        this.cancellationNotice.set({
          reason: data?.reason || 'Passenger cancelled the ride',
          note: data?.customNote
        });
      })
    );

    // Stops updated (real-time passenger add / update / remove)
    const applyStopsUpdate = (data: any, mode?: 'added' | 'updated' | 'removed') => {
      if (!data) return;
      const activeId = this.ride()?.id;
      if (activeId && data.rideId && String(data.rideId).toLowerCase() !== String(activeId).toLowerCase()) return;
      try {
        const parsed = typeof data.stops === 'string' ? JSON.parse(data.stops) : data.stops;
        const list = Array.isArray(parsed) ? parsed : [];
        this.midRouteStops.set(list);
        const action = mode || data.action;
        const target = data.stop || data.lastStop || (list.length > 0 ? list[list.length - 1] : null);
        const stopLabel = target?.name || target?.address || (target ? String(target) : '');
        if (action === 'removed') {
          this.newStopBanner.set(`Removed stop: ${stopLabel} (Remaining: ${list.length})`);
        } else if (action === 'updated' && stopLabel) {
          this.newStopBanner.set(`Updated stop #${target?.sequence || ''}: ${stopLabel}`);
        } else if (stopLabel) {
          this.newStopBanner.set(`Stop #${target?.sequence || list.length}: ${stopLabel} (Total stops: ${list.length})`);
        }
        this.renderStopsOnMap();
      } catch {}
    };

    this.subs.push(
      this.signalR.rideStopsUpdated$.subscribe(data => applyStopsUpdate(data)),
      this.signalR.passengerStopAdded$.subscribe(data => applyStopsUpdate(data, 'added')),
      this.signalR.passengerStopUpdated$.subscribe(data => applyStopsUpdate(data, 'updated')),
      this.signalR.passengerStopRemoved$.subscribe(data => applyStopsUpdate(data, 'removed')),
      this.signalR.fareUpdated$.subscribe(data => {
        if (!data) return;
        const activeId = this.ride()?.id;
        if (data.sharedPassengerCount != null) this.sharedPassengerCount.set(Number(data.sharedPassengerCount));
        if (activeId && Array.isArray(data.allocations)) {
          const mine = data.allocations.find((a: any) => String(a.rideId).toLowerCase() === String(activeId).toLowerCase());
          if (mine && mine.newFare != null) {
            this.ride.update(cur => cur ? { ...cur, fare: Number(mine.newFare) } : cur);
          }
        }
      }),
      this.signalR.seatLockUpdated$.subscribe(data => {
        if (!data) return;
        const activeId = this.ride()?.id;
        if (activeId && Array.isArray(data.rideIds) && data.rideIds.some((id: string) => String(id).toLowerCase() === String(activeId).toLowerCase())) {
          this.remainingSeatsLocked.set(!!data.remainingSeatsLocked);
          this.seatLockStatus.set(data.seatLockStatus || 'None');
        }
      })
    );
  }

  private startGpsUpdates(): void {
    if (this.stopGpsWatch) {
      this.stopGpsWatch();
      this.stopGpsWatch = null;
    }
    const r = this.ride();
    if (!r) return;

    this.gpsStatusText.set('Acquiring device GPS…');
    this.stopGpsWatch = this.geo.watchPosition(
      (pos) => {
        const curLat = pos.latitude;
        const curLng = pos.longitude;
        const acc = Math.round(pos.accuracy || 0);
        const speedKmh = pos.speed != null && pos.speed >= 0 ? Math.round(pos.speed * 3.6) : 0;
        const heading = pos.heading ?? 0;

        this.gpsPermissionDenied.set(false);
        this.gpsStatusText.set(acc > 0 ? `GPS live (±${acc}m)` : 'GPS live');

        void this.signalR.updateDriverLocation(r.id, curLat, curLng, heading, speedKmh, pos.accuracy, pos.timestamp);

        const now = Date.now();
        if (now - this.lastPersistedGpsAt >= 10000) {
          this.lastPersistedGpsAt = now;
          this.http.post(`${environment.apiUrl}/locations/me`, {
            latitude: curLat,
            longitude: curLng,
            accuracyMeters: pos.accuracy,
            activeRideId: r.id,
            shareMode: 1
          }).subscribe({ error: () => {} });
        }

        this.driverPos = { lat: curLat, lng: curLng };
        this.syncActiveRideOverlays();

        const movedKm = this.lastRoutedDriverPos
          ? this.unifiedGeo.haversineKm(this.lastRoutedDriverPos.lat, this.lastRoutedDriverPos.lng, curLat, curLng)
          : 999;
        if (movedKm >= 0.15 && now - this.lastDriverRouteAt >= 8000) {
          this.lastRoutedDriverPos = { lat: curLat, lng: curLng };
          this.lastDriverRouteAt = now;
          this.recalculateDriverRoute(false);
        }
      },
      (errMsg, permState) => {
        this.gpsPermissionDenied.set(permState === 'denied');
        this.gpsStatusText.set(
          permState === 'denied'
            ? 'GPS permission denied — enable location access'
            : errMsg || 'GPS signal unavailable'
        );
      }
    );
  }

  private initMap(): void {
    if (!this.ride()) return;
    const r = this.ride();
    const pickup: LatLngPoint = { lat: r.pickupLat || 0, lng: r.pickupLng || 0 };
    if (pickup.lat !== 0 && pickup.lng !== 0) {
      this.unifiedCenter.set(pickup);
    }
    if (Number.isFinite(r.driverCurrentLat) && Number.isFinite(r.driverCurrentLng) && r.driverCurrentLat !== 0 && r.driverCurrentLng !== 0) {
      this.driverPos = { lat: Number(r.driverCurrentLat), lng: Number(r.driverCurrentLng) };
    }
    this.recalculateDriverRoute(true);
  }

  recalculateDriverRoute(fitMap = true): void {
    const r = this.ride();
    if (!r) return;
    this.routeError.set(null);

    const pickup: LatLngPoint = { lat: Number(r.pickupLat), lng: Number(r.pickupLng) };
    const dropoff: LatLngPoint = { lat: Number(r.dropoffLat), lng: Number(r.dropoffLng) };
    if (!Number.isFinite(pickup.lat) || !Number.isFinite(pickup.lng) || pickup.lat === 0 ||
        !Number.isFinite(dropoff.lat) || !Number.isFinite(dropoff.lng) || dropoff.lat === 0) {
      this.activeRoutePts = [];
      this.routeError.set('Road route unavailable: missing pickup or destination coordinates.');
      this.syncActiveRideOverlays();
      return;
    }

    const stopWaypoints = this.midRouteStops()
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.lat !== 0 && s.lng !== 0)
      .map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }));

    const isInProgress = r.status === 'InProgress';

    // Stage A: Driver -> Pickup when approaching
    if (!isInProgress && this.driverPos &&
        this.unifiedGeo.haversineKm(this.driverPos.lat, this.driverPos.lng, pickup.lat, pickup.lng) > 0.1) {
      this.unifiedGeo.getRoutes(this.driverPos, pickup).subscribe((routes) => {
        this.driverToPickupPts = routes?.[0]?.path?.length >= 2 ? routes[0].path : [];
        this.syncActiveRideOverlays();
      });
    } else {
      this.driverToPickupPts = [];
    }

    // Stage B + C: Pickup (or Driver if InProgress) -> Stops -> Dropoff
    const mainOrigin = isInProgress && this.driverPos ? this.driverPos : pickup;
    this.unifiedGeo.getRoutes(mainOrigin, dropoff, stopWaypoints).subscribe((routes) => {
      if (routes?.[0]?.path?.length >= 2) {
        this.activeRoutePts = routes[0].path;
        this.routeError.set(null);
        this.ride.update((cur) => cur ? {
          ...cur,
          distanceKm: routes[0].distanceKm,
          estimatedDurationMinutes: routes[0].durationMinutes
        } : cur);
        this.syncActiveRideOverlays();
        if (fitMap) {
          const allPts = [...this.driverToPickupPts, ...this.activeRoutePts];
          this.unifiedMap?.fitBounds(allPts.length >= 2 ? allPts : this.activeRoutePts, 50);
        }
      } else {
        this.activeRoutePts = [];
        this.routeError.set('Unable to calculate road driving route. Tap Retry.');
        this.syncActiveRideOverlays();
      }
    });
  }

  private renderStopsOnMap(): void {
    this.recalculateDriverRoute(true);
  }

  private updatePassengerLocationOnMap(lat: number, lng: number): void {
    this.passengerPos = { lat, lng };
    this.syncActiveRideOverlays();
  }

  formatPassengerTime(iso: string): string {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'Just now';
    }
  }

  private syncActiveRideOverlays(): void {
    const r = this.ride();
    if (!r) return;

    const pickup: LatLngPoint = { lat: r.pickupLat || 33.6625, lng: r.pickupLng || 73.0844 };
    const dropoff: LatLngPoint = { lat: r.dropoffLat || 33.6938, lng: r.dropoffLng || 73.0163 };

    const markers: UnifiedMapMarker[] = [
      { id: 'pickup', lat: pickup.lat, lng: pickup.lng, type: 'pickup', label: r.pickupAddress || 'Pickup' },
      { id: 'dropoff', lat: dropoff.lat, lng: dropoff.lng, type: 'dropoff', label: r.dropoffAddress || 'Dropoff' }
    ];

    if (this.driverPos) {
      markers.push({
        id: 'driver-car',
        lat: this.driverPos.lat,
        lng: this.driverPos.lng,
        type: 'car',
        heading: 45,
        label: 'Your Vehicle'
      });
    }

    if (this.passengerPos) {
      markers.push({
        id: 'passenger-live',
        lat: this.passengerPos.lat,
        lng: this.passengerPos.lng,
        type: 'passenger',
        label: r.passengerName || 'Passenger Live GPS'
      });
    }

    this.midRouteStops().forEach((s, idx) => {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng) || s.lat === 0 || s.lng === 0) return;
      markers.push({
        id: `stop-${s.id || idx}`,
        lat: Number(s.lat),
        lng: Number(s.lng),
        type: 'stop',
        stopNumber: s.sequence || (idx + 1),
        label: s.name || s.address || `Stop ${idx + 1}`
      });
    });

    const polylines: UnifiedMapPolyline[] = [];
    if (this.driverToPickupPts.length >= 2 && r.status !== 'InProgress') {
      polylines.push({
        id: 'driver-to-pickup-route',
        points: this.driverToPickupPts,
        variant: 'remaining',
        color: '#059669',
        weight: 4,
        dashed: true,
        opacity: 0.85
      });
    }
    if (this.activeRoutePts.length >= 2) {
      polylines.push({ id: 'active-trip-route', points: this.activeRoutePts, variant: 'active' });
    }

    this.unifiedMarkers.set(markers);
    this.unifiedPolylines.set(polylines);
  }

  async markArrived(): Promise<void> {
    if (!this.ride()?.id) return;
    this.actionLoading.set(true);
    try {
      await this.http.post(`${environment.apiUrl}/driver/rides/${this.ride().id}/arrived`, {}).toPromise();
      const updated = {
        ...this.ride(),
        status: 'DriverArrived',
        arrivedAt: new Date().toISOString(),
        notes: `${this.ride()?.notes || ''} | DriverArrived`
      };
      this.ride.set(updated);
      this.timerSeconds.set(300);
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.timerInterval = setInterval(() => {
        this.timerSeconds.update(s => (s > 0 ? s - 1 : 0));
      }, 1000);
      this.loadManifestAndCorridor();
    } catch (err) {
      console.warn('Mark arrived failed', err);
    } finally {
      this.actionLoading.set(false);
    }
  }

  async startTrip(): Promise<void> {
    if (!this.ride()?.id) return;
    this.actionLoading.set(true);
    try {
      await this.http.post(`${environment.apiUrl}/driver/rides/${this.ride().id}/start`, {}).toPromise();
      const updated = { ...this.ride(), status: 'InProgress', startedAt: new Date().toISOString() };
      this.ride.set(updated);
      this.timerSeconds.set(300);
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.timerInterval = setInterval(() => {
        this.timerSeconds.update(s => (s > 0 ? s - 1 : 0));
      }, 1000);
      this.loadManifestAndCorridor();
    } catch (err) {
      console.warn('Start trip failed', err);
    } finally {
      this.actionLoading.set(false);
    }
  }

  openCompleteModal(): void {
    this.showCompleteModal.set(true);
  }

  async confirmComplete(): Promise<void> {
    this.actionLoading.set(true);
    try {
      await this.http.post(`${environment.apiUrl}/driver/rides/${this.ride().id}/complete`, {}).toPromise();
      // Optionally submit passenger rating
      if (this.ride()?.passengerId) {
        try {
          await this.http.post(`${environment.apiUrl}/ratings`, {
            rideId: this.ride().id,
            toUserId: this.ride().passengerId,
            stars: this.passengerRating(),
            review: 'Completed trip with polite passenger'
          }).toPromise();
        } catch {}
      }
      this.showCompleteModal.set(false);
      this.driverState.hasActiveRide.set(false);
      this.ride.set(null);
      void this.router.navigate(['/driver/rides']);
    } catch (err) {
      console.warn('Complete ride failed', err);
    } finally {
      this.actionLoading.set(false);
    }
  }

  openCancelModal(): void {
    this.showCancelModal.set(true);
  }

  async confirmCancel(): Promise<void> {
    this.actionLoading.set(true);
    try {
      await this.http.post(`${environment.apiUrl}/driver/rides/${this.ride().id}/cancel`, {
        reason: this.cancelReason,
        customNote: this.cancelNote
      }).toPromise();
      this.showCancelModal.set(false);
      this.driverState.hasActiveRide.set(false);
      this.ride.set(null);
      void this.router.navigate(['/driver/routes']);
    } catch (err) {
      console.warn('Cancel ride failed', err);
    } finally {
      this.actionLoading.set(false);
    }
  }

  loadTestingMode(): void {
    this.http.get<any>(`${environment.apiUrl}/rides/testing-mode`).subscribe({
      next: (res) => this.testingModeEnabled.set(res?.data?.testingModeEnabled ?? true),
      error: () => this.testingModeEnabled.set(true)
    });
  }

  loadManifestAndCorridor(): void {
    this.http.get<any>(`${environment.apiUrl}/rides/active-manifest`).subscribe({
      next: (res) => {
        const d = res?.data;
        if (!d) return;
        const terminalStatuses = new Set(['completed', 'droppedoff', 'cancelled', 'rejected', 'expired']);
        const seenRideIds = new Set<string>();
        const activeOnlyRiders = (d.riders || []).filter((r: any) => {
          const st = String(r?.status || '').toLowerCase();
          if (terminalStatuses.has(st)) return false;
          const rid = String(r?.rideId || r?.bookingId || '');
          if (rid && seenRideIds.has(rid)) return false;
          if (rid) seenRideIds.add(rid);
          return true;
        });
        this.totalSeats.set(d.totalSeats ?? 4);
        this.bookedCount.set(d.bookedCount ?? 0);
        this.availableSeats.set(d.availableSeats ?? 0);
        this.manifestRiders.set(activeOnlyRiders);
        this.driverState.hasActiveRide.set(activeOnlyRiders.length > 0 || !!this.ride());
      },
      error: () => {}
    });

    this.http.get<any>(`${environment.apiUrl}/driver/trips/active`).subscribe({
      next: (res) => {
        const list = res?.data?.matchingRequests || [];
        this.corridorRequests.set(list);
      },
      error: () => {
        this.http.get<any>(`${environment.apiUrl}/ride-requests?status=Open`).subscribe({
          next: (r2) => this.corridorRequests.set(r2?.data || []),
          error: () => {}
        });
      }
    });
  }

  acceptCorridorRequest(req: any): void {
    this.actionLoading.set(true);
    const url = req.sessionId
      ? `${environment.apiUrl}/rides/live-dispatch/${req.sessionId}/accept`
      : `${environment.apiUrl}/ride-requests/${req.requestId || req.id}/accept`;
    this.http.post<any>(url, {}).subscribe({
      next: () => {
        this.actionLoading.set(false);
        this.loadManifestAndCorridor();
      },
      error: () => this.actionLoading.set(false)
    });
  }

  seatedOnboardCount(): number {
    return this.manifestRiders().filter((r) => r.status !== 'Completed').length;
  }

  completedRidersCount(): number {
    return this.manifestRiders().filter((r) => r.status === 'Completed').length;
  }

  selectedRiderLabel(): string {
    const id = this.selectedRiderId();
    const riders = this.manifestRiders();
    if (id === 'all') return `All Riders (${riders.length})`;
    const idx = riders.findIndex((r) => r.rideId === id);
    if (idx < 0) return `All Riders (${riders.length})`;
    const r = riders[idx];
    return `${idx + 1}. ${r.name} · ${r.pickupAddress} → ${r.dropoffAddress} (${r.status})`;
  }

  selectRiderFilter(id: string, rider?: any): void {
    this.selectedRiderId.set(id);
    this.riderDropdownOpen.set(false);
    if (rider && rider.pickupLat && rider.dropoffLat) {
      this.unifiedMap?.fitBounds(
        [
          { lat: rider.pickupLat, lng: rider.pickupLng },
          { lat: rider.dropoffLat, lng: rider.dropoffLng }
        ],
        60
      );
    } else {
      this.unifiedMap?.recenter();
    }
  }

  markRiderArrived(mr: any): void {
    const bookingId = mr.bookingId || mr.rideId;
    if (!bookingId) return;
    this.actionLoading.set(true);
    this.http.post<any>(`${environment.apiUrl}/rides/bookings/${bookingId}/arrived`, {}).subscribe({
      next: () => {
        this.actionLoading.set(false);
        this.loadManifestAndCorridor();
      },
      error: () => this.actionLoading.set(false)
    });
  }

  markRiderPickedUp(mr: any, skipTest = false): void {
    const bookingId = mr.bookingId || mr.rideId;
    if (!bookingId) return;
    this.actionLoading.set(true);
    this.http
      .post<any>(`${environment.apiUrl}/rides/bookings/${bookingId}/start?skipTest=${skipTest}`, {})
      .subscribe({
        next: () => {
          this.actionLoading.set(false);
          if (mr.rideId === this.ride()?.id) {
            this.ride.set({ ...this.ride(), status: 'InProgress', startedAt: new Date().toISOString() });
          }
          this.loadManifestAndCorridor();
        },
        error: () => {
          this.actionLoading.set(false);
        }
      });
  }

  openTestSkipForRide(rideId: string): void {
    this.skipTargetRideId.set(rideId);
    this.showSkipConfirmModal.set(true);
  }

  dropOffRider(mr: any, skipTest = false): void {
    const bookingId = mr?.bookingId || mr?.rideId;
    if (!bookingId) return;
    this.actionLoading.set(true);
    this.http
      .post<any>(`${environment.apiUrl}/rides/bookings/${bookingId}/end?skipTest=${skipTest}`, {})
      .subscribe({
        next: (res) => {
          this.actionLoading.set(false);
          const remaining = res?.data?.remainingRiders ?? 0;
          this.loadManifestAndCorridor();
          if (remaining === 0) {
            this.driverState.hasActiveRide.set(false);
            this.ride.set(null);
            void this.router.navigate(['/driver/rides']);
          } else if (mr?.rideId === this.ride()?.id) {
            void this.fetchActiveRide();
          }
        },
        error: () => {
          this.actionLoading.set(false);
        }
      });
  }

  cancelSingleRider(mr: any): void {
    const bookingId = mr?.bookingId || mr?.rideId;
    if (!bookingId) return;
    this.actionLoading.set(true);
    this.http
      .post<any>(`${environment.apiUrl}/rides/${bookingId}/cancel`, { reason: 'Cancelled by driver for this passenger' })
      .subscribe({
        next: () => {
          this.actionLoading.set(false);
          this.loadManifestAndCorridor();
          if (mr?.rideId === this.ride()?.id) {
            void this.fetchActiveRide();
          }
        },
        error: () => {
          this.actionLoading.set(false);
        }
      });
  }

  confirmTestSkip(): void {
    const targetId = this.skipTargetRideId() || this.ride()?.id;
    if (!targetId) return;
    this.actionLoading.set(true);
    this.http.post<any>(`${environment.apiUrl}/rides/${targetId}/complete?skipTest=true`, {}).subscribe({
      next: () => {
        this.actionLoading.set(false);
        this.showSkipConfirmModal.set(false);
        this.loadManifestAndCorridor();
        if (targetId === this.ride()?.id) {
          this.driverState.hasActiveRide.set(false);
          this.ride.set(null);
          void this.router.navigate(['/driver/rides']);
        }
      },
      error: () => this.actionLoading.set(false)
    });
  }

  decideSeatLock(accept: boolean): void {
    const rideId = this.ride()?.id;
    if (!rideId || this.seatLockBusy()) return;
    this.seatLockBusy.set(true);
    this.http.post<any>(`${environment.apiUrl}/rides/${rideId}/seat-lock/driver-decision`, { accept }).subscribe({
      next: (res) => {
        this.seatLockBusy.set(false);
        this.remainingSeatsLocked.set(!!res?.data?.remainingSeatsLocked);
        this.seatLockStatus.set(res?.data?.seatLockStatus || (accept ? 'Active' : 'Declined'));
      },
      error: () => { this.seatLockBusy.set(false); }
    });
  }

  reopenLockedSeats(): void {
    const rideId = this.ride()?.id;
    if (!rideId || this.seatLockBusy()) return;
    this.seatLockBusy.set(true);
    this.http.post<any>(`${environment.apiUrl}/rides/${rideId}/seat-lock/reopen`, {}).subscribe({
      next: () => {
        this.seatLockBusy.set(false);
        this.remainingSeatsLocked.set(false);
        this.seatLockStatus.set('Released');
      },
      error: () => { this.seatLockBusy.set(false); }
    });
  }
}
