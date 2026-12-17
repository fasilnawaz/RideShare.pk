import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of, Subscription } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsReasonDialogComponent, ReasonDialogResult } from '../../shared/components/rs-reason-dialog.component';
import { UnifiedMapComponent, UnifiedMapMarker, UnifiedMapPolyline } from '../../shared/components/unified-map/unified-map.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-ride-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, RsReasonDialogComponent, UnifiedMapComponent],
  template: `
    <div class="rd-page">
      <div class="top-nav-row">
        <a routerLink="/app/admin/rides" class="back-pill">
          <app-rs-icon name="arrow-left" [size]="16"></app-rs-icon>
          <span>Back to rides</span>
        </a>
        <a routerLink="/app/admin/live-monitor" class="back-pill">
          <app-rs-icon name="map-pin" [size]="16"></app-rs-icon>
          <span>Live Ride Monitoring</span>
        </a>
      </div>

      @if (loading()) {
        <div class="skel"></div>
      } @else if (error()) {
        <div class="err">{{ error() }}</div>
      } @else if (data(); as d) {
        <div class="hero">
          <div>
            <div class="top-row">
              <h1>{{ d.ride.source }} → {{ d.ride.destination }}</h1>
              <span class="pill">{{ liveStatus() || d.ride.status }}</span>
              @if (detail()?.pnrCode) {
                <span class="pill pnr">PNR: {{ detail().pnrCode }}</span>
              }
              @if (isLiveEligible()) {
                <span class="pill live-dot">LIVE TRACKING</span>
              } @else {
                <span class="pill hist">HISTORICAL</span>
              }
            </div>
            <p class="sub">
              Booking ID: <code>{{ d.ride.id }}</code>
              · Seats: {{ detail()?.seatsBooked || 1 }} ({{ detail()?.seatOccupancy || '1 seat' }})
              · Vehicle: {{ d.ride.vehicle }}
              · {{ d.ride.distanceKm || 0 }} km
              @if (detail()?.driverTripId) {
                · Driver Trip: <code>{{ detail().driverTripId.slice(0, 8) }}</code>
              }
            </p>
          </div>
          @if (canWrite()) {
            <div class="acts">
              @if ((liveStatus() || d.ride.status) !== 'Completed' && (liveStatus() || d.ride.status) !== 'Cancelled') {
                <button type="button" class="btn red" (click)="openCancel()">Cancel ride</button>
              }
              <button type="button" class="btn amber" (click)="openDispute()">Flag dispute</button>
            </div>
          }
        </div>

        @if (msg()) { <div class="toast">{{ msg() }}</div> }

        <!-- Live Map Tracking Card -->
        <div class="card map-card">
          <div class="map-head">
            <div>
              <h3 style="margin:0;">{{ isLiveEligible() ? 'Live Ride Map Tracking' : 'Recorded Journey Map (Historical)' }}</h3>
              <p class="sub" style="margin:2px 0 0;">
                @if (isLiveEligible()) {
                  @if (driverLiveLat() && driverLiveLng()) {
                    Driver GPS: {{ driverLiveLat() | number:'1.4-4' }}, {{ driverLiveLng() | number:'1.4-4' }}
                    @if (driverLastGpsAt()) { · Last update: {{ driverLastGpsAt() | date:'mediumTime' }} }
                    @if (isGpsStale()) { <span class="stale-warn"> (GPS Stale)</span> }
                  } @else {
                    <span class="stale-warn">Driver live GPS unavailable — showing pickup/dropoff route</span>
                  }
                } @else {
                  Ride is {{ liveStatus() || d.ride.status }}. Historical pickup/dropoff segment shown (not live tracking).
                }
              </p>
            </div>
            <div class="map-legend">
              <span class="leg"><i class="dot drv"></i>Driver</span>
              <span class="leg"><i class="dot pk"></i>Pickup</span>
              <span class="leg"><i class="dot dp"></i>Dropoff</span>
              @if (passengerLiveLat() && passengerLiveLng()) {
                <span class="leg"><i class="dot pax"></i>Passenger (Shared)</span>
              }
            </div>
          </div>
          <div class="map-wrap">
            <app-unified-map
              [center]="mapCenter()"
              [zoom]="13"
              [markers]="mapMarkers()"
              [polylines]="mapPolylines()"
            ></app-unified-map>
          </div>
        </div>

        <div class="grid">
          <!-- Timeline -->
          <div class="card">
            <h3>Ride timeline</h3>
            <div class="kv"><span>Requested / Created</span><strong>{{ d.ride.createdAt | date:'medium' }}</strong></div>
            @if (d.ride.confirmedAt) { <div class="kv"><span>Confirmed</span><strong>{{ d.ride.confirmedAt | date:'medium' }}</strong></div> }
            @if (detail()?.arrivedAt) { <div class="kv"><span>Driver Arrived</span><strong>{{ detail().arrivedAt | date:'medium' }}</strong></div> }
            @if (d.ride.startedAt) { <div class="kv"><span>Started</span><strong>{{ d.ride.startedAt | date:'medium' }}</strong></div> }
            @if (d.ride.completedAt) { <div class="kv"><span>Completed</span><strong>{{ d.ride.completedAt | date:'medium' }}</strong></div> }
            @if (d.ride.cancelledAt) { <div class="kv"><span>Cancelled</span><strong>{{ d.ride.cancelledAt | date:'medium' }} ({{ d.ride.cancellationReason || 'No reason' }})</strong></div> }
            @for (h of d.timeline; track $index) {
              <div class="kv"><span>{{ h.from }} → {{ h.to }}</span><strong>{{ h.at | date:'shortTime' }} {{ h.note ? '· ' + h.note : '' }}</strong></div>
            }
          </div>

          <!-- Fare Breakdown -->
          <div class="card">
            <h3>Fare breakdown &amp; payment</h3>
            <div class="kv"><span>Payment method</span><strong>{{ detail()?.paymentMethod || 'Cash' }}</strong></div>
            <div class="kv"><span>Payment status</span><strong>{{ detail()?.paymentStatus || 'Pending' }}</strong></div>
            <div class="kv"><span>Base fare</span><strong>PKR {{ d.fareBreakdown.baseFare | number:'1.0-0' }}</strong></div>
            <div class="kv"><span>Distance fare</span><strong>PKR {{ d.fareBreakdown.distanceFare | number:'1.0-0' }}</strong></div>
            <div class="kv"><span>Seat discount</span><strong>- PKR {{ d.fareBreakdown.seatDiscount | number:'1.0-0' }}</strong></div>
            <div class="kv"><span>Final fare</span><strong>PKR {{ d.fareBreakdown.finalFare | number:'1.0-0' }}</strong></div>
            <div class="kv"><span>Platform fee (5%)</span><strong>PKR {{ d.fareBreakdown.platformFee | number:'1.0-2' }}</strong></div>
            @for (p of d.payments; track p.id) {
              <div class="kv"><span>Payment ({{ p.method }})</span><strong>{{ p.status }}</strong></div>
            }
          </div>

          <!-- Driver & Passengers -->
          <div class="card">
            <h3>Driver &amp; passenger</h3>
            @if (d.driver) {
              <div class="kv">
                <span>Driver</span>
                <a [routerLink]="['/app/admin/drivers', d.driver.id]" class="link">{{ d.driver.name }} ({{ d.driver.phone }})</a>
              </div>
              @if (detail()?.driver) {
                <div class="kv"><span>Driver rating / status</span><strong>★ {{ detail().driver.rating | number:'1.1-1' }} · {{ detail().driver.isOnline ? 'Online' : 'Offline' }}</strong></div>
              }
            }
            @for (p of d.passengers; track p.id) {
              <div class="kv">
                <span>Passenger</span>
                <a [routerLink]="['/app/admin/passengers', p.id]" class="link">{{ p.name }} ({{ p.phone }})</a>
              </div>
            }
            <div class="kv">
              <span>Passenger GPS sharing</span>
              <strong>{{ detail()?.passenger?.locationSharingEnabled ? 'Enabled (Authorized)' : 'Disabled / Not shared' }}</strong>
            </div>
            @if (detail()?.coPassengers?.length) {
              <h4 style="margin:12px 0 6px">Co-Passengers on Same Driver Trip ({{ detail().coPassengers.length }})</h4>
              @for (cp of detail().coPassengers; track cp.rideId) {
                <div class="kv">
                  <a [routerLink]="['/app/admin/rides', cp.rideId]" (click)="switchRide(cp.rideId)" class="link">{{ cp.passengerName }} ({{ cp.pnrCode }})</a>
                  <strong>{{ cp.status }} · {{ cp.pickupAddress }} → {{ cp.dropoffAddress }}</strong>
                </div>
              }
            }
            <h4 style="margin:12px 0 6px">Linked SOS</h4>
            @if (d.linkedSos.length === 0) { <p class="muted">None</p> }
            @for (s of d.linkedSos; track s.id) {
              <div class="kv"><span>{{ s.userName }}</span><strong>{{ s.status }}</strong></div>
            }
          </div>

          <!-- Match Debug -->
          <div class="card">
            <h3>Match debug</h3>
            <div class="kv"><span>Request ID</span><strong>{{ d.matchDebug.rideRequestId || 'Direct dispatch' }}</strong></div>
            <div class="kv"><span>Candidate matches</span><strong>{{ d.matchDebug.candidateMatchesCount }}</strong></div>
            @for (m of d.matchDebug.matches; track m.id) {
              <div class="kv"><span>Driver {{ m.driverId.slice(0,8) }}</span><strong>Score {{ m.matchScore }} · {{ m.status }}</strong></div>
            }
          </div>
        </div>

        <!-- Ratings & Internal Notes -->
        <div class="card">
          <h3>Internal notes</h3>
          @if (canWrite()) {
            <div class="note-row">
              <input type="text" [(ngModel)]="newNote" placeholder="Add admin note on this ride..." class="inp" />
              <button type="button" class="btn green" (click)="addNote()">Add note</button>
            </div>
          }
          @if (d.notes.length === 0) { <p class="muted">No notes yet.</p> }
          @for (n of d.notes; track n.id) {
            <div class="kv"><span>{{ n.authorName }}: {{ n.content }}</span><strong>{{ n.createdAt | date:'short' }}</strong></div>
          }
        </div>
      }

      <app-rs-reason-dialog
        [open]="dialogOpen()"
        [title]="dialogMode() === 'cancel' ? 'Cancel ride' : 'Flag ride as disputed'"
        [confirmLabel]="dialogMode() === 'cancel' ? 'Cancel ride' : 'Flag disputed'"
        [danger]="true"
        (confirmed)="onDialogConfirm($event)"
        (cancelled)="dialogOpen.set(false)"
      ></app-rs-reason-dialog>
    </div>
  `,
  styles: [`
    .rd-page { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    .top-nav-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .back-pill { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; background: #fff; border: 1px solid rgba(15,23,42,0.1); color: #0f172a; text-decoration: none; font-size: 0.85rem; font-weight: 600; width: fit-content; }
    .hero { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 18px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: flex-start; }
    .top-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .top-row h1 { margin: 0; font-size: 1.15rem; }
    .sub { margin: 4px 0 0; font-size: 0.82rem; color: #64748b; }
    .pill { padding: 4px 10px; border-radius: 999px; background: #ecfdf3; color: #067647; font-weight: 700; font-size: 0.76rem; white-space: nowrap; }
    .pill.pnr { background: #eff6ff; color: #1d4ed8; }
    .pill.live-dot { background: #fef2f2; color: #dc2626; }
    .pill.hist { background: #f1f5f9; color: #475569; }
    .stale-warn { color: #d97706; font-weight: 600; }
    .map-card { padding: 14px 16px; }
    .map-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
    .map-legend { display: flex; gap: 12px; font-size: 0.78rem; color: #475569; flex-wrap: wrap; }
    .leg { display: inline-flex; align-items: center; gap: 5px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
    .dot.drv { background: #0284c7; }
    .dot.pk { background: #16a34a; }
    .dot.dp { background: #dc2626; }
    .dot.pax { background: #7c3aed; }
    .map-wrap { height: 340px; border-radius: 12px; overflow: hidden; border: 1px solid rgba(15,23,42,0.08); }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn { min-height: 40px; padding: 0 16px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.84rem; cursor: pointer; white-space: nowrap; }
    .btn.green { background: #12b76a; color: #fff; }
    .btn.red { background: #dc2626; color: #fff; }
    .btn.amber { background: #f59e0b; color: #fff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 16px; }
    .card h3 { margin: 0 0 10px; font-size: 0.96rem; }
    .kv { display: flex; justify-content: space-between; gap: 8px; padding: 6px 0; border-bottom: 1px solid rgba(15,23,42,0.05); font-size: 0.84rem; }
    .kv span { color: #64748b; }
    .link { color: #12b76a; font-weight: 600; text-decoration: none; }
    .note-row { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
    .inp { flex: 1; min-width: 200px; min-height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.14); }
    .toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.85rem; }
    .muted { color: #64748b; font-size: 0.84rem; }
    .skel { height: 220px; border-radius: 16px; background: #e2e8f0; }
    .err { padding: 14px; border-radius: 12px; background: #fef2f2; color: #991b1b; }
  `]
})
export class AdminRideDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private api = `${environment.apiUrl}/admin/rides`;
  private subs = new Subscription();

  rideId = '';
  loading = signal(true);
  error = signal<string | null>(null);
  data = signal<any>(null);
  detail = signal<any>(null);
  liveStatus = signal<string | null>(null);
  driverLiveLat = signal<number | null>(null);
  driverLiveLng = signal<number | null>(null);
  driverLastGpsAt = signal<string | null>(null);
  passengerLiveLat = signal<number | null>(null);
  passengerLiveLng = signal<number | null>(null);
  msg = signal('');
  newNote = '';
  dialogOpen = signal(false);
  dialogMode = signal<'cancel' | 'dispute'>('cancel');

  canWrite = computed(() => (this.auth.currentUser() as any)?.adminLevel !== 'SupportAgent');

  isLiveEligible = computed(() => {
    const st = (this.liveStatus() || this.data()?.ride?.status || '').toLowerCase();
    return ['matched', 'confirmed', 'driverarriving', 'driverarrived', 'inprogress'].includes(st);
  });

  isGpsStale = computed(() => {
    const at = this.driverLastGpsAt();
    if (!at) return false;
    return (Date.now() - new Date(at).getTime()) > 2 * 60 * 1000;
  });

  mapCenter = computed(() => {
    const dLat = this.driverLiveLat();
    const dLng = this.driverLiveLng();
    if (this.isLiveEligible() && dLat && dLng) return { lat: dLat, lng: dLng };
    const r = this.detail()?.route;
    if (r?.originLat && r?.originLng) return { lat: r.originLat, lng: r.originLng };
    return { lat: 33.6844, lng: 73.0479 };
  });

  mapMarkers = computed<UnifiedMapMarker[]>(() => {
    const markers: UnifiedMapMarker[] = [];
    const det = this.detail();
    const r = det?.route;
    if (r?.originLat && r?.originLng) {
      markers.push({ id: 'pickup', lat: r.originLat, lng: r.originLng, label: `Pickup: ${r.origin || 'Origin'}`, type: 'pickup' });
    }
    if (r?.destLat && r?.destLng) {
      markers.push({ id: 'dropoff', lat: r.destLat, lng: r.destLng, label: `Dropoff: ${r.destination || 'Destination'}`, type: 'dropoff' });
    }
    if (this.isLiveEligible() && this.driverLiveLat() && this.driverLiveLng()) {
      markers.push({
        id: 'driver-live',
        lat: this.driverLiveLat()!,
        lng: this.driverLiveLng()!,
        label: `Driver: ${det?.driver?.name || 'Driver'} (Live)`,
        type: 'driver'
      });
    }
    if (this.isLiveEligible() && det?.passenger?.locationSharingEnabled && this.passengerLiveLat() && this.passengerLiveLng()) {
      markers.push({
        id: 'pax-live',
        lat: this.passengerLiveLat()!,
        lng: this.passengerLiveLng()!,
        label: `Passenger: ${det?.passenger?.name || 'Passenger'} (Live)`,
        type: 'passenger'
      });
    }
    if (det?.stops) {
      try {
        const stops = typeof det.stops === 'string' ? JSON.parse(det.stops) : det.stops;
        if (Array.isArray(stops)) {
          stops.forEach((s: any, idx: number) => {
            if (s?.lat && s?.lng) {
              markers.push({ id: `stop-${idx}`, lat: +s.lat, lng: +s.lng, label: `Stop ${idx + 1}: ${s.name || 'Stop'}`, type: 'stop' });
            }
          });
        }
      } catch {}
    }
    if (Array.isArray(det?.coPassengers)) {
      det.coPassengers.forEach((cp: any, idx: number) => {
        if (cp.pickupLat && cp.pickupLng) {
          markers.push({ id: `cp-pk-${idx}`, lat: cp.pickupLat, lng: cp.pickupLng, label: `Co-Rider ${cp.passengerName} Pickup`, type: 'stop' });
        }
      });
    }
    return markers;
  });

  mapPolylines = computed<UnifiedMapPolyline[]>(() => {
    const polys: UnifiedMapPolyline[] = [];
    const r = this.detail()?.route;
    if (!r) return polys;
    if (r.driverTripOriginLat && r.driverTripOriginLng && r.driverTripDestLat && r.driverTripDestLng) {
      polys.push({
        id: 'driver-trip-corridor',
        points: [
          { lat: r.driverTripOriginLat, lng: r.driverTripOriginLng },
          { lat: r.driverTripDestLat, lng: r.driverTripDestLng }
        ],
        color: '#94a3b8',
        weight: 4,
        dashed: true
      });
    }
    let pts: { lat: number; lng: number }[] = [];
    if (r.polyline) {
      try {
        const parsed = typeof r.polyline === 'string' ? JSON.parse(r.polyline) : r.polyline;
        if (Array.isArray(parsed)) {
          pts = parsed.map((p: any) => ({ lat: +(p.lat ?? p[0]), lng: +(p.lng ?? p[1]) })).filter((p: any) => p.lat && p.lng);
        }
      } catch {}
    }
    if (pts.length < 2 && r.originLat && r.originLng && r.destLat && r.destLng) {
      pts = [{ lat: r.originLat, lng: r.originLng }, { lat: r.destLat, lng: r.destLng }];
    }
    if (pts.length >= 2) {
      polys.push({ id: 'passenger-segment', points: pts, color: '#0284c7', weight: 5 });
    }
    return polys;
  });

  ngOnInit(): void {
    this.subs.add(this.route.paramMap.subscribe((params) => {
      const id = params.get('id') || '';
      if (id && id !== this.rideId) {
        this.rideId = id;
        this.load();
      }
    }));
    this.setupSignalR();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  switchRide(id: string): void {
    this.rideId = id;
    this.load();
  }

  private setupSignalR(): void {
    this.signalR.connect().catch(() => {});
    this.subs.add(this.signalR.driverLocationStreamed$.subscribe((loc: any) => {
      const driverId = this.detail()?.driver?.id;
      const matchesRide = loc?.rideId && String(loc.rideId).toLowerCase() === this.rideId.toLowerCase();
      const matchesDriver = driverId && loc?.driverId && String(loc.driverId).toLowerCase() === String(driverId).toLowerCase();
      if ((matchesRide || matchesDriver) && loc?.lat && loc?.lng) {
        this.driverLiveLat.set(+loc.lat);
        this.driverLiveLng.set(+loc.lng);
        this.driverLastGpsAt.set(loc.at || new Date().toISOString());
      }
    }));
    this.subs.add(this.signalR.passengerLocationUpdated$.subscribe((loc: any) => {
      if (loc?.rideId && String(loc.rideId).toLowerCase() === this.rideId.toLowerCase() && loc?.lat && loc?.lng) {
        this.passengerLiveLat.set(+loc.lat);
        this.passengerLiveLng.set(+loc.lng);
      }
    }));
    this.subs.add(this.signalR.rideStatusChanged$.subscribe((ev: any) => {
      const id = ev?.rideId || ev?.RideId || ev?.bookingId;
      if (id && String(id).toLowerCase() === this.rideId.toLowerCase()) {
        if (ev.status || ev.Status) this.liveStatus.set(ev.status || ev.Status);
        this.load(false);
      }
    }));
    this.subs.add(this.signalR.rideCompleted$.subscribe((ev: any) => {
      if (ev?.rideId && String(ev.rideId).toLowerCase() === this.rideId.toLowerCase()) {
        this.liveStatus.set('Completed');
        this.load(false);
      }
    }));
    this.subs.add(this.signalR.rideCancelled$.subscribe((ev: any) => {
      if (ev?.rideId && String(ev.rideId).toLowerCase() === this.rideId.toLowerCase()) {
        this.liveStatus.set('Cancelled');
        this.load(false);
      }
    }));
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    forkJoin({
      full: this.http.get<any>(`${this.api}/${this.rideId}/full`),
      det: this.http.get<any>(`${this.api}/${this.rideId}`).pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ full, det }) => {
        this.data.set(full?.data || null);
        const d = det?.data || null;
        this.detail.set(d);
        this.liveStatus.set(d?.status || full?.data?.ride?.status || null);
        this.driverLiveLat.set(d?.driver?.currentLat ?? null);
        this.driverLiveLng.set(d?.driver?.currentLng ?? null);
        this.driverLastGpsAt.set(d?.driver?.lastLocationAt ?? null);
        this.passengerLiveLat.set(d?.passenger?.currentLat ?? null);
        this.passengerLiveLng.set(d?.passenger?.currentLng ?? null);
        this.loading.set(false);
      },
      error: (e) => { this.error.set(e?.error?.message || 'Failed to load ride.'); this.loading.set(false); }
    });
  }

  openCancel(): void { this.dialogMode.set('cancel'); this.dialogOpen.set(true); }
  openDispute(): void { this.dialogMode.set('dispute'); this.dialogOpen.set(true); }

  onDialogConfirm(res: ReasonDialogResult): void {
    this.dialogOpen.set(false);
    if (this.dialogMode() === 'cancel') {
      this.http.post<any>(`${this.api}/${this.rideId}/cancel`, { reason: res.reason }).subscribe({
        next: () => { this.showMsg('Ride cancelled.'); this.load(); }
      });
    } else {
      this.http.post<any>(`${this.api}/${this.rideId}/flag-dispute`, { reason: res.reason }).subscribe({
        next: () => { this.showMsg('Ride flagged as disputed.'); this.load(); }
      });
    }
  }

  addNote(): void {
    if (!this.newNote.trim()) return;
    this.http.post<any>(`${this.api}/${this.rideId}/notes`, { content: this.newNote }).subscribe({
      next: () => { this.newNote = ''; this.showMsg('Note added.'); this.load(); }
    });
  }

  private showMsg(m: string): void { this.msg.set(m); setTimeout(() => this.msg.set(''), 4000); }
}
