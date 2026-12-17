import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

export interface AdminPassengerItem {
  id: string;
  avatar?: string;
  name: string;
  phone: string;
  gender: string;
  homeAddress?: string;
  workAddress?: string;
  savedLocations?: string[];
  status?: string;
  isActive: boolean;
  isVerified: boolean;
  rating: number;
  ratingCount: number;
  totalRides?: number;
  completedRides: number;
  cancelledRides: number;
  joinedDate?: string;
  createdAt: string;
  recentRides?: Array<{
    id: string;
    origin: string;
    destination: string;
    fare: number;
    status: string;
    date: string;
  }>;
}

@Component({
  selector: 'app-admin-passengers',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="passengers-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Rider Operations</span>
            <span class="section-chip green">Live Sync</span>
          </div>
          <h1 class="page-title">Passengers Management</h1>
          <p class="page-sub">Manage passengers, ratings, and account status.</p>
        </div>
      </div>

      <!-- Summary Stat Strip -->
      <div class="summary-strip">
        <div class="stat-card">
          <div class="stat-icon-wrap grey">
            <app-rs-icon name="users" [size]="20" color="#475569"></app-rs-icon>
          </div>
          <div class="stat-content">
            <span class="stat-label">Total passengers</span>
            <strong class="stat-val">{{ summary().total }}</strong>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap green">
            <app-rs-icon name="check" [size]="20" color="#12b76a"></app-rs-icon>
          </div>
          <div class="stat-content">
            <span class="stat-label">Active riders</span>
            <strong class="stat-val">{{ summary().active }}</strong>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon-wrap red">
            <app-rs-icon name="x" [size]="20" color="#dc2626"></app-rs-icon>
          </div>
          <div class="stat-content">
            <span class="stat-label">Suspended accounts</span>
            <strong class="stat-val">{{ summary().suspended }}</strong>
          </div>
        </div>
      </div>

      <!-- Passenger Verification & Appeals Panel -->
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:16px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div>
            <h2 style="margin:0;font-size:1.05rem;font-weight:800;color:#0f172a;">Passenger Verification & Appeals</h2>
            <p style="margin:2px 0 0;font-size:0.8rem;color:#64748b;">Inspect CNIC uploads, manage account status (Approve, Reject, Suspend, Terminate, Remove, Reinstate), and review appeals.</p>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" (click)="verifTab.set('verifications')" [style.background]="verifTab() === 'verifications' ? '#0f172a' : '#f1f5f9'" [style.color]="verifTab() === 'verifications' ? '#fff' : '#334155'" style="border:none;border-radius:999px;padding:6px 14px;font-size:0.78rem;font-weight:700;cursor:pointer;">
              CNIC Verifications ({{ verifications().length }})
            </button>
            <button type="button" (click)="verifTab.set('appeals')" [style.background]="verifTab() === 'appeals' ? '#0f172a' : '#f1f5f9'" [style.color]="verifTab() === 'appeals' ? '#fff' : '#334155'" style="border:none;border-radius:999px;padding:6px 14px;font-size:0.78rem;font-weight:700;cursor:pointer;">
              Appeals ({{ appeals().length }})
            </button>
          </div>
        </div>

        @if (verifMsg()) {
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:8px 12px;border-radius:10px;font-size:0.8rem;margin-bottom:10px;">{{ verifMsg() }}</div>
        }

        @if (verifTab() === 'verifications') {
          <div style="overflow-x:auto;">
            <table style="width:100%;border-collapse:collapse;font-size:0.82rem;">
              <thead>
                <tr style="text-align:left;border-bottom:1px solid #e2e8f0;color:#64748b;">
                  <th style="padding:8px;">Passenger</th>
                  <th style="padding:8px;">Status</th>
                  <th style="padding:8px;">CNIC</th>
                  <th style="padding:8px;">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (v of verifications(); track v.userId) {
                  <tr style="border-bottom:1px solid #f1f5f9;">
                    <td style="padding:8px;">
                      <strong style="color:#0f172a;">{{ v.fullName }}</strong>
                      <div style="font-size:0.74rem;color:#64748b;">{{ v.email }} · {{ v.phoneNumber || '—' }}</div>
                    </td>
                    <td style="padding:8px;">
                      <span style="padding:3px 9px;border-radius:999px;font-size:0.74rem;font-weight:700;background:#f1f5f9;color:#334155;">{{ v.accountStatus }}</span>
                    </td>
                    <td style="padding:8px;">
                      @if (v.hasCnicImage) {
                        <button type="button" (click)="viewCnicImage(v)" style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">View CNIC</button>
                      } @else {
                        <span style="font-size:0.74rem;color:#94a3b8;">No upload</span>
                      }
                    </td>
                    <td style="padding:8px;display:flex;flex-wrap:wrap;gap:6px;">
                      <button type="button" (click)="approveVerification(v.userId)" style="border:none;background:#12b76a;color:#fff;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Approve</button>
                      <button type="button" (click)="rejectVerification(v.userId)" style="border:1px solid #fca5a5;background:#fef2f2;color:#dc2626;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Reject</button>
                      <button type="button" (click)="runStatusAction(v.userId, 'Suspend')" style="border:1px solid #fcd34d;background:#fffbeb;color:#92400e;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Suspend</button>
                      <button type="button" (click)="runStatusAction(v.userId, 'Terminate')" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Terminate</button>
                      <button type="button" (click)="runStatusAction(v.userId, 'Remove')" style="border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Remove</button>
                      <button type="button" (click)="runStatusAction(v.userId, 'Reinstate')" style="border:1px solid #059669;background:#ecfdf5;color:#047857;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Reinstate</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div style="overflow-x:auto;">
            @if (appeals().length === 0) {
              <p style="font-size:0.84rem;color:#64748b;margin:8px 0;">No passenger appeals submitted yet.</p>
            } @else {
              <table style="width:100%;border-collapse:collapse;font-size:0.82rem;">
                <thead>
                  <tr style="text-align:left;border-bottom:1px solid #e2e8f0;color:#64748b;">
                    <th style="padding:8px;">Ref #</th>
                    <th style="padding:8px;">Passenger</th>
                    <th style="padding:8px;">Reason</th>
                    <th style="padding:8px;">Status</th>
                    <th style="padding:8px;">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of appeals(); track a.id) {
                    <tr style="border-bottom:1px solid #f1f5f9;">
                      <td style="padding:8px;font-weight:700;">{{ a.referenceNumber }}</td>
                      <td style="padding:8px;">{{ a.passengerName }}<div style="font-size:0.74rem;color:#64748b;">{{ a.email }} ({{ a.accountStatus }})</div></td>
                      <td style="padding:8px;">{{ a.reason }}</td>
                      <td style="padding:8px;"><span style="padding:3px 9px;border-radius:999px;font-size:0.74rem;font-weight:700;background:#f1f5f9;">{{ a.status }}</span></td>
                      <td style="padding:8px;display:flex;gap:6px;">
                        <button type="button" (click)="reviewAppeal(a.id, 'Approved', true)" style="border:none;background:#12b76a;color:#fff;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Approve & Reinstate</button>
                        <button type="button" (click)="reviewAppeal(a.id, 'Rejected', false)" style="border:1px solid #fca5a5;background:#fef2f2;color:#dc2626;border-radius:8px;padding:4px 10px;font-size:0.74rem;font-weight:700;cursor:pointer;">Reject</button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        }
      </div>

      @if (cnicModalUrl()) {
        <div style="position:fixed;inset:0;background:rgba(15,23,42,0.6);z-index:2000;display:grid;place-items:center;padding:16px;" (click)="cnicModalUrl.set(null)">
          <div style="background:#fff;border-radius:16px;padding:16px;max-width:520px;width:100%;" (click)="$event.stopPropagation()">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong>Private CNIC Inspection — {{ cnicModalName() }}</strong>
              <button type="button" (click)="cnicModalUrl.set(null)" style="border:none;background:#f1f5f9;border-radius:999px;width:30px;height:30px;cursor:pointer;">✕</button>
            </div>
            <img [src]="cnicModalUrl()" alt="Passenger CNIC" style="width:100%;max-height:380px;object-fit:contain;border-radius:10px;border:1px solid #e2e8f0;" />
          </div>
        </div>
      }

      <!-- Single-Row Toolbar -->
      <div class="toolbar-card">
        <div class="search-box">
          <app-rs-icon name="search" [size]="18" color="#94a3b8"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onFilterChange()"
            placeholder="Search by name or phone..."
            class="search-input"
          />
          @if (searchQuery) {
            <button type="button" class="clear-btn" (click)="searchQuery = ''; onFilterChange()">
              <app-rs-icon name="x" [size]="14" color="#64748b"></app-rs-icon>
            </button>
          }
        </div>

        <div class="filter-strip">
          <button
            type="button"
            class="tab-btn"
            [class.active]="selectedStatusFilter() === 'All'"
            (click)="selectStatusFilter('All')"
          >
            All ({{ summary().total }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="selectedStatusFilter() === 'Active'"
            (click)="selectStatusFilter('Active')"
          >
            Active ({{ summary().active }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="selectedStatusFilter() === 'Suspended'"
            (click)="selectStatusFilter('Suspended')"
          >
            Suspended ({{ summary().suspended }})
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="selectedStatusFilter() === 'Banned'"
            (click)="selectStatusFilter('Banned')"
          >
            Banned
          </button>
          <button type="button" class="tab-btn" (click)="exportCsv()">
            <app-rs-icon name="download" [size]="15"></app-rs-icon>
            Export CSV
          </button>
        </div>
      </div>

      <!-- Content Container -->
      <div class="table-card">
        @if (loading()) {
          <div class="skeleton-list">
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
          </div>
        } @else if (passengers().length === 0) {
          <div class="empty-state">
            <app-rs-icon name="users" [size]="48" color="#cbd5e1"></app-rs-icon>
            <h3>No passengers found</h3>
            <p>Try modifying your search query or switching tabs.</p>
            <button type="button" class="btn-clear" (click)="clearFilters()">Reset search</button>
          </div>
        } @else {
          <!-- Desktop / Tablet Table View -->
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Passenger</th>
                  <th>Gender</th>
                  <th>Driver Rating</th>
                  <th>Trips Completed</th>
                  <th>Cancellations</th>
                  <th>Status</th>
                  <th style="text-align: right;">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (p of passengers(); track p.id) {
                  <tr>
                    <td>
                      <div class="user-cell" (click)="openPassengerDetail(p)" style="cursor: pointer;">
                        <div class="user-avatar-circle">
                          @if (p.avatar) {
                            <img [src]="p.avatar" alt="" class="avatar-img" />
                          } @else {
                            {{ p.name.charAt(0) || 'P' }}
                          }
                        </div>
                        <div>
                          <div class="cell-primary">{{ p.name }}</div>
                          <div class="cell-sub"><a [href]="'tel:' + p.phone" class="phone-link" (click)="$event.stopPropagation()">{{ p.phone || 'No phone' }}</a></div>
                          <div class="cell-sub text-muted">{{ p.homeAddress || 'Islamabad / Rawalpindi' }}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="gender-pill">{{ p.gender || 'Any' }}</span>
                    </td>
                    <td>
                      <div class="rating-badge">
                        <app-rs-icon name="star" [size]="14" color="#f59e0b"></app-rs-icon>
                        <span class="rating-val">{{ p.rating | number:'1.1-1' }}</span>
                        <span class="rating-sub">({{ p.ratingCount || 0 }})</span>
                      </div>
                    </td>
                    <td>
                      <div class="trip-count">
                        <app-rs-icon name="check" [size]="14" color="#12b76a"></app-rs-icon>
                        <strong>{{ p.completedRides }}</strong> rides
                      </div>
                    </td>
                    <td>
                      <div class="cancel-count" [class.has-cancels]="p.cancelledRides > 2">
                        {{ p.cancelledRides }} cancelled
                      </div>
                    </td>
                    <td>
                      <span class="status-pill" [class.active]="p.isActive" [class.suspended]="!p.isActive">
                        {{ p.isActive ? 'Active' : 'Suspended' }}
                      </span>
                    </td>
                    <td>
                      <div class="actions-cell">
                        <button
                          type="button"
                          class="action-pill primary"
                          (click)="openPassengerDrawer(p)"
                          title="View complete passenger profile"
                        >
                          <app-rs-icon name="user" [size]="14"></app-rs-icon>
                          <span>Profile</span>
                        </button>

                        <button
                          type="button"
                          class="action-pill outline"
                          (click)="viewRideHistory(p)"
                          title="Inspect ride history"
                        >
                          <app-rs-icon name="clock" [size]="14" color="#12b76a"></app-rs-icon>
                          <span>Rides</span>
                        </button>

                        @if (p.isActive) {
                          <button
                            type="button"
                            class="action-pill danger"
                            (click)="promptSuspend(p)"
                          >
                            <span>Suspend</span>
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="action-pill success"
                            (click)="toggleActive(p.id, true)"
                          >
                            <span>Activate</span>
                          </button>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div class="table-pagination">
            <span class="page-meta">Showing {{ passengers().length }} of {{ totalCount() }} passengers</span>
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
                [disabled]="passengers().length < pageSize"
                (click)="setPage(currentPage() + 1)"
              >
                Next
              </button>
            </div>
          </div>
        }
      </div>

      <!-- Suspension Confirmation Modal -->
      @if (suspendModalOpen() && selectedPassenger()) {
        <div class="modal-backdrop" (click)="suspendModalOpen.set(false)">
          <div class="modal-card" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon red">
                <app-rs-icon name="x" [size]="20" color="#dc2626"></app-rs-icon>
              </div>
              <h3 class="modal-title">Suspend passenger account</h3>
            </div>

            <p class="modal-text">
              Are you sure you want to suspend <strong>{{ selectedPassenger()?.name }}</strong>?
              They won't be able to book or take rides.
            </p>

            <div class="modal-actions">
              <button type="button" class="btn-cancel" (click)="suspendModalOpen.set(false)">
                Cancel
              </button>
              <button type="button" class="btn-confirm-danger" (click)="confirmSuspend()">
                Suspend account
              </button>
            </div>
          </div>
        </div>
      }

      <!-- PASSENGER FULL DETAILS DRAWER (NO EMAIL/PASSWORD) -->
      @if (activePassengerDrawer(); as rider) {
        <div class="drawer-backdrop" (click)="activePassengerDrawer.set(null)">
          <div class="passenger-drawer" (click)="$event.stopPropagation()">
            <div class="drawer-header">
              <div class="header-user-row">
                <div class="drawer-avatar">
                  @if (rider.avatar) {
                    <img [src]="rider.avatar" alt="" class="drawer-avatar-img" />
                  } @else {
                    {{ rider.name.charAt(0) || 'P' }}
                  }
                </div>
                <div>
                  <h3 class="drawer-name">{{ rider.name }}</h3>
                  <div class="drawer-meta">
                    <span class="gender-pill">{{ rider.gender }}</span>
                    <span class="status-pill" [class.active]="rider.isActive" [class.suspended]="!rider.isActive">
                      {{ rider.isActive ? 'Active' : 'Suspended' }}
                    </span>
                  </div>
                </div>
              </div>
              <button type="button" class="btn-close-drawer" (click)="activePassengerDrawer.set(null)" aria-label="Close drawer">
                <app-rs-icon name="x" [size]="20"></app-rs-icon>
              </button>
            </div>

            <div class="drawer-body">
              <!-- Contact & Address Card -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Contact &amp; Addresses</h4>
                <div class="detail-row">
                  <span class="detail-label">Phone number:</span>
                  <a [href]="'tel:' + rider.phone" class="phone-link">{{ rider.phone }}</a>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Home address:</span>
                  <span class="detail-val">{{ rider.homeAddress || 'Islamabad' }}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Work / Campus:</span>
                  <span class="detail-val">{{ rider.workAddress || 'Blue Area, Islamabad' }}</span>
                </div>
                <div class="saved-locs-wrap">
                  <span class="detail-label">Saved frequent locations:</span>
                  <div class="loc-chips">
                    @for (loc of (rider.savedLocations || ['Faizabad Interchange', 'Blue Area']); track loc) {
                      <span class="loc-chip">
                        <app-rs-icon name="map-pin" [size]="12" color="#12b76a"></app-rs-icon>
                        <span>{{ loc }}</span>
                      </span>
                    }
                  </div>
                </div>
              </div>

              <!-- Commuter Activity Card -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Commuter Activity &amp; Trust</h4>
                <div class="stats-3col">
                  <div class="stat-col">
                    <span class="stat-num">{{ rider.totalRides || (rider.completedRides + rider.cancelledRides) }}</span>
                    <span class="stat-txt">Total rides</span>
                  </div>
                  <div class="stat-col green">
                    <span class="stat-num">{{ rider.completedRides }}</span>
                    <span class="stat-txt">Completed</span>
                  </div>
                  <div class="stat-col red">
                    <span class="stat-num">{{ rider.cancelledRides }}</span>
                    <span class="stat-txt">Cancelled</span>
                  </div>
                </div>
                <div class="rating-strip">
                  <span class="star-rating">★ {{ rider.rating | number:'1.1-1' }}</span>
                  <span class="rating-count">({{ rider.ratingCount || 0 }} driver ratings)</span>
                  <span class="joined-date">Joined {{ rider.joinedDate || (rider.createdAt | date:'MMM dd, yyyy') }}</span>
                </div>
              </div>

              <!-- Recent Rides List -->
              <div class="drawer-card">
                <h4 class="card-subtitle">Recent Commuter Rides</h4>
                @if (rider.recentRides && rider.recentRides.length > 0) {
                  <div class="recent-rides-list">
                    @for (r of rider.recentRides; track r.id) {
                      <div class="recent-ride-item">
                        <div class="ride-route">
                          <span class="route-point">{{ r.origin }}</span>
                          <span class="route-arrow">→</span>
                          <span class="route-point">{{ r.destination }}</span>
                        </div>
                        <div class="ride-meta-row">
                          <span class="ride-status" [ngClass]="r.status.toLowerCase()">{{ r.status }}</span>
                          <span class="ride-fare">PKR {{ r.fare }}</span>
                          <span class="ride-date">{{ r.date }}</span>
                        </div>
                      </div>
                    }
                  </div>
                } @else {
                  <p class="no-recent">No recent rides found for this passenger.</p>
                }
              </div>
            </div>

            <div class="drawer-footer">
              <button
                type="button"
                class="btn-drawer-action"
                [class.btn-suspend]="rider.isActive"
                [class.btn-activate]="!rider.isActive"
                (click)="toggleActive(rider.id, !rider.isActive); activePassengerDrawer.set(null)"
              >
                {{ rider.isActive ? 'Suspend account' : 'Reactivate account' }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .passengers-page {
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-width: 1400px;
      margin: 0 auto;
    }

    .badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 3px 10px;
      background: #f1f5f9;
      color: #475569;
      border-radius: 9999px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .section-chip.green {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .page-title {
      font-size: 1.5rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.02em;
    }

    .page-sub {
      color: #64748b;
      font-size: 0.88rem;
      margin: 4px 0 0 0;
    }

    /* Summary Stat Strip */
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }

    .stat-card {
      background: rgba(255, 255, 255, 0.95);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 14px 18px;
      display: flex;
      align-items: center;
      gap: 14px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .stat-icon-wrap {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .stat-icon-wrap.grey { background: #f8fafc; border: 1px solid #e2e8f0; }
    .stat-icon-wrap.green { background: #ecfdf3; border: 1px solid #a6f4c5; }
    .stat-icon-wrap.red { background: #fef2f2; border: 1px solid #fecaca; }

    .stat-content {
      display: flex;
      flex-direction: column;
    }

    .stat-label {
      font-size: 0.78rem;
      color: #64748b;
      font-weight: 600;
    }

    .stat-val {
      font-size: 1.35rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* Toolbar */
    .toolbar-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 12px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    .search-box {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 8px 16px;
      flex: 1;
      min-width: 260px;
      max-width: 460px;
      min-height: 44px;
      box-sizing: border-box;
    }

    .search-input {
      flex: 1;
      border: none;
      background: none;
      outline: none;
      font-size: 0.88rem;
      color: #0f172a;
    }

    .clear-btn {
      background: none;
      border: none;
      padding: 4px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .filter-strip {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .tab-btn {
      min-height: 44px;
      padding: 8px 16px;
      border-radius: 9999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .tab-btn.active {
      background: #12b76a;
      color: #ffffff;
      border-color: #12b76a;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
    }

    /* Table Card */
    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .table-responsive {
      overflow-x: auto;
      max-width: 100%;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .data-table th {
      background: #f8fafc;
      padding: 14px 18px;
      font-size: 0.76rem;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
    }

    .data-table td {
      padding: 14px 18px;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.88rem;
      color: #334155;
      vertical-align: middle;
    }

    .user-cell {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .user-avatar-circle {
      width: 40px;
      height: 40px;
      border-radius: 9999px;
      background: #e0f2fe;
      color: #0369a1;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.95rem;
      flex-shrink: 0;
    }

    .cell-primary {
      font-weight: 700;
      color: #0f172a;
    }

    .cell-sub {
      font-size: 0.78rem;
      color: #64748b;
      margin-top: 1px;
    }

    .text-muted {
      color: #94a3b8;
    }

    .phone-link {
      color: #12b76a;
      text-decoration: none;
      font-weight: 600;
    }

    .phone-link:hover {
      text-decoration: underline;
    }

    .gender-pill {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 9999px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.76rem;
      font-weight: 600;
      color: #475569;
    }

    .rating-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #fffbeb;
      border: 1px solid #fde68a;
      padding: 4px 10px;
      border-radius: 9999px;
    }

    .rating-val {
      font-weight: 800;
      color: #92400e;
      font-size: 0.82rem;
    }

    .rating-sub {
      font-size: 0.72rem;
      color: #b45309;
    }

    .trip-count {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.84rem;
    }

    .cancel-count {
      font-size: 0.82rem;
      color: #64748b;
    }

    .cancel-count.has-cancels {
      color: #dc2626;
      font-weight: 700;
    }

    .status-pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 0.76rem;
      font-weight: 700;
    }

    .status-pill.active {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .status-pill.suspended {
      background: #fef2f2;
      color: #b42318;
      border: 1px solid #fecdca;
    }

    .actions-cell {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .action-pill {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      transition: all 0.15s ease;
      border: 1px solid transparent;
    }

    .action-pill.outline {
      background: #ffffff;
      border-color: #d1fae5;
      color: #027a48;
    }

    .action-pill.outline:hover {
      background: #ecfdf3;
    }

    .action-pill.success {
      background: #12b76a;
      color: #ffffff;
    }

    .action-pill.success:hover {
      background: #0e9355;
    }

    .action-pill.danger {
      background: #fef2f2;
      border-color: #fecdca;
      color: #b42318;
    }

    .action-pill.danger:hover {
      background: #fee2e2;
    }

    /* Pagination */
    .table-pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 20px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      flex-wrap: wrap;
      gap: 12px;
    }

    .page-meta {
      font-size: 0.82rem;
      color: #64748b;
    }

    .page-controls {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .page-btn {
      min-height: 44px;
      padding: 0 18px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
    }

    .page-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .current-page-text {
      font-size: 0.82rem;
      font-weight: 600;
      color: #334155;
    }

    /* Skeleton & Empty */
    .skeleton-list {
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .skeleton-row {
      height: 48px;
      background: #f1f5f9;
      border-radius: 12px;
      animation: pulse 1.5s infinite;
    }

    .empty-state {
      padding: 50px 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
    }

    .empty-state h3 {
      margin: 0;
      color: #0f172a;
      font-size: 1.1rem;
    }

    .empty-state p {
      margin: 0;
      color: #64748b;
      font-size: 0.88rem;
    }

    .btn-clear {
      margin-top: 10px;
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: 1px solid #12b76a;
      background: #ffffff;
      color: #027a48;
      font-weight: 700;
      cursor: pointer;
    }

    /* Modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(4px);
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    /* Passenger Details Drawer (No Email/Password) */
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(4px);
      z-index: 1050;
      display: flex;
      justify-content: flex-end;
    }

    .passenger-drawer {
      background: #ffffff;
      width: 480px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      height: 100vh;
      display: flex;
      flex-direction: column;
      box-shadow: -8px 0 32px rgba(15, 23, 42, 0.15);
      animation: slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1);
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

    .header-user-row {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .drawer-avatar {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #e7f8ef;
      color: #12b76a;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.25rem;
      font-weight: 800;
      overflow: hidden;
      flex-shrink: 0;
    }

    .drawer-avatar-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .drawer-name {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 800;
      color: #0f172a;
    }

    .drawer-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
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
    }

    .saved-locs-wrap {
      margin-top: 10px;
    }

    .loc-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }

    .loc-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 0.78rem;
      font-weight: 600;
      color: #334155;
    }

    .stats-3col {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      text-align: center;
      margin-bottom: 12px;
    }

    .stat-col {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 8px;
    }

    .stat-col.green {
      border-color: #a6f4c5;
      background: #f0fdf4;
    }

    .stat-col.red {
      border-color: #fecaca;
      background: #fef2f2;
    }

    .stat-num {
      display: block;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }

    .stat-txt {
      font-size: 0.72rem;
      color: #64748b;
      font-weight: 600;
    }

    .rating-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      font-size: 0.8rem;
    }

    .star-rating {
      font-weight: 800;
      color: #d97706;
    }

    .rating-count {
      color: #64748b;
    }

    .joined-date {
      color: #475569;
      font-size: 0.76rem;
    }

    .recent-rides-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .recent-ride-item {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 8px 12px;
    }

    .ride-route {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      font-size: 0.82rem;
      color: #0f172a;
    }

    .route-arrow {
      color: #12b76a;
    }

    .ride-meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.75rem;
      color: #64748b;
      margin-top: 4px;
    }

    .ride-status {
      font-weight: 700;
      text-transform: uppercase;
      font-size: 0.68rem;
    }

    .ride-status.completed { color: #059669; }
    .ride-status.cancelled { color: #dc2626; }
    .ride-status.inprogress { color: #2563eb; }

    .ride-fare {
      font-weight: 700;
      color: #0f172a;
    }

    .no-recent {
      font-size: 0.82rem;
      color: #94a3b8;
      text-align: center;
      margin: 8px 0;
    }

    .drawer-footer {
      padding: 16px 24px;
      border-top: 1px solid #e2e8f0;
      background: #f8fafc;
    }

    .btn-drawer-action {
      width: 100%;
      min-height: 44px;
      border-radius: 9999px;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
      border: none;
    }

    .btn-suspend {
      background: #dc2626;
      color: #ffffff;
    }

    .btn-activate {
      background: #12b76a;
      color: #ffffff;
    }

    .modal-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 24px;
      width: 100%;
      max-width: calc(100vw - 24px);
      width: 440px;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    }

    .modal-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }

    .modal-icon.red {
      width: 40px;
      height: 40px;
      border-radius: 9999px;
      background: #fee2e2;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .modal-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      color: #0f172a;
    }

    .modal-text {
      color: #475569;
      font-size: 0.9rem;
      line-height: 1.5;
      margin: 0 0 20px 0;
    }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
    }

    .btn-cancel {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-confirm-danger {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: none;
      background: #dc2626;
      color: #ffffff;
      font-weight: 700;
      cursor: pointer;
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
  `]
})
export class AdminPassengersComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private signalR = inject(SignalRService);

  loading = signal(false);
  passengers = signal<AdminPassengerItem[]>([]);
  totalCount = signal(0);
  currentPage = signal(1);
  pageSize = 15;

  summary = signal<{ total: number; active: number; suspended: number }>({
    total: 0,
    active: 0,
    suspended: 0
  });

  searchQuery = '';
  selectedStatusFilter = signal<string>('All');

  suspendModalOpen = signal(false);
  selectedPassenger = signal<AdminPassengerItem | null>(null);
  activePassengerDrawer = signal<AdminPassengerItem | null>(null);

  openPassengerDrawer(p: AdminPassengerItem): void {
    this.activePassengerDrawer.set(p);
  }

  private api = `${environment.apiUrl}/admin`;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.loadPassengers();
    this.loadVerifications();
    this.loadAppeals();

    // Listen to real-time ride and user events
    this.subs.push(
      this.signalR.rideStatusChanged$.subscribe(() => {
        this.loadPassengers();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadPassengers(): void {
    this.loading.set(true);
    let url = `${this.api}/passengers?page=${this.currentPage()}&pageSize=${this.pageSize}`;
    if (this.selectedStatusFilter() !== 'All') {
      url += `&status=${encodeURIComponent(this.selectedStatusFilter())}`;
    }
    if (this.searchQuery.trim()) {
      url += `&q=${encodeURIComponent(this.searchQuery.trim())}`;
    }

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data = res?.data || {};
        this.passengers.set(data.items || data.data || []);
        this.totalCount.set(data.total || 0);
        if (data.summary) {
          this.summary.set(data.summary);
        }
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  openPassengerDetail(p: AdminPassengerItem): void {
    this.router.navigate(['/app/admin/passengers', p.id]);
  }

  exportCsv(): void {
    let url = `${this.api}/passengers/export?`;
    if (this.selectedStatusFilter() !== 'All') url += `status=${encodeURIComponent(this.selectedStatusFilter())}&`;
    if (this.searchQuery.trim()) url += `q=${encodeURIComponent(this.searchQuery.trim())}&`;
    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `passengers-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    });
  }

  onFilterChange(): void {
    this.currentPage.set(1);
    this.loadPassengers();
  }

  selectStatusFilter(f: string): void {
    this.selectedStatusFilter.set(f);
    this.currentPage.set(1);
    this.loadPassengers();
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.selectedStatusFilter.set('All');
    this.currentPage.set(1);
    this.loadPassengers();
  }

  setPage(p: number): void {
    this.currentPage.set(p);
    this.loadPassengers();
  }

  promptSuspend(p: AdminPassengerItem): void {
    this.selectedPassenger.set(p);
    this.suspendModalOpen.set(true);
  }

  confirmSuspend(): void {
    const p = this.selectedPassenger();
    if (!p) return;

    this.toggleActive(p.id, false);
    this.suspendModalOpen.set(false);
  }

  toggleActive(id: string, active: boolean): void {
    this.http.put<any>(`${this.api}/passengers/${id}/status`, { isActive: active }).subscribe({
      next: () => {
        this.loadPassengers();
      }
    });
  }

  viewRideHistory(p: AdminPassengerItem): void {
    this.router.navigate(['/admin/rides'], { queryParams: { search: p.name } });
  }

  verifTab = signal<'verifications' | 'appeals'>('verifications');
  verifications = signal<any[]>([]);
  appeals = signal<any[]>([]);
  verifMsg = signal<string>('');
  cnicModalUrl = signal<string | null>(null);
  cnicModalName = signal<string>('');

  loadVerifications(): void {
    this.http.get<any>(`${this.api}/passenger-verifications`).subscribe({
      next: (res) => this.verifications.set(res?.data || []),
      error: () => {}
    });
  }

  loadAppeals(): void {
    this.http.get<any>(`${this.api}/appeals`).subscribe({
      next: (res) => this.appeals.set(res?.data || []),
      error: () => {}
    });
  }

  viewCnicImage(v: any): void {
    this.http.get(`${this.api}/passenger-verifications/${v.userId}/cnic`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.cnicModalName.set(v.fullName);
        this.cnicModalUrl.set(url);
      },
      error: () => this.verifMsg.set('Could not load private CNIC image.')
    });
  }

  approveVerification(userId: string): void {
    this.http.post<any>(`${this.api}/passenger-verifications/${userId}/approve`, {}).subscribe({
      next: (res) => {
        this.verifMsg.set(res?.message || 'Approved.');
        this.loadVerifications();
        this.loadPassengers();
      }
    });
  }

  rejectVerification(userId: string): void {
    this.http.post<any>(`${this.api}/passenger-verifications/${userId}/reject`, { reason: 'CNIC image rejected by Admin' }).subscribe({
      next: (res) => {
        this.verifMsg.set(res?.message || 'Rejected.');
        this.loadVerifications();
      }
    });
  }

  runStatusAction(userId: string, action: string): void {
    this.http.post<any>(`${this.api}/passengers/${userId}/status-action`, { action, reason: `${action} by Admin` }).subscribe({
      next: (res) => {
        this.verifMsg.set(res?.message || `Updated to ${action}.`);
        this.loadVerifications();
        this.loadPassengers();
      }
    });
  }

  reviewAppeal(appealId: string, decision: string, reinstateAccount: boolean): void {
    this.http.post<any>(`${this.api}/appeals/${appealId}/review`, { decision, reinstateAccount, adminNote: `${decision} by Admin` }).subscribe({
      next: (res) => {
        this.verifMsg.set(res?.message || `Appeal ${decision}.`);
        this.loadAppeals();
        this.loadVerifications();
        this.loadPassengers();
      }
    });
  }
}
