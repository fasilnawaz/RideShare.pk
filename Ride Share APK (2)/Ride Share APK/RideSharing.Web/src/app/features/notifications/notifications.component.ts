import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { environment } from '../../../environments/environment';

type FilterType = 'all' | 'rides' | 'sos';

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="notifications-page">
      <!-- Header -->
      <header class="page-header">
        <div class="header-content">
          <div class="header-badges">
            <span class="badge badge-primary">Inbox &amp; Alerts</span>
            <span class="badge badge-amber">Real-time updates</span>
          </div>
          <h1>Notifications</h1>
          <p class="subtitle">Ride confirmations, ratings, chat, and emergency alerts.</p>
        </div>
        <button 
          type="button" 
          class="mark-all-btn" 
          (click)="markAllRead()" 
          [disabled]="busy() || unreadCount() === 0">
          Mark all read
        </button>
      </header>

      <!-- Tabs -->
      <div class="tabs-container">
        <button 
          type="button" 
          class="tab-btn" 
          [class.active]="filter() === 'all'" 
          (click)="setFilter('all')">
          All
          @if (unreadCount() > 0) {
            <span class="tab-badge">{{ unreadCount() }}</span>
          }
        </button>
        <button 
          type="button" 
          class="tab-btn" 
          [class.active]="filter() === 'rides'" 
          (click)="setFilter('rides')">
          Rides
        </button>
        <button 
          type="button" 
          class="tab-btn" 
          [class.active]="filter() === 'sos'" 
          (click)="setFilter('sos')">
          SOS &amp; Safety
        </button>
      </div>

      <!-- Error / Loading -->
      @if (err()) {
        <div class="error-banner">{{ err() }}</div>
      }
      @if (loading()) {
        <div class="loading-state">
          <span class="spinner"></span>
          <p>Loading notifications…</p>
        </div>
      }

      <!-- List -->
      @if (!loading()) {
        <div class="notifications-list">
          @for (n of visibleItems(); track n.id || $index) {
            <article 
              class="notif-card" 
              [class.unread]="!n.isRead" 
              [class.sos]="isSos(n)"
              (click)="markAsRead(n)">
              <!-- Icon -->
              <div class="icon-circle" [ngClass]="getIconClass(n)">
                <span>{{ getIcon(n) }}</span>
              </div>

              <!-- Content -->
              <div class="notif-body">
                <div class="notif-header">
                  <div class="notif-title-group">
                    <strong class="notif-title">{{ n.title || 'Notification' }}</strong>
                    @if (!n.isRead) {
                      <span class="unread-dot" title="Unread"></span>
                    }
                    @if (isSos(n)) {
                      <span class="sos-pill">CRITICAL SOS</span>
                    }
                  </div>
                  <span class="notif-time">{{ timeAgo(n.createdAt || n.sentAt) }}</span>
                </div>
                <p class="notif-message">{{ n.body || n.message || n.content }}</p>
              </div>

              @if (!n.isRead) {
                <button 
                  type="button" 
                  class="btn-mark-one" 
                  (click)="$event.stopPropagation(); markAsRead(n)"
                  title="Mark as read">
                  ✓
                </button>
              }
            </article>
          } @empty {
            @if (filter() === 'sos') {
              <div class="empty-state">
                <div class="empty-icon shield-icon">🛡️</div>
                <h3>No safety alerts</h3>
                <p>Everything looks good. SOS is always ready if you need it.</p>
              </div>
            } @else {
              <div class="empty-state">
                <div class="empty-icon">🔔</div>
                <h3>No notifications</h3>
                <p>You're all caught up.</p>
              </div>
            }
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .notifications-page {
      max-width: 760px;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
    }

    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1.25rem;
      margin-bottom: 1.25rem;
      flex-wrap: wrap;
    }

    .header-badges {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }

    .badge {
      font-size: 11px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      letter-spacing: 0.3px;
    }

    .badge-primary {
      background: #ecfdf5;
      color: #059669;
      border: 1px solid #a7f3d0;
    }

    .badge-amber {
      background: #fef3c7;
      color: #b45309;
      border: 1px solid #fde68a;
    }

    h1 {
      margin: 0;
      font-size: 1.6rem;
      font-weight: 800;
      color: #111827;
      letter-spacing: -0.02em;
    }

    .subtitle {
      margin: 0.35rem 0 0;
      color: #6b7280;
      font-size: 0.92rem;
    }

    .mark-all-btn {
      min-height: 38px;
      padding: 0 16px;
      border-radius: 999px;
      border: 1.5px solid #e5e7eb;
      background: #ffffff;
      color: #374151;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
      white-space: nowrap;
      align-self: flex-start;
    }

    .mark-all-btn:hover:not(:disabled) {
      background: #f9fafb;
      border-color: #d1d5db;
      color: #111827;
    }

    .mark-all-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .tabs-container {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1.25rem;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 0.75rem;
    }

    .tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1px solid #e5e7eb;
      background: #ffffff;
      color: #4b5563;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .tab-btn:hover {
      background: #f3f4f6;
      color: #111827;
    }

    .tab-btn.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    .tab-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 999px;
      background: #ef4444;
      color: #ffffff;
      font-size: 10px;
      font-weight: 700;
    }

    .tab-btn.active .tab-badge {
      background: #ffffff;
      color: #12b76a;
    }

    .notifications-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .notif-card {
      display: flex;
      gap: 1rem;
      align-items: flex-start;
      border-radius: 14px;
      padding: 1rem 1.15rem;
      border: 1px solid #e5e7eb;
      background: #f9fafb;
      border-left: 4px solid transparent;
      transition: all 0.2s ease;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0,0,0,0.02);
    }

    .notif-card:hover {
      border-color: #d1d5db;
    }

    .notif-card.unread {
      background: #ffffff;
      border-left: 4px solid #12b76a;
      border-color: #e5e7eb;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.08);
    }

    .notif-card.sos {
      background: #fef2f2;
      border-left: 4px solid #ef4444;
      border-color: #fecaca;
    }

    .icon-circle {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.15rem;
    }

    .icon-green {
      background: #ecfdf5;
      color: #059669;
      border: 1px solid #a7f3d0;
    }

    .icon-blue {
      background: #eff6ff;
      color: #2563eb;
      border: 1px solid #bfdbfe;
    }

    .icon-amber {
      background: #fffbeb;
      color: #d97706;
      border: 1px solid #fde68a;
    }

    .icon-purple {
      background: #f5f3ff;
      color: #7c3aed;
      border: 1px solid #ddd6fe;
    }

    .icon-red {
      background: #fef2f2;
      color: #dc2626;
      border: 1px solid #fecaca;
    }

    .notif-body {
      flex: 1;
      min-width: 0;
    }

    .notif-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
      margin-bottom: 0.25rem;
    }

    .notif-title-group {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }

    .notif-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: #111827;
    }

    .unread-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #12b76a;
      flex-shrink: 0;
    }

    .sos-pill {
      font-size: 10px;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 999px;
      background: #dc2626;
      color: #ffffff;
      letter-spacing: 0.5px;
    }

    .notif-time {
      font-size: 12px;
      color: #9ca3af;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .notif-message {
      margin: 0;
      font-size: 0.88rem;
      color: #4b5563;
      line-height: 1.45;
    }

    .btn-mark-one {
      background: transparent;
      border: 1px solid #d1d5db;
      color: #12b76a;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-weight: 800;
      font-size: 12px;
      transition: all 0.15s ease;
      flex-shrink: 0;
    }

    .btn-mark-one:hover {
      background: #ecfdf5;
      border-color: #12b76a;
    }

    .empty-state {
      text-align: center;
      padding: 3.5rem 1.5rem;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      color: #6b7280;
    }

    .empty-icon {
      font-size: 2.5rem;
      margin-bottom: 0.75rem;
    }

    .empty-icon.shield-icon {
      filter: drop-shadow(0 4px 12px rgba(18, 183, 106, 0.25));
    }

    .empty-state h3 {
      margin: 0 0 0.35rem;
      font-size: 1.15rem;
      color: #111827;
      font-weight: 700;
    }

    .empty-state p {
      margin: 0;
      font-size: 0.9rem;
      color: #6b7280;
    }

    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      padding: 3rem 1rem;
      color: #6b7280;
    }

    .spinner {
      width: 28px;
      height: 28px;
      border: 3px solid #e5e7eb;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .error-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      padding: 0.75rem 1rem;
      border-radius: 10px;
      font-size: 0.88rem;
      margin-bottom: 1rem;
    }
  `]
})
export class NotificationsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private subs: Subscription[] = [];
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  items = signal<any[]>([]);
  filter = signal<FilterType>('all');
  loading = signal(true);
  busy = signal(false);
  err = signal('');

  unreadCount = computed(() => this.items().filter(x => !x.isRead).length);

  visibleItems = computed(() => {
    const f = this.filter();
    const all = this.items();
    if (f === 'sos') {
      return all.filter(n => this.isSos(n));
    }
    if (f === 'rides') {
      return all.filter(n => {
        const t = String(n.type || n.title || '').toLowerCase();
        return t.includes('ride') || t.includes('driver') || t.includes('match') || t.includes('arriving') || t.includes('completed');
      });
    }
    return all;
  });

  ngOnInit(): void {
    this.load();
    this.signalR.connect().catch(() => {});
    this.subs.push(
      this.signalR.userNotification$.subscribe(() => this.load()),
      this.signalR.notification$.subscribe(() => this.load()),
      this.signalR.driverArrived$.subscribe(() => this.load()),
      this.signalR.rideCompleted$.subscribe(() => this.load()),
      this.signalR.rideCancelled$.subscribe(() => this.load()),
      this.signalR.topUpApproved$.subscribe(() => this.load()),
      this.signalR.topUpRejected$.subscribe(() => this.load())
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
  }

  setFilter(f: FilterType): void {
    this.filter.set(f);
  }

  load(): void {
    this.loading.set(true);
    this.err.set('');
    this.http.get<any>(`${this.api}/notifications`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? [];
        this.items.set(list);
        this.loading.set(false);
      },
      error: (e) => {
        this.err.set(e.error?.message || 'Could not load notifications');
        this.loading.set(false);
      }
    });
  }

  isSos(n: any): boolean {
    const t = `${n?.type || ''} ${n?.title || ''} ${n?.body || ''}`.toLowerCase();
    return t.includes('sos') || t.includes('emergency') || t.includes('critical');
  }

  getIcon(n: any): string {
    if (this.isSos(n)) return '🚨';
    const t = `${n?.type || ''} ${n?.title || ''}`.toLowerCase();
    if (t.includes('completed')) return '✓';
    if (t.includes('arriving') || t.includes('approaching')) return '📍';
    if (t.includes('confirmed') || t.includes('matched') || t.includes('ride')) return '🚗';
    if (t.includes('payment') || t.includes('paid')) return '💵';
    if (t.includes('bonus') || t.includes('promo')) return '🎁';
    if (t.includes('chat') || t.includes('request') || t.includes('message')) return '💬';
    if (t.includes('safety') || t.includes('shield')) return '🛡️';
    return '🔔';
  }

  getIconClass(n: any): string {
    if (this.isSos(n)) return 'icon-red';
    const t = `${n?.type || ''} ${n?.title || ''}`.toLowerCase();
    if (t.includes('completed') || t.includes('confirmed')) return 'icon-green';
    if (t.includes('arriving') || t.includes('approaching')) return 'icon-blue';
    if (t.includes('payment') || t.includes('paid') || t.includes('bonus') || t.includes('promo')) return 'icon-amber';
    if (t.includes('chat') || t.includes('request')) return 'icon-purple';
    return 'icon-green';
  }

  markAllRead(): void {
    if (this.unreadCount() === 0) return;
    this.busy.set(true);
    this.http.post(`${this.api}/notifications/read-all`, {}).subscribe({
      next: () => {
        this.items.update(list => list.map(x => ({ ...x, isRead: true })));
        this.busy.set(false);
      },
      error: () => {
        // Fallback: update locally
        this.items.update(list => list.map(x => ({ ...x, isRead: true })));
        this.busy.set(false);
      }
    });
  }

  markAsRead(n: any): void {
    if (!n || n.isRead || !n.id) return;
    // Optimistically update
    this.items.update(list => list.map(x => x.id === n.id ? { ...x, isRead: true } : x));
    this.http.post(`${this.api}/notifications/${n.id}/read`, {}).subscribe({
      error: () => {}
    });
  }

  timeAgo(d?: string | Date): string {
    if (!d) return '';
    try {
      const now = new Date().getTime();
      const past = new Date(d).getTime();
      const diffMs = now - past;
      if (diffMs < 0) return 'Just now';
      const sec = Math.floor(diffMs / 1000);
      if (sec < 60) return 'Just now';
      const min = Math.floor(sec / 60);
      if (min < 60) return `${min}m ago`;
      const hrs = Math.floor(min / 60);
      if (hrs < 24) return `${hrs}h ago`;
      const days = Math.floor(hrs / 24);
      if (days === 1) return 'Yesterday';
      if (days < 30) return `${days} days ago`;
      return new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  }
}
