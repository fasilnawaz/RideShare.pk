import {
  Component, OnInit, OnDestroy, AfterViewInit, inject, signal,
  ElementRef, ViewChild, NgZone
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { AuthService } from '../../core/services/auth.service';
import { UnifiedGeoService } from '../../core/services/unified-geo.service';

declare const L: any;

/**
 * Maps & GPS — route polyline + live peer location on active ride.
 * When an active ride is selected:
 *  - join SignalR ride group
 *  - auto-start GPS watch and send location to hub
 *  - receive peer location and show purple pin
 */
@Component({
  selector: 'app-gps-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-page">
      <header class="head">
        <div>
          <div class="chips">
            <span class="chip">Maps &amp; GPS</span>
            <span class="chip gold">OpenStreetMap · Leaflet</span>
          </div>
          <h1>Maps &amp; GPS</h1>
          <p class="sub">Route path + live driver/passenger pins during an active ride.</p>
        </div>
        <a routerLink="/app/routes" class="btn ghost">My Routes</a>
      </header>

      <div class="layout">
        <section class="card panel">
          <h2>Location tools</h2>

          <button type="button" class="btn primary full" (click)="useMyLocation()" [disabled]="busy()">
            📍 Use my location
          </button>

          <button type="button" class="btn ghost full" (click)="toggleLiveTrack()" [disabled]="lat()==null && !selectedRideId">
            {{ liveTrack() ? '⏹ Stop live track' : '▶ Live track (distance)' }}
          </button>

          <button type="button" class="btn ghost full" (click)="shareToServer()" [disabled]="lat()==null || busy()">
            Share to server
          </button>

          <div class="plan-box">
            <h3 class="plan-h">Plan route on map</h3>
            <div class="plan-steps">
              <button type="button" class="btn plan" [class.on]="pickMode()==='source'" (click)="setPickMode('source')">
                1 Set source
              </button>
              <button type="button" class="btn plan" [class.on]="pickMode()==='dest'" (click)="setPickMode('dest')">
                2 Set destination
              </button>
            </div>
            @if (srcLat() != null) {
              <p class="plan-line"><span class="dot g"></span> A: {{ routeSource() || 'Source pin' }}</p>
            }
            @if (dstLat() != null) {
              <p class="plan-line"><span class="dot d"></span> B: {{ routeDest() || 'Destination pin' }}</p>
            }
            <label class="lbl">Seats needed
              <input class="inp" type="number" min="1" max="8" [(ngModel)]="planSeats" name="planSeats" />
            </label>
            <label class="lbl">Gender preference
              <select class="inp" [(ngModel)]="planGender" name="planGender">
                <option [ngValue]="0">Any</option>
                <option [ngValue]="3">Women only</option>
              </select>
            </label>
            <button type="button" class="btn primary full" (click)="drawPlannedRoute()" [disabled]="srcLat()==null || dstLat()==null || busy()">
              Draw route on map
            </button>
            <button type="button" class="btn ghost full" (click)="checkMatchesForPlanned()" [disabled]="srcLat()==null || dstLat()==null || busy()">
              Find drivers now (seats + location)
            </button>
            <button type="button" class="btn ghost full" (click)="savePlannedAsRoute()" [disabled]="srcLat()==null || dstLat()==null || busy()">
              Save pins as daily route (optional)
            </button>
            @if (planMsg()) { <p class="ok">{{ planMsg() }}</p> }
            @if (planErr()) { <p class="err">{{ planErr() }}</p> }
            @if (planMatches().length) {
              <div class="plan-matches">
                <strong>{{ planMatches().length }} match(es)</strong>
                @for (m of planMatches(); track trackPlan(m)) {
                  <div class="pm">
                    <div class="pm-info">
                      <strong>{{ m.driverName || m.matchedUserName || m.firstName || 'Driver' }}</strong>
                      <small>{{ m.matchReason || m.sourcePlaceName || m.reasons?.[0] || 'Nearby driver' }}</small>
                    </div>
                    <button type="button" class="btn accept" (click)="acceptPlanMatch(m)" [disabled]="busy()">
                      Accept
                    </button>
                  </div>
                }
              </div>
            }
          </div>

          <label class="lbl">Load my route
            <select class="inp" [(ngModel)]="selectedRouteId" name="rt" (ngModelChange)="loadRouteOnMap()">
              <option value="">Select saved route</option>
              @for (r of routes(); track r.id) {
                <option [value]="r.id">{{ r.sourceAddress }} → {{ r.destinationAddress }}</option>
              }
            </select>
          </label>

          <label class="lbl">Active ride (live peer on map)
            <select class="inp" [(ngModel)]="selectedRideId" name="ride"
              (ngModelChange)="onRideSelect()" (focus)="loadActiveRides()">
              <option value="">Select matched / active ride</option>
              @for (ride of activeRides(); track ride.id) {
                <option [value]="ride.id">{{ rideLabel(ride) }}</option>
              }
            </select>
          </label>

          @if (selectedRideId) {
            <div class="peer-box" [class.on]="peerLat()!=null">
              @if (peerLat()!=null) {
                <strong>🟣 Peer live</strong>
                <span>{{ peerRole() || 'Other user' }} · {{ peerLat() | number:'1.4-5' }}, {{ peerLng() | number:'1.4-5' }}</span>
              } @else {
                <strong>Waiting for peer location…</strong>
                <span>
                  Peer must also open Maps, select this same ride, and keep
                  <b>Live track ON</b> (button should say Stop live track).
                  Ride: {{ selectedRideId | slice:0:8 }}…
                </span>
                @if (!liveTrack()) {
                  <span class="warn-live">Your Live track is OFF — turn it on so peer can see you.</span>
                }
              }
            </div>
          }

          @if (totalKm() != null || peerDistKm() != null || driverToPickupKm() != null) {
            <div class="dist-panel">
              <!-- Always show live peer distance (driver ↔ passenger) -->
              @if (peerDistKm() != null || driverToPickupKm() != null) {
                <div class="dist-label">Live · {{ isPassengerView() ? 'Driver' : 'Passenger' }}</div>
                @if (peerDistKm() != null) {
                  <div class="dist-row peer">
                    <span>Distance to {{ isPassengerView() ? 'driver' : 'passenger' }}</span>
                    <strong>{{ peerDistKm()! | number:'1.1-2' }} km</strong>
                  </div>
                }
                @if (peerEtaMin() != null) {
                  <div class="dist-row eta-hi">
                    <span>{{ isPassengerView() ? 'Driver reaches you in' : 'You reach passenger in' }}</span>
                    <strong>~{{ peerEtaMin() }} min</strong>
                  </div>
                }
                @if (isPassengerView() && driverToPickupKm() != null && !isTripInProgress()) {
                  <div class="dist-row eta-hi">
                    <span>Driver to your pickup</span>
                    <strong>{{ driverToPickupKm()! | number:'1.1-2' }} km · ~{{ driverEtaMin() }} min</strong>
                  </div>
                }
                @if (isDriverView() && driverToPickupKm() != null && !isTripInProgress()) {
                  <div class="dist-row eta-hi">
                    <span>You → passenger pickup</span>
                    <strong>{{ driverToPickupKm()! | number:'1.1-2' }} km · ~{{ driverEtaMin() }} min</strong>
                  </div>
                }
              }

              @if (isTripInProgress() && totalKm() != null) {
                <div class="dist-label" style="margin-top:0.45rem">Trip progress</div>
                <div class="dist-row"><span>Total</span><strong>{{ totalKm()! | number:'1.1-2' }} km</strong></div>
                <div class="dist-row"><span>Covered</span><strong>{{ (coveredKm() ?? 0) | number:'1.1-2' }} km</strong></div>
                <div class="dist-row left"><span>Left</span><strong>{{ (leftKm() ?? totalKm())! | number:'1.1-2' }} km</strong></div>
                @if (etaMin() != null) {
                  <div class="dist-row"><span>ETA to destination</span><strong>~{{ etaMin() }} min</strong></div>
                }
              } @else if (totalKm() != null) {
                <div class="dist-label" style="margin-top:0.45rem">{{ preTripLabel() }}</div>
                <div class="dist-row"><span>Route length</span><strong>{{ totalKm()! | number:'1.1-2' }} km</strong></div>
                @if (toDestKm() != null) {
                  <div class="dist-row left"><span>To destination</span><strong>{{ toDestKm()! | number:'1.1-2' }} km</strong></div>
                }
              }
            </div>
          }

          @if (currentPlaceName()) {
            <div class="cur-place">
              <span class="cp-lbl">📍 DETECTED LOCATION</span>
              <strong class="cp-val">{{ currentPlaceName() }}</strong>
            </div>
          }

          @if (routeSource()) {
            <p class="route-line"><span class="dot g"></span> {{ routeSource() }}</p>
          }
          @if (routeDest()) {
            <p class="route-line"><span class="dot d"></span> {{ routeDest() }}</p>
          }

          @if (msg()) { <p class="ok">{{ msg() }}</p> }
          @if (err()) { <p class="err">{{ err() }}</p> }
        </section>

        <section class="card map-wrap">
          <div class="map-shell" #shell>
            <div #mapEl class="map-root"></div>
          </div>
          <div class="legend">
            <span><i class="dot g"></i> Source</span>
            <span><i class="dot d"></i> Destination</span>
            <span><i class="dot m"></i> Me</span>
            <span><i class="dot peer"></i> Peer</span>
            <span class="line-leg"><i class="line-blue"></i> Route</span>
          </div>
        </section>
      </div>

      <section class="card">
        <h2>Nearby drivers</h2>
        <button type="button" class="btn ghost" (click)="loadNearby()" [disabled]="lat()==null || busy()">
          Refresh nearby
        </button>
        @for (n of nearby(); track n.userId || n.id || $index) {
          <div class="near">
            <strong>{{ n.name || n.userName || 'Driver' }}</strong>
            <span class="muted">{{ n.distanceKm != null ? (n.distanceKm | number:'1.1-1') + ' km' : '' }}</span>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .rs-page { padding: 1rem 1.25rem 2rem; max-width: 1100px; margin: 0 auto; }
    .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
    .chips { display: flex; gap: 0.35rem; flex-wrap: wrap; margin-bottom: 0.35rem; }
    .chip {
      font-size: 0.72rem; font-weight: 800; padding: 0.25rem 0.65rem; border-radius: 999px;
      background: rgba(255,255,255,.7); border: 1px solid rgba(255,255,255,.9);
      color: #047857; box-shadow: 0 4px 12px rgba(15,23,42,.05);
    }
    .chip.gold { color: #b45309; background: #fffbeb; border-color: #fde68a; }
    h1 { margin: 0; font-size: 1.55rem; color: #0f172a; font-weight: 800; letter-spacing: -0.02em; }
    .sub { margin: 0.25rem 0 0; color: #64748b; font-size: 0.92rem; }
    .layout {
      display: grid;
      grid-template-columns: minmax(260px, 340px) 1fr;
      gap: 1rem;
      margin-bottom: 1rem;
    }
    @media (max-width: 800px) { .layout { grid-template-columns: 1fr; } }
    .card {
      background: rgba(255,255,255,.82);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(255,255,255,.9);
      border-radius: 18px;
      padding: 1rem 1.1rem;
      box-shadow: 0 12px 36px rgba(15,23,42,.08);
    }
    .panel h2 { margin: 0 0 0.75rem; font-size: 1rem; font-weight: 800; color: #0f172a; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem;
      min-height: 48px; border-radius: 999px; border: none; font-weight: 800;
      font-size: 0.9rem; cursor: pointer; text-decoration: none; padding: 0.55rem 1.15rem;
      transition: filter 0.15s ease, transform 0.15s ease; position: relative; overflow: hidden;
    }
    .btn.full { width: 100%; margin-bottom: 0.55rem; }
    .btn.primary {
      color: #fff !important;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%) !important;
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.5) inset,
        0 -3px 8px rgba(0, 0, 0, 0.14) inset,
        0 10px 22px rgba(22, 163, 74, 0.4) !important;
    }
    .btn.primary::after {
      content: '';
      position: absolute; left: 14%; right: 14%; top: 4px; height: 40%;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255,255,255,0.5), transparent);
      pointer-events: none;
    }
    .btn.primary:hover:not(:disabled) { filter: brightness(1.06); transform: translateY(-1px); }
    .btn.ghost {
      color: #334155 !important;
      background: rgba(255, 255, 255, 0.65) !important;
      border: 1px solid rgba(255, 255, 255, 0.95) !important;
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.8) inset,
        0 6px 16px rgba(15, 23, 42, 0.06) !important;
    }
    .btn.ghost:hover:not(:disabled) { background: rgba(255, 255, 255, 0.95) !important; transform: translateY(-1px); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; transform: none !important; }
    .lbl { display: block; font-size: 0.78rem; font-weight: 700; color: #64748b; margin: 0.65rem 0; }
    .inp {
      display: block; width: 100%; margin-top: 0.3rem; min-height: 46px;
      border: 1px solid rgba(15,23,42,.08); border-radius: 14px;
      padding: 0.4rem 0.75rem; font-size: 0.9rem;
      background: rgba(255,255,255,.95); box-sizing: border-box;
    }
    .inp:focus {
      outline: none;
      border-color: rgba(34, 197, 94, 0.55);
      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.15);
    }
    .peer-box {
      margin: 0.65rem 0;
      padding: 0.7rem 0.85rem;
      border-radius: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.82rem;
      color: #64748b;
      display: flex; flex-direction: column; gap: 0.25rem;
    }
    .peer-box strong { color: #334155; font-size: 0.88rem; }
    .peer-box.on {
      background: #f5f3ff;
      border-color: #c4b5fd;
      color: #5b21b6;
    }
    .peer-box.on strong { color: #6d28d9; }
    .warn-live { color: #b45309; font-weight: 700; margin-top: 0.25rem; }
    .plan-box {
      margin: 0.75rem 0; padding: 0.85rem; border-radius: 14px;
      background: linear-gradient(145deg, #f0fdf4, #ecfdf5);
      border: 1px solid #bbf7d0;
    }
    .plan-h { margin: 0 0 0.35rem; font-size: 0.95rem; color: #14532d; }
    .plan-hint { margin: 0 0 0.6rem; font-size: 0.8rem; color: #3f6212; line-height: 1.35; }
    .plan-steps { display: flex; gap: 0.4rem; margin-bottom: 0.5rem; }
    .btn.plan {
      flex: 1; min-height: 40px; border-radius: 12px; border: 1px solid #86efac;
      background: #fff; color: #166534; font-weight: 700; font-size: 0.8rem; cursor: pointer;
    }
    .btn.plan.on {
      background: linear-gradient(145deg, #4ade80, #22c55e); color: #fff; border-color: transparent;
    }
    .plan-line { margin: 0.25rem 0; font-size: 0.82rem; color: #334155; }
    .plan-matches { margin-top: 0.5rem; font-size: 0.82rem; }
    .pm {
      display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
      padding: 0.5rem 0; border-bottom: 1px solid #dcfce7;
    }
    .pm-info { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
    .pm-info small { color: #64748b; font-size: 0.75rem; }
    .btn.accept {
      flex-shrink: 0; min-height: 36px; padding: 0 0.85rem; border: none; border-radius: 999px;
      background: linear-gradient(145deg, #4ade80, #16a34a); color: #fff; font-weight: 700;
      font-size: 0.8rem; cursor: pointer;
    }
    .dist-panel {
      margin: 0.75rem 0; padding: 0.75rem 0.9rem; border-radius: 14px;
      background: rgba(239,246,255,.9); border: 1px solid #bfdbfe;
    }
    .dist-row {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 0.88rem; color: #334155; padding: 0.25rem 0;
    }
    .dist-row strong { color: #1e40af; font-weight: 800; }
    .dist-row.left strong { color: #16a34a; }

    .dist-label {
      font-size: 0.72rem; font-weight: 800; color: #64748b;
      text-transform: uppercase; letter-spacing: 0.04em;
      margin-bottom: 0.35rem;
    }
    .dist-row.peer strong { color: #6d28d9; }
    .dist-row.eta-hi strong { color: #c2410c; font-size: 1.05em; }
    .dist-row.eta-hi span { font-weight: 700; color: #9a3412; }

    .cur-place {
      margin-top: 0.75rem; padding: 0.75rem; border-radius: 12px;
      background: #ecfdf5; border: 1px solid #a7f3d0;
    }
    .cp-lbl { display: block; font-size: 0.68rem; font-weight: 800; color: #065f46; margin-bottom: 0.2rem; }
    .cp-val { display: block; font-size: 0.88rem; color: #0f172a; word-break: break-word; }
    .route-line { display: flex; gap: 0.45rem; align-items: flex-start; font-size: 0.88rem; margin: 0.35rem 0; }
    .dot {
      width: 10px; height: 10px; border-radius: 50%; display: inline-block;
      margin-top: 4px; flex-shrink: 0;
    }
    .dot.g { background: #16a34a; }
    .dot.d { background: #e11d48; }
    .dot.m { background: #3b82f6; }
    .dot.peer { background: #7c3aed; }
    .map-wrap { padding: 0; overflow: hidden; }
    .map-shell {
      position: relative; width: 100%; height: 400px; min-height: 280px; background: #e2e8f0;
    }
    .map-root { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }
    .legend {
      display: flex; flex-wrap: wrap; gap: 0.85rem; padding: 0.65rem 1rem; background: #f8fafc;
      border-top: 1px solid #e2e8f0; font-size: 0.8rem; color: #64748b;
    }
    .legend span { display: flex; align-items: center; gap: 0.35rem; }
    .legend i { margin: 0; }
    .line-blue {
      display: inline-block; width: 18px; height: 4px; border-radius: 2px; background: #2563eb;
    }
    .near {
      display: flex; justify-content: space-between; padding: 0.55rem 0;
      border-bottom: 1px solid #f1f5f9; font-size: 0.88rem;
    }
    .muted { color: #64748b; font-size: 0.85rem; }
    .ok { color: #16a34a; font-size: 0.85rem; margin-top: 0.4rem; font-weight: 600; }
    .err { color: #e11d48; font-size: 0.85rem; margin-top: 0.4rem; font-weight: 600; }
  `]
})
export class GpsPageComponent implements OnInit, OnDestroy, AfterViewInit {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private signalR = inject(SignalRService);
  private auth = inject(AuthService);
  private unifiedGeo = inject(UnifiedGeoService);
  private route = inject(ActivatedRoute);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  @ViewChild('mapEl') mapEl!: ElementRef<HTMLDivElement>;
  @ViewChild('shell') shellEl!: ElementRef<HTMLDivElement>;

  private map: any = null;
  private layer: any = null;
  private resizeObs: ResizeObserver | null = null;
  private onWinResize = () => this.fixSize();
  private watchId: number | null = null;
  private subs: Subscription[] = [];
  private routeCoords: [number, number][] = [];
  private lastJoinedRide: string | null = null;
  private pushTimer: ReturnType<typeof setInterval> | null = null;

  routes = signal<any[]>([]);
  activeRides = signal<any[]>([]);
  nearby = signal<any[]>([]);
  selectedRouteId = '';
  selectedRideId = '';

  lat = signal<number | null>(null);
  lng = signal<number | null>(null);
  currentPlaceName = signal('');
  routeSource = signal('');
  routeDest = signal('');
  srcLat = signal<number | null>(null);
  srcLng = signal<number | null>(null);
  dstLat = signal<number | null>(null);
  dstLng = signal<number | null>(null);

  peerLat = signal<number | null>(null);
  peerLng = signal<number | null>(null);
  peerRole = signal('');

  totalKm = signal<number | null>(null);
  coveredKm = signal<number | null>(null);
  leftKm = signal<number | null>(null);
  etaMin = signal<number | null>(null);
  peerDistKm = signal<number | null>(null);
  toDestKm = signal<number | null>(null);
  toPickupKm = signal<number | null>(null);
  selectedRideStatus = signal('');
  driverToPickupKm = signal<number | null>(null);
  driverEtaMin = signal<number | null>(null);
  peerEtaMin = signal<number | null>(null);
  pickMode = signal<'idle' | 'source' | 'dest'>('idle');
  planSeats = 1;
  planRequestId = '';
  planGender = 0; // 0=Any, 3=WomenOnly
  planMsg = signal('');
  planErr = signal('');
  planMatches = signal<any[]>([]);
  private mapClickBound = false;
  liveTrack = signal(false);

  busy = signal(false);
  msg = signal('');
  err = signal('');

  private readonly storageKey = 'rs_gps_last_ride';
  private readonly mapStateKey = 'rs_gps_map_state';

  ngOnInit(): void {
    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.routes.set(Array.isArray(d) ? d : d?.items ?? []);
      }
    });
    this.loadActiveRides();
    this.restoreMapState();
  }

  loadActiveRides(autoSelectId?: string): void {
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        // Include Matched / Confirmed / InProgress — exclude only finished
        const active = list.filter((x: any) => {
          const s = String(x.status || x.Status || '');
          return !/complete|cancel|done|expired/i.test(s);
        });
        this.activeRides.set(active);

        if (autoSelectId) {
          const found = active.find((x: any) => String(x.id) === String(autoSelectId));
          if (found) {
            this.selectedRideId = String(found.id);
            setTimeout(() => void this.onRideSelect(), 200);
            return;
          }
        }
        // Prefer newest Matched ride if nothing selected
        if (!this.selectedRideId && active.length) {
          const matched = active.find((x: any) =>
            /matched|confirm|arriv|progress|request/i.test(String(x.status || ''))
          ) || active[0];
          if (matched) {
            this.selectedRideId = String(matched.id);
            setTimeout(() => void this.onRideSelect(), 200);
            return;
          }
        }
        this.restoreRideContext(active);
      },
      error: () => {}
    });
  }

  /**
   * Prefer ?rideId= from Ride Details "View Live on GPS",
   * else last selected ride in sessionStorage.
   */
  private restoreRideContext(active: any[]): void {
    const q = this.route.snapshot.queryParamMap.get('rideId')
      || this.route.snapshot.queryParamMap.get('ride');
    let saved = '';
    try { saved = sessionStorage.getItem(this.storageKey) || ''; } catch { /* */ }

    const want = (q || saved || '').trim();
    if (!want) return;

    const found = active.find((x: any) => String(x.id) === String(want));
    if (!found && !q) return;

    this.selectedRideId = String(found?.id || want);
    // Defer until map can init
    setTimeout(() => {
      void this.onRideSelect();
    }, 300);
  }

  private persistRideId(id: string): void {
    try {
      if (id) sessionStorage.setItem(this.storageKey, id);
      else sessionStorage.removeItem(this.storageKey);
    } catch { /* */ }
    this.saveMapState();
  }

  /** Save pins / route / active ride so Maps survives navigation to My Rides */
  private saveMapState(): void {
    try {
      const payload = {
        selectedRideId: this.selectedRideId || '',
        selectedRouteId: this.selectedRouteId || '',
        srcLat: this.srcLat(),
        srcLng: this.srcLng(),
        dstLat: this.dstLat(),
        dstLng: this.dstLng(),
        routeSource: this.routeSource(),
        routeDest: this.routeDest(),
        planSeats: this.planSeats,
        at: Date.now()
      };
      sessionStorage.setItem(this.mapStateKey, JSON.stringify(payload));
    } catch { /* */ }
  }

  private restoreMapState(): void {
    try {
      const raw = sessionStorage.getItem(this.mapStateKey);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return;

      if (s.srcLat != null && s.srcLng != null) {
        this.srcLat.set(Number(s.srcLat));
        this.srcLng.set(Number(s.srcLng));
      }
      if (s.dstLat != null && s.dstLng != null) {
        this.dstLat.set(Number(s.dstLat));
        this.dstLng.set(Number(s.dstLng));
      }
      if (s.routeSource) this.routeSource.set(String(s.routeSource));
      if (s.routeDest) this.routeDest.set(String(s.routeDest));
      if (s.selectedRouteId) this.selectedRouteId = String(s.selectedRouteId);
      if (s.selectedRideId) this.selectedRideId = String(s.selectedRideId);
      if (s.planSeats) this.planSeats = Number(s.planSeats) || 1;

      // Redraw after map init
      setTimeout(() => {
        const sla = this.srcLat();
        const sln = this.srcLng();
        const dla = this.dstLat();
        const dln = this.dstLng();
        if (sla != null && sln != null && dla != null && dln != null) {
          void this.drawPlannedRoute();
        } else if (sla != null && sln != null) {
          this.redraw();
        }
        if (this.selectedRideId) {
          void this.onRideSelect();
        }
        this.msg.set('Map restored — same pins / route / ride');
      }, 400);
    } catch { /* */ }
  }

  ngAfterViewInit(): void {
    requestAnimationFrame(() => setTimeout(() => this.initMap(), 80));
  }

  ngOnDestroy(): void {
    this.stopLiveTrack();
    this.clearPushTimer();
    this.stopPeerPoll();
    this.subs.forEach(s => s.unsubscribe());
    if (this.lastJoinedRide) {
      void this.signalR.leaveRide(this.lastJoinedRide).catch(() => {});
    }
    window.removeEventListener('resize', this.onWinResize);
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.map) {
      try { this.map.remove(); } catch { /* */ }
      this.map = null;
    }
  }

  private myUserId(): string | null {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.id || u?.userId || null;
  }

  private initMap(): void {
    if (typeof L === 'undefined' || !this.mapEl?.nativeElement) return;
    if (this.map) return;

    this.zone.runOutsideAngular(() => {
      const el = this.mapEl.nativeElement;
      this.map = L.map(el, { center: [33.6844, 73.0479], zoom: 12, zoomControl: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
      }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);

      const shell = this.shellEl?.nativeElement;
      if (shell && typeof ResizeObserver !== 'undefined') {
        this.resizeObs = new ResizeObserver(() => this.fixSize());
        this.resizeObs.observe(shell);
      }
      window.addEventListener('resize', this.onWinResize);
      this.fixSize();
      this.redraw();
    });
  }

  private fixSize(): void {
    if (!this.map) return;
    this.zone.runOutsideAngular(() => {
      requestAnimationFrame(() => {
        try { this.map.invalidateSize(); } catch { /* */ }
      });
    });
  }

  private pin(color: string): any {
    return L.divIcon({
      className: 'rs-leaflet-pin',
      html: `<div style="background:${color};width:14px;height:14px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    });
  }

  private haversineKm(a: [number, number], b: [number, number]): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const lat1 = toRad(a[0]);
    const lat2 = toRad(b[0]);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  private pathLengthKm(coords: [number, number][]): number {
    let sum = 0;
    for (let i = 1; i < coords.length; i++) {
      sum += this.haversineKm(coords[i - 1], coords[i]);
    }
    return sum;
  }

  private coveredAlongPath(coords: [number, number][], pos: [number, number]): number {
    if (coords.length < 2) return 0;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = this.haversineKm(coords[i], pos);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    let covered = 0;
    for (let i = 1; i <= best; i++) {
      covered += this.haversineKm(coords[i - 1], coords[i]);
    }
    return covered;
  }

  private recomputeDistances(): void {
    const la = this.lat();
    const ln = this.lng();
    const total = this.totalKm();

    // Pre-trip: distance to peer / pickup / destination (always useful)
    if (la != null && ln != null) {
      const pla = this.peerLat();
      const pln = this.peerLng();
      if (pla != null && pln != null) {
        const pkm = this.haversineKm([la, ln], [pla, pln]);
        this.peerDistKm.set(+pkm.toFixed(2));
        this.peerEtaMin.set(Math.max(1, Math.round((pkm / this.avgSpeedKmh) * 60)));
      } else {
        this.peerDistKm.set(null);
        this.peerEtaMin.set(null);
      }

      // Driver live position → passenger pickup (source of loaded route / ride)
      this.updateDriverToPickupEta(pla, pln);

      const sla = this.srcLat();
      const sln = this.srcLng();
      if (sla != null && sln != null) {
        this.toPickupKm.set(+this.haversineKm([la, ln], [sla, sln]).toFixed(2));
      } else {
        this.toPickupKm.set(null);
      }

      const dla = this.dstLat();
      const dln = this.dstLng();
      if (dla != null && dln != null) {
        this.toDestKm.set(+this.haversineKm([la, ln], [dla, dln]).toFixed(2));
      } else {
        this.toDestKm.set(null);
      }
    } else {
      this.peerDistKm.set(null);
      this.peerEtaMin.set(null);
      this.toPickupKm.set(null);
      this.toDestKm.set(null);
      // Still ETA from peer→pickup if we only have peer (passenger waiting)
      this.updateDriverToPickupEta(this.peerLat(), this.peerLng());
    }

    // Trip progress only meaningful when InProgress
    if (total == null) {
      this.coveredKm.set(null);
      this.leftKm.set(null);
      return;
    }
    if (la == null || ln == null || this.routeCoords.length < 2) {
      this.coveredKm.set(0);
      this.leftKm.set(total);
      return;
    }
    const covered = Math.min(total, this.coveredAlongPath(this.routeCoords, [la, ln]));
    const left = Math.max(0, total - covered);
    this.coveredKm.set(+covered.toFixed(2));
    this.leftKm.set(+left.toFixed(2));
    this.etaMin.set(Math.max(1, Math.round((left / 30) * 60)));
  }

  isTripInProgress(): boolean {
    const s = (this.selectedRideStatus() || '').toLowerCase();
    return /inprogress|in_progress|started|ongoing|active/.test(s);
  }



  private readonly avgSpeedKmh = 28;

  isPassengerView(): boolean {
    return !this.isDriverRole();
  }

  isDriverView(): boolean {
    return this.isDriverRole();
  }

  private isDriverRole(): boolean {
    const a: any = this.auth;
    const roles: any[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    const roleStr = String(a.role?.() ?? '').toLowerCase();
    return roles.some((r: any) => /driver|admin/i.test(String(r)))
      || /driver|admin/i.test(roleStr);
  }

  /** Driver live GPS → passenger pickup (route source). Updates every peer/me GPS tick. */
  private updateDriverToPickupEta(peerLa: number | null, peerLn: number | null): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    if (sla == null || sln == null) {
      this.driverToPickupKm.set(null);
      this.driverEtaMin.set(null);
      return;
    }

    let fromLat: number | null = null;
    let fromLng: number | null = null;

    if (this.isPassengerView()) {
      fromLat = peerLa;
      fromLng = peerLn;
    } else {
      fromLat = this.lat();
      fromLng = this.lng();
    }

    if (fromLat == null || fromLng == null) {
      this.driverToPickupKm.set(null);
      this.driverEtaMin.set(null);
      return;
    }

    const km = this.haversineKm([fromLat, fromLng], [sla, sln]);
    this.driverToPickupKm.set(+km.toFixed(2));
    this.driverEtaMin.set(Math.max(1, Math.round((km / this.avgSpeedKmh) * 60)));
  }

  meLabel(): string {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    const roleStr = String(a.role?.() ?? '').toLowerCase();
    const isDriver = roles.some((r: any) => String(r).toLowerCase() === 'driver')
      || roleStr === 'driver'
      || roles.some((r: any) => String(r).toLowerCase() === 'admin');
    const isPassenger = roles.some((r: any) => String(r).toLowerCase() === 'passenger')
      || roleStr === 'passenger';
    if (isDriver && !isPassenger) return 'You (Driver)';
    if (isPassenger && !isDriver) return 'You (Passenger)';
    if (isDriver) return 'You (Driver)';
    if (isPassenger) return 'You (Passenger)';
    return 'You are here';
  }

  peerPopupLabel(): string {
    const r = (this.peerRole() || '').toLowerCase();
    if (r.includes('driver')) return 'Peer (Driver)';
    if (r.includes('passenger')) return 'Peer (Passenger)';
    if (r) return `Peer (${this.peerRole()})`;
    // Infer opposite of me
    const me = this.meLabel();
    if (me.includes('Driver')) return 'Peer (Passenger)';
    if (me.includes('Passenger')) return 'Peer (Driver)';
    return 'Peer';
  }

  preTripLabel(): string {
    const s = this.selectedRideStatus();
    if (s) return `Before trip · ${s}`;
    return 'Before trip (not started)';
  }

  private redraw(): void {
    this.ensureMapClickHandler();
    if (!this.map || !this.layer) return;

    this.zone.runOutsideAngular(() => {
      this.layer.clearLayers();
      const bounds: [number, number][] = [];

      if (this.routeCoords.length > 1) {
        L.polyline(this.routeCoords, {
          color: '#2563eb',
          weight: 5,
          opacity: 0.92
        }).addTo(this.layer);
        this.routeCoords.forEach(c => bounds.push(c));
      }

      const la = this.lat();
      const ln = this.lng();
      if (la != null && ln != null) {
        L.marker([la, ln], {
          icon: this.pin('#3b82f6'),
          zIndexOffset: 1000
        })
          .bindPopup(this.meLabel() || 'Me (you)')
          .addTo(this.layer);
        bounds.push([la, ln]);
      }

      let pla = this.peerLat();
      let pln = this.peerLng();
      if (pla != null && pln != null) {
        // Same PC / same GPS often returns identical coords → Me hides Peer.
        // Nudge peer pin slightly so both are visible when < ~40 m apart.
        if (la != null && ln != null) {
          const dKm = this.haversineKm([la, ln], [pla, pln]);
          if (dKm < 0.04) {
            pla = pla + 0.00035;
            pln = pln + 0.00035;
          }
        }
        L.marker([pla, pln], {
          icon: this.pin('#7c3aed'),
          zIndexOffset: 1200
        })
          .bindPopup(this.peerPopupLabel() || 'Peer')
          .addTo(this.layer)
          .openPopup();
        bounds.push([pla, pln]);
      }

      const sla = this.srcLat();
      const sln = this.srcLng();
      if (sla != null && sln != null) {
        L.marker([sla, sln], { icon: this.pin('#0d9f6e') })
          .bindPopup(this.routeSource() || 'Source')
          .addTo(this.layer);
        bounds.push([sla, sln]);
      }

      const dla = this.dstLat();
      const dln = this.dstLng();
      if (dla != null && dln != null) {
        L.marker([dla, dln], { icon: this.pin('#e11d48') })
          .bindPopup(this.routeDest() || 'Destination')
          .addTo(this.layer);
        bounds.push([dla, dln]);
      }

      if (bounds.length > 1) {
        this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      } else if (bounds.length === 1) {
        this.map.setView(bounds[0], 14);
      }
      this.fixSize();
    });
  }

  private fetchRouteGeometry(sla: number, sln: number, dla: number, dln: number): void {
    this.busy.set(true);
    const url = `${this.api}/geo/route?fromLat=${sla}&fromLng=${sln}&toLat=${dla}&toLng=${dln}`;

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const route = res?.data || res?.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          const meters = route.distance ?? 0;
          this.totalKm.set(+(meters / 1000).toFixed(2));
          const secs = route.duration ?? 0;
          this.etaMin.set(Math.max(1, Math.round(secs / 60)));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.msg.set('Route path loaded (blue line)');
        this.redraw();
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.recomputeDistances();
        this.msg.set('Straight path (routing server unavailable)');
        this.redraw();
      }
    });
  }

  private tryParseStoredPolyline(r: any): [number, number][] | null {
    const raw =
      r.routePolylineJson ||
      r.RoutePolylineJson ||
      r.polylineJson ||
      r.geometryJson;
    if (!raw) return null;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(parsed) && parsed.length > 1) {
        const first = parsed[0];
        if (Array.isArray(first) && first.length >= 2) {
          const a = Number(first[0]);
          const b = Number(first[1]);
          if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
            if (a > 20 && a < 40 && b > 60 && b < 80) {
              return parsed.map((p: number[]) => [Number(p[0]), Number(p[1])] as [number, number]);
            }
            return parsed.map((p: number[]) => [Number(p[1]), Number(p[0])] as [number, number]);
          }
        }
        if (parsed[0]?.lat != null) {
          return parsed.map((p: any) => [Number(p.lat), Number(p.lng)] as [number, number]);
        }
      }
    } catch { /* */ }
    return null;
  }


  setPickMode(mode: 'source' | 'dest' | 'idle'): void {
    this.pickMode.set(mode);
    this.planMsg.set(
      mode === 'source'
        ? 'Map pe click karke Source (A) set karein'
        : mode === 'dest'
          ? 'Map pe click karke Destination (B) set karein'
          : ''
    );
    this.planErr.set('');
  }

  private ensureMapClickHandler(): void {
    if (!this.map || this.mapClickBound) return;
    this.mapClickBound = true;
    this.map.on('click', (e: any) => {
      const mode = this.pickMode();
      if (mode === 'idle') return;
      const lat = e.latlng.lat as number;
      const lng = e.latlng.lng as number;
      this.zone.run(() => this.onMapPick(lat, lng, mode));
    });
  }

  private onMapPick(lat: number, lng: number, mode: 'source' | 'dest'): void {
    if (mode === 'source') {
      this.srcLat.set(lat);
      this.srcLng.set(lng);
      this.routeSource.set(`Pin A (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.pickMode.set('dest');
      this.planMsg.set('Source set. Ab Destination (B) ke liye map pe click karein');
      this.reverseLabel(lat, lng, true);
    } else {
      this.dstLat.set(lat);
      this.dstLng.set(lng);
      this.routeDest.set(`Pin B (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.pickMode.set('idle');
      this.planMsg.set('Destination set. Draw route / Check matches dabayein');
      this.reverseLabel(lat, lng, false);
    }
    this.redraw();
    this.saveMapState();
  }

  /** Reverse geocode for place name (Google Geocoder primary -> Nominatim fallback) */
  private reverseLabel(lat: number, lng: number, isSource: boolean): void {
    this.unifiedGeo.reverseGeocode(lat, lng).subscribe({
      next: (name) => {
        if (!name) return;
        if (isSource) this.routeSource.set(name);
        else this.routeDest.set(name);
      },
      error: () => {}
    });
  }

  drawPlannedRoute(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) {
      this.planErr.set('Pehle source aur destination set karein');
      return;
    }
    this.busy.set(true);
    this.planErr.set('');
    const url = `${this.api}/geo/route?fromLat=${sla}&fromLng=${sln}&toLat=${dla}&toLng=${dln}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const route = res?.data || res?.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          this.totalKm.set(+((route.distance || 0) / 1000).toFixed(2));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.redraw();
        this.planMsg.set(`Route drawn · ${this.totalKm()} km`);
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.redraw();
        this.planMsg.set('Straight path (routing server unavailable)');
      }
    });
  }

  /**
   * Save planned pins as a recurring route (POST /routes).
   * Then user can use Find Ride with this saved route.
   */
  savePlannedAsRoute(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.busy.set(true);
    this.planErr.set('');
    this.planMsg.set('');

    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };

    // Match working route-form payload (validators expect this shape)
    const isDriver = this.isDriverRole();
    const payload: any = {
      sourceAddress: (this.routeSource() || `Map pin ${sla.toFixed(5)}, ${sln.toFixed(5)}`).slice(0, 450),
      destinationAddress: (this.routeDest() || `Map pin ${dla.toFixed(5)}, ${dln.toFixed(5)}`).slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: '08:00',
      maximumTimeToleranceMinutes: 15,
      isDriverRoute: isDriver,
      routeType: isDriver ? 'Driver' : 'Passenger',
      isActive: true,
      availableSeats: isDriver ? 3 : 0,
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, payload).subscribe({
      next: (r) => {
        this.busy.set(false);
        const id = r?.data?.id || r?.id;
        this.planMsg.set(id ? `Route saved (${String(id).slice(0, 8)}…)` : 'Route saved — ab Find Ride se use karein');
        this.http.get<any>(`${this.api}/routes/my`).subscribe({
          next: (rr) => {
            const d = rr?.data ?? rr;
            this.routes.set(Array.isArray(d) ? d : d?.items ?? []);
          }
        });
      },
      error: (e) => {
        this.busy.set(false);
        const err = e.error;
        let msg = err?.message || err?.title || 'Save route failed';
        if (err?.errors) {
          const parts: string[] = [];
          for (const k of Object.keys(err.errors)) {
            const v = err.errors[k];
            parts.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
          }
          if (parts.length) msg = parts.join(' | ');
        }
        this.planErr.set(msg);
        console.error('ROUTE SAVE ERROR', e);
      }
    });
  }

  checkMatchesForPlanned(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.busy.set(true);
    this.planErr.set('');
    this.planMatches.set([]);
    this.planMsg.set('Matching…');

    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10);
    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };
    const isDriver = this.isDriverRole();
    const nowR = new Date();
    const hhR = String(nowR.getHours()).padStart(2, '0');
    const mmR = String(nowR.getMinutes()).padStart(2, '0');
    const routePayload: any = {
      sourceAddress: (this.routeSource() || 'Map source').slice(0, 450),
      destinationAddress: (this.routeDest() || 'Map destination').slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: `${hhR}:${mmR}`,
      maximumTimeToleranceMinutes: 120,
      isDriverRoute: false,
      routeType: 'Passenger',
      isActive: true,
      availableSeats: 0,
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, routePayload).subscribe({
      next: (rr) => {
        const route = rr?.data ?? rr;
        const routeId = route?.id || route?.routeId;
        if (!routeId) {
          this.busy.set(false);
          this.planErr.set('Route create failed');
          return;
        }
        const seats = Math.max(1, Math.min(8, Number(this.planSeats) || 1));
        // Map "find now": align with typical driver route times (08:00) so time filter
        // does not reject evening searches against morning driver routes.
        // genderPreference: Number(this.planGender) || 0 = Any
        this.http.post<any>(`${this.api}/ride-requests`, {
          routeId,
          travelDate: dateStr,
          preferredDepartureTime: '08:00:00',
          seatsNeeded: seats,
          timeToleranceMinutes: 120,
          genderPreference: Number(this.planGender) || 0
        }).subscribe({
          next: (reqRes) => {
            const req = reqRes?.data ?? reqRes;
            const reqId = req?.id || req?.rideRequestId;
            if (!reqId) {
              this.busy.set(false);
              this.planMsg.set('Request created');
              return;
            }
            this.http.get<any>(`${this.api}/ride-requests/${reqId}/matches`).subscribe({
              next: (m) => {
                this.busy.set(false);
                const d = m?.data ?? m;
                const list = Array.isArray(d) ? d : d?.items ?? d?.matches ?? [];
                this.planMatches.set(list);
                this.planRequestId = reqId;
                this.planMsg.set(list.length ? `${list.length} driver match(es) found` : 'No matches for this map route');
              },
              error: () => {
                this.busy.set(false);
                this.planMsg.set('Request created — open Find Ride for matches');
              }
            });
          },
          error: (e) => {
            this.busy.set(false);
            const err = e.error;
            let msg = err?.message || 'Ride request failed';
            if (err?.errors) {
              msg = Object.keys(err.errors).map(k => `${k}: ${err.errors[k]}`).join(' | ');
            }
            this.planErr.set(msg);
          }
        });
      },
      error: (e) => {
        this.busy.set(false);
        const err = e.error;
        let msg = err?.message || err?.title || 'Could not create route for matching';
        if (err?.errors) {
          msg = Object.keys(err.errors).map(k => `${k}: ${Array.isArray(err.errors[k]) ? err.errors[k].join(', ') : err.errors[k]}`).join(' | ');
        }
        this.planErr.set(msg);
        console.error('ROUTE FOR MATCH ERROR', e);
      }
    });
  }

  acceptPlanMatch(m: any): void {
    const matchId = m.matchId || m.id;
    if (!matchId) {
      this.planErr.set('Missing match id');
      return;
    }
    this.busy.set(true);
    this.planErr.set('');
    this.http.post<any>(`${this.api}/ride-requests/matches/${matchId}/respond`, {
      accept: true,
      status: 'Accepted'
    }).subscribe({
      next: () => {
        const body: any = {
          matchId,
          rideMatchId: matchId,
          rideRequestId: this.planRequestId || m.rideRequestId
        };
        this.http.post<any>(`${this.api}/rides`, body).subscribe({
          next: (r) => {
            this.busy.set(false);
            const ride = r?.data ?? r;
            const rid = ride?.id || ride?.rideId || '';
            this.planMsg.set(rid ? 'Match accepted — select Active ride below for live peer GPS' : 'Match accepted');
            this.planMatches.update(list => list.filter((x: any) => (x.matchId || x.id) !== matchId));
            this.loadActiveRides(rid ? String(rid) : undefined);
          },
          error: () => {
            // RespondToMatch already created the ride on backend
            this.busy.set(false);
            this.planMsg.set('Match accepted — loading active ride for live map…');
            this.planMatches.update(list => list.filter((x: any) => (x.matchId || x.id) !== matchId));
            this.loadActiveRides();
          }
        });
      },
      error: (e: any) => {
        this.busy.set(false);
        this.planErr.set(e.error?.message || 'Accept failed');
      }
    });
  }

  trackPlan(m: any): string {
    return String(m.matchId || m.id || m.matchedUserId || Math.random());
  }

  loadRouteOnMap(): void {
    const r = this.routes().find((x) => String(x.id) === String(this.selectedRouteId));
    if (!r) return;

    this.routeSource.set(r.sourceAddress || '');
    this.routeDest.set(r.destinationAddress || '');
    const sla = r.sourceLatitude != null ? Number(r.sourceLatitude) : null;
    const sln = r.sourceLongitude != null ? Number(r.sourceLongitude) : null;
    const dla = r.destinationLatitude != null ? Number(r.destinationLatitude) : null;
    const dln = r.destinationLongitude != null ? Number(r.destinationLongitude) : null;

    this.srcLat.set(sla);
    this.srcLng.set(sln);
    this.dstLat.set(dla);
    this.dstLng.set(dln);

    if (sla == null || sln == null || dla == null || dln == null) {
      this.err.set('Route missing coordinates');
      return;
    }

    const stored = this.tryParseStoredPolyline(r);
    if (stored && stored.length > 1) {
      this.routeCoords = stored;
      this.totalKm.set(+this.pathLengthKm(stored).toFixed(2));
      this.recomputeDistances();
      this.msg.set('Route path loaded (saved polyline)');
      this.redraw();
    } else {
      this.fetchRouteGeometry(sla, sln, dla, dln);
    }
  }

  useMyLocation(): void {
    this.err.set('');
    this.msg.set('');
    this.currentPlaceName.set('');

    if (!navigator.geolocation) {
      this.err.set('Geolocation not supported in this browser');
      return;
    }

    this.busy.set(true);
    this.msg.set('Getting GPS…');

    const onOk = (pos: GeolocationPosition) => {
      this.zone.run(() => {
        this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        this.msg.set(`You are here (±${Math.round(pos.coords.accuracy || 0)} m) — blue Me pin`);
        this.busy.set(false);
        void this.pushLocationToHub();
        // reverse geocode (optional)
        this.http.get<any>(`${this.api}/geo/reverse`, {
          params: { lat: String(this.lat()), lng: String(this.lng()) }
        }).subscribe({
          next: (r) => {
            const d = r?.data ?? r;
            const name =
              d?.displayName || d?.DisplayName || d?.address || d?.formattedAddress ||
              `${this.lat()}, ${this.lng()}`;
            this.currentPlaceName.set(String(name));
          },
          error: () => {
            this.currentPlaceName.set(`${this.lat()?.toFixed(5)}, ${this.lng()?.toFixed(5)}`);
          }
        });
      });
    };

    const onErr = (err: GeolocationPositionError) => {
      this.zone.run(() => {
        this.busy.set(false);
        if (err?.code === 1) {
          this.err.set('Location permission denied — browser site settings → Allow location, then retry.');
        } else if (err?.code === 3) {
          this.err.set('GPS timeout — try outdoors / enable high accuracy / retry.');
        } else {
          this.err.set('Location unavailable — check device GPS.');
        }
      });
    };

    // First try high accuracy; if fails, soft retry without it
    navigator.geolocation.getCurrentPosition(
      onOk,
      (err) => {
        navigator.geolocation.getCurrentPosition(
          onOk,
          onErr,
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 30000 }
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  private applyMyPosition(latitude: number, longitude: number, accuracy?: number): void {
    const la = +Number(latitude).toFixed(6);
    const ln = +Number(longitude).toFixed(6);
    this.lat.set(la);
    this.lng.set(ln);
    this.recomputeDistances();
    this.redraw();
    if (this.map) {
      try {
        this.map.setView([la, ln], Math.max(this.map.getZoom?.() || 14, 14));
        this.map.invalidateSize?.(true);
      } catch { /* */ }
    }
  }

  /** Send current coords to SignalR ride group (if ride selected). */
  private async pushLocationToHub(): Promise<void> {
    const rideId = this.selectedRideId;
    const la = this.lat();
    const ln = this.lng();
    if (!rideId || la == null || ln == null) return;
    try {
      await this.signalR.sendLocation(rideId, la, ln, 20);
    } catch {
      /* hub may reject if not participant — show once */
    }
  }

  private clearPushTimer(): void {
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
  }

  toggleLiveTrack(): void {
    if (this.liveTrack()) {
      this.stopLiveTrack();
      this.msg.set('Live track stopped');
      return;
    }
    this.startLiveTrack(true);
  }

  private startLiveTrack(fromButton: boolean): void {
    if (!navigator.geolocation) {
      this.err.set('Geolocation not supported');
      return;
    }
    if (this.watchId != null) return;

    this.liveTrack.set(true);
    if (fromButton) {
      this.msg.set('Live tracking on — your pin moves; peer receives updates if ride selected');
    }

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        this.zone.run(() => {
          this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
          void this.pushLocationToHub();
        });
      },
      (err: GeolocationPositionError) => {
        this.zone.run(() => {
          if (err?.code === 1) this.err.set('Location permission denied — Allow location for this site.');
          else this.err.set('Live GPS error — Use my location again.');
          this.stopLiveTrack();
        });
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );

    // Extra periodic push in case watch is throttled on desktop
    this.clearPushTimer();
    this.pushTimer = setInterval(() => {
      void this.pushLocationToHub();
    }, 5000);
  }

  private stopLiveTrack(): void {
    if (this.watchId != null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.clearPushTimer();
    this.liveTrack.set(false);
  }

  shareToServer(): void {
    if (this.lat() == null || this.lng() == null) return;
    this.busy.set(true);
    this.http.post<any>(`${this.api}/locations/me`, {
      latitude: this.lat(),
      longitude: this.lng(),
      accuracyMeters: 20,
      shareMode: 2
    }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.msg.set(r?.message || 'Location shared');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Share failed');
      }
    });
  }

  rideLabel(ride: any): string {
    const s = ride.sourceAddress || ride.route?.sourceAddress || ride.pickupAddress || 'Ride';
    const st = ride.status || '';
    const short = String(s).length > 28 ? String(s).slice(0, 28) + '…' : String(s);
    return `${short} (${st})`;
  }


  /** Put ride source/dest on map from ride DTO (after accept/match). */
  private applyRideRouteToMap(ride: any): void {
    if (!ride) return;
    const sla = Number(
      ride.sourceLatitude ?? ride.srcLat ?? ride.pickupLat ?? ride.route?.sourceLatitude
    );
    const sln = Number(
      ride.sourceLongitude ?? ride.srcLng ?? ride.pickupLng ?? ride.route?.sourceLongitude
    );
    const dla = Number(
      ride.destinationLatitude ?? ride.dstLat ?? ride.dropoffLat ?? ride.route?.destinationLatitude
    );
    const dln = Number(
      ride.destinationLongitude ?? ride.dstLng ?? ride.dropoffLng ?? ride.route?.destinationLongitude
    );
    if (!Number.isFinite(sla) || !Number.isFinite(sln) || !Number.isFinite(dla) || !Number.isFinite(dln)) {
      const src = String(ride.sourceAddress || ride.route?.sourceAddress || '');
      const match = this.routes().find((r: any) =>
        src && String(r.sourceAddress || '').includes(src.slice(0, 18))
      );
      if (match && typeof (this as any).loadRouteOnMap === 'function') {
        this.selectedRouteId = String(match.id);
        (this as any).loadRouteOnMap();
      }
      return;
    }
    this.srcLat.set(sla);
    this.srcLng.set(sln);
    this.dstLat.set(dla);
    this.dstLng.set(dln);
    this.routeSource.set(String(ride.sourceAddress || ride.route?.sourceAddress || 'Pickup'));
    this.routeDest.set(String(ride.destinationAddress || ride.route?.destinationAddress || 'Drop-off'));
    this.busy.set(true);
    const url = `${this.api}/geo/route?fromLat=${sla}&fromLng=${sln}&toLat=${dla}&toLng=${dln}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const route = res?.data || res?.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          const meters = route.distance || 0;
          this.totalKm.set(+(meters / 1000).toFixed(2));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.redraw();
        this.msg.set('Ride route restored on map');
      this.saveMapState();
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.recomputeDistances();
        this.redraw();
      }
    });
  }

  async onRideSelect(): Promise<void> {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
    this.peerLat.set(null);
    this.peerLng.set(null);
    this.peerRole.set('');
    this.err.set('');

    if (this.lastJoinedRide && this.lastJoinedRide !== this.selectedRideId) {
      try { await this.signalR.leaveRide(this.lastJoinedRide); } catch { /* */ }
      this.lastJoinedRide = null;
    }

    const id = this.selectedRideId;
    if (!id) {
      this.selectedRideStatus.set('');
      this.msg.set('Active ride cleared');
      return;
    }
    const ride = this.activeRides().find((x: any) => String(x.id) === String(id));
    this.selectedRideStatus.set(String(ride?.status || ride?.Status || ''));
    this.persistRideId(id);
    // Auto-draw this ride's route on map (no need to pick "Load my route" again)
    this.applyRideRouteToMap(ride);



    try {
      await this.signalR.connect();
      await this.signalR.joinRide(id);
      this.lastJoinedRide = id;
      this.msg.set('Joined ride hub — auto live share on. Peer needs same ride selected.');
      this.startPeerPoll(id);

      this.subs.push(
        this.signalR.location$.subscribe((e) => {
          if (String(e.rideId) !== String(id)) return;
          const myId = this.myUserId();
          if (myId && String(e.userId) === String(myId)) return;
          this.peerLat.set(e.latitude);
          this.peerLng.set(e.longitude);
          this.peerRole.set(e.role || '');
          this.msg.set('Peer location received — purple pin on map');
          // force redraw so peer pin always paints
          this.redraw();
          this.recomputeDistances();
          this.redraw();
        })
      );

      // Try last known participant locations from API (optional endpoints)
      this.tryLoadPeerFromApi(id);

      // Always start live share when ride selected so peer can see us
      if (this.lat() == null) {
        // get a fix first then watch
        this.useMyLocationThenLive();
      } else {
        // Restart live so we always send while ride selected
        this.stopLiveTrack();
        this.startLiveTrack(false);
        void this.pushLocationToHub();
      }
    } catch (e: any) {
      this.err.set(e?.message || 'Could not join ride hub — check login & that you are a ride participant');
    }
  }

  private useMyLocationThenLive(): void {
    if (!navigator.geolocation) {
      this.startLiveTrack(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.zone.run(() => {
          this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
          this.startLiveTrack(false);
          void this.pushLocationToHub();
        });
      },
      () => {
        this.zone.run(() => this.startLiveTrack(false));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  }

  private tryLoadPeerFromApi(rideId: string): void {
    // Optional: GET /rides/{id} may include participants with last location
    this.http.get<any>(`${this.api}/rides/${rideId}`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const myId = this.myUserId();
        const parts = d?.participants || d?.rideParticipants || [];
        if (!Array.isArray(parts)) return;
        for (const p of parts) {
          const uid = p.userId || p.UserId || p.id;
          if (myId && String(uid) === String(myId)) continue;
          const la = p.latitude ?? p.lastLatitude ?? p.lat;
          const ln = p.longitude ?? p.lastLongitude ?? p.lng;
          if (la != null && ln != null) {
            this.peerLat.set(Number(la));
            this.peerLng.set(Number(ln));
            this.peerRole.set(p.role || p.Role || '');
            this.redraw();
            break;
          }
        }
      },
      error: () => {}
    });
  }


  private peerPoll: ReturnType<typeof setInterval> | null = null;

  private startPeerPoll(rideId: string): void {
    this.stopPeerPoll();
    this.peerPoll = setInterval(() => {
      void this.pushLocationToHub();
      this.pollPeerFromNearby();
    }, 4000);
  }

  private stopPeerPoll(): void {
    if (this.peerPoll) {
      clearInterval(this.peerPoll);
      this.peerPoll = null;
    }
  }

  /** Fallback if SignalR silent: find other user near me via /locations/nearby */
  private pollPeerFromNearby(): void {
    if (this.peerLat() != null) return;
    const la = this.lat();
    const ln = this.lng();
    if (la == null || ln == null) return;
    this.http.get<any>(`${this.api}/locations/nearby`, {
      params: { latitude: String(la), longitude: String(ln), radiusKm: '25' }
    }).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? [];
        const myId = this.myUserId();
        for (const n of list) {
          const uid = n.userId || n.UserId || n.id;
          if (myId && String(uid) === String(myId)) continue;
          const pla = n.latitude ?? n.lat;
          const pln = n.longitude ?? n.lng;
          if (pla != null && pln != null) {
            this.peerLat.set(Number(pla));
            this.peerLng.set(Number(pln));
            this.peerRole.set(n.role || n.name || 'Peer');
            this.msg.set('Peer location (via nearby fallback)');
            this.redraw();
            break;
          }
        }
      },
      error: () => {}
    });
  }

  loadNearby(): void {
    if (this.lat() == null) return;
    this.busy.set(true);
    this.http.get<any>(`${this.api}/locations/nearby`, {
      params: {
        latitude: String(this.lat()),
        longitude: String(this.lng()),
        radiusKm: '10'
      }
    }).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.nearby.set(Array.isArray(d) ? d : d?.items ?? []);
        this.busy.set(false);
      },
      error: () => {
        this.busy.set(false);
        this.msg.set('Nearby list optional');
      }
    });
  }
}
