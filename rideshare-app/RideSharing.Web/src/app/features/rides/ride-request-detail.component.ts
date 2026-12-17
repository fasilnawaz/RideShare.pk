import { Component, OnInit, AfterViewInit, OnDestroy, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

declare const L: any;

@Component({
  selector: 'app-ride-request-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="rs-page">
      <div class="page-top-nav">
        <a routerLink="/app/rides" class="back-link">← Back to ride requests</a>
      </div>

      @if (loading()) {
        <div class="card skeleton-card">
          <div class="skeleton-line full"></div>
          <div class="skeleton-line half"></div>
          <div class="skeleton-line full"></div>
        </div>
      } @else if (!requestData()) {
        <div class="card empty-card">
          <p class="err-text">{{ errorMsg() || 'Ride request not found.' }}</p>
          <a routerLink="/app/rides" class="btn btn-primary">Return to list</a>
        </div>
      } @else {
        @if (successMsg()) {
          <div class="alert alert-success">
            ✓ {{ successMsg() }}
          </div>
        }
        @if (errorMsg()) {
          <div class="alert alert-error">
            {{ errorMsg() }}
          </div>
        }

        <div class="detail-container">
          <!-- SECTION 1: PASSENGER PROFILE -->
          <section class="card section-card">
            <div class="section-title">Passenger profile</div>
            <div class="passenger-profile-row">
              <div class="avatar-col">
                @if (requestData()!.passengerAvatarUrl) {
                  <img [src]="requestData()!.passengerAvatarUrl" [alt]="requestData()!.passengerFullName" class="avatar-img" />
                } @else {
                  <div class="avatar-fallback">{{ initials() }}</div>
                }
              </div>

              <div class="passenger-info-col">
                <div class="name-row">
                  <h2>{{ requestData()!.passengerFullName || 'Passenger' }}</h2>
                  @if (requestData()!.passengerIsVerified) {
                    <span class="badge badge-verified">✓ Verified</span>
                  } @else {
                    <span class="badge badge-unverified">Not verified</span>
                  }
                </div>

                <div class="metrics-row">
                  <span class="metric-item">
                    ⭐ {{ requestData()!.passengerRating > 0 ? requestData()!.passengerRating.toFixed(1) : 'No rating yet' }}
                    @if (requestData()!.passengerTotalRides > 0) {
                      ({{ requestData()!.passengerTotalRides }} rides)
                    } @else {
                      (New passenger)
                    }
                  </span>
                  <span class="dot">·</span>
                  <span class="metric-item">{{ requestData()!.passengerGender || 'Gender unspecified' }}</span>
                </div>
              </div>
            </div>

            <div class="contact-box mt-3">
              @if (isAccepted()) {
                <div class="contact-grid">
                  <div class="contact-item">
                    <span class="contact-icon">📞</span>
                    <strong>{{ requestData()!.passengerPhone }}</strong>
                  </div>
                  <div class="contact-item">
                    <span class="contact-icon">📧</span>
                    <span>{{ requestData()!.passengerEmail }}</span>
                  </div>
                  @if (requestData()!.passengerWhatsApp) {
                    <div class="contact-item">
                      <span class="contact-icon">💬</span>
                      <span>WhatsApp: {{ requestData()!.passengerWhatsApp }}</span>
                    </div>
                  }
                </div>
              } @else {
                <div class="contact-locked">
                  🔒 Accept this ride request to see phone and direct contact details.
                </div>
              }
            </div>
          </section>

          <!-- SECTION 2: RIDE DETAILS & MINI MAP -->
          <section class="card section-card">
            <div class="section-title">Ride details</div>
            <div #miniMapContainer class="mini-map-container"></div>

            <div class="locations-box mt-3">
              <div class="loc-row">
                <span class="loc-pin pickup">📍</span>
                <div class="loc-texts">
                  <span class="loc-label">Pickup</span>
                  <strong>{{ requestData()!.pickupAddress }}</strong>
                </div>
              </div>
              <div class="loc-connector"></div>
              <div class="loc-row">
                <span class="loc-pin dropoff">🏁</span>
                <div class="loc-texts">
                  <span class="loc-label">Drop-off</span>
                  <strong>{{ requestData()!.dropoffAddress }}</strong>
                </div>
              </div>
            </div>

            <div class="ride-meta-grid mt-3">
              <div class="meta-card">
                <span class="meta-label">Total distance</span>
                <span class="meta-val">{{ requestData()!.distanceKm }} km</span>
              </div>
              <div class="meta-card">
                <span class="meta-label">Departure time</span>
                <span class="meta-val">{{ requestData()!.requestedDepartureTime }} ± 15 min</span>
              </div>
              <div class="meta-card">
                <span class="meta-label">Travel date</span>
                <span class="meta-val">{{ formattedDate() }}</span>
              </div>
            </div>
          </section>

          <!-- SECTION 3: BOOKING DETAILS -->
          <section class="card section-card">
            <div class="section-title">Booking details</div>
            <div class="booking-row">
              <div class="b-item">
                <span class="b-label">Seats requested</span>
                <strong>{{ requestData()!.seatsRequested }} {{ requestData()!.seatsRequested === 1 ? 'seat' : 'seats' }}</strong>
              </div>
              <div class="b-item">
                <span class="b-label">Passenger gender</span>
                <strong>{{ requestData()!.passengerGender }}</strong>
              </div>
              <div class="b-item">
                <span class="b-label">Gender filter</span>
                <strong [class.female-highlight]="requestData()!.genderPreference === 'FemaleOnly' || requestData()!.genderPreference === 'WomenOnly'">
                  {{ requestData()!.genderPreference === 'FemaleOnly' || requestData()!.genderPreference === 'WomenOnly' ? '🌸 Women only' : (requestData()!.genderPreference === 'MaleOnly' ? '🔵 Men only' : '👥 Anyone') }}
                </strong>
              </div>
            </div>
          </section>

          <!-- SECTION 4: PAYMENT DETAILS -->
          <section class="card section-card">
            <div class="section-title">Payment details</div>
            <div class="pay-method-badge">
              {{ requestData()!.paymentMethod === 'MockWallet' ? '💳 Digital Wallet' : '💵 Cash' }}
            </div>

            <div class="fare-breakdown-box mt-3">
              <div class="f-line">
                <span>Base fare:</span>
                <span>PKR {{ requestData()!.baseFare }}</span>
              </div>
              <div class="f-line">
                <span>Distance ({{ requestData()!.distanceKm }} km):</span>
                <span>PKR {{ requestData()!.distanceFare }}</span>
              </div>
              <div class="f-line total-line">
                <strong>You will receive:</strong>
                <strong class="total-amt">PKR {{ requestData()!.estimatedFare }}</strong>
              </div>
            </div>

            <p class="pay-hint mt-2">
              @if (requestData()!.paymentMethod === 'MockWallet') {
                Amount will be credited directly to your digital wallet upon ride completion.
              } @else {
                Passenger will pay you PKR {{ requestData()!.estimatedFare }} cash directly after the ride.
              }
            </p>
          </section>

          <!-- SECTION 5: ACTION BUTTONS -->
          <section class="actions-section">
            @if (!isAccepted()) {
              <button
                type="button"
                class="btn btn-accept"
                (click)="acceptRide()"
                [disabled]="acting()"
              >
                {{ acting() ? 'Confirming ride…' : '✓ Accept this ride' }}
              </button>

              <button
                type="button"
                class="btn btn-reject"
                (click)="rejectRide()"
                [disabled]="acting()"
              >
                ✗ Reject
              </button>
            } @else {
              <div class="accepted-banner">
                ✓ This ride request has been confirmed!
              </div>
              @if (confirmedRideId()) {
                <a [routerLink]="['/app/rides/lifecycle', confirmedRideId()]" class="btn btn-accept mt-2">
                  Open active ride tracking →
                </a>
              }
            }
          </section>
        </div>
      }
    </div>
  `,
  styles: [`
    .rs-page {
      max-width: 680px;
      margin: 0 auto;
      padding: 1rem 1rem 3rem;
    }
    .page-top-nav {
      margin-bottom: 1rem;
    }
    .back-link {
      color: #12b76a;
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 500;
    }
    .detail-container {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .card {
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(8px);
      border: 1px solid #e2e8f0;
      border-radius: 1rem;
      padding: 1.25rem;
      box-shadow: 0 2px 12px rgba(15, 23, 42, 0.04);
    }
    .section-title {
      font-size: 0.82rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
      font-weight: 700;
      margin-bottom: 0.75rem;
    }
    .passenger-profile-row {
      display: flex;
      gap: 1rem;
      align-items: center;
    }
    .avatar-col {
      flex-shrink: 0;
    }
    .avatar-img {
      width: 60px;
      height: 60px;
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid #12b76a;
    }
    .avatar-fallback {
      width: 60px;
      height: 60px;
      border-radius: 50%;
      background: #12b76a;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.3rem;
      font-weight: 700;
    }
    .passenger-info-col {
      flex: 1;
    }
    .name-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.25rem;
    }
    .name-row h2 {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 700;
      color: #0f172a;
    }
    .badge {
      font-size: 0.75rem;
      padding: 0.2rem 0.5rem;
      border-radius: 999px;
      font-weight: 600;
    }
    .badge-verified {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }
    .badge-unverified {
      background: #f1f5f9;
      color: #64748b;
    }
    .metrics-row {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      color: #64748b;
      font-size: 0.85rem;
    }
    .dot {
      color: #cbd5e1;
    }
    .contact-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 0.75rem;
      padding: 0.85rem 1rem;
    }
    .contact-grid {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .contact-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.9rem;
      color: #1e293b;
    }
    .contact-locked {
      font-size: 0.85rem;
      color: #64748b;
      font-style: italic;
    }
    .mini-map-container {
      height: 150px;
      width: 100%;
      border-radius: 0.75rem;
      border: 1px solid #e2e8f0;
      background: #f1f5f9;
    }
    .locations-box {
      background: #f8fafc;
      border-radius: 0.75rem;
      padding: 0.85rem;
      border: 1px solid #f1f5f9;
    }
    .loc-row {
      display: flex;
      align-items: flex-start;
      gap: 0.6rem;
    }
    .loc-pin {
      font-size: 1.1rem;
      line-height: 1;
    }
    .loc-texts {
      display: flex;
      flex-direction: column;
    }
    .loc-label {
      font-size: 0.75rem;
      color: #64748b;
      font-weight: 600;
    }
    .loc-connector {
      width: 2px;
      height: 14px;
      background: #cbd5e1;
      margin-left: 0.5rem;
      margin-top: 2px;
      margin-bottom: 2px;
    }
    .ride-meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0.5rem;
    }
    .meta-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 0.5rem;
      padding: 0.6rem;
      text-align: center;
      display: flex;
      flex-direction: column;
    }
    .meta-label {
      font-size: 0.72rem;
      color: #64748b;
    }
    .meta-val {
      font-size: 0.88rem;
      font-weight: 700;
      color: #0f172a;
      margin-top: 0.2rem;
    }
    .booking-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0.75rem;
    }
    .b-item {
      display: flex;
      flex-direction: column;
    }
    .b-label {
      font-size: 0.75rem;
      color: #64748b;
      margin-bottom: 0.2rem;
    }
    .female-highlight {
      color: #d946ef;
    }
    .pay-method-badge {
      display: inline-block;
      padding: 0.3rem 0.75rem;
      border-radius: 999px;
      background: #f1f5f9;
      font-weight: 600;
      font-size: 0.85rem;
      color: #0f172a;
    }
    .fare-breakdown-box {
      border-top: 1px solid #f1f5f9;
      padding-top: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .f-line {
      display: flex;
      justify-content: space-between;
      font-size: 0.88rem;
      color: #475569;
    }
    .total-line {
      border-top: 1px dashed #cbd5e1;
      padding-top: 0.5rem;
      margin-top: 0.25rem;
      color: #0f172a;
      font-size: 1rem;
    }
    .total-amt {
      color: #027a48;
      font-size: 1.15rem;
    }
    .pay-hint {
      font-size: 0.82rem;
      color: #64748b;
      margin: 0;
    }
    .actions-section {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      margin-top: 0.5rem;
    }
    .btn {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      font-weight: 600;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      text-decoration: none;
      box-sizing: border-box;
      border: none;
      transition: all 0.15s ease;
    }
    .btn-accept {
      background: #12b76a;
      color: #fff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.25);
    }
    .btn-accept:hover:not(:disabled) {
      background: #0ea35c;
    }
    .btn-reject {
      background: transparent;
      color: #ef4444;
      border: 1.5px solid #ef4444;
    }
    .btn-reject:hover:not(:disabled) {
      background: #fef2f2;
    }
    .btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .accepted-banner {
      background: #ecfdf3;
      border: 1px solid #a6f4c5;
      color: #027a48;
      font-weight: 600;
      text-align: center;
      padding: 0.85rem;
      border-radius: 0.75rem;
    }
    .alert {
      padding: 0.85rem;
      border-radius: 0.5rem;
      margin-bottom: 0.75rem;
      font-size: 0.9rem;
    }
    .alert-success { background: #ecfdf3; color: #027a48; border: 1px solid #a6f4c5; }
    .alert-error { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .mt-2 { margin-top: 0.5rem; }
    .mt-3 { margin-top: 0.75rem; }
  `]
})
export class RideRequestDetailComponent implements OnInit, AfterViewInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  @ViewChild('miniMapContainer') miniMapContainer?: ElementRef;
  private map: any = null;

  loading = signal(true);
  acting = signal(false);
  errorMsg = signal('');
  successMsg = signal('');
  requestData = signal<any>(null);
  isAccepted = signal(false);
  confirmedRideId = signal<string | null>(null);

  matchId = '';

  ngOnInit(): void {
    this.matchId = this.route.snapshot.paramMap.get('matchId') || '';
    if (!this.matchId) {
      this.loading.set(false);
      this.errorMsg.set('No ride match ID specified.');
      return;
    }
    this.fetchDetail();
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.initMiniMap(), 200);
  }

  ngOnDestroy(): void {
    if (this.map) {
      try { this.map.remove(); } catch {}
      this.map = null;
    }
  }

  fetchDetail(): void {
    this.loading.set(true);
    this.http.get<any>(`${this.api}/matches/${this.matchId}`).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data = res?.data ?? res;
        this.requestData.set(data);
        if (data?.status?.toLowerCase() === 'accepted') {
          this.isAccepted.set(true);
        }
        setTimeout(() => this.initMiniMap(), 150);
      },
      error: (e) => {
        this.loading.set(false);
        this.errorMsg.set(e?.error?.message || 'Could not load ride request details.');
      }
    });
  }

  initMiniMap(): void {
    if (!this.miniMapContainer || typeof L === 'undefined') return;
    const d = this.requestData();
    if (!d) return;

    if (this.map) {
      try { this.map.remove(); } catch {}
    }

    const pLat = d.pickupLat || 33.6844;
    const pLng = d.pickupLng || 73.0479;
    const dLat = d.dropoffLat || 33.7294;
    const dLng = d.dropoffLng || 73.0931;

    this.map = L.map(this.miniMapContainer.nativeElement, {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false
    }).setView([pLat, pLng], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(this.map);

    const greenIcon = L.divIcon({
      html: `<div style="background:#12b76a;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.3);">📍</div>`,
      className: 'pin-pickup',
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
    const redIcon = L.divIcon({
      html: `<div style="background:#ef4444;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.3);">🏁</div>`,
      className: 'pin-dropoff',
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    L.marker([pLat, pLng], { icon: greenIcon }).addTo(this.map);
    L.marker([dLat, dLng], { icon: redIcon }).addTo(this.map);

    const line = L.polyline([[pLat, pLng], [dLat, dLng]], {
      color: '#12b76a',
      weight: 3,
      dashArray: '5, 5'
    }).addTo(this.map);

    this.map.fitBounds(line.getBounds(), { padding: [25, 25] });
  }

  initials(): string {
    const name = this.requestData()?.passengerFullName || '';
    return name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || 'P';
  }

  formattedDate(): string {
    const raw = this.requestData()?.travelDate;
    if (!raw) return 'Today';
    const d = new Date(raw);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  acceptRide(): void {
    this.acting.set(true);
    this.errorMsg.set('');
    this.http.post<any>(`${this.api}/matches/${this.matchId}/accept`, {}).subscribe({
      next: (res) => {
        this.acting.set(false);
        this.isAccepted.set(true);
        this.successMsg.set('Ride confirmed! Passenger notified.');
        const rideId = res?.rideId;
        if (rideId) {
          this.confirmedRideId.set(String(rideId));
          setTimeout(() => {
            this.router.navigate(['/app/rides/lifecycle', rideId]);
          }, 1500);
        } else {
          this.fetchDetail();
        }
      },
      error: (e) => {
        this.acting.set(false);
        this.errorMsg.set(e?.error?.message || 'Failed to accept ride.');
      }
    });
  }

  rejectRide(): void {
    if (!confirm('Reject this passenger?')) return;
    this.acting.set(true);
    this.errorMsg.set('');
    this.http.post<any>(`${this.api}/matches/${this.matchId}/reject`, {}).subscribe({
      next: () => {
        this.acting.set(false);
        this.router.navigate(['/app/rides']);
      },
      error: (e) => {
        this.acting.set(false);
        this.errorMsg.set(e?.error?.message || 'Failed to reject ride.');
      }
    });
  }
}
