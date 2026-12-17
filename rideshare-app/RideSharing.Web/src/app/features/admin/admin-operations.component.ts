import { Component, OnInit, AfterViewInit, OnDestroy, inject, signal, ElementRef, ViewChild, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import {
  UnifiedMapComponent,
  UnifiedMapMarker,
  UnifiedMapPolyline,
  UnifiedMapCircle
} from '../../shared/components/unified-map/unified-map.component';
import { environment } from '../../../environments/environment';

declare const L: any;

interface OperationKpis {
  onlineDrivers: number;
  activeRides: number;
  liveSearches: number;
  todayRevenue: number;
  commissionEarned: number;
  pendingTopUps: number;
  openSos: number;
}

interface EventItem {
  id: string;
  type: string;
  title: string;
  description: string;
  timestamp: Date;
  badgeClass: string;
}

@Component({
  selector: 'app-admin-operations',
  standalone: true,
  imports: [CommonModule, RouterLink, RsIconComponent, UnifiedMapComponent],
  template: `
    <div class="operations-page">
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Real-Time Control</span>
            <span class="section-chip green">Live Fleet Sync</span>
          </div>
          <h1 class="page-title">Live Ride Monitoring</h1>
          <p class="page-sub">Live map of online drivers, active rides, and searches.</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-refresh" (click)="loadOperationsData()" [disabled]="loading()">
            <app-rs-icon name="rotate-cw" [size]="16"></app-rs-icon>
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <!-- 2A. 7 REAL-TIME PLATFORM KPI GLASS CARDS -->
      <div class="kpi-grid">
        <!-- 1. Online Drivers -->
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Online Drivers</span>
            <div class="icon-badge green">
              <app-rs-icon name="user" [size]="18" color="#12b76a"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">{{ kpis().onlineDrivers }}</div>
          <div class="kpi-sub">Broadcasting location</div>
        </div>

        <!-- 2. Active Rides -->
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Active Rides</span>
            <div class="icon-badge blue">
              <app-rs-icon name="car" [size]="18" color="#0284c7"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">{{ kpis().activeRides }}</div>
          <div class="kpi-sub">Confirmed &amp; in-progress</div>
        </div>

        <!-- 3. Live 6 km Searches -->
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Live Searches</span>
            <div class="icon-badge amber">
              <app-rs-icon name="search" [size]="18" color="#d97706"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">{{ kpis().liveSearches }}</div>
          <div class="kpi-sub">Passenger radar active</div>
        </div>

        <!-- 4. Today's Gross Fare -->
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Today's Fare</span>
            <div class="icon-badge teal">
              <app-rs-icon name="wallet" [size]="18" color="#0d9488"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">PKR {{ kpis().todayRevenue | number:'1.0-0' }}</div>
          <div class="kpi-sub">Completed ride volume</div>
        </div>

        <!-- 5. 5% Platform Commission -->
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">5% Fee</span>
            <div class="icon-badge purple">
              <app-rs-icon name="percent" [size]="18" color="#7c3aed"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">PKR {{ kpis().commissionEarned | number:'1.0-0' }}</div>
          <div class="kpi-sub">Platform revenue</div>
        </div>

        <!-- 6. Pending Top-Ups (Clickable) -->
        <a routerLink="/app/admin/wallets" class="kpi-card clickable-kpi" [class.has-pending]="kpis().pendingTopUps > 0">
          <div class="kpi-top">
            <span class="kpi-label">Top-Ups</span>
            <div class="icon-badge amber">
              <app-rs-icon name="clock" [size]="18" color="#d97706"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val">{{ kpis().pendingTopUps }}</div>
          <div class="kpi-sub link-sub">View approval queue →</div>
        </a>

        <!-- 7. Open SOS Alerts (Clickable) -->
        <a routerLink="/app/admin/sos" class="kpi-card clickable-kpi" [class.has-sos]="kpis().openSos > 0">
          <div class="kpi-top">
            <span class="kpi-label">Open SOS</span>
            <div class="icon-badge red">
              <app-rs-icon name="shield" [size]="18" color="#dc2626"></app-rs-icon>
            </div>
          </div>
          <div class="kpi-val" [class.has-danger]="kpis().openSos > 0">{{ kpis().openSos }}</div>
          <div class="kpi-sub link-sub">{{ kpis().openSos > 0 ? 'Urgent attention →' : 'All clear' }}</div>
        </a>
      </div>

      <!-- 2B. LIVE MULTI-LAYER OPERATIONS MAP -->
      <div class="map-card">
        <app-unified-map
          #unifiedMap
          class="leaflet-map-host"
          [center]="mapCenter()"
          [zoom]="selectedDriverId() ? 13 : 12"
          [markers]="unifiedMarkers()"
          [polylines]="unifiedPolylines()"
          [circles]="unifiedCircles()"
          [showProviderBadge]="true"
          (markerClick)="onMapMarkerClick($event)"
        ></app-unified-map>
        <div class="map-toolbar">
          <div class="map-legend">
            <span class="legend-item"><span class="legend-dot green"></span> Online driver &amp; corridor</span>
            <span class="legend-item"><span class="legend-dot blue"></span> Live passenger GPS (shared)</span>
            @if (selectedDriverId()) {
              <button type="button" class="btn-clear-drv" (click)="selectDriver(null)">Show all drivers</button>
            }
          </div>
          <div class="map-status">
            <span class="live-pulse"></span>
            <span>Live GPS stream active</span>
          </div>
        </div>
      </div>

      <!-- 2B2. DRIVER-TO-PASSENGER ASSIGNMENTS -->
      <div class="ticker-card">
        <div class="ticker-header">
          <div class="ticker-title">
            <app-rs-icon name="users" [size]="18" color="#0284c7"></app-rs-icon>
            <h2>Active Drivers ({{ driverAssignments().length }})</h2>
          </div>
          @if (monitoringStats(); as ms) {
            <span class="ticker-meta">
              Trips: {{ ms.ongoingDriverTrips }} · Assigned Pax: {{ ms.assignedPassengers }} · Completed: {{ ms.completedRides }} · Cancelled: {{ ms.cancelledRides }} · Pending Req: {{ ms.pendingRequests }}
            </span>
          }
        </div>
        <div class="drv-assign-grid">
          @for (drv of driverAssignments(); track drv.driverId) {
            <div class="drv-card" [class.selected]="selectedDriverId() === drv.driverId">
              <div class="drv-head">
                <div>
                  <strong>{{ drv.driverName }}</strong>
                  <div class="drv-sub">{{ drv.vehicle }} · <code>{{ drv.registrationNumber }}</code> · {{ drv.isOnline ? 'Online' : 'Offline' }}</div>
                  <div class="drv-sub">Route: {{ drv.routeLabel }} · Seats: {{ drv.bookedSeats }}/{{ drv.totalSeats }} filled</div>
                </div>
                <div class="drv-actions">
                  <button type="button" class="btn-mini" (click)="selectDriver(drv.driverId)">
                    {{ selectedDriverId() === drv.driverId ? 'Focused' : 'Focus Map' }}
                  </button>
                  <a [routerLink]="['/app/admin/drivers', drv.driverId]" class="btn-mini link">Driver</a>
                </div>
              </div>
              @if (drv.passengers?.length) {
                <div class="pax-list">
                  @for (p of drv.passengers; track p.rideId) {
                    <div class="pax-row">
                      <div class="pax-info">
                        <strong>{{ p.passengerName }}</strong> <span class="pnr-tag">{{ p.pnrCode }}</span>
                        <span class="pax-status" [attr.data-st]="p.status">{{ p.status }}</span>
                        <div class="pax-route">{{ p.pickupAddress }} → {{ p.dropoffAddress }} · {{ p.seatsBooked }} seat(s) · PKR {{ p.fare }} ({{ p.paymentStatus }})</div>
                      </div>
                      <a [routerLink]="['/app/admin/rides', p.rideId]" class="btn-mini link">Inspect Ride →</a>
                    </div>
                  }
                </div>
              } @else {
                <div class="drv-sub" style="margin-top:8px;">No passengers assigned.</div>
              }
            </div>
          } @empty {
            <div class="empty-feed">
              <span>No online drivers right now.</span>
            </div>
          }
        </div>
      </div>

      <!-- 2C. REAL-TIME PLATFORM ACTIVITY FEED -->
      <div class="ticker-card">
        <div class="ticker-header">
          <div class="ticker-title">
            <app-rs-icon name="activity" [size]="18" color="#12b76a"></app-rs-icon>
            <h2>Platform Activity Feed</h2>
          </div>
          <span class="ticker-meta">Automatic SignalR stream</span>
        </div>

        <div class="ticker-list">
          @for (evt of events(); track evt.id) {
            <div class="ticker-item">
              <span class="evt-badge" [ngClass]="evt.badgeClass">{{ evt.type }}</span>
              <div class="evt-body">
                <span class="evt-title">{{ evt.title }}</span>
                <span class="evt-desc">{{ evt.description }}</span>
              </div>
              <span class="evt-time">{{ evt.timestamp | date:'shortTime' }}</span>
            </div>
          } @empty {
            <div class="empty-feed">
              <app-rs-icon name="activity" [size]="24" color="#94a3b8"></app-rs-icon>
              <span>Waiting for live events...</span>
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .operations-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .page-title {
      font-size: 1.5rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.02em;
    }

    .page-sub {
      color: #64748b;
      font-size: 0.88rem;
      margin: 4px 0 0 0;
    }

    .btn-refresh {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 999px;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.12);
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 0.86rem;
      color: #1e293b;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      white-space: nowrap;
      transition: all 0.15s ease;
    }

    .btn-refresh:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }

    .clickable-kpi {
      text-decoration: none;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .clickable-kpi:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 20px rgba(15, 23, 42, 0.08);
      border-color: #cbd5e1;
    }

    .clickable-kpi.has-pending {
      border-color: #fde68a;
      background: #fffdf5;
    }

    .clickable-kpi.has-sos {
      border-color: #fca5a5;
      background: #fffafa;
    }

    .link-sub {
      color: #12b76a;
      font-weight: 600;
      text-decoration: none;
    }

    .badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 4px 10px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #475569;
      border: 1px solid rgba(15, 23, 42, 0.08);
      letter-spacing: 0.04em;
    }

    .section-chip.green {
      background: #ecfdf3;
      color: #027a48;
      border-color: #a6f4c5;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(155px, 1fr));
      gap: 12px;
      width: 100%;
      box-sizing: border-box;
    }

    .kpi-card {
      padding: 16px;
      background: #ffffff;
      border-radius: 16px;
      border: 1px solid rgba(15, 23, 42, 0.08);
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-sizing: border-box;
      transition: all 0.15s ease;
    }

    .kpi-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .kpi-label {
      font-size: 0.82rem;
      font-weight: 600;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .icon-badge {
      width: 32px;
      height: 32px;
      min-width: 32px;
      min-height: 32px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .icon-badge.green { background: #ecfdf3; color: #12b76a; }
    .icon-badge.blue { background: #eff6ff; color: #0284c7; }
    .icon-badge.amber { background: #fffbeb; color: #d97706; }
    .icon-badge.teal { background: #f0fdfa; color: #0d9488; }
    .icon-badge.purple { background: #faf5ff; color: #7c3aed; }
    .icon-badge.red { background: #fef2f2; color: #dc2626; }

    .kpi-val {
      font-size: 24px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.2;
      margin: 2px 0;
    }

    .kpi-val.has-danger {
      color: #dc2626;
    }

    .kpi-sub {
      font-size: 0.75rem;
      color: #94a3b8;
      line-height: 1.3;
    }

    /* Map Card */
    .map-card {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      width: 100%;
    }

    .leaflet-map-host {
      width: 100%;
      height: 480px;
      background: #f1f5f9;
    }

    @media (max-width: 640px) {
      .leaflet-map-host {
        height: 360px;
        min-height: 360px;
      }
    }

    .map-toolbar {
      padding: 12px 16px;
      background: #ffffff;
      border-top: 1px solid rgba(15, 23, 42, 0.08);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
    }

    .map-legend {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: #f8fafc;
      border: 1px solid rgba(15, 23, 42, 0.06);
      font-size: 0.78rem;
      color: #475569;
      font-weight: 600;
      white-space: nowrap;
    }

    .legend-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }

    .legend-dot.green { background: #12b76a; }
    .legend-dot.blue { background: #0284c7; }

    .legend-ring.emerald {
      border: 2px dashed #12b76a;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      display: inline-block;
    }

    .map-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 999px;
      background: #ecfdf3;
      border: 1px solid #a6f4c5;
      font-size: 0.78rem;
      font-weight: 600;
      color: #027a48;
      white-space: nowrap;
    }

    .live-pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.25);
    }

    /* Ticker */
    .ticker-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 20px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    }

    .ticker-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
      padding-bottom: 12px;
      border-bottom: 1px solid #f1f5f9;
    }

    .ticker-title {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .ticker-title h2 {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      color: #0f172a;
    }

    .ticker-meta {
      font-size: 0.78rem;
      color: #94a3b8;
    }

    .ticker-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 280px;
      overflow-y: auto;
    }

    .ticker-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      background: #f8fafc;
      border-radius: 12px;
      font-size: 0.85rem;
    }

    .evt-badge {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 3px 8px;
      border-radius: 6px;
      white-space: nowrap;
    }

    .evt-badge.badge-green { background: #ecfdf3; color: #027a48; }
    .evt-badge.badge-blue { background: #eff8ff; color: #175cd3; }
    .evt-badge.badge-amber { background: #fef7ec; color: #b54708; }
    .evt-badge.badge-red { background: #fef3f2; color: #b42318; }

    .evt-body {
      flex: 1;
      display: flex;
      flex-direction: column;
    }

    .evt-title {
      font-weight: 600;
      color: #1e293b;
    }

    .evt-desc {
      font-size: 0.78rem;
      color: #64748b;
    }

    .evt-time {
      font-size: 0.75rem;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }

    .empty-feed {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 30px;
      color: #94a3b8;
      font-size: 0.88rem;
    }
    .drv-assign-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; margin-top: 12px; }
    .drv-card { border: 1px solid rgba(15,23,42,0.09); border-radius: 14px; padding: 12px 14px; background: #f8fafc; }
    .drv-card.selected { border-color: #0284c7; background: #f0f9ff; }
    .drv-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .drv-sub { font-size: 0.78rem; color: #64748b; margin-top: 2px; }
    .drv-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .btn-mini { padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.14); background: #fff; font-size: 0.76rem; font-weight: 600; cursor: pointer; text-decoration: none; color: #0f172a; white-space: nowrap; }
    .btn-mini.link { color: #0284c7; border-color: #bae6fd; }
    .btn-clear-drv { padding: 3px 10px; border-radius: 999px; border: 1px solid #0284c7; background: #e0f2fe; color: #0369a1; font-size: 0.76rem; font-weight: 600; cursor: pointer; }
    .pax-list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(15,23,42,0.08); }
    .pax-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #fff; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(15,23,42,0.06); }
    .pax-info { font-size: 0.8rem; }
    .pax-route { font-size: 0.74rem; color: #64748b; margin-top: 2px; }
    .pnr-tag { font-size: 0.7rem; background: #eff6ff; color: #1d4ed8; padding: 1px 6px; border-radius: 4px; font-weight: 700; margin-left: 4px; white-space: nowrap; display: inline-block; }
    .pax-status { font-size: 0.7rem; background: #ecfdf3; color: #067647; padding: 1px 6px; border-radius: 4px; font-weight: 700; margin-left: 4px; }
  `]
})
export class AdminOperationsComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('unifiedMap', { static: false }) unifiedMap?: UnifiedMapComponent;

  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  unifiedMarkers = signal<UnifiedMapMarker[]>([]);
  unifiedPolylines = signal<UnifiedMapPolyline[]>([]);
  unifiedCircles = signal<UnifiedMapCircle[]>([]);
  driverAssignments = signal<any[]>([]);
  monitoringStats = signal<any>(null);
  selectedDriverId = signal<string | null>(null);
  mapCenter = signal<{ lat: number; lng: number }>({ lat: 33.6844, lng: 73.0479 });
  private livePassengerLocations = new Map<string, { lat: number; lng: number; rideId: string }>();
  private onlineDriversList: any[] = [];
  private activeRidesList: any[] = [];

  loading = signal(false);
  kpis = signal<OperationKpis>({
    onlineDrivers: 0,
    activeRides: 0,
    liveSearches: 1,
    todayRevenue: 0,
    commissionEarned: 0,
    pendingTopUps: 0,
    openSos: 0
  });

  events = signal<EventItem[]>([]);

  private map: any = null;
  private driverMarkers: Map<string, any> = new Map();
  private passengerMarkers: Map<string, any> = new Map();
  private ridePolylines: any[] = [];
  private searchCircles: any[] = [];
  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  ngOnInit(): void {
    this.setupSignalRListeners();
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.initMap();
      this.loadOperationsData();
    }, 200);
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    this.unifiedMap?.invalidateSize();
  }

  private initMap(): void {
    this.syncUnifiedFleetMap();
  }

  selectDriver(driverId: string | null): void {
    this.selectedDriverId.set(driverId);
    if (driverId) {
      const drv = this.driverAssignments().find(d => d.driverId === driverId) || this.onlineDriversList.find(d => d.driverId === driverId);
      const lat = drv?.driverLat ?? drv?.lat;
      const lng = drv?.driverLng ?? drv?.lng;
      if (lat && lng) this.mapCenter.set({ lat: Number(lat), lng: Number(lng) });
    } else {
      this.mapCenter.set({ lat: 33.6844, lng: 73.0479 });
    }
    this.syncUnifiedFleetMap();
  }

  onMapMarkerClick(marker: any): void {
    if (marker?.type === 'driver' && marker?.id) {
      this.selectDriver(String(marker.id));
    }
  }

  private syncUnifiedFleetMap(): void {
    const selDrv = this.selectedDriverId();
    const markers: UnifiedMapMarker[] = (this.onlineDriversList || []).map((d) => {
      const lat = d.lat || 33.6625;
      const lng = d.lng || 73.0844;
      const filled = d.occupiedSeats != null ? d.occupiedSeats : 0;
      const total = d.totalSeats || 4;
      return {
        id: d.driverId,
        lat,
        lng,
        type: 'driver' as const,
        heading: d.heading || 0,
        label: `${d.driverName} (${filled}/${total} seats)`,
        popupHtml: `<div style="font-size:12px;"><strong>${d.driverName}</strong><br/>${d.vehicle || ''} · ${d.plate || ''}<br/>Via: ${d.selectedViaRoute || d.selectedViaRouteLabel || d.corridor || 'Islamabad Expressway'}<br/>Seats: ${filled}/${total}</div>`
      };
    });

    const polylines: UnifiedMapPolyline[] = [];
    for (const d of this.onlineDriversList || []) {
      if (selDrv && d.driverId !== selDrv) continue;
      let pts: { lat: number; lng: number }[] = [];
      if (Array.isArray(d.routePolyline) && d.routePolyline.length >= 2) {
        pts = d.routePolyline
          .map((p: any) => Array.isArray(p) ? { lat: Number(p[0]), lng: Number(p[1]) } : { lat: Number(p?.lat ?? p?.latitude), lng: Number(p?.lng ?? p?.longitude) })
          .filter((p: any) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0 && p.lng !== 0);
      } else if (typeof d.routePolyline === 'string' && d.routePolyline.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(d.routePolyline);
          if (Array.isArray(parsed)) {
            pts = parsed
              .map((p: any) => Array.isArray(p) ? { lat: Number(p[0]), lng: Number(p[1]) } : { lat: Number(p?.lat ?? p?.latitude), lng: Number(p?.lng ?? p?.longitude) })
              .filter((p: any) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0 && p.lng !== 0);
          }
        } catch {}
      }
      if (pts.length < 2 && d.lat && d.lng && d.destLat && d.destLng) {
        pts = [
          { lat: Number(d.lat), lng: Number(d.lng) },
          { lat: Number(d.destLat), lng: Number(d.destLng) }
        ];
      }
      if (pts.length >= 2) {
        polylines.push({
          id: `driver-corridor-${d.driverId}`,
          points: pts,
          variant: 'active'
        });
      }
    }

    // Highlight passenger segments for selected driver (or all active rides)
    for (const r of this.activeRidesList || []) {
      if (selDrv && r.driverId !== selDrv) continue;
      if (r.pickupLat && r.pickupLng && r.dropoffLat && r.dropoffLng) {
        polylines.push({
          id: `ride-seg-${r.id}`,
          points: [
            { lat: Number(r.pickupLat), lng: Number(r.pickupLng) },
            { lat: Number(r.dropoffLat), lng: Number(r.dropoffLng) }
          ],
          color: selDrv ? '#0284c7' : '#12b76a',
          weight: selDrv ? 5 : 3
        });
        if (selDrv) {
          markers.push({ id: `pk-${r.id}`, lat: Number(r.pickupLat), lng: Number(r.pickupLng), type: 'pickup', label: `${r.passengerName} Pickup` });
          markers.push({ id: `dp-${r.id}`, lat: Number(r.dropoffLat), lng: Number(r.dropoffLng), type: 'dropoff', label: `${r.passengerName} Dropoff` });
        }
      }
      if (r.passengerLocationSharingEnabled && r.passengerCurrentLat && r.passengerCurrentLng) {
        markers.push({
          id: `pax-gps-${r.id}`,
          lat: Number(r.passengerCurrentLat),
          lng: Number(r.passengerCurrentLng),
          type: 'passenger',
          label: `${r.passengerName} (Live GPS)`
        });
      }
    }

    this.livePassengerLocations.forEach((loc, pid) => {
      if (!markers.some(m => m.id === `pax-gps-${loc.rideId}`)) {
        markers.push({
          id: `pax-live-${pid}`,
          lat: loc.lat,
          lng: loc.lng,
          type: 'passenger',
          label: 'Passenger Live GPS'
        });
      }
    });

    this.unifiedMarkers.set(markers);
    this.unifiedPolylines.set(polylines);
    this.unifiedCircles.set([]);
  }

  loadOperationsData(): void {
    this.loading.set(true);
    forkJoin({
      overview: this.http.get<any>(`${this.api}/overview`),
      monitoring: this.http.get<any>(`${this.api}/live-monitoring`).pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ overview, monitoring }) => {
        this.loading.set(false);
        const data = overview?.data || {};
        const k = data.kpis || {};
        const gross = k.todayGrossFare ?? k.todayRevenue ?? 0;
        this.kpis.set({
          onlineDrivers: k.onlineDrivers ?? data.onlineDriversCount ?? 0,
          activeRides: k.activeRides ?? data.activeRidesCount ?? 0,
          liveSearches: k.liveSearches ?? data.liveSearchesCount ?? 0,
          todayRevenue: gross,
          commissionEarned: k.commissionEarned ?? Math.round(gross * 0.05),
          pendingTopUps: k.pendingTopUps ?? 0,
          openSos: k.openSosAlerts ?? k.openSos ?? 0
        });

        if (monitoring?.data) {
          this.driverAssignments.set(monitoring.data.driverAssignments || []);
          this.monitoringStats.set(monitoring.data.stats || null);
        }

        this.renderDriversOnMap(data.onlineDrivers || []);
        this.renderActiveRidesOnMap(data.activeRides || []);
        this.renderSimulatedSearchRadar();
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  private renderDriversOnMap(drivers: any[]): void {
    this.onlineDriversList = drivers || [];
    this.syncUnifiedFleetMap();
  }

  private renderActiveRidesOnMap(rides: any[]): void {
    this.activeRidesList = rides || [];
    this.syncUnifiedFleetMap();
  }

  private renderSimulatedSearchRadar(): void {
    this.syncUnifiedFleetMap();
  }

  private setupSignalRListeners(): void {
    // 1. Driver Location Stream
    this.subs.push(
      this.signalR.driverLocationStreamed$.subscribe((stream: any) => {
        if (!stream) return;
        const idx = this.onlineDriversList.findIndex((d) => d.driverId === stream.driverId);
        if (idx >= 0) {
          this.onlineDriversList[idx] = { ...this.onlineDriversList[idx], lat: stream.lat, lng: stream.lng };
          this.syncUnifiedFleetMap();
        }
      })
    );

    // 2. Ride status changes
    this.subs.push(
      this.signalR.rideStatusChanged$.subscribe((status: any) => {
        if (!status) return;
        const desc = `Ride ${status.rideId?.substring(0, 8)} status updated to ${status.status}`;
        this.addEvent({
          id: Math.random().toString(),
          type: status.status,
          title: 'Ride status changed',
          description: desc,
          timestamp: new Date(),
          badgeClass: status.status === 'Completed' ? 'badge-green' : (status.status === 'Cancelled' ? 'badge-red' : 'badge-blue')
        });
        this.loadOperationsData();
      })
    );

    // 3. Driver Corridor update
    this.subs.push(
      this.signalR.driverCorridorUpdated$.subscribe((corridor: any) => {
        if (!corridor) return;
        const src = corridor.origin || corridor.originAddress || 'Open';
        const dst = corridor.destination || corridor.destinationAddress || 'Area';
        const mode = corridor.routeSource === 'AutoFromRide' ? 'Auto-locked' : (corridor.isCustom ? 'Custom' : 'Optional');
        this.addEvent({
          id: Math.random().toString(),
          type: 'Corridor',
          title: `Driver corridor (${mode})`,
          description: `${src} → ${dst}`,
          timestamp: new Date(),
          badgeClass: 'badge-amber'
        });
        this.loadOperationsData();
      })
    );

    // 4. Seat Availability real-time update (CHANGE 4B)
    this.subs.push(
      this.signalR.seatAvailabilityUpdated$.subscribe((seatData: any) => {
        if (!seatData) return;
        this.addEvent({
          id: Math.random().toString(),
          type: 'Seats',
          title: 'Seat availability updated',
          description: `Driver corridor: ${seatData.genderBreakdown || (seatData.availableSeats + ' seats available')}`,
          timestamp: new Date(),
          badgeClass: 'badge-green'
        });
        this.loadOperationsData();
      })
    );

    // 5. SOS status changes
    this.subs.push(
      this.signalR.sosStatusChanged$.subscribe((sos: any) => {
        if (!sos) return;
        this.addEvent({
          id: Math.random().toString(),
          type: 'SOS',
          title: `SOS alert ${sos.status}`,
          description: sos.notes || 'Emergency response update',
          timestamp: new Date(),
          badgeClass: sos.status === 'Resolved' ? 'badge-green' : 'badge-red'
        });
        this.loadOperationsData();
      })
    );

    // 6. Driver Availability Changed
    this.subs.push(
      this.signalR.driverAvailabilityChanged$.subscribe((data: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Driver',
          title: data?.isAvailable ? 'Driver went online' : 'Driver went offline',
          description: data?.driverName ? `${data.driverName} is now ${data.isAvailable ? 'online with route' : 'offline'}` : 'Driver status updated',
          timestamp: new Date(),
          badgeClass: data?.isAvailable ? 'badge-green' : 'badge-amber'
        });
        this.loadOperationsData();
      })
    );

    // 7. Passenger Request Received
    this.subs.push(
      this.signalR.passengerRequestReceived$.subscribe((req: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Request',
          title: 'Passenger requested seat',
          description: `${req?.passengerName || 'Passenger'} requested ${req?.seats || 1} seat(s) · PKR ${req?.fare || ''}`,
          timestamp: new Date(),
          badgeClass: 'badge-blue'
        });
        this.loadOperationsData();
      })
    );

    // 8. Driver Accepted Ride
    this.subs.push(
      this.signalR.rideOfferAccepted$.subscribe((data: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Accepted',
          title: 'Driver accepted request',
          description: `Ride match confirmed for ${data?.passengerName || 'passenger'}`,
          timestamp: new Date(),
          badgeClass: 'badge-green'
        });
        this.loadOperationsData();
      })
    );

    // 9. Mid-Route Stop Added
    this.subs.push(
      this.signalR.rideStopsUpdated$.subscribe((data: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Stop added',
          title: 'Mid-route stop added',
          description: `Ride ${data?.rideId?.substring(0, 8)}: passenger added a stop`,
          timestamp: new Date(),
          badgeClass: 'badge-amber'
        });
        this.loadOperationsData();
      })
    );

    // 10. Ride Completed & 5% Fee Deducted
    this.subs.push(
      this.signalR.rideCompleted$.subscribe((data: any) => {
        const fare = data?.fare || 0;
        const fee = Math.round(fare * 0.05);
        this.addEvent({
          id: Math.random().toString(),
          type: 'Completed',
          title: 'Ride completed & settled',
          description: `Fare: PKR ${fare} · 5% platform fee PKR ${fee} deducted`,
          timestamp: new Date(),
          badgeClass: 'badge-green'
        });
        this.loadOperationsData();
      })
    );

    // 11. EasyPaisa Top-Up Submitted
    this.subs.push(
      this.signalR.topUpRequested$.subscribe((data: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Top-Up',
          title: 'EasyPaisa top-up submitted',
          description: `${data?.driverName || 'Driver'} submitted top-up PKR ${data?.amount || ''} (TID: ${data?.transactionId || ''})`,
          timestamp: new Date(),
          badgeClass: 'badge-amber'
        });
        this.loadOperationsData();
      })
    );

    // 5. Passenger Location Stream & Cancellation (UnifiedMap)
    this.subs.push(
      this.signalR.passengerLocationUpdated$.subscribe((data: any) => {
        if (!data || !data.lat || !data.lng) return;
        const pid = String(data.passengerId || data.rideId || 'passenger');
        this.livePassengerLocations.set(pid, { lat: Number(data.lat), lng: Number(data.lng), rideId: String(data.rideId || '') });
        this.syncUnifiedFleetMap();
      }),
      this.signalR.passengerLocationStopped$.subscribe((data: any) => {
        const pid = String(data?.passengerId || data?.rideId || '');
        if (pid && this.livePassengerLocations.has(pid)) {
          this.livePassengerLocations.delete(pid);
          this.syncUnifiedFleetMap();
        }
      }),
      this.signalR.rideCancelled$.subscribe((data: any) => {
        this.addEvent({
          id: Math.random().toString(),
          type: 'Cancelled',
          title: 'Ride cancelled',
          description: `Ride ${data?.rideId?.substring(0, 8)} cancelled: ${data?.reason}${data?.customNote ? ' (' + data.customNote + ')' : ''}`,
          timestamp: new Date(),
          badgeClass: 'badge-red'
        });
        this.loadOperationsData();
      })
    );
  }

  private addEvent(evt: EventItem): void {
    this.events.update(list => [evt, ...list.slice(0, 19)]);
  }
}
