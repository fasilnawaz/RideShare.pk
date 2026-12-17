import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { Subscription } from 'rxjs';

declare const L: any;

export interface DriverMatchingRequest {
  requestId: string;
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
  canAccept: boolean;
  disabledReason?: string;
}

export interface ActiveDriverTrip {
  id: string;
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehicleInfo: string;
  sourceAddress: string;
  sourceLatitude: number;
  sourceLongitude: number;
  destinationAddress: string;
  destinationLatitude: number;
  destinationLongitude: number;
  viaRoads: string[];
  routeGeometry: string;
  distanceKm: number;
  durationMin: number;
  departureTime: string;
  recurringDays?: string;
  totalSeats: number;
  availableSeats: number;
  bookedSeats: number;
  passengerGenderPreference: string;
  status: 'Draft' | 'Active' | 'InProgress' | 'Completed' | 'Cancelled';
  lastKnownLatitude?: number;
  lastKnownLongitude?: number;
  matchingRequests: DriverMatchingRequest[];
}

@Component({
  selector: 'app-driver-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, RsIconComponent],
  template: `
    <div class="driver-dash-page">
      <!-- Welcome Hero Banner -->
      <div class="dash-hero glass">
        <div class="dh-profile">
          <div class="dh-avatar">
            <span>{{ initials() }}</span>
          </div>
          <div class="dh-meta">
            <div class="role-badge">
              <span class="live-dot" [class.online]="isOnline()"></span>
              <span>Driver Workspace</span>
            </div>
            <h1 class="dh-name">{{ driverName() }}</h1>
            <p class="dh-sub">{{ vehicleInfo() }} · Rating ★ {{ rating() }}</p>
          </div>
        </div>

        <div class="dh-actions">
          <button
            type="button"
            class="dash-online-btn"
            [class.online]="isOnline()"
            (click)="toggleOnline()"
          >
            <span class="status-indicator"></span>
            <span>{{ isOnline() ? 'Go Offline' : 'Go Online' }}</span>
          </button>
        </div>
      </div>

      <!-- PART 1: ACTIVE TRIP OR PLAN TRIP PROMPT (NO MAP BY DEFAULT) -->
      @if (loadingTrip()) {
        <div class="trip-loading-card glass">
          <span class="spinner-inline green"></span>
          <span>Loading trip status…</span>
        </div>
      } @else if (!activeTrip()) {
        <!-- NO ACTIVE TRIP: PROMINENT CARD TO PLAN TRIP -->
        <div class="plan-trip-card glass">
          <div class="ptc-content">
            <div class="ptc-icon-badge">
              <app-rs-icon name="route" [size]="28" color="#12b76a"></app-rs-icon>
            </div>
            <div class="ptc-text">
              <span class="ptc-tag">NO ACTIVE TRIP</span>
              <h2 class="ptc-title">Plan a trip</h2>
              <p class="ptc-desc">
                Set your start, destination, and road to get matched with passengers along your way.
              </p>
            </div>
          </div>
          <div class="ptc-action">
            <a routerLink="/app/driver/trip/new" class="pill-btn primary lg">
              <app-rs-icon name="plus" [size]="18" color="#fff"></app-rs-icon>
              <span>Start planning</span>
            </a>
          </div>
        </div>
      } @else {
        <!-- ACTIVE TRIP EXISTS: SUMMARY + SEAT INDICATOR + MATCHING REQUESTS -->
        <div class="active-trip-card glass">
          <div class="atc-header">
            <div class="atc-status-row">
              <span
                class="trip-status-pill"
                [class.in-progress]="activeTrip()?.status === 'InProgress'"
              >
                <span class="live-pulse"></span>
                <span>{{ activeTrip()?.status === 'InProgress' ? 'Trip in progress' : 'Active declared trip' }}</span>
              </span>

              @if (activeTrip()?.viaRoads && activeTrip()?.viaRoads!.length > 0) {
                <span class="via-corridor-badge">
                  via {{ activeTrip()?.viaRoads!.join(', ') }}
                </span>
              }
            </div>

            <!-- On-demand Map Toggle & Trip Progression -->
            <div class="atc-actions-row">
              <button type="button" class="pill-btn secondary sm" (click)="toggleTripMap()">
                <app-rs-icon name="map" [size]="14" color="#374151"></app-rs-icon>
                <span>{{ showTripMap() ? 'Hide map' : 'View on map' }}</span>
              </button>

              @if (activeTrip()?.status === 'Active') {
                <button type="button" class="pill-btn primary sm" (click)="startTrip()">
                  <app-rs-icon name="play" [size]="14" color="#fff"></app-rs-icon>
                  <span>Start Trip</span>
                </button>
              } @else if (activeTrip()?.status === 'InProgress') {
                <a routerLink="/driver/active-ride" class="pill-btn primary sm">
                  <app-rs-icon name="navigation" [size]="14" color="#fff"></app-rs-icon>
                  <span>View Trip</span>
                </a>
                <button type="button" class="pill-btn secondary sm" (click)="endTrip()">
                  <span>End Trip</span>
                </button>
              }

              <button type="button" class="pill-btn text-danger sm" (click)="cancelTrip()">
                <span>Cancel Trip</span>
              </button>
            </div>
          </div>

          <!-- Trip Route Points -->
          <div class="atc-route-strip">
            <div class="atc-point">
              <span class="pin start"></span>
              <div>
                <small>Origin</small>
                <strong>{{ activeTrip()?.sourceAddress }}</strong>
              </div>
            </div>
            <div class="atc-divider"></div>
            <div class="atc-point">
              <span class="pin end"></span>
              <div>
                <small>Destination</small>
                <strong>{{ activeTrip()?.destinationAddress }}</strong>
              </div>
            </div>
            <div class="atc-meta-block">
              <span class="atc-meta-item">
                <app-rs-icon name="clock" [size]="14" color="#64748b"></app-rs-icon>
                <span>{{ formatDepartureTime(activeTrip()?.departureTime) }}</span>
              </span>
              <span class="atc-meta-item">
                <app-rs-icon name="navigation" [size]="14" color="#64748b"></app-rs-icon>
                <span>{{ activeTrip()?.distanceKm }} km (approx {{ activeTrip()?.durationMin }} mins)</span>
              </span>
            </div>
          </div>

          <!-- PART 4: REAL-TIME SEAT INDICATOR -->
          <div class="seat-indicator-bar glass">
            <div class="sib-left">
              <span class="sib-label">VEHICLE SEAT OCCUPANCY</span>
              <div class="seat-icons-row">
                @for (seat of seatArray(); track $index) {
                  <span
                    class="seat-icon-bubble"
                    [class.booked]="seat.isBooked"
                    [class.open]="!seat.isBooked"
                    [title]="seat.isBooked ? 'Booked seat' : 'Open seat'"
                  >
                    <app-rs-icon [name]="seat.isBooked ? 'user' : 'circle'" [size]="15" [color]="seat.isBooked ? '#fff' : '#12b76a'"></app-rs-icon>
                  </span>
                }
              </div>
              <strong class="sib-summary">
                {{ activeTrip()?.bookedSeats }} of {{ activeTrip()?.totalSeats }} seats filled
                <span class="sib-open">({{ activeTrip()?.availableSeats }} {{ activeTrip()?.availableSeats === 1 ? 'seat' : 'seats' }} open)</span>
              </strong>
            </div>

            @if (activeTrip()?.availableSeats === 0) {
              <div class="full-seats-badge">
                <app-rs-icon name="alert-circle" [size]="14" color="#92400e"></app-rs-icon>
                <span>Car full · All seats booked</span>
              </div>
            }
          </div>

          <!-- When seats full: Prominent Banner (Part 4) -->
          @if (activeTrip()?.availableSeats === 0) {
            <div class="seats-full-alert glass">
              <app-rs-icon name="alert-triangle" [size]="18" color="#b45309"></app-rs-icon>
              <div>
                <strong>Your seats are full</strong>
                <p>No more passengers can be accepted for this trip. You can still view matching requests in the queue.</p>
              </div>
            </div>
          }

          <!-- Lazy Loaded On-Demand Map -->
          @if (showTripMap()) {
            <div class="trip-map-wrapper glass">
              <div id="active-trip-map" class="active-leaflet-map"></div>
            </div>
          }

          <!-- RIDE REQUESTS SUMMARY (Full list lives in /driver/requests) -->
          <div class="requests-summary-card glass">
            <div class="rsc-left">
              <div class="rsc-icon">
                <app-rs-icon name="users" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <div>
                <strong class="rsc-title">
                  {{ activeTrip()?.matchingRequests?.length || 0 }} New Requests
                </strong>
                <p class="rsc-sub">Eligible passenger requests along your route</p>
              </div>
            </div>
            <a routerLink="/driver/requests" class="pill-btn primary sm">
              <span>View Requests</span>
            </a>
          </div>
        </div>
      }

      <!-- Today's Overview -->
      <div class="kpi-grid">
        <div class="kpi-card glass">
          <span class="kpi-label">TODAY'S RIDES</span>
          <strong class="kpi-value">{{ todayRides() }}</strong>
          <span class="kpi-meta">{{ activeTrip()?.bookedSeats || 0 }} active passengers</span>
        </div>

        <div class="kpi-card glass">
          <span class="kpi-label">TODAY'S EARNINGS</span>
          <strong class="kpi-value text-green">PKR {{ todayEarned() }}</strong>
          <span class="kpi-meta">Total: PKR {{ totalEarned() }}</span>
        </div>

        <div class="kpi-card glass">
          <span class="kpi-label">COMPLETED RIDES</span>
          <strong class="kpi-value">{{ totalCompleted() }}</strong>
          <span class="kpi-meta">Verified journeys</span>
        </div>

        <div class="kpi-card glass">
          <span class="kpi-label">{{ activeTrip() ? 'AVAILABLE SEATS' : 'DRIVER RATING' }}</span>
          @if (activeTrip()) {
            <strong class="kpi-value text-green">{{ activeTrip()?.availableSeats }} / {{ activeTrip()?.totalSeats }}</strong>
            <span class="kpi-meta">Open seats on trip</span>
          } @else {
            <strong class="kpi-value text-amber">★ {{ rating() }}</strong>
            <span class="kpi-meta">Passenger rating</span>
          }
        </div>
      </div>

      <!-- Quick Actions -->
      <div class="shortcuts-card glass">
        <h2 class="sc-title">Quick Actions</h2>
        <div class="shortcuts-list">
          <a routerLink="/app/routes" class="sc-item">
            <span class="sc-icon"><app-rs-icon name="route" [size]="18" color="#0284c7"></app-rs-icon></span>
            <div class="sc-info">
              <strong>Manage Routes</strong>
              <span>Daily routes and schedules</span>
            </div>
          </a>

          <a routerLink="/driver/requests" class="sc-item">
            <span class="sc-icon"><app-rs-icon name="users" [size]="18" color="#059669"></app-rs-icon></span>
            <div class="sc-info">
              <strong>View Requests</strong>
              <span>Incoming passenger requests</span>
            </div>
          </a>

          <a routerLink="/driver/rides" class="sc-item">
            <span class="sc-icon"><app-rs-icon name="car" [size]="18" color="#d97706"></app-rs-icon></span>
            <div class="sc-info">
              <strong>My Rides</strong>
              <span>Active and completed rides</span>
            </div>
          </a>

          <a routerLink="/driver/wallet" class="sc-item">
            <span class="sc-icon"><app-rs-icon name="wallet" [size]="18" color="#7c3aed"></app-rs-icon></span>
            <div class="sc-info">
              <strong>Open Wallet</strong>
              <span>Earnings and balance</span>
            </div>
          </a>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .driver-dash-page {
      max-width: 1100px;
      margin: 0 auto;
      padding: 1.25rem 1rem 3.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .glass {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(226, 232, 240, 0.85);
      border-radius: 20px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
    }

    .dash-hero {
      padding: 1.75rem 2rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1.25rem;
    }

    .dh-profile {
      display: flex;
      align-items: center;
      gap: 1.25rem;
    }

    .dh-avatar {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: #12b76a;
      color: #fff;
      font-size: 1.4rem;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.35);
    }

    .dh-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .role-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 800;
      color: #059669;
      background: #ecfdf5;
      padding: 3px 9px;
      border-radius: 999px;
      width: fit-content;
    }

    .live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #94a3b8;
    }
    .live-dot.online {
      background: #12b76a;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.3);
    }

    .dh-name {
      margin: 0;
      font-size: 1.65rem;
      font-weight: 900;
      color: #0f172a;
    }

    .dh-sub {
      margin: 0;
      font-size: 0.9rem;
      color: #64748b;
    }

    .dash-online-btn {
      min-height: 44px;
      padding: 0 1.5rem;
      border-radius: 999px;
      font-size: 0.92rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #475569;
      transition: all 0.2s;
    }
    .dash-online-btn.online {
      background: #12b76a;
      color: #fff;
      border-color: #12b76a;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.3);
    }
    .status-indicator {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }

    /* Plan Trip Card (When no active trip) */
    .plan-trip-card {
      padding: 2rem 2.25rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1.5rem;
      border-left: 5px solid #12b76a;
    }

    .ptc-content {
      display: flex;
      align-items: flex-start;
      gap: 1.5rem;
      max-width: 680px;
    }

    .ptc-icon-badge {
      width: 56px;
      height: 56px;
      border-radius: 16px;
      background: rgba(18, 183, 106, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .ptc-tag {
      font-size: 0.72rem;
      font-weight: 800;
      color: #059669;
      letter-spacing: 0.05em;
    }

    .ptc-title {
      margin: 4px 0 6px;
      font-size: 1.45rem;
      font-weight: 800;
      color: #0f172a;
    }

    .ptc-desc {
      margin: 0;
      font-size: 0.92rem;
      color: #64748b;
      line-height: 1.5;
    }

    /* Active Trip Card */
    .active-trip-card {
      padding: 1.75rem 2rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .atc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
    }

    .atc-status-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .trip-status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 999px;
      background: rgba(18, 183, 106, 0.12);
      color: #065f46;
      font-size: 0.8rem;
      font-weight: 800;
    }

    .trip-status-pill.in-progress {
      background: rgba(2, 132, 199, 0.12);
      color: #0369a1;
    }

    .live-pulse {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
    }

    .via-corridor-badge {
      font-size: 0.8rem;
      font-weight: 700;
      color: #065f46;
      background: #f0fdf4;
      padding: 4px 10px;
      border-radius: 8px;
      border: 1px solid #bbf7d0;
    }

    .atc-actions-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .atc-route-strip {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 1.25rem;
      padding: 1.25rem 1.5rem;
      background: #f8fafc;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
    }

    .atc-point {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 220px;
    }

    .atc-point small {
      display: block;
      font-size: 0.7rem;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
    }

    .atc-point strong {
      display: block;
      font-size: 0.95rem;
      color: #0f172a;
    }

    .pin {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .pin.start { background: #12b76a; }
    .pin.end { background: #0284c7; }

    .atc-divider {
      width: 1px;
      height: 36px;
      background: #cbd5e1;
    }

    .atc-meta-block {
      margin-left: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .atc-meta-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
      color: #64748b;
      font-weight: 600;
    }

    /* PART 4: Real-time Seat Indicator Bar */
    .seat-indicator-bar {
      padding: 1rem 1.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
      background: #f0fdf4;
      border-color: #bbf7d0;
    }

    .sib-left {
      display: flex;
      align-items: center;
      gap: 1.25rem;
      flex-wrap: wrap;
    }

    .sib-label {
      font-size: 0.72rem;
      font-weight: 800;
      color: #065f46;
      letter-spacing: 0.05em;
    }

    .seat-icons-row {
      display: flex;
      gap: 6px;
    }

    .seat-icon-bubble {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
    }

    .seat-icon-bubble.open {
      border: 1.5px solid #12b76a;
      background: #ffffff;
    }

    .seat-icon-bubble.booked {
      background: #12b76a;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.35);
    }

    .sib-summary {
      font-size: 0.95rem;
      color: #0f172a;
    }

    .sib-open {
      color: #047857;
      font-weight: 600;
      font-size: 0.85rem;
    }

    .full-seats-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      background: #fef3c7;
      border: 1px solid #fde68a;
      color: #92400e;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 800;
    }

    .seats-full-alert {
      padding: 1rem 1.25rem;
      background: #fffbeb;
      border: 1px solid #fcd34d;
      border-radius: 14px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
      color: #92400e;
    }

    .seats-full-alert strong {
      display: block;
      font-size: 0.92rem;
    }

    .seats-full-alert p {
      margin: 2px 0 0;
      font-size: 0.82rem;
      color: #78350f;
    }

    .trip-map-wrapper {
      height: 280px;
      border-radius: 16px;
      overflow: hidden;
      border: 1px solid #cbd5e1;
    }

    .active-leaflet-map {
      width: 100%;
      height: 100%;
    }

    /* PART 3: Matching Requests */
    .matching-requests-section {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      margin-top: 0.5rem;
    }

    .mrs-header {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .mrs-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .mrs-title-row h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }

    .count-badge {
      font-size: 0.75rem;
      font-weight: 800;
      color: #12b76a;
      background: rgba(18, 183, 106, 0.12);
      padding: 2px 8px;
      border-radius: 999px;
    }

    .mrs-sub {
      font-size: 0.78rem;
      color: #64748b;
    }

    .empty-requests-card {
      padding: 2rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }

    .empty-requests-card h4 {
      margin: 0;
      font-size: 1rem;
      color: #334155;
    }

    .empty-requests-card p {
      margin: 0;
      font-size: 0.85rem;
      color: #64748b;
      max-width: 440px;
    }

    .requests-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
    }

    @media (max-width: 768px) {
      .requests-grid {
        grid-template-columns: 1fr;
      }
    }

    .request-card {
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      transition: all 0.2s ease;
    }

    .request-card.disabled-card {
      opacity: 0.75;
      background: #fafafa;
    }

    .rc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }

    .rc-passenger {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .rc-avatar {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: #0284c7;
      color: #fff;
      font-size: 0.95rem;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .rc-pinfo strong {
      display: block;
      font-size: 0.95rem;
      color: #0f172a;
    }

    .rc-gender {
      font-size: 0.75rem;
      color: #64748b;
    }

    .rc-fare {
      text-align: right;
    }

    .fare-val {
      display: block;
      font-size: 1.1rem;
      font-weight: 900;
      color: #047857;
    }

    .fee-val {
      display: block;
      font-size: 0.72rem;
      color: #64748b;
    }

    .rc-route {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
      background: #f8fafc;
      border-radius: 8px;
    }

    .rc-point {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
    }

    .dot-g { color: #12b76a; font-size: 0.7rem; }
    .dot-b { color: #0284c7; font-size: 0.7rem; }

    .rc-addr {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #334155;
    }

    .rc-meta-strip {
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      color: #64748b;
    }

    .rc-meta-strip span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .inline-accept-error {
      padding: 6px 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 8px;
      color: #b91c1c;
      font-size: 0.75rem;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .rc-actions {
      display: flex;
      gap: 8px;
      margin-top: 4px;
    }

    .accept-btn {
      flex: 1;
    }

    .decline-btn {
      width: 90px;
    }

    /* Common Buttons */
    .pill-btn {
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      border: none;
      font-size: 0.88rem;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-decoration: none;
      transition: all 0.15s ease;
    }

    .pill-btn.primary {
      background: linear-gradient(180deg, #34d399, #12b76a);
      color: #fff;
      box-shadow: 0 3px 10px rgba(18, 183, 106, 0.3);
    }

    .pill-btn.primary:disabled {
      opacity: 0.55;
      cursor: not-allowed;
      box-shadow: none;
    }

    .pill-btn.secondary {
      background: #f1f5f9;
      color: #334155;
    }

    .pill-btn.lg {
      min-height: 48px;
      padding: 0 1.75rem;
      font-size: 0.95rem;
    }

    .pill-btn.sm {
      min-height: 38px;
      padding: 0 1rem;
      font-size: 0.82rem;
    }

    .pill-btn.text-danger {
      background: transparent;
      color: #dc2626;
    }

    .spinner-inline {
      width: 16px;
      height: 16px;
      border: 2px solid rgba(18, 183, 106, 0.3);
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }

    .spinner-inline.white {
      border-color: rgba(255, 255, 255, 0.3);
      border-top-color: #fff;
    }

    @keyframes spin { to { transform: rotate(360deg); } }

    .trip-loading-card {
      padding: 2.5rem;
      text-align: center;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      font-size: 0.92rem;
      color: #64748b;
    }

    /* KPI Grid & Shortcuts */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 1rem;
    }
    .requests-summary-card {
      padding: 1rem 1.25rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
    }
    .rsc-left { display: flex; align-items: center; gap: 12px; }
    .rsc-icon {
      width: 40px; height: 40px; border-radius: 10px;
      background: #ecfdf3; display: flex; align-items: center; justify-content: center;
    }
    .rsc-title { display: block; font-size: 0.98rem; font-weight: 800; color: #0f172a; }
    .rsc-sub { margin: 2px 0 0; font-size: 0.8rem; color: #64748b; }
    @media (max-width: 900px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
    @media (max-width: 500px) { .kpi-grid { grid-template-columns: 1fr; } }

    .kpi-card {
      padding: 1.25rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .kpi-label { font-size: 10px; font-weight: 800; color: #64748b; letter-spacing: 0.05em; }
    .kpi-value { font-size: 1.65rem; font-weight: 900; color: #0f172a; }
    .kpi-value.text-green { color: #12b76a; }
    .kpi-value.text-amber { color: #f59e0b; }
    .kpi-meta { font-size: 0.82rem; color: #64748b; }

    .shortcuts-card {
      padding: 1.5rem 1.75rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .sc-title { margin: 0; font-size: 1.2rem; font-weight: 800; color: #0f172a; }

    .shortcuts-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 768px) { .shortcuts-list { grid-template-columns: 1fr; } }

    .sc-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0.85rem 1rem;
      background: #f8fafc;
      border-radius: 12px;
      text-decoration: none;
      border: 1px solid #e2e8f0;
      transition: all 0.15s;
    }
    .sc-item:hover { background: #f1f5f9; border-color: #cbd5e1; }

    .sc-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
      flex-shrink: 0;
    }

    .sc-info { display: flex; flex-direction: column; }
    .sc-info strong { font-size: 0.92rem; color: #0f172a; }
    .sc-info span { font-size: 0.8rem; color: #64748b; }
  `]
})
export class DriverDashboardComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private signalR = inject(SignalRService);
  private api = environment.apiUrl;
  private subs: Subscription[] = [];

  driverName = signal<string>('Driver');
  vehicleInfo = signal<string>('Suzuki Alto (4 Seats)');
  rating = signal<number>(5.0);
  isOnline = signal<boolean>(true);

  todayEarned = signal<number>(450);
  todayRides = signal<number>(2);
  totalEarned = signal<number>(1420);
  totalCompleted = signal<number>(37);

  loadingTrip = signal<boolean>(true);
  activeTrip = signal<ActiveDriverTrip | null>(null);
  showTripMap = signal<boolean>(false);
  private tripMapInstance: any = null;

  acceptingId = signal<string | null>(null);
  acceptError = signal<{ requestId: string; message: string } | null>(null);

  ngOnInit(): void {
    void this.fetchDriverStats();
    void this.fetchActiveTrip();
    void this.signalR.connect();

    this.setupSignalRListeners();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    if (this.tripMapInstance) {
      this.tripMapInstance.remove();
      this.tripMapInstance = null;
    }
  }

  initials(): string {
    const n = this.driverName();
    const parts = n.split(' ');
    return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : 'DR';
  }

  seatArray(): { isBooked: boolean }[] {
    const trip = this.activeTrip();
    if (!trip) return [];
    const total = trip.totalSeats || 4;
    const booked = trip.bookedSeats || 0;
    const list: { isBooked: boolean }[] = [];
    for (let i = 0; i < total; i++) {
      list.push({ isBooked: i < booked });
    }
    return list;
  }

  formatDepartureTime(timeString?: string): string {
    if (!timeString) return 'Now';
    try {
      const d = new Date(timeString);
      return d.toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit' });
    } catch {
      return timeString;
    }
  }

  async toggleOnline(): Promise<void> {
    const next = !this.isOnline();
    this.isOnline.set(next);
    try {
      await this.http.post(`${this.api}/driver/toggle-online`, { isAvailable: next }).toPromise();
    } catch { }
  }

  private async fetchDriverStats(): Promise<void> {
    try {
      const res: any = await this.http.get(`${this.api}/driver/stats`).toPromise();
      if (res?.data) {
        const d = res.data;
        if (d.todayEarned !== undefined) this.todayEarned.set(d.todayEarned);
        if (d.todayRides !== undefined) this.todayRides.set(d.todayRides);
        if (d.totalEarned !== undefined) this.totalEarned.set(d.totalEarned);
        if (d.totalCompletedRides !== undefined) this.totalCompleted.set(d.totalCompletedRides);
        if (d.rating) this.rating.set(d.rating);
        if (typeof d.isOnline === 'boolean') this.isOnline.set(d.isOnline);
        if (d.driverName) this.driverName.set(d.driverName);
        if (d.vehicleInfo) this.vehicleInfo.set(d.vehicleInfo);
      }
    } catch { }
  }

  fetchActiveTrip(): void {
    this.loadingTrip.set(true);
    this.http.get<any>(`${this.api}/driver/trips/active`).subscribe({
      next: (res) => {
        this.loadingTrip.set(false);
        const trip: ActiveDriverTrip = res?.data;
        this.activeTrip.set(trip || null);
        if (trip && this.showTripMap()) {
          setTimeout(() => this.renderTripMap(), 150);
        }
      },
      error: () => {
        this.loadingTrip.set(false);
        this.activeTrip.set(null);
      }
    });
  }

  startTrip(): void {
    const trip = this.activeTrip();
    if (!trip) return;
    this.http.put<any>(`${this.api}/driver/trips/${trip.id}/start`, {}).subscribe({
      next: () => {
        this.fetchActiveTrip();
      }
    });
  }

  endTrip(): void {
    const trip = this.activeTrip();
    if (!trip) return;
    this.http.put<any>(`${this.api}/driver/trips/${trip.id}/end`, {}).subscribe({
      next: () => {
        this.fetchActiveTrip();
      }
    });
  }

  cancelTrip(): void {
    const trip = this.activeTrip();
    if (!trip) return;
    if (!confirm('Cancel this trip?')) return;
    this.http.put<any>(`${this.api}/driver/trips/${trip.id}/cancel`, {}).subscribe({
      next: () => {
        this.fetchActiveTrip();
      }
    });
  }

  toggleTripMap(): void {
    const next = !this.showTripMap();
    this.showTripMap.set(next);
    if (next) {
      setTimeout(() => this.renderTripMap(), 150);
    }
  }

  renderTripMap(): void {
    if (typeof L === 'undefined') return;
    const container = document.getElementById('active-trip-map');
    if (!container) return;

    if (this.tripMapInstance) {
      this.tripMapInstance.remove();
      this.tripMapInstance = null;
    }

    const trip = this.activeTrip();
    if (!trip) return;

    this.tripMapInstance = L.map('active-trip-map', { zoomControl: false }).setView(
      [trip.sourceLatitude || 33.6844, trip.sourceLongitude || 73.0479], 12
    );

    L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
      attribution: '© Google Maps'
    }).addTo(this.tripMapInstance);

    if (trip.routeGeometry) {
      try {
        const coords = JSON.parse(trip.routeGeometry);
        if (Array.isArray(coords) && coords.length > 0) {
          const latLngs = coords.map((c: any) => [c[1], c[0]]);
          const polyline = L.polyline(latLngs, { color: '#12b76a', weight: 5, opacity: 0.9 }).addTo(this.tripMapInstance);
          this.tripMapInstance.fitBounds(polyline.getBounds(), { padding: [30, 30] });

          L.circleMarker(latLngs[0], { radius: 6, color: '#12b76a', fillColor: '#fff', fillOpacity: 1 }).addTo(this.tripMapInstance);
          L.circleMarker(latLngs[latLngs.length - 1], { radius: 6, color: '#0284c7', fillColor: '#0284c7', fillOpacity: 1 }).addTo(this.tripMapInstance);
        }
      } catch { }
    }
  }

  acceptRequest(req: DriverMatchingRequest): void {
    this.acceptingId.set(req.requestId);
    this.acceptError.set(null);

    this.http.post<any>(`${this.api}/ride-requests/${req.requestId}/accept`, {}).subscribe({
      next: () => {
        this.acceptingId.set(null);
        this.fetchActiveTrip();
      },
      error: (err) => {
        this.acceptingId.set(null);
        const code = err?.error?.code;
        const msg = err?.error?.message || 'Could not accept ride request.';
        if (code === 'WALLET_INSUFFICIENT') {
          this.router.navigate(['/driver/wallet']);
        } else {
          this.acceptError.set({ requestId: req.requestId, message: msg });
        }
      }
    });
  }

  declineRequest(req: DriverMatchingRequest): void {
    const trip = this.activeTrip();
    if (!trip) return;
    const updated = trip.matchingRequests.filter(r => r.requestId !== req.requestId);
    this.activeTrip.set({ ...trip, matchingRequests: updated });
    this.http.post(`${this.api}/ride-requests/${req.requestId}/decline`, {}).subscribe({
      error: () => { }
    });
  }

  private setupSignalRListeners(): void {
    // Listen for new matching requests, ride completions, cancellations, and wallet changes
    this.subs.push(
      this.signalR.userNotification$.subscribe((n: any) => {
        const type = n?.type || n?.Type;
        if (type === 'RideRequestReceived' || type === 'DriverTripDeclared' || type === 'RideRequestTaken') {
          this.fetchActiveTrip();
        }
      }),
      this.signalR.rideRequestReceived$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.passengerRequestReceived$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.rideRequestTaken$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.rideCompleted$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.rideHistoryUpdated$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.rideCancelled$.subscribe(() => this.fetchActiveTrip()),
      this.signalR.driverWalletUpdated$.subscribe(() => this.fetchActiveTrip())
    );
  }
}
