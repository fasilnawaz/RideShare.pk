import { Component, OnInit, OnDestroy, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';
import {
  DriverService,
  DriverProfile,
  DriverRide,
  DriverRidesResponse,
  IncomingRideRequest,
  DriverPerformance,
  DriverWalletSummary,
  DriverWalletTransaction
} from '../../core/services/driver.service';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';

@Component({
  selector: 'app-driver-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="rs-page">
      <!-- Inline Messages / Alerts -->
      <div *ngIf="err()" class="alert-box err-box">
        <span>{{ err() }}</span>
        <button type="button" class="alert-dismiss" (click)="err.set('')">×</button>
      </div>
      <div *ngIf="msg()" class="alert-box ok-box">
        <span>{{ msg() }}</span>
        <button type="button" class="alert-dismiss" (click)="msg.set('')">×</button>
      </div>

      <!-- ================================================================ -->
      <!-- 1. HEADER (Driver Identity, Availability, Quick Menu)            -->
      <!-- ================================================================ -->
      <section class="card id-card header-centered">
        <!-- Avatar Circle with Camera Icon -->
        <div class="avatar-circle">
          <img *ngIf="avatarUrl()" [src]="avatarUrl()" alt="Driver photo" class="avatar-img" />
          <span *ngIf="!avatarUrl()" class="avatar-initials">{{ initials() }}</span>
          <label class="camera-btn" title="Upload new photo">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#374151" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
              <circle cx="12" cy="13" r="4"></circle>
            </svg>
            <input type="file" accept="image/jpeg,image/png,image/webp" (change)="onFileSelected($event)" style="display:none;" />
          </label>
        </div>

        <!-- Name & Driver Pill -->
        <div class="name-badge-row centered">
          <h1 class="user-fullname">{{ firstName || 'Muhammad' }} {{ lastName || 'Ali' }}</h1>
          <span class="role-pill-driver">Driver</span>
        </div>
        <p class="member-since centered">Registered commercial commuter driver</p>

        <!-- Availability Toggle & Rating Chips -->
        <div class="quick-stats-row centered">
          <!-- Availability Toggle -->
          <button
            type="button"
            class="availability-toggle-btn"
            [class.is-online]="isAvailable && (walletSummary()?.balance ?? 1) > 0"
            [class.is-offline]="!isAvailable || (walletSummary()?.balance ?? 1) <= 0"
            [class.is-blocked]="(walletSummary()?.balance ?? 1) <= 0"
            (click)="toggleOnlineAvailability()"
            [disabled]="togglingAvailability()"
            [title]="(walletSummary()?.balance ?? 1) <= 0 ? 'Recharge required to go online' : 'Click to toggle availability'">
            <span class="status-dot"></span>
            <span>{{ (walletSummary()?.balance ?? 1) <= 0 ? 'Offline (Recharge required)' : (isAvailable ? 'Online' : 'Offline') }}</span>
          </button>

          <!-- Rating Chip -->
          <span class="qstat-chip">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b" stroke-width="1.5">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
            </svg>
            <span>{{ (performance()?.averageRating ?? 4.8) | number:'1.1-1' }} Rating</span>
          </span>

          <!-- Verified Chip -->
          <span class="qstat-chip verified-chip">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#047857" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>Verified</span>
          </span>

          <!-- Completed Rides Chip -->
          <span class="qstat-chip">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect>
              <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>
            </svg>
            <span>{{ totalRidesCompleted || 35 }} Completed</span>
          </span>
        </div>

        <div *ngIf="avatarUrl()" class="avatar-remove-row centered">
          <button type="button" class="remove-photo-btn" (click)="removeAvatar()" [disabled]="uploading()">Remove photo</button>
        </div>
        <div *ngIf="uploading()" class="uploading-text centered">Uploading photo...</div>
      </section>

      <!-- ================================================================ -->
      <!-- 2. PERSONAL INFO / VEHICLE / PREFERENCES SECTIONS                -->
      <!-- ================================================================ -->
      <!-- Personal Info -->
      <section class="card form-card">
        <div class="card-head-split">
          <h2 class="section-title">Personal info</h2>
          <button *ngIf="!isEditMode()" type="button" class="btn-outline edit-pill-btn" (click)="enableEditMode()">
            <app-rs-icon name="edit" [size]="14" color="#374151"></app-rs-icon>
            <span>Edit profile</span>
          </button>
        </div>

        <!-- VIEW MODE -->
        <div *ngIf="!isEditMode()" class="view-profile-grid">
          <div class="view-item">
            <span class="v-lbl">Full name</span>
            <strong class="v-val">{{ firstName || 'Muhammad' }} {{ lastName || 'Ali' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Email address</span>
            <strong class="v-val">{{ email || 'driver@rideshare.pk' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Phone number</span>
            <div class="v-val-locked">
              <strong>{{ phone || '+92 312 9876543' }}</strong>
              <span class="lock-icon" title="Phone number cannot be changed. Contact support to update.">
                <app-rs-icon name="lock" [size]="13" color="#94a3b8"></app-rs-icon>
              </span>
            </div>
          </div>
          <div class="view-item">
            <span class="v-lbl">City</span>
            <strong class="v-val">{{ city || 'Islamabad' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Gender</span>
            <strong class="v-val">{{ gender || 'Male' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Driving experience</span>
            <strong class="v-val">{{ yearsOfExperience || 4 }} years</strong>
          </div>
          <div class="view-item full">
            <span class="v-lbl">Bio</span>
            <strong class="v-val">{{ bio || 'Professional commuter driver.' }}</strong>
          </div>
        </div>

        <!-- EDIT MODE -->
        <div *ngIf="isEditMode()" class="edit-profile-form">
          <div class="grid-2">
            <label class="lbl">
              First name <span class="req">*</span>
              <input class="inp" type="text" [(ngModel)]="firstName" placeholder="First name" />
            </label>
            <label class="lbl">
              Last name <span class="req">*</span>
              <input class="inp" type="text" [(ngModel)]="lastName" placeholder="Last name" />
            </label>
          </div>

          <div class="grid-2">
            <label class="lbl">
              Email address <span class="req">*</span>
              <input class="inp" type="email" [(ngModel)]="email" placeholder="driver@rideshare.pk" />
            </label>
            <div class="locked-field">
              <label class="lbl">Phone number (Locked)</label>
              <div class="locked-value">
                <span>{{ phone || '+92 312 9876543' }}</span>
                <span class="lock-icon">
                  <app-rs-icon name="lock" [size]="13" color="#94a3b8"></app-rs-icon>
                </span>
              </div>
            </div>
          </div>

          <div class="grid-2">
            <label class="lbl">
              City
              <select class="inp" [(ngModel)]="city">
                <option value="Islamabad">Islamabad</option>
                <option value="Rawalpindi">Rawalpindi</option>
              </select>
            </label>
            <label class="lbl">
              Gender
              <select class="inp" [(ngModel)]="gender">
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </label>
          </div>

          <label class="lbl">
            Bio
            <textarea class="inp" rows="3" [(ngModel)]="bio" placeholder="Tell passengers about your daily commute..."></textarea>
          </label>

          <div class="form-actions-row">
            <button type="button" class="btn-outline pill-btn" (click)="cancelEditMode()" [disabled]="busy()">Cancel</button>
            <button type="button" class="btn-primary pill-btn" (click)="save()" [disabled]="busy()">Save changes</button>
          </div>
        </div>
      </section>

      <!-- Vehicle & Verification Details -->
      <section class="card vehicle-summary-card">
        <div class="card-head-split">
          <h2 class="section-title">Vehicle details</h2>
          <span class="verified-pill">Active vehicle</span>
        </div>
        <div class="vehicle-specs-grid">
          <div class="v-spec">
            <span class="v-lbl">Make & model</span>
            <strong>{{ vehicleMake }} {{ vehicleModel }} ({{ vehicleYear }})</strong>
          </div>
          <div class="v-spec">
            <span class="v-lbl">Color</span>
            <strong>{{ vehicleColor }}</strong>
          </div>
          <div class="v-spec">
            <span class="v-lbl">Registration number</span>
            <strong class="plate-highlight">{{ vehicleReg }}</strong>
          </div>
          <div class="v-spec">
            <span class="v-lbl">Total seats</span>
            <strong>{{ vehicleSeats }} Passenger seats</strong>
          </div>
        </div>
      </section>

      <!-- Ride Preferences (Gender Filter) -->
      <section class="card gender-filter-card">
        <div class="card-head-split">
          <h2 class="section-title">Ride passenger preference</h2>
          <span class="pref-badge">{{ allowedGender }}</span>
        </div>
        <p class="section-sub">Configure who can match or book seats in your vehicle.</p>
        <div class="gender-options-row">
          <button
            type="button"
            class="filter-pill"
            [class.selected]="allowedGender === 'Anyone'"
            (click)="allowedGender = 'Anyone'; savePreferences()">
            Anyone (All passengers)
          </button>
          <button
            type="button"
            class="filter-pill"
            [class.selected]="allowedGender === 'WomenOnly'"
            (click)="allowedGender = 'WomenOnly'; savePreferences()">
            Female passengers only
          </button>
          <button
            type="button"
            class="filter-pill"
            [class.selected]="allowedGender === 'MenOnly'"
            (click)="allowedGender = 'MenOnly'; savePreferences()">
            Male passengers only
          </button>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .rs-page {
      max-width: 760px;
      margin: 0 auto;
      padding: 16px;
      color: #1e293b;
      font-family: inherit;
    }

    /* Alerts */
    .alert-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-radius: 12px;
      margin-bottom: 16px;
      font-size: 0.9rem;
    }
    .err-box {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
    }
    .ok-box {
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #065f46;
    }
    .alert-dismiss {
      background: none;
      border: none;
      font-size: 1.2rem;
      cursor: pointer;
      color: inherit;
    }

    /* Cards */
    .card {
      background: rgba(255, 255, 255, 0.85);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.6);
      box-shadow: 0 8px 32px 0 rgba(18, 183, 106, 0.08);
      border-radius: 20px;
      padding: 24px;
      margin-bottom: 20px;
      position: relative;
    }

    /* Section 1 Header */
    .header-centered {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      position: relative;
    }
    .avatar-circle {
      width: 90px;
      height: 90px;
      border-radius: 50%;
      background: #f1f5f9;
      position: relative;
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    }
    .avatar-img {
      width: 100%;
      height: 100%;
      border-radius: 50%;
      object-fit: cover;
    }
    .avatar-initials {
      font-size: 2rem;
      font-weight: 800;
      color: #12b76a;
    }
    .camera-btn {
      position: absolute;
      bottom: 0;
      right: 0;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
    }
    .name-badge-row.centered {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .user-fullname {
      font-size: 1.4rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .role-pill-driver {
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
      border-radius: 9999px;
      padding: 2px 10px;
      font-size: 0.75rem;
      font-weight: 700;
    }
    .member-since.centered {
      color: #64748b;
      font-size: 0.85rem;
      margin: 0 0 14px 0;
    }
    .quick-stats-row.centered {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .availability-toggle-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      border: 1px solid transparent;
    }
    .availability-toggle-btn.is-online {
      background: #ecfdf5;
      color: #047857;
      border-color: #a7f3d0;
    }
    .availability-toggle-btn.is-offline {
      background: #f1f5f9;
      color: #64748b;
      border-color: #cbd5e1;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }
    .qstat-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 600;
      color: #334155;
    }
    .verified-chip {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #047857;
    }
    .remove-photo-btn {
      background: none;
      border: none;
      color: #dc2626;
      font-size: 0.8rem;
      cursor: pointer;
      text-decoration: underline;
      margin-top: 8px;
    }

    /* Section Card Common */
    .section-card {
      padding: 24px;
    }
    .card-head-split {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 20px;
      flex-wrap: wrap;
      gap: 12px;
    }
    .head-title-col {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .section-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }
    .section-sub {
      font-size: 0.85rem;
      color: #64748b;
      margin: 0;
    }

    /* Buttons */
    .pill-btn {
      min-height: 44px;
      border-radius: 9999px;
      padding: 10px 20px;
      font-size: 0.9rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.2s;
      text-decoration: none;
      border: none;
    }
    .btn-primary {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.25);
    }
    .btn-primary:hover:not(:disabled) {
      background: #0ea35c;
      transform: translateY(-1px);
    }
    .btn-primary:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .btn-secondary {
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #cbd5e1;
    }
    .btn-secondary:hover {
      background: #e2e8f0;
      color: #0f172a;
    }
    .btn-outline {
      background: transparent;
      border: 1px solid #cbd5e1;
      color: #334155;
    }
    .btn-outline:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }
    .btn-danger {
      background: #dc2626;
      color: #ffffff;
    }
    .btn-danger:hover {
      background: #b91c1c;
    }

    /* 1A. My Rides Tabs */
    .my-rides-header {
      margin-bottom: 12px;
    }
    .rides-tabs-pills {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      padding: 4px;
      width: 100%;
      max-width: 100%;
      border-radius: 999px;
      background: #f1f5f9;
      box-sizing: border-box;
      overflow: hidden;
      margin-bottom: 16px;
    }
    .tab-btn {
      min-width: 0;
      white-space: nowrap;
      text-align: center;
      font-size: 11px;
      font-weight: 700;
      color: #64748b;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 6px 1px;
      border-radius: 999px;
      border: none;
      background: none;
      transition: all 0.2s;
      box-sizing: border-box;
    }
    .tab-btn.active {
      background: #ffffff;
      color: #0f172a;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
    }
    .tab-btn span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pill-count {
      padding: 1px 4px;
      border-radius: 999px;
      background: #e2e8f0;
      font-size: 10px;
      font-weight: 700;
      color: #475569;
      line-height: 1.2;
      flex-shrink: 0;
    }
    .pill-count.badge-active {
      background: #12b76a;
      color: #ffffff;
    }

    /* Ride Cards */
    .rides-list-container {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .ride-card {
      background: rgba(248, 250, 252, 0.9);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      transition: all 0.2s;
    }
    .ride-card.current-active-card {
      border: 2px solid #12b76a;
      background: rgba(240, 253, 244, 0.6);
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.15);
    }
    .ride-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .ride-status-badge {
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .ride-status-badge.status-confirmed, .ride-status-badge.status-inprogress {
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
    }
    .ride-status-badge.status-completed {
      background: #f0fdf4;
      color: #15803d;
      border: 1px solid #bbf7d0;
    }
    .ride-status-badge.status-cancelled {
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }
    .ride-date-time {
      font-size: 0.8rem;
      color: #64748b;
    }

    .ride-route-display {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-left: 4px;
    }
    .route-point {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .pickup-dot {
      color: #12b76a;
      font-size: 0.9rem;
    }
    .dropoff-dot {
      color: #ef4444;
      font-size: 0.9rem;
    }
    .route-connector {
      width: 2px;
      height: 12px;
      background: #cbd5e1;
      margin-left: 3px;
    }
    .route-addr {
      font-size: 0.9rem;
      font-weight: 600;
      color: #1e293b;
    }

    .ride-meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 8px;
      background: #ffffff;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid #f1f5f9;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .meta-lbl {
      font-size: 0.72rem;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 600;
    }
    .meta-val {
      font-size: 0.88rem;
      color: #0f172a;
    }
    .fee-highlight {
      grid-column: 1 / -1;
      border-top: 1px dashed #e2e8f0;
      padding-top: 6px;
      margin-top: 2px;
    }
    .fee-val {
      color: #059669;
      font-weight: 700;
    }

    .passengers-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.82rem;
    }
    .pass-lbl {
      color: #64748b;
    }
    .passenger-chips {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .p-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #334155;
      font-size: 0.78rem;
      font-weight: 600;
    }

    .active-ride-actions {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 4px;
    }
    .action-pill {
      flex: 1;
      min-width: 120px;
    }

    /* Section 3: Existing details */
    .view-profile-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
    }
    .view-item {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .view-item.full {
      grid-column: 1 / -1;
    }
    .v-lbl {
      font-size: 0.75rem;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 600;
    }
    .v-val {
      font-size: 0.95rem;
      color: #0f172a;
    }
    .v-val-locked {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .vehicle-specs-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 14px;
    }
    .v-spec {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .plate-highlight {
      display: inline-block;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      padding: 3px 8px;
      border-radius: 6px;
      font-family: monospace;
      color: #0f172a;
    }
    .verified-pill {
      background: #ecfdf5;
      color: #047857;
      font-size: 0.75rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 9999px;
      border: 1px solid #a7f3d0;
    }
    .gender-options-row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 10px;
    }
    .filter-pill {
      padding: 8px 16px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      font-size: 0.85rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      transition: all 0.2s;
    }
    .filter-pill.selected {
      background: #ecfdf5;
      border-color: #12b76a;
      color: #047857;
    }

    .edit-profile-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .lbl {
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .inp {
      min-height: 42px;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      padding: 8px 12px;
      font-size: 0.9rem;
      outline: none;
    }
    .inp:focus {
      border-color: #12b76a;
    }
    .form-actions-row {
      display: flex;
      gap: 10px;
      justify-content: flex-end;
      margin-top: 8px;
    }


    @media (max-width: 480px) {
      .card, .section-card {
        padding: 14px;
      }
      .rs-page {
        padding: 10px;
      }
    }
    @media (max-width: 360px) {
      .card, .section-card {
        padding: 10px 8px;
      }
      .rs-page {
        padding: 6px;
      }
      .rides-tabs-pills {
        gap: 2px;
        padding: 3px;
      }
      .tab-btn {
        font-size: 10.5px;
        gap: 2px;
        padding: 5px 0px;
      }
      .pill-count {
        font-size: 9.5px;
        padding: 1px 3px;
      }
    }
    @media (max-width: 320px) {
      .card, .section-card {
        padding: 8px 6px;
      }
      .rs-page {
        padding: 4px;
      }
      .rides-tabs-pills {
        gap: 1px;
        padding: 2px;
      }
      .tab-btn {
        font-size: 9.5px;
        gap: 1px;
        padding: 4px 0px;
      }
      .pill-count {
        font-size: 9px;
        padding: 0 2px;
      }
    }
    .spinner-state, .empty-state {
      padding: 32px 16px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      color: #64748b;
    }
    .rs-spinner {
      width: 28px;
      height: 28px;
      border: 3px solid #e2e8f0;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      100% { transform: rotate(360deg); }
    }
    .empty-icon-wrap {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .empty-title {
      font-weight: 700;
      color: #1e293b;
      margin: 0;
      font-size: 1rem;
    }
    .empty-desc {
      font-size: 0.85rem;
      color: #64748b;
      margin: 0;
      max-width: 380px;
      line-height: 1.4;
    }
  `]
})
export class DriverProfileComponent implements OnInit, OnDestroy {
  private driverService = inject(DriverService);
  private signalr = inject(SignalRService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  // Driver Identity
  firstName = 'Muhammad';
  lastName = 'Ali';
  email = 'driver1@rideshare.pk';
  phone = '03001234561';
  city = 'Islamabad';
  gender = 'Male';
  bio = 'Experienced daily commuter driver. Safe, friendly, and non-smoking car.';
  yearsOfExperience = 5;
  corridorSource = 'Faizabad Interchange';
  corridorDest = 'F-10 Markaz';
  isAvailable = true;
  totalRidesCompleted = 35;
  allowedGender: 'Anyone' | 'MenOnly' | 'WomenOnly' = 'Anyone';

  // Vehicle
  vehicleMake = 'Toyota';
  vehicleModel = 'Corolla';
  vehicleYear = 2019;
  vehicleColor = 'White';
  vehicleReg = 'ABC-1234';
  vehicleSeats = 4;

  // State Signals
  readonly isEditMode = signal<boolean>(false);
  readonly avatarUrl = signal<string>('');
  readonly uploading = signal<boolean>(false);
  readonly busy = signal<boolean>(false);
  readonly err = signal<string>('');
  readonly msg = signal<string>('');
  readonly togglingAvailability = signal<boolean>(false);

  // 1A. My Rides
  readonly ridesTab = signal<'active' | 'completed' | 'cancelled'>('active');
  readonly myRides = signal<DriverRide[]>([]);
  readonly ridesActiveCount = signal<number>(0);
  readonly ridesCompletedCount = signal<number>(0);
  readonly ridesCancelledCount = signal<number>(0);
  readonly loadingRides = signal<boolean>(false);

  // Performance Rating & Wallet for header availability
  readonly performance = signal<DriverPerformance | null>(null);
  readonly walletSummary = signal<DriverWalletSummary | null>(null);

  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.loadDriverProfile();
    this.loadPerformance();
    this.loadWalletSummary();
    this.setupSignalR();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  private setupSignalR(): void {
    // Ride status updates
    this.subs.push(
      this.signalr.rideStatusChanged$.subscribe(() => {
        this.loadPerformance();
      })
    );

    this.subs.push(
      this.signalr.rideCompleted$.subscribe(() => {
        this.loadPerformance();
        this.loadWalletSummary();
      })
    );

    // Wallet updates
    this.subs.push(
      this.signalr.driverWalletUpdated$.subscribe(() => {
        this.loadWalletSummary();
      })
    );

    this.subs.push(
      this.signalr.walletUpdated$.subscribe(() => {
        this.loadWalletSummary();
      })
    );
  }

  // ----------------------------------------------------------------
  // Profile & Availability
  // ----------------------------------------------------------------
  loadDriverProfile(): void {
    this.driverService.getMe().subscribe({
      next: res => {
        const d: any = res?.data ?? res;
        if (d?.firstName) this.firstName = d.firstName;
        if (d?.lastName) this.lastName = d.lastName;
        if (d?.email) this.email = d.email;
        if (d?.phone) this.phone = d.phone;
        if (d?.city) this.city = d.city;
        if (d?.gender) this.gender = d.gender;
        if (d?.allowedGender) this.allowedGender = d.allowedGender;
        else if (d?.womenOnlyPreference) this.allowedGender = 'WomenOnly';
        if (d?.bio) this.bio = d.bio;
        if (d?.yearsOfExperience) this.yearsOfExperience = d.yearsOfExperience;
        const bal = this.walletSummary()?.balance ?? 1;
        if (d?.isAvailable !== undefined) this.isAvailable = bal <= 0 ? false : !!d.isAvailable;
        if (d?.totalRidesCompleted) this.totalRidesCompleted = d.totalRidesCompleted;
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/vehicles`).subscribe({
      next: res => {
        const list: any[] = res?.data ?? res ?? [];
        const active = (Array.isArray(list) ? list : []).find(v => v.isActive) || list[0];
        if (active) {
          if (active.make) this.vehicleMake = active.make;
          if (active.model) this.vehicleModel = active.model;
          if (active.year) this.vehicleYear = active.year;
          if (active.color) this.vehicleColor = active.color;
          if (active.registrationNumber) this.vehicleReg = active.registrationNumber;
          if (active.seatingCapacity) this.vehicleSeats = active.seatingCapacity;
        }
      },
      error: () => {}
    });
  }

  toggleOnlineAvailability(): void {
    if ((this.walletSummary()?.balance ?? 1) <= 0) {
      this.err.set('Your wallet balance is PKR 0. You must recharge via EasyPaisa before going online.');
      setTimeout(() => this.err.set(''), 4000);
      return;
    }
    const target = !this.isAvailable;
    this.togglingAvailability.set(true);
    this.driverService.toggleAvailability(target).subscribe({
      next: () => {
        this.togglingAvailability.set(false);
        this.isAvailable = target;
        this.msg.set(`You are now ${target ? 'Online' : 'Offline'}.`);
        setTimeout(() => this.msg.set(''), 3000);
      },
      error: (err: any) => {
        this.togglingAvailability.set(false);
        if (err.status === 402 || err?.error?.code === 'WALLET_INSUFFICIENT') {
          this.err.set('Wallet balance is insufficient. Please recharge via EasyPaisa to go online.');
        } else {
          this.err.set(err?.error?.message || 'Could not change availability.');
        }
      }
    });
  }

  // ----------------------------------------------------------------
  // 1A. My Rides
  // ----------------------------------------------------------------
  loadRides(): void {
    this.loadingRides.set(true);
    this.driverService.getRides(this.ridesTab()).subscribe({
      next: res => {
        this.loadingRides.set(false);
        if (res.success && res.data) {
          const resp = res.data;
          this.ridesActiveCount.set(resp.activeCount || 0);
          this.ridesCompletedCount.set(resp.completedCount || 0);
          this.ridesCancelledCount.set(resp.cancelledCount || 0);
          this.myRides.set(resp.data || []);
        }
      },
      error: () => this.loadingRides.set(false)
    });
  }

  setRidesTab(tab: 'active' | 'completed' | 'cancelled'): void {
    this.ridesTab.set(tab);
    this.loadRides();
  }

  filteredRides(): DriverRide[] {
    return this.myRides();
  }

  emptyRideTitle(): string {
    switch (this.ridesTab()) {
      case 'active': return 'No active rides in progress';
      case 'completed': return 'No completed rides yet';
      case 'cancelled': return 'No cancelled rides';
    }
  }

  emptyRideDesc(): string {
    switch (this.ridesTab()) {
      case 'active': return 'Accept incoming requests below or go online to start taking passengers.';
      case 'completed': return 'Finished passenger trips and commission deductions will appear here.';
      case 'cancelled': return 'Trips cancelled by you or passengers are safely logged here.';
    }
  }

  loadPerformance(): void {
    this.driverService.getPerformance('week').subscribe({
      next: res => {
        if (res.success && res.data) {
          this.performance.set(res.data);
        }
      }
    });
  }

  loadWalletSummary(): void {
    this.driverService.getWallet().subscribe({
      next: res => {
        if (res.success && res.data) {
          this.walletSummary.set(res.data);
          if (res.data.balance <= 0) {
            this.isAvailable = false;
          }
        }
      }
    });
  }

  // ----------------------------------------------------------------
  // Edit Profile & Avatar Helpers
  // ----------------------------------------------------------------
  enableEditMode(): void {
    this.isEditMode.set(true);
    this.msg.set('');
    this.err.set('');
  }

  cancelEditMode(): void {
    this.isEditMode.set(false);
    this.loadDriverProfile();
  }

  initials(): string {
    const fn = (this.firstName || 'M').trim().charAt(0);
    const ln = (this.lastName || 'A').trim().charAt(0);
    return (fn + ln).toUpperCase() || 'MA';
  }

  onFileSelected(event: any): void {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e: any) => {
      this.avatarUrl.set(e.target.result);
    };
    reader.readAsDataURL(file);

    this.uploading.set(true);
    const formData = new FormData();
    formData.append('file', file);

    this.http.post<any>(`${this.api}/users/me/avatar`, formData).subscribe({
      next: (res) => {
        this.uploading.set(false);
        const url = res?.data?.avatarUrl || res?.avatarUrl;
        if (url) {
          const fullImg = url.startsWith('http') ? url : `${this.api.replace('/api/v1', '')}${url}`;
          this.avatarUrl.set(fullImg);
        }
        this.msg.set('Photo updated successfully.');
      },
      error: (e) => {
        this.uploading.set(false);
        this.err.set(e.error?.message || 'Upload failed.');
      }
    });
  }

  removeAvatar(): void {
    if (!confirm('Remove profile photo?')) return;
    this.uploading.set(true);
    this.http.delete(`${this.api}/users/me/avatar`).subscribe({
      next: () => {
        this.uploading.set(false);
        this.avatarUrl.set('');
        this.msg.set('Photo removed.');
      },
      error: () => {
        this.uploading.set(false);
      }
    });
  }

  save(): void {
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    const payload = {
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      email: this.email.trim(),
      city: this.city,
      gender: this.gender,
      bio: this.bio.trim(),
      yearsOfExperience: this.yearsOfExperience
    };

    this.http.put<any>(`${this.api}/drivers/me`, payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.isEditMode.set(false);
        this.msg.set('Profile updated successfully.');
        setTimeout(() => this.msg.set(''), 3000);
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Save failed.');
      }
    });
  }

  savePreferences(): void {
    const requested = this.allowedGender;
    this.err.set('');
    this.http.put<any>(`${this.api}/drivers/me/preferences`, {
      allowedGender: requested,
      womenOnly: requested === 'WomenOnly'
    }).subscribe({
      next: (res) => {
        const saved = res?.data?.allowedGender || requested;
        this.allowedGender = saved;
        this.msg.set(`Passenger preference saved: ${saved === 'WomenOnly' ? 'Women Only' : saved}`);
        setTimeout(() => this.msg.set(''), 2500);
      },
      error: (err: any) => {
        this.err.set(err?.error?.message || 'Could not save passenger preference.');
        this.loadDriverProfile();
        setTimeout(() => this.err.set(''), 4000);
      }
    });
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  formatDate(d: string): string {
    if (!d) return '';
    try {
      const dt = new Date(d);
      return dt.toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return d;
    }
  }
}