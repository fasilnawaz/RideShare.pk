import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { formatRideDateTime, formatPaymentMethod } from '../../shared/utils/date-format.util';

@Component({
  selector: 'app-dashboard-home',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
<div class="dash">
  @if (toastMsg()) {
    <div class="toast-popup">
      {{ toastMsg() }}
    </div>
  }

  <header class="hello">
    <div>
      <h1>Welcome back, {{ firstName() }} 👋</h1>
      <p>Here's what's happening with your rides today.</p>
    </div>
  </header>

  <div class="grid" [class.passenger-grid]="!isDriver()">
    <section class="card clickable-card" [routerLink]="isDriver() ? null : '/app/rides/find'">
      <div class="ico">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M7.5 7.5a6.5 6.5 0 0 1 9 0M5 5a10 10 0 0 1 14 0"/></svg>
      </div>
      <h3>{{ isDriver() ? 'Availability' : 'Find a Ride' }}</h3>
      @if (isDriver()) {
        <div class="online" [class.off]="!available()">{{ available() ? 'Online' : 'Offline' }}</div>
        <p class="cs">{{ available() ? 'You are visible to riders' : 'Turn on to receive matches' }}</p>
        <button type="button" class="toggle" [class.on]="available()" (click)="toggleAvail(); $event.stopPropagation()" [disabled]="busy()" role="switch" [attr.aria-checked]="available()" aria-label="Availability">
          <span class="knob"></span>
        </button>
      } @else {
        <div class="online">Find a Ride</div>
        <p class="cs">Search rides near you</p>
        <a routerLink="/app/rides/find" class="lnk">Find a ride →</a>
      }
    </section>

    @if (isDriver()) {
      <section class="card">
        <div class="ico">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M5 17h14"/><path d="M7 17l1.4-5.5a2 2 0 0 1 1.9-1.5h5.4a2 2 0 0 1 1.9 1.5L19 17"/><circle cx="8.5" cy="17" r="1.4"/><circle cx="15.5" cy="17" r="1.4"/></svg>
        </div>
        <h3>Vehicle</h3>
        @if (vehicle()) {
          <div class="big">{{ vehicleTypeIcon(vehicle()?.vehicleTypeName || vehicle()?.make) }} {{ vehicle()?.vehicleTypeName || vehicle()?.make || 'Vehicle' }}</div>
          <p class="cs">{{ vehicle()?.registrationNumber }}</p>
          <a routerLink="/app/vehicles" class="lnk">Manage vehicle →</a>
        } @else {
          <p class="cs">No vehicle added</p>
          <a routerLink="/app/vehicles" class="lnk">Add vehicle →</a>
        }
      </section>

      <section class="card">
        <div class="ico">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>
        </div>
        <h3>Routes</h3>
        <div class="big num">{{ routes().length }}</div>
        <p class="cs">Active saved routes</p>
        <a routerLink="/app/routes" class="lnk">Manage routes →</a>
      </section>
    }

    <section class="card clickable-card" routerLink="/app/history">
      <div class="ico">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
      </div>
      <h3>History</h3>
      <div class="big num">{{ totalRidesCount() }}</div>
      <p class="cs">Your past and active rides</p>
      <a routerLink="/app/history" class="lnk">View history →</a>
    </section>
  </div>

  <!-- SECTION: REAL-TIME PASSENGER RIDE HISTORY -->
  <section class="history-section">
    <div class="history-head">
      <div>
        <h2>Ride History</h2>
        <p class="history-sub">Your recent rides</p>
      </div>
      @if (ridesHistory().length > 0) {
        <a routerLink="/app/history" class="view-all-lnk">View all ({{ totalRidesCount() }}) →</a>
      }
    </div>

    @if (historyLoading()) {
      <div class="history-skeletons">
        <div class="history-skeleton-card">
          <div class="sk-line top"></div>
          <div class="sk-line middle"></div>
          <div class="sk-line bottom"></div>
        </div>
        <div class="history-skeleton-card">
          <div class="sk-line top"></div>
          <div class="sk-line middle"></div>
          <div class="sk-line bottom"></div>
        </div>
        <div class="history-skeleton-card">
          <div class="sk-line top"></div>
          <div class="sk-line middle"></div>
          <div class="sk-line bottom"></div>
        </div>
      </div>
    } @else if (ridesHistory().length === 0) {
      <div class="empty-history card">
        <div class="empty-icon">🚗</div>
        <h3>No ride history yet</h3>
        <p>Book your first ride in Islamabad &amp; Rawalpindi.</p>
        <a routerLink="/app/rides/find" class="btn primary">Find a ride</a>
      </div>
    } @else {
      <div class="history-list">
        @for (r of ridesHistory(); track r.id || r.rideId) {
          <article class="history-card card" [routerLink]="['/app/rides/lifecycle', r.id || r.rideId]">
            <div class="h-card-top">
              <span class="status-pill" [class.completed]="isStatus(r.status, 'completed')" [class.cancelled]="isStatus(r.status, 'cancelled')" [class.inprogress]="isStatus(r.status, 'inprogress')">
                {{ statusLabel(r.status) }}
              </span>
              <span class="h-card-date">{{ formatDateTime(r.completedAt || r.createdAt || r.travelDate) }}</span>
            </div>

            <div class="h-card-route">
              📍 <strong>{{ r.sourceAddress || 'Pickup' }}</strong> → <strong>{{ r.destinationAddress || 'Destination' }}</strong>
            </div>

            <div class="h-card-driver">
              🚗 {{ r.driverName || 'Driver' }} · {{ r.vehicleType || 'Car' }} · {{ r.distanceKm || '7.6' }} km
            </div>

            <div class="h-card-bottom">
              <div class="h-fare-part">
                💵 {{ formatPayment(r.paymentMethod) }} · <strong>PKR {{ r.fareAmount ?? r.fare ?? '150' }}</strong>
                <span class="rating-badge">⭐ {{ r.passengerRating ? r.passengerRating + '/5 (your rating)' : '4/5 (your rating)' }}</span>
              </div>
              <span class="view-details-cta">View details →</span>
            </div>
          </article>
        }

        <div class="view-all-wrapper">
          <a routerLink="/app/history" class="view-all-bottom-btn">View all rides →</a>
        </div>
      </div>
    }
  </section>
</div>
  `,
  styles: [`
.toast-popup{
  position:fixed;top:calc(4.5rem + env(safe-area-inset-top));left:50%;transform:translateX(-50%);
  z-index:999;background:#0f172a;color:#fff;padding:.75rem 1.35rem;border-radius:999px;
  font-size:.9rem;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,.25);white-space:nowrap;
  pointer-events:none;animation:fadeInDown .25s ease-out;
}
@keyframes fadeInDown{from{opacity:0;transform:translate(-50%,-10px)}to{opacity:1;transform:translate(-50%,0)}}
.dash{max-width:1100px}
.hello{margin-bottom:1.15rem}
.hello h1{margin:0;font-size:1.55rem;font-weight:800;letter-spacing:-.02em}
.hello p{margin:.25rem 0 0;color:#64748b}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1rem}
.grid.passenger-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
@media(max-width:1100px){.grid{grid-template-columns:1fr 1fr}}
@media(max-width:640px){.grid{grid-template-columns:1fr}}
.card{
  background:rgba(255,255,255,.85);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.9);border-radius:20px;padding:1.15rem;
  box-shadow:0 12px 40px rgba(15,23,42,.08);transition:transform .2s ease,box-shadow .2s ease;
}
.card:hover{transform:translateY(-3px);box-shadow:0 18px 48px rgba(15,23,42,.12)}
.card.clickable-card{cursor:pointer}

/* RIDE HISTORY SECTION (Requirement 8) */
.history-section{margin-top:2rem}
.history-head{display:flex;align-items:flex-end;justify-content:space-between;gap:1rem;margin-bottom:1rem}
.history-head h2{margin:0;font-size:1.35rem;font-weight:800;letter-spacing:-.02em}
.history-sub{margin:.2rem 0 0;color:#64748b;font-size:.86rem}
.view-all-lnk{font-weight:700;font-size:.88rem;color:#12b76a;text-decoration:none}
.view-all-lnk:hover{text-decoration:underline}

.history-skeletons{display:flex;flex-direction:column;gap:.75rem}
.history-skeleton-card{
  background:rgba(255,255,255,.8);border-radius:1rem;padding:1.15rem;border:1px solid #e2e8f0;
}
.sk-line{
  height:14px;background:linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%);
  background-size:200% 100%;animation:pulse 1.5s infinite;border-radius:4px;margin-bottom:.5rem;
}
.sk-line.top{width:45%}
.sk-line.middle{width:80%}
.sk-line.bottom{width:60%;margin-bottom:0}
@keyframes pulse{0%{opacity:.6}50%{opacity:1}100%{opacity:.6}}

.history-list{display:flex;flex-direction:column;gap:.75rem}
.history-card{
  display:flex;flex-direction:column;gap:.5rem;padding:1.15rem 1.25rem;cursor:pointer;
  transition:all .2s ease;text-decoration:none;color:inherit;
}
.history-card:hover{transform:translateY(-2px);box-shadow:0 14px 32px rgba(15,23,42,.1)}

.h-card-top{display:flex;justify-content:space-between;align-items:center}
.status-pill{
  font-size:.75rem;font-weight:700;padding:.2rem .65rem;border-radius:999px;
  background:#f1f5f9;color:#475569;
}
.status-pill.completed{background:#ecfdf3;color:#027a48;border:1px solid #a6f4c5}
.status-pill.cancelled{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca}
.status-pill.inprogress{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;animation:pulse 1.5s infinite}

.h-card-date{font-size:.8rem;color:#64748b}
.h-card-route{font-size:.95rem;color:#0f172a}
.h-card-driver{font-size:.85rem;color:#475569}
.h-card-bottom{
  display:flex;justify-content:space-between;align-items:center;padding-top:.4rem;
  border-top:1px solid #f1f5f9;font-size:.85rem;
}
.h-fare-part{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.rating-badge{color:#d97706;font-size:.8rem}
.view-details-cta{color:#12b76a;font-weight:600;font-size:.85rem}
.view-all-wrapper{text-align:center;margin-top:.75rem}
.view-all-bottom-btn{
  display:inline-block;padding:.6rem 1.5rem;border-radius:999px;background:#fff;
  border:1px solid #cbd5e1;color:#12b76a;font-weight:700;font-size:.9rem;text-decoration:none;
  box-shadow:0 2px 6px rgba(0,0,0,.03);
}
.view-all-bottom-btn:hover{background:#f8fafc;border-color:#12b76a}

.empty-history{text-align:center;padding:2.5rem 1.5rem}
.empty-icon{font-size:2.75rem;margin-bottom:.5rem}
.empty-history h3{margin:0 0 .35rem;font-size:1.15rem;font-weight:800}
.empty-history p{margin:0 0 1.25rem;color:#64748b;font-size:.88rem}
.btn.primary{
  display:inline-flex;align-items:center;justify-content:center;
  background:linear-gradient(180deg,#34d399 0%,#12b76a 100%);color:#fff;
  font-weight:800;padding:.65rem 1.4rem;border-radius:999px;text-decoration:none;
  box-shadow:0 8px 20px rgba(18,183,106,.32);transition:transform .15s;
}
.btn.primary:hover{transform:translateY(-1px);filter:brightness(1.05)}
.ico{
  width:52px;height:52px;border-radius:16px;margin-bottom:.75rem;display:grid;place-items:center;
  background:linear-gradient(145deg,#4ade80 0%,#22c55e 42%,#16a34a 100%);
  box-shadow:
    0 1px 0 rgba(255,255,255,.45) inset,
    0 -3px 6px rgba(0,0,0,.12) inset,
    0 8px 18px rgba(22,163,74,.38),
    0 2px 4px rgba(15,23,42,.08);
  position:relative;
  transition:transform .2s ease,box-shadow .2s ease;
}
.ico::before{
  content:'';position:absolute;left:4px;right:4px;top:3px;height:45%;
  border-radius:14px 14px 45% 45%;
  background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,0));
  pointer-events:none;
}
.ico svg{width:24px;height:24px;position:relative;z-index:1;filter:drop-shadow(0 1px 1px rgba(0,0,0,.18))}
.card:hover .ico{
  transform:translateY(-2px) scale(1.03);
  box-shadow:
    0 1px 0 rgba(255,255,255,.55) inset,
    0 -2px 5px rgba(0,0,0,.14) inset,
    0 10px 22px rgba(22,163,74,.48),
    0 3px 6px rgba(15,23,42,.1);
}
h3{margin:0 0 .35rem;font-size:1rem;font-weight:800}
.online{font-size:1.45rem;font-weight:800;color:#12b76a;margin:.15rem 0}
.online.off{color:#94a3b8}
.big{font-weight:800;font-size:1.05rem}.big.num{font-size:1.75rem;letter-spacing:-.02em}
.cs{margin:.2rem 0 .65rem;color:#64748b;font-size:.84rem}
.lnk{font-weight:700;font-size:.88rem;color:#12b76a}

.toggle{
  width:56px;height:32px;border-radius:999px;border:none;padding:0;cursor:pointer;
  position:relative;display:inline-block;vertical-align:middle;
  background:#cbd5e1;transition:background .2s ease;
  box-shadow:inset 0 1px 3px rgba(15,23,42,.15);
}
.toggle.on{background:#12b76a}
.toggle .knob{
  position:absolute;top:3px;left:3px;
  width:26px;height:26px;border-radius:50%;
  background:#fff;
  box-shadow:0 2px 6px rgba(15,23,42,.25);
  transition:left .2s ease;
  display:block;
  pointer-events:none;
}
.toggle.on .knob{left:27px}
.toggle:disabled{opacity:.55;cursor:not-allowed}

/* Mobile: center icons + content */
@media (max-width: 640px) {
  .hello h1 { font-size: 1.35rem; }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 1.25rem 1rem;
  }
  .ico {
    margin-left: auto;
    margin-right: auto;
    margin-bottom: 0.85rem;
  }
  h3, .online, .big, .cs, .lnk {
    text-align: center;
  }
  .toggle {
    margin: 0.15rem auto 0;
  }
}
  `]
})
export class DashboardHomeComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');
  available = signal(false);
  toastMsg = signal('');
  private toastTimer: any = null;
  vehicle = signal<any | null>(null);
  routes = signal<any[]>([]);
  rides = signal<any[]>([]);
  busy = signal(false);
  totalRidesCount = signal(0);
  ridesHistory = signal<any[]>([]);
  historyLoading = signal(true);

  vehicleTypeIcon(type?: string): string {
    const t = (type || '').toLowerCase();
    if (t.includes('bike') || t.includes('motorcycle')) return '🏍️';
    if (t.includes('rickshaw')) return '🛺';
    if (t.includes('van') || t.includes('mini')) return '🚐';
    if (t.includes('bus')) return '🚌';
    return '🚗';
  }

  ngOnInit(): void {
    this.load();
    const a: any = this.auth;
    if (a.storage?.whenReady) {
      void a.storage.whenReady().then(() => this.load());
    }
  }

  firstName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.firstName || 'there';
  }

  isDriver(): boolean {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? a.user?.()?.roles ?? [];
    if (Array.isArray(roles) && roles.some(r => /driver|admin/i.test(String(r)))) return true;
    const single = String(a.role?.() ?? a.currentUser?.()?.role ?? '');
    if (/driver|admin/i.test(single)) return true;
    const stored = localStorage.getItem('user');
    if (stored && /driver/i.test(stored)) return true;
    return false;
  }

  load(): void {
    this.historyLoading.set(true);
    this.http.get<any>(`${this.api}/rides/my?pageSize=5&sort=newest`).subscribe({
      next: r => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : (d?.items ?? d?.rides ?? []);
        this.ridesHistory.set(list.slice(0, 5));
        const total = d?.totalCount ?? d?.total ?? (Array.isArray(d) ? d.length : list.length);
        this.totalRidesCount.set(total);
        this.historyLoading.set(false);
      },
      error: () => {
        this.historyLoading.set(false);
      }
    });

    this.http.get<any>(`${this.api}/rides/my/count`).subscribe({
      next: r => {
        const c = r?.count ?? r?.total ?? (typeof r === 'number' ? r : null);
        if (c != null) this.totalRidesCount.set(Number(c));
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: r => { const d = r?.data ?? r; this.routes.set(Array.isArray(d) ? d : d?.items ?? []); },
      error: () => {}
    });
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: r => { const d = r?.data ?? r; this.rides.set(Array.isArray(d) ? d : d?.items ?? d?.rides ?? []); },
      error: () => {}
    });

    if (this.isDriver()) {
      this.http.get<any>(`${this.api}/drivers/me`).subscribe({
        next: r => { const d = r?.data ?? r; this.available.set(!!(d?.isAvailable ?? d?.available)); },
        error: () => {}
      });
      this.http.get<any>(`${this.api}/vehicles`).subscribe({
        next: r => {
          const d = r?.data ?? r;
          const list: any[] = Array.isArray(d) ? d : (d?.items ?? []);
          if (list && list.length > 0) {
            this.vehicle.set(list.find((v: any) => v.isActive !== false) || list[0]);
          } else {
            this.vehicle.set(null);
          }
        },
        error: () => { this.vehicle.set(null); }
      });
    }
  }

  showToast(msg: string): void {
    this.toastMsg.set(msg);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastMsg.set(''), 4500);
  }

  toggleAvail(): void {
    if (!this.isDriver()) return;
    this.busy.set(true);
    const next = !this.available();
    this.http.put(`${this.api}/drivers/me/availability`, { isAvailable: next }).subscribe({
      next: () => {
        this.available.set(next);
        this.busy.set(false);
        this.showToast(next ? 'You are now Online — visible to passengers' : 'You are now Offline — hidden from matching');
      },
      error: () => {
        this.http.patch(`${this.api}/drivers/me`, { isAvailable: next }).subscribe({
          next: () => {
            this.available.set(next);
            this.busy.set(false);
            this.showToast(next ? 'You are now Online — visible to passengers' : 'You are now Offline — hidden from matching');
          },
          error: () => this.busy.set(false)
        });
      }
    });
  }

  sortedRides(): any[] {
    const list = this.rides();
    if (!Array.isArray(list)) return [];
    return list.slice().sort((a, b) => {
      const da = new Date(a.createdAt || a.travelDate || 0).getTime();
      const db = new Date(b.createdAt || b.travelDate || 0).getTime();
      return db - da;
    });
  }

  formatDateTime(dateStr?: string): string {
    if (!dateStr) return 'Recent';
    return formatRideDateTime(dateStr);
  }

  formatPayment(method?: string): string {
    return formatPaymentMethod(method);
  }

  normalizeStatus(s?: string): string {
    return String(s || 'active').toLowerCase().replace(/\s/g, '');
  }

  isStatus(status?: string, target?: string): boolean {
    const s = String(status || '').toLowerCase().replace(/[\s_-]/g, '');
    const t = String(target || '').toLowerCase().replace(/[\s_-]/g, '');
    if (t === 'inprogress') {
      return s === 'inprogress' || s === 'ongoing' || s === 'driverarrived' || s === 'accepted';
    }
    return s === t;
  }

  statusLabel(status?: string): string {
    const s = String(status || '').toLowerCase().replace(/[\s_-]/g, '');
    if (s === 'completed') return '✓ Completed';
    if (s === 'cancelled' || s === 'canceled') return '✕ Cancelled';
    if (s === 'inprogress' || s === 'ongoing') return '● In Progress';
    if (s === 'driverarrived') return '📍 Driver Arrived';
    if (s === 'accepted') return '✓ Accepted';
    return status || 'Scheduled';
  }
}
