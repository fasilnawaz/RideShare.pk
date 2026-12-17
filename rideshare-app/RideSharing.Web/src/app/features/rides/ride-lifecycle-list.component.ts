import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

/**
 * Mobile-first My Rides — status chips + large touch cards.
 * API: GET /rides/my
 * Glass filters + CTA match sidebar tile green.
 */
@Component({
  selector: 'app-ride-lifecycle-list',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
<div class="page">
  <header class="ph">
    <h1>My Rides</h1>
    <p class="sub">Active, upcoming and history</p>
  </header>

  <div class="filters">
    <button type="button" [class.on]="filter()==='all'" (click)="filter.set('all')">All</button>
    <button type="button" [class.on]="filter()==='active'" (click)="filter.set('active')">Active</button>
    <button type="button" [class.on]="filter()==='done'" (click)="filter.set('done')">History</button>
  </div>

  @if (busy()) { <p class="muted">Loading rides…</p> }
  @if (err()) { <p class="err">{{ err() }}</p> }

  @if (!busy() && !filtered().length) {
    <div class="empty">
      <div class="ico">🚗</div>
      <p>No rides here</p>
      <a routerLink="/app/rides/find" class="btn">Find a ride</a>
    </div>
  }

  <ul class="cards">
    @for (r of filtered(); track r.id) {
      <li>
        <a [routerLink]="['/app/rides/lifecycle', r.id]" class="card">
          <div class="top">
            <span class="status" [attr.data-s]="(r.status || '').toLowerCase()">{{ r.status || 'Ride' }}</span>
            @if (fare(r); as f) { <span class="fare">PKR {{ f }}</span> }
          </div>
          <div class="route">
            <div class="line">
              <span class="pin start"></span>
              <span>{{ src(r) }}</span>
            </div>
            <div class="line">
              <span class="pin end"></span>
              <span>{{ dst(r) }}</span>
            </div>
          </div>
          <div class="foot">
            <span>{{ when(r) }}</span>
            <span class="go">Details →</span>
          </div>
        </a>
      </li>
    }
  </ul>
</div>
  `,
  styles: [`
.page{max-width:720px;margin:0 auto}
.ph h1{margin:0;font-size:1.35rem;font-weight:800}
.sub{margin:.2rem 0 1rem;color:#94a3b8;font-size:.88rem}

/* All / Active / History — glass + sidebar green when .on */
.filters{
  display:flex;gap:.45rem;margin-bottom:1rem;
  overflow-x:auto;-webkit-overflow-scrolling:touch;
  justify-content:center;
}
.filters button{
  min-height:40px;padding:0 1.05rem;border-radius:999px;
  font-weight:800;font-size:.82rem;cursor:pointer;white-space:nowrap;
  font-family:inherit;color:#475569;
  border:1px solid rgba(255,255,255,.9);
  background:rgba(255,255,255,.55);
  backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
  box-shadow:
    0 1px 0 rgba(255,255,255,.75) inset,
    0 4px 14px rgba(15,23,42,.06);
  transition:transform .12s ease,box-shadow .12s ease,background .12s ease;
}
.filters button:hover{
  background:rgba(255,255,255,.9);
  transform:translateY(-1px);
}
/* SAME as sidebar .tile */
.filters button.on{
  color:#fff;
  border-color:rgba(255,255,255,.35);
  background:linear-gradient(145deg,#4ade80 0%,#22c55e 45%,#16a34a 100%);
  box-shadow:
    0 1px 0 rgba(255,255,255,.45) inset,
    0 -2px 5px rgba(0,0,0,.12) inset,
    0 6px 14px rgba(22,163,74,.35);
}

.cards{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.75rem}
.card{
  display:block;
  background:rgba(255,255,255,.85);
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  border:1px solid rgba(255,255,255,.95);border-radius:16px;
  padding:1rem;text-decoration:none;color:inherit;
  box-shadow:0 8px 24px rgba(15,23,42,.06);
  -webkit-tap-highlight-color:transparent;
}
.card:active{transform:scale(.99)}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:.75rem}
.status{
  font-size:.72rem;font-weight:800;padding:.28rem .65rem;border-radius:999px;
  background:#e8f8ef;color:#0d9f6e;text-transform:capitalize;
}
.status[data-s*="cancel"]{background:#fff1f2;color:#e11d48}
.status[data-s*="complete"]{background:#eff6ff;color:#2563eb}
.status[data-s*="progress"],.status[data-s*="arriv"]{background:#fef3c7;color:#b45309}
.fare{font-weight:800;color:#16a34a;font-size:.9rem}
.route{display:flex;flex-direction:column;gap:.45rem}
.line{display:flex;gap:.55rem;align-items:flex-start;font-size:.9rem;font-weight:600;color:#0f172a}
.pin{width:10px;height:10px;border-radius:50%;margin-top:.35rem;flex-shrink:0}
.pin.start{background:#22c55e}
.pin.end{background:#f04438}
.foot{
  display:flex;justify-content:space-between;margin-top:.85rem;padding-top:.65rem;
  border-top:1px solid rgba(241,245,249,.9);font-size:.8rem;color:#94a3b8;
}
.go{color:#16a34a;font-weight:700}

.empty{text-align:center;padding:2.5rem 1rem;color:#64748b}
.ico{font-size:2.5rem;margin-bottom:.5rem}

/* Find a ride — same sidebar green glass */
.btn{
  display:inline-flex;min-height:46px;align-items:center;justify-content:center;
  margin-top:1rem;padding:0 1.35rem;border-radius:999px;
  text-decoration:none;font-weight:800;font-size:.92rem;color:#fff;
  background:linear-gradient(145deg,#4ade80 0%,#22c55e 45%,#16a34a 100%);
  box-shadow:
    0 1px 0 rgba(255,255,255,.45) inset,
    0 -2px 5px rgba(0,0,0,.12) inset,
    0 8px 18px rgba(22,163,74,.38);
  border:none;
}
.btn:hover{filter:brightness(1.05)}

.muted{color:#94a3b8}.err{color:#e11d48}
  `]
})
export class RideLifecycleListComponent implements OnInit {
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  rides = signal<any[]>([]);
  filter = signal<'all' | 'active' | 'done'>('all');
  busy = signal(false);
  err = signal('');

  ngOnInit(): void { this.load(); }

  filtered(): any[] {
    const all = this.rides();
    const f = this.filter();
    if (f === 'all') return all;
    const done = /complete|cancel|done/i;
    if (f === 'done') return all.filter(r => done.test(String(r.status || '')));
    return all.filter(r => !done.test(String(r.status || '')));
  }

  src(r: any): string {
    return r.sourceAddress || r.route?.sourceAddress || r.from || r.pickupAddress || 'Pickup';
  }
  dst(r: any): string {
    return r.destinationAddress || r.route?.destinationAddress || r.to || r.dropoffAddress || 'Drop-off';
  }
  fare(r: any): string | null {
    const f = r.fare ?? r.agreedFare ?? r.fareAmount ?? r.amount;
    return f != null && f !== '' ? String(f) : null;
  }
  when(r: any): string {
    const d = r.departureTime || r.scheduledAt || r.createdAt || r.updatedAt;
    if (!d) return '';
    try { return new Date(d).toLocaleString(); } catch { return String(d); }
  }

  load(): void {
    this.busy.set(true); this.err.set('');
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.rides.set(Array.isArray(d) ? d : d?.items ?? d?.rides ?? []);
        this.busy.set(false);
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Failed to load rides');
      }
    });
  }
}
