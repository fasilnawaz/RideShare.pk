import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

export interface PaymentItem {
  id: string;
  rideId: string;
  sourceAddress?: string;
  destinationAddress?: string;
  driverName?: string;
  passengerName?: string;
  amount: number;
  method: string;
  status: string;
  createdAt: string;
  providerReference?: string;
}

export interface WalletTransaction {
  id: string;
  date: string;
  description: string;
  amount: number;
  type: 'Credit' | 'Debit';
  balance: number;
}

@Component({
  selector: 'app-payment-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-page">
      <header class="head">
        <div>
          <div class="chips">
            <span class="chip">{{ isDriver() ? 'Driver Earnings' : 'Payments & Wallet' }}</span>
          </div>
          <h1>{{ isDriver() ? 'Earnings' : 'Payments' }}</h1>
          <p class="sub">
            {{ isDriver() ? 'Track trips earnings, cash receipts, and pending passenger confirmations.' : 'Manage payments, ride history, and digital wallet balance.' }}
          </p>
        </div>
      </header>

      <!-- 3 TABS BAR -->
      <nav class="tabs-nav">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab === 'overview'"
          (click)="activeTab = 'overview'">
          Overview
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab === 'history'"
          (click)="activeTab = 'history'">
          {{ isDriver() ? 'Earnings History' : 'Payment History' }}
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab === 'action'"
          (click)="activeTab = 'action'">
          {{ isDriver() ? 'Pending Confirmations' : 'Wallet' }}
          @if (isDriver() && pendingCashCount() > 0) {
            <span class="tab-badge">{{ pendingCashCount() }}</span>
          }
        </button>
      </nav>

      @if (err()) {
        <div class="alert-box err-box">{{ err() }}</div>
      }
      @if (msg()) {
        <div class="alert-box ok-box">{{ msg() }}</div>
      }

      <!-- ==================== TAB 1: OVERVIEW ==================== -->
      @if (activeTab === 'overview') {
        <!-- Summary Cards (4 Cards) -->
        <div class="summary-grid">
          <div class="summary-card">
            <span class="card-lbl">{{ isDriver() ? 'Total Earned' : 'Total Spent' }}</span>
            <strong class="card-val">PKR {{ totalSpentAllTime() }}</strong>
            <small class="card-sub">All time</small>
          </div>
          <div class="summary-card">
            <span class="card-lbl">This Month</span>
            <strong class="card-val ok-text">PKR {{ spentThisMonth() }}</strong>
            <small class="card-sub">{{ thisMonthName() }}</small>
          </div>
          <div class="summary-card">
            <span class="card-lbl">Rides this Month</span>
            <strong class="card-val">{{ ridesThisMonthCount() }}</strong>
            <small class="card-sub">Trips completed</small>
          </div>
          <div class="summary-card">
            <span class="card-lbl">Avg per Ride</span>
            <strong class="card-val">PKR {{ avgPerRide() }}</strong>
            <small class="card-sub">Per commute</small>
          </div>
        </div>

        <!-- Recent Activity List (Last 5) -->
        <section class="card mt-1">
          <div class="section-header">
            <h2>Recent Activity</h2>
            <button type="button" class="link-btn" (click)="activeTab = 'history'">View all →</button>
          </div>

          @if (loading()) {
            <p class="muted py-2">Loading transactions…</p>
          } @else if (recentPayments().length === 0) {
            <div class="empty-state">
              <span class="empty-ico">💳</span>
              <p>No recent activity. Transactions will appear here.</p>
            </div>
          } @else {
            <div class="recent-list">
              @for (item of recentPayments(); track item.id || $index) {
                <div class="activity-row">
                  <div class="activity-info">
                    <strong>{{ item.sourceAddress || 'Faizabad' }} → {{ item.destinationAddress || 'Twin Cities' }}</strong>
                    <div class="activity-meta">
                      <span>{{ item.createdAt | date:'mediumDate' }}</span>
                      <span>·</span>
                      <span>{{ item.method === 'MockWallet' ? 'Digital Wallet' : (item.method || 'Cash') }}</span>
                      @if (isDriver() && item.passengerName) {
                        <span>· Passenger: {{ item.passengerName }}</span>
                      }
                      @if (!isDriver() && item.driverName) {
                        <span>· Driver: {{ item.driverName }}</span>
                      }
                    </div>
                  </div>
                  <div class="activity-right">
                    <strong class="amount-val">PKR {{ item.amount }}</strong>
                    <span class="status-badge" [ngClass]="statusBadgeClass(item.status)">{{ item.status }}</span>
                  </div>
                </div>
              }
            </div>
          }
        </section>
      }

      <!-- ==================== TAB 2: PAYMENT / EARNINGS HISTORY ==================== -->
      @if (activeTab === 'history') {
        <!-- Filters Bar -->
        <div class="filters-bar">
          <div class="chip-group">
            <button type="button" class="filter-chip" [class.on]="historyFilter === 'All'" (click)="setFilter('All')">All</button>
            <button type="button" class="filter-chip" [class.on]="historyFilter === 'Cash'" (click)="setFilter('Cash')">Cash</button>
            <button type="button" class="filter-chip" [class.on]="historyFilter === 'MockWallet'" (click)="setFilter('MockWallet')">Wallet</button>
          </div>

          <div class="sort-select-wrap">
            <select class="sort-select" [(ngModel)]="sortOrder" (ngModelChange)="applySort()">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
        </div>

        <div class="history-list">
          @if (filteredHistory().length === 0) {
            <div class="empty-state">
              <span class="empty-ico">📂</span>
              <p>No transactions found for the selected filter.</p>
            </div>
          } @else {
            @for (p of filteredHistory(); track p.id || $index) {
              <article class="payment-card">
                <div class="pay-card-top">
                  <span class="pay-date">📅 {{ p.createdAt | date:'EEE, d MMM y' }}</span>
                  <span class="status-badge" [ngClass]="statusBadgeClass(p.status)">
                    {{ p.status === 'Completed' ? '✓ Completed' : p.status }}
                  </span>
                </div>
                <div class="pay-card-route">
                  {{ p.sourceAddress || 'Faizabad' }} → {{ p.destinationAddress || 'I-8 Markaz' }}
                </div>
                <div class="pay-card-bottom">
                  <div class="pay-party">
                    @if (isDriver()) {
                      <span>Passenger: {{ p.passengerName || 'Commuter' }}</span>
                    } @else {
                      <span>Driver: {{ p.driverName || 'Driver' }}</span>
                    }
                    <span class="method-tag">{{ p.method === 'MockWallet' ? '💳 Digital Wallet' : '💵 Cash' }}</span>
                  </div>
                  <strong class="pay-amount">PKR {{ p.amount }}</strong>
                </div>
              </article>
            }
          }
        </div>
      }

      <!-- ==================== TAB 3: WALLET (PASSENGER) OR PENDING CONFIRMATIONS (DRIVER) ==================== -->
      @if (activeTab === 'action') {
        @if (!isDriver()) {
          <!-- PASSENGER WALLET VIEW -->
          <div class="wallet-layout">
            <!-- Balance Card -->
            <div class="wallet-balance-card">
              <span class="card-lbl">Available Balance</span>
              <strong class="balance-large">PKR {{ walletBalance() }}</strong>
              <p class="muted">Instant digital deduction with PIN safety on completed commutes.</p>
            </div>

            <!-- Top up section -->
            <section class="card topup-card">
              <h2>Top Up Wallet</h2>
              <p class="muted">Add funds to your digital commute balance.</p>
              
              <div class="amount-input-row">
                <span class="currency-prefix">PKR</span>
                <input type="number" min="50" step="50" [(ngModel)]="depositAmount" class="inp deposit-input" placeholder="Amount" />
              </div>

              <div class="quick-amounts">
                <button type="button" class="quick-btn" (click)="depositAmount = 200">PKR 200</button>
                <button type="button" class="quick-btn" (click)="depositAmount = 500">PKR 500</button>
                <button type="button" class="quick-btn" (click)="depositAmount = 1000">PKR 1000</button>
                <button type="button" class="quick-btn" (click)="depositAmount = 2000">PKR 2000</button>
              </div>

              <button type="button" class="btn primary deposit-btn" (click)="addFunds()" [disabled]="busy() || !depositAmount || depositAmount <= 0">
                {{ busy() ? 'Processing…' : 'Add to Wallet' }}
              </button>
            </section>

            <!-- Transaction Ledger -->
            <section class="card">
              <h2>Transaction Ledger</h2>
              @if (walletLedger().length === 0) {
                <p class="muted py-1">No wallet transactions recorded yet.</p>
              } @else {
                <div class="ledger-table">
                  @for (t of walletLedger(); track t.id || $index) {
                    <div class="ledger-row">
                      <div class="ledger-col-info">
                        <strong>{{ t.description }}</strong>
                        <small class="muted">{{ t.date | date:'mediumDate' }}</small>
                      </div>
                      <div class="ledger-col-amt">
                        <strong [class.credit]="t.type === 'Credit'" [class.debit]="t.type === 'Debit'">
                          {{ t.type === 'Credit' ? '+' : '-' }} PKR {{ t.amount }}
                        </strong>
                        <small class="muted">Bal: PKR {{ t.balance }}</small>
                      </div>
                    </div>
                  }
                </div>
              }
            </section>
          </div>
        } @else {
          <!-- DRIVER: PENDING CONFIRMATIONS VIEW -->
          <section class="card">
            <div class="section-header">
              <div>
                <h2>Pending Cash Confirmations</h2>
                <p class="muted">Confirm receipt of cash payments handed over by passengers upon arrival.</p>
              </div>
              <button type="button" class="btn ghost btn-sm" (click)="loadAll()" [disabled]="loading()">Refresh</button>
            </div>

            @if (pendingCashList().length === 0) {
              <div class="empty-state">
                <span class="empty-ico">✓</span>
                <h4>All cash payments confirmed</h4>
                <p>No cash collections currently pending your verification.</p>
              </div>
            } @else {
              <div class="pending-cash-list">
                @for (item of pendingCashList(); track item.id) {
                  <div class="pending-cash-row">
                    <div class="cash-row-info">
                      <strong>{{ item.passengerName || 'Passenger' }}</strong>
                      <p class="muted">Ride: {{ item.sourceAddress || 'Pickup' }} → {{ item.destinationAddress || 'Drop' }}</p>
                      <small class="muted">{{ item.createdAt | date:'short' }}</small>
                    </div>
                    <div class="cash-row-action">
                      <strong class="pending-amt">PKR {{ item.amount }}</strong>
                      <button type="button" class="btn primary btn-sm" (click)="confirmCash(item)" [disabled]="busy()">
                        Confirm Cash Received
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </section>
        }
      }
    </div>
  `,
  styles: [`
    .rs-page { max-width: 860px; margin: 0 auto; padding: 1.2rem; }
    .head { margin-bottom: 1.2rem; }
    .chips { margin-bottom: 0.35rem; }
    .chip { font-size: 0.72rem; font-weight: 800; padding: 0.25rem 0.65rem; border-radius: 999px; background: #e8f8f1; color: #0b7f58; }
    h1 { margin: 0; font-size: 1.5rem; font-weight: 800; color: #0f172a; }
    h2 { margin: 0; font-size: 1.1rem; font-weight: 800; color: #0f172a; }
    .sub { margin: 0.25rem 0 0; color: #64748b; font-size: 0.9rem; }
    .muted { color: #64748b; font-size: 0.83rem; margin: 0.2rem 0 0; }
    .py-1 { padding: 0.6rem 0; }
    .py-2 { padding: 1.2rem 0; }
    .mt-1 { margin-top: 1.2rem; }

    /* 3 Tabs Nav */
    .tabs-nav {
      display: flex;
      gap: 0.4rem;
      border-bottom: 2px solid #e2e8f0;
      margin-bottom: 1.2rem;
    }
    .tab-btn {
      position: relative;
      background: none;
      border: none;
      padding: 0.7rem 1.1rem;
      font-size: 0.92rem;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      border-bottom: 3px solid transparent;
      margin-bottom: -2px;
      transition: all 0.2s;
    }
    .tab-btn:hover { color: #0f172a; }
    .tab-btn.active { color: #12b76a; border-bottom-color: #12b76a; }
    .tab-badge {
      background: #e11d48;
      color: #fff;
      font-size: 0.7rem;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
      font-weight: 800;
    }

    /* Cards & summary */
    .card {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(16px);
      border: 1px solid #b7ebc9;
      border-radius: 18px;
      padding: 1.3rem;
      margin-bottom: 1.2rem;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
    }
    .section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.9rem; }
    .link-btn { background: none; border: none; color: #12b76a; font-weight: 700; cursor: pointer; font-size: 0.85rem; }
    .link-btn:hover { text-decoration: underline; }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 0.9rem;
    }
    @media (max-width: 720px) { .summary-grid { grid-template-columns: repeat(2, 1fr); } }
    .summary-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 1.1rem;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.03);
    }
    .card-lbl { display: block; font-size: 0.76rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
    .card-val { display: block; font-size: 1.35rem; font-weight: 800; color: #0f172a; margin: 0.35rem 0 0.15rem; }
    .ok-text { color: #047857; }
    .card-sub { font-size: 0.75rem; color: #94a3b8; }

    /* Recent Activity */
    .recent-list { display: flex; flex-direction: column; gap: 0.6rem; }
    .activity-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.75rem 0;
      border-bottom: 1px solid #f1f5f9;
      gap: 0.8rem;
    }
    .activity-row:last-child { border-bottom: none; }
    .activity-info strong { display: block; font-size: 0.92rem; color: #0f172a; }
    .activity-meta { display: flex; gap: 0.35rem; font-size: 0.78rem; color: #64748b; margin-top: 0.2rem; }
    .activity-right { text-align: right; }
    .amount-val { display: block; font-size: 1.05rem; font-weight: 800; color: #0f172a; }

    /* Status Badges */
    .status-badge { display: inline-block; font-size: 0.72rem; font-weight: 800; padding: 0.18rem 0.55rem; border-radius: 999px; margin-top: 0.2rem; }
    .badge-completed { background: #ecfdf5; color: #047857; }
    .badge-pending { background: #fef3c7; color: #b45309; }
    .badge-failed { background: #fee2e2; color: #b91c1c; }

    /* History Cards */
    .filters-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
      gap: 0.8rem;
      flex-wrap: wrap;
    }
    .chip-group { display: flex; gap: 0.4rem; }
    .filter-chip {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      padding: 0.4rem 0.9rem;
      font-size: 0.82rem;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
    }
    .filter-chip.on {
      background: #12b76a;
      color: #fff;
      border-color: #12b76a;
    }
    .sort-select {
      min-height: 38px;
      padding: 0.3rem 0.75rem;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      font-size: 0.82rem;
      background: #fff;
    }

    .history-list { display: flex; flex-direction: column; gap: 0.75rem; }
    .payment-card {
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      border-radius: 16px;
      padding: 1rem 1.2rem;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.03);
    }
    .pay-card-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem; font-size: 0.8rem; }
    .pay-date { color: #64748b; font-weight: 600; }
    .pay-card-route { font-size: 1rem; font-weight: 800; color: #0f172a; margin-bottom: 0.45rem; }
    .pay-card-bottom { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #f8fafc; padding-top: 0.45rem; }
    .pay-party { display: flex; gap: 0.6rem; align-items: center; font-size: 0.82rem; color: #475569; }
    .method-tag { background: #f1f5f9; padding: 0.15rem 0.5rem; border-radius: 6px; font-size: 0.74rem; font-weight: 700; }
    .pay-amount { font-size: 1.15rem; font-weight: 800; color: #047857; }

    /* Wallet Tab */
    .wallet-layout { display: flex; flex-direction: column; gap: 1rem; }
    .wallet-balance-card {
      background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%);
      border: 1.5px solid #a7f3d0;
      border-radius: 18px;
      padding: 1.5rem;
      text-align: center;
    }
    .balance-large { display: block; font-size: 2.2rem; font-weight: 900; color: #065f46; margin: 0.3rem 0; }
    .topup-card { background: #fff; }
    .amount-input-row { display: flex; align-items: center; border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 0 0.85rem; margin: 0.8rem 0; }
    .currency-prefix { font-weight: 800; color: #64748b; margin-right: 0.4rem; }
    .deposit-input { border: none !important; box-shadow: none !important; font-size: 1.2rem; font-weight: 700; width: 100%; min-height: 46px; }
    .quick-amounts { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .quick-btn {
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      padding: 0.4rem 0.9rem;
      font-size: 0.84rem;
      font-weight: 700;
      color: #334155;
      cursor: pointer;
    }
    .quick-btn:hover { background: #e2e8f0; }
    .deposit-btn { width: 100%; }

    /* Ledger */
    .ledger-table { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.6rem; }
    .ledger-row { display: flex; justify-content: space-between; align-items: center; padding: 0.7rem 0; border-bottom: 1px solid #f1f5f9; }
    .ledger-row:last-child { border-bottom: none; }
    .ledger-col-amt { text-align: right; }
    .credit { color: #047857; display: block; }
    .debit { color: #b91c1c; display: block; }

    /* Driver Pending Cash */
    .pending-cash-list { display: flex; flex-direction: column; gap: 0.8rem; margin-top: 0.6rem; }
    .pending-cash-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.9rem 1.1rem;
      background: #fffbeb;
      border: 1px solid #fde68a;
      border-radius: 14px;
      gap: 1rem;
    }
    .pending-amt { display: block; font-size: 1.15rem; font-weight: 800; color: #92400e; margin-bottom: 0.3rem; }
    .cash-row-action { text-align: right; }

    .empty-state { text-align: center; padding: 2.2rem 1rem; color: #64748b; }
    .empty-ico { font-size: 2.4rem; display: block; margin-bottom: 0.4rem; }

    /* Alerts */
    .alert-box { padding: 0.8rem 1rem; border-radius: 12px; margin-bottom: 1rem; font-size: 0.88rem; font-weight: 600; }
    .err-box { background: #fee2e2; border: 1px solid #fca5a5; color: #b91c1c; }
    .ok-box { background: #dcfce7; border: 1px solid #86efac; color: #15803d; }

    .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0.5rem 1.25rem; border-radius: 999px; font-weight: 800; border: none; cursor: pointer; font-size: 0.9rem; text-decoration: none; }
    .btn.primary { background: linear-gradient(180deg, #34d399, #12b76a); color: #fff; box-shadow: 0 4px 14px rgba(18, 183, 106, 0.35); }
    .btn.primary:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn.ghost { background: #fff; border: 1px solid #e2e8f0; color: #0f172a; }
    .btn-sm { min-height: 36px; padding: 0.3rem 0.9rem; font-size: 0.82rem; }
  `]
})
export class PaymentPageComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  activeTab: 'overview' | 'history' | 'action' = 'overview';
  historyFilter: 'All' | 'Cash' | 'MockWallet' = 'All';
  sortOrder: 'newest' | 'oldest' = 'newest';

  walletBalance = signal<number>(0);
  allPayments = signal<PaymentItem[]>([]);
  walletLedger = signal<WalletTransaction[]>([]);

  depositAmount: number | null = null;
  loading = signal(true);
  busy = signal(false);
  err = signal('');
  msg = signal('');

  isDriver(): boolean {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    return roles.includes('Driver');
  }

  thisMonthName(): string {
    return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  // Summary computed values
  totalSpentAllTime = computed(() => {
    return this.allPayments()
      .filter(p => p.status === 'Completed')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  });

  spentThisMonth = computed(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();
    return this.allPayments()
      .filter(p => {
        if (p.status !== 'Completed') return false;
        const d = new Date(p.createdAt);
        return d.getMonth() === curMonth && d.getFullYear() === curYear;
      })
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  });

  ridesThisMonthCount = computed(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();
    return this.allPayments().filter(p => {
      const d = new Date(p.createdAt);
      return d.getMonth() === curMonth && d.getFullYear() === curYear;
    }).length;
  });

  avgPerRide = computed(() => {
    const total = this.totalSpentAllTime();
    const count = this.allPayments().filter(p => p.status === 'Completed').length;
    return count > 0 ? Math.round(total / count) : 0;
  });

  recentPayments = computed(() => {
    return this.allPayments().slice(0, 5);
  });

  filteredHistory = computed(() => {
    let list = [...this.allPayments()];
    if (this.historyFilter !== 'All') {
      list = list.filter(p => p.method === this.historyFilter);
    }
    if (this.sortOrder === 'oldest') {
      list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return list;
  });

  pendingCashList = computed(() => {
    return this.allPayments().filter(p => p.method === 'Cash' && p.status === 'Pending');
  });

  pendingCashCount = computed(() => {
    return this.pendingCashList().length;
  });

  statusBadgeClass(status?: string): string {
    const s = String(status || '').toLowerCase();
    if (s === 'completed' || s === 'paid') return 'badge-completed';
    if (s === 'pending') return 'badge-pending';
    return 'badge-failed';
  }

  setFilter(f: 'All' | 'Cash' | 'MockWallet'): void {
    this.historyFilter = f;
  }

  applySort(): void {
    // triggers computed
  }

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading.set(true);
    this.loadPayments();
    this.loadWallet();
  }

  loadPayments(): void {
    this.http.get<any>(`${this.api}/payments/my`).subscribe({
      next: (res) => {
        const raw: any[] = res?.data ?? res ?? [];
        const mapped: PaymentItem[] = raw.map(p => ({
          id: p.id,
          rideId: p.rideId,
          sourceAddress: p.sourceAddress,
          destinationAddress: p.destinationAddress,
          driverName: p.payeeName || p.driverName,
          passengerName: p.payerName || p.passengerName,
          amount: Number(p.amount || 0),
          method: p.paymentMethod || p.method || 'Cash',
          status: p.status || 'Completed',
          createdAt: p.createdAt || new Date().toISOString(),
          providerReference: p.providerReference
        }));
        this.allPayments.set(mapped);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  loadWallet(): void {
    this.http.get<any>(`${this.api}/wallet/balance`).subscribe({
      next: (r) => {
        const b = r?.balance ?? r?.data?.balance ?? 0;
        this.walletBalance.set(Number(b));
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/wallet/transactions`).subscribe({
      next: (res) => {
        const raw: any[] = res?.data ?? res ?? [];
        const ledger: WalletTransaction[] = raw.map(t => ({
          id: t.id,
          date: t.createdAt,
          description: t.description || 'Wallet transaction',
          amount: Number(t.amount || 0),
          type: (t.amount >= 0 ? 'Credit' : 'Debit') as any,
          balance: Number(t.runningBalance ?? t.balance ?? this.walletBalance())
        }));
        this.walletLedger.set(ledger);
      },
      error: () => {}
    });
  }

  addFunds(): void {
    if (!this.depositAmount || this.depositAmount <= 0) return;
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    this.http.post<any>(`${this.api}/wallet/deposit`, { amount: this.depositAmount }).subscribe({
      next: (res) => {
        this.busy.set(false);
        const newBal = res?.data?.balance ?? res?.balance ?? (this.walletBalance() + this.depositAmount!);
        this.walletBalance.set(Number(newBal));
        this.msg.set(`Successfully added PKR ${this.depositAmount} to your wallet.`);
        this.depositAmount = null;
        this.loadWallet();
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Deposit failed.');
      }
    });
  }

  confirmCash(item: PaymentItem): void {
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    this.http.post<any>(`${this.api}/payments/${item.id}/confirm-cash`, {}).subscribe({
      next: () => {
        this.busy.set(false);
        this.msg.set(`Confirmed cash payment of PKR ${item.amount}.`);
        this.loadPayments();
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Confirmation failed.');
      }
    });
  }
}
