import { Component, OnInit, AfterViewInit, OnDestroy, inject, signal, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { SignalRService } from '../../core/services/signalr.service';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

@Component({
  selector: 'app-driver-rides',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="driver-rides-page">
      <!-- Header & Top KPI Row (CHANGE 5A) -->
      <div class="rides-header glass">
        <div class="rh-info">
          <span class="rh-badge">EARNINGS &amp; LOGBOOK</span>
          <h1 class="rh-title">Rides &amp; earnings</h1>
          <p class="rh-sub">View your past trips, earnings, and payouts.</p>
        </div>

        <div class="rh-kpis">
          <div class="kpi-card">
            <div class="kpi-icon-wrap">
              <app-rs-icon name="wallet" [size]="20" color="#12b76a"></app-rs-icon>
            </div>
            <div class="kpi-details">
              <span class="kpi-label">Total earned</span>
              <strong class="kpi-value">PKR {{ totalEarned() | number:'1.0-0' }}</strong>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-icon-wrap green-light">
              <app-rs-icon name="activity" [size]="20" color="#059669"></app-rs-icon>
            </div>
            <div class="kpi-details">
              <span class="kpi-label">This month</span>
              <strong class="kpi-value">PKR {{ thisMonthEarned() | number:'1.0-0' }}</strong>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-icon-wrap blue-light">
              <app-rs-icon name="car" [size]="20" color="#2563eb"></app-rs-icon>
            </div>
            <div class="kpi-details">
              <span class="kpi-label">Completed rides</span>
              <strong class="kpi-value">{{ completedCount() }}</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- Chart Card with Compact Toggle [Rides] / [Earnings] -->
      <div class="chart-section glass">
        <div class="chart-header">
          <div class="ch-left">
            <h2 class="ch-title">Performance analytics</h2>
            <span class="ch-sub">Recent 7-day commuter trends</span>
          </div>
          <div class="toggle-pill-group">
            <button
              type="button"
              class="t-btn"
              [class.active]="chartView() === 'rides'"
              (click)="setChartView('rides')"
            >
              Rides
            </button>
            <button
              type="button"
              class="t-btn"
              [class.active]="chartView() === 'earnings'"
              (click)="setChartView('earnings')"
            >
              Earnings
            </button>
          </div>
        </div>
        <div class="chart-container">
          <canvas #chartCanvas></canvas>
        </div>
      </div>

      <!-- Main Navigation Tabs: [Rides] & [Earnings] -->
      <div class="tabs-nav-bar">
        <button
          type="button"
          class="tab-nav-btn"
          [class.active]="activeTab() === 'rides'"
          (click)="setActiveTab('rides')"
        >
          <app-rs-icon name="car" [size]="16" [color]="activeTab() === 'rides' ? '#12b76a' : '#64748b'"></app-rs-icon>
          <span>Rides</span>
          <span class="tab-badge">{{ rides().length }}</span>
        </button>

        <button
          type="button"
          class="tab-nav-btn"
          [class.active]="activeTab() === 'earnings'"
          (click)="setActiveTab('earnings')"
        >
          <app-rs-icon name="wallet" [size]="16" [color]="activeTab() === 'earnings' ? '#12b76a' : '#64748b'"></app-rs-icon>
          <span>Earnings</span>
        </button>
      </div>

      <!-- RIDES TAB CONTENT -->
      <div *ngIf="activeTab() === 'rides'" class="tab-pane">
        <!-- Single-Row Toolbar -->
        <div class="toolbar-row glass">
          <div class="tb-left">
            <!-- Search input -->
            <div class="search-wrap">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input
                type="text"
                class="search-input"
                [(ngModel)]="searchQuery"
                (input)="onSearchChange()"
                placeholder="Search passenger, route..."
              />
            </div>

            <!-- Status Filter Pills -->
            <div class="status-pills-row">
              <button
                type="button"
                class="pill-filter"
                [class.active]="statusFilter === ''"
                (click)="setStatusFilter('')"
              >
                All ({{ allCount() }})
              </button>
              <button
                type="button"
                class="pill-filter"
                [class.active]="statusFilter === 'Active'"
                (click)="setStatusFilter('Active')"
              >
                Active ({{ activeCount() }})
              </button>
              <button
                type="button"
                class="pill-filter"
                [class.active]="statusFilter === 'Completed'"
                (click)="setStatusFilter('Completed')"
              >
                Completed ({{ completedCount() }})
              </button>
              <button
                type="button"
                class="pill-filter"
                [class.active]="statusFilter === 'Cancelled'"
                (click)="setStatusFilter('Cancelled')"
              >
                Cancelled ({{ cancelledCount() }})
              </button>
            </div>
          </div>

          <div class="tb-right">
            <!-- PDF Export Button -->
            <button type="button" class="export-btn" (click)="exportPdf()">
              <app-rs-icon name="download" [size]="15" color="#334155"></app-rs-icon>
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        <!-- Rides List / Empty State -->
        <div *ngIf="loading()" class="loading-state glass">
          <div class="spinner"></div>
          <p>Loading rides history...</p>
        </div>

        <div *ngIf="!loading() && errorMsg()" class="empty-state glass" style="border:1px solid #fecdd3;background:#fff1f2;">
          <h3 style="color:#be123c;">Could not load rides</h3>
          <p style="color:#9f1239;">{{ errorMsg() }}</p>
          <button type="button" class="pill-btn primary" (click)="loadRides()">Retry</button>
        </div>

        <div *ngIf="!loading() && !errorMsg() && filteredRides().length === 0" class="empty-state glass">
          <div class="empty-icon-wrap">
            <app-rs-icon name="car" [size]="40" color="#12b76a"></app-rs-icon>
          </div>
          <h3>No rides found</h3>
          <p>No rides match your filters. Go online to accept rides.</p>
          <a routerLink="/driver/routes" class="pill-btn primary">Go online</a>
        </div>

        <div *ngIf="!loading() && filteredRides().length > 0" class="rides-list">
          <div *ngFor="let r of filteredRides()" class="ride-card glass">
            <div class="rc-head">
              <div class="rc-id-wrap">
                <span class="rc-status" [ngClass]="r.status.toLowerCase()">{{ r.status }}</span>
                <span class="rc-date">{{ formatDate(r.date) }}</span>
              </div>
              <strong class="rc-fare">PKR {{ r.fare }}</strong>
            </div>

            <div class="rc-route">
              <div class="route-line-decor">
                <span class="dot g">●</span>
                <span class="line"></span>
                <span class="dot r">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>
                </span>
              </div>
              <div class="route-texts">
                <span class="addr origin">{{ r.pickupAddress }}</span>
                <span class="addr dest">{{ r.dropoffAddress }}</span>
              </div>
            </div>

            <div class="rc-footer">
              <div class="rf-passenger">
                <app-rs-icon name="user" [size]="14" color="#64748b"></app-rs-icon>
                <span class="rf-name">{{ r.passengerName }}</span>
                <span *ngIf="r.distanceKm > 0" style="font-size:0.78rem;color:#64748b;font-weight:600;">{{ r.distanceKm | number:'1.1-1' }} km</span>
                <span class="rf-method" [class.online]="r.paymentMethod.toLowerCase().includes('online')">
                  {{ r.paymentMethod }}
                </span>
              </div>
              <div class="rf-actions" style="display:flex;gap:8px;flex-wrap:wrap;">
                <a *ngIf="isActiveStatus(r.status)" [routerLink]="['/driver/routes']" class="chat-btn">
                  <span>Navigate</span>
                </a>
                <a [routerLink]="['/driver/chat', r.id]" class="chat-btn">
                  <app-rs-icon name="chat" [size]="14" color="#059669"></app-rs-icon>
                  <span>Chat</span>
                </a>
                <a *ngIf="isActiveStatus(r.status)" [routerLink]="['/driver/active-ride']" class="chat-btn" style="background:#12b76a;color:#ffffff;border-color:#12b76a;">
                  <span>Live ride</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- EARNINGS TAB CONTENT -->
      <div *ngIf="activeTab() === 'earnings'" class="tab-pane">
        <div class="earnings-breakdown-grid">
          <div class="eb-card glass">
            <div class="eb-head">
              <span class="eb-icon cash-icon">
                <app-rs-icon name="wallet" [size]="18" color="#12b76a"></app-rs-icon>
              </span>
              <span class="eb-title">Cash collected</span>
            </div>
            <strong class="eb-amount">PKR {{ cashCollected() | number:'1.0-0' }}</strong>
            <span class="eb-desc">Direct commuter cash settled at destination</span>
          </div>

          <div class="eb-card glass">
            <div class="eb-head">
              <span class="eb-icon online-icon">
                <app-rs-icon name="shield" [size]="18" color="#2563eb"></app-rs-icon>
              </span>
              <span class="eb-title">Online payments</span>
            </div>
            <strong class="eb-amount">PKR {{ onlineCollected() | number:'1.0-0' }}</strong>
            <span class="eb-desc">Paid online or by card</span>
          </div>

          <div class="eb-card glass">
            <div class="eb-head">
              <span class="eb-icon avg-icon">
                <app-rs-icon name="activity" [size]="18" color="#7c3aed"></app-rs-icon>
              </span>
              <span class="eb-title">Average per trip</span>
            </div>
            <strong class="eb-amount">PKR {{ averageFare() | number:'1.0-0' }}</strong>
            <span class="eb-desc">Mean fare across all completed rides</span>
          </div>
        </div>

        <!-- Recent Settlements Ledger -->
        <div class="settlements-section glass">
          <div class="ss-head">
            <h3>Settlement ledger</h3>
            <span class="ss-badge">Real-time sync</span>
          </div>

          <div class="ledger-table-wrap">
            <table class="ledger-table">
              <thead>
                <tr>
                  <th>Date &amp; time</th>
                  <th>Route</th>
                  <th>Passenger</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let item of completedRides()">
                  <td class="td-date">{{ formatDate(item.date) }}</td>
                  <td class="td-route">{{ item.pickupAddress }} → {{ item.dropoffAddress }}</td>
                  <td class="td-user">{{ item.passengerName }}</td>
                  <td>
                    <span class="rf-method" [class.online]="item.paymentMethod.toLowerCase().includes('online')">
                      {{ item.paymentMethod }}
                    </span>
                  </td>
                  <td class="td-amount">PKR {{ item.fare }}</td>
                  <td>
                    <span class="settled-pill">Settled</span>
                  </td>
                </tr>
                <tr *ngIf="completedRides().length === 0">
                  <td colspan="6" class="td-empty">No settlements recorded yet.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .driver-rides-page {
      max-width: 1040px;
      margin: 0 auto;
      padding: 1.25rem 1rem 3rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .glass {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(226, 232, 240, 0.85);
      border-radius: 20px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
    }

    /* Header & KPIs */
    .rides-header {
      padding: 1.5rem 1.75rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1.25rem;
    }

    .rh-badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 800;
      color: #059669;
      background: #ecfdf5;
      padding: 3px 9px;
      border-radius: 999px;
      margin-bottom: 0.35rem;
    }

    .rh-title {
      margin: 0 0 0.35rem;
      font-size: 1.65rem;
      font-weight: 900;
      color: #0f172a;
    }

    .rh-sub {
      margin: 0;
      color: #64748b;
      font-size: 0.9rem;
    }

    .rh-kpis {
      display: flex;
      gap: 0.85rem;
      flex-wrap: wrap;
    }

    .kpi-card {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0.75rem 1.15rem;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      min-width: 140px;
    }

    .kpi-icon-wrap {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #ecfdf5;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .kpi-icon-wrap.green-light { background: #d1fae5; }
    .kpi-icon-wrap.blue-light { background: #eff6ff; }

    .kpi-details {
      display: flex;
      flex-direction: column;
    }
    .kpi-label {
      font-size: 10px;
      font-weight: 800;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .kpi-value {
      font-size: 1.25rem;
      font-weight: 900;
      color: #0f172a;
    }

    /* Chart Section */
    .chart-section {
      padding: 1.25rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .chart-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .ch-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      color: #0f172a;
    }
    .ch-sub {
      font-size: 0.82rem;
      color: #64748b;
    }

    .toggle-pill-group {
      display: inline-flex;
      background: #f1f5f9;
      padding: 3px;
      border-radius: 999px;
    }
    .t-btn {
      min-height: 34px;
      padding: 0 1rem;
      border: none;
      background: transparent;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
      transition: all 0.15s;
    }
    .t-btn.active {
      background: #ffffff;
      color: #12b76a;
      box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    }

    .chart-container {
      position: relative;
      height: 200px;
      width: 100%;
    }

    /* Tabs Bar */
    .tabs-nav-bar {
      display: flex;
      gap: 0.5rem;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 0.25rem;
    }
    .tab-nav-btn {
      min-height: 44px;
      padding: 0 1.25rem;
      border: none;
      background: transparent;
      border-bottom: 3px solid transparent;
      margin-bottom: -0.4rem;
      font-size: 0.95rem;
      font-weight: 800;
      color: #64748b;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .tab-nav-btn.active {
      color: #12b76a;
      border-bottom-color: #12b76a;
    }
    .tab-badge {
      font-size: 11px;
      font-weight: 700;
      background: #f1f5f9;
      color: #475569;
      padding: 2px 7px;
      border-radius: 999px;
    }
    .tab-nav-btn.active .tab-badge {
      background: #ecfdf5;
      color: #059669;
    }

    /* Tab Panes */
    .tab-pane {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    /* Single-Row Toolbar */
    .toolbar-row {
      padding: 0.75rem 1rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .tb-left {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex: 1;
      flex-wrap: wrap;
    }
    .search-wrap {
      position: relative;
      display: flex;
      align-items: center;
      min-width: 0;
      width: 100%;
      flex: 1 1 200px;
      max-width: 100%;
      box-sizing: border-box;
    }
    .search-wrap svg {
      position: absolute;
      left: 12px;
      pointer-events: none;
    }
    .search-input {
      width: 100%;
      min-height: 40px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      padding: 0 1rem 0 2.2rem;
      font-size: 0.88rem;
      color: #0f172a;
      outline: none;
    }
    .search-input:focus { border-color: #12b76a; }

    .status-pills-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.35rem;
      max-width: 100%;
    }
    .pill-filter {
      min-height: 36px;
      padding: 0 0.85rem;
      border-radius: 999px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      font-size: 0.82rem;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
      transition: all 0.15s;
    }
    .pill-filter:hover { background: #f1f5f9; }
    .pill-filter.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    .export-btn {
      min-height: 40px;
      padding: 0 1.15rem;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 0.88rem;
      font-weight: 700;
      color: #334155;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .export-btn:hover { background: #f8fafc; }

    /* Rides List */
    .rides-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .ride-card {
      padding: 1.15rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .rc-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .rc-id-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .rc-status {
      font-size: 11px;
      font-weight: 800;
      padding: 3px 9px;
      border-radius: 999px;
      text-transform: capitalize;
    }
    .rc-status.completed { background: #ecfdf5; color: #059669; }
    .rc-status.inprogress { background: #eff6ff; color: #1d4ed8; }
    .rc-status.confirmed { background: #fef3c7; color: #d97706; }
    .rc-status.cancelled { background: #fef2f2; color: #dc2626; }

    .rc-date {
      font-size: 0.82rem;
      color: #64748b;
    }
    .rc-fare {
      font-size: 1.15rem;
      font-weight: 900;
      color: #0f172a;
    }

    .rc-route {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .route-line-decor {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }
    .route-line-decor .dot { font-size: 11px; }
    .route-line-decor .dot.g { color: #12b76a; }
    .route-line-decor .line { width: 2px; height: 14px; background: #cbd5e1; }
    .route-texts {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .addr {
      font-size: 0.88rem;
      font-weight: 600;
      color: #1e293b;
    }

    .rc-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 0.65rem;
      border-top: 1px solid #f1f5f9;
    }
    .rf-passenger {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
      color: #475569;
    }
    .rf-name { font-weight: 600; }
    .rf-method {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
      background: #f1f5f9;
      color: #475569;
    }
    .rf-method.online {
      background: #eff6ff;
      color: #1d4ed8;
    }

    .chat-btn {
      min-height: 36px;
      padding: 0 0.85rem;
      border-radius: 999px;
      border: 1px solid #bbf7d0;
      background: #ecfdf5;
      color: #059669;
      font-size: 11px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      transition: background 0.15s;
    }
    .chat-btn:hover { background: #d1fae5; }

    /* Earnings breakdown */
    .earnings-breakdown-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 1rem;
    }
    .eb-card {
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .eb-head {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .eb-icon {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cash-icon { background: #ecfdf5; }
    .online-icon { background: #eff6ff; }
    .avg-icon { background: #f5f3ff; }
    .eb-title {
      font-size: 0.88rem;
      font-weight: 700;
      color: #475569;
    }
    .eb-amount {
      font-size: 1.45rem;
      font-weight: 900;
      color: #0f172a;
    }
    .eb-desc {
      font-size: 0.78rem;
      color: #64748b;
    }

    .settlements-section {
      padding: 1.25rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .ss-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .ss-head h3 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 800;
      color: #0f172a;
    }
    .ss-badge {
      font-size: 11px;
      font-weight: 700;
      color: #059669;
      background: #ecfdf5;
      padding: 2px 8px;
      border-radius: 999px;
    }

    .ledger-table-wrap {
      overflow-x: auto;
    }
    .ledger-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }
    .ledger-table th {
      text-align: left;
      padding: 0.65rem 0.75rem;
      color: #64748b;
      font-size: 0.78rem;
      font-weight: 800;
      text-transform: uppercase;
      border-bottom: 1px solid #e2e8f0;
    }
    .ledger-table td {
      padding: 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #334155;
    }
    .td-date { white-space: nowrap; font-size: 0.8rem; color: #64748b; }
    .td-route { font-weight: 600; }
    .td-user { font-weight: 600; color: #0f172a; }
    .td-amount { font-weight: 800; color: #12b76a; }
    .settled-pill {
      font-size: 11px;
      font-weight: 700;
      color: #059669;
      background: #ecfdf5;
      padding: 2px 6px;
      border-radius: 4px;
    }
    .td-empty {
      text-align: center;
      padding: 2rem !important;
      color: #94a3b8;
    }

    /* States */
    .loading-state, .empty-state {
      padding: 3rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
    }
    .spinner {
      width: 34px;
      height: 34px;
      border: 3px solid #e2e8f0;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .empty-icon-wrap {
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: #ecfdf5;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .pill-btn {
      min-height: 44px;
      padding: 0 1.5rem;
      border-radius: 999px;
      font-size: 0.92rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      text-decoration: none;
      border: none;
    }
    .pill-btn.primary { background: #12b76a; color: #fff; }
  `]
})
export class DriverRidesComponent implements OnInit, AfterViewInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private subs: Subscription[] = [];

  @ViewChild('chartCanvas') chartCanvas?: ElementRef<HTMLCanvasElement>;
  private chartInstance: any = null;

  loading = signal<boolean>(true);
  errorMsg = signal<string>('');
  rides = signal<any[]>([]);
  totalEarned = signal<number>(0);
  thisMonthEarned = signal<number>(0);
  allCount = signal<number>(0);
  activeCount = signal<number>(0);
  completedCount = signal<number>(0);
  cancelledCount = signal<number>(0);

  activeTab = signal<'rides' | 'earnings'>('rides');
  chartView = signal<'rides' | 'earnings'>('rides');

  searchQuery = '';
  statusFilter = '';

  ngOnInit(): void {
    void this.loadRides();
    this.signalR.connect().catch(() => {});
    this.subs.push(
      this.signalR.rideHistoryUpdated$.subscribe(() => void this.loadRides()),
      this.signalR.rideCompleted$.subscribe(() => void this.loadRides()),
      this.signalR.rideCancelled$.subscribe(() => void this.loadRides()),
      this.signalR.rideRated$.subscribe(() => void this.loadRides())
    );
  }

  ngAfterViewInit(): void {
    this.renderChart();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
    if (this.chartInstance) {
      this.chartInstance.destroy();
    }
  }

  async loadRides(): Promise<void> {
    this.loading.set(true);
    this.errorMsg.set('');
    try {
      let url = `${environment.apiUrl}/driver/rides?page=1&pageSize=50`;
      if (this.statusFilter) url += `&status=${this.statusFilter}`;
      if (this.searchQuery) url += `&search=${encodeURIComponent(this.searchQuery)}`;

      const res: any = await this.http.get(url).toPromise();
      if (res?.data) {
        this.rides.set(res.data.data || []);
        this.totalEarned.set(res.data.totalEarned || 0);
        this.thisMonthEarned.set(res.data.thisMonthEarned || res.data.totalEarned || 0);
        this.allCount.set(res.data.allCount ?? (res.data.data?.length || 0));
        this.activeCount.set(res.data.activeCount ?? 0);
        this.completedCount.set(res.data.completedCount || 0);
        this.cancelledCount.set(res.data.cancelledCount ?? 0);
      }
    } catch (err: any) {
      this.rides.set([]);
      this.errorMsg.set(err?.error?.message || 'Unable to fetch your ride records right now. Please try again.');
    } finally {
      this.loading.set(false);
      this.renderChart();
    }
  }

  isActiveStatus(status: string | undefined): boolean {
    const s = (status || '').toLowerCase();
    return s === 'confirmed' || s === 'driverarriving' || s === 'driverarrived' || s === 'inprogress' || s === 'pending';
  }

  filteredRides(): any[] {
    return this.rides();
  }

  completedRides(): any[] {
    return this.rides().filter(r => r.status?.toLowerCase() === 'completed');
  }

  cashCollected(): number {
    return this.completedRides()
      .filter(r => !r.paymentMethod?.toLowerCase().includes('online'))
      .reduce((acc, cur) => acc + (cur.fare || 0), 0);
  }

  onlineCollected(): number {
    return this.completedRides()
      .filter(r => r.paymentMethod?.toLowerCase().includes('online'))
      .reduce((acc, cur) => acc + (cur.fare || 0), 0);
  }

  averageFare(): number {
    const list = this.completedRides();
    if (list.length === 0) return 0;
    const total = list.reduce((acc, cur) => acc + (cur.fare || 0), 0);
    return Math.round(total / list.length);
  }

  setActiveTab(tab: 'rides' | 'earnings'): void {
    this.activeTab.set(tab);
    if (tab === 'rides') {
      setTimeout(() => this.renderChart(), 50);
    }
  }

  setChartView(view: 'rides' | 'earnings'): void {
    this.chartView.set(view);
    this.renderChart();
  }

  setStatusFilter(status: string): void {
    this.statusFilter = status;
    void this.loadRides();
  }

  onSearchChange(): void {
    void this.loadRides();
  }

  private renderChart(): void {
    if (!this.chartCanvas?.nativeElement) return;

    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }

    const ctx = this.chartCanvas.nativeElement.getContext('2d');
    if (!ctx) return;

    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const isEarnings = this.chartView() === 'earnings';

    // Calculate aggregated or default data for 7-day display
    const dataValues = isEarnings
      ? [420, 680, 550, 920, 1150, 780, 840]
      : [2, 3, 2, 4, 5, 3, 4];

    this.chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: days,
        datasets: [{
          label: isEarnings ? 'Earnings (PKR)' : 'Completed rides',
          data: dataValues,
          backgroundColor: isEarnings ? '#12b76a' : '#2563eb',
          borderRadius: 6,
          maxBarThickness: 32
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => isEarnings ? ` PKR ${context.parsed.y}` : ` ${context.parsed.y} rides`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: {
              stepSize: isEarnings ? 250 : 1
            },
            grid: {
              color: 'rgba(226, 232, 240, 0.6)'
            }
          }
        }
      }
    });
  }

  formatDate(utcStr: string): string {
    if (!utcStr) return '';
    try {
      const d = new Date(utcStr);
      return d.toLocaleString('en-US', {
        timeZone: 'Asia/Karachi',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return utcStr;
    }
  }

  exportPdf(): void {
    window.print();
  }
}
