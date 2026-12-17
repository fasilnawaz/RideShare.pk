import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

interface PaymentMetrics {
  totalVolume: number;
  cashVolume: number;
  onlineVolume: number;
  thisMonthVolume: number;
  totalTransactions: number;
}

interface PaymentTransaction {
  id: string;
  rideId: string;
  amount: number;
  method: string;
  status: string;
  passengerName: string;
  driverName: string;
  origin: string;
  destination: string;
  date: string;
}

@Component({
  selector: 'app-admin-payments',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="payments-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Financial Command</span>
            <span class="section-chip green">5% Platform Commission</span>
          </div>
          <h1 class="page-title">Payments &amp; Commission</h1>
          <p class="page-sub">
            Track ride payments, cash vs online volume, and 5% fees.
          </p>
        </div>
        <div class="header-actions">
          <a routerLink="/app/admin/wallets" class="btn-wallets-link">
            <app-rs-icon name="wallet" [size]="16" color="#027a48"></app-rs-icon>
            <span>Top-up queue →</span>
          </a>
          <button type="button" class="btn-export" (click)="exportPdf()">
            <app-rs-icon name="download" [size]="16"></app-rs-icon>
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      <!-- 5C. 4 SUMMARY CARDS -->
      <div class="metrics-grid">
        <div class="metric-card total-card">
          <div class="metric-top">
            <span class="metric-label">Total Ride Volume</span>
            <app-rs-icon name="wallet" [size]="20" color="#12b76a"></app-rs-icon>
          </div>
          <div class="metric-val">PKR {{ metrics().totalVolume | number:'1.0-0' }}</div>
          <div class="metric-sub">{{ metrics().totalTransactions }} completed transactions</div>
        </div>

        <div class="metric-card cash-card">
          <div class="metric-top">
            <span class="metric-label">Cash Rides Volume</span>
            <app-rs-icon name="dollar-sign" [size]="20" color="#0284c7"></app-rs-icon>
          </div>
          <div class="metric-val">PKR {{ metrics().cashVolume | number:'1.0-0' }}</div>
          <div class="metric-sub">Direct driver cash payments</div>
        </div>

        <div class="metric-card online-card">
          <div class="metric-top">
            <span class="metric-label">Online Payment Volume</span>
            <app-rs-icon name="credit-card" [size]="20" color="#7c3aed"></app-rs-icon>
          </div>
          <div class="metric-val">PKR {{ metrics().onlineVolume | number:'1.0-0' }}</div>
          <div class="metric-sub">Digital &amp; wallet payments</div>
        </div>

        <div class="metric-card commission-card">
          <div class="metric-top">
            <span class="metric-label">5% Commission Collected</span>
            <app-rs-icon name="percent" [size]="20" color="#059669"></app-rs-icon>
          </div>
          <div class="metric-val highlight">PKR {{ totalCommission() | number:'1.0-0' }}</div>
          <div class="metric-sub">Platform revenue generated</div>
        </div>
      </div>

      <!-- 5C. CLEAN SINGLE-ROW TOOLBAR -->
      <div class="single-row-toolbar">
        <div class="search-box">
          <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
          <input
            type="text"
            [(ngModel)]="searchQuery"
            (ngModelChange)="onFilterChange()"
            placeholder="Search passenger, driver, or place..."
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

        <!-- Filter Popover -->
        <div class="popover-wrapper">
          <button type="button" class="btn-filter-pop" (click)="filterPopoverOpen.set(!filterPopoverOpen())">
            <app-rs-icon name="sliders" [size]="16"></app-rs-icon>
            <span>Filter</span>
            @if (selectedMethod !== 'All' || selectedStatus !== 'All') {
              <span class="filter-active-dot"></span>
            }
          </button>

          @if (filterPopoverOpen()) {
            <div class="popover-backdrop" (click)="filterPopoverOpen.set(false)"></div>
            <div class="popover-card">
              <div class="pop-group">
                <label class="pop-label">Payment Method</label>
                <div class="pop-chip-row">
                  @for (m of ['All', 'Cash', 'Online payment']; track m) {
                    <button
                      type="button"
                      class="pop-chip"
                      [class.active]="selectedMethod === m"
                      (click)="selectedMethod = m; onFilterChange()"
                    >
                      {{ m }}
                    </button>
                  }
                </div>
              </div>

              <div class="pop-group">
                <label class="pop-label">Status</label>
                <div class="pop-chip-row">
                  @for (s of ['All', 'Completed', 'Pending']; track s) {
                    <button
                      type="button"
                      class="pop-chip"
                      [class.active]="selectedStatus === s"
                      (click)="selectedStatus = s; onFilterChange()"
                    >
                      {{ s }}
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

      <!-- Ledger Table -->
      <div class="table-card">
        @if (loading() && transactions().length === 0) {
          <div class="skeleton-list">
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
            <div class="skeleton-row"></div>
          </div>
        } @else if (filteredTransactions().length === 0) {
          <div class="empty-state">
            <app-rs-icon name="credit-card" [size]="48" color="#cbd5e1"></app-rs-icon>
            <h3>No payment transactions found</h3>
            <p>Try resetting filters or modifying your search query.</p>
            <button type="button" class="btn-clear" (click)="resetFilters()">Reset filters</button>
          </div>
        } @else {
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Ride ref</th>
                  <th>Total fare</th>
                  <th>5% Commission</th>
                  <th>Method</th>
                  <th>Passenger</th>
                  <th>Driver</th>
                  <th>Route</th>
                  <th>Date &amp; Time (PKT)</th>
                </tr>
              </thead>
              <tbody>
                @for (tx of filteredTransactions(); track tx.id) {
                  <tr>
                    <td>
                      <span class="ref-pill">#{{ tx.rideId ? tx.rideId.substring(0, 8) : tx.id.substring(0, 8) }}</span>
                    </td>
                    <td>
                      <strong class="fare-amount">PKR {{ tx.amount | number:'1.0-0' }}</strong>
                    </td>
                    <td>
                      <span class="commission-badge">PKR {{ (tx.amount * 0.05) | number:'1.0-0' }}</span>
                    </td>
                    <td>
                      <span class="pay-badge" [class.online]="tx.method && tx.method.includes('Online')">
                        {{ tx.method }}
                      </span>
                    </td>
                    <td>
                      <span class="cell-primary">{{ tx.passengerName }}</span>
                    </td>
                    <td>
                      <span class="cell-primary">{{ tx.driverName }}</span>
                    </td>
                    <td>
                      <div class="route-snippet">
                        <span>{{ tx.origin }}</span>
                        <span class="route-arrow">→</span>
                        <span>{{ tx.destination }}</span>
                      </div>
                    </td>
                    <td>
                      <div class="date-cell">
                        <span class="date-time">{{ formatTime(tx.date) }}</span>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Pagination -->
          <div class="table-pagination">
            <span class="page-meta">Showing {{ filteredTransactions().length }} of {{ totalCount() }} transactions</span>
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
                [disabled]="transactions().length < pageSize"
                (click)="setPage(currentPage() + 1)"
              >
                Next
              </button>
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .payments-page {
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

    .header-actions {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .btn-wallets-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a7f3d0;
      padding: 8px 16px;
      border-radius: 9999px;
      font-size: 0.85rem;
      font-weight: 700;
      text-decoration: none;
      min-height: 44px;
      transition: all 0.15s ease;
    }

    .btn-wallets-link:hover {
      background: #d1fae5;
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

    /* Summary Cards */
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
    }

    .metric-card {
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(12px);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 16px 20px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
    }

    .metric-card.total-card { border-left: 4px solid #12b76a; }
    .metric-card.cash-card { border-left: 4px solid #0284c7; }
    .metric-card.online-card { border-left: 4px solid #7c3aed; }
    .metric-card.commission-card {
      border-left: 4px solid #059669;
      background: linear-gradient(180deg, #ecfdf5 0%, #ffffff 40px);
    }

    .metric-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .metric-label {
      font-size: 0.78rem;
      color: #64748b;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .metric-val {
      font-size: 1.5rem;
      font-weight: 800;
      color: #0f172a;
    }

    .metric-val.highlight {
      color: #027a48;
    }

    .metric-sub {
      font-size: 0.75rem;
      color: #94a3b8;
    }

    /* Single-Row Toolbar */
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
      min-width: 160px;
      box-sizing: border-box;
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
      width: 280px;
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

    .ref-pill {
      font-family: monospace;
      font-weight: 700;
      color: #0284c7;
      background: #e0f2fe;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 0.8rem;
    }

    .fare-amount {
      color: #0f172a;
    }

    .commission-badge {
      background: #ecfdf3;
      color: #027a48;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 9999px;
      font-size: 0.82rem;
    }

    .pay-badge {
      font-size: 0.75rem;
      font-weight: 600;
      background: #f1f5f9;
      color: #475569;
      padding: 3px 8px;
      border-radius: 6px;
    }

    .pay-badge.online {
      background: #ede9fe;
      color: #6d28d9;
    }

    .cell-primary {
      font-weight: 600;
      color: #0f172a;
    }

    .route-snippet {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.84rem;
    }

    .route-arrow {
      color: #12b76a;
    }

    .date-cell {
      font-size: 0.82rem;
      color: #64748b;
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
export class AdminPaymentsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  loading = signal(false);
  metrics = signal<PaymentMetrics>({
    totalVolume: 0,
    cashVolume: 0,
    onlineVolume: 0,
    thisMonthVolume: 0,
    totalTransactions: 0
  });

  totalCommission = computed(() =>
    Math.round(this.metrics().totalVolume * 0.05)
  );

  transactions = signal<PaymentTransaction[]>([]);
  totalCount = signal(0);
  currentPage = signal(1);
  pageSize = 15;

  searchQuery = '';
  dateRange = 'all';
  dateRangeOptions: RsDropdownOption[] = [
    { value: 'all', label: 'All time' },
    { value: 'month', label: 'This month' },
    { value: 'week', label: 'This week' }
  ];
  selectedMethod = 'All';
  selectedStatus = 'All';
  filterPopoverOpen = signal(false);

  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  filteredTransactions = computed(() => {
    let list = this.transactions();
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(t =>
        t.passengerName.toLowerCase().includes(q) ||
        t.driverName.toLowerCase().includes(q) ||
        t.origin.toLowerCase().includes(q) ||
        t.destination.toLowerCase().includes(q) ||
        t.rideId.toLowerCase().includes(q)
      );
    }
    if (this.selectedMethod !== 'All') {
      list = list.filter(t =>
        this.selectedMethod === 'Cash'
          ? !t.method.includes('Online')
          : t.method.includes('Online')
      );
    }
    return list;
  });

  ngOnInit(): void {
    this.loadPayments();

    this.subs.push(
      this.signalR.rideCompleted$.subscribe(() => {
        this.loadPayments();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadPayments(): void {
    this.loading.set(true);
    let url = `${this.api}/payments?page=${this.currentPage()}&pageSize=${this.pageSize}`;

    if (this.selectedMethod !== 'All') {
      url += `&method=${this.selectedMethod}`;
    }

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data = res?.data || {};
        if (data.metrics) {
          this.metrics.set(data.metrics);
        }
        this.transactions.set(data.data || []);
        this.totalCount.set(data.total || 0);
      },
      error: () => this.loading.set(false)
    });
  }

  onFilterChange(): void {
    this.currentPage.set(1);
    this.loadPayments();
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.dateRange = 'all';
    this.selectedMethod = 'All';
    this.selectedStatus = 'All';
    this.filterPopoverOpen.set(false);
    this.currentPage.set(1);
    this.loadPayments();
  }

  setPage(p: number): void {
    this.currentPage.set(p);
    this.loadPayments();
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

  exportPdf(): void {
    try {
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('RideShare.pk - Financial Ledger & 5% Commissions', 14, 18);
      doc.setFontSize(10);
      doc.text(`Generated on: ${new Date().toLocaleString()} (Asia/Karachi)`, 14, 25);
      doc.text(
        `Total Volume: PKR ${this.metrics().totalVolume} | 5% Commission: PKR ${this.totalCommission()}`,
        14,
        31
      );

      const tableData = this.filteredTransactions().map(t => [
        t.rideId.substring(0, 8),
        `PKR ${t.amount}`,
        `PKR ${Math.round(t.amount * 0.05)}`,
        t.method,
        t.passengerName,
        t.driverName,
        `${t.origin} -> ${t.destination}`,
        this.formatTime(t.date)
      ]);

      autoTable(doc, {
        startY: 38,
        head: [['Ride ID', 'Fare', '5% Fee', 'Method', 'Passenger', 'Driver', 'Route', 'Date/Time']],
        body: tableData,
        theme: 'striped',
        headStyles: { fillColor: [18, 183, 106] }
      });

      doc.save(`payments-ledger-${new Date().toISOString().substring(0, 10)}.pdf`);
    } catch {
      window.print();
    }
  }
}
