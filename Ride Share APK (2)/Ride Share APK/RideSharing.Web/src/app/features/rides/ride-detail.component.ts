import {
  Component,
  OnInit,
  AfterViewInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  inject,
  signal
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel
} from '@microsoft/signalr';

declare const L: any;

@Component({
  selector: 'app-ride-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink
  ],
  template: `
    <div class="rs-page">

      @if (loading()) {

        <p class="muted">Loading ride…</p>

      } @else if (!ride()) {

        <p class="err">
          {{ err() || 'Ride not found' }}
        </p>

        <a
          routerLink="/app/history"
          class="btn ghost">
          Back
        </a>

      } @else {

        <header class="head">

          <div>

            <div class="chips">

              <span class="chip">
                {{ prettyStatus(ride()!.status) }}
              </span>

              <span class="chip gold">
                PIN Protected
              </span>

              @if (realtimeConnected()) {

                <span class="chip live">
                  ● LIVE
                </span>

              }

            </div>

            <h1>
              {{ src() }} → {{ dst() }}
            </h1>

            <p class="sub">
              Ride #{{ shortId(ride()!.id) }}
            </p>

          </div>

          @if (pin()) {

            <div class="otp-box">

              <span>🔐 BOARDING CODE</span>

              <strong>
                {{ pin() }}
              </strong>

              <small>
                Show this code to your driver
              </small>

            </div>

          }

        </header>


        @if (realtimeMessage()) {

          <div class="realtime-alert">

            <span class="live-dot">
              ●
            </span>

            <div>

              <strong>
                {{ realtimeTitle() }}
              </strong>

              <p>
                {{ realtimeMessage() }}
              </p>

            </div>

            <button
              type="button"
              class="close-alert"
              (click)="clearRealtimeMessage()">

              ×

            </button>

          </div>

        }

        <!-- LIVE RIDE TRACKING MAP (CHANGE 4A, 4B, 4C) & COMPLETED STATIC MAP (CHANGE 6B) -->
        @if (isMapVisible()) {
          <section class="card map-panel">
            <div class="map-wrapper">
              <div #rideMapContainer class="ride-map-container"></div>
              <button type="button" class="route-toggle-btn" (click)="toggleFullRoute()">
                {{ showFullRoute ? 'Pickup only' : 'Full route' }}
              </button>
            </div>

            <!-- 4B: Live Info Bar -->
            <div class="map-info-bar">
              <div class="info-status-row">
                <span class="info-car-icon">🚗</span>
                <strong>{{ liveTrackingStatus() }}</strong>
              </div>
              <div class="info-metrics-row">
                <span>Distance: <strong>{{ liveDistanceKm() }} km</strong></span>
                <span class="dot-sep">|</span>
                <span>ETA: <strong>~{{ liveEtaMin() }} min</strong></span>
                <span class="dot-sep">|</span>
                <span class="route-name">Route: {{ src() }} → {{ dst() }}</span>
              </div>
            </div>
          </section>
        }

        <section class="progress card">

          <p class="label">
            TRIP PROGRESS
          </p>

          <div class="steps">

            @for (s of steps; track s.key) {

              <div
                class="step"
                [class.on]="stepIndex() >= s.i"
                [class.now]="stepIndex() === s.i">

                {{ s.i + 1 }}. {{ s.label }}

              </div>

            }

          </div>

        </section>


        <div class="grid">

          <section class="card">

            <h3>
              RIDE PARTNER
            </h3>

            <div class="person">

              <span class="av">
                {{ peerInitials() }}
              </span>

              <div>

                <strong>
                  {{ peerName() }}
                </strong>

                <p class="muted">
                  {{ peerPhone() }}
                </p>

              </div>

            </div>

          </section>


          <section class="card">

            <h3>
              VEHICLE &amp; FARE
            </h3>

            <div class="rows">

              <div>
                <span>Vehicle</span>
                <strong>
                  {{ vehicleLabel() }}
                </strong>
              </div>

              <div>
                <span>Agreed fare</span>
                <strong>
                  Rs. {{ fare() }}
                </strong>
              </div>

              <div>
                <span>Payment</span>
                <strong class="pay-method-badge" [class.online]="paymentLabel() === 'Online payment'">
                  <svg *ngIf="paymentLabel() !== 'Online payment'" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="6" width="20" height="12" rx="2"></rect>
                    <circle cx="12" cy="12" r="2"></circle>
                    <path d="M6 12h.01M18 12h.01"></path>
                  </svg>
                  <svg *ngIf="paymentLabel() === 'Online payment'" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                    <line x1="2" y1="10" x2="22" y2="10"></line>
                    <line x1="6" y1="15" x2="10" y2="15"></line>
                  </svg>
                  <span>{{ paymentLabel() === 'Online payment' ? 'Online payment · PKR ' + fare() : 'Cash · PKR ' + fare() }}</span>
                </strong>
              </div>

            </div>

          </section>

        </div>

        <!-- CHANGE 3B: POST-RIDE PAYMENT NOTIFICATION TO PASSENGER -->
        @if (rideStatus() === 'completed') {
          <section class="card payment-prompt-card">
            <div class="pay-prompt-header">
              <span class="prompt-badge">💳 Pay for your ride</span>
              <h2>Complete Ride Payment</h2>
            </div>

            <div class="prompt-summary-box">
              <div class="summary-line">
                <span class="s-label">Driver</span>
                <strong>{{ peerName() || 'Driver' }}</strong>
              </div>
              <div class="summary-line">
                <span class="s-label">Route</span>
                <strong>{{ src() }} → {{ dst() }}</strong>
              </div>
              <div class="summary-line">
                <span class="s-label">Distance</span>
                <strong>{{ ride()?.distanceKm || '7.4' }} km</strong>
              </div>
              <div class="summary-line fare-line">
                <span class="s-label">Agreed fare</span>
                <strong class="fare-num">PKR {{ fare() }}</strong>
              </div>
            </div>

            @if (paymentCompleted()) {
              <div class="paid-success-banner">
                ✓ {{ paidMessage() || 'Payment successful. Thank you for riding!' }}
              </div>
            } @else {
              <div class="prompt-action-area">
                <div class="pay-method-chips">
                  <button type="button" class="p-chip" [class.on]="promptMethod === 'Cash'" (click)="promptMethod = 'Cash'">💵 Cash</button>
                  <button type="button" class="p-chip" [class.on]="promptMethod === 'MockWallet'" (click)="promptMethod = 'MockWallet'">💳 Digital Wallet</button>
                </div>

                @if (promptMethod === 'Cash') {
                  <div class="cash-instructions">
                    <div class="green-info-banner">
                      <p>✓ Pay PKR {{ fare() }} cash to your driver</p>
                      <small>Your driver will confirm receipt on their screen</small>
                    </div>
                    <button type="button" class="btn primary full-w mt-2" (click)="submitPayment('Cash')" [disabled]="payingBusy()">
                      {{ payingBusy() ? 'Submitting…' : 'Paid cash' }}
                    </button>
                  </div>
                } @else {
                  <div class="wallet-instructions">
                    <p class="wallet-hint">PKR {{ fare() }} will be deducted from your wallet</p>
                    <small class="muted">Current balance: PKR {{ userWalletBalance() }}</small>
                    <button type="button" class="btn primary full-w mt-2" (click)="submitPayment('MockWallet')" [disabled]="payingBusy()">
                      {{ payingBusy() ? 'Processing…' : 'Pay with wallet' }}
                    </button>
                  </div>
                }
              </div>
            }
          </section>

          <!-- Rating Widget (CHANGE 6B) -->
          <section class="card rating-card">
            <h3>Rate your ride</h3>
            @if (ratingSubmitted()) {
              <div class="rated-box">
                You gave ★★★★☆ — Thank you for rating!
              </div>
            } @else {
              <div class="star-rating-row">
                @for (star of [1,2,3,4,5]; track star) {
                  <button type="button" class="star-btn" [class.filled]="rateStars >= star" (click)="rateStars = star">★</button>
                }
              </div>
              <textarea class="inp mt-2" [(ngModel)]="rateReview" rows="2" placeholder="Write an optional review…"></textarea>
              <button type="button" class="btn primary btn-sm mt-2" (click)="submitRating()" [disabled]="ratingBusy()">
                {{ ratingBusy() ? 'Submitting…' : 'Submit Rating' }}
              </button>
            }
          </section>
        }

        <section class="card actions-card">

          <h3>
            Actions
          </h3>

          @if (err()) {

            <p class="err">
              {{ err() }}
            </p>

          }

          @if (msg()) {

            <p class="ok">
              {{ msg() }}
            </p>

          }


          <div class="btns">

            <a
              class="btn ghost"
              [routerLink]="['/app/chat']"
              [queryParams]="{ rideId: ride()!.id }">

              Commuter Chat

            </a>

            <a
              class="btn danger"
              [routerLink]="['/app/safety']"
              [queryParams]="{ rideId: ride()!.id }">
              Trigger SOS
            </a>

          </div>


          @if (!isDriver() && (pin() || rideStatus() === 'driverarrived')) {
            <div class="passenger-boarding-card">
              <span class="boarding-badge">🔐 Your Boarding Code</span>
              <strong class="boarding-code">{{ pin() || 'Generating...' }}</strong>
              <p class="boarding-hint">Show this code to your driver to begin your journey.</p>
            </div>
          }

          <div class="btns lifecycle">

            @if (can('confirm')) {

              <button
                type="button"
                class="btn primary"
                (click)="act('confirm')"
                [disabled]="busy()">

                Confirm ride

              </button>

            }


            @if (can('arriving')) {

              <button
                type="button"
                class="btn primary"
                (click)="act('arriving')"
                [disabled]="busy()">

                Driver arriving

              </button>

            }


            @if (can('arrived')) {

              <button
                type="button"
                class="btn primary"
                (click)="act('arrived')"
                [disabled]="busy()">

                Driver arrived

              </button>

            }


            @if (can('start')) {

              <div class="driver-otp-box">
                <span class="driver-otp-label">Enter passenger's 4-digit PIN</span>
                <div class="driver-otp-row">
                  <input
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    placeholder="4-digit OTP"
                    class="inp otp-inp"
                    [(ngModel)]="driverOtpInput" />
                  <button
                    type="button"
                    class="btn primary"
                    (click)="startWithOtp()"
                    [disabled]="busy() || !driverOtpInput.trim()">
                    Start ride
                  </button>
                </div>
              </div>

            }


            @if (can('complete')) {

              <button
                type="button"
                class="btn primary"
                (click)="act('complete')"
                [disabled]="busy()">

                Complete trip

              </button>

            }


            @if (can('cancel')) {

              <button
                type="button"
                class="btn ghost"
                (click)="act('cancel')"
                [disabled]="busy()">

                Cancel

              </button>

            }

          </div>

        </section>


        @if (isCompleted()) {

          <section class="card">

            <h3>
              Rate this ride
            </h3>

            <div class="rate">

              <select
                [(ngModel)]="rateStars"
                class="inp">

                <option [ngValue]="5">
                  5 stars
                </option>

                <option [ngValue]="4">
                  4 stars
                </option>

                <option [ngValue]="3">
                  3 stars
                </option>

                <option [ngValue]="2">
                  2 stars
                </option>

                <option [ngValue]="1">
                  1 star
                </option>

              </select>


              <input
                class="inp"
                [(ngModel)]="rateReview"
                placeholder="Optional review" />


              <button
                type="button"
                class="btn primary"
                (click)="submitRating()"
                [disabled]="busy()">

                Submit rating

              </button>

            </div>

          </section>

        }


        <a
          routerLink="/app/history"
          class="back">

          ← Back to History

        </a>

      }

    </div>
  `,

  styles: [`

    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1rem;
    }

    .chips {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
      margin-bottom: 0.35rem;
    }

    .chip {
      font-size: 0.72rem;
      font-weight: 800;
      padding: 0.25rem 0.65rem;
      border-radius: 999px;
      background: #e8f8f1;
      color: #0b7f58;
    }

    .chip.gold {
      background: #fff7cc;
      color: #a16207;
    }

    .chip.live {
      background: #dcfce7;
      color: #15803d;
    }

    h1 {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 800;
      max-width: 40rem;
    }

    .sub {
      margin: 0.25rem 0 0;
      color: #64748b;
      font-size: 0.88rem;
    }

    .otp-box {
      background: #fff8db;
      border: 1px solid #f5d76e;
      border-radius: 14px;
      padding: 0.75rem 1.1rem;
      text-align: center;
      min-width: 140px;
    }

    .otp-box span {
      display: block;
      font-size: 0.7rem;
      font-weight: 800;
      color: #92400e;
    }

    .otp-box strong {
      display: block;
      font-size: 1.6rem;
      letter-spacing: 0.12em;
      color: #92400e;
    }

    .otp-box small {
      display: block;
      font-size: 0.7rem;
      color: #a16207;
    }

    .card {
      background: #fff;
      border: 1px solid #b7ebc9;
      border-radius: 16px;
      padding: 1.1rem;
      margin-bottom: 0.85rem;
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.04);
    }

    .label {
      margin: 0 0 0.55rem;
      font-size: 0.72rem;
      font-weight: 800;
      color: #64748b;
      letter-spacing: 0.04em;
    }

    .steps {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .step {
      flex: 1;
      min-width: 120px;
      text-align: center;
      padding: 0.65rem 0.5rem;
      border-radius: 12px;
      background: #f1f5f9;
      color: #94a3b8;
      font-weight: 700;
      font-size: 0.8rem;
    }

    .step.on {
      background: #e8f8f1;
      color: #0b7f58;
    }

    .step.now {
      background: #f5c518;
      color: #1e293b;
    }

    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.85rem;
    }

    @media (max-width: 700px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }

    h3 {
      margin: 0 0 0.65rem;
      font-size: 0.75rem;
      font-weight: 800;
      color: #64748b;
      letter-spacing: 0.04em;
    }

    .person {
      display: flex;
      gap: 0.65rem;
      align-items: center;
    }

    .av {
      width: 44px;
      height: 44px;
      border-radius: 999px;
      background: #0d9f6e;
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 800;
    }

    .rows {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .rows > div {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.9rem;
    }

    .rows span {
      color: #64748b;
    }

    .btns {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-bottom: 0.55rem;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 42px;
      padding: 0.45rem 1rem;
      border-radius: 999px;
      font-weight: 800;
      font-size: 0.85rem;
      text-decoration: none;
      border: none;
      cursor: pointer;
    }

    .btn.primary {
      background: #0d9f6e;
      color: #fff;
    }

    .btn.ghost {
      background: #fff;
      border: 1px solid #e2e8f0;
      color: #0f172a;
    }

    .btn.danger {
      background: #e11d48;
      color: #fff;
    }

    .btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .rate {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }

    .passenger-boarding-card {
      background: #ecfdf5;
      border: 2px dashed #10b981;
      border-radius: 14px;
      padding: 1rem 1.25rem;
      margin-bottom: 1rem;
      text-align: center;
    }

    .boarding-badge {
      display: inline-block;
      font-size: 0.75rem;
      font-weight: 800;
      color: #047857;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.25rem;
    }

    .boarding-code {
      display: block;
      font-size: 2.25rem;
      font-weight: 900;
      letter-spacing: 0.35rem;
      color: #065f46;
      font-family: monospace;
      margin: 0.25rem 0;
    }

    .boarding-hint {
      margin: 0;
      font-size: 0.82rem;
      color: #047857;
    }

    .driver-otp-box {
      width: 100%;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 14px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .driver-otp-label {
      font-size: 0.78rem;
      font-weight: 800;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .driver-otp-row {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
    }

    .otp-inp {
      max-width: 150px;
      font-size: 1.15rem;
      font-weight: 800;
      letter-spacing: 0.15rem;
      text-align: center;
    }

    .inp {
      min-height: 42px;
      padding: 0.45rem 0.75rem;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      font-size: 0.9rem;
    }

    .back {
      display: inline-block;
      margin-top: 0.5rem;
      color: #0d9f6e;
      font-weight: 700;
    }

    .muted {
      color: #64748b;
    }

    .err {
      color: #e11d48;
    }

    .ok {
      color: #0d9f6e;
    }

    .realtime-alert {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      background: #ecfdf5;
      border: 1px solid #86efac;
      border-radius: 14px;
      padding: 0.85rem 1rem;
      margin-bottom: 0.85rem;
      animation: realtimeIn 0.25s ease-out;
    }

    .realtime-alert strong {
      color: #166534;
      font-size: 0.9rem;
    }

    .realtime-alert p {
      margin: 0.2rem 0 0;
      color: #166534;
      font-size: 0.82rem;
    }

    .live-dot {
      color: #16a34a;
      font-size: 0.9rem;
      line-height: 1.3;
    }

    .close-alert {
      margin-left: auto;
      border: none;
      background: transparent;
      cursor: pointer;
      font-size: 1.2rem;
      color: #166534;
    }

    /* MAP PANEL (CHANGE 4A, 4B) */
    .map-panel {
      padding: 0.75rem !important;
      overflow: hidden;
    }
    .map-wrapper {
      position: relative;
      width: 100%;
      height: 300px;
      border-radius: 12px;
      overflow: hidden;
    }
    @media (max-width: 600px) {
      .map-wrapper { height: 250px; }
    }
    .ride-map-container {
      width: 100%;
      height: 100%;
      background: #e2e8f0;
      border-radius: 12px;
    }
    .route-toggle-btn {
      position: absolute;
      top: 10px;
      right: 10px;
      z-index: 400;
      background: rgba(255,255,255,0.92);
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 0.35rem 0.85rem;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.15);
    }
    .map-info-bar {
      margin-top: 0.75rem;
      padding: 0.75rem 1rem;
      background: #f8fafc;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
    }
    .info-status-row {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.95rem;
      color: #0f172a;
      margin-bottom: 0.35rem;
    }
    .info-car-icon { font-size: 1.1rem; }
    .info-metrics-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.8rem;
      color: #475569;
      flex-wrap: wrap;
    }
    .dot-sep { color: #cbd5e1; }
    .route-name { font-weight: 600; color: #166534; }

    .pay-method-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 0.85rem;
      font-weight: 700;
      color: #027a48;
      background: #ecfdf5;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid #a7f3d0;
    }
    .pay-method-badge.online {
      color: #1d4ed8;
      background: #eff6ff;
      border-color: #bfdbfe;
    }

    /* PAYMENT PROMPT (CHANGE 3B) */
    .payment-prompt-card {
      background: #f0fdf4 !important;
      border-color: #86efac !important;
    }
    .pay-prompt-header h2 { margin: 0.3rem 0 0.8rem; font-size: 1.25rem; font-weight: 800; color: #065f46; }
    .prompt-badge {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 800;
      background: #dcfce7;
      color: #15803d;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
    }
    .prompt-summary-box {
      background: #ffffff;
      border: 1px solid #bbf7d0;
      border-radius: 14px;
      padding: 0.85rem 1rem;
      margin-bottom: 0.9rem;
    }
    .summary-line {
      display: flex;
      justify-content: space-between;
      padding: 0.35rem 0;
      font-size: 0.88rem;
      color: #334155;
    }
    .s-label { color: #64748b; font-weight: 600; }
    .fare-line {
      border-top: 1px dashed #bbf7d0;
      margin-top: 0.35rem;
      padding-top: 0.55rem;
    }
    .fare-num { font-size: 1.2rem; font-weight: 900; color: #047857; }
    .pay-method-chips {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.85rem;
    }
    .p-chip {
      flex: 1;
      padding: 0.55rem 0.75rem;
      border-radius: 999px;
      border: 1.5px solid #cbd5e1;
      background: #fff;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .p-chip.on {
      border-color: #12b76a;
      background: #ecfdf5;
      color: #047857;
    }
    .green-info-banner {
      background: #dcfce7;
      border: 1px solid #86efac;
      padding: 0.75rem;
      border-radius: 12px;
      color: #166534;
      font-weight: 700;
      font-size: 0.88rem;
    }
    .wallet-instructions {
      background: #e0f2fe;
      border: 1px solid #bae6fd;
      padding: 0.75rem;
      border-radius: 12px;
      color: #0369a1;
      font-weight: 700;
      font-size: 0.88rem;
    }
    .paid-success-banner {
      background: #dcfce7;
      border: 1px solid #86efac;
      color: #15803d;
      font-weight: 800;
      padding: 0.9rem;
      border-radius: 14px;
      text-align: center;
    }
    .full-w { width: 100%; }

    /* RATING WIDGET (CHANGE 6B) */
    .rating-card h3 { margin: 0 0 0.6rem; font-size: 1.05rem; font-weight: 800; }
    .star-rating-row { display: flex; gap: 0.4rem; font-size: 1.8rem; }
    .star-btn {
      background: none;
      border: none;
      cursor: pointer;
      color: #cbd5e1;
      font-size: 1.8rem;
      padding: 0;
      line-height: 1;
    }
    .star-btn.filled { color: #f59e0b; }
    .rated-box {
      background: #fef3c7;
      color: #92400e;
      padding: 0.85rem;
      border-radius: 12px;
      font-weight: 700;
    }
    .mt-2 { margin-top: 0.6rem; }
    .btn-sm { min-height: 38px; padding: 0.35rem 1rem; font-size: 0.85rem; }

    @keyframes realtimeIn {
      from {
        opacity: 0;
        transform: translateY(-5px);
      }

      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

  `]
})
export class RideDetailComponent implements OnInit, AfterViewInit, OnDestroy {

  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private auth = inject(AuthService);

  private api =
    (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  private hubConnection: HubConnection | null = null;

  @ViewChild('rideMapContainer') rideMapContainer?: ElementRef;

  private map: any = null;
  private pickupMarker: any = null;
  private destMarker: any = null;
  private driverMarker: any = null;
  private plannedRouteLine: any = null;
  private driverRouteLine: any = null;

  showFullRoute = false;
  liveTrackingStatus = signal('En route to pickup');
  liveDistanceKm = signal('—');
  liveEtaMin = signal('—');

  promptMethod: 'Cash' | 'MockWallet' = 'Cash';
  payingBusy = signal(false);
  paymentCompleted = signal(false);
  paidMessage = signal('');
  userWalletBalance = signal('0.00');

  ratingSubmitted = signal(false);
  ratingBusy = signal(false);

  ride = signal<any>(null);
  loading = signal(true);
  busy = signal(false);

  err = signal('');
  msg = signal('');

  realtimeConnected = signal(false);
  realtimeMessage = signal('');
  realtimeTitle = signal('Ride update');

  driverOtpInput = '';
  rateStars = 5;
  rateReview = '';

  private realtimeTimer: ReturnType<typeof setTimeout> | null = null;

  steps = [
    {
      i: 0,
      key: 'arriving',
      label: 'Driver En Route'
    },
    {
      i: 1,
      key: 'arrived',
      label: 'Driver Arrived'
    },
    {
      i: 2,
      key: 'progress',
      label: 'In Progress (PIN)'
    },
    {
      i: 3,
      key: 'done',
      label: 'Complete Trip'
    }
  ];

  ngOnInit(): void {

    const id =
      this.route.snapshot.paramMap.get('id');

    if (!id) {
      this.loading.set(false);
      return;
    }

    this.reload(id);
    this.startRealtime(id);
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.initMapIfNeeded(), 200);
  }

  ngOnDestroy(): void {

    if (this.realtimeTimer) {
      clearTimeout(this.realtimeTimer);
      this.realtimeTimer = null;
    }

    if (this.map) {
      try {
        this.map.remove();
      } catch {}
      this.map = null;
    }

    this.stopRealtime();
  }

  reload(id: string): void {

    this.http
      .get<any>(`${this.api}/rides/${id}`)
      .subscribe({

        next: (r) => {
          this.ride.set(r?.data ?? r);
          this.loading.set(false);
          this.syncRideState();
          setTimeout(() => this.initMapIfNeeded(), 100);
        },

        error: (e) => {
          this.err.set(
            e.error?.message || 'Failed to load ride'
          );
          this.loading.set(false);
        }

      });
  }

  private getHubUrl(): string {

    const base =
      (environment.signalRUrl || '/hubs').replace(/\/$/, '');

    return `${base}/ride`;
  }

  private getAccessToken(): string {

    const auth: any = this.auth;

    try {

      if (typeof auth.getAccessToken === 'function') {
        const token = auth.getAccessToken();
        if (token) return token;
      }

      if (typeof auth.getToken === 'function') {
        const token = auth.getToken();
        if (token) return token;
      }

      if (typeof auth.token === 'function') {
        const token = auth.token();
        if (token) return token;
      }

      if (auth.token) {
        return auth.token;
      }

    } catch {
      // localStorage fallback
    }

    return (
      localStorage.getItem('access_token') ||
      localStorage.getItem('token') ||
      localStorage.getItem('ma_auth_token') ||
      ''
    );
  }

  private async startRealtime(rideId: string): Promise<void> {

    try {

      const token = this.getAccessToken();

      if (!token) {
        console.warn('[RideRealtime] No access token found.');
        return;
      }

      const hubUrl = this.getHubUrl();

      console.log('[RideRealtime] Connecting to:', hubUrl);

      this.hubConnection =
        new HubConnectionBuilder()
          .withUrl(hubUrl, {
            accessTokenFactory: () => this.getAccessToken()
          })
          .withAutomaticReconnect([0, 2000, 5000, 10000])
          .configureLogging(LogLevel.Information)
          .build();

      this.hubConnection.on(
        'ReceiveRideStatus',
        (event: any) => {
          console.log('[RideRealtime] ReceiveRideStatus:', event);
          this.handleRideStatusEvent(event, rideId);
        }
      );

      this.hubConnection.on(
        'ReceiveLocation',
        (loc: any) => {
          console.log('[RideRealtime] ReceiveLocation:', loc);
          this.handleLocationUpdate(loc);
        }
      );

      this.hubConnection.on(
        'ReceiveNotification',
        (event: any) => {
          console.log('[RideRealtime] ReceiveNotification:', event);
          this.handleNotificationEvent(event, rideId);
        }
      );

      this.hubConnection.onreconnecting((error) => {
        console.warn('[RideRealtime] Reconnecting...', error);
        this.realtimeConnected.set(false);
      });

      this.hubConnection.onreconnected(async () => {
        console.log('[RideRealtime] Reconnected');
        this.realtimeConnected.set(true);
        try {
          await this.hubConnection?.invoke('JoinRide', rideId);
          console.log('[RideRealtime] Ride joined again:', rideId);
        } catch (error) {
          console.error('[RideRealtime] Failed to rejoin ride:', error);
        }
      });

      this.hubConnection.onclose((error) => {
        console.warn('[RideRealtime] Connection closed:', error);
        this.realtimeConnected.set(false);
      });

      await this.hubConnection.start();

      console.log('[RideRealtime] Connected successfully');
      this.realtimeConnected.set(true);

      await this.hubConnection.invoke('JoinRide', rideId);

      console.log('[RideRealtime] Joined ride:', rideId);

    } catch (error) {

      this.realtimeConnected.set(false);
      console.error('[RideRealtime] Connection failed:', error);
    }
  }

  private async stopRealtime(): Promise<void> {

    if (!this.hubConnection) {
      return;
    }

    try {

      if (this.hubConnection.state === HubConnectionState.Connected) {

        const id = this.ride()?.id;

        if (id) {
          try {
            await this.hubConnection.invoke('LeaveRide', String(id));
          } catch {
            // ignore
          }
        }
      }

      await this.hubConnection.stop();

    } catch (error) {

      console.warn('[RideRealtime] Stop error:', error);

    } finally {

      this.hubConnection = null;
      this.realtimeConnected.set(false);
    }
  }

  private handleRideStatusEvent(
    event: any,
    currentRideId: string
  ): void {

    if (!event) {
      return;
    }

    const eventRideId = String(
      event.rideId ?? event.RideId ?? ''
    );

    if (
      eventRideId &&
      eventRideId.toLowerCase() !==
        String(currentRideId).toLowerCase()
    ) {
      return;
    }

    const status = String(
      event.status ?? event.Status ?? ''
    );

    const message = String(
      event.message ?? event.Message ?? 'Ride status updated'
    );

    console.log('[RideRealtime] Status changed:', status, message);

    const current = this.ride();

    if (current && status) {
      this.ride.set({
        ...current,
        status
      });
    }

    this.realtimeTitle.set(this.statusTitle(status));
    this.showRealtimeMessage(message);
    this.msg.set(message);
    this.err.set('');

    // Always re-fetch so progress steps match DB without browser refresh
    this.reload(String(currentRideId));
  }

  private handleNotificationEvent(
    event: any,
    currentRideId: string
  ): void {

    if (!event) {
      return;
    }

    const eventRideId = String(
      event.rideId ?? event.RideId ?? ''
    );

    if (
      eventRideId &&
      eventRideId.toLowerCase() !==
        String(currentRideId).toLowerCase()
    ) {
      return;
    }

    const title = String(
      event.title ?? event.Title ?? 'Ride update'
    );

    const message = String(
      event.message ?? event.Message ?? ''
    );

    if (message) {
      this.realtimeTitle.set(title);
      this.showRealtimeMessage(message);
    }

    this.reload(String(currentRideId));
  }

  private showRealtimeMessage(message: string): void {

    this.realtimeMessage.set(message);

    if (this.realtimeTimer) {
      clearTimeout(this.realtimeTimer);
    }

    this.realtimeTimer = setTimeout(() => {
      this.realtimeMessage.set('');
      this.realtimeTimer = null;
    }, 7000);
  }

  clearRealtimeMessage(): void {

    if (this.realtimeTimer) {
      clearTimeout(this.realtimeTimer);
      this.realtimeTimer = null;
    }

    this.realtimeMessage.set('');
  }

  private statusTitle(status: string): string {

    const normalized = status.toLowerCase().replace(/\s/g, '');

    switch (normalized) {

      case 'confirmed':
        return 'Ride Confirmed';

      case 'driverarriving':
        return 'Driver Arriving';

      case 'driverarrived':
        return 'Driver Arrived';

      case 'inprogress':
        return 'Ride Started';

      case 'completed':
        return 'Trip Completed';

      case 'cancelled':
      case 'canceled':
        return 'Ride Cancelled';

      default:
        return 'Ride Update';
    }
  }

  public rideStatus(): string {

    return String(this.ride()?.status || '')
      .toLowerCase()
      .replace(/\s/g, '');
  }

  public status(): string {
    return this.rideStatus();
  }

  stepIndex(): number {

    const s = this.rideStatus();

    if (s === 'completed') {
      return 3;
    }

    if (s === 'inprogress') {
      return 2;
    }

    if (s === 'driverarrived') {
      return 1;
    }

    if (s === 'driverarriving' || s === 'confirmed') {
      return 0;
    }

    return -1;
  }

  isDriver(): boolean {

    const r: any = this.ride();
    const me = String(this.auth.currentUser()?.id || '');
    const parts: any[] = r?.participants || [];

    if (me && parts.length) {

      const mine = parts.find(
        (p) => String(p.userId) === me
      );

      if (mine) {
        return String(mine.role).toLowerCase() === 'driver';
      }
    }

    const a: any = this.auth;
    const roles =
      a.roles?.() ??
      a.currentUser?.()?.roles ??
      a.user?.()?.roles ??
      [];

    return roles.includes('Driver');
  }

  can(action: string): boolean {

    const s = this.rideStatus();

    if (action === 'cancel') {
      return !['completed', 'cancelled', 'canceled'].includes(s);
    }

    if (action === 'confirm') {
      return s === 'matched' || s === 'requested';
    }

    if (!this.isDriver()) {
      return action === 'confirm';
    }

    if (action === 'arriving') {
      return s === 'confirmed';
    }

    if (action === 'arrived') {
      return s === 'driverarriving';
    }

    if (action === 'start') {
      return s === 'driverarrived';
    }

    if (action === 'complete') {
      return s === 'inprogress';
    }

    return false;
  }

  isCompleted(): boolean {
    return this.rideStatus() === 'completed';
  }

  act(action: string): void {

    const id = this.ride()?.id;

    if (!id) {
      return;
    }

    const map: Record<string, string> = {
      confirm: 'confirm',
      cancel: 'cancel',
      arriving: 'driver-arriving',
      arrived: 'driver-arrived',
      start: 'start',
      complete: 'complete'
    };

    const path = map[action];

    if (!path) {
      return;
    }

    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    this.http
      .post<any>(`${this.api}/rides/${id}/${path}`, {})
      .subscribe({

        next: (r) => {
          this.busy.set(false);
          this.msg.set(r?.message || 'Updated');
          this.reload(String(id));
        },

        error: (e) => {
          this.busy.set(false);
          this.err.set(
            e.error?.message || 'Action failed'
          );
        }

      });
  }

  startWithOtp(): void {
    const id = this.ride()?.id;
    if (!id) return;

    const otp = this.driverOtpInput.trim();
    if (!otp) {
      this.err.set('Please enter the passenger\'s 4-digit boarding code');
      return;
    }

    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    this.http
      .post<any>(`${this.api}/rides/${id}/start`, { otp })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.msg.set(r?.message || 'Ride started successfully');
          this.driverOtpInput = '';
          this.reload(String(id));
        },
        error: (e) => {
          this.busy.set(false);
          this.err.set(
            e.error?.message || 'Wrong PIN. Please check and try again.'
          );
        }
      });
  }

  isMapVisible(): boolean {
    const s = this.rideStatus();
    return ['confirmed', 'driverarriving', 'driverarrived', 'inprogress', 'completed'].includes(s);
  }

  toggleFullRoute(): void {
    this.showFullRoute = !this.showFullRoute;
    this.updateMapBounds();
  }

  loadWalletBalance(): void {
    this.http.get<any>(`${this.api}/wallet/balance`).subscribe({
      next: (res) => {
        const bal = res?.data?.balance ?? res?.balance ?? 0;
        this.userWalletBalance.set(Number(bal).toFixed(2));
      },
      error: () => {}
    });
  }

  submitPayment(method: 'Cash' | 'MockWallet'): void {
    const id = this.ride()?.id;
    if (!id) return;

    this.payingBusy.set(true);
    this.err.set('');

    this.http.post<any>(`${this.api}/payments`, {
      rideId: id,
      method: method
    }).subscribe({
      next: () => {
        this.payingBusy.set(false);
        this.paymentCompleted.set(true);
        this.paidMessage.set(
          method === 'Cash'
            ? 'Cash payment marked. Hand PKR ' + this.fare() + ' to your driver.'
            : 'Payment of PKR ' + this.fare() + ' completed from digital wallet!'
        );
        this.reload(String(id));
      },
      error: (e) => {
        this.payingBusy.set(false);
        if (e.status === 400 && (e.error?.message?.toLowerCase().includes('already') || e.error?.message?.toLowerCase().includes('paid'))) {
          this.paymentCompleted.set(true);
          this.paidMessage.set('Payment already recorded for this ride.');
        } else {
          this.err.set(e.error?.message || 'Payment did not go through. Try again.');
        }
      }
    });
  }

  submitRating(): void {

    const id = this.ride()?.id;

    if (!id) {
      return;
    }

    this.busy.set(true);
    this.ratingBusy.set(true);

    this.http
      .post(`${this.api}/ratings`, {
        rideId: id,
        stars: this.rateStars,
        review: this.rateReview || undefined
      })
      .subscribe({

        next: () => {
          this.busy.set(false);
          this.ratingBusy.set(false);
          this.ratingSubmitted.set(true);
          this.msg.set('Rating submitted');
        },

        error: (e) => {
          this.busy.set(false);
          this.ratingBusy.set(false);
          this.err.set(
            e.error?.message || 'Rating failed'
          );
        }

      });
  }

  private calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round((R * c) * 10) / 10;
  }

  private syncRideState(): void {
    const r = this.ride();
    if (!r) return;

    const s = this.rideStatus();
    if (s === 'completed') {
      this.liveTrackingStatus.set('Trip completed successfully');
      this.loadWalletBalance();
    } else if (s === 'driverarriving') {
      this.liveTrackingStatus.set('Driver is en route to pickup');
    } else if (s === 'driverarrived') {
      this.liveTrackingStatus.set('Driver has arrived at pickup');
      this.liveDistanceKm.set('0.0');
      this.liveEtaMin.set('0');
    } else if (s === 'inprogress') {
      this.liveTrackingStatus.set('Ride in progress to destination');
    }

    if (r.driverCurrentLat && r.driverCurrentLng) {
      this.handleLocationUpdate({
        latitude: r.driverCurrentLat,
        longitude: r.driverCurrentLng
      });
    }
  }

  private initMapIfNeeded(): void {
    if (!this.rideMapContainer || typeof L === 'undefined') return;
    if (!this.isMapVisible()) return;

    const r = this.ride();
    const pLat = Number(r?.pickupLatitude ?? r?.sourceLatitude ?? 33.6844);
    const pLng = Number(r?.pickupLongitude ?? r?.sourceLongitude ?? 73.0479);
    const dLat = Number(r?.destinationLatitude ?? 33.7294);
    const dLng = Number(r?.destinationLongitude ?? 73.0931);

    if (!this.map) {
      this.map = L.map(this.rideMapContainer.nativeElement, {
        zoomControl: true,
        attributionControl: false
      }).setView([pLat, pLng], 13);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(this.map);
    }

    // Pickup marker (green)
    if (!this.pickupMarker) {
      const greenIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `<div style="background:#12b76a;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:15px;box-shadow:0 2px 8px rgba(18,183,106,0.5);border:2px solid #fff;">📍</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30]
      });
      this.pickupMarker = L.marker([pLat, pLng], { icon: greenIcon })
        .addTo(this.map)
        .bindPopup(`<b>Pickup:</b> ${this.src()}`);
    } else {
      this.pickupMarker.setLatLng([pLat, pLng]);
    }

    // Destination marker (red)
    if (!this.destMarker) {
      const redIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `<div style="background:#ef4444;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:15px;box-shadow:0 2px 8px rgba(239,68,68,0.5);border:2px solid #fff;">🏁</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30]
      });
      this.destMarker = L.marker([dLat, dLng], { icon: redIcon })
        .addTo(this.map)
        .bindPopup(`<b>Destination:</b> ${this.dst()}`);
    } else {
      this.destMarker.setLatLng([dLat, dLng]);
    }

    // Planned route polyline
    if (!this.plannedRouteLine) {
      this.plannedRouteLine = L.polyline([[pLat, pLng], [dLat, dLng]], {
        color: '#2563eb',
        weight: 4,
        opacity: 0.8,
        dashArray: '6, 8'
      }).addTo(this.map);
    } else {
      this.plannedRouteLine.setLatLngs([[pLat, pLng], [dLat, dLng]]);
    }

    // Driver location if active
    const drvLat = Number(r?.driverCurrentLat ?? (pLat - 0.012));
    const drvLng = Number(r?.driverCurrentLng ?? (pLng - 0.01));

    if (!this.driverMarker && this.rideStatus() !== 'completed') {
      const carIcon = L.divIcon({
        className: 'custom-driver-pin',
        html: `<div style="background:#2563eb;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 0 0 4px rgba(37,99,235,0.35);border:2px solid #fff;">🚗</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
      this.driverMarker = L.marker([drvLat, drvLng], { icon: carIcon })
        .addTo(this.map)
        .bindPopup('<b>Driver Location</b>');

      this.driverRouteLine = L.polyline([[drvLat, drvLng], [pLat, pLng]], {
        color: '#12b76a',
        weight: 4,
        opacity: 0.85
      }).addTo(this.map);
    }

    const dist = this.calculateDistanceKm(drvLat, drvLng, pLat, pLng);
    this.liveDistanceKm.set(dist.toFixed(1));
    this.liveEtaMin.set(String(Math.max(1, Math.round((dist / 28) * 60))));

    this.updateMapBounds();
    setTimeout(() => this.map?.invalidateSize(), 200);
  }

  private updateMapBounds(): void {
    if (!this.map) return;
    const r = this.ride();
    const pLat = Number(r?.pickupLatitude ?? r?.sourceLatitude ?? 33.6844);
    const pLng = Number(r?.pickupLongitude ?? r?.sourceLongitude ?? 73.0479);
    const dLat = Number(r?.destinationLatitude ?? 33.7294);
    const dLng = Number(r?.destinationLongitude ?? 73.0931);

    if (this.showFullRoute || this.rideStatus() === 'completed') {
      const bounds = L.latLngBounds([[pLat, pLng], [dLat, dLng]]);
      this.map.fitBounds(bounds, { padding: [40, 40] });
    } else {
      const drvLat = this.driverMarker ? this.driverMarker.getLatLng().lat : pLat;
      const drvLng = this.driverMarker ? this.driverMarker.getLatLng().lng : pLng;
      const bounds = L.latLngBounds([[drvLat, drvLng], [pLat, pLng]]);
      this.map.fitBounds(bounds, { padding: [40, 40] });
    }
  }

  private handleLocationUpdate(loc: any): void {
    if (!loc) return;
    const lat = Number(loc.latitude ?? loc.lat);
    const lng = Number(loc.longitude ?? loc.lng);
    if (!lat || !lng) return;

    if (this.driverMarker) {
      this.driverMarker.setLatLng([lat, lng]);
    } else if (this.map && typeof L !== 'undefined') {
      const carIcon = L.divIcon({
        className: 'custom-driver-pin',
        html: `<div style="background:#2563eb;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 0 0 4px rgba(37,99,235,0.35);border:2px solid #fff;">🚗</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
      this.driverMarker = L.marker([lat, lng], { icon: carIcon }).addTo(this.map);
    }

    const r = this.ride();
    const pLat = Number(r?.pickupLatitude ?? r?.sourceLatitude ?? 33.6844);
    const pLng = Number(r?.pickupLongitude ?? r?.sourceLongitude ?? 73.0479);
    const dKm = this.calculateDistanceKm(lat, lng, pLat, pLng);
    this.liveDistanceKm.set(dKm.toFixed(1));
    const etaMin = Math.max(1, Math.round((dKm / 28) * 60));
    this.liveEtaMin.set(String(etaMin));

    if (this.driverRouteLine) {
      this.driverRouteLine.setLatLngs([[lat, lng], [pLat, pLng]]);
    }

    const s = this.rideStatus();
    if (s === 'driverarriving') {
      this.liveTrackingStatus.set(`Driver is ~${etaMin} min away`);
    }
  }

  pin(): string {

    const r = this.ride();

    return (
      r?.boardingOtp ||
      r?.startPin ||
      r?.otp ||
      r?.tripPin ||
      ''
    );
  }

  src(): string {

    const r = this.ride();

    return (
      r?.sourceAddress ||
      r?.route?.sourceAddress ||
      'Source'
    );
  }

  dst(): string {

    const r = this.ride();

    return (
      r?.destinationAddress ||
      r?.route?.destinationAddress ||
      'Destination'
    );
  }

  shortId(id?: string): string {

    if (!id) {
      return '—';
    }

    return id.length > 10 ? id.slice(0, 10) : id;
  }

  prettyStatus(s?: string): string {

    return String(s || 'Unknown').replace(
      /([a-z])([A-Z])/g,
      '$1 $2'
    );
  }

  peerName(): string {

    const r = this.ride();

    return (
      r?.otherPartyName ||
      r?.passengerName ||
      r?.driverName ||
      r?.peerName ||
      'Commuter'
    );
  }

  peerPhone(): string {

    const r = this.ride();

    return (
      r?.otherPartyPhone ||
      r?.passengerPhone ||
      r?.driverPhone ||
      ''
    );
  }

  peerInitials(): string {

    return (
      this.peerName()
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase() || '')
        .join('') || 'C'
    );
  }

  vehicleLabel(): string {

    const r = this.ride();
    const v = r?.vehicle;

    if (v) {
      return [v.make, v.model, v.registrationNumber]
        .filter(Boolean)
        .join(' ');
    }

    return r?.vehicleLabel || r?.vehicleInfo || '—';
  }

  fare(): string {

    const f =
      this.ride()?.fare ??
      this.ride()?.agreedFare ??
      this.ride()?.fareAmount;

    return f != null ? String(f) : '—';
  }

  paymentLabel(): string {
    const raw = this.ride()?.paymentMethod || this.ride()?.paymentChannel || (this.ride()?.notes?.includes('PaymentMethod:OnlinePayment') ? 'OnlinePayment' : null);
    if (raw === 'OnlinePayment') return 'Online payment';
    if (raw === 'Cash') return 'Cash';
    return raw || 'Cash';
  }
}
