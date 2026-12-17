import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

interface AdminRideItem {
  id: string;
  status: string;
  passengerName: string;
  passengerPhone: string;
  driverName: string;
  driverPhone: string;
  vehicle: string;
  origin: string;
  destination: string;
  selectedViaRouteLabel?: string;
  seatOccupancy?: string;
  fare: number;
  paymentMethod: string;
  genderPreference: string;
  createdAt: string;
  completedAt?: string;
  cancelledAt?: string;
}

interface RideSummary {
  total: number;
  active: number;
  completed: number;
  cancelled: number;
}

@Component({
  selector: 'app-admin-rides',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="rides-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Dispatch Command</span>
            <span class="section-chip green">Live Fleet Sync</span>
          </div>
          <h1 class="page-title">Rides &amp; Dispatch</h1>
          <p class="page-sub">View all rides, routes, and ride status.</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-export" (click)="exportPdf()">
            <app-rs-icon name="download" [size]="16"></app-rs-icon>
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      <!-- 3A. SUMMARY STRIP -->
      <div class="summary-strip">
        <div class="summary-card">
          <span class="sum-label">Total Rides</span>
          <strong class="sum-val">{{ summary().total }}</strong>
        </div>
        <div class="summary-card active-card">
          <span class="sum-label">Active</span>
          <strong class="sum-val">{{ summary().active }}</strong>
        </div>
        <div class="summary-card completed-card">
          <span class="sum-label">Completed</span>
          <strong class="sum-val">{{ summary().completed }}</strong>
        </div>
        <div class="summary-card cancelled-card">
          <span class="sum-label">Cancelled</span>
          <strong class="sum-val">{{ summary().cancelled }}</strong>
        </div>
      </div>

      <!-- 3A. CLEAN SINGLE-ROW TOOLBAR -->
      <div class="single-row-toolbar">
        <div class="search-box">
          <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onFilterChange()"
            placeholder="Search ride ID, name, or plate..."
            class="search-input"
          />
        </div>

        <div class="date-select-wrap" style="min-width:130px;">
          <app-rs-dropdown
            [options]="dateRangeOptions"
            [value]="dateRange"
            (valueChange)="dateRange = $event; onFilterChange()"
            placeholder="Date range"
          ></app-rs-dropdown>
        </div>

        <!-- Filter Popover Button -->
        <div class="popover-wrapper">
          <button type="button" class="btn-filter-pop" (click)="filterPopoverOpen.set(!filterPopoverOpen())">
            <app-rs-icon name="sliders" [size]="16"></app-rs-icon>
            <span>Filter</span>
            @if (selectedStatus() !== 'All' || selectedPayment() !== 'All') {
              <span class="filter-active-dot"></span>
            }
          </button>

          @if (filterPopoverOpen()) {
            <div class="popover-backdrop" (click)="filterPopoverOpen.set(false)"></div>
            <div class="popover-card">
              <div class="pop-group">
                <label class="pop-label">Status</label>
                <div class="pop-chip-row">
                  @for (st of ['All', 'Searching', 'Confirmed', 'InProgress', 'Completed', 'Cancelled']; track st) {
                    <button
                      type="button"
                      class="pop-chip"
                      [class.active]="selectedStatus() === st"
                      (click)="selectedStatus.set(st); onFilterChange()"
                    >
                      {{ st }}
                    </button>
                  }
                </div>
              </div>

              <div class="pop-group">
                <label class="pop-label">Payment Method</label>
                <div class="pop-chip-row">
                  @for (pm of ['All', 'Cash', 'Online payment']; track pm) {
                    <button
                      type="button"
                      class="pop-chip"
                      [class.active]="selectedPayment() === pm"
                      (click)="selectedPayment.set(pm); onFilterChange()"
                    >
                      {{ pm }}
                    </button>
                  }
                </div>
              </div>

              <div class="pop-footer">
                <button type="button" class="btn-pop-reset" (click)="resetFilters()">Reset</button>
                <button type="button" class="btn-pop-apply" (click)="filterPopoverOpen.set(false)">Apply</button>
              </div>
            </div>
          }
        </div>
      </div>

      <!-- Rides Table -->
      <div class="table-card">
        @if (loading() && rides().length === 0) {
          <div class="skeleton-list">
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
          </div>
        } @else if (rides().length === 0) {
          <div class="empty-state">
            <app-rs-icon name="car" [size]="48" color="#cbd5e1"></app-rs-icon>
            <h3>No rides match the criteria</h3>
            <p>Try modifying your search or filters to see other records.</p>
            <button type="button" class="btn-clear" (click)="resetFilters()">Reset filters</button>
          </div>
        } @else {
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Ride ID</th>
                  <th>Status</th>
                  <th>Passenger</th>
                  <th>Driver</th>
                  <th>Corridor &amp; Route</th>
                  <th>Fare &amp; Payment</th>
                  <th>Date &amp; Time (PKT)</th>
                  <th style="text-align: right;">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (ride of rides(); track ride.id) {
                  <tr (click)="openRideDetail(ride.id)" class="clickable-row">
                    <td>
                      <span class="ride-id-pill">#{{ ride.id.substring(0, 8) }}</span>
                    </td>
                    <td>
                      <span class="status-badge" [ngClass]="getStatusBadgeClass(ride.status)">
                        {{ ride.status }}
                      </span>
                    </td>
                    <td>
                      <div class="cell-primary">{{ ride.passengerName }}</div>
                      <div class="cell-sub">{{ ride.passengerPhone }}</div>
                    </td>
                    <td>
                      <div class="cell-primary">{{ ride.driverName }}</div>
                      <div class="cell-sub">{{ ride.vehicle }}</div>
                    </td>
                    <td>
                      <div class="route-cell">
                        <span>{{ ride.origin }}</span>
                        <span class="route-arrow">→</span>
                        <span>{{ ride.destination }}</span>
                      </div>
                      @if (ride.selectedViaRouteLabel) {
                        <div class="via-tag">{{ ride.selectedViaRouteLabel }}</div>
                      }
                    </td>
                    <td>
                      <div class="fare-val">PKR {{ ride.fare }}</div>
                      <span class="pay-method-badge">{{ ride.paymentMethod }}</span>
                    </td>
                    <td>
                      <div class="cell-primary">{{ formatTime(ride.createdAt) }}</div>
                    </td>
                    <td style="text-align: right;">
                      <button type="button" class="btn-inspect" (click)="$event.stopPropagation(); openRideDetail(ride.id)">
                        <app-rs-icon name="eye" [size]="14"></app-rs-icon>
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div class="table-pagination">
            <span class="page-meta">Showing {{ rides().length }} of {{ totalCount() }} rides</span>
            <div class="page-controls">
              <button
                type="button"
                class="page-btn"
                [disabled]="currentPage() <= 1"
                (click)="setPage(currentPage() - 1)"
              >
                Previous
              </button>
              <span class="current-page-text">Page {{ currentPage() }}</span>
              <button
                type="button"
                class="page-btn"
                [disabled]="rides().length < pageSize"
                (click)="setPage(currentPage() + 1)"
              >
                Next
              </button>
            </div>
          </div>
        }
      </div>

      <!-- 3B. COMPLETE RIDE INSPECTION DRAWER -->
      @if (selectedRide(); as r) {
        <div class="drawer-scrim" (click)="closeRideDetail()">
          <div class="ride-detail-panel" (click)="$event.stopPropagation()">
            <div class="detail-header">
              <div class="header-main">
                <span class="detail-id">Ride #{{ r.id.substring(0, 8) }}</span>
                <span class="status-badge" [ngClass]="getStatusBadgeClass(r.status)">{{ r.status }}</span>
                @if (r.completedViaTestSkip) {
                  <span style="margin-left:6px;padding:2px 8px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:700;white-space:nowrap;">Test Skip</span>
                }
              </div>
              <button type="button" class="close-x" (click)="closeRideDetail()">
                <app-rs-icon name="x" [size]="20"></app-rs-icon>
              </button>
            </div>

            <div class="detail-scrollable">
              <!-- Route & Mandatory Via-Path & Stops -->
              <div class="detail-section">
                <h3 class="section-heading">Route &amp; Commute Corridor</h3>
                <div class="corridor-box">
                  <div class="corridor-row">
                    <span class="corridor-dot start"></span>
                    <div>
                      <div class="point-label">Origin (Pickup)</div>
                      <div class="point-address">{{ r.route?.origin }}</div>
                    </div>
                  </div>

                  @if (r.selectedViaRouteLabel) {
                    <div class="corridor-row via-row">
                      <span class="corridor-dot via"></span>
                      <div>
                        <div class="point-label">Mandatory via-corridor</div>
                        <div class="point-address via-text">{{ r.selectedViaRouteLabel }}</div>
                      </div>
                    </div>
                  }

                  <!-- Mid-route stops -->
                  @if (r.stops && r.stops !== '[]') {
                    <div class="stops-box">
                      <span class="stops-label">Mid-route stops added:</span>
                      <div class="stops-list">{{ r.stops }}</div>
                    </div>
                  }

                  <div class="corridor-row">
                    <span class="corridor-dot end"></span>
                    <div>
                      <div class="point-label">Destination (Drop-off)</div>
                      <div class="point-address">{{ r.route?.destination }}</div>
                    </div>
                  </div>

                  <div class="corridor-meta">
                    <span>Distance: {{ r.route?.distanceKm }} km</span>
                    <span>Duration: ~{{ r.route?.durationMinutes }} mins</span>
                  </div>
                </div>
              </div>

              <!-- Seat & Gender Roster -->
              <div class="detail-section">
                <h3 class="section-heading">Seat &amp; Gender Roster</h3>
                <div class="roster-grid">
                  <div class="roster-card">
                    <span class="roster-label">Passenger Gender</span>
                    <strong class="roster-val">{{ r.passenger?.gender || 'Not specified' }}</strong>
                  </div>
                  <div class="roster-card">
                    <span class="roster-label">Gender Preference</span>
                    <strong class="roster-val">{{ r.genderPreference || 'Any' }}</strong>
                  </div>
                  <div class="roster-card">
                    <span class="roster-label">Driver Vehicle</span>
                    <strong class="roster-val">{{ r.vehicle ? (r.vehicle.make + ' ' + r.vehicle.model + ' (' + r.vehicle.plate + ')') : 'Vehicle' }}</strong>
                  </div>
                  <div class="roster-card">
                    <span class="roster-label">Occupancy</span>
                    <strong class="roster-val">{{ r.seatOccupancy || '1/4 seats filled' }}</strong>
                  </div>
                </div>
              </div>

              <!-- Financial Breakdown (5% Commission) -->
              <div class="detail-section">
                <h3 class="section-heading">Financial Breakdown</h3>
                <div class="fare-breakdown-card">
                  <div class="fare-line">
                    <span>Agreed Fare</span>
                    <strong>PKR {{ r.fare | number:'1.0-0' }}</strong>
                  </div>
                  <div class="fare-line">
                    <span>Payment Method</span>
                    <span class="pay-method-badge">{{ r.paymentMethod }}</span>
                  </div>
                  <div class="fare-line fee-line">
                    <span>5% Platform Commission Deducted</span>
                    <strong class="fee-val">PKR {{ r.platformCommission || (r.fare * 0.05 | number:'1.0-0') }}</strong>
                  </div>
                  <div class="fare-line net-line">
                    <span>Driver Net Earnings</span>
                    <strong>PKR {{ (r.fare - (r.platformCommission || (r.fare * 0.05))) | number:'1.0-0' }}</strong>
                  </div>
                </div>
              </div>

              <!-- Cancellation Audit -->
              @if (r.cancellationReason || r.status === 'Cancelled') {
                <div class="detail-section">
                  <h3 class="section-heading red">Cancellation Audit</h3>
                  <div class="cancel-audit-box">
                    <div class="cancel-party">
                      Cancelled by: <strong>{{ r.cancelledBy || 'User' }}</strong>
                    </div>
                    <div class="cancel-reason">
                      Reason: <strong>{{ r.cancellationReason || 'Standard cancellation' }}</strong>
                    </div>
                    @if (r.customNote) {
                      <div class="cancel-custom-note">
                        User note: <em>"{{ r.customNote }}"</em>
                      </div>
                    }
                  </div>
                </div>
              }

              <!-- Admin Override Actions -->
              @if (r.status !== 'Completed' && r.status !== 'Cancelled') {
                <div class="detail-section override-section">
                  <h3 class="override-title">Administrative Overrides</h3>
                  <p class="override-desc">Complete a stuck ride or cancel and free seats.</p>
                  <div class="override-btn-group">
                    <button type="button" class="btn-pill-cancel" (click)="openCancelModal(r.id)">
                      Force cancel
                    </button>
                    <button type="button" class="btn-pill-complete" (click)="overrideComplete(r.id)">
                      Mark completed
                    </button>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>
      }

      <!-- FORCE CANCEL MODAL -->
      @if (cancelModalOpen()) {
        <div class="modal-scrim" (click)="cancelModalOpen.set(false)">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <h3 class="dialog-title">Force Cancel Ride</h3>
            <p class="dialog-desc">
              Enter a reason to cancel this ride. Seats will be freed and both users notified.
            </p>
            <div class="form-group">
              <label class="form-label">Cancellation reason *</label>
              <textarea
                [(ngModel)]="overrideCancelReason"
                rows="3"
                placeholder="e.g. Driver no-show, Passenger dispute, Road blockage"
                class="form-textarea"
              ></textarea>
            </div>
            <div class="dialog-actions">
              <button type="button" class="btn-dialog-secondary" (click)="cancelModalOpen.set(false)">Dismiss</button>
              <button
                type="button"
                class="btn-dialog-danger"
                (click)="confirmOverrideCancel()"
                [disabled]="!overrideCancelReason.trim()"
              >
                Confirm cancel
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .rides-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
      max-width: 1400px;
      margin: 0 auto;
      width: 100%;
    }

    .badge-row {
      display: flex;
      gap: 8px;
      margin-bottom: 6px;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #475569;
    }

    .section-chip.green {
      background: #ecfdf3;
      color: #027a48;
    }

    .page-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .page-title {
      font-size: 1.65rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 4px 0;
      letter-spacing: -0.02em;
    }

    .page-sub {
      color: #64748b;
      font-size: 0.92rem;
      margin: 0;
    }

    .btn-export {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 8px 18px;
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-export:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    /* 3A. Summary Strip */
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 14px;
    }

    .summary-card {
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(8px);
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .summary-card.active-card { border-left: 4px solid #0284c7; }
    .summary-card.completed-card { border-left: 4px solid #12b76a; }
    .summary-card.cancelled-card { border-left: 4px solid #ef4444; }

    .sum-label {
      font-size: 0.78rem;
      color: #64748b;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .sum-val {
      font-size: 1.5rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* 3A. Single-Row Toolbar */
    .single-row-toolbar {
      display: flex;
      align-items: center;
      gap: 12px;
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(12px);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 10px 14px;
      flex-wrap: wrap;
    }

    .search-box {
      flex: 1;
      min-width: 240px;
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 6px 14px;
      min-height: 40px;
    }

    .search-input {
      border: none;
      background: transparent;
      outline: none;
      font-size: 0.85rem;
      width: 100%;
      color: #1e293b;
    }

    .toolbar-select {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 8px 14px;
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      min-height: 40px;
      outline: none;
    }

    .popover-wrapper {
      position: relative;
    }

    .btn-filter-pop {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 8px 16px;
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      min-height: 40px;
      cursor: pointer;
    }

    .filter-active-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
    }

    .popover-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1000;
    }

    .popover-card {
      position: absolute;
      right: 0;
      top: calc(100% + 8px);
      width: 300px;
      max-width: calc(100vw - 32px);
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.12);
      padding: 16px;
      z-index: 1001;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .pop-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .pop-label {
      font-size: 0.78rem;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
    }

    .pop-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .pop-chip {
      background: #f1f5f9;
      border: 1px solid transparent;
      border-radius: 9999px;
      padding: 4px 10px;
      font-size: 0.78rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
    }

    .pop-chip.active {
      background: #ecfdf3;
      border-color: #12b76a;
      color: #027a48;
    }

    .pop-footer {
      display: flex;
      justify-content: space-between;
      border-top: 1px solid #f1f5f9;
      padding-top: 10px;
    }

    .btn-pop-reset {
      background: none;
      border: none;
      color: #64748b;
      font-size: 0.8rem;
      cursor: pointer;
      font-weight: 600;
    }

    .btn-pop-apply {
      background: #12b76a;
      color: #ffffff;
      border: none;
      border-radius: 9999px;
      padding: 4px 14px;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
    }

    /* Table */
    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }

    .table-responsive {
      overflow-x: auto;
      max-width: 100%;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.88rem;
    }

    .data-table th {
      background: #f8fafc;
      padding: 12px 16px;
      font-weight: 700;
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .data-table td {
      padding: 14px 16px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
      color: #1e293b;
    }

    .clickable-row {
      cursor: pointer;
      transition: background 0.15s ease;
    }

    .clickable-row:hover {
      background: #f8fafc;
    }

    .ride-id-pill {
      font-family: monospace;
      font-weight: 700;
      color: #0284c7;
      background: #e0f2fe;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 0.8rem;
    }

    .status-badge {
      display: inline-block;
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 9999px;
      text-transform: capitalize;
    }

    .badge-completed { background: #ecfdf3; color: #027a48; }
    .badge-inprogress { background: #eff8ff; color: #175cd3; }
    .badge-confirmed { background: #fef7ec; color: #b54708; }
    .badge-cancelled { background: #fef3f2; color: #b42318; }
    .badge-requested { background: #f1f5f9; color: #475569; }

    .cell-primary {
      font-weight: 700;
      color: #0f172a;
    }

    .cell-sub {
      font-size: 0.78rem;
      color: #64748b;
    }

    .route-cell {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      font-size: 0.84rem;
    }

    .route-arrow {
      color: #12b76a;
    }

    .via-tag {
      font-size: 0.74rem;
      color: #027a48;
      font-weight: 600;
      margin-top: 2px;
    }

    .fare-val {
      font-weight: 800;
      color: #0f172a;
    }

    .pay-method-badge {
      font-size: 0.72rem;
      color: #475569;
      background: #f1f5f9;
      padding: 2px 6px;
      border-radius: 4px;
    }

    .btn-inspect {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 600;
      color: #334155;
      min-height: 44px;
      cursor: pointer;
    }

    .table-pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      background: #ffffff;
      border-top: 1px solid #e2e8f0;
      font-size: 0.85rem;
    }

    .page-controls {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .page-btn {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 6px 14px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 0.82rem;
      min-height: 44px;
      cursor: pointer;
    }

    /* 3B. Slide-Out Detail Drawer */
    .drawer-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(6px);
      z-index: 9999;
      display: flex;
      justify-content: flex-end;
    }

    .ride-detail-panel {
      width: 520px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      height: 100vh;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      box-shadow: -10px 0 30px rgba(0, 0, 0, 0.15);
      animation: slideLeft 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes slideLeft {
      0% { transform: translateX(100%); }
      100% { transform: translateX(0); }
    }

    .detail-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 20px 24px;
      border-bottom: 1px solid #e2e8f0;
    }

    .header-main {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .detail-id {
      font-weight: 800;
      font-size: 1.15rem;
      color: #0f172a;
    }

    .close-x {
      background: none;
      border: none;
      cursor: pointer;
      padding: 6px;
    }

    .detail-scrollable {
      padding: 24px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .detail-section {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .section-heading {
      font-size: 0.85rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      margin: 0;
    }

    .section-heading.red { color: #dc2626; }

    .corridor-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .corridor-row {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }

    .corridor-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-top: 4px;
      flex-shrink: 0;
    }

    .corridor-dot.start { background: #12b76a; }
    .corridor-dot.via { background: #0284c7; }
    .corridor-dot.end { background: #ef4444; }

    .point-label {
      font-size: 0.72rem;
      text-transform: uppercase;
      font-weight: 700;
      color: #64748b;
    }

    .point-address {
      font-size: 0.88rem;
      font-weight: 600;
      color: #0f172a;
    }

    .via-text {
      color: #0284c7;
    }

    .stops-box {
      background: #fff;
      border: 1px dashed #cbd5e1;
      border-radius: 8px;
      padding: 8px 12px;
      font-size: 0.8rem;
    }

    .stops-label {
      font-weight: 700;
      color: #475569;
      display: block;
      margin-bottom: 2px;
    }

    .stops-list {
      color: #1e293b;
    }

    .corridor-meta {
      display: flex;
      gap: 16px;
      font-size: 0.78rem;
      color: #64748b;
      border-top: 1px solid #e2e8f0;
      padding-top: 10px;
    }

    /* Roster Grid */
    .roster-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .roster-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .roster-label {
      font-size: 0.72rem;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 700;
    }

    .roster-val {
      font-size: 0.88rem;
      color: #0f172a;
    }

    /* Financial Breakdown */
    .fare-breakdown-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .fare-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.88rem;
      color: #334155;
    }

    .fee-line {
      color: #7c3aed;
      font-weight: 600;
    }

    .fee-val {
      color: #7c3aed;
      font-weight: 800;
    }

    .net-line {
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
      font-weight: 700;
      color: #0f172a;
    }

    /* Cancel Audit */
    .cancel-audit-box {
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 14px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 0.88rem;
      color: #991b1b;
    }

    .cancel-custom-note {
      font-size: 0.82rem;
      color: #b91c1c;
      background: #fff;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px dashed #fca5a5;
    }

    /* Overrides */
    .override-section {
      background: #fff1f2;
      border: 1px solid #fecdd3;
      border-radius: 16px;
      padding: 16px;
    }

    .override-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #9f1239;
      margin: 0 0 4px 0;
    }

    .override-desc {
      font-size: 0.8rem;
      color: #be123c;
      margin: 0 0 14px 0;
    }

    .override-btn-group {
      display: flex;
      gap: 10px;
    }

    .btn-pill-cancel {
      flex: 1;
      min-height: 44px;
      border-radius: 9999px;
      border: 1px solid #e11d48;
      background: #ffffff;
      color: #e11d48;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;
    }

    .btn-pill-complete {
      flex: 1;
      min-height: 44px;
      border-radius: 9999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;
    }

    /* Modals */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(6px);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .modal-dialog {
      background: #ffffff;
      border-radius: 20px;
      max-width: calc(100vw - 24px);
      width: 440px;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
    }

    .dialog-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 6px 0;
    }

    .dialog-desc {
      font-size: 0.85rem;
      color: #475569;
      margin: 0 0 16px 0;
      line-height: 1.4;
    }

    .form-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 16px;
    }

    .form-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
    }

    .form-textarea {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 0.88rem;
      outline: none;
      font-family: inherit;
    }

    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }

    .btn-dialog-secondary {
      background: #f1f5f9;
      color: #475569;
      border: none;
      padding: 10px 18px;
      border-radius: 9999px;
      font-weight: 600;
      font-size: 0.85rem;
      min-height: 44px;
      cursor: pointer;
    }

    .btn-dialog-danger {
      background: #dc2626;
      color: #ffffff;
      border: none;
      padding: 10px 20px;
      border-radius: 9999px;
      font-weight: 700;
      font-size: 0.85rem;
      min-height: 44px;
      cursor: pointer;
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .btn-clear {
      background: #12b76a;
      color: #fff;
      border: none;
      padding: 8px 16px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }

    .skeleton-list {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .skeleton-row {
      height: 46px;
      background: #f1f5f9;
      border-radius: 8px;
      animation: pulse 1.5s infinite;
    }
  `]
})
export class AdminRidesComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  loading = signal(false);
  rides = signal<AdminRideItem[]>([]);
  totalCount = signal(0);
  summary = signal<RideSummary>({ total: 0, active: 0, completed: 0, cancelled: 0 });

  currentPage = signal(1);
  pageSize = 15;

  searchQuery = '';
  dateRange = 'all';
  dateRangeOptions: RsDropdownOption[] = [
    { value: 'all', label: 'All time' },
    { value: 'month', label: 'This month' },
    { value: 'week', label: 'This week' }
  ];
  selectedStatus = signal<string>('All');
  selectedPayment = signal<string>('All');
  filterPopoverOpen = signal(false);

  selectedRide = signal<any | null>(null);

  // Cancel override modal
  cancelModalOpen = signal(false);
  overrideRideId = signal<string | null>(null);
  overrideCancelReason = '';

  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  ngOnInit(): void {
    this.loadRides();

    this.subs.push(
      this.signalR.rideStatusChanged$.subscribe(() => this.loadRides()),
      this.signalR.rideHistoryUpdated$.subscribe(() => this.loadRides()),
      this.signalR.rideCompleted$.subscribe(() => this.loadRides()),
      this.signalR.rideCancelled$.subscribe(() => this.loadRides()),
      this.signalR.rideRated$.subscribe(() => this.loadRides()),
      this.signalR.seatAvailabilityUpdated$.subscribe(() => this.loadRides())
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadRides(): void {
    this.loading.set(true);
    let url = `${this.api}/rides?page=${this.currentPage()}&pageSize=${this.pageSize}`;

    if (this.selectedStatus() !== 'All') {
      url += `&status=${this.selectedStatus()}`;
    }

    if (this.searchQuery.trim()) {
      url += `&search=${encodeURIComponent(this.searchQuery.trim())}`;
    }

    if (this.dateRange === 'month') {
      const start = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
      url += `&from=${start}`;
    } else if (this.dateRange === 'week') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      url += `&from=${d.toISOString()}`;
    }

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data = res?.data || {};
        let list: AdminRideItem[] = data.data || [];

        if (this.selectedPayment() !== 'All') {
          list = list.filter(r => r.paymentMethod === this.selectedPayment());
        }

        this.rides.set(list);
        this.totalCount.set(data.total || list.length);

        if (data.summary) {
          this.summary.set(data.summary);
        }
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  onFilterChange(): void {
    this.currentPage.set(1);
    this.loadRides();
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.dateRange = 'all';
    this.selectedStatus.set('All');
    this.selectedPayment.set('All');
    this.filterPopoverOpen.set(false);
    this.currentPage.set(1);
    this.loadRides();
  }

  setPage(p: number): void {
    this.currentPage.set(p);
    this.loadRides();
  }

  formatTime(dateStr: string | null | undefined): string {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-PK', {
      timeZone: 'Asia/Karachi',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d).replace(/,/g, '').replace(/(\d{4})\s/, '$1 · ');
  }

  getStatusBadgeClass(status: string): string {
    switch (status?.toLowerCase()) {
      case 'completed': return 'badge-completed';
      case 'inprogress': return 'badge-inprogress';
      case 'confirmed': return 'badge-confirmed';
      case 'cancelled': return 'badge-cancelled';
      default: return 'badge-requested';
    }
  }

  openRideDetail(id: string): void {
    this.http.get<any>(`${this.api}/rides/${id}`).subscribe({
      next: (res) => {
        this.selectedRide.set(res?.data || null);
      }
    });
  }

  closeRideDetail(): void {
    this.selectedRide.set(null);
  }

  openCancelModal(id: string): void {
    this.overrideRideId.set(id);
    this.overrideCancelReason = 'Driver no-show / Admin intervention';
    this.cancelModalOpen.set(true);
  }

  confirmOverrideCancel(): void {
    const id = this.overrideRideId();
    if (!id || !this.overrideCancelReason.trim()) return;

    this.http.post<any>(`${this.api}/rides/${id}/cancel`, {
      reason: this.overrideCancelReason.trim()
    }).subscribe({
      next: () => {
        this.cancelModalOpen.set(false);
        this.closeRideDetail();
        this.loadRides();
      }
    });
  }

  overrideComplete(id: string): void {
    if (!confirm('Are you sure you want to forcibly mark this ride completed? 5% commission will be settled.')) return;

    this.http.post<any>(`${this.api}/rides/${id}/complete`, {}).subscribe({
      next: () => {
        this.closeRideDetail();
        this.loadRides();
      }
    });
  }

  exportPdf(): void {
    try {
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('RideShare.pk - Rides & Dispatch Report', 14, 18);
      doc.setFontSize(10);
      doc.text(`Generated on: ${new Date().toLocaleString()} (Asia/Karachi)`, 14, 25);

      const tableData = this.rides().map(r => [
        r.id.substring(0, 8),
        r.status,
        r.passengerName,
        r.driverName,
        `${r.origin} -> ${r.destination}`,
        `PKR ${r.fare}`,
        r.paymentMethod,
        this.formatTime(r.createdAt)
      ]);

      autoTable(doc, {
        startY: 32,
        head: [['Ride ID', 'Status', 'Passenger', 'Driver', 'Route', 'Fare', 'Payment', 'Date/Time']],
        body: tableData,
        theme: 'striped',
        headStyles: { fillColor: [18, 183, 106] }
      });

      doc.save(`rides-report-${new Date().toISOString().substring(0, 10)}.pdf`);
    } catch {
      window.print();
    }
  }
}
