import { Component, OnInit, inject, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { LocationApiService, PlaceSearchResult } from '../../core/services/location-api.service';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { POPULAR_COMMUTE_LABELS } from '../../core/constants/places.constants';

declare const L: any;

export interface RouteOption {
  id: string;
  viaRoadLabel: string;
  mainRoads: string[];
  distanceKm: number;
  durationMin: number;
  tags: string[];
  polylineGeoJson: string;
}

@Component({
  selector: 'app-driver-trip-stepper',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="stepper-page">
      <!-- Top Stepper Header -->
      <header class="stepper-header glass">
        <div class="sh-top">
          <a routerLink="/driver/dashboard" class="back-link">
            <app-rs-icon name="arrow-left" [size]="16" color="#374151"></app-rs-icon>
            <span>Back to dashboard</span>
          </a>
          <span class="step-counter">Step {{ currentStep() }} of 4</span>
        </div>

        <h1 class="sh-title">
          @switch (currentStep()) {
            @case (1) { Where are you driving? }
            @case (2) { Choose your road }
            @case (3) { Trip details & preferences }
            @case (4) { Review & publish trip }
          }
        </h1>
        <p class="sh-sub">
          @switch (currentStep()) {
            @case (1) { Set your starting point and destination in Rawalpindi / Islamabad. }
            @case (2) { Pick the road you'll take so we match riders on your way. }
            @case (3) { Specify your planned departure time and passenger preferences. }
            @case (4) { Verify all details before broadcasting your trip to matching riders. }
          }
        </p>

        <!-- Step Indicator Progress Bar -->
        <div class="step-progress-bar">
          <div class="step-pip" [class.active]="currentStep() >= 1" [class.current]="currentStep() === 1">
            <span class="pip-num">1</span>
            <span class="pip-lbl">Where</span>
          </div>
          <div class="step-connector" [class.filled]="currentStep() > 1"></div>
          <div class="step-pip" [class.active]="currentStep() >= 2" [class.current]="currentStep() === 2">
            <span class="pip-num">2</span>
            <span class="pip-lbl">Road</span>
          </div>
          <div class="step-connector" [class.filled]="currentStep() > 2"></div>
          <div class="step-pip" [class.active]="currentStep() >= 3" [class.current]="currentStep() === 3">
            <span class="pip-num">3</span>
            <span class="pip-lbl">Details</span>
          </div>
          <div class="step-connector" [class.filled]="currentStep() > 3"></div>
          <div class="step-pip" [class.active]="currentStep() >= 4" [class.current]="currentStep() === 4">
            <span class="pip-num">4</span>
            <span class="pip-lbl">Publish</span>
          </div>
        </div>
      </header>

      <!-- Alert / Inline Error -->
      @if (errorMessage()) {
        <div class="error-banner glass">
          <app-rs-icon name="alert-circle" [size]="18" color="#ef4444"></app-rs-icon>
          <span>{{ errorMessage() }}</span>
        </div>
      }

      <!-- ==================================================== -->
      <!-- STEP 1: WHERE (START & DESTINATION)                 -->
      <!-- ==================================================== -->
      @if (currentStep() === 1) {
        <div class="step-card glass">
          <div class="form-group">
            <div class="label-row">
              <label class="input-lbl">Start location (origin)</label>
              <button type="button" class="gps-btn" (click)="useCurrentLocation()" [disabled]="geoLocating()">
                <app-rs-icon name="crosshair" [size]="14" color="#12b76a"></app-rs-icon>
                <span>{{ geoLocating() ? 'Locating…' : 'Use my location' }}</span>
              </button>
            </div>
            <div class="search-input-wrapper">
              <app-rs-icon name="map-pin" [size]="16" color="#12b76a" class="field-icon"></app-rs-icon>
              <input
                type="text"
                class="field-input"
                [(ngModel)]="sourceSearch"
                (input)="onSourceSearchChange()"
                placeholder="Search start point (e.g. Faizabad, Saddar, I-8)..."
              />
              @if (sourceSearching()) {
                <span class="spinner-inline"></span>
              }
            </div>

            <!-- Suggestions Dropdown -->
            @if (sourceSuggestions().length > 0) {
              <div class="suggestions-list glass">
                @for (item of sourceSuggestions(); track item.displayName) {
                  <button type="button" class="sugg-item" (click)="selectSource(item)">
                    <app-rs-icon name="map-pin" [size]="14" color="#64748b"></app-rs-icon>
                    <span>{{ item.displayName }}</span>
                  </button>
                }
              </div>
            }

            @if (sourceAddress()) {
              <div class="selected-pill">
                <app-rs-icon name="check" [size]="14" color="#12b76a"></app-rs-icon>
                <span class="sel-text">{{ sourceAddress() }}</span>
              </div>
            }
          </div>

          <div class="form-divider"></div>

          <div class="form-group">
            <label class="input-lbl">Destination</label>
            <div class="search-input-wrapper">
              <app-rs-icon name="navigation" [size]="16" color="#0284c7" class="field-icon"></app-rs-icon>
              <input
                type="text"
                class="field-input"
                [(ngModel)]="destSearch"
                (input)="onDestSearchChange()"
                placeholder="Search destination (e.g. Khanna Pul, Blue Area, NUST)..."
              />
              @if (destSearching()) {
                <span class="spinner-inline"></span>
              }
            </div>

            <!-- Destination Suggestions -->
            @if (destSuggestions().length > 0) {
              <div class="suggestions-list glass">
                @for (item of destSuggestions(); track item.displayName) {
                  <button type="button" class="sugg-item" (click)="selectDestination(item)">
                    <app-rs-icon name="map-pin" [size]="14" color="#64748b"></app-rs-icon>
                    <span>{{ item.displayName }}</span>
                  </button>
                }
              </div>
            }

            @if (destAddress()) {
              <div class="selected-pill">
                <app-rs-icon name="check" [size]="14" color="#0284c7"></app-rs-icon>
                <span class="sel-text">{{ destAddress() }}</span>
              </div>
            }
          </div>

          <!-- Quick Hubs -->
          <div class="quick-hubs">
            <span class="hubs-label">Popular commuter hubs:</span>
            <div class="hubs-pills">
              @for (hub of quickHubs; track hub) {
                <button type="button" class="hub-pill" (click)="applyQuickHub(hub)">
                  {{ hub }}
                </button>
              }
            </div>
          </div>

          <!-- Step 1 CTA -->
          <div class="step-actions">
            <div></div>
            <button
              type="button"
              class="pill-btn primary"
              [disabled]="(!sourceLat() && sourceSuggestions().length === 0) || (!destLat() && destSuggestions().length === 0)"
              (click)="goToStep2()"
            >
              <span>Choose your road</span>
              <app-rs-icon name="arrow-right" [size]="16" color="#fff"></app-rs-icon>
            </button>
          </div>
        </div>
      }

      <!-- ==================================================== -->
      <!-- STEP 2: CHOOSE YOUR ROAD (OSRM ALTERNATIVES)        -->
      <!-- ==================================================== -->
      @if (currentStep() === 2) {
        <div class="step-card glass">
          <div class="road-instructions">
            <p>
              RideShare.pk pairs you <strong>only with passengers along your declared road</strong>. Select the primary corridor you intend to drive:
            </p>
          </div>

          @if (loadingOptions()) {
            <div class="skeleton-options">
              <div class="skeleton-card"></div>
              <div class="skeleton-card"></div>
            </div>
          } @else {
            <div class="route-options-list">
              @for (opt of routeOptions(); track opt.id) {
                <div
                  class="route-option-card glass"
                  [class.selected]="selectedOption()?.id === opt.id"
                  (click)="selectRoadOption(opt)"
                >
                  <div class="roc-header">
                    <div class="roc-radio">
                      <span class="radio-circle" [class.on]="selectedOption()?.id === opt.id"></span>
                      <strong class="roc-label">{{ opt.viaRoadLabel }}</strong>
                    </div>

                    <div class="roc-tags">
                      @for (tag of opt.tags; track tag) {
                        <span class="roc-tag" [class.fastest]="tag === 'Fastest'" [class.shortest]="tag === 'Shortest'">
                          {{ tag }}
                        </span>
                      }
                    </div>
                  </div>

                  <div class="roc-meta">
                    <span class="meta-item">
                      <app-rs-icon name="map-pin" [size]="13" color="#64748b"></app-rs-icon>
                      <span>{{ opt.distanceKm }} km</span>
                    </span>
                    <span class="meta-dot">·</span>
                    <span class="meta-item">
                      <app-rs-icon name="clock" [size]="13" color="#64748b"></app-rs-icon>
                      <span>~{{ opt.durationMin }} mins</span>
                    </span>
                  </div>
                </div>
              }
            </div>

            <!-- Via Point Addition / Fallback -->
            <div class="via-point-section">
              @if (!showViaInput()) {
                <button type="button" class="via-toggle-btn" (click)="showViaInput.set(true)">
                  <app-rs-icon name="plus" [size]="14" color="#12b76a"></app-rs-icon>
                  <span>Add a stop</span>
                </button>
              } @else {
                <div class="via-input-box glass">
                  <div class="vib-top">
                    <label class="vib-lbl">Via landmark / road (e.g. Park Road, I.J.P Road)</label>
                    <button type="button" class="vib-cancel" (click)="showViaInput.set(false)">Cancel</button>
                  </div>
                  <div class="search-input-wrapper">
                    <input
                      type="text"
                      class="field-input"
                      [(ngModel)]="viaSearch"
                      placeholder="Type road or landmark..."
                    />
                    <button
                      type="button"
                      class="pill-btn primary sm"
                      (click)="searchAndRecomputeVia()"
                      [disabled]="!viaSearch || viaSearching()"
                    >
                      <span>{{ viaSearching() ? 'Calculating…' : 'Recompute' }}</span>
                    </button>
                  </div>
                </div>
              }
            </div>

            <!-- Preview on Map Toggle (Small On-Demand Map) -->
            <div class="map-preview-toggle-row">
              <button type="button" class="pill-btn secondary sm" (click)="toggleMapPreview()">
                <app-rs-icon name="map" [size]="14" color="#374151"></app-rs-icon>
                <span>{{ showMapPreview() ? 'Hide preview map' : 'Preview on map' }}</span>
              </button>
            </div>

            @if (showMapPreview()) {
              <div class="mini-map-container glass">
                <div id="stepper-preview-map" class="stepper-leaflet-map"></div>
              </div>
            }
          }

          <!-- Step 2 CTA -->
          <div class="step-actions">
            <button type="button" class="pill-btn secondary" (click)="currentStep.set(1)">
              <app-rs-icon name="arrow-left" [size]="16" color="#374151"></app-rs-icon>
              <span>Back</span>
            </button>
            <button
              type="button"
              class="pill-btn primary"
              [disabled]="!selectedOption()"
              (click)="currentStep.set(3)"
            >
              <span>Trip details</span>
              <app-rs-icon name="arrow-right" [size]="16" color="#fff"></app-rs-icon>
            </button>
          </div>
        </div>
      }

      <!-- ==================================================== -->
      <!-- STEP 3: DETAILS (TIME, REPEAT DAYS, GENDER, SEATS)  -->
      <!-- ==================================================== -->
      @if (currentStep() === 3) {
        <div class="step-card glass">
          <!-- Planned Departure Time -->
          <div class="form-group">
            <label class="input-lbl">Planned departure time</label>
            <input
              type="datetime-local"
              class="field-input time-inp"
              [(ngModel)]="departureTimeString"
            />
            <span class="input-hint">Matches riders within ±15 mins of your arrival.</span>
          </div>

          <div class="form-divider"></div>

          <!-- Recurring Days (Optional) -->
          <div class="form-group">
            <label class="input-lbl">Repeat schedule (optional)</label>
            <div class="days-pills-row">
              @for (day of daysList; track day.key) {
                <button
                  type="button"
                  class="day-pill"
                  [class.on]="isDaySelected(day.key)"
                  (click)="toggleDay(day.key)"
                >
                  {{ day.label }}
                </button>
              }
            </div>
            <span class="input-hint">Selected days will automatically repeat this corridor.</span>
          </div>

          <div class="form-divider"></div>

          <!-- Passenger Gender Preference (Part 5) -->
          <div class="form-group">
            <label class="input-lbl">Passenger gender preference</label>
            <div class="gender-pills-row">
              <button
                type="button"
                class="gender-pill"
                [class.selected]="genderPreference() === 'Anyone'"
                (click)="genderPreference.set('Anyone')"
              >
                <span>Anyone</span>
              </button>
              <button
                type="button"
                class="gender-pill"
                [class.selected]="genderPreference() === 'MenOnly'"
                (click)="genderPreference.set('MenOnly')"
              >
                <span>Men only</span>
              </button>
              <button
                type="button"
                class="gender-pill"
                [class.selected]="genderPreference() === 'WomenOnly'"
                (click)="genderPreference.set('WomenOnly')"
              >
                <span>Women only</span>
              </button>
            </div>
            <span class="input-hint">Riders must also match your driver profile gender.</span>
          </div>

          <div class="form-divider"></div>

          <!-- Vehicle Seats (READ-ONLY LOCKED) (Part 4) -->
          <div class="form-group locked-seats-group">
            <label class="input-lbl">Vehicle passenger seats (locked)</label>
            <div class="locked-seats-card glass">
              <div class="lsc-left">
                <app-rs-icon name="shield" [size]="18" color="#12b76a"></app-rs-icon>
                <div>
                  <strong class="lsc-val">{{ vehicleSeats() }} passenger seats</strong>
                  <span class="lsc-sub">Set by your registered vehicle · Locked for driver</span>
                </div>
              </div>
              <span class="locked-badge">Locked</span>
            </div>
            <span class="input-hint">Need to change seats? Contact support.</span>
          </div>

          <!-- Step 3 CTA -->
          <div class="step-actions">
            <button type="button" class="pill-btn secondary" (click)="currentStep.set(2)">
              <app-rs-icon name="arrow-left" [size]="16" color="#374151"></app-rs-icon>
              <span>Back</span>
            </button>
            <button
              type="button"
              class="pill-btn primary"
              (click)="currentStep.set(4)"
            >
              <span>Review trip</span>
              <app-rs-icon name="arrow-right" [size]="16" color="#fff"></app-rs-icon>
            </button>
          </div>
        </div>
      }

      <!-- ==================================================== -->
      <!-- STEP 4: REVIEW & PUBLISH TRIP                       -->
      <!-- ==================================================== -->
      @if (currentStep() === 4) {
        <div class="step-card glass">
          <div class="review-box">
            <div class="review-route-strip">
              <div class="rrs-point">
                <span class="dot-green"></span>
                <div>
                  <small>From (Origin)</small>
                  <strong>{{ sourceAddress() }}</strong>
                </div>
              </div>
              <div class="rrs-connector"></div>
              <div class="rrs-point">
                <span class="dot-blue"></span>
                <div>
                  <small>To (Destination)</small>
                  <strong>{{ destAddress() }}</strong>
                </div>
              </div>
            </div>

            <div class="review-grid">
              <div class="rg-item">
                <span class="rg-lbl">CHOSEN ROAD CORRIDOR</span>
                <strong class="rg-val text-green">{{ selectedOption()?.viaRoadLabel }}</strong>
              </div>

              <div class="rg-item">
                <span class="rg-lbl">ESTIMATED DISTANCE</span>
                <strong class="rg-val">{{ selectedOption()?.distanceKm }} km (approx {{ selectedOption()?.durationMin }} mins)</strong>
              </div>

              <div class="rg-item">
                <span class="rg-lbl">PLANNED DEPARTURE</span>
                <strong class="rg-val">{{ formatDateTime(departureTimeString) }}</strong>
              </div>

              <div class="rg-item">
                <span class="rg-lbl">PASSENGER GENDER PREFERENCE</span>
                <strong class="rg-val">{{ genderLabel(genderPreference()) }}</strong>
              </div>

              <div class="rg-item">
                <span class="rg-lbl">TOTAL VEHICLE SEATS</span>
                <strong class="rg-val">{{ vehicleSeats() }} passenger seats available</strong>
              </div>

              @if (selectedDays().length > 0) {
                <div class="rg-item">
                  <span class="rg-lbl">REPEATING DAYS</span>
                  <strong class="rg-val">{{ selectedDays().join(', ') }}</strong>
                </div>
              }
            </div>
          </div>

          <!-- Step 4 CTA -->
          <div class="step-actions">
            <button type="button" class="pill-btn secondary" (click)="currentStep.set(3)">
              <app-rs-icon name="arrow-left" [size]="16" color="#374151"></app-rs-icon>
              <span>Back</span>
            </button>
            <button
              type="button"
              class="pill-btn primary publish-btn"
              [disabled]="isPublishing()"
              (click)="publishTrip()"
            >
              @if (isPublishing()) {
                <span class="spinner-inline white"></span>
                <span>Publishing trip…</span>
              } @else {
                <app-rs-icon name="check-circle" [size]="18" color="#fff"></app-rs-icon>
                <span>Publish trip</span>
              }
            </button>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .stepper-page {
      max-width: 820px;
      margin: 0 auto;
      padding: 1.5rem 1rem 4rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .glass {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(226, 232, 240, 0.85);
      border-radius: 20px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
    }

    .stepper-header {
      padding: 1.75rem 2rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .sh-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.85rem;
      font-weight: 700;
      color: #374151;
      text-decoration: none;
    }

    .step-counter {
      font-size: 0.8rem;
      font-weight: 700;
      color: #12b76a;
      background: rgba(18, 183, 106, 0.12);
      padding: 4px 10px;
      border-radius: 999px;
    }

    .sh-title {
      margin: 0.35rem 0 0;
      font-size: 1.55rem;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.02em;
    }

    .sh-sub {
      margin: 0;
      font-size: 0.9rem;
      color: #64748b;
      line-height: 1.45;
    }

    /* Stepper progress bar */
    .step-progress-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 1.25rem;
      padding-top: 1rem;
      border-top: 1px solid rgba(226, 232, 240, 0.6);
    }

    .step-pip {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      position: relative;
    }

    .pip-num {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: #f1f5f9;
      color: #64748b;
      font-size: 0.85rem;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
    }

    .step-pip.active .pip-num {
      background: #12b76a;
      color: #fff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }

    .step-pip.current .pip-num {
      outline: 3px solid rgba(18, 183, 106, 0.25);
    }

    .pip-lbl {
      font-size: 0.75rem;
      font-weight: 700;
      color: #64748b;
    }

    .step-pip.active .pip-lbl {
      color: #0f172a;
    }

    .step-connector {
      flex: 1;
      height: 3px;
      background: #e2e8f0;
      margin: 0 8px 16px;
      transition: background 0.2s ease;
    }

    .step-connector.filled {
      background: #12b76a;
    }

    .step-card {
      padding: 1.75rem 2rem;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .error-banner {
      padding: 0.9rem 1.25rem;
      background: rgba(254, 242, 242, 0.95);
      border-color: rgba(248, 113, 113, 0.4);
      color: #991b1b;
      font-size: 0.9rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .form-group {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      position: relative;
    }

    .label-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .input-lbl {
      font-size: 0.85rem;
      font-weight: 700;
      color: #1e293b;
    }

    .input-hint {
      font-size: 0.75rem;
      color: #64748b;
    }

    .gps-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: transparent;
      border: none;
      color: #12b76a;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 999px;
    }

    .gps-btn:hover {
      background: rgba(18, 183, 106, 0.08);
    }

    .search-input-wrapper {
      position: relative;
      display: flex;
      align-items: center;
    }

    .field-icon {
      position: absolute;
      left: 14px;
      pointer-events: none;
    }

    .field-input {
      width: 100%;
      min-height: 48px;
      padding: 0 1rem 0 2.5rem;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 0.95rem;
      color: #0f172a;
      outline: none;
      transition: all 0.2s ease;
      box-sizing: border-box;
    }

    .field-input:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }

    .time-inp {
      padding: 0 1.25rem;
    }

    .suggestions-list {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      z-index: 50;
      max-height: 240px;
      overflow-y: auto;
      border: 1px solid #cbd5e1;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.1);
      padding: 6px;
    }

    .sugg-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border: none;
      background: transparent;
      text-align: left;
      font-size: 0.85rem;
      color: #334155;
      cursor: pointer;
      border-radius: 8px;
    }

    .sugg-item:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    .selected-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      background: rgba(18, 183, 106, 0.08);
      border: 1px solid rgba(18, 183, 106, 0.2);
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
      color: #065f46;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .sel-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .form-divider {
      height: 1px;
      background: rgba(226, 232, 240, 0.6);
      margin: 0.25rem 0;
    }

    .quick-hubs {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }

    .hubs-label {
      font-size: 0.75rem;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .hubs-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .hub-pill {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .hub-pill:hover {
      background: #e2e8f0;
      color: #0f172a;
    }

    /* Route options in Step 2 */
    .route-options-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .route-option-card {
      padding: 1.25rem 1.5rem;
      cursor: pointer;
      border: 2px solid transparent;
      transition: all 0.2s ease;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .route-option-card:hover {
      border-color: rgba(18, 183, 106, 0.3);
      transform: translateY(-1px);
    }

    .route-option-card.selected {
      border-color: #12b76a;
      background: rgba(18, 183, 106, 0.04);
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.12);
    }

    .roc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }

    .roc-radio {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .radio-circle {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid #cbd5e1;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
    }

    .radio-circle.on {
      border-color: #12b76a;
    }

    .radio-circle.on::after {
      content: '';
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #12b76a;
    }

    .roc-label {
      font-size: 1.05rem;
      color: #0f172a;
    }

    .roc-tags {
      display: flex;
      gap: 6px;
    }

    .roc-tag {
      font-size: 0.7rem;
      font-weight: 800;
      padding: 2px 8px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
    }

    .roc-tag.fastest {
      background: rgba(18, 183, 106, 0.15);
      color: #065f46;
    }

    .roc-tag.shortest {
      background: rgba(2, 132, 199, 0.15);
      color: #0369a1;
    }

    .roc-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
      color: #64748b;
      padding-left: 28px;
    }

    .meta-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .via-point-section {
      margin-top: 0.5rem;
    }

    .via-toggle-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: transparent;
      border: none;
      color: #12b76a;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      padding: 6px 10px;
      border-radius: 999px;
    }

    .via-input-box {
      padding: 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .vib-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .vib-lbl {
      font-size: 0.8rem;
      font-weight: 700;
      color: #334155;
    }

    .vib-cancel {
      background: transparent;
      border: none;
      color: #64748b;
      font-size: 0.75rem;
      cursor: pointer;
    }

    .map-preview-toggle-row {
      margin-top: 0.5rem;
    }

    .mini-map-container {
      height: 260px;
      border-radius: 16px;
      overflow: hidden;
      margin-top: 0.5rem;
      border: 1px solid #cbd5e1;
    }

    .stepper-leaflet-map {
      width: 100%;
      height: 100%;
    }

    /* Step 3 Details Styles */
    .days-pills-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .day-pill {
      min-width: 44px;
      min-height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 0.85rem;
      font-weight: 700;
      color: #475569;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .day-pill.on {
      background: #12b76a;
      border-color: #12b76a;
      color: #fff;
      box-shadow: 0 2px 8px rgba(18, 183, 106, 0.25);
    }

    .gender-pills-row {
      display: flex;
      gap: 10px;
    }

    .gender-pill {
      flex: 1;
      min-height: 46px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 0.9rem;
      font-weight: 700;
      color: #475569;
      cursor: pointer;
      transition: all 0.15s ease;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .gender-pill.selected {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }

    .locked-seats-card {
      padding: 1rem 1.25rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f8fafc;
      border-color: #e2e8f0;
    }

    .lsc-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .lsc-val {
      display: block;
      font-size: 0.95rem;
      color: #0f172a;
    }

    .lsc-sub {
      display: block;
      font-size: 0.75rem;
      color: #64748b;
    }

    .locked-badge {
      font-size: 0.75rem;
      font-weight: 800;
      color: #64748b;
      background: #e2e8f0;
      padding: 3px 8px;
      border-radius: 999px;
    }

    /* Step 4 Review Styles */
    .review-box {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .review-route-strip {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 1.25rem;
      background: #f8fafc;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
    }

    .rrs-point {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .rrs-point small {
      display: block;
      font-size: 0.7rem;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 700;
    }

    .rrs-point strong {
      display: block;
      font-size: 0.95rem;
      color: #0f172a;
    }

    .dot-green {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #12b76a;
      flex-shrink: 0;
    }

    .dot-blue {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #0284c7;
      flex-shrink: 0;
    }

    .rrs-connector {
      width: 2px;
      height: 16px;
      background: #cbd5e1;
      margin-left: 4px;
    }

    .review-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
    }

    .rg-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 0.85rem 1rem;
      background: #ffffff;
      border: 1px solid #f1f5f9;
      border-radius: 12px;
    }

    .rg-lbl {
      font-size: 0.7rem;
      font-weight: 800;
      color: #64748b;
      letter-spacing: 0.04em;
    }

    .rg-val {
      font-size: 0.9rem;
      color: #0f172a;
    }

    .text-green {
      color: #047857;
    }

    /* Actions & Buttons */
    .step-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid rgba(226, 232, 240, 0.6);
    }

    .pill-btn {
      min-height: 48px;
      padding: 0 1.5rem;
      border-radius: 999px;
      border: none;
      font-size: 0.95rem;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: all 0.2s ease;
      text-decoration: none;
    }

    .pill-btn.primary {
      background: linear-gradient(180deg, #34d399, #12b76a);
      color: #ffffff;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.35);
    }

    .pill-btn.primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      box-shadow: none;
    }

    .pill-btn.secondary {
      background: #f1f5f9;
      color: #334155;
    }

    .pill-btn.sm {
      min-height: 38px;
      padding: 0 1rem;
      font-size: 0.85rem;
    }

    .spinner-inline {
      width: 18px;
      height: 18px;
      border: 2px solid rgba(18, 183, 106, 0.3);
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
      position: absolute;
      right: 14px;
    }

    .spinner-inline.white {
      position: static;
      border-color: rgba(255, 255, 255, 0.3);
      border-top-color: #fff;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .skeleton-options {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .skeleton-card {
      height: 80px;
      border-radius: 16px;
      background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: shimmer 1.5s infinite;
    }

    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }

    @media (max-width: 600px) {
      .review-grid {
        grid-template-columns: 1fr;
      }
      .stepper-header, .step-card {
        padding: 1.25rem 1rem;
      }
      .gender-pills-row {
        flex-direction: column;
      }
    }
  `]
})
export class DriverTripStepperComponent implements OnInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  private locationApi = inject(LocationApiService);
  private auth = inject(AuthService);
  private api = environment.apiUrl;

  currentStep = signal<number>(1);
  errorMessage = signal<string | null>(null);

  // Step 1: Locations
  sourceSearch = '';
  sourceAddress = signal<string>('');
  sourceLat = signal<number | null>(null);
  sourceLng = signal<number | null>(null);
  sourceSearching = signal<boolean>(false);
  sourceSuggestions = signal<PlaceSearchResult[]>([]);

  destSearch = '';
  destAddress = signal<string>('');
  destLat = signal<number | null>(null);
  destLng = signal<number | null>(null);
  destSearching = signal<boolean>(false);
  destSuggestions = signal<PlaceSearchResult[]>([]);

  geoLocating = signal<boolean>(false);
  quickHubs = POPULAR_COMMUTE_LABELS.slice(0, 6);

  // Step 2: Route options
  loadingOptions = signal<boolean>(false);
  routeOptions = signal<RouteOption[]>([]);
  selectedOption = signal<RouteOption | null>(null);
  showViaInput = signal<boolean>(false);
  viaSearch = '';
  viaSearching = signal<boolean>(false);
  showMapPreview = signal<boolean>(false);
  private previewMap: any = null;

  // Step 3: Details
  departureTimeString = '';
  selectedDays = signal<string[]>([]);
  daysList = [
    { key: 'Mon', label: 'Mon' },
    { key: 'Tue', label: 'Tue' },
    { key: 'Wed', label: 'Wed' },
    { key: 'Thu', label: 'Thu' },
    { key: 'Fri', label: 'Fri' },
    { key: 'Sat', label: 'Sat' },
    { key: 'Sun', label: 'Sun' }
  ];
  genderPreference = signal<'Anyone' | 'MenOnly' | 'WomenOnly'>('Anyone');
  vehicleSeats = signal<number>(4);

  // Step 4: Publish
  isPublishing = signal<boolean>(false);

  ngOnInit(): void {
    // Default departure time: current time + 15 mins formatted for datetime-local
    const now = new Date(Date.now() + 15 * 60 * 1000);
    const pad = (n: number) => (n < 10 ? '0' + n : n);
    this.departureTimeString = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;

    this.fetchDriverVehicleSeats();
  }

  fetchDriverVehicleSeats(): void {
    this.http.get<any>(`${this.api}/vehicles`).subscribe({
      next: (res) => {
        const list = res?.data || res || [];
        if (list.length > 0) {
          const v = list[0];
          this.vehicleSeats.set(v.totalSeats || v.seatingCapacity || 4);
        }
      },
      error: () => {
        this.vehicleSeats.set(4);
      }
    });
  }

  // --- Step 1 Search Logic ---
  onSourceSearchChange(): void {
    const q = this.sourceSearch.trim();
    if (q.length < 3) {
      this.sourceSuggestions.set([]);
      return;
    }
    this.sourceSearching.set(true);
    this.locationApi.search(q).subscribe({
      next: (res) => {
        this.sourceSearching.set(false);
        this.sourceSuggestions.set(res?.data || []);
      },
      error: () => {
        this.sourceSearching.set(false);
      }
    });
  }

  selectSource(item: PlaceSearchResult): void {
    this.sourceAddress.set(item.displayName);
    this.sourceLat.set(item.latitude);
    this.sourceLng.set(item.longitude);
    this.sourceSearch = item.displayName;
    this.sourceSuggestions.set([]);
    this.errorMessage.set(null);
  }

  onDestSearchChange(): void {
    const q = this.destSearch.trim();
    if (q.length < 3) {
      this.destSuggestions.set([]);
      return;
    }
    this.destSearching.set(true);
    this.locationApi.search(q).subscribe({
      next: (res) => {
        this.destSearching.set(false);
        this.destSuggestions.set(res?.data || []);
      },
      error: () => {
        this.destSearching.set(false);
      }
    });
  }

  selectDestination(item: PlaceSearchResult): void {
    this.destAddress.set(item.displayName);
    this.destLat.set(item.latitude);
    this.destLng.set(item.longitude);
    this.destSearch = item.displayName;
    this.destSuggestions.set([]);
    this.errorMessage.set(null);
  }

  applyQuickHub(hub: string): void {
    const knownCoords: Record<string, { lat: number, lng: number }> = {
      'Faizabad Interchange, Islamabad': { lat: 33.6625, lng: 73.0844 },
      'Saddar (Bank Road / Cantt), Rawalpindi': { lat: 33.5989, lng: 73.0538 },
      'Commercial Market, Satellite Town, Rawalpindi': { lat: 33.6335, lng: 73.0685 },
      'F-10 Markaz, Islamabad': { lat: 33.6938, lng: 73.0163 },
      'I-8 Markaz, Islamabad': { lat: 33.6685, lng: 73.0760 },
      'Bahria Town Phase 4, Rawalpindi': { lat: 33.5284, lng: 73.1118 },
      'Khanna Pul': { lat: 33.6120, lng: 73.1250 },
      'Khanna Pul, Islamabad Expressway': { lat: 33.6120, lng: 73.1250 }
    };
    const coords = knownCoords[hub];

    if (!this.sourceAddress() || !this.sourceLat()) {
      if (coords) {
        this.selectSource({ displayName: hub, latitude: coords.lat, longitude: coords.lng });
      } else {
        this.sourceSearch = hub;
        this.onSourceSearchChange();
      }
    } else if (!this.destAddress() || !this.destLat()) {
      if (coords) {
        this.selectDestination({ displayName: hub, latitude: coords.lat, longitude: coords.lng });
      } else {
        this.destSearch = hub;
        this.onDestSearchChange();
      }
    }
  }

  useCurrentLocation(): void {
    if (!navigator.geolocation) {
      this.errorMessage.set('Geolocation is not supported by your browser.');
      return;
    }
    this.geoLocating.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.geoLocating.set(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        this.sourceLat.set(lat);
        this.sourceLng.set(lng);
        this.sourceAddress.set('Current GPS Location');
        this.sourceSearch = 'Current GPS Location';
        this.errorMessage.set(null);
      },
      (err) => {
        this.geoLocating.set(false);
        this.errorMessage.set('Could not fetch GPS location. Please type your location.');
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  }

  // --- Step 2 Logic ---
  goToStep2(): void {
    if (!this.sourceLat() && this.sourceSuggestions().length > 0) {
      this.selectSource(this.sourceSuggestions()[0]);
    }
    if (!this.destLat() && this.destSuggestions().length > 0) {
      this.selectDestination(this.destSuggestions()[0]);
    }
    if (!this.sourceLat() || !this.destLat()) {
      this.errorMessage.set('Please select both a start point and destination.');
      return;
    }
    this.errorMessage.set(null);
    this.currentStep.set(2);
    this.fetchRouteOptions();
  }

  fetchRouteOptions(viaLat?: number, viaLng?: number): void {
    this.loadingOptions.set(true);
    let url = `${this.api}/driver/route-options?srcLat=${this.sourceLat()}&srcLng=${this.sourceLng()}&dstLat=${this.destLat()}&dstLng=${this.destLng()}`;
    if (viaLat && viaLng) {
      url += `&viaLat=${viaLat}&viaLng=${viaLng}`;
    }

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.loadingOptions.set(false);
        const options: RouteOption[] = res?.data || [];
        this.routeOptions.set(options);
        if (options.length > 0) {
          this.selectedOption.set(options[0]);
        }
      },
      error: () => {
        this.loadingOptions.set(false);
        this.errorMessage.set('Could not calculate route options. Please try again.');
      }
    });
  }

  selectRoadOption(opt: RouteOption): void {
    this.selectedOption.set(opt);
    if (this.showMapPreview()) {
      this.renderPreviewMap();
    }
  }

  searchAndRecomputeVia(): void {
    if (!this.viaSearch.trim()) return;
    this.viaSearching.set(true);
    this.locationApi.search(this.viaSearch.trim()).subscribe({
      next: (res) => {
        this.viaSearching.set(false);
        const list = res?.data || [];
        if (list.length > 0) {
          const via = list[0];
          this.showViaInput.set(false);
          this.fetchRouteOptions(via.latitude, via.longitude);
        } else {
          this.errorMessage.set('Via point not found. Please try another place name.');
        }
      },
      error: () => {
        this.viaSearching.set(false);
        this.errorMessage.set('Error searching via point.');
      }
    });
  }

  toggleMapPreview(): void {
    const next = !this.showMapPreview();
    this.showMapPreview.set(next);
    if (next) {
      setTimeout(() => this.renderPreviewMap(), 150);
    }
  }

  renderPreviewMap(): void {
    if (typeof L === 'undefined') return;
    const container = document.getElementById('stepper-preview-map');
    if (!container) return;

    if (this.previewMap) {
      this.previewMap.remove();
      this.previewMap = null;
    }

    const sLat = this.sourceLat() || 33.6844;
    const sLng = this.sourceLng() || 73.0479;
    this.previewMap = L.map('stepper-preview-map', { zoomControl: false }).setView([sLat, sLng], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap'
    }).addTo(this.previewMap);

    const opt = this.selectedOption();
    if (opt?.polylineGeoJson) {
      try {
        const coords = JSON.parse(opt.polylineGeoJson);
        if (Array.isArray(coords) && coords.length > 0) {
          const latLngs = coords.map((c: any) => [c[1], c[0]]);
          const polyline = L.polyline(latLngs, { color: '#12b76a', weight: 5, opacity: 0.9 }).addTo(this.previewMap);
          this.previewMap.fitBounds(polyline.getBounds(), { padding: [25, 25] });

          // Start & End markers
          L.circleMarker(latLngs[0], { radius: 6, color: '#12b76a', fillColor: '#fff', fillOpacity: 1 }).addTo(this.previewMap);
          L.circleMarker(latLngs[latLngs.length - 1], { radius: 6, color: '#0284c7', fillColor: '#0284c7', fillOpacity: 1 }).addTo(this.previewMap);
        }
      } catch { }
    }
  }

  // --- Step 3 Logic ---
  isDaySelected(key: string): boolean {
    return this.selectedDays().includes(key);
  }

  toggleDay(key: string): void {
    const curr = [...this.selectedDays()];
    const idx = curr.indexOf(key);
    if (idx >= 0) {
      curr.splice(idx, 1);
    } else {
      curr.push(key);
    }
    this.selectedDays.set(curr);
  }

  // --- Step 4 Publish Logic ---
  formatDateTime(iso: string): string {
    if (!iso) return 'Today';
    try {
      const d = new Date(iso);
      return d.toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return iso;
    }
  }

  genderLabel(pref: string): string {
    if (pref === 'MenOnly') return 'Men only';
    if (pref === 'WomenOnly') return 'Women only';
    return 'Anyone (All genders)';
  }

  publishTrip(): void {
    const opt = this.selectedOption();
    if (!opt) {
      this.errorMessage.set('Please select a road option first.');
      return;
    }

    this.isPublishing.set(true);
    this.errorMessage.set(null);

    const genderPrefStr = this.genderPreference();

    const geom = typeof opt.polylineGeoJson === 'string'
      ? opt.polylineGeoJson
      : JSON.stringify(opt.polylineGeoJson || []);

    let depTime = new Date().toISOString();
    if (this.departureTimeString) {
      const parsed = new Date(this.departureTimeString);
      if (!isNaN(parsed.getTime())) {
        depTime = parsed.toISOString();
      }
    }

    const body = {
      sourceAddress: this.sourceAddress() || 'Current Location',
      sourceLatitude: Number(this.sourceLat()) || 33.6844,
      sourceLongitude: Number(this.sourceLng()) || 73.0479,
      destinationAddress: this.destAddress() || 'Destination',
      destinationLatitude: Number(this.destLat()) || 33.6000,
      destinationLongitude: Number(this.destLng()) || 73.0600,
      viaRoads: Array.isArray(opt.mainRoads) && opt.mainRoads.length > 0 ? opt.mainRoads : [opt.viaRoadLabel || 'Main Corridor'],
      routeGeometry: geom,
      distanceKm: Number(opt.distanceKm) || 5,
      durationMin: Number(opt.durationMin) || 15,
      departureTime: depTime,
      recurringDays: this.selectedDays().join(','),
      passengerGenderPreference: genderPrefStr || 'Anyone'
    };

    this.http.post<any>(`${this.api}/driver/trips`, body).subscribe({
      next: () => {
        this.isPublishing.set(false);
        // Navigate to Driver Requests where matching rides for the declared corridor appear
        this.router.navigate(['/driver/requests']);
      },
      error: (err) => {
        this.isPublishing.set(false);
        const errData = err?.error;
        let msg = errData?.message || errData?.title;
        if (!msg && errData?.errors) {
          const vals = Object.values(errData.errors).flat();
          if (vals.length > 0) msg = String(vals[0]);
        }
        this.errorMessage.set(msg || 'Failed to publish trip. Please check your inputs and try again.');
      }
    });
  }
}
