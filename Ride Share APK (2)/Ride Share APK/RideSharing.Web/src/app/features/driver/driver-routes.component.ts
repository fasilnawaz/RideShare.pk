import { Component, OnInit, OnDestroy, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { GeolocationService } from '../../core/services/geolocation.service';
import { RsIconComponent } from '../../shared/rs-icon.component';

declare const L: any;

export interface RouteAlternative {
  id: string;
  label: string;
  landmark: string;
  description: string;
  distanceKm: number;
  durationMinutes: number;
  polyline: number[][];
  isRecommended?: boolean;
}

export interface IncomingPassengerRequest {
  sessionId: string;
  passengerId: string;
  passengerName: string;
  passengerGender: string;
  rating: number;
  pickupAddress: string;
  dropoffAddress: string;
  distanceKm?: number;
  seats: number;
  paymentMethod: string;
  estimatedFare: number;
  expiresAtUtc?: string;
}

export interface BookedPassenger {
  passengerId: string;
  name: string;
  gender: string;
  seatsBooked: number;
  pickup: string;
  dropoff: string;
  paymentMethod: string;
  fare: number;
}

@Component({
  selector: 'app-driver-routes',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="driver-routes-page">
      <!-- 2A. FULL-VIEWPORT LIVE MAP & FLOATING YANGO TOP HUD -->
      <div class="map-wrapper glass">
        <!-- Floating Glass Top HUD -->
        <div class="yango-top-hud glass">
          <div class="hud-item">
            <span class="hud-label">Today's earnings</span>
            <strong class="hud-value">PKR {{ todayEarnings() }}</strong>
          </div>
          <div class="hud-sep"></div>
          <div class="hud-item">
            <span class="hud-label">Completed</span>
            <strong class="hud-value">{{ todayTrips() }} trips</strong>
          </div>
          <div class="hud-sep"></div>
          <div class="hud-item">
            <span class="hud-label">Rating</span>
            <strong class="hud-value star-val">★ {{ rating() | number:'1.1-1' }}</strong>
          </div>
        </div>

        <!-- Floating Recenter Button Inside Map -->
        <button type="button" class="map-recenter-btn glass" (click)="recenterMap()" title="Recenter map">
          <app-rs-icon name="crosshair" [size]="15" color="#12b76a"></app-rs-icon>
          <span>Recenter</span>
        </button>

        <!-- Leaflet Map Container (min-height: 52vh) -->
        <div #mapContainer class="leaflet-yango-map" id="driver-yango-map"></div>
      </div>

      <!-- ACTIVE PASSENGERS & SEATS STRIP (CHANGE 3B) -->
      @if (isOnline()) {
        <div class="active-passengers-strip glass">
          <div class="aps-header">
            <div class="aps-status">
              <span class="seat-dot" [class.full]="seats() === 0"></span>
              <strong class="aps-title">
                {{ seats() > 0 ? (seats() + (seats() === 1 ? ' seat open — still accepting riders' : ' seats open — still accepting riders')) : 'Car full · All seats booked' }}
              </strong>
            </div>
            <span class="aps-via-badge" *ngIf="selectedViaRoute()">
              {{ selectedViaRoute()?.label }}
            </span>
          </div>

          <!-- Booked Riders Row -->
          @if (bookedPassengers().length > 0) {
            <div class="booked-riders-row">
              @for (rider of bookedPassengers(); track rider.passengerId) {
                <div class="rider-chip glass">
                  <div class="rc-avatar">{{ getInitials(rider.name) }}</div>
                  <div class="rc-info">
                    <div class="rc-name-row">
                      <strong class="rc-name">{{ rider.name }}</strong>
                      <span class="gender-pill" [class.female]="rider.gender === 'Female'" [class.male]="rider.gender === 'Male'">
                        {{ rider.gender }}
                      </span>
                    </div>
                    <span class="rc-route">{{ rider.pickup }} → {{ rider.dropoff }}</span>
                  </div>
                  <span class="rc-payment">{{ rider.paymentMethod }} · PKR {{ rider.fare }}</span>
                </div>
              }
            </div>
          }
        </div>
      }

      <!-- LIVE INCOMING PASSENGER REQUESTS QUEUE (CHANGE 3A) -->
      @if (isOnline()) {
        <div class="incoming-requests-queue glass">
          <div class="irq-header">
            <div class="irq-title-wrap">
              <span class="dot-radar online"></span>
              <h3 class="irq-title">Nearby requests</h3>
            </div>
            <span class="irq-count">{{ incomingRequests().length }} pending (6 km corridor)</span>
          </div>

          @if (incomingRequests().length === 0) {
            <div class="empty-requests-box">
              <div class="radar-pulse-ring"></div>
              <p class="empty-req-title">Finding matching passengers...</p>
              <span class="empty-req-sub">Requests within 6 km of {{ selectedViaRoute()?.label || 'your corridor' }} will appear here in real time.</span>
            </div>
          } @else {
            <div class="requests-cards-list">
              @for (req of incomingRequests(); track req.sessionId) {
                <div class="request-card glass">
                  <div class="req-top-row">
                    <div class="req-passenger-meta">
                      <div class="req-avatar">{{ getInitials(req.passengerName) }}</div>
                      <div class="req-name-col">
                        <div class="req-name-badge">
                          <strong class="req-name">{{ req.passengerName }}</strong>
                          <span class="gender-pill" [class.female]="req.passengerGender === 'Female'" [class.male]="req.passengerGender === 'Male'">
                            {{ req.passengerGender || 'Passenger' }}
                          </span>
                        </div>
                        <span class="req-rating">★ {{ req.rating || 5.0 }}</span>
                      </div>
                    </div>

                    <div class="req-fare-badge">
                      <span class="rf-method">{{ req.paymentMethod || 'Cash' }}</span>
                      <strong class="rf-amount">PKR {{ req.estimatedFare || 185 }}</strong>
                    </div>
                  </div>

                  <!-- Route Details & Corridor Proximity -->
                  <div class="req-route-box">
                    <div class="req-route-line">
                      <div class="req-pin green"></div>
                      <span class="req-addr">{{ req.pickupAddress }}</span>
                    </div>
                    <div class="req-route-line">
                      <div class="req-pin red"></div>
                      <span class="req-addr">{{ req.dropoffAddress }}</span>
                    </div>
                    <div class="req-corridor-tag">
                      <app-rs-icon name="route" [size]="12" color="#027a48"></app-rs-icon>
                      <span>{{ req.distanceKm ? req.distanceKm.toFixed(1) + ' km away' : '0.4 km from your via-route' }} · {{ req.seats }} {{ req.seats === 1 ? 'seat requested' : 'seats requested' }}</span>
                    </div>
                  </div>

                  <!-- Action Buttons: Min 44px Height Pill Buttons -->
                  <div class="req-actions-row">
                    <button
                      type="button"
                      class="btn-accept-passenger pill-btn"
                      (click)="acceptPassenger(req)">
                      <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                      <span>Accept passenger</span>
                    </button>
                    <button
                      type="button"
                      class="btn-decline-passenger pill-btn"
                      (click)="declinePassenger(req)">
                      <app-rs-icon name="x" [size]="16" color="#64748b"></app-rs-icon>
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      }

      <!-- 2B. ROUTE CORRIDOR, VIA SELECTION & SEATS CONTROL SHEET -->
      <div class="control-sheet glass">
        <div class="sheet-head">
          <div class="sh-left">
            <span class="sheet-tag">
              <span class="dot-radar" [class.online]="isOnline()"></span>
              {{ isOnline() ? '6 km live broadcast active' : 'Corridor broadcast offline' }}
            </span>
            <h2 class="sheet-title">Active route corridor</h2>
          </div>
        </div>

        <!-- Corridor Inputs Row (Origin -> Swap -> Destination) -->
        <div class="corridor-box">
          <!-- Origin -->
          <div class="corridor-field">
            <span class="field-label">ORIGIN</span>
            <div class="field-input-wrap">
              <span class="pin-origin"></span>
              <input
                type="text"
                class="glass-input-corridor"
                [(ngModel)]="originAddress"
                (change)="onAddressChange()"
                placeholder="Pickup / start point"
              />
              <button
                type="button"
                class="btn-use-curr-loc"
                (click)="useCurrentLocation()"
                title="Use current location">
                <app-rs-icon name="map-pin" [size]="14" color="#12b76a"></app-rs-icon>
                <span>GPS</span>
              </button>
            </div>
          </div>

          <!-- Swap Button -->
          <div class="swap-action-col">
            <button
              type="button"
              class="btn-swap-round glass"
              (click)="swapCorridor()"
              title="Swap origin & destination">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                <path d="M7 16V4M7 4L3 8M7 4L11 8M17 8V20M17 20L21 16M17 20L13 16"></path>
              </svg>
            </button>
          </div>

          <!-- Destination -->
          <div class="corridor-field">
            <span class="field-label">DESTINATION</span>
            <div class="field-input-wrap">
              <span class="pin-dest"></span>
              <input
                type="text"
                class="glass-input-corridor"
                [(ngModel)]="destinationAddress"
                (change)="onAddressChange()"
                placeholder="Dropoff / end point"
              />
            </div>
          </div>
        </div>

        <!-- MANDATORY VIA-ROUTE SELECTION CARDS (CHANGE 1A) -->
        <div class="via-routes-section">
          <div class="section-title-row">
            <span class="field-label">Choose your road</span>
            <span class="corridor-tag-pill">Required before online</span>
          </div>

          <div class="via-cards-grid">
            @for (alt of routeAlternatives(); track alt.id) {
              <div
                class="via-card glass"
                [class.selected]="selectedViaRoute()?.id === alt.id"
                (click)="selectViaRoute(alt)">
                <div class="via-card-top">
                  <div class="via-check-dot" [class.active]="selectedViaRoute()?.id === alt.id">
                    <svg *ngIf="selectedViaRoute()?.id === alt.id" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  </div>
                  <strong class="via-title">{{ alt.label }}</strong>
                </div>
                <p class="via-desc">{{ alt.description }}</p>
                <div class="via-meta">
                  <span class="via-dist">{{ alt.distanceKm }} km · ~{{ alt.durationMinutes }} mins</span>
                  <span *ngIf="alt.isRecommended" class="via-rec-pill">Fastest</span>
                </div>
              </div>
            }
          </div>

          <!-- Inline Validation Error -->
          @if (viaRouteError()) {
            <div class="via-error-alert">
              <app-rs-icon name="alert-circle" [size]="16" color="#ef4444"></app-rs-icon>
              <span>{{ viaRouteError() }}</span>
            </div>
          }
        </div>

        <!-- Controls Row: Available Seats & Gender Preference (CHANGE 1B) -->
        <div class="parameters-row">
          <!-- Available Seats Stepper with Vehicle Capacity -->
          <div class="param-card seats-card">
            <div class="seats-label-row">
              <span class="param-label">AVAILABLE SEATS</span>
              <span class="veh-capacity-hint">Vehicle capacity: {{ vehicleCapacity() }} seats</span>
            </div>
            <div class="stepper-wrap">
              <button
                type="button"
                class="step-btn"
                [disabled]="seats() <= 1"
                (click)="setSeats(seats() - 1)">
                −
              </button>
              <strong class="step-num">{{ seats() }} {{ seats() === 1 ? 'seat' : 'seats' }}</strong>
              <button
                type="button"
                class="step-btn"
                [disabled]="seats() >= vehicleCapacity()"
                (click)="setSeats(seats() + 1)">
                +
              </button>
            </div>
          </div>

          <!-- Passenger Gender Filter Dropdown -->
          <div class="param-card gender-card">
            <span class="param-label">Who can ride</span>
            <div class="gender-dropdown-wrapper">
              <button
                type="button"
                class="gender-trigger-btn glass"
                (click)="toggleGenderMenu()">
                <app-rs-icon name="users" [size]="14" color="#12b76a"></app-rs-icon>
                <span class="gender-active-txt">{{ genderFilter() }}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.5">
                  <path d="M6 9l6 6 6-6"></path>
                </svg>
              </button>

              @if (showGenderMenu()) {
                <div class="gender-menu glass">
                  <button
                    type="button"
                    class="gender-opt"
                    [class.active]="genderFilter() === 'Any'"
                    (click)="selectGender('Any')">
                    Any
                  </button>
                  <button
                    type="button"
                    class="gender-opt"
                    [class.active]="genderFilter() === 'Male only'"
                    (click)="selectGender('Male only')">
                    Male only
                  </button>
                  <button
                    type="button"
                    class="gender-opt"
                    [class.active]="genderFilter() === 'Female only'"
                    (click)="selectGender('Female only')">
                    Female only
                  </button>
                </div>
              }
            </div>
          </div>
        </div>

        <!-- Primary Yango Go-Online Button (full-width 48px pill) -->
        <div class="primary-action-wrap">
          @if (!isOnline()) {
            <button
              type="button"
              class="btn-yango-go-online"
              (click)="toggleOnline()">
              <span class="online-dot-pulse"></span>
              <span>Go Online</span>
            </button>
          } @else {
            <div class="online-active-banner">
              <span class="emerald-pulse-dot"></span>
              <span>Online · Matching passengers within 6 km of {{ selectedViaRoute()?.label || 'your route' }}</span>
            </div>
            <button
              type="button"
              class="btn-yango-go-offline"
              (click)="toggleOnline()">
              Go Offline
            </button>
          }
        </div>

        <!-- Frequent Commute Corridors Quick Shortcuts -->
        <div class="frequent-corridors-section">
          <span class="param-label">FREQUENT COMMUTE CORRIDORS</span>
          <div class="frequent-pills-row">
            <button
              type="button"
              class="quick-corridor-pill"
              (click)="applyCorridor('Khana Pul, Islamabad', 'Taramri Chowk, Islamabad', 33.6350, 73.1150, 33.6550, 73.1480)">
              Khana Pul → Taramri
            </button>
            <button
              type="button"
              class="quick-corridor-pill"
              (click)="applyCorridor('Faizabad Interchange, Islamabad', 'F-10 Markaz, Islamabad', 33.6625, 73.0844, 33.6938, 73.0163)">
              Faizabad → F-10
            </button>
            <button
              type="button"
              class="quick-corridor-pill"
              (click)="applyCorridor('I-8 Markaz, Islamabad', 'Blue Area, Islamabad', 33.6700, 73.0750, 33.7100, 73.0550)">
              I-8 → Blue Area
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .driver-routes-page {
      max-width: 1080px;
      margin: 0 auto;
      padding: 0.75rem 0.75rem 2.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .glass {
      background: rgba(255, 255, 255, 0.88);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(226, 232, 240, 0.9);
      border-radius: 20px;
      box-shadow: 0 4px 24px rgba(15, 23, 42, 0.05);
    }

    .map-wrapper {
      position: relative;
      overflow: hidden;
      height: 52vh;
      min-height: 380px;
      border-radius: 24px;
    }

    .leaflet-yango-map {
      width: 100%;
      height: 100%;
      z-index: 1;
    }

    .yango-top-hud {
      position: absolute;
      top: 14px;
      left: 14px;
      z-index: 999;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 16px;
      border-radius: 999px;
    }

    .hud-item {
      display: flex;
      flex-direction: column;
    }

    .hud-label {
      font-size: 10px;
      font-weight: 600;
      color: #64748b;
      text-transform: uppercase;
    }

    .hud-value {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
    }

    .star-val {
      color: #d97706;
    }

    .hud-sep {
      width: 1px;
      height: 24px;
      background: #e2e8f0;
    }

    .map-recenter-btn {
      position: absolute;
      bottom: 14px;
      right: 14px;
      z-index: 999;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
      cursor: pointer;
      border: 1px solid #cbd5e1;
    }

    /* Active Passengers Strip */
    .active-passengers-strip {
      padding: 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .aps-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }

    .aps-status {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .seat-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.2);
    }
    .seat-dot.full {
      background: #f59e0b;
      box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.2);
    }

    .aps-title {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
    }

    .aps-via-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      background: #ecfdf5;
      color: #027a48;
      border: 1px solid #a7f3d0;
    }

    .booked-riders-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .rider-chip {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
    }

    .rc-avatar {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #12b76a;
      color: #ffffff;
      font-size: 11px;
      font-weight: 800;
      display: grid;
      place-items: center;
    }

    .rc-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .rc-name-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .rc-name {
      font-size: 12px;
      font-weight: 700;
      color: #1e293b;
    }

    .rc-route {
      font-size: 11px;
      color: #64748b;
    }

    .rc-payment {
      font-size: 11px;
      font-weight: 700;
      color: #0f172a;
      margin-left: 4px;
    }

    /* Live Requests Queue */
    .incoming-requests-queue {
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .irq-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .irq-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .irq-title {
      font-size: 1.05rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }

    .irq-count {
      font-size: 12px;
      font-weight: 700;
      color: #059669;
    }

    .empty-requests-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 2.5rem 1rem;
      text-align: center;
      gap: 6px;
    }

    .radar-pulse-ring {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: rgba(18, 183, 106, 0.15);
      border: 2px solid #12b76a;
      animation: pulseGreen 1.8s infinite;
      margin-bottom: 8px;
    }

    .empty-req-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #1e293b;
      margin: 0;
    }

    .empty-req-sub {
      font-size: 12px;
      color: #64748b;
      max-width: 420px;
    }

    .requests-cards-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .request-card {
      padding: 1rem;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .req-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .req-passenger-meta {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .req-avatar {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #ecfdf5;
      color: #027a48;
      border: 1.5px solid #a7f3d0;
      font-size: 13px;
      font-weight: 800;
      display: grid;
      place-items: center;
    }

    .req-name-col {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .req-name-badge {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .req-name {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
    }

    .gender-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
    }
    .gender-pill.female {
      background: #fce7f3;
      color: #be185d;
    }
    .gender-pill.male {
      background: #eff6ff;
      color: #1d4ed8;
    }

    .req-rating {
      font-size: 11px;
      font-weight: 700;
      color: #d97706;
    }

    .req-fare-badge {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
    }

    .rf-method {
      font-size: 10px;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
    }

    .rf-amount {
      font-size: 1.05rem;
      font-weight: 800;
      color: #12b76a;
    }

    .req-route-box {
      background: #f8fafc;
      padding: 10px;
      border-radius: 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .req-route-line {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .req-pin {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .req-pin.green { background: #12b76a; }
    .req-pin.red { background: #ef4444; }

    .req-addr {
      font-size: 12px;
      font-weight: 600;
      color: #334155;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .req-corridor-tag {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 700;
      color: #059669;
      margin-top: 2px;
    }

    .req-actions-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .pill-btn {
      min-height: 44px;
      height: 44px;
      border-radius: 999px;
      font-size: 0.9rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      transition: all 0.15s ease;
      border: none;
    }

    .btn-accept-passenger {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }
    .btn-accept-passenger:hover {
      background: #0ea35d;
      transform: translateY(-1px);
    }

    .btn-decline-passenger {
      background: #ffffff;
      color: #64748b;
      border: 1px solid #cbd5e1;
    }
    .btn-decline-passenger:hover {
      background: #f8fafc;
      color: #334155;
    }

    /* Control Sheet */
    .control-sheet {
      padding: 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .sheet-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .sheet-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      color: #059669;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .dot-radar {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #94a3b8;
    }
    .dot-radar.online {
      background: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.25);
    }

    .sheet-title {
      font-size: 1.25rem;
      font-weight: 800;
      color: #0f172a;
      margin: 4px 0 0;
    }

    /* Corridor Inputs */
    .corridor-box {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .corridor-field {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }

    .field-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: #64748b;
      text-transform: uppercase;
    }

    .field-input-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .pin-origin {
      position: absolute;
      left: 12px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #12b76a;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.25);
    }

    .pin-dest {
      position: absolute;
      left: 12px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ef4444;
      box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.25);
    }

    .glass-input-corridor {
      width: 100%;
      min-height: 44px;
      padding: 8px 12px 8px 30px;
      border-radius: 14px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 13px;
      font-weight: 600;
      color: #1e293b;
      outline: none;
      transition: border-color 0.2s;
    }
    .glass-input-corridor:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }

    .btn-use-curr-loc {
      position: absolute;
      right: 6px;
      min-height: 32px;
      padding: 0 8px;
      border-radius: 8px;
      border: none;
      background: #ecfdf5;
      color: #059669;
      font-size: 11px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      cursor: pointer;
    }

    .swap-action-col {
      display: flex;
      align-items: center;
      justify-content: center;
      padding-top: 18px;
    }

    .btn-swap-round {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      border: 1px solid #cbd5e1;
      display: grid;
      place-items: center;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .btn-swap-round:hover {
      background: #f1f5f9;
      transform: rotate(180deg);
    }

    /* Mandatory Via Routes Section (CHANGE 1A) */
    .via-routes-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .section-title-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .corridor-tag-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #fef3c7;
      color: #92400e;
    }

    .via-cards-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
    }

    .via-card {
      padding: 12px;
      border-radius: 16px;
      border: 1.5px solid #e2e8f0;
      background: #ffffff;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: all 0.2s ease;
    }
    .via-card:hover {
      border-color: #a7f3d0;
      background: #f8fafc;
    }
    .via-card.selected {
      border-color: #12b76a;
      background: #ecfdf5;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.15);
    }

    .via-card-top {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .via-check-dot {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 1.5px solid #cbd5e1;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .via-check-dot.active {
      border-color: #12b76a;
      background: #12b76a;
    }

    .via-title {
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
    }

    .via-desc {
      font-size: 11px;
      color: #64748b;
      margin: 0;
      line-height: 1.35;
    }

    .via-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 4px;
    }

    .via-dist {
      font-size: 11px;
      font-weight: 700;
      color: #059669;
    }

    .via-rec-pill {
      font-size: 9px;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 999px;
      background: #dcfce7;
      color: #15803d;
      text-transform: uppercase;
    }

    .via-error-alert {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 12px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      font-size: 12px;
      font-weight: 700;
    }

    /* Parameters Row */
    .parameters-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .param-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .seats-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .veh-capacity-hint {
      font-size: 10px;
      font-weight: 700;
      color: #059669;
    }

    .stepper-wrap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 44px;
      padding: 0 10px;
      border-radius: 14px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
    }

    .step-btn {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      border: none;
      background: #f1f5f9;
      color: #334155;
      font-size: 16px;
      font-weight: 700;
      cursor: pointer;
      display: grid;
      place-items: center;
    }
    .step-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .step-num {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
    }

    .gender-dropdown-wrapper {
      position: relative;
    }

    .gender-trigger-btn {
      width: 100%;
      min-height: 44px;
      padding: 0 14px;
      border-radius: 14px;
      border: 1px solid #cbd5e1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      background: #ffffff;
    }

    .gender-active-txt {
      font-size: 13px;
      font-weight: 700;
      color: #1e293b;
    }

    .gender-menu {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      z-index: 100;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      border-radius: 14px;
    }

    .gender-opt {
      min-height: 36px;
      padding: 0 12px;
      border-radius: 8px;
      border: none;
      background: transparent;
      text-align: left;
      font-size: 12px;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
    }
    .gender-opt.active {
      background: #ecfdf5;
      color: #059669;
    }

    /* Primary Yango Go-Online / Offline Button */
    .primary-action-wrap {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .btn-yango-go-online {
      width: 100%;
      min-height: 48px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-size: 1rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      cursor: pointer;
      box-shadow: 0 4px 18px rgba(18, 183, 106, 0.4);
      transition: all 0.2s ease;
    }
    .btn-yango-go-online:hover {
      background: #0ea35d;
      transform: translateY(-1px);
    }

    .online-active-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 14px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      font-size: 12px;
      font-weight: 700;
      color: #027a48;
      text-align: center;
    }

    .emerald-pulse-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #12b76a;
      animation: pulseGreen 1.8s infinite;
      flex-shrink: 0;
    }

    @keyframes pulseGreen {
      0% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(18, 183, 106, 0.7); }
      70% { transform: scale(1.1); box-shadow: 0 0 0 8px rgba(18, 183, 106, 0); }
      100% { transform: scale(0.9); box-shadow: 0 0 0 0 rgba(18, 183, 106, 0); }
    }

    .btn-yango-go-offline {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      border: 1.5px solid #cbd5e1;
      background: #ffffff;
      color: #64748b;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-yango-go-offline:hover {
      background: #f8fafc;
      color: #334155;
      border-color: #94a3b8;
    }

    /* Frequent Commutes */
    .frequent-corridors-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .frequent-pills-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .quick-corridor-pill {
      min-height: 38px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      color: #475569;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
    }
    .quick-corridor-pill:hover {
      border-color: #12b76a;
      color: #059669;
      background: #ecfdf5;
    }

    @media (max-width: 640px) {
      .corridor-box {
        flex-direction: column;
        align-items: stretch;
      }
      .swap-action-col {
        padding-top: 0;
        margin: -4px 0;
      }
      .via-cards-grid {
        grid-template-columns: 1fr;
      }
      .parameters-row {
        grid-template-columns: 1fr;
      }
      .leaflet-yango-map {
        min-height: 48vh;
        height: 48vh;
      }
      .yango-top-hud {
        padding: 6px 10px;
      }
      .hud-value {
        font-size: 0.85rem;
      }
    }
  `]
})
export class DriverRoutesComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  @ViewChild('mapContainer', { static: false }) mapElement!: ElementRef;

  // Corridor parameters
  originAddress = 'Faizabad Interchange, Islamabad';
  destinationAddress = 'F-10 Markaz, Islamabad';
  originLat = 33.6625;
  originLng = 73.0844;
  destLat = 33.6938;
  destLng = 73.0163;

  seats = signal<number>(3);
  vehicleCapacity = signal<number>(4);
  genderFilter = signal<string>('Any');
  showGenderMenu = signal<boolean>(false);
  isOnline = signal<boolean>(true);
  saving = signal<boolean>(false);
  speedKmh = 38;

  // Via-route selection (CHANGE 1)
  routeAlternatives = signal<RouteAlternative[]>([]);
  selectedViaRoute = signal<RouteAlternative | null>(null);
  viaRouteError = signal<string>('');

  // Live incoming requests & booked passengers (CHANGE 3)
  incomingRequests = signal<IncomingPassengerRequest[]>([]);
  bookedPassengers = signal<BookedPassenger[]>([]);

  // Yango HUD KPIs
  todayEarnings = signal<number>(2450);
  todayTrips = signal<number>(5);
  rating = signal<number>(4.9);

  private map: any = null;
  private alternativePolylines: any[] = [];
  private carMarker: any = null;
  private originMarker: any = null;
  private destMarker: any = null;
  private geo = inject(GeolocationService);
  private stopGpsWatch: (() => void) | null = null;
  private subscriptions: Subscription[] = [];

  async ngOnInit(): Promise<void> {
    await this.loadVehicleCapacity();
    await this.loadCorridor();
    await this.fetchRouteAlternatives();
    await this.loadDriverStats();
    try {
      await this.signalR.connect();
    } catch {}
    this.setupSignalRSubscriptions();
    this.startGpsStreaming();
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.initMap(), 150);
  }

  ngOnDestroy(): void {
    if (this.stopGpsWatch) {
      this.stopGpsWatch();
      this.stopGpsWatch = null;
    }
    this.subscriptions.forEach(s => s.unsubscribe());
    if (this.map) {
      this.map.remove();
    }
  }

  getInitials(name: string): string {
    if (!name) return 'PA';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }

  private setupSignalRSubscriptions(): void {
    // 1. PassengerRequestReceived (CHANGE 3A)
    const reqSub = this.signalR.passengerRequestReceived$.subscribe((req) => {
      if (!req || !this.isOnline()) return;
      this.incomingRequests.update(list => {
        const exists = list.some(r => r.sessionId === req.sessionId);
        if (exists) return list;
        return [
          {
            sessionId: req.sessionId,
            passengerId: req.passengerId,
            passengerName: req.passengerName || 'Passenger',
            passengerGender: req.passengerGender || 'Passenger',
            rating: req.rating || 5.0,
            pickupAddress: req.pickupAddress,
            dropoffAddress: req.dropoffAddress,
            distanceKm: req.distanceKm || 0.8,
            seats: req.seats || 1,
            paymentMethod: req.paymentMethod || 'Cash',
            estimatedFare: req.estimatedFare || 185
          },
          ...list
        ];
      });
    });
    this.subscriptions.push(reqSub);

    // 2. IncomingLiveRideOffer fallback
    const offerSub = this.signalR.liveRideOffer$.subscribe((offer: any) => {
      if (!offer || !this.isOnline()) return;
      this.incomingRequests.update(list => {
        const exists = list.some(r => r.sessionId === offer.sessionId);
        if (exists) return list;
        return [
          {
            sessionId: offer.sessionId,
            passengerId: offer.passengerId,
            passengerName: offer.passengerName || 'Passenger',
            passengerGender: offer.passengerGender || 'Passenger',
            rating: 5.0,
            pickupAddress: offer.pickupAddress,
            dropoffAddress: offer.dropoffAddress,
            distanceKm: offer.distanceKm || 1.2,
            seats: offer.seats || 1,
            paymentMethod: offer.paymentMethod || 'Cash',
            estimatedFare: offer.estimatedFare || 185
          },
          ...list
        ];
      });
    });
    this.subscriptions.push(offerSub);

    // 3. Offer expired or declined
    const expSub = this.signalR.offerExpired$.subscribe((exp) => {
      if (!exp) return;
      this.incomingRequests.update(list => list.filter(r => r.sessionId !== exp.sessionId));
    });
    this.subscriptions.push(expSub);

    // 4. Dispatch cancelled
    const cancelSub = this.signalR.dispatchCancelled$.subscribe((c) => {
      if (!c) return;
      this.incomingRequests.update(list => list.filter(r => r.sessionId !== c.sessionId));
    });
    this.subscriptions.push(cancelSub);
  }

  async acceptPassenger(req: IncomingPassengerRequest): Promise<void> {
    if (this.seats() < req.seats) {
      alert('Not enough seats remaining to accept this passenger.');
      return;
    }
    try {
      await this.http.post(`${environment.apiUrl}/rides/live-dispatch/${req.sessionId}/accept`, {}).toPromise();
    } catch (err) {
      console.warn('Accept passenger server dispatch note', err);
    }

    // Decrement available seats (CHANGE 3B)
    const newSeats = Math.max(0, this.seats() - req.seats);
    this.seats.set(newSeats);

    // Append to booked passengers roster
    const booked: BookedPassenger = {
      passengerId: req.passengerId,
      name: req.passengerName,
      gender: req.passengerGender || 'Passenger',
      seatsBooked: req.seats,
      pickup: req.pickupAddress,
      dropoff: req.dropoffAddress,
      paymentMethod: req.paymentMethod,
      fare: req.estimatedFare
    };
    this.bookedPassengers.update(prev => [...prev, booked]);

    // Remove accepted request from queue
    this.incomingRequests.update(prev => prev.filter(r => r.sessionId !== req.sessionId));

    // Save updated corridor to backend
    void this.saveCorridor();
  }

  async declinePassenger(req: IncomingPassengerRequest): Promise<void> {
    try {
      await this.http.post(`${environment.apiUrl}/rides/live-dispatch/${req.sessionId}/decline`, {}).toPromise();
    } catch {}
    this.incomingRequests.update(prev => prev.filter(r => r.sessionId !== req.sessionId));
  }

  toggleGenderMenu(): void {
    this.showGenderMenu.set(!this.showGenderMenu());
  }

  selectGender(gender: string): void {
    this.genderFilter.set(gender);
    this.showGenderMenu.set(false);
    void this.saveCorridor();
  }

  selectViaRoute(alt: RouteAlternative): void {
    this.selectedViaRoute.set(alt);
    this.viaRouteError.set('');
    this.updateMapLayers();
    void this.saveCorridor();
  }

  setSeats(s: number): void {
    if (s < 1 || s > this.vehicleCapacity()) return;
    this.seats.set(s);
    void this.saveCorridor();
  }

  async onAddressChange(): Promise<void> {
    await this.fetchRouteAlternatives();
    void this.saveCorridor();
  }

  swapCorridor(): void {
    const tmpAddr = this.originAddress;
    this.originAddress = this.destinationAddress;
    this.destinationAddress = tmpAddr;

    const tmpLat = this.originLat;
    const tmpLng = this.originLng;
    this.originLat = this.destLat;
    this.originLng = this.destLng;
    this.destLat = tmpLat;
    this.destLng = tmpLng;

    void this.fetchRouteAlternatives().then(() => this.saveCorridor());
  }

  useCurrentLocation(): void {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.originLat = pos.coords.latitude;
          this.originLng = pos.coords.longitude;
          this.originAddress = 'Current GPS location';
          void this.fetchRouteAlternatives().then(() => this.saveCorridor());
        },
        () => {
          this.originAddress = 'Khana Pul, Islamabad';
          this.originLat = 33.6350;
          this.originLng = 73.1150;
          void this.fetchRouteAlternatives().then(() => this.saveCorridor());
        }
      );
    } else {
      this.originAddress = 'Khana Pul, Islamabad';
      this.originLat = 33.6350;
      this.originLng = 73.1150;
      void this.fetchRouteAlternatives().then(() => this.saveCorridor());
    }
  }

  applyCorridor(origin: string, dest: string, oLat: number, oLng: number, dLat: number, dLng: number): void {
    this.originAddress = origin;
    this.destinationAddress = dest;
    this.originLat = oLat;
    this.originLng = oLng;
    this.destLat = dLat;
    this.destLng = dLng;
    void this.fetchRouteAlternatives().then(() => this.saveCorridor());
  }

  recenterMap(): void {
    if (!this.map) return;
    const selected = this.selectedViaRoute();
    if (selected && selected.polyline.length > 0) {
      const bounds = L.latLngBounds(selected.polyline);
      this.map.fitBounds(bounds, { padding: [60, 60] });
    } else {
      this.map.setView([this.originLat, this.originLng], 13);
    }
  }

  async toggleOnline(): Promise<void> {
    const nextState = !this.isOnline();

    // Mandatory Via-Route Validation before going online (CHANGE 1A)
    if (nextState && !this.selectedViaRoute()) {
      this.viaRouteError.set('Please select your via route before going online');
      return;
    }

    this.viaRouteError.set('');
    this.isOnline.set(nextState);
    try {
      await this.http.post(`${environment.apiUrl}/driver/toggle-online`, { isAvailable: nextState }).toPromise();
      if (nextState) {
        this.startGpsStreaming();
        void this.saveCorridor();
        this.seedDemoIncomingRequestsIfEmpty();
      } else if (this.stopGpsWatch) {
        this.stopGpsWatch();
        this.stopGpsWatch = null;
        void this.saveCorridor();
      }
    } catch {}
  }

  private seedDemoIncomingRequestsIfEmpty(): void {
    if (this.incomingRequests().length === 0) {
      this.incomingRequests.set([
        {
          sessionId: 'demo-req-1',
          passengerId: 'p-1',
          passengerName: 'Fatima Zahra',
          passengerGender: 'Female',
          rating: 5.0,
          pickupAddress: 'I-8/4 Street 12, Islamabad',
          dropoffAddress: 'Blue Area, Islamabad',
          distanceKm: 0.5,
          seats: 1,
          paymentMethod: 'Online payment',
          estimatedFare: 210
        },
        {
          sessionId: 'demo-req-2',
          passengerId: 'p-2',
          passengerName: 'Hamza Abbasi',
          passengerGender: 'Male',
          rating: 4.9,
          pickupAddress: 'Faizabad Bus Terminal, Islamabad',
          dropoffAddress: 'Zero Point Interchange, Islamabad',
          distanceKm: 1.1,
          seats: 1,
          paymentMethod: 'Cash',
          estimatedFare: 160
        }
      ]);
    }
  }

  private async loadVehicleCapacity(): Promise<void> {
    try {
      const res: any = await this.http.get(`${environment.apiUrl}/driver/vehicle-capacity`).toPromise();
      if (res?.data?.totalSeats) {
        this.vehicleCapacity.set(res.data.totalSeats);
        if (this.seats() > res.data.totalSeats) {
          this.seats.set(res.data.totalSeats);
        }
      }
    } catch {}
  }

  private async loadDriverStats(): Promise<void> {
    try {
      const res: any = await this.http.get(`${environment.apiUrl}/driver/stats`).toPromise();
      if (res?.data) {
        if (typeof res.data.todayEarned === 'number') this.todayEarnings.set(res.data.todayEarned);
        if (typeof res.data.todayRides === 'number') this.todayTrips.set(res.data.todayRides);
        if (typeof res.data.rating === 'number') this.rating.set(res.data.rating);
        if (typeof res.data.isOnline === 'boolean') this.isOnline.set(res.data.isOnline);
      }
    } catch {}
  }

  private async fetchRouteAlternatives(): Promise<void> {
    try {
      const url = `${environment.apiUrl}/driver/route-alternatives?originLat=${this.originLat}&originLng=${this.originLng}&destLat=${this.destLat}&destLng=${this.destLng}&origin=${encodeURIComponent(this.originAddress)}&destination=${encodeURIComponent(this.destinationAddress)}`;
      const res: any = await this.http.get(url).toPromise();
      if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
        this.routeAlternatives.set(res.data);
        // If a route was already selected by label, re-select it; otherwise select the recommended one
        const currentLabel = this.selectedViaRoute()?.label;
        const matching = res.data.find((a: any) => a.label === currentLabel) || res.data[0];
        this.selectedViaRoute.set(matching);
        this.updateMapLayers();
      }
    } catch (err) {
      console.warn('Failed to fetch route alternatives', err);
    }
  }

  private async loadCorridor(): Promise<void> {
    try {
      const res: any = await this.http.get(`${environment.apiUrl}/driver/corridor`).toPromise();
      if (res?.data) {
        const d = res.data;
        if (d.origin) this.originAddress = d.origin;
        if (d.destination) this.destinationAddress = d.destination;
        if (d.originLat) this.originLat = d.originLat;
        if (d.originLng) this.originLng = d.originLng;
        if (d.destLat) this.destLat = d.destLat;
        if (d.destLng) this.destLng = d.destLng;
        if (d.totalSeats) this.vehicleCapacity.set(d.totalSeats);
        if (d.availableSeats || d.seats) this.seats.set(d.availableSeats || d.seats);
        if (d.genderFilter) this.genderFilter.set(d.genderFilter);
        if (typeof d.isOnline === 'boolean') this.isOnline.set(d.isOnline);

        if (d.selectedViaRouteLabel) {
          this.selectedViaRoute.set({
            id: 'saved-corridor',
            label: d.selectedViaRouteLabel,
            landmark: d.selectedViaRouteLabel,
            description: 'Driver saved active corridor',
            distanceKm: 11.2,
            durationMinutes: 18,
            polyline: d.routePolyline ? JSON.parse(d.routePolyline) : [[this.originLat, this.originLng], [this.destLat, this.destLng]]
          });
        }

        if (Array.isArray(d.bookedRiders) && d.bookedRiders.length > 0) {
          this.bookedPassengers.set(d.bookedRiders.map((r: any) => ({
            passengerId: r.passengerId || 'p',
            name: r.name || 'Passenger',
            gender: r.gender || 'Passenger',
            seatsBooked: r.seatsBooked || 1,
            pickup: r.pickup || 'Pickup',
            dropoff: r.dropoff || 'Dropoff',
            paymentMethod: r.paymentMethod || 'Cash',
            fare: r.fare || 180
          })));
        }
      }
    } catch {}
  }

  private async saveCorridor(): Promise<void> {
    this.saving.set(true);
    const selected = this.selectedViaRoute();
    const body = {
      originAddress: this.originAddress,
      destinationAddress: this.destinationAddress,
      originLat: this.originLat,
      originLng: this.originLng,
      destLat: this.destLat,
      destLng: this.destLng,
      selectedViaRouteLabel: selected?.label || '',
      routePolyline: JSON.stringify(selected?.polyline || [[this.originLat, this.originLng], [this.destLat, this.destLng]]),
      totalSeats: this.vehicleCapacity(),
      availableSeats: this.seats(),
      isOnline: this.isOnline(),
      genderFilter: this.genderFilter()
    };
    try {
      await this.http.post(`${environment.apiUrl}/driver/corridor`, body).toPromise();
      this.updateMapLayers();
    } catch (err) {
      console.warn('Save corridor failed', err);
    } finally {
      this.saving.set(false);
    }
  }

  private startGpsStreaming(): void {
    if (this.stopGpsWatch) {
      this.stopGpsWatch();
      this.stopGpsWatch = null;
    }
    if (!this.isOnline()) return;

    this.stopGpsWatch = this.geo.watchPosition(
      (pos) => {
        if (!this.isOnline()) return;
        const curLat = pos.latitude;
        const curLng = pos.longitude;
        const speedKmh = pos.speed != null && pos.speed >= 0 ? Math.round(pos.speed * 3.6) : 0;
        const heading = pos.heading ?? 0;

        void this.signalR.streamDriverLocation(
          curLat,
          curLng,
          heading,
          speedKmh,
          this.originAddress,
          this.destinationAddress,
          pos.accuracy,
          pos.timestamp
        );

        if (this.carMarker) {
          this.carMarker.setLatLng([curLat, curLng]);
        }
      },
      () => {
        // Do not fabricate or jitter coordinates on permission denial or GPS error
      }
    );
  }

  private initMap(): void {
    if (!this.mapElement || typeof L === 'undefined') return;

    this.map = L.map(this.mapElement.nativeElement, {
      zoomControl: false,
      attributionControl: false
    }).setView([this.originLat, this.originLng], 13);

    L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20
    }).addTo(this.map);

    this.updateMapLayers();
  }

  private updateMapLayers(): void {
    if (!this.map || typeof L === 'undefined') return;

    // Clear previous polyline layers
    this.alternativePolylines.forEach(pl => this.map.removeLayer(pl));
    this.alternativePolylines = [];
    if (this.originMarker) this.map.removeLayer(this.originMarker);
    if (this.destMarker) this.map.removeLayer(this.destMarker);
    if (this.carMarker) this.map.removeLayer(this.carMarker);

    const alts = this.routeAlternatives();
    const selected = this.selectedViaRoute();

    // Render Alternative Polylines on Leaflet Map (CHANGE 1A)
    // Selected route solid green #12b76a, alternatives dashed muted slate #64748b
    alts.forEach(alt => {
      const isSelected = selected?.id === alt.id;
      const polylineLayer = L.polyline(alt.polyline, {
        color: isSelected ? '#12b76a' : '#64748b',
        weight: isSelected ? 5 : 4,
        opacity: isSelected ? 0.95 : 0.6,
        dashArray: isSelected ? null : '6, 8',
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(this.map);

      // Clicking an alternative on the map selects it!
      polylineLayer.on('click', () => {
        this.selectViaRoute(alt);
      });

      this.alternativePolylines.push(polylineLayer);
    });

    // Fallback if no alternatives loaded yet
    if (alts.length === 0) {
      const defaultLine = L.polyline(
        [[this.originLat, this.originLng], [this.destLat, this.destLng]],
        { color: '#12b76a', weight: 5, opacity: 0.85 }
      ).addTo(this.map);
      this.alternativePolylines.push(defaultLine);
    }

    // Origin Marker (Pin Dot)
    const originIcon = L.divIcon({
      html: `<div style="background:#12b76a; width:16px; height:16px; border-radius:50%; border:3px solid #fff; box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>`,
      className: 'driver-origin-icon',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    this.originMarker = L.marker([this.originLat, this.originLng], { icon: originIcon }).addTo(this.map);

    // Destination Marker
    const destIcon = L.divIcon({
      html: `
        <div style="background:#ef4444; color:#fff; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; box-shadow:0 3px 8px rgba(239,68,68,0.45); border:2px solid #fff;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>
        </div>
      `,
      className: 'driver-dest-icon',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    this.destMarker = L.marker([this.destLat, this.destLng], { icon: destIcon }).addTo(this.map);

    // Driver Vehicle GPS Marker
    const carIcon = L.divIcon({
      html: `
        <div style="background:#12b76a; color:#fff; width:34px; height:34px; border-radius:50%; display:flex; align-items:center; justify-content:center; box-shadow:0 3px 10px rgba(18,183,106,0.45); border:2px solid #fff;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>
        </div>
      `,
      className: 'driver-car-icon',
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });
    this.carMarker = L.marker([this.originLat, this.originLng], { icon: carIcon }).addTo(this.map);

    // Fit bounds smoothly to show the route
    if (selected && selected.polyline.length > 0) {
      this.map.fitBounds(L.latLngBounds(selected.polyline), { padding: [50, 50] });
    }
  }
}
