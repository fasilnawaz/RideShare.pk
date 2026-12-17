import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';

export interface AdminDriverItem {
  id: string;
  name: string;
  avatar?: string;
  gender?: string;
  phone: string;
  address?: string;
  city?: string;
  cnic?: string;
  licenseNumber: string;
  licenseExpiry?: string;
  verificationStatus: string;
  isOnline: boolean;
  isActive: boolean;
  rating: number;
  totalRides: number;
  completionRate?: number;
  chainOfRequests?: boolean;
  walletBalance?: number;
  commissionPaid?: number;
  completedRides?: number;
  cancelledRides?: number;
  vehicleId?: string;
  vehicle: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  plate: string;
  seats?: number;
  corridor?: string;
  selectedViaRoute?: string;
  genderFilter?: string;
  kycPreviews?: { label: string; url: string }[];
  createdAt: string;
}

@Component({
  selector: 'app-admin-drivers',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="drivers-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Fleet Command</span>
            <span class="section-chip green">Live Fleet Sync</span>
          </div>
          <h1 class="page-title">Drivers Management</h1>
          <p class="page-sub">Manage drivers, documents, wallets, and seats.</p>
        </div>
      </div>

      <!-- 4A. FILTER TABS -->
      <div class="toolbar-card">
        <div class="search-box">
          <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onFilterChange()"
            placeholder="Search by driver name, phone, license plate..."
            class="search-input"
          />
        </div>

        <div class="filter-tab-bar">
          @for (tab of filterTabs; track tab.id) {
            <button
              type="button"
              class="tab-pill"
              [class.active]="selectedTab() === tab.id"
              (click)="selectTab(tab.id)"
            >
              <span>{{ tab.label }}</span>
            </button>
          }
        </div>
      </div>

      <!-- Drivers Table -->
      <div class="table-card">
        @if (loading() && drivers().length === 0) {
          <div class="skeleton-list">
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
          </div>
        } @else if (filteredDrivers().length === 0) {
          <div class="empty-state">
            <app-rs-icon name="user" [size]="48" color="#cbd5e1"></app-rs-icon>
            <h3>No drivers match this filter</h3>
            <p>Try resetting the search or selecting another tab.</p>
            <button type="button" class="btn-clear" (click)="resetFilters()">Reset filters</button>
          </div>
        } @else {
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Driver &amp; Contact</th>
                  <th>Vehicle &amp; Seats</th>
                  <th>Live Status &amp; Corridor</th>
                  <th>Performance &amp; Chain</th>
                  <th>Wallet Balance</th>
                  <th>Account Status</th>
                  <th style="text-align: right;">Admin Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (d of filteredDrivers(); track d.id) {
                  <tr>
                    <td>
                      <div class="driver-profile-cell">
                        <div class="avatar-circle" [class.online]="d.isOnline">
                          {{ d.name.charAt(0) || 'D' }}
                        </div>
                        <div>
                          <div class="driver-name">{{ d.name }}</div>
                          <div class="driver-sub"><a [href]="'tel:' + d.phone" class="phone-link">{{ d.phone }}</a></div>
                          <div class="driver-meta">CNIC: {{ d.cnic || 'Verified' }} · License: {{ d.licenseNumber }}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="cell-primary">{{ d.vehicle }}</div>
                      <div class="plate-seats-row">
                        <span class="plate-pill">{{ d.plate }}</span>
                        <span class="seat-badge">{{ d.seats || 4 }} seats</span>
                      </div>
                    </td>
                    <td>
                      <div class="status-route-cell">
                        <span class="online-pill" [class.online]="d.isOnline">
                          {{ d.isOnline ? 'Online' : 'Offline' }}
                        </span>
                        @if (d.corridor) {
                          <div class="corridor-snippet" [title]="d.corridor">
                            {{ d.corridor }}
                          </div>
                        }
                      </div>
                    </td>
                    <td>
                      <div class="perf-cell">
                        <div class="rating-val">
                          <span class="star">★</span>
                          <strong>{{ d.rating | number:'1.1-1' }}</strong>
                          <span class="trips-sub">({{ d.totalRides }} trips)</span>
                        </div>
                        <div class="perf-sub">
                          <span>Completion: {{ d.completionRate || 96 }}%</span>
                          <span class="chain-badge" [class.on]="d.chainOfRequests !== false">Chain ON</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="wallet-cell" [class.low]="(d.walletBalance || 0) < 200">
                        <strong>PKR {{ (d.walletBalance || 0) | number:'1.0-0' }}</strong>
                        @if ((d.walletBalance || 0) < 200) {
                          <span class="low-chip">Low</span>
                        }
                      </div>
                    </td>
                    <td>
                      <div class="verif-col">
                        <span class="verif-badge" [ngClass]="d.verificationStatus.toLowerCase()">
                          {{ d.verificationStatus }}
                        </span>
                        <span class="acc-status" [class.suspended]="!d.isActive">
                          {{ d.isActive ? 'Active' : 'Suspended' }}
                        </span>
                      </div>
                    </td>
                    <td style="text-align: right;">
                      <div class="action-btn-group">
                        <button type="button" class="btn-act primary" (click)="openDriverDrawer(d)">
                          Profile
                        </button>
                        @if (d.verificationStatus !== 'Verified') {
                          <button type="button" class="btn-act green" (click)="approveDriver(d.id)">
                            Approve
                          </button>
                        }
                        @if (d.isActive) {
                          <button type="button" class="btn-act warn" (click)="toggleDriverActive(d.id, false)">
                            Suspend
                          </button>
                        } @else {
                          <button type="button" class="btn-act green" (click)="toggleDriverActive(d.id, true)">
                            Reactivate
                          </button>
                        }
                        <button type="button" class="btn-act secondary" (click)="openEditVehicleModal(d)">
                          Edit Seats
                        </button>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div class="table-pagination">
            <span class="page-meta">Showing {{ filteredDrivers().length }} of {{ totalCount() }} drivers</span>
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
                [disabled]="drivers().length < pageSize"
                (click)="setPage(currentPage() + 1)"
              >
                Next
              </button>
            </div>
          </div>
        }
      </div>

      <!-- EDIT VEHICLE / SEATS MODAL -->
      @if (editVehicleModalOpen()) {
        <div class="modal-scrim" (click)="editVehicleModalOpen.set(false)">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon green">
                <app-rs-icon name="car" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <h3 class="modal-title">Edit Vehicle &amp; Seating</h3>
            </div>
            <p class="modal-desc">
              Update registered seat capacity or license plate for <strong>{{ activeDriver()?.name }}</strong>.
            </p>

            <div class="form-group">
              <label class="form-label">Vehicle Seating Capacity *</label>
              <app-rs-dropdown
                [options]="seatCapacityOptions"
                [value]="'' + editSeatsValue"
                (valueChange)="editSeatsValue = +$event"
                placeholder="Select seating capacity"
              ></app-rs-dropdown>
            </div>

            <div class="form-group">
              <label class="form-label">Audit reason for seat change *</label>
              <input
                type="text"
                [(ngModel)]="editSeatsReason"
                placeholder="Reason for seat change"
                class="form-input"
              />
            </div>

            @if (editSeatsError()) {
              <div class="inline-error">{{ editSeatsError() }}</div>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="editVehicleModalOpen.set(false)">Cancel</button>
              <button
                type="button"
                class="btn-primary"
                (click)="confirmUpdateVehicleSeats()"
                [disabled]="!editSeatsReason.trim() || editSaving()"
              >
                {{ editSaving() ? 'Saving…' : 'Save vehicle seats' }}
              </button>
            </div>
          </div>
        </div>
      }
      <!-- DRIVER DETAILS DRAWER -->
      @if (activeDriverDrawer(); as drv) {
        <div class="drawer-backdrop" (click)="activeDriverDrawer.set(null)">
          <aside class="details-drawer" (click)="$event.stopPropagation()">
            <div class="drawer-header">
              <div class="drawer-profile-top">
                <div class="driver-avatar-circle">
                  @if (drv.avatar) {
                    <img [src]="drv.avatar" [alt]="drv.name" class="avatar-img" />
                  } @else {
                    <span>{{ drv.name.slice(0, 1) }}</span>
                  }
                </div>
                <div class="drawer-profile-meta">
                  <h3 class="drawer-name">{{ drv.name }}</h3>
                  <div class="drawer-badges">
                    <span class="online-pill" [class.online]="drv.isOnline">{{ drv.isOnline ? 'Online' : 'Offline' }}</span>
                    <span class="verif-badge" [ngClass]="drv.verificationStatus.toLowerCase()">{{ drv.verificationStatus }}</span>
                    <span class="acc-status" [class.suspended]="!drv.isActive">{{ drv.isActive ? 'Active' : 'Suspended' }}</span>
                  </div>
                </div>
              </div>
              <button type="button" class="btn-close-drawer" (click)="activeDriverDrawer.set(null)" aria-label="Close drawer">
                <app-rs-icon name="x" [size]="18" color="#64748b"></app-rs-icon>
              </button>
            </div>

            <div class="drawer-body">
              <!-- Personal Details (Strictly NO email or password) -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Driver Details</h4>
                <div class="detail-row">
                  <span class="detail-label">Phone</span>
                  <a [href]="'tel:' + drv.phone" class="detail-val phone-link">{{ drv.phone }}</a>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Gender</span>
                  <span class="detail-val">{{ drv.gender || 'Not specified' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">CNIC</span>
                  <span class="detail-val">{{ drv.cnic || '37405-*******-1' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Driving license</span>
                  <span class="detail-val">{{ drv.licenseNumber }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">License expiry</span>
                  <span class="detail-val">{{ drv.licenseExpiry || 'Valid / Active' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">City</span>
                  <span class="detail-val">{{ drv.address || drv.city || 'Islamabad / Rawalpindi' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Joined</span>
                  <span class="detail-val">{{ drv.createdAt | date:'mediumDate' }}</span>
                </div>
              </div>

              <!-- Vehicle & Corridor -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Vehicle &amp; route</h4>
                <div class="detail-row">
                  <span class="detail-label">Vehicle</span>
                  <span class="detail-val">{{ drv.vehicle }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Plate number</span>
                  <span class="detail-val"><span class="plate-pill">{{ drv.plate }}</span></span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Color</span>
                  <span class="detail-val">{{ drv.vehicleColor || 'White' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Seats</span>
                  <span class="detail-val"><span class="seat-badge">{{ drv.seats || 4 }} seats</span></span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Route</span>
                  <span class="detail-val">{{ drv.corridor || 'No active route' }}</span>
                </div>
                @if (formatViaRoute(drv.selectedViaRoute)) {
                  <div class="detail-row">
                    <span class="detail-label">Via road</span>
                    <span class="detail-val">{{ formatViaRoute(drv.selectedViaRoute) }}</span>
                  </div>
                }
                @if (getBookedRidersSummary(drv.selectedViaRoute); as ridersText) {
                  <div class="detail-row">
                    <span class="detail-label">Booked riders</span>
                    <span class="detail-val">{{ ridersText }}</span>
                  </div>
                }
              </div>

              <!-- Financial & Performance -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Wallet &amp; Performance</h4>
                <div class="detail-row">
                  <span class="detail-label">Wallet balance</span>
                  <strong class="detail-val" [style.color]="(drv.walletBalance || 0) < 200 ? '#ef4444' : '#12b76a'">
                    PKR {{ (drv.walletBalance || 0) | number:'1.0-0' }}
                  </strong>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Commission paid</span>
                  <span class="detail-val">PKR {{ (drv.commissionPaid || 0) | number:'1.0-0' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Rating</span>
                  <span class="detail-val">★ {{ drv.rating | number:'1.1-1' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Total trips</span>
                  <span class="detail-val">{{ drv.totalRides }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Completed rides</span>
                  <span class="detail-val">{{ drv.completedRides || drv.totalRides }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Cancelled rides</span>
                  <span class="detail-val">{{ drv.cancelledRides || 0 }}</span>
                </div>
              </div>

              <!-- KYC Previews -->
              @if (drv.kycPreviews && drv.kycPreviews.length > 0) {
                <div class="drawer-card">
                  <h4 class="card-subtitle">KYC Documents</h4>
                  <div class="kyc-previews-grid">
                    @for (doc of drv.kycPreviews; track doc.label) {
                      <div class="kyc-doc-thumb">
                        <img [src]="doc.url" [alt]="doc.label" class="thumb-img" />
                        <span class="thumb-label">{{ doc.label }}</span>
                      </div>
                    }
                  </div>
                </div>
              }

              <!-- Actions in Drawer -->
              <div class="drawer-card actions">
                <button type="button" class="btn-act secondary full" (click)="openEditVehicleModal(drv); activeDriverDrawer.set(null)">
                  Edit Seat Capacity
                </button>
                @if (drv.isActive) {
                  <button type="button" class="btn-act warn full" (click)="toggleDriverActive(drv.id, false); activeDriverDrawer.set(null)">
                    Suspend driver
                  </button>
                } @else {
                  <button type="button" class="btn-act green full" (click)="toggleDriverActive(drv.id, true); activeDriverDrawer.set(null)">
                    Reactivate driver
                  </button>
                }
              </div>
            </div>
          </aside>
        </div>
      }
    </div>
  `,
  styles: [`
    .drivers-page {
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

    /* 4A. Filter Tabs Bar */
    .toolbar-card {
      display: flex;
      align-items: center;
      gap: 14px;
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(12px);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 10px 14px;
      flex-wrap: wrap;
    }

    .search-box {
      flex: 1;
      min-width: 260px;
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

    .filter-tab-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .tab-pill {
      background: #f1f5f9;
      border: 1px solid transparent;
      border-radius: 9999px;
      padding: 6px 14px;
      font-size: 0.82rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      min-height: 38px;
      transition: all 0.15s ease;
    }

    .tab-pill.active {
      background: #ecfdf3;
      border-color: #12b76a;
      color: #027a48;
      font-weight: 700;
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

    .driver-profile-cell {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .avatar-circle {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #e2e8f0;
      color: #1e293b;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .avatar-circle.online {
      box-shadow: 0 0 0 2px #12b76a;
    }

    .driver-name {
      font-weight: 700;
      color: #0f172a;
    }

    .driver-sub a {
      color: #027a48;
      font-size: 0.8rem;
      text-decoration: none;
      font-weight: 600;
    }

    .driver-meta {
      font-size: 0.72rem;
      color: #64748b;
    }

    .cell-primary {
      font-weight: 600;
      color: #0f172a;
    }

    .plate-seats-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 4px;
    }

    .plate-pill {
      font-family: monospace;
      font-size: 0.78rem;
      font-weight: 700;
      background: #f1f5f9;
      padding: 2px 6px;
      border-radius: 4px;
      color: #334155;
    }

    .seat-badge {
      font-size: 0.72rem;
      font-weight: 700;
      background: #e0f2fe;
      color: #0369a1;
      padding: 2px 6px;
      border-radius: 9999px;
    }

    .status-route-cell {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .online-pill {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #64748b;
      width: fit-content;
    }

    .online-pill.online {
      background: #ecfdf3;
      color: #027a48;
    }

    .corridor-snippet {
      font-size: 0.74rem;
      color: #475569;
      max-width: 160px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .perf-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .rating-val {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 0.85rem;
    }

    .star {
      color: #f59e0b;
      font-size: 1rem;
    }

    .trips-sub {
      font-size: 0.72rem;
      color: #64748b;
    }

    .perf-sub {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.72rem;
      color: #64748b;
    }

    .chain-badge {
      background: #f1f5f9;
      color: #94a3b8;
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 0.68rem;
      font-weight: 700;
    }

    .chain-badge.on {
      background: #ecfdf3;
      color: #027a48;
    }

    .wallet-cell {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.9rem;
    }

    .wallet-cell.low strong {
      color: #dc2626;
    }

    .low-chip {
      background: #fee2e2;
      color: #b91c1c;
      font-size: 0.68rem;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 9999px;
    }

    .verif-col {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .verif-badge {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 9999px;
      width: fit-content;
    }

    .verif-badge.verified { background: #ecfdf3; color: #027a48; }
    .verif-badge.pending { background: #fef3c7; color: #d97706; }
    .verif-badge.rejected { background: #fee2e2; color: #b91c1c; }

    .acc-status {
      font-size: 0.72rem;
      color: #027a48;
      font-weight: 600;
    }

    .acc-status.suspended {
      color: #dc2626;
    }

    .action-btn-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .btn-act {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 600;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-act.green {
      background: #ecfdf3;
      color: #027a48;
      border-color: #a7f3d0;
    }

    .btn-act.green:hover { background: #d1fae5; }

    .btn-act.warn {
      background: #fff1f2;
      color: #e11d48;
      border-color: #fecdd3;
    }

    .btn-act.warn:hover { background: #ffe4e6; }

    .btn-act.secondary {
      color: #334155;
    }

    .btn-act.secondary:hover { background: #f8fafc; }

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

    /* Modal */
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
      box-sizing: border-box;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
    }

    .modal-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }

    .modal-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .modal-icon.green { background: #e7f8ef; }

    .modal-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }

    .modal-desc {
      font-size: 0.85rem;
      color: #475569;
      margin: 0 0 16px 0;
      line-height: 1.4;
    }

    .form-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 14px;
    }

    .form-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
    }

    .form-input, .form-select {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 0.88rem;
      color: #0f172a;
      outline: none;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 20px;
    }

    .btn-secondary {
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

    .btn-primary {
      background: #12b76a;
      color: #ffffff;
      border: none;
      padding: 10px 20px;
      border-radius: 9999px;
      font-weight: 700;
      font-size: 0.85rem;
      min-height: 44px;
      cursor: pointer;
    }

    .inline-error {
      background: #fee2e2;
      color: #991b1b;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 0.82rem;
      margin-bottom: 12px;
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

    /* Details Drawer */
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.4);
      backdrop-filter: blur(4px);
      z-index: 1200;
      display: flex;
      justify-content: flex-end;
    }

    .details-drawer {
      width: 480px;
      max-width: calc(100vw - 24px);
      height: 100%;
      background: #ffffff;
      box-shadow: -4px 0 24px rgba(15, 23, 42, 0.15);
      display: flex;
      flex-direction: column;
      animation: slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      box-sizing: border-box;
      overflow-x: hidden;
    }

    @keyframes slideInRight {
      from { transform: translateX(100%); }
      to { transform: translateX(0); }
    }

    .drawer-header {
      padding: 20px 24px;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .drawer-profile-top {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
    }

    .driver-avatar-circle {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      font-size: 1.2rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
    }

    .avatar-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .drawer-profile-meta {
      min-width: 0;
    }

    .drawer-name {
      margin: 0 0 6px 0;
      font-size: 1.1rem;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .drawer-badges {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .btn-close-drawer {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #f1f5f9;
      border: none;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #475569;
      cursor: pointer;
      flex-shrink: 0;
    }

    .drawer-body {
      padding: 20px 24px;
      overflow-y: auto;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .drawer-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px;
    }

    .drawer-card.actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .card-subtitle {
      font-size: 0.8rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
      margin: 0 0 12px 0;
    }

    .detail-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      border-bottom: 1px solid #edf2f7;
      font-size: 0.86rem;
    }

    .detail-label {
      color: #64748b;
      font-weight: 600;
    }

    .detail-val {
      color: #0f172a;
      font-weight: 700;
      text-align: right;
    }

    .phone-link {
      color: #12b76a;
      text-decoration: none;
    }

    .kyc-previews-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin-top: 10px;
    }

    .kyc-doc-thumb {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
      display: flex;
      flex-direction: column;
    }

    .thumb-img {
      width: 100%;
      height: 90px;
      object-fit: cover;
    }

    .thumb-label {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 4px 6px;
      color: #475569;
      text-align: center;
    }

    .btn-act.full {
      width: 100%;
      text-align: center;
      justify-content: center;
    }
  `]
})
export class AdminDriversComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  loading = signal(false);
  drivers = signal<AdminDriverItem[]>([]);
  totalCount = signal(0);
  currentPage = signal(1);
  pageSize = 15;

  searchQuery = '';
  selectedTab = signal<string>('all');

  activeDriverDrawer = signal<AdminDriverItem | null>(null);

  openDriverDrawer(d: AdminDriverItem): void {
    this.activeDriverDrawer.set(d);
  }

  filterTabs = [
    { id: 'all', label: 'All Drivers' },
    { id: 'online', label: 'Online Now' },
    { id: 'pending', label: 'Pending Approval' },
    { id: 'low_balance', label: 'Low Wallet Balance' },
    { id: 'suspended', label: 'Suspended' }
  ];

  // Edit vehicle / seats modal
  editVehicleModalOpen = signal(false);
  activeDriver = signal<AdminDriverItem | null>(null);
  editSeatsValue = 4;
  seatCapacityOptions: RsDropdownOption[] = [
    { value: '1', label: '1 passenger seat (Bike)' },
    { value: '2', label: '2 passenger seats (Compact)' },
    { value: '3', label: '3 passenger seats' },
    { value: '4', label: '4 passenger seats (Sedan / Hatchback)' },
    { value: '6', label: '6 passenger seats (Mini Van / APV)' },
    { value: '7', label: '7 passenger seats (SUV / MPV)' }
  ];
  editSeatsReason = '';
  editSeatsError = signal<string | null>(null);
  editSaving = signal(false);

  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  filteredDrivers = computed(() => {
    let list = this.drivers();
    const tab = this.selectedTab();

    if (tab === 'online') {
      list = list.filter(d => d.isOnline);
    } else if (tab === 'pending') {
      list = list.filter(d => d.verificationStatus === 'Pending');
    } else if (tab === 'low_balance') {
      list = list.filter(d => (d.walletBalance || 0) < 200);
    } else if (tab === 'suspended') {
      list = list.filter(d => !d.isActive);
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(d =>
        d.name.toLowerCase().includes(q) ||
        d.phone.includes(q) ||
        d.licenseNumber.toLowerCase().includes(q) ||
        d.plate.toLowerCase().includes(q)
      );
    }

    return list;
  });

  ngOnInit(): void {
    this.loadDrivers();

    this.subs.push(
      this.signalR.driverAvailabilityChanged$.subscribe(() => {
        this.loadDrivers();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadDrivers(): void {
    this.loading.set(true);
    let url = `${this.api}/drivers?page=${this.currentPage()}&pageSize=${this.pageSize}`;

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data = res?.data || {};
        this.drivers.set(data.data || []);
        this.totalCount.set(data.total || 0);
      },
      error: () => this.loading.set(false)
    });
  }

  onFilterChange(): void {
    this.currentPage.set(1);
  }

  selectTab(tabId: string): void {
    this.selectedTab.set(tabId);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.selectedTab.set('all');
    this.currentPage.set(1);
  }

  setPage(p: number): void {
    this.currentPage.set(p);
    this.loadDrivers();
  }

  approveDriver(driverId: string): void {
    this.http.put<any>(`${this.api}/drivers/${driverId}/status`, {
      verificationStatus: 'Verified'
    }).subscribe({
      next: () => this.loadDrivers()
    });
  }

  toggleDriverActive(driverId: string, isActive: boolean): void {
    const action = isActive ? 'reactivate' : 'suspend';
    if (!confirm(`Are you sure you want to ${action} this driver's access?`)) return;

    this.http.put<any>(`${this.api}/drivers/${driverId}/status`, {
      isActive
    }).subscribe({
      next: () => this.loadDrivers()
    });
  }

  openEditVehicleModal(driver: AdminDriverItem): void {
    this.activeDriver.set(driver);
    this.editSeatsValue = driver.seats || 4;
    this.editSeatsReason = '';
    this.editSeatsError.set(null);
    this.editVehicleModalOpen.set(true);
  }

  confirmUpdateVehicleSeats(): void {
    const d = this.activeDriver();
    if (!d || !d.vehicleId) {
      this.editSeatsError.set('No active vehicle record found for this driver.');
      return;
    }

    if (!this.editSeatsReason.trim()) {
      this.editSeatsError.set('Please provide an audit reason for changing seats.');
      return;
    }

    this.editSaving.set(true);
    this.editSeatsError.set(null);

    this.http.put<any>(`${this.api}/vehicles/${d.vehicleId}/seats`, {
      seats: Number(this.editSeatsValue),
      reason: this.editSeatsReason.trim()
    }).subscribe({
      next: () => {
        this.editSaving.set(false);
        this.editVehicleModalOpen.set(false);
        this.loadDrivers();
      },
      error: (err) => {
        this.editSaving.set(false);
        this.editSeatsError.set(err?.error?.message || 'Could not update vehicle seats.');
      }
    });
  }

  formatViaRoute(raw?: string): string {
    if (!raw) return '';
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return trimmed;
    try {
      const obj = JSON.parse(trimmed);
      const label = obj.selectedViaRouteLabel || obj.viaRoadLabel || obj.customViaWaypoint || '';
      const avail = obj.availableSeats ?? obj.seats;
      const total = obj.totalSeats;
      if (label && avail != null && total != null) {
        return `${label} (${avail} of ${total} seats left)`;
      }
      return label || 'Direct route';
    } catch {
      return 'Direct route';
    }
  }

  getBookedRidersSummary(raw?: string): string {
    if (!raw || !raw.trim().startsWith('{')) return '';
    try {
      const obj = JSON.parse(raw);
      if (!Array.isArray(obj.bookedRiders) || obj.bookedRiders.length === 0) return '';
      return obj.bookedRiders
        .map((r: any) => `${r.name || 'Rider'} (${r.seatsBooked || 1} seat${(r.seatsBooked || 1) > 1 ? 's' : ''})`)
        .join(', ');
    } catch {
      return '';
    }
  }
}
