import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  imports: [CommonModule, RouterLink, RsIconComponent],
  template: `
    <div class="ov-page">
      <div class="ov-head">
        <div>
          <h1>Admin overview</h1>
          <p class="sub">Key metrics, 30-day trends, and pending tasks.</p>
        </div>
        <button type="button" class="refresh-pill" (click)="load()">Refresh</button>
      </div>

      @if (loading()) {
        <div class="skel"></div>
      } @else if (data(); as d) {
        <!-- KPI Cards -->
        <div class="kpi-grid">
          <a routerLink="/app/admin/passengers" class="kpi"><span>Passengers</span><strong>{{ d.kpis.totalPassengers }}</strong></a>
          <a routerLink="/app/admin/drivers" class="kpi"><span>Drivers (online now)</span><strong>{{ d.kpis.totalDrivers }} <small>({{ d.kpis.onlineDrivers }} online)</small></strong></a>
          <a routerLink="/app/admin/live-monitor" class="kpi"><span>Active rides</span><strong>{{ d.kpis.activeRides }}</strong></a>
          <a routerLink="/app/admin/rides" class="kpi"><span>Completed today</span><strong>{{ d.kpis.completedToday }}</strong></a>
          <a routerLink="/app/admin/payments" class="kpi"><span>Gross fares (today / mo)</span><strong>PKR {{ d.kpis.grossFaresToday | number:'1.0-0' }} <small>/ {{ d.kpis.grossFaresMonth | number:'1.0-0' }}</small></strong></a>
          <a routerLink="/app/admin/payments" class="kpi green"><span>Commission (today / mo)</span><strong>PKR {{ d.kpis.commissionToday | number:'1.0-0' }} <small>/ {{ d.kpis.commissionMonth | number:'1.0-0' }}</small></strong></a>
          <a routerLink="/app/admin/applications" class="kpi amber"><span>Pending applications</span><strong>{{ d.kpis.pendingApplications }}</strong></a>
          <a routerLink="/app/admin/payments" class="kpi amber"><span>Pending top-ups</span><strong>{{ d.kpis.pendingTopUps }}</strong></a>
          <a routerLink="/app/admin/support" class="kpi"><span>Open support</span><strong>{{ d.kpis.openSupport }}</strong></a>
          <a routerLink="/app/admin/sos" class="kpi red"><span>Active SOS</span><strong>{{ d.kpis.activeSos }}</strong></a>
        </div>

        <!-- Needs Attention -->
        <div class="card">
          <h3>Needs attention</h3>
          @if (d.needsAttention.length === 0) {
            <p class="muted">All queues are clear. No urgent items right now.</p>
          } @else {
            <div class="att-list">
              @for (item of d.needsAttention; track item.type) {
                <a [routerLink]="item.link" class="att-item" [class]="item.severity">
                  <app-rs-icon name="alert-triangle" [size]="18"></app-rs-icon>
                  <span>{{ item.label }}</span>
                </a>
              }
            </div>
          }
        </div>

        <!-- 30-day Charts -->
        <div class="charts-grid">
          <div class="card">
            <h3>Rides per day (30 d)</h3>
            <div class="bars">
              @for (pt of d.charts; track pt.date) {
                <div class="bar-col" [title]="pt.date + ': ' + pt.rides + ' rides'">
                  <div class="bar-fill" [style.height.%]="pct(pt.rides, maxRides())"></div>
                </div>
              }
            </div>
          </div>

          <div class="card">
            <h3>Commission per day (30 d)</h3>
            <div class="bars">
              @for (pt of d.charts; track pt.date) {
                <div class="bar-col" [title]="pt.date + ': PKR ' + pt.commission">
                  <div class="bar-fill blue" [style.height.%]="pct(pt.commission, maxComm())"></div>
                </div>
              }
            </div>
          </div>

          <div class="card">
            <h3>Signups per day (30 d)</h3>
            <div class="bars">
              @for (pt of d.charts; track pt.date) {
                <div class="bar-col" [title]="pt.date + ': ' + pt.signups + ' signups'">
                  <div class="bar-fill amber" [style.height.%]="pct(pt.signups, maxSignups())"></div>
                </div>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .ov-page { display: flex; flex-direction: column; gap: 16px; max-width: 1280px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    .ov-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 1.35rem; color: #0f172a; }
    .sub { margin: 4px 0 0; font-size: 0.875rem; color: #64748b; }
    .refresh-pill { min-height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.14); background: #fff; font-weight: 600; cursor: pointer; }
    .skel { height: 260px; border-radius: 18px; background: #e2e8f0; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .kpi { background: rgba(255,255,255,0.94); border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 14px; text-decoration: none; color: #0f172a; display: flex; flex-direction: column; gap: 4px; transition: transform 0.15s ease; }
    .kpi:hover { transform: translateY(-2px); border-color: rgba(18,183,106,0.4); }
    .kpi span { font-size: 0.78rem; color: #64748b; }
    .kpi strong { font-size: 1.2rem; }
    .kpi small { font-size: 0.78rem; font-weight: 500; color: #64748b; }
    .kpi.green { border-left: 4px solid #12b76a; }
    .kpi.amber { border-left: 4px solid #f59e0b; }
    .kpi.red { border-left: 4px solid #dc2626; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 16px; }
    .card h3 { margin: 0 0 12px; font-size: 0.96rem; }
    .att-list { display: flex; flex-direction: column; gap: 8px; }
    .att-item { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; text-decoration: none; font-size: 0.86rem; font-weight: 600; background: #f8fafc; color: #0f172a; }
    .att-item.critical { background: #fef2f2; color: #991b1b; }
    .att-item.warning { background: #fffaeb; color: #b54708; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
    .bars { display: flex; align-items: flex-end; gap: 3px; height: 110px; padding-top: 8px; }
    .bar-col { flex: 1; height: 100%; display: flex; align-items: flex-end; }
    .bar-fill { width: 100%; min-height: 4px; border-radius: 4px 4px 0 0; background: #12b76a; }
    .bar-fill.blue { background: #2563eb; }
    .bar-fill.amber { background: #f59e0b; }
    .muted { color: #64748b; font-size: 0.85rem; }
  `]
})
export class AdminOverviewComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private subs: Subscription[] = [];

  loading = signal(true);
  data = signal<any>(null);

  ngOnInit(): void {
    this.load();
    this.subs.push(
      this.signalR.sosAlert$.subscribe(() => this.load()),
      this.signalR.topUpRequested$.subscribe(() => this.load()),
      this.signalR.rideStatusChanged$.subscribe(() => this.load()),
      this.signalR.rideHistoryUpdated$.subscribe(() => this.load()),
      this.signalR.rideCompleted$.subscribe(() => this.load()),
      this.signalR.rideCancelled$.subscribe(() => this.load()),
      this.signalR.rideRated$.subscribe(() => this.load()),
      this.signalR.driverWalletUpdated$.subscribe(() => this.load())
    );
  }

  ngOnDestroy(): void { this.subs.forEach(s => s.unsubscribe()); }

  load(): void {
    this.http.get<any>(`${environment.apiUrl}/admin/overview-kpis`).subscribe({
      next: (r) => { this.data.set(r?.data || null); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  maxRides(): number { return Math.max(1, ...(this.data()?.charts || []).map((c: any) => c.rides || 0)); }
  maxComm(): number { return Math.max(1, ...(this.data()?.charts || []).map((c: any) => c.commission || 0)); }
  maxSignups(): number { return Math.max(1, ...(this.data()?.charts || []).map((c: any) => c.signups || 0)); }
  pct(v: number, max: number): number { return Math.max(4, Math.round((v / Math.max(1, max)) * 100)); }
}
