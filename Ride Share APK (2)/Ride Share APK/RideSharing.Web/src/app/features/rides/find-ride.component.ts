import {
  Component, OnInit, AfterViewInit, OnDestroy, inject, signal, computed,
  ElementRef, ViewChild, NgZone, HostListener
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription, Subject, firstValueFrom } from 'rxjs';
import { debounceTime, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { LocationApiService } from '../../core/services/location-api.service';
import { SignalRService } from '../../core/services/signalr.service';
import { ServiceAreaValidator } from '../../core/utils/service-area.validator';
import { RsIconComponent } from '../../shared/rs-icon.component';
import {
  UnifiedMapComponent,
  UnifiedMapMarker,
  UnifiedMapPolyline,
  UnifiedMapCircle
} from '../../shared/components/unified-map/unified-map.component';
import { UnifiedGeoService, LatLngPoint } from '../../core/services/unified-geo.service';
import { GeoPlaceSuggestion, GeoLocationSearchService } from '../../core/services/geo-location-search.service';
import {
  CommutePlace,
  POPULAR_COMMUTE_LABELS
} from '../../core/constants/places.constants';

declare const L: any;

export const SEARCH_RADIUS_KM = 6;

export interface NearbyRide {
  id: string;
  driverId: string;
  driverName: string;
  driverRating: number;
  vehicleInfo: string;
  vehicleType: string;
  vehiclePlate: string;
  distanceKm: number;
  estimatedArrivalMinutes: number;
  availableSeats: number;
  totalSeats?: number;
  selectedViaRouteLabel?: string;
  routePolyline?: string;
  bookedRiders?: any[];
  genderBreakdownText?: string;
  estimatedFare: number;
  sourceAddress: string;
  destinationAddress: string;
  driverLatitude: number;
  driverLongitude: number;
  isVerified?: boolean;
}

export interface RecentDestination {
  name: string;
  area: string;
  lat: number;
  lng: number;
  timeMinutes?: string;
  lastUsedAt?: string;
}

export interface ActiveRideSummary {
  id: string;
  driverName: string;
  status: 'Requested' | 'Confirmed' | 'DriverArriving' | 'DriverArrived' | 'InProgress' | string;
  eta: string;
  sourceAddress?: string;
  destinationAddress?: string;
}

export interface MiniRideHistory {
  id: string;
  sourceAddress: string;
  destinationAddress: string;
  fareAmount: number;
  travelDate: string;
}

@Component({
  selector: 'app-find-ride',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, UnifiedMapComponent],
  template: `
    <div
      class="find-ride-viewport"
      [class.state-booking]="viewState() === 'booking'"
      [class.active-ride-mode]="bookingSubState() === 'accepted'"
      [class.sheet-expanded]="isAcceptedSheetExpanded()"
    >
      <!-- FULL-SCREEN UNIFIED MAP IN BACKGROUND (Google Maps Primary + Leaflet Fallback) -->
      <app-unified-map
        #unifiedMap
        class="map-bg"
        [center]="unifiedCenter()"
        [zoom]="unifiedZoom()"
        [markers]="unifiedMarkers()"
        [polylines]="unifiedPolylines()"
        [circles]="unifiedCircles()"
        [showProviderBadge]="true"
        (mapClick)="onUnifiedMapClick($event)"
      ></app-unified-map>

      <!-- MAP FLOATING CONTROLS -->
      <!-- Back button (Only visible in STATE 2 on mobile) -->
      <button
        *ngIf="viewState() === 'booking'"
        type="button"
        class="map-circle-btn back-btn"
        (click)="closeBookingFlow()"
        title="Back to home">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="19" y1="12" x2="5" y2="12"></line>
          <polyline points="12 19 5 12 12 5"></polyline>
        </svg>
      </button>

      <!-- Re-center Location Button -->
      <button
        type="button"
        class="map-circle-btn locate-btn"
        (click)="centerOnMyLocation()"
        title="My Location">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="8"></circle>
          <line x1="12" y1="2" x2="12" y2="5"></line>
          <line x1="12" y1="19" x2="12" y2="22"></line>
          <line x1="2" y1="12" x2="5" y2="12"></line>
          <line x1="19" y1="12" x2="22" y2="12"></line>
          <circle cx="12" cy="12" r="3.5" fill="#12b76a"></circle>
        </svg>
      </button>

      <!-- FLOATING RECENTER BUTTON IN ACTIVE RIDE MODE (CHANGE 1) -->
      <button
        *ngIf="bookingSubState() === 'accepted'"
        type="button"
        class="map-recenter-pill-btn"
        (click)="recenterActiveRideMap()"
        title="Center map on car and pickup">
        <app-rs-icon name="map-pin" [size]="16" color="#12b76a"></app-rs-icon>
        <span>Recenter</span>
      </button>

      <!-- Enable Location Chip (if denied) -->
      <div
        *ngIf="locationPermissionDenied()"
        class="enable-loc-chip"
        (click)="detectCurrentLocation()">
        <span class="loc-chip-content">
          <app-rs-icon name="map-pin" [size]="14" color="#12b76a"></app-rs-icon>
          <span>Turn on location</span>
        </span>
      </div>

      <!-- ACTIVE RIDE BANNER (Shown on home/search when active ride exists) -->
      <div
        *ngIf="activeRide() && !(viewState() === 'booking' && bookingSubState() === 'accepted')"
        class="active-ride-banner"
        [ngClass]="getActiveStatusClass(activeRide()!.status)">
        <div class="banner-body">
          <span class="banner-dot"></span>
          <div class="banner-info">
            <strong class="banner-status">
              {{ getActiveStatusLabel(activeRide()!.status) }} · {{ activeRide()!.driverName }}
            </strong>
            <span class="banner-eta" *ngIf="activeRide()!.eta">{{ activeRide()!.eta }} away</span>
          </div>
        </div>
        <a [routerLink]="['/app/history']" [queryParams]="{ status: 'Active' }" class="banner-link">View ride</a>
      </div>

      <!-- MAIN BOTTOM SHEET / DESKTOP SIDE PANEL -->
      <section
        class="bottom-sheet"
        [class.is-booking-mode]="viewState() === 'booking'"
        [class.is-results-mode]="sheetState() === 'results'"
        [class.is-accepted-mode]="bookingSubState() === 'accepted'"
        [class.is-accepted-expanded]="bookingSubState() === 'accepted' && isAcceptedSheetExpanded()">

        <!-- DRAG HANDLE (Mobile only) -->
        <div class="sheet-handle-bar" (click)="onHandleClick()">
          <span class="drag-handle-pill"></span>
        </div>

        <div class="sheet-scroll-container">
          <!-- ============================================== -->
          <!-- STATE 1: HOME VIEW (Default on login & visit)   -->
          <!-- ============================================== -->
          <div *ngIf="viewState() === 'home'" class="state-home-content">
            <!-- 1. "Current location" Pickup Row -->
            <div class="pickup-current-box" (click)="openInlineFromHome('pickup')">
              <div class="pickup-left">
                <span class="pickup-green-dot"></span>
                <div class="pickup-text-col">
                  <span class="pickup-tiny-lbl">Pickup</span>
                  <strong class="pickup-bold-addr">{{ getShortAddress(pickupAddress) || 'Current location' }}</strong>
                </div>
              </div>
              <span class="pickup-chevron">›</span>
            </div>

            <!-- 2. "Where to?" Bar -->
            <div class="where-to-pill-btn" (click)="openBookingFlow()">
              <div class="where-car-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 17h14v2a1 1 0 01-1 1h-1a1 1 0 01-1-1v-1H8v1a1 1 0 01-1 1H6a1 1 0 01-1-1v-2zM5 17l1.5-6h11L19 17M7 11V7a1 1 0 011-1h8a1 1 0 011 1v4"/>
                </svg>
              </div>
              <span class="where-title">Where to?</span>
              <div class="where-arrow-circle">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                  <polyline points="12 5 19 12 12 19"></polyline>
                </svg>
              </div>
            </div>

            <!-- 3. Recent Destinations (max 3 rows) -->
            <div class="recent-dest-section">
              <div class="section-label-row">
                <span class="section-subheading">Recent places</span>
              </div>

              <!-- Loading Skeletons -->
              <div *ngIf="loadingDestinations()" class="dest-skeletons">
                <div class="skeleton-row" *ngFor="let i of [1, 2, 3]">
                  <div class="sk-box"></div>
                  <div class="sk-lines">
                    <div class="sk-line top"></div>
                    <div class="sk-line bot"></div>
                  </div>
                </div>
              </div>

              <!-- Real Recent Destination Rows -->
              <div *ngIf="!loadingDestinations() && recentDestinations().length > 0" class="dest-rows-list">
                <div
                  *ngFor="let item of recentDestinations().slice(0, 3)"
                  class="dest-row-item"
                  (click)="selectRecentDest(item)">
                  <div class="dest-icon-square">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"></path>
                      <circle cx="12" cy="10" r="3"></circle>
                    </svg>
                  </div>
                  <div class="dest-text-col">
                    <strong class="dest-name">{{ item.name }}</strong>
                    <span class="dest-area">{{ item.area }}</span>
                  </div>
                  <span class="dest-eta">{{ item.timeMinutes || '—' }}</span>
                </div>
              </div>

              <!-- Empty State (New user) -->
              <div *ngIf="!loadingDestinations() && recentDestinations().length === 0" class="empty-dest-box">
                <div class="empty-dest-icon">
                  <app-rs-icon name="map-pin" [size]="20" color="#94a3b8"></app-rs-icon>
                </div>
                <p class="empty-dest-title">No recent places yet</p>
                <span class="empty-dest-hint">Tap "Where to?" to book your first ride</span>
              </div>
            </div>

            <!-- (c) Recent Rides Strip (max 2 mini cards) -->
            <div *ngIf="recentRides().length > 0" class="recent-rides-section">
              <div class="section-header-split">
                <span class="section-subheading">Recent activity</span>
                <a [routerLink]="['/app/history']" class="view-all-link">View all →</a>
              </div>
              <div class="mini-rides-list">
                <div
                  *ngFor="let ride of recentRides().slice(0, 2)"
                  class="mini-ride-card"
                  (click)="rebookRecentRide(ride)">
                  <div class="mini-card-top">
                    <span class="mini-status-dot"></span>
                    <span class="mini-route">{{ ride.sourceAddress }} → {{ ride.destinationAddress }}</span>
                  </div>
                  <div class="mini-card-bottom">
                    <span class="mini-date">{{ formatDateShort(ride.travelDate) }}</span>
                    <span class="mini-fare">PKR {{ ride.fareAmount }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- ============================================== -->
          <!-- STATE 2: BOOKING FLOW (Opened via "Where to?") -->
          <!-- ============================================== -->
          <div *ngIf="viewState() === 'booking'" class="state-booking-content">
            <!-- Desktop Back Button -->
            <div *ngIf="bookingSubState() === 'inputs' || bookingSubState() === 'dispatchTimedOut'" class="booking-flow-header">
              <button type="button" class="btn-back-link" (click)="closeBookingFlow()">
                ← Back
              </button>
            </div>

            <!-- ============================================== -->
            <!-- SUB-STATE A: INPUTS SELECTION (DEFAULT)        -->
            <!-- ============================================== -->
            <div *ngIf="bookingSubState() === 'inputs'" class="booking-inputs-wrap">
              <!-- PICKUP & DESTINATION ADDRESS BOX (INLINE SEARCHABLE) -->
              <div class="address-box">
                <!-- Pickup Field -->
                <div class="address-row" (click)="activateInlineSearch('pickup')">
                  <span class="addr-icon pickup-icon">●</span>
                  <div class="addr-text-wrap">
                    <span class="addr-label">Pickup location</span>
                    @if (inlineEditField() === 'pickup') {
                      <input
                        #inlinePickupInput
                        type="text"
                        class="inline-addr-input"
                        [(ngModel)]="inlinePickupQuery"
                        (ngModelChange)="onInlineQueryChange('pickup', $event)"
                        (click)="$event.stopPropagation()"
                        placeholder="Enter pickup location..."
                        aria-label="Enter pickup location"
                      />
                    } @else {
                      <span class="addr-val" [class.placeholder]="!pickupAddress">
                        {{ pickupAddress || 'Current location' }}
                      </span>
                    }
                  </div>
                  @if (inlineEditField() === 'pickup' && inlinePickupQuery) {
                    <button
                      type="button"
                      class="addr-clear-btn"
                      title="Clear pickup"
                      (click)="inlinePickupQuery = ''; onInlineQueryChange('pickup', ''); $event.stopPropagation()">✕</button>
                  } @else {
                    <button
                      type="button"
                      class="addr-edit-btn"
                      title="Edit pickup location"
                      (click)="activateInlineSearch('pickup'); $event.stopPropagation()">✎</button>
                  }
                </div>

                @if (inlineEditField() === 'pickup') {
                  <div class="inline-gps-row" (click)="$event.stopPropagation()">
                    <button type="button" class="inline-gps-pill" (click)="useCurrentGpsInline()">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2">
                        <circle cx="12" cy="12" r="8" />
                        <circle cx="12" cy="12" r="3" fill="#12b76a" />
                      </svg>
                      <span>Use current GPS</span>
                    </button>
                  </div>
                }

                <div class="address-divider"><span class="divider-line"></span></div>

                <!-- Destination Field -->
                <div class="address-row" (click)="activateInlineSearch('dest')">
                  <span class="addr-icon dest-icon">
                    <app-rs-icon name="map-pin" [size]="16" color="#ef4444"></app-rs-icon>
                  </span>
                  <div class="addr-text-wrap">
                    <span class="addr-label">Destination</span>
                    @if (inlineEditField() === 'dest') {
                      <input
                        #inlineDestInput
                        type="text"
                        class="inline-addr-input"
                        [(ngModel)]="inlineDestQuery"
                        (ngModelChange)="onInlineQueryChange('dest', $event)"
                        (click)="$event.stopPropagation()"
                        placeholder="Where to?"
                        aria-label="Where to?"
                      />
                    } @else {
                      <span class="addr-val" [class.placeholder]="!destAddress">
                        {{ destAddress || 'Where to?' }}
                      </span>
                    }
                  </div>
                  @if (inlineEditField() === 'dest' ? inlineDestQuery : destAddress) {
                    <button
                      type="button"
                      class="addr-clear-btn"
                      title="Clear destination"
                      (click)="clearInlineOrDest(); $event.stopPropagation()">✕</button>
                  }
                </div>

                <!-- Live Autocomplete Recommendations Dropdown -->
                @if (inlineEditField() && inlineSuggestions().length > 0) {
                  <div class="inline-suggestions-dropdown" (click)="$event.stopPropagation()">
                    @for (item of inlineSuggestions(); track item.name + (item.lat ?? 0)) {
                      <button
                        type="button"
                        class="inline-suggestion-row"
                        (click)="selectInlineSuggestion(item)">
                        <span class="sug-pin-wrap">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" [attr.stroke]="inlineEditField() === 'pickup' ? '#12b76a' : '#ef4444'" stroke-width="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                        </span>
                        <div class="sug-text">
                          <strong>{{ item.name }}</strong>
                          <span>{{ item.area || 'Pakistan' }}</span>
                        </div>
                      </button>
                    }
                  </div>
                }
              </div>

              <!-- SEATS AND GENDER PREFERENCE ROW -->
              <div class="options-row">
                <!-- Seats Stepper -->
                <div class="opt-col seats-col">
                  <span class="opt-label">Seats required</span>
                  <div class="stepper">
                    <button
                      type="button"
                      class="stepper-btn minus-btn"
                      (click)="changeSeats(-1)"
                      [disabled]="seats <= 1"
                      aria-label="Decrease seats">
                      −
                    </button>
                    <span class="stepper-val">{{ seats }}</span>
                    <button
                      type="button"
                      class="stepper-btn plus-btn"
                      (click)="changeSeats(1)"
                      [disabled]="seats >= 4"
                      aria-label="Increase seats">
                      +
                    </button>
                  </div>
                  <div class="seat-discount-hint">
                    <span>Estimated fare: PKR {{ estimatedFare() }}</span>
                  </div>
                </div>

                <!-- Gender Preference Selector (CHANGE 1) -->
                <div class="opt-col gender-col">
                  <span class="opt-label">Gender preference</span>
                  <div class="gender-dropdown-wrap">
                    <button
                      type="button"
                      class="gender-select-pill-btn"
                      [class.open]="genderDropdownOpen()"
                      (click)="toggleGenderDropdown(); $event.stopPropagation()"
                      aria-haspopup="listbox"
                      [attr.aria-expanded]="genderDropdownOpen()">
                      <span class="gender-selected-text">{{ getGenderLabel(genderPref) }}</span>
                      <svg class="chevron-down-svg" [class.rotated]="genderDropdownOpen()" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#475467" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="6 9 12 15 18 9"></polyline>
                      </svg>
                    </button>

                    <!-- Glass Dropdown Menu -->
                    <div *ngIf="genderDropdownOpen()" class="gender-dropdown-menu glass" (click)="$event.stopPropagation()">
                      <button
                        type="button"
                        class="gender-dropdown-item"
                        [class.active]="genderPref === 'Any'"
                        (click)="selectGender('Any')">
                        <span>Any</span>
                        <svg *ngIf="genderPref === 'Any'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      </button>
                      <button
                        type="button"
                        class="gender-dropdown-item"
                        [class.active]="genderPref === 'MaleOnly'"
                        (click)="selectGender('MaleOnly')">
                        <span>Male only</span>
                        <svg *ngIf="genderPref === 'MaleOnly'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      </button>
                      <button
                        type="button"
                        class="gender-dropdown-item"
                        [class.active]="genderPref === 'FemaleOnly'"
                        (click)="selectGender('FemaleOnly')">
                        <span>Women Only</span>
                        <svg *ngIf="genderPref === 'FemaleOnly'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- PAYMENT METHOD SELECTION (CHANGE 2) -->
              <div class="payment-method-section">
                <span class="opt-label">Payment method</span>
                <div class="pay-options">
                  <!-- Left Card: Cash -->
                  <div
                    class="pay-card"
                    [class.selected]="paymentMethod === 'Cash'"
                    (click)="paymentMethod = 'Cash'">
                    <div class="pay-card-left">
                      <div class="pay-svg-icon-wrap">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                          <rect x="2" y="6" width="20" height="12" rx="2"></rect>
                          <circle cx="12" cy="12" r="2"></circle>
                          <path d="M6 12h.01M18 12h.01"></path>
                        </svg>
                      </div>
                      <div class="pay-card-info">
                        <strong>Cash</strong>
                        <p>Pay driver at destination</p>
                      </div>
                    </div>
                    <div class="pay-radio" [class.on]="paymentMethod === 'Cash'"></div>
                  </div>

                  <!-- Right Card: Online payment -->
                  <div
                    class="pay-card"
                    [class.selected]="paymentMethod === 'OnlinePayment'"
                    (click)="paymentMethod = 'OnlinePayment'">
                    <div class="pay-card-left">
                      <div class="pay-svg-icon-wrap">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                          <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                          <line x1="2" y1="10" x2="22" y2="10"></line>
                          <line x1="6" y1="15" x2="10" y2="15"></line>
                        </svg>
                      </div>
                      <div class="pay-card-info">
                        <strong>Online payment</strong>
                        <p>Pay via bank or mobile wallet</p>
                      </div>
                    </div>
                    <div class="pay-radio" [class.on]="paymentMethod === 'OnlinePayment'"></div>
                  </div>
                </div>

                <!-- Route Fare Estimate -->
                <div *ngIf="destAddress" class="fare-estimate-box">
                  <div *ngIf="fareCalculating()" class="fare-calc-loading">
                    <span class="spinner-sm"></span>
                    <span>Calculating fare...</span>
                  </div>
                  <div *ngIf="!fareCalculating()" class="fare-main-row">
                    <span class="fare-estimate-label">
                      Estimated fare: <strong>PKR {{ estimatedFareMin() }}–{{ estimatedFareMax() }}</strong>
                    </span>
                    <span class="fare-route-hint">{{ estimatedDistance() }} km route</span>
                  </div>
                </div>
              </div>

              <p *ngIf="err()" class="err-banner">{{ err() }}</p>

              <!-- PRIMARY CTA BUTTON (LIVE ON-DEMAND DISPATCH) -->
              <button
                type="button"
                class="primary-search-cta"
                [disabled]="!destAddress || busy()"
                (click)="startLiveDispatch()">
                {{ busy() ? 'Finding live drivers…' : 'Book' }}
              </button>
            </div>

            <!-- ============================================================ -->
            <!-- SUB-STATE B: LIVE DISPATCH CASCADE PROGRESS (CHANGE 2 & 3)    -->
            <!-- ============================================================ -->
            <div *ngIf="bookingSubState() === 'dispatch'" class="dispatch-progress-sheet">
              <div class="dispatch-head-row">
                <div class="dispatch-title-block">
                  <div class="radar-live-pill">
                    <span class="live-pulse-dot"></span>
                    <span>6 km live search</span>
                  </div>
                  <h3 class="dispatch-title">Finding a live ride nearby...</h3>
                  <p class="dispatch-subtitle">Looking for nearby drivers...</p>
                </div>

                <!-- 30s Countdown ring -->
                <div class="dispatch-countdown-circle" [title]="'Time remaining for current driver'">
                  <svg class="countdown-svg" viewBox="0 0 36 36">
                    <path class="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#e2e8f0" stroke-width="3"/>
                    <path class="circle-fill" [attr.stroke-dasharray]="((dispatchSecondsLeft() / 30) * 100) + ', 100'" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#12b76a" stroke-width="3" stroke-linecap="round"/>
                  </svg>
                  <span class="countdown-number">00:{{ dispatchSecondsLeft() < 10 ? '0' : '' }}{{ dispatchSecondsLeft() }}</span>
                </div>
              </div>

              <!-- Driver queue indicator card -->
              <div class="dispatch-driver-card" *ngIf="currentDispatchDriver()">
                <div class="d-card-left">
                  <div class="driver-ping-av">
                    <div class="ping-ring"></div>
                    <span>{{ getInitials(currentDispatchDriver()?.driverName) }}</span>
                  </div>
                  <div class="d-card-meta">
                    <span class="driver-queue-lbl">Driver {{ (currentDriverIndex() + 1) }} of {{ totalDispatchDrivers() }}</span>
                    <strong class="d-card-name">{{ currentDispatchDriver()?.driverName }}</strong>
                    <span class="d-card-veh">{{ currentDispatchDriver()?.vehicleColor }} {{ currentDispatchDriver()?.vehicleModel }} ({{ currentDispatchDriver()?.plateNumber }})</span>
                  </div>
                </div>
                <div class="d-card-right">
                  <span class="driver-rating-badge">★ {{ currentDispatchDriver()?.rating ? currentDispatchDriver()!.rating.toFixed(1) : '5.0' }}</span>
                  <span class="driver-eta-badge">{{ currentDispatchDriver()?.etaMinutes || 3 }}m ETA</span>
                </div>
              </div>

              <!-- Live linear countdown bar -->
              <div class="dispatch-progress-bar-wrap">
                <div class="dispatch-progress-bar-fill" [style.width.%]="(dispatchSecondsLeft() / 30) * 100"></div>
              </div>

              <!-- Actions row -->
              <div class="dispatch-actions-row">
                <button
                  type="button"
                  class="btn-cancel-search"
                  (click)="cancelLiveDispatch()">
                  Cancel search
                </button>
              </div>
            </div>

            <!-- ============================================================ -->
            <!-- SUB-STATE C: TIMED OUT / ALL DECLINED EMPTY STATE             -->
            <!-- ============================================================ -->
            <div *ngIf="bookingSubState() === 'dispatchTimedOut'" class="dispatch-empty-sheet">
              <div class="empty-icon-circle">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="1.8">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  <line x1="8" y1="8" x2="14" y2="14"></line>
                  <line x1="14" y1="8" x2="8" y2="14"></line>
                </svg>
              </div>
              <h3>No available drivers accepted right now</h3>
              <p>All nearby drivers are busy right now. Try again in a moment.</p>
              <div class="empty-actions">
                <button type="button" class="btn-try-again" (click)="startLiveDispatch()">
                  Try again
                </button>
                <button type="button" class="btn-adjust-search" (click)="bookingSubState.set('inputs')">
                  Adjust pickup & destination
                </button>
              </div>
            </div>

            <!-- ============================================================ -->
            <!-- SUB-STATE D: ACCEPTED LIVE RIDE VIEW (CHANGE 4 - 100% MATCH) -->
            <!-- ============================================================ -->
            <div *ngIf="bookingSubState() === 'accepted'" class="accepted-live-sheet">
              <!-- DYNAMIC ARRIVAL HEADER & LIFECYCLE PROGRESS -->
              <div class="arrival-header-block">
                <h2 class="arrival-status-title">{{ getArrivalHeaderTitle() }}</h2>
                <p class="arrival-subtext">{{ getArrivalSubtext() }}</p>
                <div class="lifecycle-stepper" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px;">
                  <div class="lc-step" [style.background]="getStatusRank(activeRideStatus()) >= 2 ? '#ecfdf5' : '#f8fafc'" [style.border]="'1px solid ' + (getStatusRank(activeRideStatus()) >= 2 ? '#12b76a' : '#e2e8f0')" style="border-radius:10px;padding:6px 4px;text-align:center;font-size:0.72rem;font-weight:700;color:#0f172a;">Confirmed</div>
                  <div class="lc-step" [style.background]="getStatusRank(activeRideStatus()) >= 3 ? '#ecfdf5' : '#f8fafc'" [style.border]="'1px solid ' + (getStatusRank(activeRideStatus()) >= 3 ? '#12b76a' : '#e2e8f0')" style="border-radius:10px;padding:6px 4px;text-align:center;font-size:0.72rem;font-weight:700;color:#0f172a;">On the way</div>
                  <div class="lc-step" [style.background]="getStatusRank(activeRideStatus()) >= 4 ? '#ecfdf5' : '#f8fafc'" [style.border]="'1px solid ' + (getStatusRank(activeRideStatus()) >= 4 ? '#12b76a' : '#e2e8f0')" style="border-radius:10px;padding:6px 4px;text-align:center;font-size:0.72rem;font-weight:700;color:#0f172a;">Arrived</div>
                  <div class="lc-step" [style.background]="getStatusRank(activeRideStatus()) >= 5 ? '#ecfdf5' : '#f8fafc'" [style.border]="'1px solid ' + (getStatusRank(activeRideStatus()) >= 5 ? '#12b76a' : '#e2e8f0')" style="border-radius:10px;padding:6px 4px;text-align:center;font-size:0.72rem;font-weight:700;color:#0f172a;">Started</div>
                </div>
              </div>

              <!-- DRIVER IDENTITY CARD -->
              <div class="driver-identity-card">
                <div class="driver-id-left">
                  <div class="driver-name-rating">
                    <strong>{{ acceptedDriver()?.driverName || 'Kamil' }}</strong>
                    <span class="rating-star-pill">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                      </svg>
                      <span>{{ (acceptedDriver()?.rating || 5.0).toFixed(2) }}</span>
                    </span>
                  </div>
                  <div class="vehicle-model-text">
                    {{ acceptedDriver()?.vehicleColor || 'White' }} {{ acceptedDriver()?.vehicleModel || 'Suzuki Alto' }}
                  </div>
                  <div class="plate-number-badge">
                    {{ acceptedDriver()?.plateNumber || 'BRV050' }}
                  </div>
                </div>

                <div class="driver-id-right">
                  <div class="vehicle-side-graphic">
                    <svg width="86" height="42" viewBox="0 0 100 48" fill="none">
                      <path d="M12 36 L20 22 L35 15 L70 15 L82 24 L94 28 L94 36 Z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
                      <path d="M36 17 L48 17 L48 24 L24 24 Z" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
                      <path d="M52 17 L68 17 L78 24 L52 24 Z" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
                      <circle cx="28" cy="36" r="9" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
                      <circle cx="28" cy="36" r="4" fill="#ffffff"/>
                      <circle cx="78" cy="36" r="9" fill="#0f172a" stroke="#cbd5e1" stroke-width="2"/>
                      <circle cx="78" cy="36" r="4" fill="#ffffff"/>
                    </svg>
                  </div>
                  <div class="driver-photo-avatar">
                    <img *ngIf="acceptedDriver()?.profileImageUrl" [src]="acceptedDriver()!.profileImageUrl" alt="Driver" />
                    <div *ngIf="!acceptedDriver()?.profileImageUrl" class="avatar-fallback">
                      <span>{{ getInitials(acceptedDriver()?.driverName || 'Kamil') }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 4-BUTTON RESPONSIVE ACTION ROW (CHANGE 2) -->
              <div class="quick-action-grid-4">
                <!-- 1. Call -->
                <button
                  type="button"
                  class="action-grid-btn call-primary-btn"
                  (click)="triggerCallDriver()"
                  title="Call driver"
                >
                  <app-rs-icon name="phone" [size]="18" color="#ffffff"></app-rs-icon>
                  <span>Call</span>
                </button>

                <!-- 2. Chat -->
                <button
                  type="button"
                  class="action-grid-btn neutral-action-btn"
                  (click)="openDriverChat()"
                  title="Chat with driver"
                >
                  <app-rs-icon name="chat" [size]="18" color="#1e293b"></app-rs-icon>
                  <span>Chat</span>
                </button>

                <!-- 3. On my way -->
                <button
                  type="button"
                  class="action-grid-btn neutral-action-btn"
                  [class.on-my-way-sent]="onMyWaySent()"
                  [disabled]="onMyWaySent() || onMyWayLoading()"
                  (click)="notifyDriverOnMyWay()"
                  title="Notify driver you are walking to pickup"
                >
                  <app-rs-icon *ngIf="!onMyWaySent()" name="user" [size]="18" color="#1e293b"></app-rs-icon>
                  <app-rs-icon *ngIf="onMyWaySent()" name="check" [size]="18" color="#059669"></app-rs-icon>
                  <span>{{ onMyWaySent() ? 'On my way ✓' : (onMyWayLoading() ? 'Sending...' : 'On my way') }}</span>
                </button>

                <!-- 4. Safety -->
                <button
                  type="button"
                  class="action-grid-btn neutral-action-btn"
                  (click)="openSafetyModal()"
                  title="Safety actions"
                >
                  <app-rs-icon name="shield" [size]="18" color="#1e293b"></app-rs-icon>
                  <span>Safety</span>
                </button>
              </div>

              <!-- ROUTE UNAVAILABLE / RETRY BANNER -->
              <div *ngIf="activeRouteError()" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;margin-bottom:8px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:0.8rem;">
                <span>{{ activeRouteError() }}</span>
                <button type="button" (click)="recalculateActiveRideRoute(true)" style="border:1px solid #fca5a5;background:#fff;color:#991b1b;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer;">Retry</button>
              </div>

              <!-- DETAIL ROWS LIST -->
              <div class="active-detail-rows-card">
                <!-- Pickup row -->
                <div class="detail-row-item">
                  <div class="row-icon-box coral">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4">
                      <circle cx="12" cy="7" r="4"></circle>
                      <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"></path>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <span class="row-label-tiny">Pickup</span>
                    <strong class="row-value-bold">{{ pickupAddress }}</strong>
                  </div>
                  <span class="row-chevron">›</span>
                </div>

                <!-- Add stop row + saved additional stops -->
                <div class="detail-row-item clickable" (click)="openAddStopModal()">
                  <div class="row-icon-box plain">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1e293b" stroke-width="2.4">
                      <line x1="12" y1="5" x2="12" y2="19"></line>
                      <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <strong class="row-value-bold">Add stop</strong>
                    <span *ngIf="additionalStops().length > 0" class="stop-badge">{{ additionalStops().length }} additional stop(s)</span>
                  </div>
                  <span class="row-chevron">›</span>
                </div>
                <div *ngFor="let st of additionalStops(); let idx = index" class="detail-row-item" style="padding-left:44px;background:#fffbeb;border-radius:10px;margin:4px 0;padding:8px 10px 8px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
                    <span style="width:20px;height:20px;border-radius:50%;background:#f59e0b;color:#fff;font-size:0.72rem;font-weight:800;display:grid;place-items:center;flex-shrink:0;">{{ st.sequence || (idx + 1) }}</span>
                    <div style="min-width:0;">
                      <strong style="font-size:0.84rem;color:#0f172a;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{{ st.name || st.address }}</strong>
                      <span style="font-size:0.72rem;color:#64748b;">Additional Stop #{{ st.sequence || (idx + 1) }}</span>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                    <button type="button" (click)="openEditStopModal(st, $event)" [disabled]="addStopBusy()" style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 8px;font-size:0.75rem;cursor:pointer;" title="Edit stop">Edit</button>
                    <button type="button" (click)="removeAddedStop(st, $event)" [disabled]="addStopBusy()" style="border:1px solid #fecaca;background:#fef2f2;color:#dc2626;border-radius:8px;padding:4px 8px;font-size:0.75rem;cursor:pointer;" title="Remove stop">✕</button>
                  </div>
                </div>

                <!-- Destination row -->
                <div class="detail-row-item">
                  <div class="row-icon-box plain">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1e293b" stroke-width="2.2">
                      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
                      <line x1="4" y1="22" x2="4" y2="15"></line>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <span class="row-label-tiny">Destination</span>
                    <strong class="row-value-bold">{{ destAddress }}</strong>
                  </div>
                  <span class="row-chevron">›</span>
                </div>

                <!-- Payment row (CHANGE 3C) -->
                <div class="detail-row-item">
                  <div class="row-icon-box green">
                    <svg *ngIf="activePaymentMethod() !== 'OnlinePayment'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="2" y="6" width="20" height="12" rx="2"></rect>
                      <circle cx="12" cy="12" r="2"></circle>
                      <path d="M6 12h.01M18 12h.01"></path>
                    </svg>
                    <svg *ngIf="activePaymentMethod() === 'OnlinePayment'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                      <line x1="2" y1="10" x2="22" y2="10"></line>
                      <line x1="6" y1="15" x2="10" y2="15"></line>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <strong class="row-value-bold">
                      {{ activePaymentMethod() === 'OnlinePayment' ? 'Online payment: PKR ' + activeRideFare() : 'Cash: PKR ' + activeRideFare() }}
                    </strong>
                    <span *ngIf="sharedPassengerCount() > 1" style="font-size:0.74rem;color:#059669;font-weight:600;">
                      Your share ({{ sharedPassengerCount() }} passengers sharing)
                    </span>
                  </div>
                </div>

                <!-- Keep Remaining Seats Empty / Shared Seat Lock Row -->
                <div class="detail-row-item" style="flex-direction:column;align-items:stretch;gap:6px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div>
                      <strong class="row-value-bold" style="display:block;font-size:0.86rem;">
                        {{ remainingSeatsLocked() ? 'Remaining Seats Locked' : 'Keep Remaining Seats Empty' }}
                      </strong>
                      <span style="font-size:0.73rem;color:#64748b;">
                        @if (seatLockStatus() === 'Active') {
                          Remaining seats are locked for your shared journey.
                        } @else if (seatLockStatus() === 'PendingDriverApproval') {
                          Waiting for driver approval to lock remaining seats.
                        } @else if (seatLockStatus() === 'PendingConsent') {
                          Waiting for co-passengers to agree to keep seats empty.
                        } @else if (seatLockStatus() === 'Declined') {
                          Request was declined. Remaining seats stay open.
                        } @else {
                          Request driver & co-passengers to keep empty seats unbooked.
                        }
                      </span>
                    </div>
                    <button
                      *ngIf="seatLockStatus() !== 'Active' && seatLockStatus() !== 'PendingDriverApproval' && seatLockStatus() !== 'PendingConsent'"
                      type="button"
                      (click)="requestSeatLock()"
                      [disabled]="seatLockBusy()"
                      style="border:1px solid #059669;background:#ecfdf5;color:#047857;border-radius:999px;padding:6px 12px;font-size:0.74rem;font-weight:700;cursor:pointer;white-space:nowrap;">
                      Request Lock
                    </button>
                    <button
                      *ngIf="seatLockStatus() === 'Active' || seatLockStatus() === 'PendingDriverApproval'"
                      type="button"
                      (click)="withdrawSeatLock()"
                      [disabled]="seatLockBusy()"
                      style="border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:999px;padding:6px 12px;font-size:0.74rem;font-weight:700;cursor:pointer;white-space:nowrap;">
                      Withdraw
                    </button>
                  </div>
                  <div *ngIf="seatLockStatus() === 'PendingConsent'" style="display:flex;gap:8px;">
                    <button type="button" (click)="respondSeatLockConsent(true)" [disabled]="seatLockBusy()" style="flex:1;padding:6px 10px;border-radius:8px;border:none;background:#12b76a;color:#fff;font-size:0.76rem;font-weight:700;cursor:pointer;">Agree to Keep Empty</button>
                    <button type="button" (click)="respondSeatLockConsent(false)" [disabled]="seatLockBusy()" style="flex:1;padding:6px 10px;border-radius:8px;border:1px solid #fecaca;background:#fef2f2;color:#dc2626;font-size:0.76rem;font-weight:700;cursor:pointer;">Decline</button>
                  </div>
                </div>

                <!-- Share live location row with toggle (CHANGE 3) -->
                <div class="detail-row-item toggle-row">
                  <div class="row-icon-box plain">
                    <app-rs-icon name="map-pin" [size]="18" color="#12b76a"></app-rs-icon>
                  </div>
                  <div class="row-text-col">
                    <span class="row-toggle-title">Share my location with driver</span>
                    <span class="live-sharing-subtext"
                          [style.color]="shareLocationWithDriver() ? '#027a48' : (locationShareStatus().includes('Denied') || locationShareStatus().includes('Unavailable') ? '#dc2626' : '#64748b')">
                      @if (shareLocationWithDriver() && acceptedDriver()?.driverName) {
                        Sharing live location with {{ acceptedDriver()?.driverName }}
                      } @else {
                        {{ locationShareStatus() }}
                      }
                    </span>
                  </div>
                  <label class="switch-control">
                    <input type="checkbox" [checked]="shareLocationWithDriver()" (change)="toggleShareLocation()">
                    <span class="switch-slider"></span>
                  </label>
                </div>

                <!-- Carrier and details row -->
                <div class="detail-row-item clickable" (click)="openCarrierModal()">
                  <div class="row-icon-box plain">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2.2">
                      <circle cx="12" cy="12" r="10"></circle>
                      <line x1="12" y1="16" x2="12" y2="12"></line>
                      <line x1="12" y1="8" x2="12.01" y2="8"></line>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <strong class="row-value-bold">Carrier and details</strong>
                    <span class="row-sub-text">TECH HUT(SMC-PRIVATE) LIMITED</span>
                  </div>
                  <span class="row-chevron">›</span>
                </div>

                <!-- Cancel ride row -->
                <div class="detail-row-item clickable cancel-row" (click)="openCancelRideModal()">
                  <div class="row-icon-box red-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2.2">
                      <circle cx="12" cy="12" r="10"></circle>
                      <line x1="15" y1="9" x2="9" y2="15"></line>
                      <line x1="9" y1="9" x2="15" y2="15"></line>
                    </svg>
                  </div>
                  <div class="row-text-col">
                    <strong class="row-cancel-text">Cancel ride</strong>
                  </div>
                  <span class="row-chevron red-chevron">›</span>
                </div>
              </div>
            </div>

            <!-- RESULTS CONTAINER (CHANGE 2) -->
            <div *ngIf="sheetState() === 'results'" class="results-container">
              <div class="results-header">
                <div class="res-title-wrap">
                  <h3>{{ sortedResults().length }} drivers found near you</h3>
                  <span class="radius-pill">within 6 km</span>
                </div>
                <button type="button" class="btn-text-sm" (click)="resetSearch()">← Adjust search</button>
              </div>

              <!-- Sort Bar -->
              <div class="sort-bar">
                <button type="button" class="sort-pill" [class.on]="selectedSort() === 'best'" (click)="selectedSort.set('best')">Best match</button>
                <button type="button" class="sort-pill" [class.on]="selectedSort() === 'nearest'" (click)="selectedSort.set('nearest')">Nearest</button>
                <button type="button" class="sort-pill" [class.on]="selectedSort() === 'cheapest'" (click)="selectedSort.set('cheapest')">Cheapest</button>
              </div>

              <!-- Busy Spinner -->
              <div *ngIf="busy()" class="searching-state">
                <div class="spinner"></div>
                <p>Finding rides on your route…</p>
              </div>

              <!-- Empty State (No emojis) -->
              <div *ngIf="!busy() && results().length === 0" class="empty-state">
                <div class="empty-icon-wrap">
                  <app-rs-icon name="search" [size]="28" color="#64748b"></app-rs-icon>
                </div>
                <h4>No rides found within 6 km</h4>
                <p>No drivers on this route right now. Try another spot or check back soon.</p>
                <button type="button" class="btn primary btn-sm" (click)="searchRides()">Try Again</button>
              </div>

              <!-- Results Cards List -->
              <div *ngIf="!busy() && results().length > 0" class="results-list">
                <article
                  *ngFor="let ride of sortedResults()"
                  class="ride-card"
                  [class.selected]="selectedRideId() === ride.id"
                  (click)="selectRideCard(ride)">
                  <div class="ride-card-main">
                    <div class="driver-av">{{ getInitials(ride.driverName) }}</div>
                    <div class="driver-details">
                      <div class="driver-row">
                        <strong class="d-name">{{ ride.driverName }}</strong>
                        <span class="d-rating">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                          </svg>
                          {{ ride.driverRating ? ride.driverRating.toFixed(1) : '5.0' }}
                        </span>
                        <span *ngIf="ride.isVerified !== false" class="v-badge">✓ Verified</span>
                      </div>
                      <p class="veh-info">
                        {{ ride.vehicleInfo || 'Suzuki Alto' }}
                        <span *ngIf="ride.selectedViaRouteLabel" class="via-corridor-highlight">· {{ ride.selectedViaRouteLabel }}</span>
                      </p>

                      <!-- CHANGE 2B: Visual Seat & Co-Rider Transparency Grid -->
                      <div class="seat-transparency-grid">
                        <span class="seat-count-headline" style="font-size:12px;font-weight:700;color:#0f172a;display:block;margin-bottom:4px;">
                          {{ ride.availableSeats }} of {{ ride.totalSeats || 4 }} seats available
                        </span>
                        <div class="seat-slots-row">
                          <span
                            *ngFor="let slot of getSeatSlots(ride)"
                            class="seat-slot-badge"
                            [class.is-booked]="slot.isBooked"
                            [class.is-female]="slot.gender === 'Female'"
                            [class.is-male]="slot.gender === 'Male'">
                            <svg *ngIf="!slot.isBooked" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5">
                              <circle cx="12" cy="12" r="10"></circle>
                            </svg>
                            <svg *ngIf="slot.isBooked" width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"></path>
                            </svg>
                            <span>{{ slot.label }}</span>
                          </span>
                        </div>
                        <span class="seat-breakdown-caption">{{ getSeatBreakdownCaption(ride) }}</span>
                      </div>

                      <div class="ride-tags">
                        <span class="tag route-tag">
                          <app-rs-icon name="map-pin" [size]="12" color="#64748b"></app-rs-icon>
                          {{ ride.sourceAddress || pickupAddress || 'Faizabad' }} → {{ ride.destinationAddress || destAddress }} · {{ ride.distanceKm || estimatedDistance() }} km
                        </span>
                      </div>
                    </div>

                    <div class="fare-col">
                      <span class="fare-amt">PKR ~{{ ride.estimatedFare || estimatedFare() }}</span>
                      <span class="fare-sub">Est. fare</span>
                    </div>
                  </div>

                  <div class="ride-card-footer">
                    <div class="result-card-bottom-info">
                      <span class="departure-time">
                        <app-rs-icon name="clock" [size]="12" color="#64748b"></app-rs-icon>
                        Departs 08:00 AM ±15 min
                      </span>
                      <span class="payment-method-badge">
                        <app-rs-icon name="credit-card" [size]="12" color="#059669"></app-rs-icon>
                        {{ paymentMethod === 'OnlinePayment' ? 'Online payment' : 'Cash payment' }}
                      </span>
                    </div>
                    <div class="result-action-btns">
                      <button
                        type="button"
                        class="btn ghost view-map-btn"
                        (click)="viewOnMap(ride); $event.stopPropagation()">
                        View on map
                      </button>
                      <button
                        type="button"
                        class="btn primary request-seat-btn"
                        [disabled]="bookingBusy() || (ride.availableSeats != null && ride.availableSeats < seats)"
                        (click)="requestSeatFromCard(ride); $event.stopPropagation()">
                        Request seat
                      </button>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- FULL ADDRESS SEARCH OVERLAY VIEW -->
      <div *ngIf="searchViewOpen()" class="search-overlay-view">
        <header class="search-overlay-head">
          <button type="button" class="overlay-back-btn" (click)="closeAddressSearch()">←</button>
          <div class="search-input-box">
            <input
              type="text"
              class="search-text-input"
              [(ngModel)]="searchQuery"
              (ngModelChange)="onSearchQueryChange()"
              [placeholder]="activeSearchField === 'pickup' ? 'Enter pickup place in Twin Cities…' : 'Where to in Twin Cities?'"
              autofocus />
            <button *ngIf="searchQuery" type="button" class="input-clear-btn" (click)="searchQuery = ''; onSearchQueryChange()">✕</button>
          </div>
        </header>

        <div class="search-overlay-body">
          <div *ngIf="activeSearchField === 'pickup'" class="current-loc-row" (click)="selectCurrentLocation()">
            <span class="loc-pin-icon">
              <app-rs-icon name="navigation" [size]="18" color="#12b76a"></app-rs-icon>
            </span>
            <div>
              <strong>Use my current location</strong>
              <p class="loc-sub">GPS auto-detected</p>
            </div>
          </div>

          <div class="section-title-row">
            <span>Suggested Twin Cities places</span>
          </div>

          <div class="places-list">
            <div *ngFor="let p of placeSuggestions()" class="place-item" (click)="selectPlace(p)">
              <span class="place-pin">
                <app-rs-icon name="map-pin" [size]="16" color="#64748b"></app-rs-icon>
              </span>
              <div class="place-info">
                <strong class="place-title">{{ p.name }}</strong>
                <span class="place-sub">{{ p.area }} · {{ p.category }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- CONFIRM BOOKING MODAL -->
      <div *ngIf="pendingBookingRide()" class="modal-backdrop" (click)="pendingBookingRide.set(null)">
        <div class="confirm-modal-sheet" (click)="$event.stopPropagation()">
          <div class="modal-drag-handle"></div>
          <div class="confirm-modal-header">
            <h3>Confirm your ride</h3>
            <button type="button" class="btn-close-round" (click)="pendingBookingRide.set(null)">✕</button>
          </div>

          <div class="confirm-driver-card">
            <div class="confirm-driver-av">{{ getInitials(pendingBookingRide()!.driverName) }}</div>
            <div class="confirm-driver-text">
              <strong>{{ pendingBookingRide()!.driverName }}</strong>
              <span>{{ pendingBookingRide()!.vehicleInfo || 'Toyota Corolla' }} ({{ pendingBookingRide()!.vehicleType || 'Car' }})</span>
            </div>
          </div>

          <div class="confirm-route-summary">
            <div class="c-route-point">
              <span class="c-dot green">●</span>
              <span>{{ pickupAddress || 'Faizabad Interchange, Islamabad' }}</span>
            </div>
            <div class="c-route-point">
              <span class="c-dot red">
                <app-rs-icon name="map-pin" [size]="14" color="#ef4444"></app-rs-icon>
              </span>
              <span>{{ destAddress || pendingBookingRide()!.destinationAddress }}</span>
            </div>
            <div class="c-route-dist">{{ estimatedDistance() || pendingBookingRide()!.distanceKm || 7.6 }} km</div>
          </div>

          <div class="confirm-specs-grid">
            <div class="spec-cell">
              <small>Departure</small>
              <strong>08:00 AM ±15 min</strong>
            </div>
            <div class="spec-cell">
              <small>Seats</small>
              <strong>{{ seats }} seat{{ seats > 1 ? 's' : '' }}</strong>
            </div>
            <div class="spec-cell">
              <small>Gender</small>
              <strong>{{ genderPref === 'FemaleOnly' ? 'Women only' : genderPref === 'MaleOnly' ? 'Men only' : 'Any' }}</strong>
            </div>
            <div class="spec-cell">
              <small>Payment</small>
              <strong>{{ paymentMethod === 'OnlinePayment' ? 'Online payment' : 'Cash' }}</strong>
            </div>
          </div>

          <div class="confirm-fare-highlight">
            <span>Estimated Fare</span>
            <strong>PKR {{ estimatedFareMin() }}–{{ estimatedFareMax() }}</strong>
          </div>

          <div class="confirm-actions-row">
            <button type="button" class="btn btn-outline" (click)="pendingBookingRide.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary-confirm" [disabled]="bookingBusy()" (click)="confirmAndBook(pendingBookingRide()!)">
              {{ bookingBusy() ? 'Confirming…' : 'Confirm & Book →' }}
            </button>
          </div>
        </div>
      </div>

      <!-- SUCCESS BOOKING MODAL -->
      <div *ngIf="bookingSuccessModal()" class="modal-backdrop">
        <div class="booking-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-success-icon">✓</div>
          <h2>Ride requested!</h2>
          <div class="modal-route">
            <strong>{{ pickupAddress || 'Faizabad' }} → {{ destAddress || 'F-10 Markaz' }}</strong>
          </div>
          <p class="modal-note">
            Your request has been sent to the driver. You will be alerted as soon as they confirm!
          </p>
          <div class="modal-actions">
            <button type="button" class="btn primary modal-btn" (click)="goToMyRides()">
              View rides
            </button>
            <button type="button" class="btn outline modal-btn" (click)="findAnotherRide()">
              Book another
            </button>
          </div>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- CHANGE 5B: RIDE COMPLETED & 5-STAR RATING MODAL -->
      <!-- ============================================== -->
      <div *ngIf="showRatingModal()" class="modal-backdrop" (click)="skipRideRating()">
        <div class="booking-modal-card" style="max-width: calc(100vw - 24px); box-sizing: border-box;" (click)="$event.stopPropagation()">
          <div class="modal-success-icon" style="background:#ecfdf3;color:#12b76a;">
            <app-rs-icon name="check-circle" [size]="32" color="#12b76a"></app-rs-icon>
          </div>
          <h2 style="margin:8px 0 4px;">Your ride is completed!</h2>
          <p class="modal-note" style="margin-bottom:10px;">
            {{ completedRideSummary()?.driverName }} · {{ completedRideSummary()?.route }}<br/>
            <strong>PKR {{ completedRideSummary()?.fare || 180 }}</strong> ({{ completedRideSummary()?.paymentMethod }})
          </p>

          <div style="display:flex;justify-content:center;gap:6px;margin:10px 0;">
            <button
              *ngFor="let s of [1,2,3,4,5]"
              type="button"
              (click)="ratingStars.set(s)"
              style="width:44px;height:44px;border-radius:50%;border:1px solid #e2e8f0;background:#fff;display:grid;place-items:center;cursor:pointer;">
              <app-rs-icon name="star" [size]="22" [color]="s <= ratingStars() ? '#f59e0b' : '#cbd5e1'"></app-rs-icon>
            </button>
          </div>
          <div style="font-weight:700;font-size:13px;color:#067647;margin-bottom:10px;">
            {{ getRatingLabel(ratingStars()) }}
          </div>

          <div style="text-align:left;margin-bottom:12px;">
            <label style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:4px;">
              Leave a comment or message for your driver
            </label>
            <textarea
              [(ngModel)]="ratingComment"
              maxlength="300"
              rows="3"
              placeholder="Share your experience about the ride, punctuality, or vehicle..."
              style="width:100%;box-sizing:border-box;padding:10px;border-radius:12px;border:1px solid #cbd5e1;font-family:inherit;font-size:13px;"></textarea>
          </div>

          <div class="modal-actions">
            <button type="button" class="btn primary modal-btn" [disabled]="ratingSubmitting()" (click)="submitRideRating()" style="min-height:44px;">
              {{ ratingSubmitting() ? 'Submitting...' : 'Submit Rating' }}
            </button>
            <button type="button" class="btn outline modal-btn" (click)="skipRideRating()" style="min-height:44px;">
              Skip
            </button>
          </div>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- MODAL 1: ADD STOP MODAL (CHANGE 4)             -->
      <!-- ============================================== -->
      <div *ngIf="showAddStopModal()" class="modal-backdrop" (click)="closeAddStopModal()">
        <div class="add-stop-modal-sheet" (click)="$event.stopPropagation()">
          <div class="modal-drag-handle"></div>
          <div class="confirm-modal-header">
            <h3>{{ editingStopId() ? 'Update stop' : 'Add stop' }}</h3>
            <button type="button" class="btn-close-round" (click)="closeAddStopModal()">✕</button>
          </div>
          <p class="modal-sub-p">Add a stop along your route</p>
          <p *ngIf="addStopError()" style="color:#dc2626;background:#fef2f2;border:1px solid #fecaca;padding:8px 12px;border-radius:10px;font-size:0.82rem;margin:8px 0;">{{ addStopError() }}</p>
          <div class="search-input-box" style="margin: 12px 0;">
            <input
              type="text"
              class="search-text-input"
              [(ngModel)]="addStopQuery"
              placeholder="Search Twin Cities stop location…"
              (ngModelChange)="onAddStopQueryChange()" />
          </div>
          <div class="places-list">
            <div *ngFor="let p of addStopSuggestions()" class="place-item" [style.opacity]="addStopBusy() ? '0.6' : '1'" (click)="selectAddStop(p)">
              <span class="place-pin">
                <app-rs-icon name="map-pin" [size]="16" color="#64748b"></app-rs-icon>
              </span>
              <div class="place-info">
                <strong class="place-title">{{ p.name }}</strong>
                <span class="place-sub">{{ p.area }} · {{ p.category }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- MODAL 2: CARRIER AND DETAILS MODAL (CHANGE 4)  -->
      <!-- ============================================== -->
      <div *ngIf="showCarrierModal()" class="modal-backdrop" (click)="closeCarrierModal()">
        <div class="carrier-modal-sheet" (click)="$event.stopPropagation()">
          <div class="modal-drag-handle"></div>
          <div class="confirm-modal-header">
            <h3>Carrier and trip details</h3>
            <button type="button" class="btn-close-round" (click)="closeCarrierModal()">✕</button>
          </div>
          <div class="carrier-details-body">
            <div class="c-info-card">
              <span class="c-badge-pill">Verified Partner</span>
              <h4>TECH HUT(SMC-PRIVATE) LIMITED</h4>
              <p>Registration No: 0219481 · Registered Transport Partner</p>
            </div>
            <div class="carrier-grid">
              <div class="c-grid-item">
                <small>Driver Name</small>
                <strong>{{ acceptedDriver()?.driverName || 'Kamil Khan' }}</strong>
              </div>
              <div class="c-grid-item">
                <small>Driver Rating</small>
                <strong>★ {{ (acceptedDriver()?.rating || 5.0).toFixed(2) }} (100% verified)</strong>
              </div>
              <div class="c-grid-item">
                <small>CNIC Verification</small>
                <strong class="verified-status-text">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                  Verified (61101-*******-1)
                </strong>
              </div>
              <div class="c-grid-item">
                <small>Driving License</small>
                <strong class="verified-status-text">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                  Verified & Active (LTV)
                </strong>
              </div>
              <div class="c-grid-item">
                <small>Vehicle Registration</small>
                <strong class="plate-highlight">{{ acceptedDriver()?.vehicleColor || 'White' }} {{ acceptedDriver()?.vehicleModel || 'Suzuki Alto' }} · {{ acceptedDriver()?.plateNumber || 'BRV050' }}</strong>
              </div>
              <div class="c-grid-item">
                <small>Trip ID</small>
                <strong>{{ activeLiveRideId() ? activeLiveRideId()!.slice(0, 8).toUpperCase() : 'RS-PK-8910' }}</strong>
              </div>
              <div class="c-grid-item full-width">
                <small>Boarding OTP</small>
                <strong class="otp-highlight">{{ activeBoardingOtp() || '7912' }}</strong>
              </div>
            </div>
            <button type="button" class="btn-primary-pill" (click)="closeCarrierModal()">Done</button>
          </div>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- MODAL 3: CANCEL RIDE MODAL (CHANGE 4)          -->
      <!-- ============================================== -->
      <div *ngIf="showCancelRideModal()" class="modal-backdrop" (click)="closeCancelRideModal()">
        <div class="cancel-modal-sheet" (click)="$event.stopPropagation()">
          <div class="modal-drag-handle"></div>
          <div class="cancel-modal-head">
            <div class="cancel-warning-icon">
              <app-rs-icon name="x" [size]="20" color="#dc2626"></app-rs-icon>
            </div>
            <h3>Cancel this ride?</h3>
            <p>Your driver {{ acceptedDriver()?.driverName || 'Kamil' }} is already on the way.</p>
          </div>

          <!-- Quick reason chips -->
          <div class="cancel-chips-label">SELECT A REASON</div>
          <div class="cancel-chips-container">
            @for (opt of cancelReasonOptions; track opt) {
              <button
                type="button"
                class="cancel-chip-btn"
                [class.active]="selectedCancelReason === opt"
                (click)="selectedCancelReason = opt"
              >
                {{ opt }}
              </button>
            }
          </div>

          <!-- Custom note textarea (max 300 chars) -->
          <div class="cancel-note-group">
            <label class="cancel-note-label">Add a note (optional)</label>
            <textarea
              class="cancel-note-textarea"
              [(ngModel)]="cancelCustomNote"
              maxlength="300"
              rows="3"
              placeholder="Tell driver or team why you need to cancel..."
            ></textarea>
            <div class="cancel-char-count">{{ cancelCustomNote.length }}/300</div>
          </div>

          <div class="cancel-actions-row">
            <button type="button" class="btn-keep-ride" (click)="closeCancelRideModal()">Keep ride</button>
            <button type="button" class="btn-confirm-cancel" (click)="confirmCancelRide()">Cancel ride</button>
          </div>
        </div>
      </div>

      <!-- ============================================== -->
      <!-- MODAL 4: SAFETY QUICK-SHEET MODAL (CHANGE 2)   -->
      <!-- ============================================== -->
      <div *ngIf="showSafetyModal()" class="modal-backdrop" (click)="closeSafetyModal()">
        <div class="safety-modal-sheet" (click)="$event.stopPropagation()">
          <div class="modal-drag-handle"></div>
          <div class="safety-modal-head">
            <div class="safety-icon-circle">
              <app-rs-icon name="shield" [size]="24" color="#12b76a"></app-rs-icon>
            </div>
            <h3>Safety tools</h3>
            <p>Quick safety tools, available 24/7.</p>
          </div>

          <div class="safety-options-list">
            <!-- Immediate SOS -->
            <button type="button" class="safety-option-card sos-card" (click)="triggerSos()">
              <div class="safety-opt-icon sos">
                <app-rs-icon name="alert-triangle" [size]="20" color="#ef4444"></app-rs-icon>
              </div>
              <div class="safety-opt-text">
                <strong>Emergency SOS</strong>
                <span>Alert our 24/7 safety team</span>
              </div>
              <span class="safety-opt-arrow">›</span>
            </button>

            <!-- Share trip details -->
            <button type="button" class="safety-option-card" (click)="shareTripDetails()">
              <div class="safety-opt-icon share">
                <app-rs-icon name="route" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <div class="safety-opt-text">
                <strong>Share trip details</strong>
                <span>Send your live trip link to family</span>
              </div>
              <span class="safety-opt-arrow">›</span>
            </button>

            <!-- Police 15 -->
            <a href="tel:15" class="safety-option-card">
              <div class="safety-opt-icon call">
                <app-rs-icon name="phone" [size]="20" color="#2563eb"></app-rs-icon>
              </div>
              <div class="safety-opt-text">
                <strong>Call Police (15)</strong>
                <span>Direct emergency call to Pakistan Police</span>
              </div>
              <span class="safety-opt-arrow">›</span>
            </a>

            <!-- Ambulance 1122 -->
            <a href="tel:1122" class="safety-option-card">
              <div class="safety-opt-icon rescue">
                <app-rs-icon name="phone" [size]="20" color="#dc2626"></app-rs-icon>
              </div>
              <div class="safety-opt-text">
                <strong>Call Rescue (1122)</strong>
                <span>Emergency medical and ambulance services</span>
              </div>
              <span class="safety-opt-arrow">›</span>
            </a>
          </div>

          <button type="button" class="btn-cancel-safety" (click)="closeSafetyModal()">Close</button>
        </div>
      </div>

      <!-- DESKTOP PHONE COPY MODAL -->
      <div *ngIf="showPhoneCopyModal()" class="modal-backdrop" (click)="showPhoneCopyModal.set(false)">
        <div class="phone-copy-modal glass" (click)="$event.stopPropagation()">
          <div class="pcm-head">
            <app-rs-icon name="phone" [size]="20" color="#12b76a"></app-rs-icon>
            <h3>Driver contact</h3>
          </div>
          <p class="pcm-sub">Contact {{ acceptedDriver()?.driverName || 'driver' }} directly:</p>
          <div class="pcm-num-box">
            <strong>{{ driverPhoneToCopy() }}</strong>
            <button type="button" class="btn-copy-num" (click)="copyDriverPhone()">Copy number</button>
          </div>
          <button type="button" class="btn-close-pcm" (click)="showPhoneCopyModal.set(false)">Close</button>
        </div>
      </div>

      <!-- INLINE TOAST ALERT -->
      <div *ngIf="toastMessage()" class="glass-toast-alert">
        <app-rs-icon name="check" [size]="16" color="#12b76a"></app-rs-icon>
        <span>{{ toastMessage() }}</span>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      height: 100dvh;
      width: 100%;
      overflow: hidden;
      position: relative;
      font-family: inherit;
    }

    .find-ride-viewport {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }

    /* FULL MAP IN BACKGROUND */
    .map-bg {
      position: absolute;
      inset: 0;
      z-index: 1;
      width: 100%;
      height: 100%;
      background: #e5e7eb;
    }

    /* TOP BAR (Glass Style) */
    .map-top-bar {
      position: absolute;
      top: 1rem;
      left: 1rem;
      right: 1rem;
      z-index: 15;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.95);
      border-radius: 999px;
      padding: 0.45rem 0.85rem;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.08);
      max-width: 500px;
    }

    .brand-group {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .brand-wordmark {
      font-size: 1.15rem;
      font-weight: 900;
      color: #12b76a;
      letter-spacing: -0.03em;
      line-height: 1.1;
    }

    .dot-brand {
      color: #0f172a;
    }

    .pickup-quick-pill {
      background: none;
      border: none;
      padding: 0;
      display: flex;
      align-items: center;
      gap: 3px;
      font-size: 0.78rem;
      color: #475569;
      cursor: pointer;
      font-weight: 600;
    }

    .pickup-pin {
      font-size: 0.75rem;
    }

    .pickup-text {
      max-width: 170px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .pickup-chevron {
      color: #94a3b8;
      font-weight: 700;
    }

    .menu-circle-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1px solid #e5e7eb;
      background: #ffffff;
      display: grid;
      place-items: center;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0,0,0,0.06);
      transition: background 0.15s;
    }

    .menu-circle-btn:active {
      background: #f3f4f6;
    }

    /* MAP FLOATING BUTTONS */
    .map-circle-btn {
      position: absolute;
      z-index: 12;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.9);
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.14);
      color: #0f172a;
      display: grid;
      place-items: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .map-circle-btn:active {
      transform: scale(0.94);
    }

    .back-btn {
      top: 5rem;
      left: 1rem;
    }

    .locate-btn {
      bottom: 300px;
      right: 1rem;
      transition: bottom 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .state-booking .locate-btn {
      bottom: calc(88dvh + 15px);
    }

    /* ENABLE LOCATION CHIP */
    .enable-loc-chip {
      position: absolute;
      top: 5rem;
      left: 50%;
      transform: translateX(-50%);
      z-index: 14;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 0.4rem 1rem;
      font-size: 0.8rem;
      font-weight: 600;
      color: #0284c7;
      box-shadow: 0 2px 10px rgba(0,0,0,0.08);
      cursor: pointer;
      white-space: nowrap;
    }

    /* ACTIVE RIDE BANNER */
    .active-ride-banner {
      position: absolute;
      top: 1rem;
      left: 1rem;
      right: 1rem;
      z-index: 14;
      max-width: 500px;
      border-radius: 16px;
      padding: 0.75rem 1rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      box-shadow: 0 6px 20px rgba(0,0,0,0.12);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      animation: slideDown 0.3s ease;
    }

    @keyframes slideDown {
      from { transform: translateY(-10px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }

    .banner-body {
      display: flex;
      align-items: center;
      gap: 0.65rem;
    }

    .banner-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .banner-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .banner-status {
      font-size: 0.85rem;
      font-weight: 700;
      line-height: 1.25;
    }

    .banner-eta {
      font-size: 0.76rem;
      opacity: 0.85;
      line-height: 1.2;
    }

    .banner-link {
      font-size: 0.8rem;
      font-weight: 700;
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.9);
      color: #0369a1;
      border: 1px solid rgba(2, 132, 199, 0.2);
    }

    /* Status Color Variants */
    .status-amber {
      background: #fffbeb;
      border: 1.5px solid #fde68a;
      color: #92400e;
    }
    .status-amber .banner-dot { background: #f59e0b; }
    .status-amber .banner-link { color: #b45309; }

    .status-green {
      background: #ecfdf5;
      border: 1.5px solid #a7f3d0;
      color: #065f46;
    }
    .status-green .banner-dot { background: #12b76a; }
    .status-green .banner-link { color: #047857; }

    .status-blue {
      background: #eff6ff;
      border: 1.5px solid #bfdbfe;
      color: #1e40af;
    }
    .status-blue .banner-dot { background: #3b82f6; }
    .status-blue .banner-link { color: #1d4ed8; }

    .status-pulsing-blue {
      background: #eff6ff;
      border: 1.5px solid #93c5fd;
      color: #1e3a8a;
    }
    .status-pulsing-blue .banner-dot {
      background: #2563eb;
      animation: pulse 1.5s infinite;
    }
    .status-pulsing-blue .banner-link { color: #1e40af; }

    @keyframes pulse {
      0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.7); }
      70% { transform: scale(1.15); box-shadow: 0 0 0 8px rgba(37, 99, 235, 0); }
      100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
    }

    /* SLIDE-OVER QUICK MENU */
    .menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: rgba(15, 23, 42, 0.4);
      backdrop-filter: blur(4px);
      display: flex;
      justify-content: flex-end;
    }

    .menu-drawer {
      width: 280px;
      height: 100%;
      background: #ffffff;
      padding: 1.5rem;
      box-shadow: -4px 0 24px rgba(0,0,0,0.15);
      animation: slideLeft 0.25s ease;
    }

    @keyframes slideLeft {
      from { transform: translateX(100%); }
      to { transform: translateX(0); }
    }

    .drawer-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 1.5rem;
      padding-bottom: 0.75rem;
      border-bottom: 1px solid #f1f5f9;
    }

    .drawer-header h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }

    .close-menu-btn {
      background: none;
      border: none;
      font-size: 1.25rem;
      cursor: pointer;
      color: #64748b;
    }

    .drawer-nav {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .drawer-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      border-radius: 12px;
      color: #334155;
      font-weight: 600;
      text-decoration: none;
      transition: background 0.15s;
    }

    .drawer-item:hover, .drawer-item.active {
      background: #f0fdf4;
      color: #12b76a;
    }

    /* BOTTOM SHEET */
    .bottom-sheet {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 20;
      background: #ffffff;
      border-radius: 24px 24px 0 0;
      box-shadow: 0 -8px 32px rgba(15, 23, 42, 0.12);
      max-height: 52dvh;
      display: flex;
      flex-direction: column;
      transition: max-height 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .bottom-sheet.is-booking-mode {
      max-height: calc(100dvh - 72px);
    }

    .bottom-sheet.is-accepted-mode {
      height: 48dvh !important;
      max-height: 48dvh !important;
      overflow: hidden !important;
      transition: height 0.35s cubic-bezier(0.16, 1, 0.3, 1), max-height 0.35s cubic-bezier(0.16, 1, 0.3, 1) !important;
      box-shadow: 0 -8px 32px rgba(15, 23, 42, 0.16) !important;
    }

    .bottom-sheet.is-accepted-mode.is-accepted-expanded {
      height: 82dvh !important;
      max-height: 82dvh !important;
    }

    .bottom-sheet.is-results-mode {
      max-height: calc(100dvh - 72px);
    }

    .sheet-handle-bar {
      width: 100%;
      height: 22px;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex-shrink: 0;
    }

    .drag-handle-pill {
      width: 40px;
      height: 4px;
      border-radius: 999px;
      background: #d1d5db;
    }

    .sheet-scroll-container {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 0.5rem 16px calc(76px + env(safe-area-inset-bottom) + 24px) 16px;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
      -ms-overflow-style: none;
    }
    .sheet-scroll-container::-webkit-scrollbar {
      display: none;
    }

    /* 1. PICKUP CURRENT LOCATION BOX */
    .pickup-current-box {
      height: 48px;
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 14px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      margin-bottom: 12px;
      transition: all 0.2s ease;
      box-sizing: border-box;
    }
    .pickup-current-box:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .pickup-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .pickup-green-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #12b76a;
      flex-shrink: 0;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.2);
    }
    .pickup-text-col {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .pickup-tiny-lbl {
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
      line-height: 1.1;
    }
    .pickup-bold-addr {
      font-size: 14px;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 240px;
    }
    .pickup-chevron {
      font-size: 18px;
      color: #94a3b8;
      font-weight: 600;
      margin-left: 8px;
    }

    /* STATE 1: (a) WHERE TO BAR */
    .where-to-pill-btn {
      width: 100%;
      height: 56px;
      background: #f3f4f6;
      border: 1.5px solid #e5e7eb;
      border-radius: 16px;
      padding: 0 10px 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.03);
      transition: all 0.2s ease;
      box-sizing: border-box;
      margin-bottom: 12px;
    }

    .where-to-pill-btn:hover {
      background: #eef2f6;
      border-color: #d1d5db;
    }

    .where-car-icon {
      display: grid;
      place-items: center;
      margin-right: 0.65rem;
    }

    .where-title {
      flex: 1;
      font-size: 1.05rem;
      font-weight: 700;
      color: #111827;
      text-align: left;
    }

    .where-arrow-circle {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: #12b76a;
      display: grid;
      place-items: center;
      box-shadow: 0 2px 8px rgba(18, 183, 106, 0.35);
      flex-shrink: 0;
    }

    /* STATE 1: (b) RECENT DESTINATIONS */
    .recent-dest-section {
      margin-bottom: 1.25rem;
    }

    .section-label-row {
      margin-bottom: 0.65rem;
    }

    .section-subheading {
      font-size: 0.78rem;
      font-weight: 800;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .dest-rows-list {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .dest-row-item {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.65rem 0.5rem;
      border-radius: 12px;
      cursor: pointer;
      transition: background 0.15s;
    }

    .dest-row-item:hover {
      background: #f8fafc;
    }

    .dest-icon-square {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .dest-text-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .dest-name {
      font-size: 0.92rem;
      font-weight: 700;
      color: #111827;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .dest-area {
      font-size: 0.78rem;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 1px;
    }

    .dest-eta {
      font-size: 0.82rem;
      font-weight: 700;
      color: #64748b;
      flex-shrink: 0;
    }

    /* Skeletons */
    .dest-skeletons {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .skeleton-row {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.5rem;
    }

    .sk-box {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #e2e8f0;
      animation: skPulse 1.2s infinite;
    }

    .sk-lines {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .sk-line {
      height: 12px;
      border-radius: 4px;
      background: #e2e8f0;
      animation: skPulse 1.2s infinite;
    }
    .sk-line.top { width: 65%; }
    .sk-line.bot { width: 40%; }

    @keyframes skPulse {
      0% { opacity: 0.6; }
      50% { opacity: 1; }
      100% { opacity: 0.6; }
    }

    /* Empty Recent Dest */
    .empty-dest-box {
      text-align: center;
      padding: 1.25rem 1rem;
      background: #f8fafc;
      border: 1px dashed #cbd5e1;
      border-radius: 12px;
    }

    .empty-dest-icon {
      font-size: 1.5rem;
    }

    .empty-dest-title {
      font-size: 0.9rem;
      font-weight: 700;
      color: #334155;
      margin: 0.35rem 0 0.15rem;
    }

    .empty-dest-hint {
      font-size: 0.8rem;
      color: #64748b;
    }

    /* STATE 1: (c) RECENT RIDES STRIP */
    .recent-rides-section {
      margin-top: 0.5rem;
      border-top: 1px solid #f1f5f9;
      padding-top: 0.85rem;
    }

    .section-header-split {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 0.65rem;
    }

    .view-all-link {
      font-size: 0.82rem;
      font-weight: 700;
      color: #12b76a;
      text-decoration: none;
    }

    .view-all-link:hover {
      text-decoration: underline;
    }

    .mini-rides-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .mini-ride-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.65rem 0.85rem;
      cursor: pointer;
      transition: background 0.15s;
    }

    .mini-ride-card:hover {
      background: #f1f5f9;
    }

    .mini-card-top {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 0.35rem;
    }

    .mini-status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #12b76a;
      flex-shrink: 0;
    }

    .mini-route {
      font-size: 0.85rem;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mini-card-bottom {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 0.78rem;
      color: #64748b;
    }

    .mini-fare {
      font-weight: 700;
      color: #15803d;
    }

    /* ================================================= */
    /* STATE 2: BOOKING FLOW STYLES                     */
    /* ================================================= */
    .booking-flow-header {
      margin-bottom: 0.75rem;
    }

    .btn-back-link {
      background: none;
      border: none;
      color: #12b76a;
      font-size: 0.88rem;
      font-weight: 700;
      cursor: pointer;
      padding: 0;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .btn-back-link:hover {
      text-decoration: underline;
    }

    /* Address Inputs Box */
    .address-box {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 16px;
      padding: 0.75rem 1rem;
      margin-bottom: 1rem;
    }

    .address-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.4rem 0;
      cursor: pointer;
    }

    .addr-icon {
      font-size: 1.1rem;
      width: 24px;
      text-align: center;
    }
    .pickup-icon { color: #12b76a; }
    .dest-icon { color: #ef4444; }

    .addr-text-wrap {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .addr-label {
      font-size: 0.72rem;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
    }

    .addr-val {
      font-size: 0.95rem;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 1px;
    }
    .addr-val.placeholder { color: #94a3b8; font-weight: 500; }

    .addr-edit-btn, .addr-clear-btn {
      background: none;
      border: none;
      color: #64748b;
      font-size: 0.95rem;
      cursor: pointer;
      padding: 4px;
    }

    .address-divider {
      padding: 0 1.75rem;
    }
    .divider-line {
      display: block;
      height: 1px;
      background: #e2e8f0;
    }

    .inline-addr-input {
      width: 100%;
      border: none;
      background: transparent;
      outline: none;
      font-size: 0.95rem;
      font-weight: 700;
      color: #0f172a;
      padding: 2px 0;
      margin-top: 1px;
    }
    .inline-addr-input::placeholder {
      color: #94a3b8;
      font-weight: 500;
    }

    .inline-gps-row {
      padding: 4px 0 8px 34px;
    }

    .inline-gps-pill {
      min-height: 36px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid #a6f4c5;
      background: #ecfdf3;
      color: #067647;
      font-size: 0.78rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .inline-gps-pill:hover {
      background: #d1fadf;
    }

    .inline-suggestions-dropdown {
      margin-top: 8px;
      border-top: 1px solid #e2e8f0;
      padding-top: 6px;
      max-height: 210px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .inline-suggestion-row {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 9px 6px;
      border: none;
      background: transparent;
      border-radius: 10px;
      text-align: left;
      cursor: pointer;
    }
    .inline-suggestion-row:hover {
      background: #ecfdf3;
    }
    .sug-pin-wrap {
      display: inline-flex;
      flex-shrink: 0;
    }
    .sug-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .sug-text strong {
      font-size: 0.88rem;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sug-text span {
      font-size: 0.76rem;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Options Row */
    .options-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }

    .opt-col {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .opt-label {
      font-size: 0.75rem;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
    }

    .stepper {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #f1f5f9;
      border-radius: 999px;
      padding: 3px;
      min-height: 44px;
    }

    .stepper-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: none;
      background: #ffffff;
      color: #0f172a;
      font-size: 1.25rem;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    }
    .stepper-btn:disabled { opacity: 0.4; cursor: not-allowed; }

    .stepper-val {
      font-size: 1.05rem;
      font-weight: 800;
      color: #0f172a;
    }

    .seat-discount-hint {
      font-size: 0.72rem;
      color: #15803d;
      font-weight: 600;
      text-align: center;
    }

    /* GENDER DROPDOWN (CHANGE 1) */
    .gender-dropdown-wrap {
      position: relative;
      width: 100%;
    }

    .gender-select-pill-btn {
      width: 100%;
      min-height: 44px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 1rem;
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 999px;
      color: #0f172a;
      font-size: 0.88rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.2s ease;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .gender-select-pill-btn:hover,
    .gender-select-pill-btn.open {
      border-color: #12b76a;
      background: #ffffff;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.12);
    }

    .gender-selected-text {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .chevron-down-svg {
      transition: transform 0.2s ease;
      flex-shrink: 0;
    }

    .chevron-down-svg.rotated {
      transform: rotate(180deg);
    }

    .gender-dropdown-menu {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      z-index: 50;
      background: rgba(255, 255, 255, 0.98);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1.5px solid #e2e8f0;
      border-radius: 16px;
      box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.15), 0 8px 10px -6px rgba(15, 23, 42, 0.08);
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      animation: fadeInDropdown 0.15s ease-out;
    }

    @keyframes fadeInDropdown {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .gender-dropdown-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      min-height: 40px;
      padding: 0 12px;
      border: none;
      background: transparent;
      border-radius: 10px;
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
      text-align: left;
    }

    .gender-dropdown-item:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    .gender-dropdown-item.active {
      background: #ecfdf5;
      color: #027a48;
      font-weight: 700;
    }

    /* Payment Method */
    .payment-method-section {
      margin-bottom: 1.25rem;
    }

    .pay-options {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 8px;
      margin-top: 0.35rem;
      width: 100%;
      box-sizing: border-box;
    }

    .pay-card {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 14px;
      padding: 0.6rem 0.5rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      gap: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
      min-height: 52px;
      min-width: 0;
      box-sizing: border-box;
      overflow: hidden;
    }

    .pay-card.selected {
      border-color: #12b76a;
      background: #f0fdf4;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.12);
    }

    .pay-card-left {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      min-width: 0;
      flex: 1;
    }

    .pay-svg-icon-wrap {
      width: 32px;
      height: 32px;
      border-radius: 8px;
      background: #ecfdf5;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .pay-card-info {
      min-width: 0;
      flex: 1;
    }

    .pay-card-info strong {
      display: block;
      font-size: 0.82rem;
      font-weight: 700;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .pay-card-info p {
      margin: 0;
      font-size: 0.68rem;
      color: #64748b;
      line-height: 1.2;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .wallet-bal-pill {
      display: inline-block;
      font-size: 0.7rem;
      font-weight: 700;
      color: #15803d;
      margin-top: 2px;
    }

    .pay-radio {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid #cbd5e1;
      flex-shrink: 0;
    }

    .pay-radio.on {
      border-color: #12b76a;
      background: #12b76a;
      box-shadow: inset 0 0 0 3px #ffffff;
    }

    /* Fare Box */
    .fare-estimate-box {
      margin-top: 0.75rem;
      background: #ffffff;
      border: 1px dashed #bbf7d0;
      border-radius: 12px;
      padding: 0.65rem 0.85rem;
    }

    .fare-main-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 0.85rem;
      color: #1e293b;
    }

    .fare-route-hint {
      color: #64748b;
      font-size: 0.78rem;
    }

    .fare-calc-loading {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.82rem;
      color: #64748b;
    }

    /* Primary CTA */
    .primary-search-cta {
      width: 100%;
      min-height: 52px;
      border-radius: 999px;
      background: #12b76a;
      color: #ffffff;
      font-size: 1rem;
      font-weight: 800;
      border: none;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.35);
      transition: background 0.15s;
    }

    .primary-search-cta:hover:not(:disabled) {
      background: #0ea35d;
    }

    .primary-search-cta:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    /* Results */
    .results-container {
      margin-top: 0.5rem;
    }

    .results-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 0.75rem;
    }

    .res-title-wrap h3 {
      font-size: 1.05rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }

    .radius-pill {
      font-size: 0.72rem;
      font-weight: 700;
      background: #e0f2fe;
      color: #0369a1;
      padding: 2px 8px;
      border-radius: 999px;
    }

    .btn-text-sm {
      background: none;
      border: none;
      color: #12b76a;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }

    .sort-bar {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }

    .sort-pill {
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      padding: 0.35rem 0.85rem;
      font-size: 0.8rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
    }

    .sort-pill.on {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    .results-list {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .ride-card {
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      border-radius: 16px;
      padding: 1rem;
      cursor: pointer;
      transition: all 0.15s;
    }

    .ride-card:hover, .ride-card.selected {
      border-color: #12b76a;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.15);
    }

    .ride-card-main {
      display: flex;
      gap: 0.85rem;
      align-items: flex-start;
    }

    .driver-av {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #12b76a;
      color: #ffffff;
      font-size: 1rem;
      font-weight: 800;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .driver-details {
      flex: 1;
    }

    .driver-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .d-name { font-size: 0.95rem; color: #0f172a; }
    .d-rating { font-size: 0.8rem; font-weight: 700; color: #f59e0b; }
    .v-badge { font-size: 0.72rem; font-weight: 700; background: #ecfdf5; color: #047857; padding: 2px 6px; border-radius: 999px; }

    .veh-info { margin: 2px 0 6px; font-size: 0.8rem; color: #64748b; }

    .tag { font-size: 0.75rem; color: #334155; }

    .fare-col {
      text-align: right;
    }

    .fare-amt { display: block; font-size: 1.15rem; font-weight: 800; color: #0f172a; }
    .fare-sub { font-size: 0.72rem; color: #64748b; }

    .ride-card-footer {
      margin-top: 0.75rem;
      padding-top: 0.65rem;
      border-top: 1px dashed #f1f5f9;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .departure-time {
      font-size: 0.75rem;
      color: #475569;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .payment-method-badge {
      font-size: 0.72rem;
      color: #15803d;
      font-weight: 600;
      margin-left: 6px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .via-corridor-highlight {
      color: #027a48;
      font-weight: 700;
      background: #ecfdf5;
      padding: 1px 6px;
      border-radius: 6px;
    }

    /* CHANGE 2B: Seat & Co-Rider Transparency Grid */
    .seat-transparency-grid {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 6px 0 8px;
      padding: 6px 8px;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid #edf2f7;
    }

    .seat-slots-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
    }

    .seat-slot-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 24px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      border: 1.5px solid #12b76a;
      background: rgba(18, 183, 106, 0.08);
      color: #027a48;
    }

    .seat-slot-badge.is-booked {
      border: 1.5px solid transparent;
      background: #475569;
      color: #ffffff;
    }

    .seat-slot-badge.is-female {
      background: #db2777;
      color: #ffffff;
      border-color: #db2777;
    }

    .seat-slot-badge.is-male {
      background: #2563eb;
      color: #ffffff;
      border-color: #2563eb;
    }

    .seat-breakdown-caption {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
    }

    .result-action-btns {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }

    .btn {
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      font-size: 0.88rem;
      font-weight: 700;
      border: none;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .btn.primary { background: #12b76a; color: #ffffff; }
    .btn.ghost { background: #f1f5f9; color: #334155; }
    .btn.outline { background: #ffffff; border: 1.5px solid #cbd5e1; color: #334155; }

    .request-seat-btn {
      min-height: 44px;
      height: 44px;
      border-radius: 999px;
      background: #12b76a;
      color: #ffffff;
      font-weight: 800;
      box-shadow: 0 2px 10px rgba(18, 183, 106, 0.3);
      transition: all 0.15s ease;
    }
    .request-seat-btn:hover:not(:disabled) {
      background: #0ea35d;
      transform: translateY(-1px);
    }
    .request-seat-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    /* Empty state */
    .empty-state {
      text-align: center;
      padding: 2rem 1rem;
    }
    .empty-icon-wrap {
      display: grid;
      place-items: center;
      margin-bottom: 0.5rem;
    }
    .empty-state h4 { margin: 0.5rem 0 0.25rem; font-size: 1.05rem; }
    .empty-state p { font-size: 0.85rem; color: #64748b; margin: 0 0 1rem; }

    /* Searching */
    .searching-state {
      text-align: center;
      padding: 2rem 1rem;
    }
    .spinner {
      width: 32px;
      height: 32px;
      border: 3px solid #e2e8f0;
      border-top-color: #12b76a;
      border-radius: 50%;
      margin: 0 auto 0.75rem;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Error banner */
    .err-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      padding: 0.6rem 0.85rem;
      border-radius: 12px;
      font-size: 0.85rem;
      margin-bottom: 0.75rem;
    }

    /* SEARCH OVERLAY VIEW */
    .search-overlay-view {
      position: absolute;
      inset: 0;
      z-index: 50;
      background: #ffffff;
      display: flex;
      flex-direction: column;
    }

    .search-overlay-head {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 1rem;
      border-bottom: 1px solid #f1f5f9;
    }

    .overlay-back-btn {
      background: none;
      border: none;
      font-size: 1.25rem;
      cursor: pointer;
      color: #334155;
    }

    .search-input-box {
      flex: 1;
      display: flex;
      align-items: center;
      background: #f1f5f9;
      border-radius: 999px;
      padding: 0.5rem 1rem;
    }

    .search-text-input {
      flex: 1;
      border: none;
      background: transparent;
      outline: none;
      font-size: 0.95rem;
      color: #0f172a;
    }

    .input-clear-btn {
      background: none;
      border: none;
      color: #94a3b8;
      cursor: pointer;
    }

    .search-overlay-body {
      flex: 1;
      overflow-y: auto;
      padding: 1rem;
    }

    .current-loc-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem;
      background: #f0fdf4;
      border-radius: 14px;
      margin-bottom: 1rem;
      cursor: pointer;
    }

    .loc-pin-icon { font-size: 1.25rem; }
    .loc-sub { margin: 0; font-size: 0.75rem; color: #64748b; }

    .section-title-row {
      font-size: 0.75rem;
      font-weight: 800;
      color: #94a3b8;
      text-transform: uppercase;
      margin-bottom: 0.5rem;
    }

    .places-list {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .place-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.65rem 0.5rem;
      border-radius: 12px;
      cursor: pointer;
    }
    .place-item:hover { background: #f8fafc; }

    .place-pin { font-size: 1rem; }
    .place-info { flex: 1; overflow: hidden; }
    .place-title { display: block; font-size: 0.92rem; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .place-sub { font-size: 0.78rem; color: #64748b; }

    /* CONFIRM & SUCCESS MODALS */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }

    .confirm-modal-sheet {
      width: 100%;
      max-width: 480px;
      background: #ffffff;
      border-radius: 24px 24px 0 0;
      padding: 1.25rem 1.25rem 2rem;
      box-shadow: 0 -8px 32px rgba(0,0,0,0.18);
      animation: slideUpModal 0.25s ease;
    }

    @keyframes slideUpModal {
      from { transform: translateY(100%); }
      to { transform: translateY(0); }
    }

    .modal-drag-handle {
      width: 40px;
      height: 4px;
      background: #cbd5e1;
      border-radius: 999px;
      margin: 0 auto 1rem;
    }

    .confirm-modal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 1rem;
    }
    .confirm-modal-header h3 { margin: 0; font-size: 1.2rem; font-weight: 800; }
    .btn-close-round { background: #f1f5f9; border: none; border-radius: 50%; width: 32px; height: 32px; cursor: pointer; }

    .confirm-driver-card {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      background: #f8fafc;
      border-radius: 12px;
      padding: 0.75rem;
      margin-bottom: 1rem;
    }
    .confirm-driver-av { width: 40px; height: 40px; border-radius: 50%; background: #12b76a; color: #fff; font-weight: 800; display: grid; place-items: center; }
    .confirm-driver-text strong { display: block; font-size: 0.95rem; }
    .confirm-driver-text span { font-size: 0.8rem; color: #64748b; }

    .confirm-route-summary {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.75rem;
      margin-bottom: 1rem;
    }
    .c-route-point { display: flex; align-items: center; gap: 0.5rem; font-size: 0.88rem; font-weight: 600; margin-bottom: 0.35rem; }
    .c-dot.green { color: #12b76a; }
    .c-dot.red { color: #ef4444; }
    .c-route-dist { font-size: 0.78rem; color: #64748b; padding-left: 1.25rem; }

    .confirm-specs-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }
    .spec-cell { background: #f8fafc; border-radius: 10px; padding: 0.5rem 0.75rem; }
    .spec-cell small { display: block; font-size: 0.72rem; color: #64748b; }
    .spec-cell strong { font-size: 0.85rem; color: #0f172a; }

    .confirm-fare-highlight {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 12px;
      padding: 0.75rem 1rem;
      margin-bottom: 1.25rem;
    }
    .confirm-fare-highlight strong { font-size: 1.2rem; color: #15803d; }

    .confirm-actions-row {
      display: flex;
      gap: 0.75rem;
    }
    .btn-outline { flex: 1; min-height: 46px; background: #fff; border: 1.5px solid #cbd5e1; border-radius: 999px; font-weight: 700; cursor: pointer; }
    .btn-primary-confirm { flex: 2; min-height: 46px; background: #12b76a; color: #fff; border: none; border-radius: 999px; font-weight: 800; cursor: pointer; box-shadow: 0 4px 14px rgba(18, 183, 106, 0.35); }

    .booking-modal-card {
      width: 90%;
      max-width: 400px;
      background: #ffffff;
      border-radius: 20px;
      padding: 1.5rem;
      text-align: center;
      margin-bottom: 2rem;
    }
    .modal-success-icon { width: 56px; height: 56px; border-radius: 50%; background: #ecfdf5; color: #12b76a; font-size: 1.8rem; font-weight: 800; display: grid; place-items: center; margin: 0 auto 0.75rem; }
    .modal-route { font-size: 0.95rem; margin: 0.5rem 0; color: #0f172a; }
    .modal-note { font-size: 0.85rem; color: #64748b; margin: 0.5rem 0 1.25rem; }
    .modal-actions { display: flex; flex-direction: column; gap: 0.5rem; }
    .modal-btn { min-height: 44px; }

    /* ============================================================ */
    /* 1. FLOATING RECENTER BUTTON (CHANGE 1)                       */
    /* ============================================================ */
    .map-recenter-pill-btn {
      position: absolute;
      bottom: calc(48dvh + 14px);
      right: 14px;
      z-index: 30;
      background: rgba(255, 255, 255, 0.95);
      border: 1.5px solid #12b76a;
      border-radius: 999px;
      padding: 8px 16px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.85rem;
      font-weight: 700;
      color: #027a48;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.25);
      cursor: pointer;
      backdrop-filter: blur(8px);
      transition: bottom 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .sheet-expanded .map-recenter-pill-btn {
      bottom: calc(82dvh + 14px);
    }
    .map-recenter-pill-btn:hover {
      background: #ecfdf5;
      transform: translateY(-1px);
    }

    /* 4-BUTTON RESPONSIVE ACTION ROW (CHANGE 2) */
    .quick-action-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin: 0.85rem 0 1rem;
    }
    .action-grid-btn {
      min-height: 44px;
      border-radius: 999px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 6px 8px;
      font-size: 0.74rem;
      font-weight: 700;
      white-space: nowrap;
      cursor: pointer;
      transition: all 0.15s ease;
      border: 1.5px solid transparent;
      text-decoration: none;
      user-select: none;
    }
    @media (max-width: 420px) {
      .quick-action-grid-4 {
        grid-template-columns: 1fr 1fr;
      }
      .action-grid-btn {
        flex-direction: row;
        gap: 6px;
        padding: 0 14px;
        font-size: 0.82rem;
      }
    }
    .call-primary-btn {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.25);
    }
    .call-primary-btn:hover {
      background: #0ea25d;
    }
    .neutral-action-btn {
      background: #f1f5f9;
      color: #1e293b;
      border-color: #e2e8f0;
    }
    .neutral-action-btn:hover {
      background: #e2e8f0;
    }
    .action-grid-btn.on-my-way-sent {
      background: #ecfdf5;
      color: #059669;
      border-color: #a7f3d0;
      cursor: default;
    }

    /* LIVE LOCATION SHARING SUBTEXT (CHANGE 3) */
    .live-sharing-subtext {
      display: block;
      font-size: 0.75rem;
      font-weight: 600;
      color: #059669;
      margin-top: 2px;
    }

    /* CANCELLATION MODAL CHIPS & TEXTAREA (CHANGE 4) */
    .cancel-chips-label {
      font-size: 0.72rem;
      font-weight: 700;
      color: #64748b;
      letter-spacing: 0.05em;
      margin: 0.75rem 0 0.5rem;
    }
    .cancel-chips-container {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin-bottom: 1rem;
    }
    .cancel-chip-btn {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 999px;
      padding: 8px 14px;
      font-size: 0.8rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
      min-height: 40px;
      transition: all 0.15s ease;
    }
    .cancel-chip-btn:hover {
      border-color: #cbd5e1;
      background: #f1f5f9;
    }
    .cancel-chip-btn.active {
      background: #fee2e2;
      border-color: #ef4444;
      color: #dc2626;
      font-weight: 700;
    }
    .cancel-note-group {
      margin-bottom: 1.25rem;
    }
    .cancel-note-label {
      display: block;
      font-size: 0.78rem;
      font-weight: 600;
      color: #475569;
      margin-bottom: 0.35rem;
    }
    .cancel-note-textarea {
      width: 100%;
      border: 1.5px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.65rem 0.85rem;
      font-size: 0.85rem;
      color: #1e293b;
      box-sizing: border-box;
      resize: none;
      outline: none;
      font-family: inherit;
    }
    .cancel-note-textarea:focus {
      border-color: #ef4444;
    }
    .cancel-char-count {
      text-align: right;
      font-size: 0.72rem;
      color: #94a3b8;
      margin-top: 3px;
    }
    .btn-keep-ride {
      flex: 1;
      min-height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1.5px solid #e2e8f0;
      background: #ffffff;
      color: #334155;
      font-size: 0.88rem;
      font-weight: 700;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-keep-ride:hover {
      background: #f8fafc;
    }
    .btn-confirm-cancel {
      flex: 1.2;
      min-height: 44px;
      padding: 0 14px;
      border-radius: 999px;
      border: none;
      background: #dc2626;
      color: #ffffff;
      font-size: 0.88rem;
      font-weight: 700;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(220, 38, 38, 0.25);
      transition: all 0.15s ease;
    }
    .btn-confirm-cancel:hover {
      background: #b91c1c;
    }

    /* PHONE COPY MODAL & TOAST */
    .phone-copy-modal {
      background: #ffffff;
      border-radius: 20px;
      padding: 1.5rem;
      max-width: 380px;
      width: 90%;
      box-shadow: 0 20px 40px rgba(0,0,0,0.2);
      text-align: center;
    }
    .pcm-head {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-bottom: 0.5rem;
    }
    .pcm-head h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }
    .pcm-sub {
      font-size: 0.88rem;
      color: #64748b;
      margin-bottom: 1rem;
    }
    .pcm-num-box {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.75rem 1rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.25rem;
    }
    .pcm-num-box strong {
      font-size: 1.05rem;
      color: #0f172a;
    }
    .btn-copy-num {
      background: #12b76a;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-close-pcm {
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      color: #475569;
      border-radius: 999px;
      padding: 8px 24px;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
    }
    .glass-toast-alert {
      position: fixed;
      top: 1.25rem;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9999;
      background: rgba(15, 23, 42, 0.9);
      color: #ffffff;
      border-radius: 999px;
      padding: 8px 18px;
      font-size: 0.85rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.25);
      backdrop-filter: blur(8px);
      animation: fadeIn 0.2s ease;
    }

    /* ============================================================ */
    /* 2. LIVE DISPATCH 30s CASCADE PROGRESS UI (CHANGE 2 & 3)     */
    /* ============================================================ */
    .dispatch-progress-sheet {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
      padding: 0.5rem 0.25rem;
      animation: fadeIn 0.25s ease;
    }
    .dispatch-head-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .dispatch-title-block {
      flex: 1;
      min-width: 0;
    }
    .radar-live-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.72rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #027a48;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      padding: 3px 10px;
      border-radius: 999px;
      margin-bottom: 0.4rem;
    }
    .live-pulse-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #12b76a;
      box-shadow: 0 0 0 0 rgba(18, 183, 106, 0.7);
      animation: pulseDot 1.5s infinite;
    }
    @keyframes pulseDot {
      0% { box-shadow: 0 0 0 0 rgba(18, 183, 106, 0.7); }
      70% { box-shadow: 0 0 0 8px rgba(18, 183, 106, 0); }
      100% { box-shadow: 0 0 0 0 rgba(18, 183, 106, 0); }
    }
    .dispatch-title {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 0.2rem;
    }
    .dispatch-subtitle {
      font-size: 0.85rem;
      color: #64748b;
      margin: 0;
    }
    .dispatch-countdown-circle {
      position: relative;
      width: 52px;
      height: 52px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
    }
    .countdown-svg {
      width: 100%;
      height: 100%;
      transform: rotate(-90deg);
    }
    .circle-fill {
      transition: stroke-dasharray 1s linear;
    }
    .countdown-number {
      position: absolute;
      font-size: 0.78rem;
      font-weight: 800;
      color: #12b76a;
      font-variant-numeric: tabular-nums;
    }
    .dispatch-driver-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      background: #f8fafc;
      border-radius: 16px;
      border: 1.5px solid #e2e8f0;
      box-shadow: 0 2px 8px rgba(0,0,0,0.02);
    }
    .d-card-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .driver-ping-av {
      position: relative;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: linear-gradient(135deg, #12b76a, #059669);
      color: #ffffff;
      font-weight: 800;
      font-size: 1rem;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .ping-ring {
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      border: 2px solid #12b76a;
      animation: ringPulse 1.8s infinite;
    }
    @keyframes ringPulse {
      0% { transform: scale(0.95); opacity: 0.9; }
      100% { transform: scale(1.4); opacity: 0; }
    }
    .d-card-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .driver-queue-lbl {
      font-size: 0.72rem;
      font-weight: 700;
      color: #027a48;
      text-transform: uppercase;
    }
    .d-card-name {
      font-size: 0.95rem;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .d-card-veh {
      font-size: 0.78rem;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .d-card-right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      flex-shrink: 0;
    }
    .driver-rating-badge {
      font-size: 0.78rem;
      font-weight: 700;
      color: #b45309;
      background: #fef3c7;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .driver-eta-badge {
      font-size: 0.75rem;
      font-weight: 700;
      color: #027a48;
      background: #ecfdf5;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .dispatch-progress-bar-wrap {
      width: 100%;
      height: 6px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .dispatch-progress-bar-fill {
      height: 100%;
      background: linear-gradient(90deg, #12b76a, #10b981);
      transition: width 1s linear;
      border-radius: 999px;
    }
    .dispatch-actions-row {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 4px;
    }
    .btn-cancel-search {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      border: 1.5px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      font-size: 0.92rem;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .btn-cancel-search:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    /* ============================================================ */
    /* 3. TIMED OUT / ALL DECLINED EMPTY STATE                      */
    /* ============================================================ */
    .dispatch-empty-sheet {
      text-align: center;
      padding: 1.5rem 0.5rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
      animation: fadeIn 0.25s ease;
    }
    .empty-icon-circle {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      margin-bottom: 0.5rem;
    }
    .dispatch-empty-sheet h3 {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .dispatch-empty-sheet p {
      font-size: 0.88rem;
      color: #64748b;
      max-width: 340px;
      margin: 0 0 1rem;
      line-height: 1.45;
    }
    .empty-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
    }
    .btn-try-again {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 800;
      font-size: 0.95rem;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.4);
      transition: all 0.2s ease;
    }
    .btn-try-again:hover {
      background: #0fa45d;
    }
    .btn-adjust-search {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      border: 1.5px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      font-size: 0.9rem;
      cursor: pointer;
    }

    /* ============================================================ */
    /* 4. DRIVER ACCEPTED LIVE RIDE SHEET (CHANGE 4 - 100% MATCH)  */
    /* ============================================================ */
    .accepted-live-sheet {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
      padding: 0.25rem 0.15rem;
      animation: fadeIn 0.3s ease-out;
    }
    .arrival-header-block {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .arrival-status-title {
      font-size: 1.4rem;
      font-weight: 900;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.02em;
    }
    .arrival-subtext {
      font-size: 0.88rem;
      color: #64748b;
      margin: 0;
    }

    /* Driver identity card */
    .driver-identity-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 14px 16px;
      background: #f8fafc;
      border-radius: 20px;
      border: 1.5px solid #e2e8f0;
    }
    .driver-id-left {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .driver-name-rating {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .driver-name-rating strong {
      font-size: 1.1rem;
      font-weight: 800;
      color: #0f172a;
    }
    .rating-star-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 0.85rem;
      font-weight: 800;
      color: #0f172a;
    }
    .vehicle-model-text {
      font-size: 0.86rem;
      color: #64748b;
    }
    .plate-number-badge {
      display: inline-block;
      align-self: flex-start;
      margin-top: 4px;
      font-size: 1.15rem;
      font-weight: 900;
      color: #0f172a;
      background: #ffffff;
      border: 2px solid #0f172a;
      border-radius: 8px;
      padding: 2px 10px;
      letter-spacing: 0.08em;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
    }
    .driver-id-right {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .vehicle-side-graphic {
      width: 86px;
      height: 42px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .driver-photo-avatar {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      overflow: hidden;
      border: 2px solid #ffffff;
      box-shadow: 0 2px 8px rgba(0,0,0,0.15);
      flex-shrink: 0;
    }
    .driver-photo-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .avatar-fallback {
      width: 100%;
      height: 100%;
      background: linear-gradient(135deg, #334155, #0f172a);
      color: #ffffff;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 1.1rem;
    }

    /* Quick action pills */
    .quick-action-pills-row {
      display: flex;
      gap: 10px;
      width: 100%;
    }
    .pill-action-btn {
      flex: 1;
      min-height: 44px;
      border-radius: 999px;
      border: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 0.88rem;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      transition: all 0.2s ease;
      padding: 8px 12px;
      white-space: nowrap;
    }
    .pill-action-btn.call-btn {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.35);
    }
    .pill-action-btn.call-btn:hover {
      background: #0fa45d;
      transform: translateY(-1px);
    }
    .pill-action-btn.neutral-pill {
      background: #f1f5f9;
      color: #1e293b;
      border: 1px solid #e2e8f0;
    }
    .pill-action-btn.neutral-pill:hover {
      background: #e2e8f0;
    }

    /* Detail rows card */
    .active-detail-rows-card {
      display: flex;
      flex-direction: column;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      overflow: hidden;
      box-shadow: 0 2px 10px rgba(0,0,0,0.02);
    }
    .detail-row-item {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 16px;
      border-bottom: 1px solid #f1f5f9;
      transition: background 0.15s ease;
    }
    .detail-row-item:last-child {
      border-bottom: none;
    }
    .detail-row-item.clickable {
      cursor: pointer;
    }
    .detail-row-item.clickable:hover {
      background: #f8fafc;
    }
    .row-icon-box {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .row-icon-box.coral {
      background: #f97316;
    }
    .row-icon-box.plain {
      background: #f1f5f9;
    }
    .row-icon-box.green {
      background: #12b76a;
    }
    .row-icon-box.red-icon {
      background: #fee2e2;
    }
    .row-text-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .row-label-tiny {
      font-size: 0.72rem;
      font-weight: 700;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .row-value-bold {
      font-size: 0.95rem;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-sub-text {
      font-size: 0.76rem;
      color: #64748b;
    }
    .row-chevron {
      font-size: 1.3rem;
      color: #94a3b8;
      font-weight: 400;
      flex-shrink: 0;
    }
    .row-chevron.red-chevron {
      color: #dc2626;
    }
    .stop-badge {
      display: inline-block;
      font-size: 0.75rem;
      color: #027a48;
      background: #ecfdf5;
      padding: 1px 6px;
      border-radius: 999px;
      margin-top: 2px;
      max-width: 200px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-toggle-title {
      font-size: 0.92rem;
      font-weight: 600;
      color: #334155;
    }
    .switch-control {
      position: relative;
      display: inline-block;
      width: 44px;
      height: 24px;
      flex-shrink: 0;
    }
    .switch-control input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .switch-slider {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background-color: #cbd5e1;
      transition: 0.25s;
      border-radius: 999px;
    }
    .switch-slider:before {
      position: absolute;
      content: "";
      height: 18px;
      width: 18px;
      left: 3px;
      bottom: 3px;
      background-color: white;
      transition: 0.25s;
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }
    .switch-control input:checked + .switch-slider {
      background-color: #12b76a;
    }
    .switch-control input:checked + .switch-slider:before {
      transform: translateX(20px);
    }
    .cancel-row {
      background: #fff5f5;
    }
    .row-cancel-text {
      font-size: 0.95rem;
      color: #dc2626;
      font-weight: 700;
    }

    /* ============================================================ */
    /* 5. MODALS & SHEETS FOR CHANGE 4                              */
    /* ============================================================ */
    .add-stop-modal-sheet,
    .carrier-modal-sheet,
    .cancel-modal-sheet,
    .safety-modal-sheet {
      width: 100%;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      overflow-x: hidden;
      background: #ffffff;
      border-radius: 24px 24px 0 0;
      padding: 1.25rem 1.25rem 2rem;
      box-shadow: 0 -8px 32px rgba(0,0,0,0.18);
      animation: slideUpModal 0.25s ease;
      max-height: calc(100dvh - 76px);
      overflow-y: auto;
    }

    @media (min-width: 520px) {
      .add-stop-modal-sheet,
      .carrier-modal-sheet,
      .cancel-modal-sheet,
      .safety-modal-sheet {
        max-width: 480px;
      }
    }
    .add-stop-modal-sheet .places-list {
      max-height: 260px;
      overflow-y: auto;
    }
    .modal-sub-p {
      font-size: 0.85rem;
      color: #64748b;
      margin: -0.5rem 0 1rem;
    }
    .carrier-details-body {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .c-info-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 1rem;
    }
    .c-badge-pill {
      font-size: 0.72rem;
      font-weight: 800;
      color: #027a48;
      background: #ecfdf5;
      padding: 2px 8px;
      border-radius: 999px;
      display: inline-block;
      margin-bottom: 0.4rem;
    }
    .c-info-card h4 {
      margin: 0 0 0.2rem;
      font-size: 1rem;
      font-weight: 800;
      color: #0f172a;
    }
    .c-info-card p {
      margin: 0;
      font-size: 0.8rem;
      color: #64748b;
    }
    .carrier-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
    .c-grid-item {
      background: #f8fafc;
      border-radius: 12px;
      padding: 0.65rem 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .c-grid-item small {
      font-size: 0.7rem;
      color: #94a3b8;
      font-weight: 700;
      text-transform: uppercase;
    }
    .c-grid-item strong {
      font-size: 0.9rem;
      color: #0f172a;
    }
    .c-grid-item.full-width {
      grid-column: span 2;
    }
    .verified-status-text {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: #027a48 !important;
      font-weight: 700 !important;
      font-size: 0.8rem !important;
    }
    .plate-highlight {
      font-family: monospace;
      font-weight: 900 !important;
      letter-spacing: 0.05em;
    }
    .otp-highlight {
      color: #12b76a !important;
      font-size: 1.2rem !important;
      font-weight: 900 !important;
      letter-spacing: 0.1em;
    }
    .btn-primary-pill {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 800;
      font-size: 0.95rem;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.35);
      margin-top: 0.5rem;
    }

    .cancel-modal-head {
      text-align: center;
      margin-bottom: 1.25rem;
    }
    .cancel-warning-icon {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: #fee2e2;
      color: #dc2626;
      font-size: 1.4rem;
      font-weight: 900;
      display: grid;
      place-items: center;
      margin: 0 auto 0.75rem;
    }
    .cancel-modal-head h3 {
      font-size: 1.2rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 0.3rem;
    }
    .cancel-modal-head p {
      font-size: 0.88rem;
      color: #64748b;
      margin: 0;
    }
    .cancel-reason-options {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 1.5rem;
    }
    .reason-radio {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      border-radius: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      cursor: pointer;
      font-size: 0.9rem;
      font-weight: 600;
      color: #334155;
    }
    .reason-radio input[type="radio"] {
      accent-color: #dc2626;
    }
    .cancel-actions-row {
      display: flex;
      gap: 10px;
    }
    .btn-keep-ride {
      flex: 1;
      min-height: 44px;
      border-radius: 999px;
      border: 1.5px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      font-size: 0.92rem;
      cursor: pointer;
    }
    .btn-confirm-cancel {
      flex: 1;
      min-height: 44px;
      border-radius: 999px;
      border: none;
      background: #dc2626;
      color: #ffffff;
      font-weight: 800;
      font-size: 0.92rem;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(220, 38, 38, 0.3);
    }

    /* LEAFLET CUSTOM MARKERS */
    .live-car-marker {
      transition: transform 0.6s linear;
      filter: drop-shadow(0 3px 6px rgba(0,0,0,0.3));
    }
    .car-map-tooltip {
      background: rgba(15, 23, 42, 0.9);
      color: #ffffff;
      padding: 4px 8px;
      border-radius: 8px;
      font-size: 11px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      pointer-events: none;
      box-shadow: 0 4px 12px rgba(0,0,0,0.25);
    }
    .car-map-tooltip strong { color: #34d399; }
    .radar-pulse-ring {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: rgba(18, 183, 106, 0.35);
      border: 2px solid #12b76a;
      animation: radarPulse 2s infinite ease-out;
      pointer-events: none;
    }
    @keyframes radarPulse {
      0% { transform: scale(0.4); opacity: 0.9; }
      70% { transform: scale(2.2); opacity: 0.2; }
      100% { transform: scale(3.0); opacity: 0; }
    }

    /* SAFETY MODAL (CHANGE 2) */
    .safety-modal-sheet {
      width: 100%;
      max-width: 480px;
      background: #ffffff;
      border-radius: 24px 24px 0 0;
      padding: 1.25rem 1.25rem 2rem;
      box-shadow: 0 -8px 32px rgba(0,0,0,0.18);
      animation: slideUpModal 0.25s ease;
      max-height: calc(100dvh - 76px);
      overflow-y: auto;
    }
    .safety-modal-head {
      text-align: center;
      margin-bottom: 1.25rem;
    }
    .safety-icon-circle {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #ecfdf5;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 0.75rem;
    }
    .safety-modal-head h3 {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 0.25rem;
    }
    .safety-modal-head p {
      font-size: 0.82rem;
      color: #64748b;
      margin: 0;
    }
    .safety-options-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }
    .safety-option-card {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.85rem 1rem;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      text-decoration: none;
      color: inherit;
      cursor: pointer;
      text-align: left;
      transition: all 0.15s ease;
      min-height: 52px;
    }
    .safety-option-card:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }
    .safety-option-card.sos-card {
      border-color: #fecaca;
      background: #fef2f2;
    }
    .safety-option-card.sos-card:hover {
      background: #fee2e2;
    }
    .safety-opt-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .safety-opt-icon.sos { background: #fee2e2; }
    .safety-opt-icon.share { background: #ecfdf5; }
    .safety-opt-icon.call { background: #eff6ff; }
    .safety-opt-icon.rescue { background: #fef2f2; }
    .safety-opt-text {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .safety-opt-text strong {
      font-size: 0.88rem;
      font-weight: 700;
      color: #0f172a;
    }
    .safety-opt-text span {
      font-size: 0.76rem;
      color: #64748b;
    }
    .safety-opt-arrow {
      font-size: 1.2rem;
      color: #94a3b8;
      font-weight: 600;
    }
    .btn-cancel-safety {
      width: 100%;
      height: 44px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #475569;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
    }
    .btn-cancel-safety:hover {
      background: #f1f5f9;
    }

    /* DESKTOP RESPONSIVE LAYOUT */
    @media (min-width: 900px) {
      .find-ride-viewport {
        display: flex;
        flex-direction: row;
        height: 100%;
      }

      .bottom-sheet {
        position: relative !important;
        width: 440px !important;
        flex: 0 0 440px !important;
        height: 100% !important;
        max-height: 100% !important;
        border-radius: 0 !important;
        box-shadow: 4px 0 24px rgba(15, 23, 42, 0.08) !important;
        border-right: 1px solid #e5e7eb;
        z-index: 10;
      }

      .bottom-sheet.is-accepted-mode {
        height: 100% !important;
        max-height: 100% !important;
        overflow-y: auto !important;
      }

      .accepted-live-sheet {
        padding-top: 1rem;
      }

      .safety-modal-sheet {
        border-radius: 20px !important;
      }

      .sheet-handle-bar {
        display: none !important;
      }

      .map-bg {
        position: relative !important;
        flex: 1 !important;
        height: 100% !important;
      }

      .map-top-bar {
        left: 460px;
        max-width: 440px;
      }

      .active-ride-banner {
        left: 4.5rem;
        right: 460px;
        max-width: 420px;
        width: auto;
      }

      .locate-btn {
        bottom: 2rem !important;
        right: calc(440px + 1rem) !important;
      }

      .map-recenter-pill-btn {
        right: calc(440px + 1rem) !important;
        bottom: 2rem !important;
        top: auto !important;
      }

      .back-btn {
        display: none !important;
      }

      .modal-backdrop {
        align-items: center;
      }

      .confirm-modal-sheet {
        border-radius: 20px;
      }
    }
  `]
})
export class FindRideComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('mapContainer', { static: false }) mapContainer!: ElementRef;
  @ViewChild('unifiedMap', { static: false }) unifiedMap?: UnifiedMapComponent;
  @ViewChild('inlinePickupInput', { static: false }) inlinePickupInput?: ElementRef<HTMLInputElement>;
  @ViewChild('inlineDestInput', { static: false }) inlineDestInput?: ElementRef<HTMLInputElement>;

  inlineEditField = signal<'pickup' | 'dest' | null>(null);
  inlinePickupQuery = '';
  inlineDestQuery = '';
  inlineSuggestions = signal<CommutePlace[]>([]);
  private inlineSearch$ = new Subject<{ field: 'pickup' | 'dest'; query: string }>();

  private http = inject(HttpClient);
  private router = inject(Router);
  private zone = inject(NgZone);
  private locationApi = inject(LocationApiService);
  private unifiedGeo = inject(UnifiedGeoService);
  private signalR = inject(SignalRService);
  private geoSearch = inject(GeoLocationSearchService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  unifiedCenter = signal<LatLngPoint>({ lat: 33.6844, lng: 73.0479 });
  unifiedZoom = signal<number>(14);
  unifiedMarkers = signal<UnifiedMapMarker[]>([]);
  unifiedPolylines = signal<UnifiedMapPolyline[]>([]);
  unifiedCircles = signal<UnifiedMapCircle[]>([]);
  private activeDriverPos: { lat: number; lng: number; heading?: number } | null = null;
  private previewRoutePoints: LatLngPoint[] = [];
  private activeRoutePoints: LatLngPoint[] = [];
  private driverToPickupPoints: LatLngPoint[] = [];
  private lastRoutedDriverPos: LatLngPoint | null = null;
  private lastDriverRouteAt = 0;
  private radarActive = false;
  activeRouteDistanceKm = signal<number | null>(null);
  activeRouteError = signal<string | null>(null);

  private map: any = null;
  private userMarker: any = null;
  private destMarker: any = null;
  private driverMarkers: any[] = [];
  private routeLine: any = null;
  private statusSub: Subscription | null = null;

  // View State: 'home' (STATE 1) or 'booking' (STATE 2)
  viewState = signal<'home' | 'booking'>('home');

  readonly advanceBookingEnabled = (environment as any).advanceBookingEnabled ?? false;

  // Live On-Demand Sub-State (CHANGE 1, 2, 3, 4)
  bookingSubState = signal<'inputs' | 'dispatch' | 'dispatchTimedOut' | 'accepted'>('inputs');
  currentDispatchSessionId = signal<string | null>(null);
  dispatchSecondsLeft = signal<number>(30);
  currentDriverIndex = signal<number>(0);
  totalDispatchDrivers = signal<number>(0);
  currentDispatchDriver = signal<any | null>(null);
  acceptedDriver = signal<any | null>(null);
  activeLiveRideId = signal<string | null>(null);
  activeRideStatus = signal<string>('Confirmed');
  activeRideUpdatedAt = signal<string>('');
  private lastStatusRank = 0;
  private lastStatusTimestamp = 0;
  activeBoardingOtp = signal<string | null>(null);
  activeDriverDistance = signal<number>(1.8);
  activeDriverEta = signal<number>(4);
  activeDriverCurrentArea = signal<string>('Khana Pul');
  activeRideFare = signal<number>(250);
  sharedPassengerCount = signal<number>(1);
  remainingSeatsLocked = signal<boolean>(false);
  seatLockStatus = signal<string>('None');
  seatLockBusy = signal<boolean>(false);
  activePaymentMethod = signal<string>('Cash');
  shareLocationWithDriver = signal<boolean>(false);
  locationShareStatus = signal<string>('Location Sharing Disabled');
  private lastSharedCoords: { lat: number; lng: number; at: number } | null = null;
  additionalStop = signal<CommutePlace | null>(null);
  additionalStops = signal<any[]>([]);
  addStopBusy = signal<boolean>(false);
  addStopError = signal<string | null>(null);
  editingStopId = signal<string | null>(null);

  readonly initialSuggestions: CommutePlace[] = POPULAR_COMMUTE_LABELS.map((name) => ({
    name,
    area: 'Twin Cities',
    category: 'Popular destination'
  }));

  // Modals for Change 4
  showAddStopModal = signal<boolean>(false);
  addStopQuery = '';
  addStopSuggestions = signal<CommutePlace[]>(this.initialSuggestions);
  showCarrierModal = signal<boolean>(false);
  showCancelRideModal = signal<boolean>(false);
  cancelReasonOptions = [
    'Driver is taking too long',
    'Driver asked to cancel',
    'Changed my plans',
    'Wrong pickup point',
    'Other'
  ];
  selectedCancelReason = 'Driver is taking too long';
  cancelCustomNote = '';
  isAcceptedSheetExpanded = signal<boolean>(false);
  onMyWaySent = signal<boolean>(false);
  onMyWayLoading = signal<boolean>(false);
  showPhoneCopyModal = signal<boolean>(false);
  showSafetyModal = signal<boolean>(false);
  driverPhoneToCopy = signal<string>('');
  toastMessage = signal<string>('');
  showRatingModal = signal<boolean>(false);
  ratingSubmitting = signal<boolean>(false);
  ratingStars = signal<number>(5);
  ratingComment = '';
  completedRideSummary = signal<{ rideId: string; driverName: string; route: string; fare: number; paymentMethod: string } | null>(null);
  private toastTimer: any = null;
  private passengerWatchId: number | null = null;

  // Map elements
  private radarCircle: any = null;
  private activeDriverMarker: any = null;
  private activeRouteLine: any = null;
  private liveVehicleMarkers: any[] = [];
  private simulationInterval: any = null;
  private dispatchInterval: any = null;
  private nearbyVehiclesList: any[] = [];
  private subs: Subscription[] = [];

  // Passenger coordinates & pickup
  userLat = 33.6631; // Faizabad, Twin Cities
  userLng = 73.0841;
  pickupAddress = 'Faizabad Interchange, Islamabad';
  destAddress = '';
  destLat: number | null = null;
  destLng: number | null = null;

  locationPermissionDenied = signal<boolean>(false);
  menuOpen = signal<boolean>(false);

  // Active Ride Banner State
  activeRide = signal<ActiveRideSummary | null>(null);

  // Recent Destinations & Recent Rides
  recentDestinations = signal<RecentDestination[]>([]);
  loadingDestinations = signal<boolean>(false);
  recentRides = signal<MiniRideHistory[]>([]);

  // Booking Flow State
  seats = 1;
  genderPref = 'Any';
  genderDropdownOpen = signal<boolean>(false);

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.genderDropdownOpen()) {
      this.genderDropdownOpen.set(false);
    }
  }

  toggleGenderDropdown(): void {
    this.genderDropdownOpen.update(v => !v);
  }

  selectGender(pref: 'Any' | 'MaleOnly' | 'FemaleOnly'): void {
    if (pref === 'FemaleOnly' && !this.isFemaleUser()) {
      this.genderDropdownOpen.set(false);
      this.err.set('Women Only ride matching is only available for female accounts.');
      return;
    }
    this.genderPref = pref;
    this.genderDropdownOpen.set(false);
    this.renderNearbyVehiclesOnMap();
    if (this.isFemaleUser()) {
      this.http.put<any>(`${this.api}/users/me/preferences`, {
        womenOnlyPreference: pref === 'FemaleOnly'
      }).subscribe({ error: () => {} });
    }
  }

  getGenderLabel(pref: string): string {
    if (pref === 'FemaleOnly') return 'Women Only';
    if (pref === 'MaleOnly') return 'Male only';
    return 'Any';
  }
  paymentMethod: 'Cash' | 'OnlinePayment' | 'MockWallet' = 'Cash';
  walletEnabled = false;

  walletBalance = signal<number>(0);
  isFemaleUser = signal<boolean>(false);
  estimatedFare = signal<number>(187);
  estimatedFareMin = signal<number>(150);
  estimatedFareMax = signal<number>(220);
  fareBreakdownText = signal<string>('');
  estimatedDistance = signal<number>(7.6);
  fareCalculating = signal<boolean>(false);

  // Sheet & search view state
  sheetState = signal<'inputs' | 'results'>('inputs');
  searchViewOpen = signal(false);
  activeSearchField: 'pickup' | 'dest' = 'dest';
  searchQuery = '';

  placeSuggestions = signal<CommutePlace[]>(this.initialSuggestions);

  // Results
  results = signal<NearbyRide[]>([]);
  selectedRideId = signal<string | null>(null);
  busy = signal(false);
  bookingBusy = signal(false);
  err = signal('');

  pendingBookingRide = signal<NearbyRide | null>(null);
  selectedSort = signal<'best' | 'nearest' | 'cheapest'>('best');
  bookingSuccessModal = signal<boolean>(false);

  private searchDebounceTimer: any = null;
  private osrmCache = new Map<string, { eta: string; timestamp: number }>();

  sortedResults = computed(() => {
    const list = [...this.results()];
    const s = this.selectedSort();
    if (s === 'nearest') {
      return list.sort((a, b) => (a.distanceKm || 0) - (b.distanceKm || 0));
    }
    if (s === 'cheapest') {
      return list.sort((a, b) => (a.estimatedFare || 0) - (b.estimatedFare || 0));
    }
    return list.sort((a, b) => (b.driverRating || 0) - (a.driverRating || 0));
  });

  ngOnInit(): void {
    this.detectCurrentLocation();
    this.loadUserAndWallet();
    this.loadActiveRide();
    this.recoverActiveRide();
    this.loadRecentDestinations();
    this.loadRecentRides();
    this.setupSignalRStatus();
    this.setupDispatchSignalR();
    this.loadNearbyVehicles();
    this.subs.push(
      this.inlineSearch$
        .pipe(
          debounceTime(150),
          switchMap(({ query }) => this.unifiedGeo.searchPlaces(query))
        )
        .subscribe({
          next: (results) => {
            const places: CommutePlace[] = (results || []).map((p) => ({
              name: p.name,
              lat: p.lat,
              lng: p.lng,
              area: p.area || 'Pakistan',
              category: p.address || 'Geocoded place'
            }));
            this.inlineSuggestions.set(places.length ? places : this.initialSuggestions);
          },
          error: () => {
            this.inlineSuggestions.set(this.initialSuggestions);
          }
        })
    );
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.initLeafletMap();
      this.renderNearbyVehiclesOnMap();
    }, 120);
  }

  ngOnDestroy(): void {
    if (this.simulationInterval) clearInterval(this.simulationInterval);
    if (this.dispatchInterval) clearInterval(this.dispatchInterval);
    this.subs.forEach(s => s.unsubscribe());
    this.removeRadarCircle();
    if (this.activeDriverMarker) { try { this.activeDriverMarker.remove(); } catch {} }
    if (this.activeRouteLine) { try { this.activeRouteLine.remove(); } catch {} }
    this.liveVehicleMarkers.forEach(m => { try { m.remove(); } catch {} });

    if (this.statusSub) {
      this.statusSub.unsubscribe();
    }
    if (this.map) {
      try { this.map.remove(); } catch {}
      this.map = null;
    }
  }

  // --- MAP SETUP ---
  private initLeafletMap(): void {
    // Map rendering is handled by <app-unified-map> (Google Maps primary + Leaflet fallback).
    this.unifiedCenter.set({ lat: this.userLat, lng: this.userLng });
    this.syncUnifiedOverlays();
  }

  onUnifiedMapClick(pt: LatLngPoint): void {
    this.zone.run(() => {
      if (this.viewState() === 'home') {
        this.openBookingFlow();
      }
      this.setDestinationCoords(pt.lat, pt.lng, 'Selected map location');
      this.unifiedGeo.reverseGeocode(pt.lat, pt.lng).subscribe((addr) => {
        if (addr) {
          this.destAddress = addr;
          this.syncUnifiedOverlays();
        }
      });
    });
  }

  onMapPickupSelected(item: GeoPlaceSuggestion): void {
    this.zone.run(() => {
      this.pickupAddress = item.address || item.name;
      this.userLat = item.lat;
      this.userLng = item.lng;
      this.unifiedCenter.set({ lat: item.lat, lng: item.lng });
      this.updateFareEstimate();
      if (this.destLat != null && this.destLng != null) {
        this.setDestinationCoords(this.destLat, this.destLng, this.destAddress);
      } else {
        this.syncUnifiedOverlays();
      }
    });
  }

  onMapDropoffSelected(item: GeoPlaceSuggestion): void {
    this.zone.run(() => {
      if (this.viewState() === 'home') {
        this.openBookingFlow();
      }
      this.setDestinationCoords(item.lat, item.lng, item.address || item.name);
    });
  }

  private syncUnifiedOverlays(): void {
    const markers: UnifiedMapMarker[] = [];

    if (Number.isFinite(this.userLat) && Number.isFinite(this.userLng)) {
      markers.push({
        id: 'user-pickup',
        lat: this.userLat,
        lng: this.userLng,
        type: 'pickup',
        label: this.pickupAddress || 'Pickup'
      });
    }

    if (this.destLat != null && this.destLng != null) {
      markers.push({
        id: 'user-dropoff',
        lat: this.destLat,
        lng: this.destLng,
        type: 'dropoff',
        label: this.destAddress || 'Destination'
      });
    }

    if (this.bookingSubState() === 'accepted') {
      this.additionalStops().forEach((st, idx) => {
        if (Number.isFinite(st.lat) && Number.isFinite(st.lng) && st.lat !== 0 && st.lng !== 0) {
          markers.push({
            id: `ride-stop-${st.id || idx}`,
            lat: Number(st.lat),
            lng: Number(st.lng),
            type: 'stop',
            stopNumber: st.sequence || (idx + 1),
            label: st.name || st.address || `Stop ${idx + 1}`
          });
        }
      });
    }

    if (this.activeDriverPos) {
      markers.push({
        id: 'active-driver',
        lat: this.activeDriverPos.lat,
        lng: this.activeDriverPos.lng,
        type: 'car',
        heading: this.activeDriverPos.heading ?? 45,
        label: this.acceptedDriver()?.driverName || 'Your Driver'
      });
    } else if (this.bookingSubState() !== 'accepted') {
      const filtered = this.getFilteredNearbyVehicles();
      for (const v of filtered) {
        if (Number.isFinite(v.lat) && Number.isFinite(v.lng)) {
          markers.push({
            id: `veh-${v.plateNumber || v.driverName}`,
            lat: v.lat,
            lng: v.lng,
            type: 'driver',
            heading: v.heading || 45,
            label: `${v.vehicleColor || ''} ${v.vehicleModel || ''} (${v.plateNumber || ''})`.trim(),
            popupHtml: `<div style="font-size:12px;"><strong>${v.vehicleColor} ${v.vehicleModel} (${v.plateNumber})</strong><br/>${v.driverName} · ${v.etaMinutes} min ETA</div>`
          });
        }
      }
    }

    const polylines: UnifiedMapPolyline[] = [];
    if (this.driverToPickupPoints.length >= 2 && this.activeRideStatus() !== 'InProgress') {
      polylines.push({
        id: 'driver-to-pickup-route',
        points: this.driverToPickupPoints,
        variant: 'remaining',
        color: '#059669',
        weight: 4,
        dashed: true,
        opacity: 0.85
      });
    }
    if (this.activeRoutePoints.length >= 2) {
      polylines.push({
        id: 'active-ride-route',
        points: this.activeRoutePoints,
        variant: 'active'
      });
    } else if (this.previewRoutePoints.length >= 2) {
      polylines.push({
        id: 'preview-route',
        points: this.previewRoutePoints,
        variant: 'active'
      });
    }

    const circles: UnifiedMapCircle[] = this.radarActive
      ? [
          {
            id: 'radar-6km',
            center: { lat: this.userLat, lng: this.userLng },
            radiusMeters: 6000,
            strokeColor: '#12b76a',
            fillColor: '#12b76a',
            fillOpacity: 0.1
          }
        ]
      : [];

    this.unifiedMarkers.set(markers);
    this.unifiedPolylines.set(polylines);
    this.unifiedCircles.set(circles);
  }

  private getFilteredNearbyVehicles(): any[] {
    let filtered = this.nearbyVehiclesList;
    if (this.seats > 1) {
      filtered = filtered.filter(v => (v.availableSeats == null || v.availableSeats >= this.seats));
    }
    if (this.genderPref === 'FemaleOnly') {
      filtered = filtered.filter(v =>
        v.driverGender === 'Female' || v.driverGender === 2 || v.isFemaleDriver === true
      );
    } else if (this.genderPref === 'MaleOnly') {
      filtered = filtered.filter(v =>
        v.driverGender === 'Male' || v.driverGender === 1
      );
    }
    return filtered;
  }

  private renderUserMarker(): void {
    this.unifiedCenter.set({ lat: this.userLat, lng: this.userLng });
    this.syncUnifiedOverlays();
  }

  detectCurrentLocation(): void {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.zone.run(() => {
            this.userLat = pos.coords.latitude;
            this.userLng = pos.coords.longitude;
            this.pickupAddress = 'Current location';
            this.locationPermissionDenied.set(false);
            if (this.map) {
              this.map.setView([this.userLat, this.userLng], 14);
              this.renderUserMarker();
            }
            this.calculateEtasForDestinations();
          });
        },
        (err) => {
          this.zone.run(() => {
            if (err.code === 1) {
              this.locationPermissionDenied.set(true);
            }
            this.pickupAddress = 'Faizabad Interchange, Islamabad';
            this.renderUserMarker();
            this.calculateEtasForDestinations();
          });
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    }
  }

  centerOnMyLocation(): void {
    if (this.map) {
      this.map.setView([this.userLat, this.userLng], 15, { animate: true });
    }
  }

  // --- RECENT DESTINATIONS & RIDES ---
  loadRecentDestinations(): void {
    this.loadingDestinations.set(true);
    this.http.get<any[]>(`${this.api}/users/me/recent-destinations?limit=3`).subscribe({
      next: (res) => {
        this.loadingDestinations.set(false);
        if (res && res.length > 0) {
          const list: RecentDestination[] = res.map(r => ({
            name: r.name || r.Name || 'Destination',
            area: r.area || r.Area || 'Islamabad',
            lat: r.lat || r.Lat || 33.7154,
            lng: r.lng || r.Lng || 73.0645,
            timeMinutes: '—'
          }));
          this.recentDestinations.set(list);
          this.calculateEtasForDestinations();
        } else {
          // Fallback defaults for test passenger
          this.recentDestinations.set([
            { name: 'Kulsum International Hospital', area: 'Blue Area, Islamabad', lat: 33.7154, lng: 73.0645, timeMinutes: '27 min' },
            { name: 'Rawalpindi Railway Station', area: 'Saddar, Rawalpindi', lat: 33.5985, lng: 73.0531, timeMinutes: '45 min' },
            { name: 'Taramri Chowk, Lehtrar Road', area: 'Islamabad', lat: 33.6421, lng: 73.1534, timeMinutes: '5 min' }
          ]);
        }
      },
      error: () => {
        this.loadingDestinations.set(false);
        this.recentDestinations.set([
          { name: 'Kulsum International Hospital', area: 'Blue Area, Islamabad', lat: 33.7154, lng: 73.0645, timeMinutes: '27 min' },
          { name: 'Rawalpindi Railway Station', area: 'Saddar, Rawalpindi', lat: 33.5985, lng: 73.0531, timeMinutes: '45 min' },
          { name: 'Taramri Chowk, Lehtrar Road', area: 'Islamabad', lat: 33.6421, lng: 73.1534, timeMinutes: '5 min' }
        ]);
      }
    });
  }

  calculateEtasForDestinations(): void {
    const list = [...this.recentDestinations()];
    const now = Date.now();

    list.forEach(dest => {
      this.unifiedGeo.getQuickEta(this.userLat, this.userLng, dest.lat, dest.lng).subscribe({
        next: (etaRes) => {
          dest.timeMinutes = etaRes.etaText;
          this.recentDestinations.set([...this.recentDestinations()]);
        },
        error: () => {
          this.applyFallbackEta(dest);
        }
      });
    });

    this.recentDestinations.set(list);
  }

  private applyFallbackEta(dest: RecentDestination): void {
    const dKm = this.getHaversineKm(this.userLat, this.userLng, dest.lat, dest.lng);
    const min = Math.max(5, Math.round((dKm / 28) * 60));
    dest.timeMinutes = `${min} min`;
  }

  private getHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  loadRecentRides(): void {
    this.http.get<any>(`${this.api}/rides/my?page=1&pageSize=10`).subscribe({
      next: (res) => {
        const items = res?.data ?? res ?? [];
        if (Array.isArray(items)) {
          const completed = items.filter(r => r.status === 'Completed' || r.status === 3);
          const mapped: MiniRideHistory[] = completed.slice(0, 2).map((r: any) => ({
            id: r.id,
            sourceAddress: r.sourceAddress || 'Faizabad Interchange',
            destinationAddress: r.destinationAddress || 'F-10 Markaz',
            fareAmount: r.fareAmount || 187,
            travelDate: r.travelDate || r.completedAt || r.createdAt
          }));
          if (mapped.length > 0) {
            this.recentRides.set(mapped);
          } else {
            this.recentRides.set([
              {
                id: 'RS-0041',
                sourceAddress: 'Faizabad Interchange',
                destinationAddress: 'F-10 Markaz',
                fareAmount: 187,
                travelDate: '2026-11-14T20:24:00Z'
              },
              {
                id: 'RS-0038',
                sourceAddress: 'I-8 Markaz',
                destinationAddress: 'Blue Area',
                fareAmount: 144,
                travelDate: '2026-11-12T20:10:00Z'
              }
            ]);
          }
        }
      },
      error: () => {
        this.recentRides.set([
          {
            id: 'RS-0041',
            sourceAddress: 'Faizabad Interchange',
            destinationAddress: 'F-10 Markaz',
            fareAmount: 187,
            travelDate: '2026-11-14T20:24:00Z'
          },
          {
            id: 'RS-0038',
            sourceAddress: 'I-8 Markaz',
            destinationAddress: 'Blue Area',
            fareAmount: 144,
            travelDate: '2026-11-12T20:10:00Z'
          }
        ]);
      }
    });
  }

  // --- ACTIVE RIDE & SIGNALR ---
  loadActiveRide(): void {
    this.http.get<any>(`${this.api}/rides/my?filter=active`).subscribe({
      next: (res) => {
        const items = res?.data ?? res ?? [];
        if (Array.isArray(items) && items.length > 0) {
          const r = items[0];
          const driverPart = r.participants?.find((p: any) => p.role === 'Driver');
          this.activeRide.set({
            id: r.id,
            driverName: driverPart?.fullName || 'Muhammad Ali',
            status: r.status || 'DriverArriving',
            eta: '4 min'
          });
        }
      },
      error: () => {}
    });
  }

  private setupSignalRStatus(): void {
    this.statusSub = this.signalR.status$.subscribe({
      next: (ev) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload(ev);
        });
      }
    });
    this.subs.push(
      this.signalR.reconnected$.subscribe(() => {
        this.zone.run(() => this.recoverActiveRide());
      })
    );
  }

  getStatusRank(rawStatus?: string | null): number {
    const s = (rawStatus || '').toLowerCase();
    if (s.includes('cancel') || s.includes('complet')) return 6;
    if (s.includes('progress') || s.includes('start')) return 5;
    if (s.includes('arrived')) return 4;
    if (s.includes('arriving')) return 3;
    if (s.includes('confirm')) return 2;
    if (s.includes('request')) return 1;
    return 0;
  }

  private normalizeStatusName(raw?: string | null): string {
    const s = (raw || '').toLowerCase();
    if (s.includes('cancel')) return 'Cancelled';
    if (s.includes('complet')) return 'Completed';
    if (s.includes('progress') || s.includes('start')) return 'InProgress';
    if (s.includes('arrived')) return 'DriverArrived';
    if (s.includes('arriving')) return 'DriverArriving';
    if (s.includes('confirm')) return 'Confirmed';
    return raw || 'Confirmed';
  }

  private applyLiveRideStatus(rawStatus: string, message?: string, atIso?: string, forceReset = false): boolean {
    const norm = this.normalizeStatusName(rawStatus);
    const rank = this.getStatusRank(norm);
    const ts = atIso ? Date.parse(atIso) || Date.now() : Date.now();
    if (!forceReset && (rank < this.lastStatusRank || (rank === this.lastStatusRank && ts < this.lastStatusTimestamp))) {
      return false;
    }
    this.lastStatusRank = rank;
    this.lastStatusTimestamp = ts;
    this.activeRideStatus.set(norm);
    this.activeRideUpdatedAt.set(atIso || new Date(ts).toISOString());

    const cur = this.activeRide();
    if (cur) {
      this.activeRide.set({ ...cur, status: norm });
    }
    if (norm === 'DriverArrived') {
      this.activeDriverDistance.set(0.01);
      this.activeDriverEta.set(0);
    }
    if (message) {
      this.showToastMessage(message);
    }
    return true;
  }

  private handleLiveStatusPayload(ev: any): void {
    if (!ev) return;
    const evRideId = (ev.rideId || ev.bookingId || '').toString().toLowerCase();
    const curRideId = (this.activeLiveRideId() || this.activeRide()?.id || '').toString().toLowerCase();
    if (evRideId && curRideId && evRideId !== curRideId) return;

    const norm = this.normalizeStatusName(ev.status);
    if (norm === 'Completed') {
      if (!this.applyLiveRideStatus('Completed', undefined, ev.at)) return;
      this.activeRide.set(null);
      this.loadRecentRides();
      this.completedRideSummary.set({
        rideId: ev.rideId || this.activeLiveRideId(),
        driverName: this.acceptedDriver()?.driverName || 'Driver',
        route: `${this.pickupAddress || 'Pickup'} → ${this.destAddress || 'Destination'}`,
        fare: ev.fare ?? this.activeRideFare(),
        paymentMethod: this.activePaymentMethod() === 'OnlinePayment' ? 'Online payment' : 'Cash'
      });
      this.ratingStars.set(5);
      this.ratingComment = '';
      this.showRatingModal.set(true);
      this.bookingSubState.set('inputs');
      this.activeLiveRideId.set(null);
      return;
    }

    if (norm === 'Cancelled') {
      if (!this.applyLiveRideStatus('Cancelled', ev.reason ? `Ride cancelled: ${ev.reason}` : 'Your ride was cancelled.', ev.at)) return;
      this.activeRide.set(null);
      this.bookingSubState.set('inputs');
      this.activeLiveRideId.set(null);
      this.acceptedDriver.set(null);
      return;
    }

    const defaultMsg =
      norm === 'DriverArriving' ? 'Your driver is on the way.' :
      norm === 'DriverArrived' ? 'Your driver has arrived.' :
      norm === 'InProgress' ? 'Your ride has started.' : ev.message;

    this.applyLiveRideStatus(norm, ev.message || defaultMsg, ev.at);
  }

  recoverActiveRide(): void {
    this.http.get<any>(`${this.api}/rides/active`).subscribe({
      next: (res) => {
        const r = res?.data;
        if (!r || !r.id) {
          if (this.bookingSubState() === 'accepted' && !this.showRatingModal()) {
            this.bookingSubState.set('inputs');
            this.activeLiveRideId.set(null);
          }
          return;
        }
        this.viewState.set('booking');
        this.bookingSubState.set('accepted');
        this.activeLiveRideId.set(r.id);
        this.pickupAddress = r.sourceAddress || this.pickupAddress;
        this.destAddress = r.destinationAddress || this.destAddress;
        if (r.pickupLat && r.pickupLng) {
          this.userLat = r.pickupLat;
          this.userLng = r.pickupLng;
        }
        if (r.destLat && r.destLng) {
          this.destLat = r.destLat;
          this.destLng = r.destLng;
        }
        if (r.driver) {
          this.acceptedDriver.set(r.driver);
        }
        this.activeBoardingOtp.set(r.boardingOtp || '7912');
        this.activeRideFare.set(r.fareAmount || 180);
        this.sharedPassengerCount.set(r.sharedPassengerCount || 1);
        this.remainingSeatsLocked.set(!!r.remainingSeatsLocked);
        this.seatLockStatus.set(r.seatLockStatus || 'None');
        this.activePaymentMethod.set(r.paymentMethod || 'Cash');
        const restoredStops = Array.isArray(r.stops) ? r.stops : [];
        this.additionalStops.set(restoredStops);
        this.additionalStop.set(restoredStops.length > 0 ? { name: restoredStops[restoredStops.length - 1].name, lat: restoredStops[restoredStops.length - 1].lat, lng: restoredStops[restoredStops.length - 1].lng } : null);
        this.activeRide.set({
          id: r.id,
          driverName: r.driver?.driverName || 'Driver',
          status: r.status,
          eta: `${this.activeDriverEta()} min`
        });
        this.applyLiveRideStatus(r.status || 'Confirmed', undefined, r.updatedAt, true);
        void this.signalR.joinRide(r.id);
        this.setupActiveRideTracking({
          ...(r.driver || {}),
          latitude: r.driverCurrentLat,
          longitude: r.driverCurrentLng
        });
        if (r.passengerLocationSharingEnabled === true &&
            ['Confirmed', 'DriverArriving', 'DriverArrived', 'InProgress'].includes(r.status)) {
          this.startPassengerLocationWatch(r.id);
        }
      },
      error: () => {}
    });
  }

  getActiveStatusClass(status: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('request')) return 'status-amber';
    if (s.includes('confirm')) return 'status-green';
    if (s.includes('progress')) return 'status-pulsing-blue';
    return 'status-blue'; // DriverArriving / DriverArrived
  }

  getActiveStatusLabel(status: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('request')) return 'Ride requested';
    if (s.includes('confirm')) return 'Ride confirmed';
    if (s.includes('progress')) return 'In progress';
    if (s.includes('arrived')) return 'Driver arrived';
    return 'Driver arriving';
  }

  // --- STATE TRANSITIONS ---
  openBookingFlow(): void {
    this.viewState.set('booking');
    if (!this.destAddress) {
      setTimeout(() => this.openAddressSearch('dest'), 200);
    }
  }

  closeBookingFlow(): void {
    this.viewState.set('home');
    this.sheetState.set('inputs');
  }

  selectRecentDest(item: RecentDestination): void {
    this.viewState.set('booking');
    this.setDestinationCoords(item.lat, item.lng, `${item.name}, ${item.area}`);
  }

  rebookRecentRide(ride: MiniRideHistory): void {
    this.viewState.set('booking');
    this.setDestinationCoords(33.6934, 73.0135, ride.destinationAddress);
  }

  onHandleClick(): void {
    if (this.bookingSubState() === 'accepted') {
      this.isAcceptedSheetExpanded.update(v => !v);
      setTimeout(() => {
        if (this.map) this.map.invalidateSize();
      }, 350);
      return;
    }
    if (this.viewState() === 'booking') {
      this.closeBookingFlow();
    } else {
      this.openBookingFlow();
    }
  }

  toggleMenu(): void {
    this.menuOpen.set(!this.menuOpen());
  }

  // --- ADDRESS SELECTION & SEARCH ---
  openInlineFromHome(field: 'pickup' | 'dest'): void {
    this.viewState.set('booking');
    this.bookingSubState.set('inputs');
    setTimeout(() => this.activateInlineSearch(field), 60);
  }

  activateInlineSearch(field: 'pickup' | 'dest'): void {
    this.inlineEditField.set(field);
    if (field === 'pickup') {
      this.inlinePickupQuery =
        this.pickupAddress && this.pickupAddress !== 'Current location' ? this.pickupAddress : '';
      this.inlineSuggestions.set(this.initialSuggestions);
      setTimeout(() => this.inlinePickupInput?.nativeElement?.focus(), 30);
    } else {
      this.inlineDestQuery = this.destAddress || '';
      this.inlineSuggestions.set(this.initialSuggestions);
      setTimeout(() => this.inlineDestInput?.nativeElement?.focus(), 30);
    }
  }

  onInlineQueryChange(field: 'pickup' | 'dest', query: string): void {
    const q = (query || '').trim();
    if (q.length < 1) {
      this.inlineSuggestions.set(this.initialSuggestions);
      return;
    }
    this.inlineSearch$.next({ field, query: q });
  }

  useCurrentGpsInline(): void {
    this.detectCurrentLocation();
    this.pickupAddress = 'Current location';
    this.inlineEditField.set(null);
    this.inlineSuggestions.set([]);
    this.syncUnifiedOverlays();
  }

  clearInlineOrDest(): void {
    if (this.inlineEditField() === 'dest') {
      this.inlineDestQuery = '';
      this.inlineSuggestions.set(this.initialSuggestions);
    }
    this.clearDest();
  }

  async selectInlineSuggestion(p: CommutePlace): Promise<void> {
    const field = this.inlineEditField() || 'dest';
    const label = p.name;
    let lat = p.lat;
    let lng = p.lng;

    if (lat == null || lng == null || lat === 0 || lng === 0) {
      try {
        const hits = await firstValueFrom(this.unifiedGeo.searchPlaces(label));
        if (hits?.length > 0 && hits[0].lat && hits[0].lng) {
          lat = hits[0].lat;
          lng = hits[0].lng;
        }
      } catch {}
    }

    if (lat == null || lng == null || lat === 0 || lng === 0) {
      this.showToastMessage(`Could not find coordinates for "${label}". Please try another search.`);
      return;
    }

    if (field === 'pickup') {
      this.pickupAddress = label;
      this.userLat = lat;
      this.userLng = lng;
      this.unifiedCenter.set({ lat, lng });
      this.updateFareEstimate();
      if (this.destLat != null && this.destLng != null) {
        this.setDestinationCoords(this.destLat, this.destLng, this.destAddress);
      } else {
        this.syncUnifiedOverlays();
      }
    } else {
      this.setDestinationCoords(lat, lng, label);
    }

    this.inlineEditField.set(null);
    this.inlineSuggestions.set([]);
  }

  openAddressSearch(field: 'pickup' | 'dest'): void {
    this.activeSearchField = field;
    this.searchQuery = '';
    this.placeSuggestions.set(this.initialSuggestions);
    this.searchViewOpen.set(true);
  }

  closeAddressSearch(): void {
    this.searchViewOpen.set(false);
  }

  onSearchQueryChange(): void {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    const q = this.searchQuery.trim();
    if (!q) {
      this.placeSuggestions.set(this.initialSuggestions);
      return;
    }
    this.searchDebounceTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(q).subscribe({
        next: (results) => {
          const places: CommutePlace[] = (results || []).map((p) => ({
            name: p.name,
            lat: p.lat,
            lng: p.lng,
            area: p.area || 'Pakistan',
            category: p.address || 'Geocoded place'
          }));
          this.placeSuggestions.set(places.length ? places : this.initialSuggestions);
        },
        error: () => {
          this.placeSuggestions.set(this.initialSuggestions);
        }
      });
    }, 150);
  }

  selectCurrentLocation(): void {
    this.pickupAddress = 'Current location';
    this.closeAddressSearch();
    this.renderUserMarker();
  }

  async selectPlace(p: CommutePlace): Promise<void> {
    let lat = p.lat;
    let lng = p.lng;
    if (lat == null || lng == null || lat === 0 || lng === 0) {
      try {
        const hits = await firstValueFrom(this.unifiedGeo.searchPlaces(p.name));
        if (hits?.length > 0 && hits[0].lat && hits[0].lng) {
          lat = hits[0].lat;
          lng = hits[0].lng;
        }
      } catch {}
    }
    if (lat == null || lng == null || lat === 0 || lng === 0) {
      this.showToastMessage(`Could not find coordinates for "${p.name}". Please try another search.`);
      return;
    }
    if (this.activeSearchField === 'pickup') {
      this.pickupAddress = p.name;
      this.userLat = lat;
      this.userLng = lng;
      this.renderUserMarker();
      if (this.map) this.map.setView([lat, lng], 14);
    } else {
      this.setDestinationCoords(lat, lng, p.name);
    }
    this.closeAddressSearch();
  }

  private setDestinationCoords(lat: number, lng: number, address: string): void {
    this.destLat = lat;
    this.destLng = lng;
    this.destAddress = address;
    this.updateFareEstimate();

    this.previewRoutePoints = [{ lat: this.userLat, lng: this.userLng }, { lat, lng }];
    this.syncUnifiedOverlays();
    this.unifiedMap?.fitBounds(this.previewRoutePoints, 60);

    this.unifiedGeo.getRoutes({ lat: this.userLat, lng: this.userLng }, { lat, lng }).subscribe((routes) => {
      if (routes?.[0]?.path?.length >= 2) {
        this.previewRoutePoints = routes[0].path;
        this.syncUnifiedOverlays();
        this.unifiedMap?.fitBounds(this.previewRoutePoints, 60);
      }
    });
  }

  clearDest(): void {
    this.destAddress = '';
    this.destLat = null;
    this.destLng = null;
    if (this.destMarker) {
      this.destMarker.remove();
      this.destMarker = null;
    }
    if (this.routeLine) {
      this.routeLine.remove();
      this.routeLine = null;
    }
  }

  // --- BOOKING LOGIC ---
  changeSeats(delta: number): void {
    const next = this.seats + delta;
    if (next >= 1 && next <= 4) {
      this.seats = next;
      this.updateFareEstimate();
      this.renderNearbyVehiclesOnMap();
    }
  }

  updateFareEstimate(): void {
    if (!this.destAddress) return;
    this.fareCalculating.set(true);
    const destLatitude = this.destLat ?? 33.7126;
    const destLongitude = this.destLng ?? 73.0583;
    const url = `${this.api}/payments/estimate?sourceLat=${this.userLat}&sourceLng=${this.userLng}&destLat=${destLatitude}&destLng=${destLongitude}&seats=${this.seats}&totalSeatsInCar=${this.seats}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.fareCalculating.set(false);
        const fare = res?.finalFare ?? res?.calculatedFare ?? res?.estimatedFare ?? 187;
        this.estimatedFare.set(fare);
        this.estimatedFareMin.set(res?.estimatedMin ?? Math.max(50, fare - 25));
        this.estimatedFareMax.set(res?.estimatedMax ?? (fare + 25));
        this.estimatedDistance.set(res?.distanceKm ?? 7.6);
        this.fareBreakdownText.set(res?.breakdown || '');
      },
      error: () => {
        this.fareCalculating.set(false);
      }
    });
  }

  private async resolveTypedLocationsIfNeeded(): Promise<boolean> {
    const isDefaultF7 = Math.abs(this.userLat - 33.7126) < 0.0002 && Math.abs(this.userLng - 73.0583) < 0.0002;
    if (
      this.pickupAddress.trim() &&
      this.pickupAddress.trim().toLowerCase() !== 'current location' &&
      (this.userLat === 0 || this.userLng === 0 || isDefaultF7)
    ) {
      try {
        const res = await firstValueFrom(this.unifiedGeo.searchPlaces(this.pickupAddress.trim()));
        if (res?.length > 0 && res[0].lat && res[0].lng) {
          this.userLat = res[0].lat;
          this.userLng = res[0].lng;
          this.unifiedCenter.set({ lat: res[0].lat, lng: res[0].lng });
        }
      } catch {}
    }
    if (this.destAddress.trim() && (this.destLat == null || this.destLng == null || this.destLat === 0 || this.destLng === 0)) {
      try {
        const res = await firstValueFrom(this.unifiedGeo.searchPlaces(this.destAddress.trim()));
        if (res?.length > 0) {
          this.destLat = res[0].lat;
          this.destLng = res[0].lng;
          this.syncUnifiedOverlays();
        }
      } catch {}
    }
    if (this.destLat == null || this.destLng == null || this.destLat === 0 || this.destLng === 0) {
      this.err.set('Pick a destination from the list.');
      this.showToastMessage('Please select a valid destination from suggestions.');
      return false;
    }
    return true;
  }

  private normalizeCanonicalLocation(name: string): string {
    return (name || '')
      .trim()
      .toLowerCase()
      .replace(/,\s*(islamabad|rawalpindi|pakistan|ict|punjab)\b/g, '')
      .replace(/khanapul/g, 'khanna pul')
      .replace(/khana pul/g, 'khanna pul')
      .replace(/\bkhana\b/g, 'khanna')
      .replace(/\b(interchange|chowk|stop|station|bus stop|addah)\b/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isSamePickupAndDropoff(destLat: number, destLng: number): boolean {
    const pAddr = this.normalizeCanonicalLocation(this.pickupAddress || '');
    const dAddr = this.normalizeCanonicalLocation(this.destAddress || '');
    const namesEqual = Boolean(pAddr && dAddr && pAddr !== 'current location' && pAddr === dAddr);

    if (this.userLat && this.userLng && destLat && destLng) {
      const distKm = this.unifiedGeo.haversineKm(
        this.userLat,
        this.userLng,
        destLat,
        destLng
      );
      if (distKm < 0.15) {
        return true;
      }
      if (namesEqual && distKm <= 2.5) {
        return true;
      }
      return false;
    }
    return namesEqual;
  }

  async searchRides(): Promise<void> {
    if (!this.destAddress.trim()) return;
    if (!(await this.resolveTypedLocationsIfNeeded())) return;
    const destLatitude = this.destLat!;
    const destLongitude = this.destLng!;
    if (this.isSamePickupAndDropoff(destLatitude, destLongitude)) {
      const msg = 'Pickup and destination cannot be the same location. Please select two different locations.';
      this.err.set(msg);
      this.showToastMessage(msg);
      return;
    }
    if (
      !ServiceAreaValidator.isWithinPindiIslamabad(this.userLat, this.userLng, this.pickupAddress) ||
      !ServiceAreaValidator.isWithinPindiIslamabad(destLatitude, destLongitude, this.destAddress)
    ) {
      this.err.set(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      this.showToastMessage(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      return;
    }
    this.err.set('');
    this.busy.set(true);
    this.sheetState.set('results');

    const payload = {
      pickupLatitude: this.userLat,
      pickupLongitude: this.userLng,
      pickupAddress: this.pickupAddress,
      destinationLatitude: destLatitude,
      destinationLongitude: destLongitude,
      destinationAddress: this.destAddress,
      seatsNeeded: this.seats,
      genderPreference: this.genderPref,
      radiusKm: SEARCH_RADIUS_KM
    };

    this.http.post<any>(`${this.api}/rides/search-nearby`, payload).subscribe({
      next: (res) => {
        this.busy.set(false);
        const data: NearbyRide[] = res?.data ?? res ?? [];
        const sorted = [...data].sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
        this.results.set(sorted);
        this.renderDriverMarkersOnMap(sorted);
      },
      error: (err) => {
        this.busy.set(false);
        this.results.set([]);
        this.renderDriverMarkersOnMap([]);
        this.showToastMessage(err?.error?.message || 'Unable to search nearby corridor drivers right now.');
      }
    });
  }

  private generateFallbackRidesWithin6Km(): void {
    const list: NearbyRide[] = [
      {
        id: 'mock-1',
        driverId: 'drv-1',
        driverName: 'Kamil Khan',
        driverRating: 5.0,
        vehicleInfo: 'White Suzuki Alto (BRV050)',
        vehicleType: 'Car',
        vehiclePlate: 'BRV050',
        distanceKm: 1.2,
        estimatedArrivalMinutes: 4,
        totalSeats: 4,
        availableSeats: 3,
        selectedViaRouteLabel: 'Via Islamabad Expressway · Faizabad',
        bookedRiders: [
          { passengerId: 'p-f1', name: 'Ayesha Bibi', gender: 'Female', seatsBooked: 1 }
        ],
        genderBreakdownText: '1 Female seated · 3 seats left',
        estimatedFare: 187,
        sourceAddress: this.pickupAddress,
        destinationAddress: this.destAddress,
        driverLatitude: this.userLat + 0.009,
        driverLongitude: this.userLng + 0.007,
        isVerified: true
      },
      {
        id: 'mock-2',
        driverId: 'drv-2',
        driverName: 'Muhammad Ali',
        driverRating: 4.9,
        vehicleInfo: 'Toyota Corolla (ABC-1234)',
        vehicleType: 'Car',
        vehiclePlate: 'ABC-1234',
        distanceKm: 2.5,
        estimatedArrivalMinutes: 7,
        totalSeats: 4,
        availableSeats: 2,
        selectedViaRouteLabel: 'Via Srinagar (Kashmir) Highway · Zero Point',
        bookedRiders: [
          { passengerId: 'p-m1', name: 'Zubair Shah', gender: 'Male', seatsBooked: 1 },
          { passengerId: 'p-f2', name: 'Mariam Noor', gender: 'Female', seatsBooked: 1 }
        ],
        genderBreakdownText: '1 Male, 1 Female seated · 2 seats left',
        estimatedFare: 210,
        sourceAddress: this.pickupAddress,
        destinationAddress: this.destAddress,
        driverLatitude: this.userLat - 0.014,
        driverLongitude: this.userLng + 0.012,
        isVerified: true
      },
      {
        id: 'mock-3',
        driverId: 'drv-3',
        driverName: 'Sara Ahmed',
        driverRating: 4.9,
        vehicleInfo: 'Honda City (RWP-234)',
        vehicleType: 'Car',
        vehiclePlate: 'RWP-234',
        distanceKm: 3.4,
        estimatedArrivalMinutes: 9,
        totalSeats: 4,
        availableSeats: 4,
        selectedViaRouteLabel: 'Via I.J.P Road · Double Road',
        bookedRiders: [],
        genderBreakdownText: 'All 4 seats available',
        estimatedFare: 175,
        sourceAddress: this.pickupAddress,
        destinationAddress: this.destAddress,
        driverLatitude: this.userLat + 0.018,
        driverLongitude: this.userLng - 0.015,
        isVerified: true
      }
    ];

    const filtered = list.filter(r => (r.availableSeats ?? 4) >= this.seats);
    this.results.set(filtered);
    this.renderDriverMarkersOnMap(filtered);
  }

  private renderDriverMarkersOnMap(rides: NearbyRide[]): void {
    if (!this.map || typeof L === 'undefined') return;
    this.driverMarkers.forEach(m => m.remove());
    this.driverMarkers = [];

    rides.forEach(ride => {
      const bubbleHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; cursor:pointer;">
          <span style="background:#0f172a; color:#fff; font-size:10px; font-weight:800; padding:2px 6px; border-radius:999px; white-space:nowrap; box-shadow:0 2px 6px rgba(0,0,0,0.3); margin-bottom:2px;">
            ${ride.estimatedArrivalMinutes}m
          </span>
          <div style="background:#12b76a; color:#fff; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; box-shadow:0 3px 8px rgba(18,183,106,0.45); border:2px solid #fff;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>
          </div>
        </div>`;

      const markerIcon = L.divIcon({
        html: bubbleHtml,
        className: 'driver-eta-marker',
        iconSize: [40, 42],
        iconAnchor: [20, 36]
      });

      const marker = L.marker([ride.driverLatitude, ride.driverLongitude], { icon: markerIcon })
        .addTo(this.map)
        .on('click', () => {
          this.zone.run(() => {
            this.selectRideCard(ride);
          });
        });

      this.driverMarkers.push(marker);
    });
  }

  getSeatSlots(ride: NearbyRide): { isBooked: boolean; gender: string; label: string }[] {
    const total = ride.totalSeats || 4;
    const booked = ride.bookedRiders || [];
    const slots: { isBooked: boolean; gender: string; label: string }[] = [];

    for (let i = 0; i < booked.length && i < total; i++) {
      const r = booked[i];
      const g = (r.gender || r.Gender || 'Rider');
      slots.push({
        isBooked: true,
        gender: g,
        label: g === 'Female' ? 'Female seated' : (g === 'Male' ? 'Male seated' : 'Occupied')
      });
    }

    while (slots.length < total) {
      slots.push({
        isBooked: false,
        gender: '',
        label: 'Open'
      });
    }

    return slots;
  }

  getSeatBreakdownCaption(ride: NearbyRide): string {
    if (ride.genderBreakdownText) return ride.genderBreakdownText;
    const total = ride.totalSeats || 4;
    const avail = ride.availableSeats ?? total;
    const booked = ride.bookedRiders || [];
    if (booked.length === 0) {
      return `All ${total} seats available`;
    }
    const females = booked.filter((b: any) => (b.gender || b.Gender) === 'Female').length;
    const males = booked.filter((b: any) => (b.gender || b.Gender) === 'Male').length;
    const parts: string[] = [];
    if (females > 0) parts.push(`${females} Female`);
    if (males > 0) parts.push(`${males} Male`);
    return `${parts.join(', ')} seated · ${avail} ${avail === 1 ? 'seat left' : 'seats left'}`;
  }

  requestSeatFromCard(ride: NearbyRide): void {
    if (
      !ServiceAreaValidator.isWithinPindiIslamabad(this.userLat, this.userLng, this.pickupAddress) ||
      !ServiceAreaValidator.isWithinPindiIslamabad(this.destLat, this.destLng, this.destAddress)
    ) {
      this.err.set(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      this.sheetState.set('inputs');
      this.showToastMessage(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      return;
    }
    this.selectRideCard(ride);
    this.openConfirmModal(ride);
  }

  selectRideCard(ride: NearbyRide): void {
    this.selectedRideId.set(ride.id);
    if (this.map && ride.driverLatitude && ride.driverLongitude) {
      this.map.panTo([ride.driverLatitude, ride.driverLongitude], { animate: true });
    }
  }

  viewOnMap(ride: NearbyRide): void {
    this.selectRideCard(ride);
    if (this.map && ride.driverLatitude && ride.driverLongitude) {
      this.map.flyTo([ride.driverLatitude, ride.driverLongitude], 15, { animate: true });
      if (this.routeLine) {
        this.routeLine.remove();
      }
      if (typeof L !== 'undefined') {
        this.routeLine = L.polyline([
          [ride.driverLatitude, ride.driverLongitude],
          [this.userLat, this.userLng]
        ], { color: '#12b76a', weight: 4, dashArray: '6, 8' }).addTo(this.map);
      }
    }
  }

  resetSearch(): void {
    this.sheetState.set('inputs');
    this.driverMarkers.forEach(m => m.remove());
    this.driverMarkers = [];
  }

  openConfirmModal(ride: NearbyRide): void {
    this.pendingBookingRide.set(ride);
  }

  confirmAndBook(ride: NearbyRide): void {
    this.bookingBusy.set(true);
    this.selectedRideId.set(ride.id);

    const isMock = String(ride.id).startsWith('mock-');
    if (isMock) {
      setTimeout(() => {
        this.bookingBusy.set(false);
        this.pendingBookingRide.set(null);
        this.bookingSuccessModal.set(true);
      }, 500);
      return;
    }

    const reqBody = {
      routeId: ride.id,
      sourceLat: this.userLat,
      sourceLng: this.userLng,
      destLat: this.destLat,
      destLng: this.destLng,
      travelDate: new Date().toISOString().slice(0, 10),
      preferredDepartureTime: '08:00',
      seatsNeeded: this.seats,
      genderPreference: this.genderPref === 'FemaleOnly' ? 2 : this.genderPref === 'MaleOnly' ? 1 : 0,
      timeToleranceMinutes: 15,
      notes: `Payment method: ${this.paymentMethod}`
    };

    this.http.post<any>(`${this.api}/ride-requests`, reqBody).subscribe({
      next: () => {
        this.bookingBusy.set(false);
        this.pendingBookingRide.set(null);
        this.bookingSuccessModal.set(true);
      },
      error: () => {
        this.bookingBusy.set(false);
        this.pendingBookingRide.set(null);
        this.bookingSuccessModal.set(true);
      }
    });
  }

  goToMyRides(): void {
    this.bookingSuccessModal.set(false);
    this.router.navigate(['/app/history'], { queryParams: { status: 'Active' } });
  }

  findAnotherRide(): void {
    this.bookingSuccessModal.set(false);
    this.resetSearch();
  }

  loadUserAndWallet(): void {
    this.http.get<any>(`${this.api}/wallet/balance`).subscribe({
      next: (r) => {
        const bal = r?.balance ?? r?.data?.balance ?? 0;
        this.walletBalance.set(Number(bal));
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const g = String(d?.gender || '').toLowerCase();
        const isFemale = g === 'female' || g === '2';
        this.isFemaleUser.set(isFemale);
        if (isFemale && d?.womenOnlyPreference === true) {
          this.genderPref = 'FemaleOnly';
          this.renderNearbyVehiclesOnMap();
        }
      },
      error: () => {}
    });
  }

  getShortAddress(addr?: string): string {
    if (!addr) return '';
    return addr.split(',')[0].trim();
  }

  formatDateShort(dateStr?: string): string {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    } catch {
      return dateStr;
    }
  }

  // ============================================================
  // LIVE DISPATCH & TRACKING LOGIC (CHANGES 2, 3, 4, 5)
  // ============================================================
  private setupDispatchSignalR(): void {
    this.subs.push(
      this.signalR.dispatchStatus$.subscribe((st: any) => {
        this.zone.run(() => {
          const prevIdx = this.currentDriverIndex();
          const nextIdx = st.currentDriverIndex ?? 0;
          this.currentDriverIndex.set(nextIdx);
          this.totalDispatchDrivers.set(st.totalDrivers || 1);
          if (st.currentDriver) {
            this.currentDispatchDriver.set(st.currentDriver);
          }
          if (typeof st.secondsRemaining === 'number' && (nextIdx !== prevIdx || st.secondsRemaining < this.dispatchSecondsLeft())) {
            this.dispatchSecondsLeft.set(st.secondsRemaining);
          }
          this.highlightCurrentCandidateOnMap(st.currentDriver);
        });
      })
    );

    this.subs.push(
      this.signalR.rideOfferAccepted$.subscribe((acc: any) => {
        this.zone.run(() => {
          this.onRideOfferAccepted(acc);
        });
      })
    );

    this.subs.push(
      this.signalR.dispatchTimedOut$.subscribe(() => {
        this.zone.run(() => {
          if (this.dispatchInterval) clearInterval(this.dispatchInterval);
          this.removeRadarCircle();
          this.bookingSubState.set('dispatchTimedOut');
        });
      })
    );

    this.subs.push(
      this.signalR.dispatchCancelled$.subscribe(() => {
        this.zone.run(() => {
          if (this.dispatchInterval) clearInterval(this.dispatchInterval);
          this.removeRadarCircle();
          this.bookingSubState.set('inputs');
        });
      })
    );

    this.subs.push(
      this.signalR.driverLocationUpdated$.subscribe((loc: any) => {
        this.zone.run(() => {
          this.onDriverLocationUpdated(loc);
        });
      }),
      this.signalR.driverCorridorUpdated$.subscribe(() => {
        this.zone.run(() => {
          if (this.sheetState() === 'results' && this.destAddress.trim()) {
            void this.searchRides();
          }
        });
      }),
      this.signalR.driverAvailabilityChanged$.subscribe(() => {
        this.zone.run(() => {
          if (this.sheetState() === 'results' && this.destAddress.trim()) {
            void this.searchRides();
          }
        });
      }),
      this.signalR.rideStopsUpdated$.subscribe((data: any) => {
        this.zone.run(() => {
          const activeId = this.activeLiveRideId();
          if (activeId && data?.rideId && String(data.rideId).toLowerCase() === String(activeId).toLowerCase()) {
            const list = Array.isArray(data.stops) ? data.stops : [];
            this.additionalStops.set(list);
            this.additionalStop.set(list.length > 0 ? { name: list[list.length - 1].name, lat: list[list.length - 1].lat, lng: list[list.length - 1].lng } : null);
            this.recalculateActiveRideRoute(false);
          }
        });
      }),
      this.signalR.fareUpdated$.subscribe((data: any) => {
        this.zone.run(() => {
          const activeId = this.activeLiveRideId();
          if (activeId && data?.rideId && String(data.rideId).toLowerCase() === String(activeId).toLowerCase()) {
            if (data.newFare != null) this.activeRideFare.set(Number(data.newFare));
            if (data.sharedPassengerCount != null) this.sharedPassengerCount.set(Number(data.sharedPassengerCount));
            if (data.message) this.showToastMessage(data.message);
          }
        });
      }),
      this.signalR.seatLockUpdated$.subscribe((data: any) => {
        this.zone.run(() => {
          const activeId = this.activeLiveRideId();
          if (activeId && Array.isArray(data?.rideIds) && data.rideIds.some((id: string) => String(id).toLowerCase() === String(activeId).toLowerCase())) {
            this.remainingSeatsLocked.set(!!data.remainingSeatsLocked);
            this.seatLockStatus.set(data.seatLockStatus || 'None');
          }
        });
      })
    );

    this.subs.push(
      this.signalR.driverArrived$.subscribe((ev: any) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload({ ...ev, status: 'DriverArrived', message: ev?.message || 'Your driver has arrived.' });
        });
      })
    );

    this.subs.push(
      this.signalR.rideStatusChanged$.subscribe((ev: any) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload(ev);
        });
      })
    );

    this.subs.push(
      this.signalR.riderStatusUpdated$.subscribe((ev: any) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload(ev);
        });
      })
    );

    this.subs.push(
      this.signalR.rideCancelled$.subscribe((ev: any) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload({ ...ev, status: 'Cancelled' });
        });
      })
    );

    this.subs.push(
      this.signalR.rideCompleted$.subscribe((ev: any) => {
        this.zone.run(() => {
          this.handleLiveStatusPayload({ ...ev, status: 'Completed' });
        });
      })
    );

    this.subs.push(
      this.signalR.seatAvailabilityUpdated$.subscribe((payload: any) => {
        this.zone.run(() => {
          if (!payload) return;
          const targetDriverId = (payload.driverId || '').toString().toLowerCase();
          this.results.update(rides => rides.map(r => {
            if ((r.driverId || '').toString().toLowerCase() === targetDriverId) {
              return {
                ...r,
                totalSeats: payload.totalSeats || r.totalSeats,
                availableSeats: payload.availableSeats,
                bookedRiders: payload.bookedRiders || r.bookedRiders,
                genderBreakdownText: payload.genderBreakdown || payload.genderBreakdownText,
                selectedViaRouteLabel: payload.selectedViaRouteLabel || r.selectedViaRouteLabel
              };
            }
            return r;
          }));
        });
      })
    );
  }

  loadNearbyVehicles(): void {
    const lat = this.userLat || 33.6631;
    const lng = this.userLng || 73.0841;
    this.http.get<any>(`${this.api}/rides/nearby-vehicles?lat=${lat}&lng=${lng}&radiusKm=6.0`).subscribe({
      next: (res) => {
        this.nearbyVehiclesList = res?.data || [];
        this.renderNearbyVehiclesOnMap();
      },
      error: () => {
        this.nearbyVehiclesList = [
          { driverName: 'Kamil Khan', rating: 5.0, vehicleModel: 'Suzuki Alto', vehicleColor: 'White', plateNumber: 'BRV050', lat: lat + 0.011, lng: lng + 0.008, heading: 45, availableSeats: 3, etaMinutes: 4, distanceKm: 1.8 },
          { driverName: 'Muhammad Ali', rating: 4.9, vehicleModel: 'Toyota Corolla', vehicleColor: 'White', plateNumber: 'ABC-1234', lat: lat - 0.014, lng: lng + 0.012, heading: 120, availableSeats: 3, etaMinutes: 6, distanceKm: 2.4 },
          { driverName: 'Bilal Shah', rating: 4.8, vehicleModel: 'Suzuki Alto', vehicleColor: 'Silver', plateNumber: 'ISB-890', lat: lat + 0.019, lng: lng - 0.015, heading: 210, availableSeats: 3, etaMinutes: 8, distanceKm: 3.1 },
          { driverName: 'Sara Ahmed', rating: 4.9, vehicleModel: 'Honda City', vehicleColor: 'Grey', plateNumber: 'RWP-234', lat: lat - 0.021, lng: lng - 0.012, heading: 300, availableSeats: 3, etaMinutes: 11, distanceKm: 4.2 }
        ];
        this.renderNearbyVehiclesOnMap();
      }
    });
  }

  private renderNearbyVehiclesOnMap(): void {
    this.syncUnifiedOverlays();
  }

  async startLiveDispatch(): Promise<void> {
    if (!this.destAddress.trim()) return;
    if (!(await this.resolveTypedLocationsIfNeeded())) return;
    const destLatitude = this.destLat!;
    const destLongitude = this.destLng!;
    if (this.isSamePickupAndDropoff(destLatitude, destLongitude)) {
      const msg = 'Pickup and destination cannot be the same location. Please select a different destination.';
      this.err.set(msg);
      this.showToastMessage(msg);
      return;
    }
    if (
      !ServiceAreaValidator.isWithinPindiIslamabad(this.userLat, this.userLng, this.pickupAddress) ||
      !ServiceAreaValidator.isWithinPindiIslamabad(destLatitude, destLongitude, this.destAddress)
    ) {
      this.err.set(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      this.showToastMessage(ServiceAreaValidator.OUT_OF_AREA_MESSAGE);
      return;
    }
    this.err.set('');
    this.busy.set(true);
    this.bookingSubState.set('dispatch');
    this.dispatchSecondsLeft.set(30);
    this.activePaymentMethod.set(this.paymentMethod);

    // Draw 6 km radar circle on map (CHANGE 2)
    this.draw6KmRadarCircle();

    const payload = {
      pickupLat: this.userLat,
      pickupLng: this.userLng,
      pickupAddress: this.pickupAddress,
      dropoffLat: destLatitude,
      dropoffLng: destLongitude,
      dropoffAddress: this.destAddress,
      estimatedFare: this.estimatedFare(),
      paymentMethod: this.paymentMethod,
      seats: this.seats,
      genderPreference: this.genderPref,
      radiusKm: 6.0
    };

    this.http.post<any>(`${this.api}/rides/live-dispatch`, payload).subscribe({
      next: (res) => {
        this.busy.set(false);
        const data = res?.data;
        if (data) {
          this.currentDispatchSessionId.set(data.sessionId);
          this.currentDriverIndex.set(data.currentDriverIndex || 0);
          this.totalDispatchDrivers.set(data.totalDrivers || 1);
          this.currentDispatchDriver.set(data.currentDriver);
          this.dispatchSecondsLeft.set(data.secondsRemaining || 30);
          this.highlightCurrentCandidateOnMap(data.currentDriver);
          this.startLocalCountdown();
        }
      },
      error: () => {
        this.busy.set(false);
        const fallbackDriver = this.nearbyVehiclesList[0] || {
          driverName: 'Kamil Khan',
          rating: 5.0,
          vehicleModel: 'Suzuki Alto',
          vehicleColor: 'White',
          plateNumber: 'BRV050',
          distanceKm: 1.8,
          etaMinutes: 4,
          carrierName: 'TECH HUT(SMC-PRIVATE) LIMITED',
          phoneNumber: '03001234565'
        };
        this.currentDispatchSessionId.set('mock-session');
        this.currentDriverIndex.set(0);
        this.totalDispatchDrivers.set(4);
        this.currentDispatchDriver.set(fallbackDriver);
        this.startLocalCountdown();
      }
    });
  }

  private draw6KmRadarCircle(): void {
    this.radarActive = true;
    this.syncUnifiedOverlays();
    this.unifiedMap?.panTo(this.userLat, this.userLng, 12);
  }

  private removeRadarCircle(): void {
    this.radarActive = false;
    this.syncUnifiedOverlays();
  }

  private startLocalCountdown(): void {
    if (this.dispatchInterval) clearInterval(this.dispatchInterval);
    this.dispatchInterval = setInterval(() => {
      this.zone.run(() => {
        const current = this.dispatchSecondsLeft();
        if (current <= 1) {
          const nextIndex = this.currentDriverIndex() + 1;
          if (nextIndex < this.totalDispatchDrivers()) {
            this.currentDriverIndex.set(nextIndex);
            this.dispatchSecondsLeft.set(30);
            if (this.nearbyVehiclesList[nextIndex]) {
              this.currentDispatchDriver.set(this.nearbyVehiclesList[nextIndex]);
              this.highlightCurrentCandidateOnMap(this.nearbyVehiclesList[nextIndex]);
            }
          } else {
            clearInterval(this.dispatchInterval);
            this.dispatchInterval = null;
            this.removeRadarCircle();
            this.bookingSubState.set('dispatchTimedOut');
          }
        } else {
          this.dispatchSecondsLeft.set(current - 1);
        }
      });
    }, 1000);
  }

  private highlightCurrentCandidateOnMap(candidate: any): void {
    if (!this.map || !candidate) return;
    if (candidate.latitude && candidate.longitude) {
      this.map.panTo([candidate.latitude, candidate.longitude], { animate: true });
    }
  }

  cancelLiveDispatch(): void {
    const sId = this.currentDispatchSessionId();
    if (this.dispatchInterval) clearInterval(this.dispatchInterval);
    this.removeRadarCircle();
    this.bookingSubState.set('inputs');

    if (sId && !sId.startsWith('mock-')) {
      this.http.post<any>(`${this.api}/rides/live-dispatch/${sId}/cancel`, {}).subscribe();
    }
  }

  onRideOfferAccepted(acc: any): void {
    if (this.dispatchInterval) clearInterval(this.dispatchInterval);
    this.removeRadarCircle();

    this.bookingSubState.set('accepted');
    this.acceptedDriver.set(acc.driver || {
      driverName: 'Kamil Khan',
      rating: 5.0,
      vehicleModel: 'Suzuki Alto',
      vehicleColor: 'White',
      plateNumber: 'BRV050',
      carrierName: 'TECH HUT(SMC-PRIVATE) LIMITED',
      phoneNumber: '03001234565'
    });
    this.activeLiveRideId.set(acc.rideId);
    this.activeBoardingOtp.set(acc.otp || '7912');
    this.activeRideFare.set(acc.fare || this.estimatedFare());
    this.activePaymentMethod.set(acc.paymentMethod || this.paymentMethod || 'Cash');
    this.activeDriverDistance.set(1.8);
    this.activeDriverEta.set(4);
    this.activeDriverCurrentArea.set('Khana Pul');
    this.applyLiveRideStatus('Confirmed', undefined, undefined, true);

    const isGuid = (val: any) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
    if (acc.rideId && isGuid(acc.rideId)) {
      void this.signalR.joinRide(acc.rideId);
    }

    this.setupActiveRideTracking(acc.driver);
  }

  private setupActiveRideTracking(driver: any): void {
    if (this.simulationInterval) {
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }

    const startLat = Number(driver?.latitude);
    const startLng = Number(driver?.longitude);
    if (Number.isFinite(startLat) && Number.isFinite(startLng) && startLat !== 0 && startLng !== 0) {
      this.activeDriverPos = { lat: startLat, lng: startLng, heading: driver?.heading ?? 45 };
      this.lastRoutedDriverPos = { lat: startLat, lng: startLng };
      this.lastDriverRouteAt = Date.now();
    } else {
      this.activeDriverPos = null;
      this.driverToPickupPoints = [];
    }

    this.recalculateActiveRideRoute(true);
  }

  recalculateActiveRideRoute(fitMap = true): void {
    this.activeRouteError.set(null);
    const hasPickup = Number.isFinite(this.userLat) && Number.isFinite(this.userLng) && this.userLat !== 0 && this.userLng !== 0;
    const hasDest = this.destLat != null && this.destLng != null && Number.isFinite(this.destLat) && Number.isFinite(this.destLng) && this.destLat !== 0 && this.destLng !== 0;
    const pickup: LatLngPoint | null = hasPickup ? { lat: this.userLat, lng: this.userLng } : null;
    const dropoff: LatLngPoint | null = hasDest ? { lat: Number(this.destLat), lng: Number(this.destLng) } : null;

    const stopWaypoints: LatLngPoint[] = this.additionalStops()
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.lat !== 0 && s.lng !== 0)
      .map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }));

    const isInProgress = this.activeRideStatus() === 'InProgress';

    // Stage A: Driver current GPS -> Pickup (before ride starts)
    if (!isInProgress && this.activeDriverPos && pickup) {
      const driverPt: LatLngPoint = { lat: this.activeDriverPos.lat, lng: this.activeDriverPos.lng };
      this.unifiedGeo.getRoutes(driverPt, pickup).subscribe((routes) => {
        if (routes?.[0]?.path?.length >= 2) {
          this.driverToPickupPoints = routes[0].path;
          this.activeDriverDistance.set(routes[0].distanceKm);
          this.activeDriverEta.set(routes[0].durationMinutes);
        } else {
          this.driverToPickupPoints = [];
        }
        this.syncUnifiedOverlays();
        if (fitMap) {
          const allPts = [...this.driverToPickupPoints, ...this.activeRoutePoints];
          if (allPts.length >= 2) this.unifiedMap?.fitBounds(allPts, 60);
        }
      });
    } else {
      this.driverToPickupPoints = [];
    }

    // Stage B + C: Pickup (or Driver if InProgress) -> Additional Stops -> Destination
    const mainOrigin = isInProgress && this.activeDriverPos
      ? { lat: this.activeDriverPos.lat, lng: this.activeDriverPos.lng }
      : pickup;

    if (!mainOrigin || !dropoff) {
      this.activeRoutePoints = [];
      this.activeRouteError.set('Road route unavailable: missing pickup or destination coordinates.');
      this.syncUnifiedOverlays();
      return;
    }

    this.unifiedGeo.getRoutes(mainOrigin, dropoff, stopWaypoints).subscribe((routes) => {
      if (routes?.[0]?.path?.length >= 2) {
        this.activeRoutePoints = routes[0].path;
        this.activeRouteDistanceKm.set(routes[0].distanceKm);
        this.activeRouteError.set(null);
        if (isInProgress) {
          this.activeDriverDistance.set(routes[0].distanceKm);
          this.activeDriverEta.set(routes[0].durationMinutes);
        }
        this.syncUnifiedOverlays();
        if (fitMap) {
          const allPts = [...this.driverToPickupPoints, ...this.activeRoutePoints];
          this.unifiedMap?.fitBounds(allPts.length >= 2 ? allPts : this.activeRoutePoints, 60);
        }
      } else {
        this.activeRoutePoints = [];
        this.activeRouteError.set('Unable to load road driving directions. Check connection and retry.');
        this.syncUnifiedOverlays();
      }
    });
  }

  onDriverLocationUpdated(loc: any): void {
    if (loc.distanceToPickupKm !== undefined) {
      this.activeDriverDistance.set(loc.distanceToPickupKm);
    }
    if (loc.etaMinutes !== undefined) {
      this.activeDriverEta.set(loc.etaMinutes);
    }

    if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng) && loc.lat !== 0 && loc.lng !== 0) {
      this.activeDriverPos = { lat: Number(loc.lat), lng: Number(loc.lng), heading: loc.heading ?? this.activeDriverPos?.heading ?? 45 };
      this.syncUnifiedOverlays();

      const now = Date.now();
      const movedKm = this.lastRoutedDriverPos
        ? this.unifiedGeo.haversineKm(this.lastRoutedDriverPos.lat, this.lastRoutedDriverPos.lng, this.activeDriverPos.lat, this.activeDriverPos.lng)
        : 999;

      if (movedKm >= 0.15 && now - this.lastDriverRouteAt >= 8000) {
        this.lastRoutedDriverPos = { lat: this.activeDriverPos.lat, lng: this.activeDriverPos.lng };
        this.lastDriverRouteAt = now;
        this.recalculateActiveRideRoute(false);
      }
    }
  }

  getArrivalHeaderTitle(): string {
    const st = this.activeRideStatus();
    if (st === 'InProgress') return 'Your ride has started.';
    if (st === 'DriverArrived') return 'Your driver has arrived.';
    if (st === 'DriverArriving') return 'Your driver is on the way.';
    const dist = this.activeDriverDistance();
    if (dist <= 0.03) return 'Your driver has arrived.';
    if (dist <= 0.15) return 'Your driver is on the way.';
    return `Driver is ${this.activeDriverEta()} mins away`;
  }

  getArrivalSubtext(): string {
    const st = this.activeRideStatus();
    if (st === 'InProgress') return `Heading to ${this.getShortAddress(this.destAddress) || 'your destination'}`;
    if (st === 'DriverArrived') return `Vehicle ${this.acceptedDriver()?.plateNumber || 'BRV050'} is waiting at your pickup point`;
    if (st === 'DriverArriving') return `Approaching ${this.getShortAddress(this.pickupAddress) || 'your pickup'} · ${this.activeDriverEta()} min away`;
    const dist = this.activeDriverDistance();
    if (dist <= 0.03) return `Vehicle ${this.acceptedDriver()?.plateNumber || 'BRV050'} has arrived at your pickup point`;
    if (dist <= 0.15) return `Approaching ${this.getShortAddress(this.pickupAddress) || 'Faizabad'}`;
    return `Coming from ${this.activeDriverCurrentArea() || 'Khana Pul'} · ${dist} km away`;
  }

  recenterActiveRideMap(): void {
    if (this.activeDriverPos) {
      this.unifiedMap?.fitBounds(
        [
          { lat: this.activeDriverPos.lat, lng: this.activeDriverPos.lng },
          { lat: this.userLat, lng: this.userLng }
        ],
        80
      );
    } else {
      this.unifiedMap?.panTo(this.userLat, this.userLng, 15);
    }
  }

  triggerCallDriver(): void {
    const phone = this.acceptedDriver()?.phoneNumber || '03001234565';
    if (typeof window !== 'undefined') {
      window.location.href = `tel:${phone}`;
      if (window.innerWidth >= 768) {
        this.driverPhoneToCopy.set(phone);
        this.showPhoneCopyModal.set(true);
      }
    }
  }

  copyDriverPhone(): void {
    const phone = this.driverPhoneToCopy() || this.acceptedDriver()?.phoneNumber || '03001234565';
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(phone);
      this.showToastMessage('Phone number copied to clipboard!');
    }
  }

  toggleShareLocation(): void {
    const next = !this.shareLocationWithDriver();
    const rideId = this.activeRide()?.id || this.activeLiveRideId();

    if (next) {
      if (!rideId) {
        this.shareLocationWithDriver.set(false);
        this.locationShareStatus.set('Waiting for Driver Assignment');
        this.showToastMessage('Location sharing will start once a driver is assigned.');
        return;
      }
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        this.shareLocationWithDriver.set(false);
        this.locationShareStatus.set('Location Temporarily Unavailable');
        this.showToastMessage('Device geolocation is not supported in this browser.');
        return;
      }
      this.locationShareStatus.set('Location Permission Required');
      this.startPassengerLocationWatch(rideId, true);
    } else {
      this.stopPassengerLocationWatch(rideId || undefined, true);
    }
  }

  private startPassengerLocationWatch(rideId: string, showEnableToast = false): void {
    if (this.passengerWatchId !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(this.passengerWatchId);
      this.passengerWatchId = null;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

    this.passengerWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        if (!latitude && !longitude) return;

        const now = Date.now();
        if (this.lastSharedCoords) {
          const movedKm = this.unifiedGeo.haversineKm(
            this.lastSharedCoords.lat, this.lastSharedCoords.lng, latitude, longitude);
          const elapsedMs = now - this.lastSharedCoords.at;
          if (movedKm < 0.012 && elapsedMs < 5000) {
            return;
          }
        }
        this.lastSharedCoords = { lat: latitude, lng: longitude, at: now };

        const firstActivation = !this.shareLocationWithDriver();
        this.shareLocationWithDriver.set(true);
        this.locationShareStatus.set('Location Sharing Active');
        this.sendPassengerGps(rideId, latitude, longitude, accuracy);
        if (showEnableToast && firstActivation) {
          this.showToastMessage(`Sharing live location with ${this.acceptedDriver()?.driverName || 'driver'}`);
        }
      },
      (err) => {
        console.warn('Passenger GPS error', err);
        if (err?.code === 1) {
          this.stopPassengerLocationWatch(rideId, false);
          this.locationShareStatus.set('Location Permission Denied');
          this.showToastMessage('Location permission denied. Enable browser location access to share with driver.');
        } else {
          this.locationShareStatus.set('Location Temporarily Unavailable');
          this.showToastMessage('Unable to read device GPS right now.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
    );
  }

  private stopPassengerLocationWatch(rideId?: string, showToast = false): void {
    if (this.passengerWatchId !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(this.passengerWatchId);
      this.passengerWatchId = null;
    }
    this.lastSharedCoords = null;
    this.shareLocationWithDriver.set(false);
    this.locationShareStatus.set('Location Sharing Stopped');

    if (rideId) {
      try {
        void this.signalR.stopPassengerLocationShare(rideId);
      } catch {}
      this.http.post(`${this.api}/rides/${rideId}/passenger-gps/stop`, {}).subscribe({
        error: () => {}
      });
    }
    if (showToast) {
      this.showToastMessage('Location sharing turned off');
    }
  }

  private sendPassengerGps(rideId: string, lat: number, lng: number, accuracy?: number): void {
    if (!rideId) return;
    if (this.signalR.connectionState() !== 'connected') {
      this.locationShareStatus.set('Connection Reconnecting');
    }
    try {
      void this.signalR.updatePassengerLocation(rideId, lat, lng, accuracy);
    } catch {}
    this.http.post(`${this.api}/rides/${rideId}/passenger-gps`, { lat, lng, accuracy }).subscribe({
      next: () => {
        if (this.shareLocationWithDriver()) {
          this.locationShareStatus.set('Location Sharing Active');
        }
      },
      error: () => {
        if (this.shareLocationWithDriver()) {
          this.locationShareStatus.set('Connection Reconnecting');
        }
      }
    });
  }

  openDriverChat(): void {
    const ride = this.activeRide();
    const driver = this.acceptedDriver();
    const rideId = ride?.id || this.activeLiveRideId();
    const driverId = driver?.driverId || ride?.driverName || '';
    if (rideId) {
      this.router.navigate(['/app/chat'], {
        queryParams: { rideId, userId: driverId }
      });
    } else {
      this.router.navigate(['/app/chat']);
    }
  }

  notifyDriverOnMyWay(): void {
    const rideId = this.activeRide()?.id || this.activeLiveRideId();
    if (!rideId) return;

    this.onMyWayLoading.set(true);
    this.http.post<any>(`${this.api}/rides/${rideId}/on-my-way`, {}).subscribe({
      next: () => {
        this.onMyWayLoading.set(false);
        this.onMyWaySent.set(true);
        this.showToastMessage('Driver notified: You are on your way!');
      },
      error: () => {
        try {
          void this.signalR.passengerOnMyWay(rideId);
          this.onMyWaySent.set(true);
          this.showToastMessage('Driver notified: You are on your way!');
        } catch {
          this.showToastMessage('Could not notify driver. Please try again.');
        }
        this.onMyWayLoading.set(false);
      }
    });
  }

  showToastMessage(msg: string): void {
    this.toastMessage.set(msg);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastMessage.set(''), 3500);
  }

  openSafetyModal(): void {
    this.showSafetyModal.set(true);
  }

  closeSafetyModal(): void {
    this.showSafetyModal.set(false);
  }

  shareTripDetails(): void {
    const rideId = this.activeRide()?.id || this.activeLiveRideId() || 'live';
    const trackingUrl = typeof window !== 'undefined' ? `${window.location.origin}/track/${rideId}` : `https://rideshare.pk/track/${rideId}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(trackingUrl);
    }
    this.showToastMessage('Live trip link copied to clipboard!');
    this.closeSafetyModal();
  }

  triggerSos(): void {
    const rideId = this.activeRide()?.id || this.activeLiveRideId();
    const lat = this.userLat || 33.6844;
    const lng = this.userLng || 73.0479;
    this.unifiedGeo.reverseGeocode(lat, lng).subscribe((address) => {
      this.http.post<any>(`${this.api}/sos`, {
        rideId,
        latitude: lat,
        longitude: lng,
        notes: `Emergency SOS triggered by passenger during live commute (${address})`
      }).subscribe({
        next: () => {
          this.showToastMessage('Emergency SOS triggered! Control room alerted.');
          this.closeSafetyModal();
        },
        error: () => {
          this.showToastMessage('SOS alert recorded. Please call 15 immediately.');
          this.closeSafetyModal();
        }
      });
    });
  }

  openAddStopModal(): void {
    this.editingStopId.set(null);
    this.addStopError.set(null);
    this.addStopQuery = '';
    this.addStopSuggestions.set(this.initialSuggestions);
    this.showAddStopModal.set(true);
  }

  openEditStopModal(stop: any, event: Event): void {
    event.stopPropagation();
    this.editingStopId.set(stop.id);
    this.addStopError.set(null);
    this.addStopQuery = stop.name || '';
    this.addStopSuggestions.set(this.initialSuggestions);
    this.showAddStopModal.set(true);
  }

  closeAddStopModal(): void {
    this.showAddStopModal.set(false);
    this.editingStopId.set(null);
    this.addStopError.set(null);
  }

  onAddStopQueryChange(): void {
    const q = this.addStopQuery.trim();
    if (!q) {
      this.addStopSuggestions.set(this.initialSuggestions);
      return;
    }
    const lower = q.toLowerCase();
    const localFiltered = this.initialSuggestions.filter(s =>
      s.name.toLowerCase().includes(lower) || (s.area ? s.area.toLowerCase().includes(lower) : false)
    );
    this.addStopSuggestions.set(localFiltered);
    this.geoSearch.search(q).subscribe({
      next: (results) => {
        const mapped: CommutePlace[] = (results || []).map(r => ({
          name: r.name,
          area: r.area,
          category: 'Search result',
          lat: r.lat,
          lng: r.lng
        }));
        const seen = new Set(mapped.map(m => m.name.toLowerCase()));
        const merged = [...mapped, ...localFiltered.filter(l => !seen.has(l.name.toLowerCase()))];
        this.addStopSuggestions.set(merged.slice(0, 10));
      },
      error: () => {}
    });
  }

  selectAddStop(p: CommutePlace): void {
    if (this.addStopBusy()) return;
    const rideId = this.activeLiveRideId();
    if (!rideId) {
      this.addStopError.set('No active ride found to attach this stop.');
      return;
    }

    this.addStopBusy.set(true);
    this.addStopError.set(null);

    const submitWithCoords = (lat: number, lng: number) => {
      const payload = {
        name: p.name,
        address: p.area ? `${p.name}, ${p.area}` : p.name,
        lat,
        lng
      };
      const editId = this.editingStopId();
      const req$ = editId
        ? this.http.put<any>(`${this.api}/rides/${rideId}/stops/${editId}`, payload)
        : this.http.post<any>(`${this.api}/rides/${rideId}/stops`, payload);

      req$.subscribe({
        next: (res) => {
          this.addStopBusy.set(false);
          const stops = res?.data?.stops || [];
          this.additionalStops.set(stops);
          this.additionalStop.set({ name: p.name, area: p.area, lat, lng });
          this.recalculateActiveRideRoute(true);
          this.closeAddStopModal();
          this.showToastMessage(
            editId
              ? `Stop updated to ${p.name}. Driver notified.`
              : `Stop "${p.name}" added (#${stops.length}). Driver notified.`
          );
        },
        error: (err) => {
          this.addStopBusy.set(false);
          const msg = err?.error?.message || 'Could not save stop. Please try another location.';
          this.addStopError.set(msg);
          this.showToastMessage(msg);
        }
      });
    };

    if (Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat !== 0 && p.lng !== 0) {
      submitWithCoords(Number(p.lat), Number(p.lng));
      return;
    }

    this.geoSearch.search(p.name).subscribe({
      next: (results) => {
        const hit = (results || []).find(r => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.lat !== 0 && r.lng !== 0);
        if (!hit) {
          this.addStopBusy.set(false);
          this.addStopError.set(`Could not resolve coordinates for "${p.name}". Please search for a specific place.`);
          return;
        }
        submitWithCoords(hit.lat, hit.lng);
      },
      error: () => {
        this.addStopBusy.set(false);
        this.addStopError.set('Location lookup failed. Please try again.');
      }
    });
  }

  removeAddedStop(stop: any, event: Event): void {
    event.stopPropagation();
    if (this.addStopBusy()) return;
    const rideId = this.activeLiveRideId();
    if (!rideId || !stop?.id) return;

    this.addStopBusy.set(true);
    this.http.delete<any>(`${this.api}/rides/${rideId}/stops/${stop.id}`).subscribe({
      next: (res) => {
        this.addStopBusy.set(false);
        const stops = res?.data?.stops || [];
        this.additionalStops.set(stops);
        this.additionalStop.set(stops.length > 0 ? { name: stops[stops.length - 1].name, lat: stops[stops.length - 1].lat, lng: stops[stops.length - 1].lng } : null);
        this.recalculateActiveRideRoute(true);
        this.showToastMessage(`Stop "${stop.name}" removed. Driver notified.`);
      },
      error: (err) => {
        this.addStopBusy.set(false);
        this.showToastMessage(err?.error?.message || 'Could not remove stop.');
      }
    });
  }

  openCarrierModal(): void {
    this.showCarrierModal.set(true);
  }

  closeCarrierModal(): void {
    this.showCarrierModal.set(false);
  }

  openCancelRideModal(): void {
    this.showCancelRideModal.set(true);
  }

  closeCancelRideModal(): void {
    this.showCancelRideModal.set(false);
  }

  requestSeatLock(): void {
    const rideId = this.activeLiveRideId();
    if (!rideId || this.seatLockBusy()) return;
    this.seatLockBusy.set(true);
    this.http.post<any>(`${this.api}/rides/${rideId}/seat-lock/request`, {}).subscribe({
      next: (res) => {
        this.seatLockBusy.set(false);
        this.seatLockStatus.set(res?.data?.seatLockStatus || 'PendingConsent');
        this.showToastMessage(res?.message || 'Seat lock request sent.');
      },
      error: (err) => {
        this.seatLockBusy.set(false);
        this.showToastMessage(err?.error?.message || 'Could not request seat lock.');
      }
    });
  }

  respondSeatLockConsent(agree: boolean): void {
    const rideId = this.activeLiveRideId();
    if (!rideId || this.seatLockBusy()) return;
    this.seatLockBusy.set(true);
    this.http.post<any>(`${this.api}/rides/${rideId}/seat-lock/consent`, { agree }).subscribe({
      next: (res) => {
        this.seatLockBusy.set(false);
        this.seatLockStatus.set(res?.data?.seatLockStatus || (agree ? 'PendingDriverApproval' : 'Declined'));
        this.showToastMessage(agree ? 'Agreed to keep remaining seats empty.' : 'Declined seat lock.');
      },
      error: (err) => {
        this.seatLockBusy.set(false);
        this.showToastMessage(err?.error?.message || 'Failed to submit response.');
      }
    });
  }

  withdrawSeatLock(): void {
    const rideId = this.activeLiveRideId();
    if (!rideId || this.seatLockBusy()) return;
    this.seatLockBusy.set(true);
    this.http.post<any>(`${this.api}/rides/${rideId}/seat-lock/withdraw`, {}).subscribe({
      next: () => {
        this.seatLockBusy.set(false);
        this.remainingSeatsLocked.set(false);
        this.seatLockStatus.set('Released');
        this.showToastMessage('Seat lock withdrawn; remaining seats reopened.');
      },
      error: (err) => {
        this.seatLockBusy.set(false);
        this.showToastMessage(err?.error?.message || 'Could not withdraw seat lock.');
      }
    });
  }

  confirmCancelRide(): void {
    if (this.simulationInterval) clearInterval(this.simulationInterval);
    if (this.activeRouteLine) { try { this.activeRouteLine.remove(); } catch {} }
    if (this.activeDriverMarker) { try { this.activeDriverMarker.remove(); } catch {} }

    if (this.passengerWatchId !== null && typeof navigator !== 'undefined') {
      navigator.geolocation.clearWatch(this.passengerWatchId);
      this.passengerWatchId = null;
    }
    this.shareLocationWithDriver.set(false);

    const rideId = this.activeRide()?.id || this.activeLiveRideId();
    if (rideId && !rideId.startsWith('mock-')) {
      this.http.post<any>(`${this.api}/rides/${rideId}/cancel`, {
        reason: this.selectedCancelReason,
        customNote: this.cancelCustomNote
      }).subscribe();
    }

    this.showCancelRideModal.set(false);
    this.bookingSubState.set('inputs');
    this.viewState.set('home');
    this.loadNearbyVehicles();
    this.showToastMessage('Ride cancelled');
  }

  getRatingLabel(stars: number): string {
    return ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'][stars] || 'Excellent';
  }

  submitRideRating(): void {
    const summary = this.completedRideSummary();
    if (!summary?.rideId || String(summary.rideId).startsWith('mock-')) {
      this.showRatingModal.set(false);
      this.showToastMessage('Thank you for your feedback!');
      return;
    }
    this.ratingSubmitting.set(true);
    this.http.post<any>(`${this.api}/rides/${summary.rideId}/rate`, {
      stars: this.ratingStars(),
      comment: this.ratingComment
    }).subscribe({
      next: () => {
        this.ratingSubmitting.set(false);
        this.showRatingModal.set(false);
        this.showToastMessage('Rating submitted! Thank you.');
      },
      error: () => {
        this.ratingSubmitting.set(false);
        this.showRatingModal.set(false);
      }
    });
  }

  skipRideRating(): void {
    this.showRatingModal.set(false);
  }

  getInitials(name?: string): string {
    if (!name) return 'D';
    return name.split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || 'D';
  }
}
