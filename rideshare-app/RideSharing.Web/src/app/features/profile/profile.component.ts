import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

interface CommutePatternData {
  hasPattern: boolean;
  ridesCompleted?: number;
  ridesNeeded?: number;
  message?: string;
  primarySource?: string;
  primaryDestination?: string;
  typicalDepartureTime?: string;
  confidenceScore?: number;
  estimatedWeeklySavings?: number;
  ridesAnalyzed?: number;
}

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="rs-page">
      <!-- Alerts -->
      <div *ngIf="err()" class="alert-box err-box">{{ err() }}</div>
      <div *ngIf="msg()" class="alert-box ok-box">{{ msg() }}</div>

      <!-- SECTION 1 — HEADER (Centered Identity Card) -->
      <section class="card id-card header-centered">
        <div class="avatar-circle">
          <img *ngIf="avatarUrl()" [src]="avatarUrl()" alt="Profile photo" class="avatar-img" />
          <span *ngIf="!avatarUrl()" class="avatar-initials">{{ initials() }}</span>
          <label class="camera-btn" title="Upload new photo">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#374151" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
              <circle cx="12" cy="13" r="4"></circle>
            </svg>
            <input type="file" accept="image/jpeg,image/png,image/webp" (change)="onFileSelected($event)" style="display:none;" />
          </label>
        </div>
        <div class="name-badge-row centered">
          <h1 class="user-fullname">{{ firstName || 'Fatima' }} {{ lastName || 'Khan' }}</h1>
          <span class="role-pill">Passenger</span>
        </div>
        <p class="member-since centered">Member since Nov 2026</p>
        <div class="quick-stats-row centered">
          <span class="qstat-chip">🚗 {{ completedRides || 3 }} Completed rides</span>
          <span class="qstat-chip verified-chip">✓ Verified</span>
        </div>
        <div *ngIf="avatarUrl()" class="avatar-remove-row centered">
          <button type="button" class="remove-photo-btn" (click)="removeAvatar()" [disabled]="uploading()">Remove photo</button>
        </div>
        <div *ngIf="uploading()" class="uploading-text centered">Uploading photo...</div>
      </section>

      <!-- SECTION 2 — PERSONAL INFO -->
      <section class="card form-card">
        <div class="card-head-split">
          <h2 class="section-title">Personal Info</h2>
          <button *ngIf="!isEditMode()" type="button" class="btn-outline edit-pill-btn" (click)="enableEditMode()">
            ✏️ Edit profile
          </button>
        </div>

        <!-- VIEW MODE (Default) -->
        <div *ngIf="!isEditMode()" class="view-profile-grid">
          <div class="view-item">
            <span class="v-lbl">Full name</span>
            <strong class="v-val">{{ firstName || 'Fatima' }} {{ lastName || 'Khan' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Email address</span>
            <strong class="v-val">{{ email || 'you@example.com' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Phone number</span>
            <div class="v-val-locked">
              <strong>{{ phone || '+92 300 1234567' }}</strong>
              <span class="lock-icon" title="Phone number cannot be changed. Contact support to update.">🔒</span>
            </div>
          </div>
          <div class="view-item">
            <span class="v-lbl">WhatsApp number</span>
            <strong class="v-val">{{ whatsAppNumber || 'Not set' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Gender</span>
            <strong class="v-val">{{ gender || 'Not specified' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">City</span>
            <strong class="v-val">{{ city || 'Islamabad' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Area / Sector</span>
            <strong class="v-val">{{ homeArea || 'Not set' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Work / Study area</span>
            <strong class="v-val">{{ workArea || 'Not set' }}</strong>
          </div>
          <div class="view-item">
            <span class="v-lbl">Institution / Workplace</span>
            <strong class="v-val">{{ institutionName || 'Not set' }}</strong>
          </div>
          <div class="view-item full">
            <span class="v-lbl">Bio</span>
            <strong class="v-val">{{ bio || 'No bio provided yet.' }}</strong>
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
              <input class="inp" type="email" [(ngModel)]="email" placeholder="you@example.com" />
            </label>

            <!-- Locked Phone Field -->
            <div class="locked-field">
              <label class="lbl">Phone number (Locked)</label>
              <div class="locked-value">
                <span>{{ phone || '+92 300 1234567' }}</span>
                <span class="lock-icon" title="Phone number cannot be changed. Contact support to update.">🔒</span>
              </div>
              <small class="locked-hint">Phone number cannot be changed. Contact support to update.</small>
            </div>
          </div>

          <div class="grid-2">
            <label class="lbl">
              WhatsApp number (optional)
              <input class="inp" type="tel" [(ngModel)]="whatsAppNumber" placeholder="03XXXXXXXXX" maxlength="11" />
            </label>
            <label class="lbl">
              Gender
              <select class="inp" [(ngModel)]="gender" (ngModelChange)="onGenderChange()">
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="PreferNotToSay">Prefer not to say</option>
              </select>
            </label>
          </div>

          <div class="grid-2">
            <label class="lbl">
              Date of birth
              <input class="inp" type="date" [(ngModel)]="dateOfBirth" />
            </label>
            <label class="lbl">
              City
              <select class="inp" [(ngModel)]="city">
                <option value="Islamabad">Islamabad</option>
                <option value="Rawalpindi">Rawalpindi</option>
              </select>
            </label>
          </div>

          <div class="grid-3">
            <label class="lbl">
              Area / Sector
              <input class="inp" type="text" [(ngModel)]="homeArea" placeholder="e.g. F-10/3" />
            </label>
            <label class="lbl">
              Work / Study area
              <input class="inp" type="text" [(ngModel)]="workArea" placeholder="e.g. Blue Area" />
            </label>
            <label class="lbl">
              Institution / Workplace
              <input class="inp" type="text" [(ngModel)]="institutionName" placeholder="e.g. NUST / FAST" />
            </label>
          </div>

          <div class="full-field">
            <label class="lbl">
              Bio <small class="char-count">({{ bio.length }}/150)</small>
            </label>
            <textarea class="inp txt-area" [(ngModel)]="bio" maxlength="150" rows="2" placeholder="Write a short bio..."></textarea>
          </div>

          <div class="btn-actions-row">
            <button type="button" class="btn-outline" (click)="cancelEditMode()" [disabled]="busy()">
              Cancel
            </button>
            <button type="button" class="btn-primary save-btn-pill" (click)="save()" [disabled]="busy()">
              {{ busy() ? 'Saving...' : 'Save changes' }}
            </button>
          </div>
        </div>
      </section>

      <!-- SECTION 3 — COMMUTE PREFERENCES -->
      <section class="card prefs-card">
        <h2 class="section-title">Commute Preferences</h2>
        
        <div class="grid-2">
          <label class="lbl">
            Preferred departure time
            <input class="inp" type="time" [(ngModel)]="preferredDepartureTime" />
          </label>
          <div class="lbl">
            Commute days
            <div class="days-strip">
              <button
                type="button"
                *ngFor="let day of weekDays"
                class="day-chip"
                [class.active]="isDaySelected(day)"
                (click)="toggleDay(day)"
              >
                {{ day }}
              </button>
            </div>
          </div>
        </div>

        <div class="pref-toggles-list">
          <!-- Women-Only Matching (Shown for Female) -->
          <div class="pref-toggle-row" *ngIf="gender === 'Female' || isFemale()">
            <div>
              <strong class="pref-title">Women-only rides</strong>
              <p class="pref-desc">Connect exclusively with verified women commuters.</p>
            </div>
            <label class="switch">
              <input type="checkbox" [(ngModel)]="womenOnlyPreference" />
              <span class="slider round"></span>
            </label>
          </div>

          <div class="pref-toggle-row">
            <div>
              <strong class="pref-title">Chat before booking</strong>
              <p class="pref-desc">Ask riders to message you before booking.</p>
            </div>
            <label class="switch">
              <input type="checkbox" [(ngModel)]="requireChatRequest" />
              <span class="slider round"></span>
            </label>
          </div>

          <div class="pref-toggle-row">
            <div>
              <strong class="pref-title">SMS alerts for ride updates</strong>
              <p class="pref-desc">Get texts when your driver is on the way or arrives.</p>
            </div>
            <label class="switch">
              <input type="checkbox" [(ngModel)]="notifyStatus" />
              <span class="slider round"></span>
            </label>
          </div>

          <div class="pref-toggle-row">
            <div>
              <strong class="pref-title">Email receipts</strong>
              <p class="pref-desc">Get a receipt emailed after every ride.</p>
            </div>
            <label class="switch">
              <input type="checkbox" [(ngModel)]="notifyMatch" />
              <span class="slider round"></span>
            </label>
          </div>
        </div>
      </section>

      <!-- SECTION 5 — COMMUTE PATTERN CARD -->
      <section class="card pattern-card">
        <div class="pattern-header">
          <h2 class="section-title">Your Travel Habits</h2>
          <span class="badge-smart">Smart Insights</span>
        </div>

        <!-- Locked State (rides < 10) -->
        <div *ngIf="!commutePattern?.hasPattern" class="pattern-locked-view">
          <div class="locked-icon-banner">🔒</div>
          <h3 class="locked-title">Complete 10 rides to unlock your commute pattern insights</h3>
          <p class="locked-subtitle">{{ commutePattern?.ridesCompleted || 4 }} of 10 rides completed ({{ ((commutePattern?.ridesCompleted || 4) / 10) * 100 }}%)</p>
          <div class="progress-bar-wrap">
            <div class="progress-fill" [style.width.%]="((commutePattern?.ridesCompleted || 4) / 10) * 100"></div>
          </div>
          <p class="progress-note">Our AI will automatically map your optimal corridor and calculate weekly savings.</p>
        </div>

        <!-- Unlocked State (rides >= 10) -->
        <div *ngIf="commutePattern?.hasPattern" class="pattern-unlocked-view">
          <div class="pattern-grid">
            <div class="pat-item">
              <span class="pat-lbl">Primary Route</span>
              <span class="pat-val">{{ commutePattern?.primarySource }} → {{ commutePattern?.primaryDestination }}</span>
            </div>
            <div class="pat-item">
              <span class="pat-lbl">Typical Departure</span>
              <span class="pat-val">{{ commutePattern?.typicalDepartureTime || '08:15 AM' }}</span>
            </div>
            <div class="pat-item">
              <span class="pat-lbl">Pattern Confidence</span>
              <span class="pat-val">{{ commutePattern?.confidenceScore || 78 }}%</span>
            </div>
            <div class="pat-item">
              <span class="pat-lbl">Est. Weekly Savings</span>
              <span class="pat-val text-green">PKR {{ commutePattern?.estimatedWeeklySavings || 1450 }}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .rs-page {
      max-width: 860px;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
      font-family: inherit;
    }

    .card {
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 18px;
      padding: 1.5rem;
      margin-bottom: 1.5rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }

    .section-title {
      font-size: 1.25rem;
      font-weight: 800;
      color: #111827;
      margin: 0 0 1.25rem;
    }

    /* Section 1: Centered Identity Card */
    .header-centered {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 2rem 1.5rem;
    }

    .avatar-circle {
      position: relative;
      width: 80px;
      height: 80px;
      border-radius: 50%;
      background: #12b76a;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.75rem;
      font-weight: 700;
      margin: 0 auto 1rem;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.25);
    }

    .avatar-img {
      width: 100%;
      height: 100%;
      border-radius: 50%;
      object-fit: cover;
    }

    .camera-btn {
      position: absolute;
      bottom: 0;
      right: 0;
      background: #ffffff;
      border: 1.5px solid #e5e7eb;
      border-radius: 50%;
      width: 28px;
      height: 28px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
      transition: all 0.15s ease;
    }

    .camera-btn:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
      transform: scale(1.08);
    }

    .name-badge-row.centered {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      margin-bottom: 0.35rem;
    }

    .member-since.centered {
      text-align: center;
      margin: 0 0 0.85rem;
    }

    .quick-stats-row.centered {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .avatar-remove-row.centered {
      display: flex;
      justify-content: center;
      margin-top: 0.75rem;
    }

    .uploading-text.centered {
      text-align: center;
      margin-top: 0.5rem;
    }

    .user-fullname {
      font-size: 1.5rem;
      font-weight: 800;
      color: #111827;
      margin: 0;
    }

    .role-pill {
      background: #f0fdf4;
      color: #15803d;
      border: 1px solid #bbf7d0;
      border-radius: 999px;
      padding: 3px 12px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .member-since {
      color: #6b7280;
      font-size: 0.875rem;
      margin: 0.25rem 0 0.75rem;
    }

    .quick-stats-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
    }

    .qstat-chip {
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      color: #374151;
    }

    .verified-chip {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #047857;
    }

    .avatar-remove-row {
      margin-top: 0.5rem;
    }

    .remove-photo-btn {
      background: none;
      border: none;
      color: #dc2626;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
      text-decoration: underline;
    }

    .uploading-text {
      color: #12b76a;
      font-size: 0.8rem;
      font-weight: 600;
      margin-top: 0.25rem;
    }

    /* Form Grids */
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.25rem;
      margin-bottom: 1.1rem;
    }

    .grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 1.25rem;
      margin-bottom: 1.1rem;
    }

    @media (max-width: 720px) {
      .grid-2, .grid-3 {
        grid-template-columns: 1fr;
        gap: 0.85rem;
      }
      .id-wrapper {
        flex-direction: column;
        align-items: flex-start;
      }
    }

    .lbl {
      display: flex;
      flex-direction: column;
      font-size: 0.85rem;
      font-weight: 600;
      color: #374151;
      gap: 0.4rem;
    }

    .req {
      color: #dc2626;
    }

    .inp {
      width: 100%;
      min-height: 44px;
      padding: 0.6rem 0.85rem;
      border-radius: 10px;
      border: 1.5px solid #d1d5db;
      font-size: 0.95rem;
      background: #ffffff;
      color: #111827;
      box-sizing: border-box;
      transition: border-color 0.15s, box-shadow 0.15s;
    }

    .inp:focus {
      outline: none;
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }

    .txt-area {
      resize: vertical;
      min-height: 70px;
    }

    .full-field {
      margin-bottom: 1.25rem;
    }

    /* VIEW / EDIT MODE STYLING */
    .card-head-split {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
    }
    .edit-pill-btn {
      height: 38px;
      min-height: 38px;
      padding: 0 16px;
      font-size: 0.85rem;
    }
    .view-profile-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 1.25rem;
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
      font-size: 0.78rem;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .v-val {
      font-size: 0.95rem;
      color: #0f172a;
      font-weight: 600;
    }
    .v-val-locked {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn-actions-row {
      display: flex;
      justify-content: flex-end;
      gap: 12px;
      margin-top: 1.5rem;
    }
    .save-btn-pill {
      min-height: 44px;
      padding: 0 24px;
    }

    /* SUPPORT CARD */
    .support-card {
      background: #ffffff;
    }
    .support-card-inner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1.5rem;
      flex-wrap: wrap;
    }
    .support-desc {
      color: #64748b;
      font-size: 0.95rem;
      margin: 0.35rem 0 0;
      line-height: 1.45;
    }
    .support-contact-btn {
      border-color: #12b76a;
      color: #12b76a;
      text-decoration: none;
      padding: 0 22px;
      min-height: 44px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .support-contact-btn:hover {
      background: #e8faf3;
      border-color: #0ea35d;
      color: #0ea35d;
    }

    .char-count {
      color: #9ca3af;
      font-weight: 400;
    }

    /* Locked Phone Field */
    .locked-field {
      display: flex;
      flex-direction: column;
    }

    .locked-value {
      background: #f3f4f6;
      border: 1.5px solid #e5e7eb;
      border-radius: 10px;
      padding: 0.6rem 0.85rem;
      min-height: 44px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      color: #6b7280;
      font-weight: 600;
      box-sizing: border-box;
    }

    .locked-hint {
      color: #9ca3af;
      font-size: 0.75rem;
      margin-top: 0.35rem;
    }

    .btn-right-row {
      display: flex;
      justify-content: flex-end;
      margin-top: 1.25rem;
    }

    .save-profile-btn {
      background: #12b76a;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      min-height: 48px;
      padding: 0 2rem;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(18, 183, 106, 0.3);
      transition: background 0.15s;
    }

    .save-profile-btn:hover:not(:disabled) {
      background: #0ea35d;
    }

    @media (max-width: 600px) {
      .save-profile-btn {
        width: 100%;
      }
    }

    /* Commute Days */
    .days-strip {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }

    .day-chip {
      background: #f3f4f6;
      border: 1px solid #e5e7eb;
      color: #4b5563;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
    }

    .day-chip.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    /* Preferences Toggles */
    .pref-toggles-list {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
      margin-top: 1.25rem;
      border-top: 1px solid #f3f4f6;
      padding-top: 1.25rem;
    }

    .pref-toggle-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }

    .pref-title {
      display: block;
      color: #1f2937;
      font-size: 0.95rem;
    }

    .pref-desc {
      margin: 0.15rem 0 0;
      color: #6b7280;
      font-size: 0.825rem;
    }

    /* Switch */
    .switch {
      position: relative;
      display: inline-block;
      width: 44px;
      height: 24px;
      flex-shrink: 0;
    }

    .switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }

    .slider {
      position: absolute;
      cursor: pointer;
      top: 0; left: 0; right: 0; bottom: 0;
      background-color: #d1d5db;
      transition: .3s;
    }

    .slider:before {
      position: absolute;
      content: "";
      height: 18px; width: 18px;
      left: 3px; bottom: 3px;
      background-color: white;
      transition: .3s;
    }

    input:checked + .slider {
      background-color: #12b76a;
    }

    input:checked + .slider:before {
      transform: translateX(20px);
    }

    .slider.round {
      border-radius: 999px;
    }

    .slider.round:before {
      border-radius: 50%;
    }

    /* Rating Card */
    .rating-overview {
      display: flex;
      gap: 2rem;
      align-items: center;
    }

    @media (max-width: 640px) {
      .rating-overview {
        flex-direction: column;
        align-items: flex-start;
      }
    }

    .rating-big-box {
      text-align: center;
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 1.25rem 1.75rem;
      flex-shrink: 0;
    }

    .rating-score {
      font-size: 2.5rem;
      font-weight: 800;
      color: #111827;
      line-height: 1;
    }

    .stars-row {
      font-size: 1.15rem;
      margin: 0.35rem 0;
    }

    .rating-count {
      font-size: 0.8rem;
      color: #6b7280;
    }

    .reviews-list {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .review-item {
      background: #ffffff;
      border-left: 3px solid #12b76a;
      padding: 0.5rem 0.85rem;
    }

    .review-text {
      font-size: 0.9rem;
      font-weight: 500;
      color: #1f2937;
    }

    .review-author {
      font-size: 0.78rem;
      color: #6b7280;
      margin-top: 0.2rem;
    }

    /* Pattern Card */
    .pattern-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
    }

    .badge-smart {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      color: #15803d;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .pattern-locked-view {
      text-align: center;
      padding: 1.5rem;
      background: #f9fafb;
      border: 1px dashed #d1d5db;
      border-radius: 14px;
    }

    .locked-icon-banner {
      font-size: 2rem;
      margin-bottom: 0.5rem;
    }

    .locked-title {
      font-size: 1.05rem;
      font-weight: 700;
      color: #374151;
      margin: 0 0 0.35rem;
    }

    .locked-subtitle {
      font-size: 0.875rem;
      color: #12b76a;
      font-weight: 600;
      margin: 0 0 1rem;
    }

    .progress-bar-wrap {
      width: 100%;
      max-width: 380px;
      height: 10px;
      background: #e5e7eb;
      border-radius: 999px;
      margin: 0 auto 0.75rem;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      background: #12b76a;
      border-radius: 999px;
      transition: width 0.3s;
    }

    .progress-note {
      font-size: 0.8rem;
      color: #6b7280;
      margin: 0;
    }

    .pattern-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
    }

    .pat-item {
      background: #f9fafb;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 1rem;
    }

    .pat-lbl {
      display: block;
      font-size: 0.78rem;
      color: #6b7280;
      font-weight: 600;
      margin-bottom: 0.25rem;
    }

    .pat-val {
      font-size: 1rem;
      font-weight: 700;
      color: #111827;
    }

    .text-green {
      color: #12b76a;
    }

    /* Alerts */
    .alert-box {
      padding: 0.85rem 1.1rem;
      border-radius: 12px;
      margin-bottom: 1.25rem;
      font-size: 0.9rem;
      font-weight: 600;
    }

    .err-box {
      background: #fee2e2;
      border: 1px solid #fca5a5;
      color: #b91c1c;
    }

    .ok-box {
      background: #dcfce7;
      border: 1px solid #86efac;
      color: #15803d;
    }
  `]
})
export class ProfileComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  firstName = 'Fatima';
  lastName = 'Khan';
  email = 'fatima.khan@example.pk';
  phone = '+92 300 1234567';
  whatsAppNumber = '';
  gender = 'Female';
  dateOfBirth = '1998-05-14';
  city = 'Islamabad';
  homeArea = 'F-10/3';
  workArea = 'Blue Area';
  institutionName = 'NUST / Fast';
  bio = 'Daily commuter between F-10 and Blue Area.';

  preferredDepartureTime = '08:15';
  weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  selectedDays: string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  womenOnlyPreference = true;
  requireChatRequest = false;
  notifyStatus = true;
  notifyMatch = true;

  completedRides = 3;
  totalRides = 4;
  avgRating = 4.3;
  memberSince = '2026-11-01';

  commutePattern: CommutePatternData | null = {
    hasPattern: false,
    ridesCompleted: 4,
    ridesNeeded: 10,
    message: 'Complete 10 rides to unlock your commute pattern insights.'
  };

  avatarUrl = signal<string>('');
  uploading = signal<boolean>(false);
  busy = signal<boolean>(false);
  err = signal<string>('');
  msg = signal<string>('');

  ngOnInit(): void {
    this.loadProfile();
    this.loadCommutePattern();
  }

  isFemale(): boolean {
    return (this.gender || '').toLowerCase() === 'female';
  }

  onGenderChange(): void {
    if (!this.isFemale()) {
      this.womenOnlyPreference = false;
    }
  }

  initials(): string {
    const fn = (this.firstName || 'F').trim().charAt(0);
    const ln = (this.lastName || 'K').trim().charAt(0);
    return (fn + ln).toUpperCase() || 'FK';
  }

  memberSinceFormatted(): string {
    if (!this.memberSince) return 'Nov 2026';
    try {
      const d = new Date(this.memberSince);
      return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    } catch {
      return 'Nov 2026';
    }
  }

  isDaySelected(day: string): boolean {
    return this.selectedDays.includes(day);
  }

  toggleDay(day: string): void {
    if (this.selectedDays.includes(day)) {
      this.selectedDays = this.selectedDays.filter(d => d !== day);
    } else {
      this.selectedDays.push(day);
    }
  }

  loadProfile(): void {
    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        if (d?.firstName) this.firstName = d.firstName;
        if (d?.lastName) this.lastName = d.lastName;
        if (d?.email) this.email = d.email;
        if (d?.phoneNumber || d?.phone) this.phone = d.phoneNumber || d.phone;
        if (d?.whatsAppNumber) this.whatsAppNumber = d.whatsAppNumber;
        if (d?.gender != null) this.gender = String(d.gender);
        if (d?.bio) this.bio = d.bio;
        if (d?.homeArea) this.homeArea = d.homeArea;
        if (d?.workArea) this.workArea = d.workArea;
        if (d?.institutionName) this.institutionName = d.institutionName;
        if (d?.womenOnlyPreference !== undefined) this.womenOnlyPreference = !!d.womenOnlyPreference;
        if (d?.requireChatRequest !== undefined) this.requireChatRequest = !!d.requireChatRequest;
        if (d?.completedRides) this.completedRides = d.completedRides;
        if (d?.totalRides) this.totalRides = d.totalRides;
        if (d?.createdAt) this.memberSince = d.createdAt;

        const img = d?.profilePictureUrl || d?.profileImageUrl || '';
        if (img) {
          const fullImg = img.startsWith('http') ? img : `${this.api.replace('/api/v1', '')}${img}`;
          this.avatarUrl.set(fullImg);
        }
      },
      error: () => {}
    });
  }

  loadCommutePattern(): void {
    this.http.get<CommutePatternData>(`${this.api}/users/me/commute-pattern`).subscribe({
      next: (res) => {
        if (res) {
          this.commutePattern = res;
        }
      },
      error: () => {}
    });
  }

  onFileSelected(event: any): void {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      this.err.set('Photo must be under 2 MB.');
      return;
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      this.err.set('Only JPG, PNG and WebP images are allowed.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e: any) => {
      this.avatarUrl.set(e.target.result);
    };
    reader.readAsDataURL(file);

    this.uploading.set(true);
    this.err.set('');
    this.msg.set('');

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
        this.err.set(e.error?.message || 'Upload failed. Max 2MB.');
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
      error: (e) => {
        this.uploading.set(false);
        this.err.set(e.error?.message || 'Failed to remove photo.');
      }
    });
  }

  isEditMode = signal(false);
  private originalSnapshot: any = null;

  enableEditMode(): void {
    this.originalSnapshot = {
      firstName: this.firstName,
      lastName: this.lastName,
      email: this.email,
      whatsAppNumber: this.whatsAppNumber,
      gender: this.gender,
      dateOfBirth: this.dateOfBirth,
      city: this.city,
      homeArea: this.homeArea,
      workArea: this.workArea,
      institutionName: this.institutionName,
      bio: this.bio
    };
    this.isEditMode.set(true);
  }

  cancelEditMode(): void {
    if (this.originalSnapshot) {
      this.firstName = this.originalSnapshot.firstName;
      this.lastName = this.originalSnapshot.lastName;
      this.email = this.originalSnapshot.email;
      this.whatsAppNumber = this.originalSnapshot.whatsAppNumber;
      this.gender = this.originalSnapshot.gender;
      this.dateOfBirth = this.originalSnapshot.dateOfBirth;
      this.city = this.originalSnapshot.city;
      this.homeArea = this.originalSnapshot.homeArea;
      this.workArea = this.originalSnapshot.workArea;
      this.institutionName = this.originalSnapshot.institutionName;
      this.bio = this.originalSnapshot.bio;
    }
    this.isEditMode.set(false);
  }

  save(): void {
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    const payload = {
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      email: this.email.trim(),
      whatsAppNumber: this.whatsAppNumber.trim() || undefined,
      gender: this.gender || undefined,
      bio: this.bio.trim(),
      homeArea: this.homeArea.trim(),
      workArea: this.workArea.trim(),
      institutionName: this.institutionName.trim(),
      womenOnlyPreference: this.womenOnlyPreference,
      requireChatRequest: this.requireChatRequest
    };

    this.http.put<any>(`${this.api}/users/me`, payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.msg.set('Profile updated');
        this.isEditMode.set(false);
        setTimeout(() => this.msg.set(''), 3500);
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Could not save. Please check your info.');
      }
    });
  }
}
