import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-insights',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="pg">
      <div>
        <h1>Platform insights</h1>
        <p class="sub">Top routes, peak hours, and cancellation trends.</p>
      </div>

      @if (loading()) {
        <div class="skel"></div>
      } @else if (data(); as d) {
        <div class="kpi-row">
          <div class="kpi"><span>Total users</span><strong>{{ d.totals.totalUsers }}</strong></div>
          <div class="kpi"><span>Active users</span><strong>{{ d.totals.activeUsers }}</strong></div>
          <div class="kpi"><span>Signups (30d)</span><strong>{{ d.totals.signupsLast30 }}</strong></div>
          <div class="kpi"><span>Total rides</span><strong>{{ d.totals.totalRides }}</strong></div>
        </div>

        <div class="grid">
          <div class="card">
            <h3>Top corridors</h3>
            @if (d.topCorridors.length === 0) { <p class="muted">No corridor data yet.</p> }
            @for (c of d.topCorridors; track c.corridor) {
              <div class="row"><span>{{ c.corridor }}</span><strong>{{ c.count }} rides · avg PKR {{ c.avgFare }}</strong></div>
            }
          </div>

          <div class="card">
            <h3>Peak hours</h3>
            @if (d.peakHours.length === 0) { <p class="muted">No ride timestamps yet.</p> }
            @for (h of d.peakHours; track h.hour) {
              <div class="bar-row">
                <span class="lbl">{{ h.hour }}</span>
                <div class="track"><div class="fill" [style.width.%]="barPct(h.count, maxHour())"></div></div>
                <strong>{{ h.count }}</strong>
              </div>
            }
          </div>

          <div class="card">
            <h3>Cancellations by reason</h3>
            @if (d.cancellationsByReason.length === 0) { <p class="muted">No cancellations recorded.</p> }
            @for (c of d.cancellationsByReason; track c.reason) {
              <div class="row"><span>{{ c.reason }}</span><strong>{{ c.count }}</strong></div>
            }
          </div>

          <div class="card">
            <h3>Supply &amp; demand by area</h3>
            @if (d.supplyVsDemand.length === 0) { <p class="muted">No area data yet.</p> }
            @for (a of d.supplyVsDemand; track a.area) {
              <div class="row"><span>{{ a.area }}</span><strong>{{ a.users }} users</strong></div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .pg { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    h1 { margin: 0; font-size: 1.35rem; color: #0f172a; }
    .sub { margin: 4px 0 0; font-size: 0.875rem; color: #64748b; }
    .skel { height: 220px; border-radius: 16px; background: #e2e8f0; }
    .kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
    .kpi { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 4px; }
    .kpi span { font-size: 0.8rem; color: #64748b; }
    .kpi strong { font-size: 1.35rem; color: #0f172a; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 16px; }
    .card h3 { margin: 0 0 12px; font-size: 0.96rem; }
    .row { display: flex; justify-content: space-between; gap: 8px; padding: 7px 0; border-bottom: 1px solid rgba(15,23,42,0.05); font-size: 0.84rem; }
    .bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 0.82rem; }
    .lbl { width: 46px; color: #64748b; }
    .track { flex: 1; height: 10px; background: #f1f5f9; border-radius: 999px; overflow: hidden; }
    .fill { height: 100%; background: #12b76a; border-radius: 999px; }
    .muted { color: #64748b; font-size: 0.85rem; }
  `]
})
export class AdminInsightsComponent implements OnInit {
  private http = inject(HttpClient);
  loading = signal(true);
  data = signal<any>(null);

  ngOnInit(): void {
    this.http.get<any>(`${environment.apiUrl}/admin/insights-summary`).subscribe({
      next: (r) => { this.data.set(r?.data || null); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  maxHour(): number {
    const arr = this.data()?.peakHours || [];
    return Math.max(1, ...arr.map((x: any) => x.count || 0));
  }

  barPct(v: number, max: number): number {
    return Math.max(4, Math.round((v / Math.max(1, max)) * 100));
  }
}
