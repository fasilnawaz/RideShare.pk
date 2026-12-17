import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

export interface AdminTopUpItem {
  id: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  driverAvatar?: string;
  driverVehicle?: string;
  driverPlate?: string;
  driverWalletBalance?: number;
  amount: number;
  senderPhone: string;
  transactionId: string;
  screenshotUrl?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  adminNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface AdminDriverWalletItem {
  driverId: string;
  driverName: string;
  driverPhone: string;
  balance: number;
  totalCommissionPaid: number;
  averageRating: number;
  totalRidesCompleted: number;
  isAvailable: boolean;
  canAcceptRides: boolean;
  status: 'Active' | 'Low balance' | 'Blocked';
  lastRechargeDate?: string;
}

@Component({
  selector: 'app-admin-wallets',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="wallets-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Financial Operations</span>
            <span class="section-chip green">Real-Time Sync</span>
          </div>
          <h1 class="page-title">Wallets &amp; Top-ups</h1>
          <p class="page-sub">
            Approve EasyPaisa top-ups and manage driver balances.
          </p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-refresh" (click)="loadAllData()" [disabled]="topUpLoading() || driverLoading()">
            <app-rs-icon name="rotate-cw" [size]="16"></app-rs-icon>
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <!-- Quick Metrics Strip -->
      <div class="metrics-grid">
        <div class="metric-card alert-card" [class.has-pending]="pendingCount() > 0">
          <div class="metric-icon-wrap amber">
            <app-rs-icon name="clock" [size]="20" color="#d97706"></app-rs-icon>
          </div>
          <div class="metric-info">
            <span class="metric-label">Pending approvals</span>
            <strong class="metric-val">{{ pendingCount() }}</strong>
          </div>
        </div>

        <div class="metric-card">
          <div class="metric-icon-wrap green">
            <app-rs-icon name="wallet" [size]="20" color="#12b76a"></app-rs-icon>
          </div>
          <div class="metric-info">
            <span class="metric-label">Total drivers</span>
            <strong class="metric-val">{{ driverWallets().length }}</strong>
          </div>
        </div>

        <div class="metric-card">
          <div class="metric-icon-wrap blue">
            <app-rs-icon name="check-circle" [size]="20" color="#0284c7"></app-rs-icon>
          </div>
          <div class="metric-info">
            <span class="metric-label">Can accept rides</span>
            <strong class="metric-val">{{ activeDriverCount() }}</strong>
          </div>
        </div>

        <div class="metric-card">
          <div class="metric-icon-wrap purple">
            <app-rs-icon name="percent" [size]="20" color="#7c3aed"></app-rs-icon>
          </div>
          <div class="metric-info">
            <span class="metric-label">Total commissions collected</span>
            <strong class="metric-val">PKR {{ totalCommissionCollected() | number:'1.0-0' }}</strong>
          </div>
        </div>
      </div>

      <!-- 5A. PRIORITY SECTION: PENDING EASYPAISA APPROVAL QUEUE -->
      <section class="panel-section priority-section">
        <div class="section-title-bar">
          <div class="title-with-badge">
            <h2 class="section-title">Pending EasyPaisa Top-Up Requests</h2>
            @if (pendingCount() > 0) {
              <span class="live-pulse-badge">{{ pendingCount() }} pending</span>
            }
          </div>
          <span class="section-note">Approve valid TIDs to credit driver wallets.</span>
        </div>

        <div class="table-card">
          @if (topUpLoading() && pendingRequests().length === 0) {
            <div class="skeleton-list">
              <div class="skeleton-row"></div>
              <div class="skeleton-row"></div>
            </div>
          } @else if (pendingRequests().length === 0) {
            <div class="empty-state">
              <div class="empty-icon-wrap">
                <app-rs-icon name="check-circle" [size]="40" color="#12b76a"></app-rs-icon>
              </div>
              <h3>Queue is clear</h3>
              <p>All driver EasyPaisa recharge requests have been reviewed.</p>
            </div>
          } @else {
            <div class="table-responsive">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Driver details</th>
                    <th>Requested amount</th>
                    <th>EasyPaisa TID</th>
                    <th>Sender phone</th>
                    <th>Submitted time</th>
                    <th>Proof</th>
                    <th style="text-align: right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (req of pendingRequests(); track req.id) {
                    <tr class="pending-row">
                      <td>
                        <div class="driver-cell">
                          @if (req.driverAvatar) {
                            <img [src]="req.driverAvatar" class="avatar-tiny-img" alt="" />
                          } @else {
                            <div class="avatar-tiny">{{ req.driverName ? req.driverName.charAt(0) : 'D' }}</div>
                          }
                          <div>
                            <div class="driver-name">{{ req.driverName }}</div>
                            <a [href]="'tel:' + req.driverPhone" class="driver-phone">{{ req.driverPhone }}</a>
                            <div class="driver-sub-meta">
                              <span>{{ req.driverVehicle || 'Toyota Corolla' }} · {{ req.driverPlate || 'REG-000' }}</span>
                              <span class="sub-bal">Balance: PKR {{ (req.driverWalletBalance || 0) | number:'1.0-0' }}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div class="amount-pill">PKR {{ req.amount | number:'1.0-0' }}</div>
                      </td>
                      <td>
                        <div class="tid-badge" (click)="copyTid(req.transactionId)" title="Click to copy TID">
                          <code>{{ req.transactionId }}</code>
                          <app-rs-icon name="copy" [size]="12" color="#64748b"></app-rs-icon>
                        </div>
                      </td>
                      <td>
                        <span class="sender-num">{{ req.senderPhone || req.driverPhone }}</span>
                      </td>
                      <td>
                        <div class="date-cell">
                          <span class="date-time">{{ req.createdAt | date:'shortTime' }}</span>
                          <span class="date-sub">{{ req.createdAt | date:'mediumDate' }}</span>
                        </div>
                      </td>
                      <td>
                        @if (req.screenshotUrl) {
                          <div class="receipt-cell">
                            <img [src]="req.screenshotUrl" alt="Receipt preview" class="receipt-thumb" (click)="openScreenshot(req.screenshotUrl)" />
                            <button type="button" class="btn-proof" (click)="openScreenshot(req.screenshotUrl)">
                              <app-rs-icon name="maximize" [size]="14"></app-rs-icon>
                              <span>View receipt</span>
                            </button>
                          </div>
                        } @else {
                          <span class="no-proof">No screenshot</span>
                        }
                      </td>
                      <td style="text-align: right;">
                        <div class="action-btn-group">
                          <button
                            type="button"
                            class="btn-approve"
                            (click)="approveTopUp(req)"
                            [disabled]="actionLoading() === req.id"
                          >
                            <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                            <span>{{ actionLoading() === req.id ? 'Crediting…' : 'Approve & Credit' }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn-reject"
                            (click)="openRejectModal(req)"
                            [disabled]="actionLoading() === req.id"
                          >
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      </section>

      <!-- 5B. ALL DRIVER WALLETS & MANUAL ADJUSTMENT -->
      <section class="panel-section">
        <div class="section-title-bar">
          <div>
            <h2 class="section-title">Fleet Driver Wallets</h2>
            <p class="section-note">Inspect live balances, total 5% commissions paid, and manually adjust balances.</p>
          </div>
          <div class="search-wrap">
            <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
            <input
              type="text"
              [(ngModel)]="driverSearch"
              (ngModelChange)="filterDrivers()"
              placeholder="Search driver by name, phone..."
              class="search-input"
            />
          </div>
        </div>

        <div class="table-card">
          @if (driverLoading() && filteredDrivers().length === 0) {
            <div class="skeleton-list">
              <div class="skeleton-row"></div>
              <div class="skeleton-row"></div>
              <div class="skeleton-row"></div>
            </div>
          } @else if (filteredDrivers().length === 0) {
            <div class="empty-state">
              <div class="empty-icon-wrap">
                <app-rs-icon name="user" [size]="40" color="#94a3b8"></app-rs-icon>
              </div>
              <h3>No drivers found</h3>
              <p>Try modifying your search query.</p>
            </div>
          } @else {
            <div class="table-responsive">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Driver</th>
                    <th>Current balance</th>
                    <th>5% Commission paid</th>
                    <th>Status</th>
                    <th>Accept rides</th>
                    <th style="text-align: right;">Manual action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of filteredDrivers(); track d.driverId) {
                    <tr>
                      <td>
                        <div class="driver-cell">
                          <div class="avatar-tiny" [class.online-border]="d.isAvailable">{{ d.driverName ? d.driverName.charAt(0) : 'D' }}</div>
                          <div>
                            <div class="driver-name">{{ d.driverName }}</div>
                            <div class="driver-phone">{{ d.driverPhone }}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div class="balance-cell" [class.low-bal]="d.balance < 200">
                          <strong>PKR {{ d.balance | number:'1.0-0' }}</strong>
                          @if (d.balance < 200) {
                            <span class="low-bal-chip">Low</span>
                          }
                        </div>
                      </td>
                      <td>
                        <span class="commission-text">PKR {{ d.totalCommissionPaid | number:'1.0-0' }}</span>
                      </td>
                      <td>
                        <span class="status-pill" [ngClass]="d.isAvailable ? 'online' : 'offline'">
                          {{ d.isAvailable ? 'Online' : 'Offline' }}
                        </span>
                      </td>
                      <td>
                        <span class="eligible-badge" [class.eligible]="d.canAcceptRides">
                          {{ d.canAcceptRides ? 'Eligible' : 'Recharge needed' }}
                        </span>
                      </td>
                      <td style="text-align: right;">
                        <button type="button" class="btn-adjust" (click)="openAdjustModal(d)">
                          <app-rs-icon name="sliders" [size]="14"></app-rs-icon>
                          <span>+ Adjust balance</span>
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      </section>

      <!-- REJECT MODAL -->
      @if (rejectModalOpen()) {
        <div class="modal-scrim" (click)="closeRejectModal()">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon red">
                <app-rs-icon name="alert-triangle" [size]="20" color="#dc2626"></app-rs-icon>
              </div>
              <h3 class="modal-title">Reject Top-Up Request</h3>
            </div>
            <p class="modal-desc">
              Rejecting recharge for <strong>{{ activeRejectItem()?.driverName }}</strong> (PKR {{ activeRejectItem()?.amount | number:'1.0-0' }}).
              Provide a clear reason for the driver:
            </p>

            <div class="form-group">
              <label class="form-label">Rejection reason *</label>
              <textarea
                [(ngModel)]="rejectReason"
                rows="3"
                placeholder="e.g. Invalid TID or payment not received"
                class="form-textarea"
              ></textarea>
            </div>

            @if (rejectError()) {
              <div class="inline-error">{{ rejectError() }}</div>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeRejectModal()">Cancel</button>
              <button
                type="button"
                class="btn-danger"
                (click)="confirmRejectTopUp()"
                [disabled]="!rejectReason.trim() || actionLoading() === activeRejectItem()?.id"
              >
                {{ actionLoading() === activeRejectItem()?.id ? 'Rejecting…' : 'Reject request' }}
              </button>
            </div>
          </div>
        </div>
      }

      <!-- MANUAL BALANCE ADJUSTMENT MODAL -->
      @if (adjustModalOpen()) {
        <div class="modal-scrim" (click)="closeAdjustModal()">
          <div class="modal-dialog" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon green">
                <app-rs-icon name="sliders" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <h3 class="modal-title">Adjust Driver Wallet Balance</h3>
            </div>
            <p class="modal-desc">
              Driver: <strong>{{ activeAdjustDriver()?.driverName }}</strong><br />
              Current balance: <strong>PKR {{ activeAdjustDriver()?.balance | number:'1.0-0' }}</strong>
            </p>

            <div class="form-group">
              <label class="form-label">Adjustment amount (PKR) *</label>
              <input
                type="number"
                [(ngModel)]="adjustAmount"
                placeholder="e.g. 500 for credit, -200 for debit"
                class="form-input"
              />
              <span class="form-hint">Enter positive amount to credit, negative to deduct.</span>
            </div>

            <div class="form-group">
              <label class="form-label">Audit reason / note *</label>
              <input
                type="text"
                [(ngModel)]="adjustReason"
                placeholder="e.g. Promotional bonus, Cash recharge reconciliation"
                class="form-input"
              />
            </div>

            @if (adjustError()) {
              <div class="inline-error">{{ adjustError() }}</div>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeAdjustModal()">Cancel</button>
              <button
                type="button"
                class="btn-primary"
                (click)="confirmAdjustWallet()"
                [disabled]="!adjustAmount || !adjustReason.trim() || actionLoading() === activeAdjustDriver()?.driverId"
              >
                {{ actionLoading() === activeAdjustDriver()?.driverId ? 'Saving…' : 'Apply adjustment' }}
              </button>
            </div>
          </div>
        </div>
      }

      <!-- SCREENSHOT VIEWER MODAL WITH LIGHTBOX ZOOM -->
      @if (screenshotModalUrl()) {
        <div class="modal-scrim" (click)="closeScreenshotModal()">
          <div class="screenshot-dialog" (click)="$event.stopPropagation()">
            <div class="screenshot-head">
              <div class="head-left">
                <app-rs-icon name="image" [size]="18" color="#12b76a"></app-rs-icon>
                <span>EasyPaisa Payment Receipt</span>
              </div>
              <div class="zoom-controls">
                <button type="button" class="btn-zoom" (click)="zoomOut()" [disabled]="zoomScale() <= 0.7" title="Zoom out">−</button>
                <span class="zoom-level">{{ (zoomScale() * 100) | number:'1.0-0' }}%</span>
                <button type="button" class="btn-zoom" (click)="zoomIn()" [disabled]="zoomScale() >= 2.5" title="Zoom in">+</button>
                <button type="button" class="btn-zoom reset" (click)="zoomScale.set(1.0)" title="Reset zoom">Reset</button>
                <button type="button" class="btn-icon" (click)="closeScreenshotModal()" aria-label="Close modal">
                  <app-rs-icon name="x" [size]="18"></app-rs-icon>
                </button>
              </div>
            </div>
            <div class="lightbox-img-wrap">
              <img [src]="screenshotModalUrl()" alt="Payment proof receipt" class="screenshot-img" [style.transform]="'scale(' + zoomScale() + ')'" />
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .wallets-page {
      display: flex;
      flex-direction: column;
      gap: 24px;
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

    .btn-refresh {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      color: #334155;
      font-size: 0.85rem;
      font-weight: 600;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-refresh:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    /* Metrics Strip */
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
    }

    .metric-card {
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(12px);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 16px 20px;
      display: flex;
      align-items: center;
      gap: 16px;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
    }

    .metric-card.alert-card.has-pending {
      border-color: #f59e0b;
      background: #fffbeb;
    }

    .metric-icon-wrap {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .metric-icon-wrap.amber { background: #fef3c7; }
    .metric-icon-wrap.green { background: #e7f8ef; }
    .metric-icon-wrap.blue { background: #e0f2fe; }
    .metric-icon-wrap.purple { background: #ede9fe; }

    .metric-info {
      display: flex;
      flex-direction: column;
    }

    .metric-label {
      font-size: 0.78rem;
      color: #64748b;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .metric-val {
      font-size: 1.35rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* Panels & Tables */
    .panel-section {
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(12px);
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.03);
    }

    .priority-section {
      border-color: #bbf7d0;
      background: linear-gradient(180deg, #f0fdf4 0%, #ffffff 60px);
    }

    .section-title-bar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .title-with-badge {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .section-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }

    .section-note {
      font-size: 0.84rem;
      color: #64748b;
      margin: 2px 0 0 0;
    }

    .live-pulse-badge {
      background: #f59e0b;
      color: #ffffff;
      font-size: 0.72rem;
      font-weight: 800;
      padding: 3px 10px;
      border-radius: 9999px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      animation: pulse 1.8s infinite;
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.6; }
    }

    .search-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 6px 14px;
      min-width: 260px;
    }

    .search-input {
      border: none;
      background: transparent;
      outline: none;
      font-size: 0.85rem;
      width: 100%;
      color: #1e293b;
    }

    .table-card {
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid #f1f5f9;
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

    .driver-cell {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .avatar-tiny {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: #e2e8f0;
      color: #1e293b;
      font-weight: 700;
      font-size: 0.82rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .avatar-tiny.online-border {
      box-shadow: 0 0 0 2px #12b76a;
    }

    .driver-name {
      font-weight: 700;
      color: #0f172a;
    }

    .driver-phone {
      font-size: 0.78rem;
      color: #64748b;
      text-decoration: none;
    }

    .amount-pill {
      display: inline-block;
      font-weight: 800;
      color: #027a48;
      background: #ecfdf3;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 0.85rem;
    }

    .tid-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #f1f5f9;
      padding: 4px 8px;
      border-radius: 6px;
      cursor: pointer;
      border: 1px dashed #cbd5e1;
    }

    .tid-badge code {
      font-family: monospace;
      font-weight: 700;
      color: #0f172a;
      font-size: 0.82rem;
    }

    .date-cell {
      display: flex;
      flex-direction: column;
    }

    .date-time {
      font-weight: 600;
      font-size: 0.82rem;
    }

    .date-sub {
      font-size: 0.72rem;
      color: #64748b;
    }

    .btn-proof {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      padding: 4px 8px;
      border-radius: 9999px;
      font-size: 0.76rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
    }

    .no-proof {
      font-size: 0.76rem;
      color: #94a3b8;
    }

    .action-btn-group {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .btn-approve {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #12b76a;
      color: #ffffff;
      border: none;
      padding: 8px 16px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 700;
      min-height: 44px;
      cursor: pointer;
      transition: background 0.15s ease;
    }

    .btn-approve:hover {
      background: #0ea65c;
    }

    .btn-reject {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      color: #dc2626;
      border: 1px solid #fecaca;
      padding: 8px 16px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-reject:hover {
      background: #fef2f2;
      border-color: #fca5a5;
    }

    .btn-adjust {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 6px 14px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      color: #1e293b;
      min-height: 44px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .btn-adjust:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    .balance-cell {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .balance-cell.low-bal strong {
      color: #dc2626;
    }

    .low-bal-chip {
      background: #fee2e2;
      color: #991b1b;
      font-size: 0.68rem;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 9999px;
    }

    .status-pill {
      display: inline-block;
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 9999px;
    }

    .status-pill.online {
      background: #ecfdf3;
      color: #027a48;
    }

    .status-pill.offline {
      background: #f1f5f9;
      color: #64748b;
    }

    .eligible-badge {
      font-size: 0.78rem;
      font-weight: 600;
      color: #dc2626;
    }

    .eligible-badge.eligible {
      color: #027a48;
    }

    /* Modals & Dialogs */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(6px);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .modal-dialog {
      background: #ffffff;
      border-radius: 20px;
      max-width: calc(100vw - 24px);
      width: 480px;
      box-sizing: border-box;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.15);
      animation: popIn 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes popIn {
      0% { transform: scale(0.96); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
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

    .modal-icon.red { background: #fee2e2; }
    .modal-icon.green { background: #e7f8ef; }

    .modal-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }

    .modal-desc {
      font-size: 0.88rem;
      color: #475569;
      margin: 0 0 16px 0;
      line-height: 1.4;
    }

    .form-group {
      margin-bottom: 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .form-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
    }

    .form-input, .form-textarea {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 0.88rem;
      color: #0f172a;
      outline: none;
      font-family: inherit;
    }

    .form-input:focus, .form-textarea:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }

    .form-hint {
      font-size: 0.72rem;
      color: #64748b;
    }

    .inline-error {
      background: #fee2e2;
      color: #991b1b;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 0.82rem;
      margin-bottom: 12px;
    }

    .modal-actions {
      display: flex;
      align-items: center;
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

    .btn-danger {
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

    .receipt-cell {
      display: flex;
      flex-direction: column;
      gap: 6px;
      align-items: flex-start;
    }
    .receipt-thumb {
      width: 140px;
      height: 140px;
      object-fit: cover;
      border-radius: 12px;
      cursor: pointer;
      border: 1px solid #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .receipt-thumb:hover {
      transform: scale(1.03);
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.2);
    }
    .avatar-tiny-img {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      object-fit: cover;
    }
    .driver-sub-meta {
      display: flex;
      flex-direction: column;
      font-size: 0.72rem;
      color: #64748b;
      margin-top: 2px;
    }
    .driver-sub-meta .sub-bal {
      color: #12b76a;
      font-weight: 700;
    }
    .zoom-controls {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .btn-zoom {
      min-width: 28px;
      height: 28px;
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .btn-zoom.reset {
      font-size: 0.75rem;
      font-weight: 600;
    }
    .zoom-level {
      font-size: 0.8rem;
      font-weight: 600;
      color: #475569;
      min-width: 42px;
      text-align: center;
    }
    .lightbox-img-wrap {
      overflow: auto;
      max-height: 80vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: #0f172a;
    }
    .lightbox-img-wrap .screenshot-img {
      transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      transform-origin: center center;
    }

    .screenshot-dialog {
      background: #ffffff;
      border-radius: 16px;
      max-width: 90vw;
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .screenshot-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-bottom: 1px solid #e2e8f0;
      font-weight: 700;
      font-size: 0.9rem;
    }

    .screenshot-img {
      max-width: 100%;
      max-height: 80vh;
      object-fit: contain;
    }

    .btn-icon {
      background: none;
      border: none;
      cursor: pointer;
      padding: 4px;
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .empty-icon-wrap {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 4px;
    }

    .skeleton-list {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .skeleton-row {
      height: 48px;
      background: #f1f5f9;
      border-radius: 8px;
      animation: pulse 1.5s infinite;
    }
  `]
})
export class AdminWalletsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  private api = `${environment.apiUrl}/admin`;
  private subs: Subscription[] = [];

  // Top-ups state
  pendingRequests = signal<AdminTopUpItem[]>([]);
  pendingCount = computed(() => this.pendingRequests().length);
  topUpLoading = signal(false);
  zoomScale = signal<number>(1.0);

  // Drivers state
  driverWallets = signal<AdminDriverWalletItem[]>([]);
  filteredDrivers = signal<AdminDriverWalletItem[]>([]);
  driverLoading = signal(false);
  driverSearch = '';

  activeDriverCount = computed(() =>
    this.driverWallets().filter(d => d.canAcceptRides).length
  );

  totalCommissionCollected = computed(() =>
    this.driverWallets().reduce((acc, d) => acc + (d.totalCommissionPaid || 0), 0)
  );

  // Modals & Action loading
  actionLoading = signal<string | null>(null);

  // Reject modal
  rejectModalOpen = signal(false);
  activeRejectItem = signal<AdminTopUpItem | null>(null);
  rejectReason = '';
  rejectError = signal<string | null>(null);

  // Adjust modal
  adjustModalOpen = signal(false);
  activeAdjustDriver = signal<AdminDriverWalletItem | null>(null);
  adjustAmount: number | null = null;
  adjustReason = '';
  adjustError = signal<string | null>(null);

  // Screenshot modal
  screenshotModalUrl = signal<string | null>(null);

  ngOnInit(): void {
    this.loadAllData();

    // SignalR listeners for real-time wallet sync
    this.subs.push(
      this.signalR.topUpRequested$.subscribe(() => {
        this.loadTopUps();
      })
    );

    this.subs.push(
      this.signalR.topUpApproved$.subscribe(() => {
        this.loadTopUps();
        this.loadDrivers();
      })
    );

    this.subs.push(
      this.signalR.topUpRejected$.subscribe(() => {
        this.loadTopUps();
      })
    );

    this.subs.push(
      this.signalR.driverWalletUpdated$.subscribe(() => {
        this.loadDrivers();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadAllData(): void {
    this.loadTopUps();
    this.loadDrivers();
  }

  loadTopUps(): void {
    this.topUpLoading.set(true);
    this.http.get<any>(`${this.api}/wallet/topups?status=Pending`).subscribe({
      next: (res) => {
        this.topUpLoading.set(false);
        const data = res?.data?.data || res?.data || [];
        this.pendingRequests.set(data);
      },
      error: () => this.topUpLoading.set(false)
    });
  }

  loadDrivers(): void {
    this.driverLoading.set(true);
    this.http.get<any>(`${this.api}/wallet/drivers`).subscribe({
      next: (res) => {
        this.driverLoading.set(false);
        const data = res?.data?.data || res?.data || [];
        this.driverWallets.set(data);
        this.filterDrivers();
      },
      error: () => this.driverLoading.set(false)
    });
  }

  filterDrivers(): void {
    const q = this.driverSearch.trim().toLowerCase();
    if (!q) {
      this.filteredDrivers.set(this.driverWallets());
    } else {
      this.filteredDrivers.set(
        this.driverWallets().filter(d =>
          d.driverName.toLowerCase().includes(q) || d.driverPhone.includes(q)
        )
      );
    }
  }

  approveTopUp(req: AdminTopUpItem): void {
    this.actionLoading.set(req.id);
    this.http.put<any>(`${this.api}/wallet/topups/${req.id}/approve`, {}).subscribe({
      next: () => {
        this.actionLoading.set(null);
        this.loadTopUps();
        this.loadDrivers();
      },
      error: () => {
        this.actionLoading.set(null);
      }
    });
  }

  openRejectModal(req: AdminTopUpItem): void {
    this.activeRejectItem.set(req);
    this.rejectReason = '';
    this.rejectError.set(null);
    this.rejectModalOpen.set(true);
  }

  closeRejectModal(): void {
    this.rejectModalOpen.set(false);
    this.activeRejectItem.set(null);
    this.rejectReason = '';
    this.rejectError.set(null);
  }

  confirmRejectTopUp(): void {
    const item = this.activeRejectItem();
    if (!item) return;

    if (!this.rejectReason.trim()) {
      this.rejectError.set('Please provide a reason for rejection.');
      return;
    }

    this.actionLoading.set(item.id);
    this.rejectError.set(null);
    this.http.put<any>(`${this.api}/wallet/topups/${item.id}/reject`, {
      reason: this.rejectReason.trim()
    }).subscribe({
      next: () => {
        this.actionLoading.set(null);
        this.closeRejectModal();
        this.loadTopUps();
      },
      error: (err) => {
        this.actionLoading.set(null);
        this.rejectError.set(err?.error?.message || 'Failed to reject top-up request.');
      }
    });
  }

  openAdjustModal(driver: AdminDriverWalletItem): void {
    this.activeAdjustDriver.set(driver);
    this.adjustAmount = null;
    this.adjustReason = '';
    this.adjustError.set(null);
    this.adjustModalOpen.set(true);
  }

  closeAdjustModal(): void {
    this.adjustModalOpen.set(false);
    this.activeAdjustDriver.set(null);
    this.adjustAmount = null;
    this.adjustReason = '';
    this.adjustError.set(null);
  }

  confirmAdjustWallet(): void {
    const d = this.activeAdjustDriver();
    if (!d) return;

    if (!this.adjustAmount || this.adjustAmount === 0) {
      this.adjustError.set('Please enter a non-zero adjustment amount.');
      return;
    }

    if (!this.adjustReason.trim()) {
      this.adjustError.set('Reason/Note is required for manual balance adjustment.');
      return;
    }

    this.actionLoading.set(d.driverId);
    this.adjustError.set(null);

    this.http.post<any>(`${this.api}/wallet/drivers/${d.driverId}/adjust`, {
      amount: this.adjustAmount,
      reason: this.adjustReason.trim()
    }).subscribe({
      next: () => {
        this.actionLoading.set(null);
        this.closeAdjustModal();
        this.loadDrivers();
      },
      error: (err) => {
        this.actionLoading.set(null);
        this.adjustError.set(err?.error?.message || 'Failed to adjust wallet balance.');
      }
    });
  }

  openScreenshot(url: string): void {
    this.screenshotModalUrl.set(url);
    this.zoomScale.set(1.0);
  }

  closeScreenshotModal(): void {
    this.screenshotModalUrl.set(null);
    this.zoomScale.set(1.0);
  }

  zoomIn(): void {
    this.zoomScale.update(s => Math.min(2.5, Math.round((s + 0.25) * 100) / 100));
  }

  zoomOut(): void {
    this.zoomScale.update(s => Math.max(0.7, Math.round((s - 0.25) * 100) / 100));
  }

  copyTid(tid: string): void {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(tid);
    }
  }
}
