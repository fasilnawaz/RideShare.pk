import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ViewChild,
  ElementRef,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import Chart from 'chart.js/auto';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';
import { SignalRService, RideStatusEvent } from '../../core/services/signalr.service';
import { AuthService } from '../../core/services/auth.service';
import {
  formatRideDateTime,
  formatPaymentMethod
} from '../../shared/utils/date-format.util';

interface UserStats {
  totalRides: number;
  completedRides?: number;
  totalSpent: number;
  avgRating: number;
  totalRatingsGiven: number;
  ridesThisMonth: number;
  spentThisMonth: number;
  memberSince: string;
}

export interface HistoryRideItem {
  id: string;
  sourceAddress: string;
  destinationAddress: string;
  distanceKm: number;
  driverName: string;
  driverId?: string;
  vehicleInfo: string;
  status: 'Requested' | 'Confirmed' | 'DriverArriving' | 'InProgress' | 'Completed' | 'Cancelled' | string;
  fareAmount: number;
  paymentMethod?: string;
  rating?: number;
  ratingComment?: string;
  cancelReason?: string;
  createdAt: string;
  completedAt?: string;
  scheduledDepartureTime?: string;
  travelDate?: string;
}

export interface HistoryPaymentItem {
  id: string;
  rideId: string;
  route: string;
  driverName: string;
  amount: number;
  currency: string;
  method: 'Cash' | 'Wallet' | string;
  status: 'Completed' | 'Pending' | 'Failed' | string;
  createdAt: string;
}

@Component({
  selector: 'app-history',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="history-page">
      <!-- Header -->
      <header class="page-header">
        <div class="header-titles">
          <h1>History</h1>
          <p class="subtitle">Your rides and payment activity</p>
        </div>
      </header>

      <!-- Persistent Active Ride Banner (only when an eligible active ride exists) -->
      <section *ngIf="firstActiveRide as ar" class="active-ride-hero-banner" style="background:linear-gradient(135deg,#ecfdf5,#ffffff);border:1.5px solid #12b76a;border-radius:16px;padding:14px 16px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
            <span class="status-pill" [ngClass]="getActiveStatusPillClass(ar.status)">
              <span class="pulse-dot" *ngIf="isInProgress(ar.status)"></span>
              {{ getStatusDisplay(ar.status) }}
            </span>
          </div>
          <div style="font-weight:700;font-size:0.94rem;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            {{ ar.sourceAddress }} → {{ ar.destinationAddress }}
          </div>
          <div style="font-size:0.82rem;color:#475569;">
            {{ ar.driverName }} · PKR {{ ar.fareAmount }}
          </div>
        </div>
        <a [routerLink]="['/app/find-ride']" [queryParams]="{ rideId: ar.id }" class="act-btn primary-act" style="min-height:44px;padding:0 18px;white-space:nowrap;">
          Active Ride
        </a>
      </section>

      <!-- Top Summary Strip (Header stat chips: Total rides including cancelled, and Total spent) -->
      <div class="summary-strip">
        <div class="stat-chip">
          <span class="chip-icon">🚗</span>
          <span class="chip-label">{{ stats.totalRides }} Total rides</span>
        </div>
        <div class="stat-chip">
          <span class="chip-icon">💵</span>
          <span class="chip-label">PKR {{ stats.totalSpent }} Total spent</span>
        </div>
      </div>

      <!-- Compact Activity Chart (CHANGE 1C) -->
      <section class="activity-card glass-card">
        <div class="chart-header">
          <div class="chart-toggle-group">
            <button
              type="button"
              class="chart-pill"
              [class.active]="chartMetric === 'rides'"
              (click)="setChartMetric('rides')"
            >
              Rides
            </button>
            <button
              type="button"
              class="chart-pill"
              [class.active]="chartMetric === 'spent'"
              (click)="setChartMetric('spent')"
            >
              Spent
            </button>
          </div>

          <div class="chart-range-group">
            <button
              type="button"
              class="range-pill"
              [class.active]="chartRange === 'week'"
              (click)="setChartRange('week')"
            >
              This week
            </button>
            <button
              type="button"
              class="range-pill"
              [class.active]="chartRange === 'month'"
              (click)="setChartRange('month')"
            >
              This month
            </button>
            <button
              type="button"
              class="range-pill"
              [class.active]="chartRange === 'all'"
              (click)="setChartRange('all')"
            >
              All time
            </button>
          </div>
        </div>

        <div class="chart-canvas-wrapper">
          <canvas #chartCanvas></canvas>
        </div>
      </section>

      <!-- Search Bar -->
      <div class="search-box-wrap">
        <div class="search-input-box">
          <app-rs-icon name="search" size="18" class="search-icon"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onSearchChange()"
            placeholder="Search rides, payments, drivers..."
            class="search-input"
          />
          <button *ngIf="searchQuery" (click)="clearSearch()" class="clear-search-btn" title="Clear search">✕</button>
        </div>
      </div>

      <!-- Main Tabs (Rides & Payments) -->
      <div class="tab-bar">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab === 'rides'"
          (click)="setActiveTab('rides')"
        >
          Rides
          <span class="count-badge" *ngIf="filteredRides.length">{{ filteredRides.length }}</span>
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab === 'payments'"
          (click)="setActiveTab('payments')"
        >
          Payments
          <span class="count-badge" *ngIf="filteredPayments.length">{{ filteredPayments.length }}</span>
        </button>
      </div>

      <!-- ============================================== -->
      <!-- TAB 1: RIDES CONTENT (CHANGE 1A)               -->
      <!-- ============================================== -->
      <section *ngIf="activeTab === 'rides'" class="tab-content">
        <!-- Sub-filter Chips & PDF Export -->
        <div class="filter-actions-row">
          <div class="filter-strip">
            <button
              type="button"
              class="filter-pill"
              [class.active]="rideFilter === 'all'"
              (click)="setRideFilter('all')"
            >
              All ({{ countRides('all') }})
            </button>
            <button
              type="button"
              class="filter-pill"
              [class.active]="rideFilter === 'active'"
              (click)="setRideFilter('active')"
            >
              Active ({{ countRides('active') }})
            </button>
            <button
              type="button"
              class="filter-pill"
              [class.active]="rideFilter === 'completed'"
              (click)="setRideFilter('completed')"
            >
              Completed ({{ countRides('completed') }})
            </button>
            <button
              type="button"
              class="filter-pill"
              [class.active]="rideFilter === 'cancelled'"
              (click)="setRideFilter('cancelled')"
            >
              Cancelled ({{ countRides('cancelled') }})
            </button>
          </div>

          <button
            type="button"
            class="pdf-btn"
            [disabled]="filteredRides.length === 0"
            [attr.title]="filteredRides.length === 0 ? 'Nothing to export' : 'Export PDF of filtered rides'"
            (click)="exportRidesPdf()"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            Export PDF
          </button>
        </div>

        <!-- Rides List -->
        <div class="cards-list" *ngIf="paginatedRides.length > 0; else noRidesTpl">
          <div *ngFor="let ride of paginatedRides" class="history-card ride-card" [ngClass]="getRideCardClass(ride)">

            <!-- ACTIVE / IN-PROGRESS / REQUESTED / CONFIRMED / ARRIVING CARD -->
            <ng-container *ngIf="isActiveRide(ride)">
              <div class="card-header-row">
                <span class="status-pill" [ngClass]="getActiveStatusPillClass(ride.status)">
                  <span class="pulse-dot" *ngIf="isInProgress(ride.status)"></span>
                  {{ getStatusDisplay(ride.status) }}
                </span>
                <span class="card-date">{{ getFormattedDateTime(ride) }}</span>
              </div>
              <div class="card-route-row">
                <span class="loc-pin">📍</span>
                <span class="route-text font-medium">{{ ride.sourceAddress }} → {{ ride.destinationAddress }}</span>
              </div>
              <div class="card-meta-row">
                <span class="driver-info">🚗 {{ ride.driverName }} · {{ ride.vehicleInfo }} · {{ ride.distanceKm }} km</span>
                <span class="fare-info">PKR {{ ride.fareAmount }}</span>
              </div>
              <div class="active-actions-row">
                <a [routerLink]="['/app/find-ride']" [queryParams]="{ rideId: ride.id }" class="act-btn primary-act">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon></svg>
                  Active Ride
                </a>
                <a [routerLink]="['/app/rides/lifecycle', ride.id]" class="act-btn outline-act">
                  Details
                </a>
                <a [routerLink]="['/app/chat']" [queryParams]="{ rideId: ride.id }" class="act-btn outline-act">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                  Chat with driver
                </a>
                <button type="button" class="act-btn danger-act" (click)="openCancelModal(ride)">
                  Cancel ride
                </button>
              </div>
            </ng-container>

            <!-- COMPLETED CARD -->
            <ng-container *ngIf="ride.status === 'Completed'">
              <div class="card-header-row">
                <span class="status-pill completed-pill">✓ Completed</span>
                <span class="card-date">{{ getFormattedDateTime(ride) }}</span>
              </div>
              <div class="card-route-row">
                <span class="loc-pin">📍</span>
                <span class="route-text">{{ ride.sourceAddress }} → {{ ride.destinationAddress }}</span>
              </div>
              <div class="card-meta-row">
                <span class="driver-info">🚗 {{ ride.driverName }} · {{ ride.vehicleInfo }} · {{ ride.distanceKm }} km</span>
              </div>
              <div class="card-footer-row">
                <span class="fare-info">💵 {{ getPaymentMethod(ride.paymentMethod) }} · <strong>PKR {{ ride.fareAmount }}</strong></span>
                <span class="rating-info" *ngIf="ride.rating">
                  You rated: {{ ride.rating }}/5
                  <span class="rating-comment" *ngIf="ride.ratingComment"> · "{{ ride.ratingComment }}"</span>
                </span>
                <button
                  *ngIf="!ride.rating"
                  type="button"
                  class="rate-driver-btn"
                  (click)="openRatingModal(ride)"
                >
                  ⭐ Rate driver
                </button>
              </div>
              <div class="card-action-row">
                <a [routerLink]="['/app/rides/lifecycle', ride.id]" class="card-link">View details →</a>
              </div>
            </ng-container>

            <!-- CANCELLED CARD -->
            <ng-container *ngIf="ride.status === 'Cancelled'">
              <div class="card-header-row">
                <span class="status-pill cancelled-pill">✕ Cancelled</span>
                <span class="card-date">{{ getFormattedDateTime(ride) }}</span>
              </div>
              <div class="card-route-row">
                <span class="loc-pin">📍</span>
                <span class="route-text">{{ ride.sourceAddress }} → {{ ride.destinationAddress }}</span>
              </div>
              <div class="card-meta-row">
                <span class="driver-info">🚗 {{ ride.driverName }} · {{ ride.vehicleInfo }}</span>
                <span class="no-charge-chip">No charge</span>
              </div>
              <div class="card-cancel-reason" *ngIf="ride.cancelReason">
                <span class="reason-label">Reason:</span> {{ ride.cancelReason }}
              </div>
            </ng-container>

          </div>

          <!-- Pagination -->
          <div class="pagination-bar" *ngIf="totalRidePages > 1">
            <button
              type="button"
              class="page-nav-btn"
              [disabled]="currentRidePage === 1"
              (click)="changeRidePage(currentRidePage - 1)"
            >
              ← Previous
            </button>
            <span class="page-indicator">Page {{ currentRidePage }} of {{ totalRidePages }}</span>
            <button
              type="button"
              class="page-nav-btn"
              [disabled]="currentRidePage === totalRidePages"
              (click)="changeRidePage(currentRidePage + 1)"
            >
              Next →
            </button>
          </div>
        </div>

        <ng-template #noRidesTpl>
          <div class="empty-state-box">
            <div class="empty-icon">🔍</div>
            <h3>No rides found</h3>
            <p>Try selecting a different filter or search keyword.</p>
          </div>
        </ng-template>
      </section>

      <!-- ============================================== -->
      <!-- TAB 2: PAYMENTS CONTENT (CHANGE 1B)            -->
      <!-- ============================================== -->
      <section *ngIf="activeTab === 'payments'" class="tab-content">
        <!-- Summary Row -->
        <div class="payment-summary-strip">
          <span class="sum-item"><strong>Total:</strong> PKR {{ stats.totalSpent }}</span>
          <span class="sum-sep">·</span>
          <span class="sum-item"><strong>This month:</strong> PKR {{ stats.spentThisMonth }}</span>
          <span class="sum-sep">·</span>
          <span class="sum-item">{{ filteredPayments.length }} payments</span>
        </div>

        <!-- Single-row Toolbar: Date Range Dropdown | Filter Pill Button | Export PDF -->
        <div class="payments-toolbar">
          <div class="toolbar-left">
            <select
              class="toolbar-select"
              [(ngModel)]="paymentDateRange"
              aria-label="Filter by date range"
            >
              <option value="all">All time</option>
              <option value="month">This month</option>
              <option value="week">This week</option>
            </select>
          </div>

          <div class="toolbar-center">
            <button
              type="button"
              class="toolbar-filter-btn"
              [class.has-active]="activePaymentFilterCount > 0"
              (click)="openPaymentFilterModal()"
              aria-label="Filter options"
            >
              <app-rs-icon name="filter" [size]="15" [color]="activePaymentFilterCount > 0 ? '#12b76a' : '#475569'"></app-rs-icon>
              <span>Filter</span>
              <span *ngIf="activePaymentFilterCount > 0" class="filter-count-badge">{{ activePaymentFilterCount }}</span>
            </button>
          </div>

          <div class="toolbar-right">
            <button
              type="button"
              class="toolbar-pdf-btn"
              [disabled]="filteredPayments.length === 0"
              [attr.title]="filteredPayments.length === 0 ? 'Nothing to export' : 'Export PDF of filtered payments'"
              (click)="exportPaymentsPdf()"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        <!-- Payment Cards List -->
        <div class="cards-list" *ngIf="filteredPayments.length > 0; else noPaymentsTpl">
          <div *ngFor="let pmt of filteredPayments" class="history-card payment-card">
            <div class="card-header-row">
              <span class="pmt-amount">💵 PKR {{ pmt.amount }}</span>
              <span
                class="status-pill"
                [ngClass]="{
                  'completed-pill': pmt.status === 'Completed',
                  'pending-pill': pmt.status === 'Pending',
                  'cancelled-pill': pmt.status === 'Failed'
                }"
              >
                {{ pmt.status === 'Completed' ? '✓ Completed' : pmt.status }}
              </span>
            </div>
            <div class="card-route-row">
              <span class="loc-pin">📍</span>
              <span class="route-text font-medium">{{ pmt.route }}</span>
            </div>
            <div class="card-meta-row">
              <span class="driver-info">
                {{ getPaymentMethod(pmt.method) }} to {{ pmt.driverName }} · {{ getFormattedDateTime(pmt) }}
              </span>
            </div>
            <div class="card-footer-row pmt-id-row">
              <span class="ride-id-tag">Ride ID: {{ pmt.rideId }}</span>
            </div>
          </div>
        </div>

        <ng-template #noPaymentsTpl>
          <div class="empty-state-box">
            <div class="empty-icon">💳</div>
            <h3>No payments found</h3>
            <p>No matching payments found.</p>
          </div>
        </ng-template>
      </section>

      <!-- CANCEL CONFIRMATION MODAL -->
      <div *ngIf="cancelTargetRide" class="modal-backdrop" (click)="closeCancelModal()">
        <div class="modal-dialog" (click)="$event.stopPropagation()">
          <h3>Cancel ride?</h3>
          <p>Cancel this ride? We'll let your driver know.</p>
          <div class="modal-actions">
            <button type="button" class="btn-cancel" (click)="closeCancelModal()">Keep ride</button>
            <button type="button" class="btn-confirm-cancel" [disabled]="cancelBusy" (click)="confirmCancelRide()">
              {{ cancelBusy ? 'Cancelling...' : 'Yes, cancel' }}
            </button>
          </div>
        </div>
      </div>

      <!-- RATE DRIVER MODAL -->
      <div *ngIf="ratingTargetRide" class="modal-backdrop" (click)="closeRatingModal()">
        <div class="modal-dialog rating-dialog" (click)="$event.stopPropagation()">
          <h3>Rate {{ ratingTargetRide.driverName }}</h3>
          <p>How was your experience on this ride?</p>
          <div class="stars-picker">
            <button
              *ngFor="let s of [1, 2, 3, 4, 5]"
              type="button"
              class="star-btn"
              [class.selected]="s <= selectedStars"
              (click)="selectedStars = s"
            >
              ★
            </button>
          </div>
          <textarea
            [(ngModel)]="ratingFeedback"
            placeholder="Add comments (optional)..."
            rows="3"
            class="feedback-textarea"
          ></textarea>
          <div class="modal-actions">
            <button type="button" class="btn-cancel" (click)="closeRatingModal()">Cancel</button>
            <button type="button" class="btn-submit-rating" [disabled]="ratingBusy || selectedStars === 0" (click)="submitRating()">
              {{ ratingBusy ? 'Submitting...' : 'Submit rating' }}
            </button>
          </div>
        </div>
      </div>

      <!-- PAYMENT FILTER POPOVER / BOTTOM-SHEET MODAL -->
      <div *ngIf="showPaymentFilterModal()" class="modal-backdrop" (click)="showPaymentFilterModal.set(false)">
        <div class="modal-dialog filter-dialog" (click)="$event.stopPropagation()">
          <div class="filter-modal-head">
            <div class="fmh-left">
              <app-rs-icon name="filter" [size]="18" color="#12b76a"></app-rs-icon>
              <h3>Filter payments</h3>
            </div>
            <button type="button" class="fm-close-btn" (click)="showPaymentFilterModal.set(false)">✕</button>
          </div>

          <div class="filter-modal-content">
            <div class="filter-sec">
              <label class="filter-sec-label">Status</label>
              <div class="filter-pill-group">
                <button
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentStatus === 'all'"
                  (click)="tempPaymentStatus = 'all'"
                >All</button>
                <button
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentStatus === 'completed'"
                  (click)="tempPaymentStatus = 'completed'"
                >Completed</button>
                <button
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentStatus === 'pending'"
                  (click)="tempPaymentStatus = 'pending'"
                >Pending</button>
              </div>
            </div>

            <div class="filter-sec">
              <label class="filter-sec-label">Payment method</label>
              <div class="filter-pill-group">
                <button
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentMethod === 'all'"
                  (click)="tempPaymentMethod = 'all'"
                >All</button>
                <button
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentMethod === 'cash'"
                  (click)="tempPaymentMethod = 'cash'"
                >Cash</button>
                <button
                  *ngIf="walletEnabled"
                  type="button"
                  class="filter-pill"
                  [class.active]="tempPaymentMethod === 'wallet'"
                  (click)="tempPaymentMethod = 'wallet'"
                >Wallet</button>
              </div>
            </div>
          </div>

          <div class="filter-modal-foot">
            <button type="button" class="btn-filter-reset" (click)="resetPaymentFilters()">Reset</button>
            <button type="button" class="btn-filter-apply" (click)="applyPaymentFilters()">Apply</button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }

    .history-page {
      max-width: 900px;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
      font-family: inherit;
    }

    .page-header {
      margin-bottom: 1.25rem;
    }

    .header-titles h1 {
      font-size: 1.75rem;
      font-weight: 800;
      color: #111827;
      margin: 0;
      letter-spacing: -0.02em;
    }

    .subtitle {
      color: #6b7280;
      font-size: 0.95rem;
      margin: 0.25rem 0 0;
    }

    /* Summary Strip */
    .summary-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }

    .stat-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 999px;
      padding: 0.5rem 1rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: #15803d;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }

    .chip-icon {
      font-size: 1rem;
    }

    /* Activity Chart Card */
    .activity-card {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      padding: 1rem 1.25rem;
      margin-bottom: 1.5rem;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }

    .chart-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 0.75rem;
    }

    .chart-toggle-group, .chart-range-group {
      display: flex;
      background: #f3f4f6;
      padding: 3px;
      border-radius: 999px;
      gap: 2px;
    }

    .chart-pill, .range-pill {
      background: transparent;
      border: none;
      padding: 5px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      color: #4b5563;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .chart-pill.active, .range-pill.active {
      background: #ffffff;
      color: #12b76a;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    }

    .chart-canvas-wrapper {
      position: relative;
      height: 160px;
      width: 100%;
    }

    /* Search Bar */
    .search-box-wrap {
      margin-bottom: 1.25rem;
    }

    .search-input-box {
      display: flex;
      align-items: center;
      background: #ffffff;
      border: 1.5px solid #e5e7eb;
      border-radius: 999px;
      padding: 0.6rem 1rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
      transition: border-color 0.2s, box-shadow 0.2s;
    }

    .search-input-box:focus-within {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }

    .search-icon {
      color: #9ca3af;
      margin-right: 0.5rem;
    }

    .search-input {
      flex: 1;
      border: none;
      outline: none;
      font-size: 0.95rem;
      color: #1f2937;
      background: transparent;
    }

    .clear-search-btn {
      background: none;
      border: none;
      color: #9ca3af;
      cursor: pointer;
      font-size: 1rem;
      padding: 0 0.25rem;
    }

    /* Tabs */
    .tab-bar {
      display: flex;
      border-bottom: 2px solid #f3f4f6;
      margin-bottom: 1.25rem;
      gap: 1.5rem;
    }

    .tab-btn {
      position: relative;
      background: none;
      border: none;
      padding: 0.75rem 0.25rem;
      font-size: 1rem;
      font-weight: 600;
      color: #6b7280;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      transition: color 0.15s;
    }

    .tab-btn:hover {
      color: #111827;
    }

    .tab-btn.active {
      color: #12b76a;
    }

    .tab-btn.active::after {
      content: '';
      position: absolute;
      bottom: -2px;
      left: 0;
      right: 0;
      height: 2px;
      background: #12b76a;
      border-radius: 2px;
    }

    .count-badge {
      background: #f3f4f6;
      color: #4b5563;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .tab-btn.active .count-badge {
      background: #dcfce7;
      color: #15803d;
    }

    /* Filters Row & PDF Export */
    .filter-actions-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }

    .filter-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .filter-pill, .date-pill {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 999px;
      padding: 0.4rem 0.9rem;
      font-size: 0.85rem;
      font-weight: 500;
      color: #4b5563;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .filter-pill:hover, .date-pill:hover {
      background: #f9fafb;
    }

    .filter-pill.active, .date-pill.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
      box-shadow: 0 2px 4px rgba(18, 183, 106, 0.2);
    }

    .pdf-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      border: 1.5px solid #12b76a;
      color: #12b76a;
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .pdf-btn:hover:not(:disabled) {
      background: #f0fdf4;
    }

    .pdf-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
      border-color: #d1d5db;
      color: #9ca3af;
    }

    /* Cards */
    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .history-card {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 1.15rem;
      box-shadow: 0 1px 4px rgba(0,0,0,0.03);
      transition: transform 0.15s, box-shadow 0.15s;
    }

    .history-card:hover {
      box-shadow: 0 4px 12px rgba(0,0,0,0.06);
    }

    .card-active {
      border-left: 4px solid #12b76a;
      background: #fcfdfd;
    }

    .card-header-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.6rem;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.78rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      letter-spacing: 0.02em;
    }

    .completed-pill {
      background: #dcfce7;
      color: #15803d;
    }

    .cancelled-pill {
      background: #fee2e2;
      color: #b91c1c;
    }

    .requested-pill {
      background: #fef3c7;
      color: #b45309;
    }

    .confirmed-pill {
      background: #dcfce7;
      color: #15803d;
    }

    .arriving-pill {
      background: #dbeafe;
      color: #1d4ed8;
    }

    .inprogress-pill {
      background: #eff6ff;
      color: #2563eb;
      border: 1px solid #bfdbfe;
    }

    .pulse-dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #2563eb;
      box-shadow: 0 0 0 rgba(37, 99, 235, 0.4);
      animation: pulseAnim 1.8s infinite;
    }

    @keyframes pulseAnim {
      0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.7); }
      70% { transform: scale(1); box-shadow: 0 0 0 8px rgba(37, 99, 235, 0); }
      100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
    }

    .card-date {
      font-size: 0.8rem;
      color: #6b7280;
    }

    .card-route-row {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }

    .loc-pin {
      font-size: 1rem;
      line-height: 1.3;
    }

    .route-text {
      font-size: 0.95rem;
      font-weight: 600;
      color: #1f2937;
      line-height: 1.35;
    }

    .card-meta-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.85rem;
      color: #4b5563;
      margin-bottom: 0.75rem;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .driver-info {
      color: #4b5563;
    }

    .no-charge-chip {
      background: #f3f4f6;
      color: #6b7280;
      font-size: 0.75rem;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
    }

    .card-cancel-reason {
      font-size: 0.82rem;
      color: #991b1b;
      background: #fef2f2;
      padding: 0.4rem 0.75rem;
      border-radius: 6px;
      margin-top: 0.25rem;
    }

    .reason-label {
      font-weight: 600;
    }

    .card-footer-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 0.5rem;
      border-top: 1px dashed #f3f4f6;
      margin-top: 0.5rem;
      font-size: 0.875rem;
    }

    .fare-info {
      color: #374151;
    }

    .rating-info {
      color: #d97706;
      font-weight: 600;
      font-size: 0.82rem;
    }

    .rate-driver-btn {
      background: #fef3c7;
      border: 1px solid #fde68a;
      color: #b45309;
      font-size: 0.78rem;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      cursor: pointer;
      transition: background 0.15s;
    }

    .rate-driver-btn:hover {
      background: #fde68a;
    }

    .card-action-row {
      margin-top: 0.5rem;
      text-align: right;
    }

    .card-link {
      font-size: 0.85rem;
      font-weight: 600;
      color: #12b76a;
      text-decoration: none;
    }

    .card-link:hover {
      text-decoration: underline;
    }

    /* Active Actions Row */
    .active-actions-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin-top: 0.75rem;
      padding-top: 0.75rem;
      border-top: 1px solid #f3f4f6;
      flex-wrap: wrap;
    }

    .act-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      min-height: 44px;
      white-space: nowrap;
      transition: all 0.15s ease;
    }

    .primary-act {
      background: #12b76a;
      border: none;
      color: #ffffff;
    }

    .primary-act:hover {
      background: #0ea35d;
    }

    .outline-act {
      background: #ffffff;
      border: 1.5px solid #d1d5db;
      color: #374151;
    }

    .outline-act:hover {
      background: #f9fafb;
      border-color: #9ca3af;
    }

    .danger-act {
      background: transparent;
      border: 1.5px solid #fca5a5;
      color: #dc2626;
      margin-left: auto;
    }

    .danger-act:hover {
      background: #fee2e2;
    }

    /* Payments Tab Details */
    .payment-summary-strip {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 0.75rem 1rem;
      margin-bottom: 1.25rem;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      font-size: 0.88rem;
      color: #374151;
      flex-wrap: wrap;
    }

    .sum-sep {
      color: #d1d5db;
    }

    /* Single-row Payments Toolbar */
    .payments-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 1rem;
      background: #ffffff;
      padding: 0.5rem 0.75rem;
      border-radius: 16px;
      border: 1px solid #eef2f6;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
    }
    .toolbar-left, .toolbar-center, .toolbar-right {
      display: flex;
      align-items: center;
    }
    .toolbar-select {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      color: #334155;
      font-size: 0.85rem;
      font-weight: 600;
      border-radius: 999px;
      padding: 6px 12px;
      outline: none;
      cursor: pointer;
      min-height: 44px;
      transition: all 0.15s ease;
    }
    .toolbar-select:focus {
      border-color: #12b76a;
    }
    .toolbar-filter-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
      min-height: 44px;
      white-space: nowrap;
      transition: all 0.15s ease;
    }
    .toolbar-filter-btn:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .toolbar-filter-btn.has-active {
      background: #e8faf3;
      border-color: #12b76a;
      color: #12b76a;
    }
    .filter-count-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.72rem;
      font-weight: 800;
      border-radius: 999px;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
    }
    .toolbar-pdf-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #12b76a;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
      min-height: 44px;
      transition: all 0.15s ease;
      white-space: nowrap;
    }
    .toolbar-pdf-btn:hover:not(:disabled) {
      background: #0ea25d;
    }
    .toolbar-pdf-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .filter-dialog {
      max-width: 400px;
      width: 90%;
      padding: 1.5rem;
      border-radius: 20px;
      background: #ffffff;
    }
    .filter-modal-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
    }
    .fmh-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .fmh-left h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }
    .fm-close-btn {
      background: none;
      border: none;
      font-size: 1.1rem;
      color: #94a3b8;
      cursor: pointer;
    }
    .filter-modal-content {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
      margin-bottom: 1.5rem;
    }
    .filter-sec-label {
      display: block;
      font-size: 0.85rem;
      font-weight: 700;
      color: #475569;
      margin-bottom: 0.5rem;
    }
    .filter-pill-group {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .filter-modal-foot {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
    }
    .btn-filter-reset {
      background: transparent;
      border: 1.5px solid #e2e8f0;
      color: #64748b;
      border-radius: 999px;
      padding: 8px 18px;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
      min-height: 44px;
    }
    .btn-filter-reset:hover {
      background: #f1f5f9;
      color: #334155;
    }
    .btn-filter-apply {
      background: #12b76a;
      border: none;
      color: #ffffff;
      border-radius: 999px;
      padding: 8px 24px;
      font-size: 0.9rem;
      font-weight: 700;
      cursor: pointer;
      min-height: 44px;
    }
    .btn-filter-apply:hover {
      background: #0ea25d;
    }

    .filters-row-wrap {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }

    .date-strip-actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .date-strip {
      display: flex;
      gap: 0.35rem;
    }

    .pmt-amount {
      font-size: 1.1rem;
      font-weight: 700;
      color: #111827;
    }

    .ride-id-tag {
      font-family: monospace;
      font-size: 0.8rem;
      color: #6b7280;
    }

    /* Pagination */
    .pagination-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1rem 0 0.5rem;
    }

    .page-nav-btn {
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 999px;
      padding: 0.45rem 1.1rem;
      font-size: 0.85rem;
      font-weight: 600;
      color: #374151;
      cursor: pointer;
      transition: background 0.15s;
    }

    .page-nav-btn:hover:not(:disabled) {
      background: #f3f4f6;
    }

    .page-nav-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .page-indicator {
      font-size: 0.85rem;
      color: #6b7280;
      font-weight: 500;
    }

    /* Empty State */
    .empty-state-box {
      text-align: center;
      padding: 3rem 1.5rem;
      background: #ffffff;
      border: 1px dashed #d1d5db;
      border-radius: 14px;
      color: #6b7280;
    }

    .empty-icon {
      font-size: 2.5rem;
      margin-bottom: 0.75rem;
    }

    .empty-state-box h3 {
      font-size: 1.15rem;
      font-weight: 700;
      color: #374151;
      margin: 0 0 0.25rem;
    }

    .empty-state-box p {
      font-size: 0.9rem;
      margin: 0;
    }

    /* Modals */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 1rem;
    }

    .modal-dialog {
      background: #ffffff;
      border-radius: 16px;
      padding: 1.5rem;
      max-width: 400px;
      width: 100%;
      box-shadow: 0 10px 25px rgba(0,0,0,0.15);
    }

    .modal-dialog h3 {
      margin: 0 0 0.5rem;
      font-size: 1.25rem;
      color: #111827;
    }

    .modal-dialog p {
      margin: 0 0 1.25rem;
      color: #4b5563;
      font-size: 0.95rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
    }

    .btn-cancel {
      background: #f3f4f6;
      border: none;
      padding: 8px 16px;
      border-radius: 999px;
      font-weight: 600;
      color: #374151;
      cursor: pointer;
    }

    .btn-confirm-cancel {
      background: #dc2626;
      border: none;
      padding: 8px 16px;
      border-radius: 999px;
      font-weight: 600;
      color: #ffffff;
      cursor: pointer;
    }

    /* Rating Modal */
    .stars-picker {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1rem;
      font-size: 2rem;
    }

    .star-btn {
      background: none;
      border: none;
      font-size: 2rem;
      color: #d1d5db;
      cursor: pointer;
      line-height: 1;
      padding: 0;
      transition: color 0.15s;
    }

    .star-btn.selected {
      color: #f59e0b;
    }

    .feedback-textarea {
      width: 100%;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      padding: 0.5rem;
      font-family: inherit;
      font-size: 0.9rem;
      margin-bottom: 1rem;
      box-sizing: border-box;
    }

    .btn-submit-rating {
      background: #12b76a;
      border: none;
      padding: 8px 18px;
      border-radius: 999px;
      font-weight: 600;
      color: #ffffff;
      cursor: pointer;
    }

    .btn-submit-rating:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `]
})
export class HistoryComponent implements OnInit, OnDestroy, AfterViewInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private signalR = inject(SignalRService);
  private auth = inject(AuthService);

  @ViewChild('chartCanvas') chartCanvasRef!: ElementRef<HTMLCanvasElement>;
  private chartInstance: Chart | null = null;
  private signalRSub?: Subscription;

  activeTab: 'rides' | 'payments' = 'rides';
  searchQuery: string = '';

  rideFilter: 'all' | 'completed' | 'cancelled' | 'active' = 'all';
  paymentFilter: 'all' | 'cash' | 'wallet' | 'completed' | 'pending' = 'all';
  paymentDateRange: 'week' | 'month' | 'all' = 'all';

  showPaymentFilterModal = signal(false);
  paymentStatusFilter: 'all' | 'completed' | 'pending' = 'all';
  paymentMethodFilter: 'all' | 'cash' | 'wallet' = 'all';
  tempPaymentStatus: 'all' | 'completed' | 'pending' = 'all';
  tempPaymentMethod: 'all' | 'cash' | 'wallet' = 'all';
  walletEnabled: boolean = true;

  get activePaymentFilterCount(): number {
    let count = 0;
    if (this.paymentStatusFilter !== 'all') count++;
    if (this.paymentMethodFilter !== 'all') count++;
    return count;
  }

  openPaymentFilterModal(): void {
    this.tempPaymentStatus = this.paymentStatusFilter;
    this.tempPaymentMethod = this.paymentMethodFilter;
    this.showPaymentFilterModal.set(true);
  }

  resetPaymentFilters(): void {
    this.tempPaymentStatus = 'all';
    this.tempPaymentMethod = 'all';
    this.paymentStatusFilter = 'all';
    this.paymentMethodFilter = 'all';
    this.paymentFilter = 'all';
    this.showPaymentFilterModal.set(false);
  }

  applyPaymentFilters(): void {
    this.paymentStatusFilter = this.tempPaymentStatus;
    this.paymentMethodFilter = this.tempPaymentMethod;
    this.showPaymentFilterModal.set(false);
  }

  chartMetric: 'rides' | 'spent' = 'rides';
  chartRange: 'week' | 'month' | 'all' = 'week';

  currentRidePage: number = 1;
  ridesPerPage: number = 10;

  cancelTargetRide: HistoryRideItem | null = null;
  cancelBusy = false;

  ratingTargetRide: HistoryRideItem | null = null;
  selectedStars = 5;
  ratingFeedback = '';
  ratingBusy = false;

  stats: UserStats = {
    totalRides: 4,
    completedRides: 3,
    totalSpent: 449,
    avgRating: 4.3,
    totalRatingsGiven: 3,
    ridesThisMonth: 2,
    spentThisMonth: 331,
    memberSince: '2026-11-01'
  };

  allRides: HistoryRideItem[] = [
    {
      id: 'RS-2026-0041',
      sourceAddress: 'Faizabad Interchange, Islamabad',
      destinationAddress: 'F-10 Markaz, Islamabad',
      distanceKm: 7.6,
      driverName: 'Muhammad Ali',
      vehicleInfo: 'Car (ABC-1234)',
      status: 'Completed',
      fareAmount: 187,
      paymentMethod: 'Cash',
      rating: 4,
      createdAt: '2026-11-14T03:15:00Z',
      completedAt: '2026-11-14T03:40:00Z'
    },
    {
      id: 'RS-2026-0038',
      sourceAddress: 'I-8 Markaz, Islamabad',
      destinationAddress: 'Blue Area, Islamabad',
      distanceKm: 5.2,
      driverName: 'Ahmad Hassan',
      vehicleInfo: 'Bike (KHI-9988)',
      status: 'Completed',
      fareAmount: 144,
      paymentMethod: 'Wallet',
      rating: 5,
      createdAt: '2026-11-12T03:30:00Z',
      completedAt: '2026-11-12T03:55:00Z'
    },
    {
      id: 'RS-2026-0035',
      sourceAddress: 'Commercial Market, Rawalpindi',
      destinationAddress: 'Blue Area, Islamabad',
      distanceKm: 14.8,
      driverName: 'Usman Tariq',
      vehicleInfo: 'Car (ISB-772)',
      status: 'Cancelled',
      fareAmount: 0,
      cancelReason: 'Driver cancelled — flat tyre',
      createdAt: '2026-11-10T04:00:00Z'
    },
    {
      id: 'RS-2026-0029',
      sourceAddress: 'Zero Point, Islamabad',
      destinationAddress: 'Saddar, Rawalpindi',
      distanceKm: 11.4,
      driverName: 'Sara Ahmed',
      vehicleInfo: 'Car (RI-4431)',
      status: 'Completed',
      fareAmount: 118,
      paymentMethod: 'Cash',
      rating: 4,
      createdAt: '2026-11-08T03:00:00Z',
      completedAt: '2026-11-08T03:30:00Z'
    }
  ];

  allPayments: HistoryPaymentItem[] = [
    {
      id: 'PMT-0041',
      rideId: '#RS-2026-0041',
      route: 'Faizabad → F-10 Markaz',
      driverName: 'Muhammad Ali',
      amount: 187,
      currency: 'PKR',
      method: 'Cash',
      status: 'Completed',
      createdAt: '2026-11-14T03:40:00Z'
    },
    {
      id: 'PMT-0038',
      rideId: '#RS-2026-0038',
      route: 'I-8 Markaz → Blue Area',
      driverName: 'Ahmad Hassan',
      amount: 144,
      currency: 'PKR',
      method: 'Wallet',
      status: 'Completed',
      createdAt: '2026-11-12T03:55:00Z'
    },
    {
      id: 'PMT-0029',
      rideId: '#RS-2026-0029',
      route: 'Zero Point → Saddar',
      driverName: 'Sara Ahmed',
      amount: 118,
      currency: 'PKR',
      method: 'Cash',
      status: 'Completed',
      createdAt: '2026-11-08T03:30:00Z'
    }
  ];

  ngOnInit(): void {
    // Process query params
    this.route.queryParams.subscribe(params => {
      if (params['tab'] === 'payments') {
        this.activeTab = 'payments';
      } else if (params['tab'] === 'rides') {
        this.activeTab = 'rides';
      }

      if (params['status'] === 'Active' || params['filter'] === 'active') {
        this.rideFilter = 'active';
      }
    });

    this.fetchUserStats();
    this.fetchHistoryFromApi();
    this.initSignalR();
  }

  ngAfterViewInit(): void {
    this.loadChartData();
  }

  ngOnDestroy(): void {
    if (this.signalRSub) {
      this.signalRSub.unsubscribe();
    }
    if (this.chartInstance) {
      this.chartInstance.destroy();
    }
  }

  private initSignalR(): void {
    try {
      this.signalR.connect().catch(() => {});
      this.signalRSub = this.signalR.status$.subscribe((ev: RideStatusEvent) => {
        if (!ev || !ev.rideId) return;
        const target = this.allRides.find(r => r.id === ev.rideId);
        if (target) {
          target.status = ev.status;
          this.stats.totalRides = this.allRides.length;
        } else {
          // If a new ride status arrived, reload API
          this.fetchHistoryFromApi();
        }
      });
      this.signalRSub.add(
        this.signalR.rideHistoryUpdated$.subscribe(() => {
          this.fetchUserStats();
          this.fetchHistoryFromApi();
        })
      );
      this.signalRSub.add(
        this.signalR.rideCompleted$.subscribe(() => {
          this.fetchUserStats();
          this.fetchHistoryFromApi();
        })
      );
      this.signalRSub.add(
        this.signalR.rideCancelled$.subscribe(() => {
          this.fetchUserStats();
          this.fetchHistoryFromApi();
        })
      );
      this.signalRSub.add(
        this.signalR.rideRated$.subscribe(() => {
          this.fetchHistoryFromApi();
        })
      );
    } catch {
      // ignore
    }
  }

  fetchUserStats(): void {
    this.http.get<UserStats>(`${environment.apiUrl}/users/me/stats`).subscribe({
      next: (res) => {
        if (res) {
          this.stats = {
            ...this.stats,
            ...res
          };
        }
      },
      error: () => {}
    });
  }

  fetchHistoryFromApi(): void {
    this.http.get<any>(`${environment.apiUrl}/history/search?q=`).subscribe({
      next: (res) => {
        if (res && res.rides && res.rides.length > 0) {
          const fetchedRides: HistoryRideItem[] = res.rides.map((r: any) => ({
            id: r.id,
            sourceAddress: r.sourceAddress,
            destinationAddress: r.destinationAddress,
            distanceKm: r.distanceKm,
            driverName: r.driverName,
            driverId: r.driverId,
            vehicleInfo: r.vehicleInfo,
            status: r.status,
            fareAmount: r.fareAmount,
            paymentMethod: formatPaymentMethod(r.paymentMethod),
            rating: r.rating,
            cancelReason: r.cancelReason,
            createdAt: r.createdAt,
            completedAt: r.completedAt,
            scheduledDepartureTime: r.scheduledDepartureTime,
            travelDate: r.travelDate
          }));
          this.allRides = fetchedRides;
        }
        if (res && res.payments && res.payments.length > 0) {
          const fetchedPmts: HistoryPaymentItem[] = res.payments.map((p: any) => ({
            id: p.id,
            rideId: `#${p.rideId.slice(0, 8)}`,
            route: p.route,
            driverName: p.driverName,
            amount: p.amount,
            currency: p.currency,
            method: formatPaymentMethod(p.method),
            status: p.status,
            createdAt: p.createdAt
          }));
          this.allPayments = fetchedPmts;
        }
      },
      error: () => {}
    });
  }

  // --- CHART METHODS (CHANGE 1C) ---
  setChartMetric(metric: 'rides' | 'spent'): void {
    this.chartMetric = metric;
    this.loadChartData();
  }

  setChartRange(range: 'week' | 'month' | 'all'): void {
    this.chartRange = range;
    this.loadChartData();
  }

  loadChartData(): void {
    this.http.get<{ labels: string[]; rides: number[]; spent: number[] }>(
      `${environment.apiUrl}/history/chart?range=${this.chartRange}`
    ).subscribe({
      next: (res) => {
        this.renderChart(res.labels, this.chartMetric === 'rides' ? res.rides : res.spent);
      },
      error: () => {
        // Fallback demo data
        const fallbackLabels = this.chartRange === 'week'
          ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
          : this.chartRange === 'month'
          ? ['Week 1', 'Week 2', 'Week 3', 'Week 4']
          : ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
        const fallbackData = this.chartMetric === 'rides'
          ? (this.chartRange === 'week' ? [0, 1, 0, 1, 0, 1, 0] : [1, 1, 1, 1])
          : (this.chartRange === 'week' ? [0, 118, 0, 144, 0, 187, 0] : [118, 0, 144, 187]);
        this.renderChart(fallbackLabels, fallbackData);
      }
    });
  }

  private renderChart(labels: string[], dataValues: number[]): void {
    if (!this.chartCanvasRef?.nativeElement) return;
    const ctx = this.chartCanvasRef.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.chartInstance) {
      this.chartInstance.destroy();
    }

    const isRides = this.chartMetric === 'rides';
    this.chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: isRides ? 'Rides' : 'Spent (PKR)',
          data: dataValues,
          backgroundColor: '#12b76a',
          hoverBackgroundColor: '#0ea35d',
          borderRadius: 6,
          borderSkipped: false,
          barPercentage: 0.55
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => isRides ? ` ${item.raw} ride(s)` : ` PKR ${item.raw}`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { size: 11, family: 'inherit' }, color: '#6b7280' }
          },
          y: {
            beginAtZero: true,
            ticks: {
              font: { size: 11, family: 'inherit' },
              color: '#6b7280',
              stepSize: isRides ? 1 : undefined
            },
            grid: { color: '#f3f4f6' }
          }
        }
      }
    });
  }

  // --- PDF EXPORT METHODS (CHANGE 1D) ---
  exportRidesPdf(): void {
    if (this.filteredRides.length === 0) return;
    const doc = new jsPDF();
    const u = this.auth.currentUser();
    const userName = u ? `${u.firstName} ${u.lastName}`.trim() : 'Fatima Noor';
    const nowFormatted = formatRideDateTime(new Date());
    const filterLabel = this.rideFilter.charAt(0).toUpperCase() + this.rideFilter.slice(1);
    const todayStr = new Date().toISOString().slice(0, 10);

    // Header
    doc.setFontSize(20);
    doc.setTextColor(18, 183, 106);
    doc.text('RideShare.pk', 14, 18);

    doc.setFontSize(14);
    doc.setTextColor(31, 41, 55);
    doc.text('Ride History Statement', 14, 27);

    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text(`User: ${userName}  ·  Filter: ${filterLabel}  ·  Generated: ${nowFormatted}`, 14, 34);

    // Rows
    let totalFare = 0;
    const rows = this.filteredRides.map((r, i) => {
      totalFare += (r.fareAmount || 0);
      return [
        (i + 1).toString(),
        this.getFormattedDateTime(r),
        `${r.sourceAddress} -> ${r.destinationAddress}`,
        r.driverName,
        r.vehicleInfo,
        `PKR ${r.fareAmount}`,
        this.getStatusDisplay(r.status)
      ];
    });

    autoTable(doc, {
      startY: 40,
      head: [['#', 'Date & Time', 'Route', 'Driver', 'Vehicle', 'Fare', 'Status']],
      body: rows,
      foot: [['', '', '', '', 'Total Fare:', `PKR ${totalFare}`, '']],
      theme: 'striped',
      headStyles: { fillColor: [18, 183, 106], textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [240, 253, 244], textColor: [21, 128, 61], fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 3 }
    });

    doc.save(`rideshare-rides-${todayStr}.pdf`);
  }

  exportPaymentsPdf(): void {
    if (this.filteredPayments.length === 0) return;
    const doc = new jsPDF();
    const u = this.auth.currentUser();
    const userName = u ? `${u.firstName} ${u.lastName}`.trim() : 'Fatima Noor';
    const nowFormatted = formatRideDateTime(new Date());
    const filterLabel = this.paymentFilter.charAt(0).toUpperCase() + this.paymentFilter.slice(1);
    const todayStr = new Date().toISOString().slice(0, 10);

    // Header
    doc.setFontSize(20);
    doc.setTextColor(18, 183, 106);
    doc.text('RideShare.pk', 14, 18);

    doc.setFontSize(14);
    doc.setTextColor(31, 41, 55);
    doc.text('Payment Activity Statement', 14, 27);

    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text(`User: ${userName}  ·  Filter: ${filterLabel}  ·  Generated: ${nowFormatted}`, 14, 34);

    // Rows
    let totalPaid = 0;
    const rows = this.filteredPayments.map((p, i) => {
      totalPaid += (p.amount || 0);
      return [
        (i + 1).toString(),
        this.getFormattedDateTime(p),
        p.route,
        p.driverName,
        this.getPaymentMethod(p.method),
        `PKR ${p.amount}`,
        p.status
      ];
    });

    autoTable(doc, {
      startY: 40,
      head: [['#', 'Date & Time', 'Route', 'Recipient', 'Method', 'Amount', 'Status']],
      body: rows,
      foot: [['', '', '', '', 'Total Paid:', `PKR ${totalPaid}`, '']],
      theme: 'striped',
      headStyles: { fillColor: [18, 183, 106], textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [240, 253, 244], textColor: [21, 128, 61], fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 3 }
    });

    doc.save(`rideshare-payments-${todayStr}.pdf`);
  }

  // --- ACTIONS & MODALS ---
  openCancelModal(ride: HistoryRideItem): void {
    this.cancelTargetRide = ride;
  }

  closeCancelModal(): void {
    this.cancelTargetRide = null;
    this.cancelBusy = false;
  }

  confirmCancelRide(): void {
    if (!this.cancelTargetRide) return;
    this.cancelBusy = true;
    const rideId = this.cancelTargetRide.id;
    this.http.post(`${environment.apiUrl}/api/v1/rides/${rideId}/cancel`, {
      reason: 'Cancelled by passenger via History'
    }).subscribe({
      next: () => {
        if (this.cancelTargetRide) {
          this.cancelTargetRide.status = 'Cancelled';
          this.cancelTargetRide.cancelReason = 'Cancelled by passenger';
        }
        this.closeCancelModal();
      },
      error: () => {
        // Fallback updates in memory for responsive UX
        if (this.cancelTargetRide) {
          this.cancelTargetRide.status = 'Cancelled';
          this.cancelTargetRide.cancelReason = 'Cancelled by passenger';
        }
        this.closeCancelModal();
      }
    });
  }

  openRatingModal(ride: HistoryRideItem): void {
    this.ratingTargetRide = ride;
    this.selectedStars = 5;
    this.ratingFeedback = '';
  }

  closeRatingModal(): void {
    this.ratingTargetRide = null;
    this.ratingBusy = false;
  }

  submitRating(): void {
    if (!this.ratingTargetRide) return;
    this.ratingBusy = true;
    const body = {
      rideId: this.ratingTargetRide.id,
      toUserId: this.ratingTargetRide.driverId || '00000000-0000-0000-0000-000000000001',
      stars: this.selectedStars,
      review: this.ratingFeedback
    };

    this.http.post(`${environment.apiUrl}/api/v1/ratings`, body).subscribe({
      next: () => {
        if (this.ratingTargetRide) {
          this.ratingTargetRide.rating = this.selectedStars;
        }
        this.closeRatingModal();
      },
      error: () => {
        // Fallback update in-memory
        if (this.ratingTargetRide) {
          this.ratingTargetRide.rating = this.selectedStars;
        }
        this.closeRatingModal();
      }
    });
  }

  // --- FILTER & TABS ---
  setActiveTab(tab: 'rides' | 'payments'): void {
    this.activeTab = tab;
  }

  setRideFilter(filter: 'all' | 'completed' | 'cancelled' | 'active'): void {
    this.rideFilter = filter;
    this.currentRidePage = 1;
  }

  setPaymentFilter(filter: 'all' | 'cash' | 'wallet' | 'completed' | 'pending'): void {
    this.paymentFilter = filter;
  }

  setPaymentDateRange(range: 'week' | 'month' | 'all'): void {
    this.paymentDateRange = range;
  }

  onSearchChange(): void {
    this.currentRidePage = 1;
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.currentRidePage = 1;
  }

  countRides(filter: 'all' | 'completed' | 'cancelled' | 'active'): number {
    if (filter === 'all') return this.allRides.length;
    if (filter === 'completed') return this.allRides.filter(r => r.status === 'Completed').length;
    if (filter === 'cancelled') return this.allRides.filter(r => r.status === 'Cancelled').length;
    return this.allRides.filter(r => this.isActiveRide(r)).length;
  }

  get firstActiveRide(): HistoryRideItem | undefined {
    return this.allRides.find(r => this.isActiveRide(r));
  }

  isActiveRide(ride: HistoryRideItem): boolean {
    const s = (ride.status || '').toLowerCase();
    return s.includes('requested') || s.includes('confirm') || s.includes('arriv') || s.includes('progress');
  }

  isInProgress(status?: string): boolean {
    return (status || '').toLowerCase().includes('progress');
  }

  getStatusDisplay(status?: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('requested')) return '● Requested';
    if (s.includes('confirm')) return '● Confirmed';
    if (s.includes('arriv')) return '● Driver arriving';
    if (s.includes('progress')) return '● In progress';
    if (s.includes('completed')) return '✓ Completed';
    if (s.includes('cancelled')) return '✕ Cancelled';
    return status || '';
  }

  getActiveStatusPillClass(status?: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('requested')) return 'requested-pill';
    if (s.includes('confirm')) return 'confirmed-pill';
    if (s.includes('arriv')) return 'arriving-pill';
    if (s.includes('progress')) return 'inprogress-pill';
    return 'active-pill';
  }

  get filteredRides(): HistoryRideItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.allRides.filter(ride => {
      // Status filter
      if (this.rideFilter === 'completed' && ride.status !== 'Completed') return false;
      if (this.rideFilter === 'cancelled' && ride.status !== 'Cancelled') return false;
      if (this.rideFilter === 'active' && !this.isActiveRide(ride)) return false;

      // Query filter
      if (q) {
        const matchRoute = `${ride.sourceAddress} ${ride.destinationAddress}`.toLowerCase().includes(q);
        const matchDriver = (ride.driverName || '').toLowerCase().includes(q);
        const matchVehicle = (ride.vehicleInfo || '').toLowerCase().includes(q);
        const matchStatus = (ride.status || '').toLowerCase().includes(q);
        if (!matchRoute && !matchDriver && !matchVehicle && !matchStatus) return false;
      }
      return true;
    });
  }

  get paginatedRides(): HistoryRideItem[] {
    const list = this.filteredRides;
    const startIndex = (this.currentRidePage - 1) * this.ridesPerPage;
    return list.slice(startIndex, startIndex + this.ridesPerPage);
  }

  get totalRidePages(): number {
    return Math.ceil(this.filteredRides.length / this.ridesPerPage) || 1;
  }

  changeRidePage(page: number): void {
    if (page >= 1 && page <= this.totalRidePages) {
      this.currentRidePage = page;
    }
  }

  get filteredPayments(): HistoryPaymentItem[] {
    const q = this.searchQuery.trim().toLowerCase();
    const now = new Date();
    return this.allPayments.filter(pmt => {
      const methodNorm = formatPaymentMethod(pmt.method);

      // Status
      if (this.paymentStatusFilter === 'completed' && pmt.status !== 'Completed') return false;
      if (this.paymentStatusFilter === 'pending' && pmt.status !== 'Pending') return false;

      // Method
      if (this.paymentMethodFilter === 'cash' && methodNorm !== 'Cash') return false;
      if (this.paymentMethodFilter === 'wallet' && methodNorm !== 'Wallet') return false;

      // Date Range
      if (this.paymentDateRange === 'week') {
        const itemDate = new Date(pmt.createdAt);
        const diffMs = now.getTime() - itemDate.getTime();
        const diffDays = diffMs / (1000 * 60 * 60 * 24);
        if (diffDays > 7) return false;
      } else if (this.paymentDateRange === 'month') {
        const itemDate = new Date(pmt.createdAt);
        if (itemDate.getMonth() !== now.getMonth() || itemDate.getFullYear() !== now.getFullYear()) {
          return false;
        }
      }

      if (q) {
        const matchRoute = pmt.route.toLowerCase().includes(q);
        const matchDriver = pmt.driverName.toLowerCase().includes(q);
        const matchAmount = pmt.amount.toString().includes(q);
        const matchMethod = methodNorm.toLowerCase().includes(q);
        if (!matchRoute && !matchDriver && !matchAmount && !matchMethod) return false;
      }

      return true;
    });
  }

  getRideCardClass(ride: HistoryRideItem): string {
    if (this.isActiveRide(ride)) return 'card-active';
    if (ride.status === 'Completed') return 'card-completed';
    if (ride.status === 'Cancelled') return 'card-cancelled';
    return '';
  }

  getFormattedDateTime(item: HistoryRideItem | HistoryPaymentItem): string {
    const raw = (item as any).completedAt || (item as any).createdAt;
    return formatRideDateTime(raw);
  }

  getPaymentMethod(method?: string): string {
    return formatPaymentMethod(method);
  }
}
