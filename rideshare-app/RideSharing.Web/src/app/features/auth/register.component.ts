import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { RegisterRequest } from '../../core/models/auth.models';
import { environment } from '../../../environments/environment';

export type StepState = 'ROLE_SELECTION' | 'FORM' | 'OTP' | 'PENDING_APPROVAL';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card" [style.max-width]="step === 'FORM' && role === 'Driver' ? '560px' : '480px'">
        <!-- BRAND HEADER -->
        <div class="brand">
          <img src="assets/logo.png" alt="RideShare.pk" style="width:40px;height:40px;border-radius:10px;object-fit:contain;display:block;flex-shrink:0;" />
          <div>
            <strong>RideShare.pk</strong>
            <small>Daily shared rides</small>
          </div>
        </div>

        <!-- ============================================================ -->
        <!-- STEP 1 — MANDATORY ROLE SELECTION SCREEN                     -->
        <!-- ============================================================ -->
        @if (step === 'ROLE_SELECTION') {
          <div class="step-role-selection">
            <div class="tag-badge">Get Started</div>
            <h1>Are you joining as a...?</h1>
            <p class="sub">Are you riding or driving?</p>

            <div class="role-cards">
              <!-- PASSENGER CARD -->
              <div 
                class="role-card" 
                [class.selected]="selectedRole === 'Passenger'"
                (click)="chooseRole('Passenger')">
                <div class="role-icon-box passenger">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                    <circle cx="9" cy="7" r="4"></circle>
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                  </svg>
                </div>
                <div class="role-info">
                  <h3>Passenger</h3>
                  <p>Book affordable daily rides with verified drivers.</p>
                </div>
                <div class="radio-indicator">
                  <span class="dot"></span>
                </div>
              </div>

              <!-- DRIVER CARD -->
              <div 
                class="role-card" 
                [class.selected]="selectedRole === 'Driver'"
                (click)="chooseRole('Driver')">
                <div class="role-icon-box driver">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"></path>
                    <circle cx="7" cy="17" r="2"></circle>
                    <circle cx="17" cy="17" r="2"></circle>
                  </svg>
                </div>
                <div class="role-info">
                  <h3>Driver</h3>
                  <p>Share empty seats on your daily drive and earn.</p>
                </div>
                <div class="radio-indicator">
                  <span class="dot"></span>
                </div>
              </div>
            </div>

            <button 
              type="button" 
              class="btn primary full" 
              (click)="proceedFromRoleSelection()"
              [disabled]="!selectedRole">
              Continue as {{ selectedRole || '...' }}
            </button>
          </div>
        }

        <!-- ============================================================ -->
        <!-- STEP 2 — REGISTRATION FORM (PASSENGER / DRIVER)              -->
        <!-- ============================================================ -->
        @if (step === 'FORM') {
          <div class="step-form">
            <div class="form-header-bar">
              <button type="button" class="back-link" (click)="step = 'ROLE_SELECTION'">
                ← Change Role
              </button>
              <span class="role-badge" [class.driver]="role === 'Driver'">
                {{ role }} Registration
              </span>
            </div>

            <h1>Create {{ role }} account</h1>
            <p class="sub">
              {{ role === 'Driver' ? 'Fill personal and vehicle details to register as a commuter driver.' : 'Join as a passenger for daily route carpooling.' }}
            </p>

            @if (err()) { <p class="err">{{ err() }}</p> }
            @if (msg()) { <p class="ok">{{ msg() }}</p> }

            <!-- PERSONAL INFORMATION -->
            <div class="section-title">Personal Information</div>

            <div class="row2">
              <label class="lbl">First name *
                <input class="inp" [(ngModel)]="firstName" name="fn" placeholder="Muhammad" />
              </label>
              <label class="lbl">Last name *
                <input class="inp" [(ngModel)]="lastName" name="ln" placeholder="Ali" />
              </label>
            </div>

            <label class="lbl">Email address *
              <input class="inp" type="email" [(ngModel)]="email" name="email" placeholder="ali@example.com" />
            </label>

            <label class="lbl">Phone number *
              <input 
                class="inp" 
                [(ngModel)]="phone" 
                (ngModelChange)="onPhoneInput($event)"
                name="phone" 
                placeholder="03XXXXXXXXX" 
                maxlength="11" />
              <small class="hint">Format: 03XXXXXXXXX (11 digits)</small>
            </label>

            <label class="lbl">WhatsApp number (optional)
              <input 
                class="inp" 
                [(ngModel)]="whatsAppNumber" 
                (ngModelChange)="onWhatsAppInput($event)"
                name="whatsAppNumber" 
                placeholder="03XXXXXXXXX" 
                maxlength="11" />
              <small class="hint">Optional: Let riders reach you on WhatsApp</small>
            </label>

            <div class="row2">
              <label class="lbl">Password *
                <div class="pw-wrap">
                  <input 
                    class="inp pw-inp" 
                    [type]="showPassword() ? 'text' : 'password'" 
                    [(ngModel)]="password" 
                    name="password" 
                    autocomplete="new-password"
                    placeholder="Min 8 chars, 1 number" />
                  <button
                    type="button"
                    class="pw-eye"
                    (click)="showPassword.set(!showPassword())"
                    [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                    [title]="showPassword() ? 'Hide password' : 'Show password'"
                  >
                    @if (showPassword()) {
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
                        <line x1="1" y1="1" x2="23" y2="23"></line>
                      </svg>
                    } @else {
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                        <circle cx="12" cy="12" r="3"></circle>
                      </svg>
                    }
                  </button>
                </div>
              </label>
              <label class="lbl">Confirm Password *
                <div class="pw-wrap">
                  <input 
                    class="inp pw-inp" 
                    [type]="showConfirm() ? 'text' : 'password'" 
                    [(ngModel)]="confirm" 
                    name="confirm" 
                    autocomplete="new-password"
                    placeholder="Re-enter password" />
                  <button
                    type="button"
                    class="pw-eye"
                    (click)="showConfirm.set(!showConfirm())"
                    [attr.aria-label]="showConfirm() ? 'Hide password' : 'Show password'"
                    [title]="showConfirm() ? 'Hide password' : 'Show password'"
                  >
                    @if (showConfirm()) {
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
                        <line x1="1" y1="1" x2="23" y2="23"></line>
                      </svg>
                    } @else {
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                        <circle cx="12" cy="12" r="3"></circle>
                      </svg>
                    }
                  </button>
                </div>
              </label>
            </div>

            @if (confirm && password && confirm !== password) {
              <p class="field-error">Passwords do not match.</p>
            }

            <label class="lbl">Gender *
              <select class="inp" [(ngModel)]="gender" name="gender">
                <option [ngValue]="1">Male</option>
                <option [ngValue]="2">Female</option>
                <option [ngValue]="4">Prefer not to say</option>
              </select>
            </label>

            @if (role === 'Passenger') {
              <div class="driver-fields" style="margin-top:12px;">
                <div class="section-title">Upload CNIC *</div>
                <p class="sub" style="margin:2px 0 10px;font-size:0.82rem;">Upload a clear photo of your CNIC for account verification.</p>
                <label class="lbl">CNIC Number (optional)
                  <input class="inp" type="text" [(ngModel)]="passengerCnicNumber" name="pCnicNum" placeholder="37405-1234567-1" />
                </label>
                <div class="row2">
                  <label class="lbl">CNIC Front Photo * (JPG/PNG/WEBP, max 5MB)
                    <input class="inp" type="file" accept="image/jpeg,image/png,image/webp" (change)="onPassengerCnicSelected($event, 'front')" />
                    @if (passengerCnicFrontName()) {
                      <small style="color:#027a48;font-weight:600;">✓ {{ passengerCnicFrontName() }}</small>
                    }
                  </label>
                  <label class="lbl">CNIC Back Photo (optional)
                    <input class="inp" type="file" accept="image/jpeg,image/png,image/webp" (change)="onPassengerCnicSelected($event, 'back')" />
                    @if (passengerCnicBackName()) {
                      <small style="color:#027a48;font-weight:600;">✓ {{ passengerCnicBackName() }}</small>
                    }
                  </label>
                </div>
              </div>
            }

            <!-- ======================================================== -->
            <!-- DRIVER SPECIFIC FIELDS (VEHICLE & DOCUMENTS)              -->
            <!-- ======================================================== -->
            @if (role === 'Driver') {
              <div class="driver-fields">
                <div class="section-title driver-hdr">Vehicle & Documents</div>

                <!-- Vehicle Information -->
                <div class="sub-section-label">Vehicle Information</div>
                <div class="row2">
                  <label class="lbl">Vehicle Type *
                    <select class="inp" [(ngModel)]="vehicleType" name="vt">
                      @for (t of vehicleTypes; track t) {
                        <option [value]="t">{{ t }}</option>
                      }
                    </select>
                  </label>
                  <label class="lbl">Registration Number *
                    <input 
                      class="inp" 
                      [(ngModel)]="vehicleRegistrationNumber" 
                      name="vrn" 
                      placeholder="e.g. ABC-1234" 
                      (input)="vehicleRegistrationNumber = vehicleRegistrationNumber.toUpperCase()" />
                  </label>
                </div>

                <label class="lbl">Vehicle Permit Number *
                  <input class="inp" [(ngModel)]="vehiclePermitNumber" name="vpn" placeholder="Permit or Token number" />
                </label>

                <!-- Location -->
                <div class="sub-section-label">Location</div>
                <label class="lbl">City *
                  <select class="inp" [(ngModel)]="city" name="city">
                    @for (c of cities; track c) {
                      <option [value]="c">{{ c }}</option>
                    }
                  </select>
                </label>

                <label class="lbl">Full Address *
                  <textarea 
                    class="inp txtarea" 
                    [(ngModel)]="fullAddress" 
                    name="faddr" 
                    rows="2" 
                    placeholder="House/Street, Sector or Mohallah, City"></textarea>
                </label>

                <!-- Identity & Licensing -->
                <div class="sub-section-label">Identity & Licensing</div>
                <div class="row2">
                  <label class="lbl">CNIC Number *
                    <input 
                      class="inp" 
                      [(ngModel)]="cnicNumber" 
                      (ngModelChange)="onCnicInput($event)"
                      name="cnic" 
                      placeholder="XXXXX-XXXXXXX-X" 
                      maxlength="15" />
                    <small class="hint">Format: 12345-1234567-1</small>
                  </label>
                  <label class="lbl">Driving License Number *
                    <input class="inp" [(ngModel)]="drivingLicenseNumber" name="dln" placeholder="e.g. DL-1234567" />
                  </label>
                </div>

                <!-- KYC Document Pictures (< 5 MB each) -->
                <div class="sub-section-label">Upload photos (under 5 MB each)</div>
                <div class="doc-upload-grid">
                  <div class="doc-upload-card">
                    <span class="doc-lbl">CNIC Picture *</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" (change)="onDocFileSelected($event, 'cnic')" />
                    @if (cnicPreview()) {
                      <img [src]="cnicPreview()" alt="CNIC preview" class="doc-thumb" />
                      <small class="doc-meta">{{ cnicFileName }} ({{ cnicSizeLabel() }})</small>
                    } @else {
                      <small class="hint">JPG, PNG or WebP &lt; 5 MB</small>
                    }
                  </div>
                  <div class="doc-upload-card">
                    <span class="doc-lbl">Driving License Picture *</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" (change)="onDocFileSelected($event, 'license')" />
                    @if (licensePreview()) {
                      <img [src]="licensePreview()" alt="License preview" class="doc-thumb" />
                      <small class="doc-meta">{{ licenseFileName }} ({{ licenseSizeLabel() }})</small>
                    } @else {
                      <small class="hint">JPG, PNG or WebP &lt; 5 MB</small>
                    }
                  </div>
                  <div class="doc-upload-card">
                    <span class="doc-lbl">Vehicle Document Picture *</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" (change)="onDocFileSelected($event, 'vehicle')" />
                    @if (vehicleDocPreview()) {
                      <img [src]="vehicleDocPreview()" alt="Vehicle document preview" class="doc-thumb" />
                      <small class="doc-meta">{{ vehicleDocFileName }} ({{ vehicleDocSizeLabel() }})</small>
                    } @else {
                      <small class="hint">JPG, PNG or WebP &lt; 5 MB</small>
                    }
                  </div>
                </div>
              </div>
            }

            <button 
              type="button" 
              class="btn primary full" 
              (click)="submitFormAndRequestOtp()" 
              [disabled]="busy()">
              {{ busy() ? 'Verifying Phone…' : 'Create account' }}
            </button>
          </div>
        }

        <!-- ============================================================ -->
        <!-- STEP 3 — 6-DIGIT OTP VERIFICATION SCREEN                     -->
        <!-- ============================================================ -->
        @if (step === 'OTP') {
          <div class="step-otp">
            <div class="otp-badge-icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2">
                <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                <line x1="12" y1="18" x2="12.01" y2="18"></line>
              </svg>
            </div>

            <h1>Verify phone number</h1>
            <p class="sub">
              Enter the 6-digit OTP code sent to <strong>{{ phone }}</strong> via SMS.
            </p>

            @if (err()) { <p class="err">{{ err() }}</p> }
            @if (msg()) { <p class="ok">{{ msg() }}</p> }

            @if (isDevModeOtp()) {
              <div class="dev-otp-banner">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" stroke-width="2" style="flex-shrink:0;">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <span><strong>Development mode:</strong> OTP auto-filled. In production, check your SMS.</span>
              </div>
            }

            <div class="otp-box">
              <label class="lbl">6-Digit SMS Code
                <input 
                  class="inp otp-input" 
                  type="text" 
                  [(ngModel)]="otpCode" 
                  maxlength="6" 
                  placeholder="000000"
                  (keyup.enter)="completeRegistrationWithOtp()" />
              </label>
            </div>

            <button 
              type="button" 
              class="btn primary full" 
              (click)="completeRegistrationWithOtp()" 
              [disabled]="busy() || otpCode.length !== 6">
              {{ busy() ? 'Completing Registration…' : 'Verify & Complete' }}
            </button>

            <div class="otp-resend-row">
              <span>Didn't receive code?</span>
              @if (resendTimer() > 0) {
                <span class="timer-text">Resend in {{ resendTimer() }}s</span>
              } @else {
                <button type="button" class="btn-link" (click)="resendOtp()" [disabled]="busy()">
                  Resend OTP
                </button>
              }
            </div>

            <button type="button" class="btn-text" (click)="step = 'FORM'">
              ← Edit details
            </button>
          </div>
        }

        <!-- ============================================================ -->
        <!-- STEP 4 — DRIVER PENDING 24-HOUR ADMIN APPROVAL               -->
        <!-- ============================================================ -->
        @if (step === 'PENDING_APPROVAL') {
          <div class="step-pending">
            <div class="otp-badge-icon" style="background: rgba(245, 158, 11, 0.14);">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
            </div>
            <h1>Account submitted for review</h1>
            <p class="sub">
              @if (role === 'Passenger') {
                Your passenger account and CNIC image have been submitted for Admin verification. You can book rides once your CNIC is approved.
              } @else {
                Your driver account and KYC documents (CNIC, driving license, and vehicle document) have been sent to Admin for verification.
              }
            </p>
            <div class="ok" style="text-align:left;line-height:1.5;">
              <strong>Next step:</strong> Please check back and log in <strong>after 24 hours</strong> once an Admin approves your documents. You will be able to sign in and go online immediately after approval.
            </div>
            <button type="button" class="btn primary full" (click)="goToLogin()">
              Go to Sign in
            </button>
          </div>
        }

        <!-- FOOTER LOGIN LINK -->
        <p class="foot">
          Already have an account?
          <a routerLink="/auth/login">Sign in</a>
        </p>
      </div>
    </div>
  `,
  styles: [`
.google-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  background: #ffffff;
  color: #1e293b;
  border: 1.5px solid #e2e8f0;
  border-radius: 999px;
  padding: 0.75rem 1.25rem;
  font-weight: 700;
  font-size: 0.92rem;
  cursor: pointer;
  box-shadow: 0 2px 6px rgba(0,0,0,0.04);
  transition: all 0.15s ease;
  width: 100%;
  margin-bottom: 0.25rem;
}
.google-btn:hover { background: #f8fafc; border-color: #cbd5e1; }
.google-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.g-icon { width: 18px; height: 18px; flex-shrink: 0; }
.auth-divider {
  display: flex;
  align-items: center;
  text-align: center;
  color: #94a3b8;
  font-size: 0.82rem;
  margin: 1rem 0 1.25rem;
}
.auth-divider::before, .auth-divider::after {
  content: '';
  flex: 1;
  border-bottom: 1px solid #e2e8f0;
}
.auth-divider span { padding: 0 0.85rem; }

.auth-page {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 1.25rem;
  background: linear-gradient(160deg, #e8faf3 0%, #e0f2fe 45%, #f0fdf4 100%);
  background-attachment: fixed;
  font-family: var(--rs-font, 'Plus Jakarta Sans', system-ui, sans-serif);
  color: #0f172a;
}
.auth-card {
  width: 100%;
  max-width: 460px;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 24px;
  padding: 1.75rem 1.6rem 1.5rem;
  box-shadow:
    0 20px 50px rgba(15, 23, 42, 0.08),
    0 4px 12px rgba(15, 23, 42, 0.04);
  transition: max-width 0.25s ease;
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1.2rem;
}
.logo {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #4ade80 0%, #22c55e 42%, #16a34a 100%);
  color: #fff;
  font-weight: 900;
  font-size: 1.15rem;
  box-shadow: 0 8px 18px rgba(22,163,74,.32);
}
.brand strong { display: block; color: #12b76a; font-size: 1.12rem; font-weight: 800; }
.brand small { color: #64748b; font-size: 0.75rem; }

h1 { margin: 0; font-size: 1.45rem; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
.sub { margin: 0.35rem 0 1.2rem; color: #64748b; font-size: 0.88rem; line-height: 1.45; }

/* STEP 1: ROLE SELECTION CARDS */
.tag-badge {
  display: inline-block;
  padding: 0.2rem 0.65rem;
  background: rgba(18, 183, 106, 0.12);
  color: #047857;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 800;
  margin-bottom: 0.45rem;
}
.role-cards {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  margin: 1.1rem 0 1.35rem;
}
.role-card {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.1rem 1rem;
  border-radius: 16px;
  border: 2px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.95);
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.03);
}
.role-card:hover {
  border-color: rgba(18, 183, 106, 0.4);
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(18, 183, 106, 0.12);
}
.role-card.selected {
  border-color: #12b76a;
  background: rgba(240, 253, 244, 0.9);
  box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.18), 0 8px 20px rgba(18, 183, 106, 0.12);
}
.role-icon-box {
  width: 52px;
  height: 52px;
  min-width: 52px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  transition: transform 0.2s ease;
}
.role-icon-box.passenger {
  background: linear-gradient(135deg, #e0f2fe, #bae6fd);
  color: #0284c7;
}
.role-icon-box.driver {
  background: linear-gradient(135deg, #dcfce7, #bbf7d0);
  color: #15803d;
}
.role-card.selected .role-icon-box {
  transform: scale(1.06);
}
.role-info {
  flex: 1;
}
.role-info h3 {
  margin: 0 0 0.25rem;
  font-size: 1.05rem;
  font-weight: 800;
  color: #0f172a;
}
.role-info p {
  margin: 0;
  font-size: 0.8rem;
  color: #64748b;
  line-height: 1.35;
}
.radio-indicator {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid #cbd5e1;
  display: grid;
  place-items: center;
  transition: all 0.15s ease;
}
.role-card.selected .radio-indicator {
  border-color: #12b76a;
}
.role-card.selected .radio-indicator .dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #12b76a;
}

/* FORM STYLING */
.form-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.8rem;
}
.back-link {
  background: none;
  border: none;
  color: #12b76a;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
}
.back-link:hover { text-decoration: underline; }
.role-badge {
  font-size: 0.75rem;
  font-weight: 800;
  background: #e0f2fe;
  color: #0284c7;
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
}
.role-badge.driver {
  background: #dcfce7;
  color: #15803d;
}
.section-title {
  font-size: 0.82rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #475569;
  margin: 1.1rem 0 0.65rem;
  padding-bottom: 0.3rem;
  border-bottom: 1px solid rgba(15, 23, 42, 0.08);
}
.section-title.driver-hdr {
  color: #047857;
  border-color: rgba(18, 183, 106, 0.25);
  margin-top: 1.3rem;
}
.sub-section-label {
  font-size: 0.78rem;
  font-weight: 800;
  color: #64748b;
  margin: 0.8rem 0 0.4rem;
}
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
@media (max-width: 520px) {
  .row2 { grid-template-columns: 1fr; }
  .auth-card { padding: 1.35rem 1.15rem; border-radius: 20px; }
}
.lbl {
  display: block;
  font-size: 0.78rem;
  font-weight: 700;
  color: #64748b;
  margin-bottom: 0.65rem;
}
.inp {
  display: block;
  width: 100%;
  margin-top: 0.25rem;
  min-height: 46px;
  padding: 0.55rem 0.85rem;
  border-radius: 12px;
  border: 1px solid rgba(15, 23, 42, 0.1);
  background: rgba(255, 255, 255, 0.95);
  font-size: 0.92rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.inp:focus {
  border-color: #12b76a;
  box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.16);
}
.txtarea {
  min-height: 64px;
  resize: vertical;
  font-family: inherit;
}
.hint {
  display: block;
  font-size: 0.7rem;
  color: #94a3b8;
  font-weight: 600;
  margin-top: 0.2rem;
}
.field-error {
  color: #be123c;
  font-size: 0.78rem;
  font-weight: 700;
  margin: -0.3rem 0 0.6rem;
}
.role-pills {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
  margin-top: 0.25rem;
}
.role-pill {
  min-height: 42px;
  border-radius: 12px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.85);
  font-weight: 700;
  font-size: 0.86rem;
  cursor: pointer;
  color: #475569;
  transition: all 0.15s ease;
}
.role-pill.on {
  background: rgba(18, 183, 106, 0.14);
  border-color: rgba(18, 183, 106, 0.4);
  color: #0d9f6e;
  box-shadow: inset 0 0 0 1px rgba(18, 183, 106, 0.2);
}

/* OTP SCREEN */
.step-otp {
  text-align: center;
}
.otp-badge-icon {
  width: 56px;
  height: 56px;
  border-radius: 18px;
  background: rgba(18, 183, 106, 0.12);
  display: grid;
  place-items: center;
  margin: 0 auto 0.9rem;
}
.otp-box {
  margin: 1.1rem 0 0.8rem;
  text-align: left;
}
.otp-input {
  text-align: center;
  letter-spacing: 0.45em;
  font-size: 1.45rem;
  font-weight: 800;
  padding: 0.65rem 0.5rem;
}
.dev-otp-banner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: #fef3c7;
  border: 1px solid #fde68a;
  border-radius: 12px;
  padding: 0.65rem 0.85rem;
  margin-bottom: 0.85rem;
  color: #92400e;
  font-size: 0.82rem;
  text-align: left;
}
.timer-text {
  font-size: 0.82rem;
  font-weight: 700;
  color: #64748b;
}
.otp-resend-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  font-size: 0.82rem;
  color: #64748b;
  margin: 1rem 0 0.35rem;
}
.btn-link {
  background: none;
  border: none;
  color: #12b76a;
  font-weight: 800;
  cursor: pointer;
  padding: 0;
  font-size: 0.82rem;
}
.btn-link:hover:not(:disabled) { text-decoration: underline; }
.btn-text {
  background: none;
  border: none;
  color: #64748b;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  margin-top: 0.5rem;
}
.btn-text:hover { color: #0f172a; }

/* BUTTONS & FOOTER */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 48px;
  padding: 0 1.25rem;
  border-radius: 999px;
  border: none;
  font-weight: 800;
  font-size: 0.95rem;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, opacity 0.15s;
}
.btn:active { transform: scale(0.98); }
.btn:disabled { opacity: 0.6; cursor: not-allowed; }
.btn.primary {
  background: linear-gradient(180deg, #34d399, #12b76a);
  color: #fff;
  box-shadow: 0 8px 20px rgba(18, 183, 106, 0.32);
}
.btn.primary:hover:not(:disabled) {
  box-shadow: 0 10px 24px rgba(18, 183, 106, 0.42);
}
.btn.full { width: 100%; margin-top: 0.6rem; }
.foot {
  margin: 1.25rem 0 0;
  text-align: center;
  font-size: 0.86rem;
  color: #64748b;
}
.foot a { color: #12b76a; font-weight: 700; text-decoration: none; }
.foot a:hover { text-decoration: underline; }
.err {
  background: rgba(255, 241, 242, 0.95);
  border: 1px solid #fecdd3;
  color: #be123c;
  border-radius: 12px;
  padding: 0.6rem 0.85rem;
  font-size: 0.85rem;
  margin-bottom: 0.85rem;
}
.ok {
  background: rgba(236, 253, 245, 0.95);
  border: 1px solid #a7f3d0;
  color: #047857;
  border-radius: 12px;
  padding: 0.6rem 0.85rem;
  font-size: 0.85rem;
  margin-bottom: 0.85rem;
}
.doc-upload-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
.doc-upload-card {
  background: rgba(255, 255, 255, 0.92);
  border: 1.5px dashed rgba(15, 23, 42, 0.18);
  border-radius: 14px;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.doc-lbl {
  font-size: 0.82rem;
  font-weight: 700;
  color: #0f172a;
}
.doc-thumb {
  width: 100%;
  max-height: 140px;
  object-fit: cover;
  border-radius: 10px;
  border: 1px solid rgba(15, 23, 42, 0.1);
}
.doc-meta {
  font-size: 0.76rem;
  color: #047857;
  font-weight: 600;
}
.step-pending {
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}
.pw-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
}
.pw-inp {
  width: 100%;
  padding-right: 44px;
  box-sizing: border-box;
}
.pw-eye {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: #64748b;
  cursor: pointer;
  padding: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
}
.pw-eye:hover {
  color: #0f172a;
  background: rgba(15, 23, 42, 0.06);
}
  `]
})
export class RegisterComponent implements OnInit {
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  passengerCnicNumber = '';
  passengerCnicFrontFile: File | null = null;
  passengerCnicBackFile: File | null = null;
  passengerCnicFrontName = signal<string>('');
  passengerCnicBackName = signal<string>('');

  // Flow Step: ROLE_SELECTION -> FORM -> OTP
  step: StepState = 'ROLE_SELECTION';
  selectedRole: 'Passenger' | 'Driver' | null = null;

  // Personal Info
  firstName = '';
  lastName = '';
  email = '';
  phone = '';
  whatsAppNumber = '';
  password = '';
  confirm = '';
  showPassword = signal(false);
  showConfirm = signal(false);
  role: 'Passenger' | 'Driver' = 'Passenger';
  gender = 1; // Default Male (1: Male, 2: Female, 4: Prefer not to say)

  // Driver Specific: Vehicle Information
  vehicleType = 'Car';
  vehicleTypes = ['Bike', 'Rickshaw', 'Car', 'Van', 'Mini Bus', 'Bus'];
  vehicleRegistrationNumber = '';
  vehiclePermitNumber = '';

  // Driver Specific: Location
  city = 'Islamabad';
  cities = ['Islamabad', 'Rawalpindi', 'Lahore', 'Karachi', 'Peshawar', 'Faisalabad', 'Multan'];
  fullAddress = '';

  // Driver Specific: Identity & Licensing
  cnicNumber = '';
  drivingLicenseNumber = '';

  // Driver Specific: KYC Document Pictures (< 5 MB each)
  cnicFileName = '';
  licenseFileName = '';
  vehicleDocFileName = '';
  cnicPreview = signal<string>('');
  licensePreview = signal<string>('');
  vehicleDocPreview = signal<string>('');
  cnicSizeLabel = signal<string>('');
  licenseSizeLabel = signal<string>('');
  vehicleDocSizeLabel = signal<string>('');

  // Mobile OTP
  otpCode = '';
  isDevModeOtp = signal(false);
  resendTimer = signal(0);
  private timerInterval: any = null;

  busy = signal(false);
  err = signal('');
  msg = signal('');

  ngOnInit(): void {
    const isGoogle = this.route.snapshot.queryParams['google'] === '1';
    const saved = localStorage.getItem('google_signup');
    if (isGoogle && saved) {
      try {
        const d = JSON.parse(saved);
        this.firstName = d.firstName || '';
        this.lastName = d.lastName || '';
        this.email = d.email || '';
        this.step = 'FORM';
        this.msg.set('Google connected! Please enter your mobile number to complete verification.');
      } catch {}
    }
  }

  chooseRole(r: 'Passenger' | 'Driver'): void {
    this.selectedRole = r;
    this.role = r;
  }

  proceedFromRoleSelection(): void {
    if (!this.selectedRole) return;
    this.role = this.selectedRole;
    this.step = 'FORM';
  }

  // Format phone number to 03XXXXXXXXX input mask (normalizes +92 / 92 prefixes)
  onPhoneInput(val: string): void {
    if (!val) {
      this.phone = '';
      return;
    }
    let digits = val.replace(/\D/g, '');
    if (digits.startsWith('0092') && digits.length >= 14) digits = '0' + digits.slice(4);
    else if (digits.startsWith('92') && digits.length >= 12) digits = '0' + digits.slice(2);
    this.phone = digits.slice(0, 11);
  }

  onWhatsAppInput(val: string): void {
    if (!val) {
      this.whatsAppNumber = '';
      return;
    }
    let digits = val.replace(/\D/g, '');
    if (digits.startsWith('0092') && digits.length >= 14) digits = '0' + digits.slice(4);
    else if (digits.startsWith('92') && digits.length >= 12) digits = '0' + digits.slice(2);
    this.whatsAppNumber = digits.slice(0, 11);
  }

  continueWithGoogle(): void {
    const promptEmail = prompt('Enter your Google Account email to register / continue:', 'user@gmail.com');
    if (!promptEmail || !promptEmail.trim()) return;
    this.busy.set(true);
    this.err.set('');
    const cleanEmail = promptEmail.trim();
    const namePart = cleanEmail.split('@')[0] || 'User';
    this.auth.loginWithGoogle({
      email: cleanEmail,
      firstName: namePart.charAt(0).toUpperCase() + namePart.slice(1),
      lastName: 'Google',
      googleId: 'g_' + Math.abs(cleanEmail.split('').reduce((a, b) => ((a << 5) - a) + b.charCodeAt(0), 0))
    }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res?.data?.requiresPhoneSetup || (res as any)?.requiresPhoneSetup) {
          const gData: any = res?.data || res;
          this.firstName = gData.firstName || namePart;
          this.lastName = gData.lastName || 'Google';
          this.email = gData.email || cleanEmail;
          this.step = 'FORM';
          this.msg.set('Google connected! Please enter your mobile number to complete verification.');
          return;
        }
        if (res.success && res.data) {
          const target = this.auth.getDefaultRouteForUser(res.data.user);
          this.router.navigateByUrl(target);
        } else {
          this.err.set(res.message || 'Google Sign-in failed');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Google authentication failed');
      }
    });
  }

  // Format CNIC input to XXXXX-XXXXXXX-X mask
  onCnicInput(val: string): void {
    if (!val) {
      this.cnicNumber = '';
      return;
    }
    const digits = val.replace(/\D/g, '').slice(0, 13);
    if (digits.length <= 5) {
      this.cnicNumber = digits;
    } else if (digits.length <= 12) {
      this.cnicNumber = `${digits.slice(0, 5)}-${digits.slice(5)}`;
    } else {
      this.cnicNumber = `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
    }
  }

  submitFormAndRequestOtp(): void {
    this.err.set('');
    this.msg.set('');

    // Validation
    if (!this.firstName.trim()) {
      this.err.set('First name is required.');
      return;
    }
    if (!this.lastName.trim()) {
      this.err.set('Last name is required.');
      return;
    }
    if (!this.email.trim()) {
      this.err.set('Email is required.');
      return;
    }
    if (!this.phone.trim() || this.phone.length !== 11 || !this.phone.startsWith('03')) {
      this.err.set('Enter a valid 11-digit phone (03XXXXXXXXX).');
      return;
    }
    if (!this.password || this.password.length < 8 || !/\d/.test(this.password)) {
      this.err.set('Password must be at least 8 characters with at least one number.');
      return;
    }
    if (this.password !== this.confirm) {
      this.err.set('Passwords do not match.');
      return;
    }
    if (this.role === 'Passenger' && !this.passengerCnicFrontFile) {
      this.err.set('Upload a clear photo of your CNIC for account verification.');
      return;
    }

    if (this.role === 'Driver') {
      if (!this.vehicleType) {
        this.err.set('Please select a vehicle type.');
        return;
      }
      if (!this.vehicleRegistrationNumber.trim()) {
        this.err.set('Vehicle registration number is required (e.g. ABC-1234).');
        return;
      }
      if (!this.vehiclePermitNumber.trim()) {
        this.err.set('Vehicle permit number is required.');
        return;
      }
      if (!this.city.trim()) {
        this.err.set('City is required.');
        return;
      }
      if (!this.fullAddress.trim()) {
        this.err.set('Full address is required.');
        return;
      }
      const cnicDigits = this.cnicNumber.replace(/\D/g, '');
      if (cnicDigits.length !== 13) {
        this.err.set('Enter a valid 13-digit CNIC.');
        return;
      }
      if (!this.drivingLicenseNumber.trim()) {
        this.err.set('Driving license number is required.');
        return;
      }
      if (!this.cnicPreview()) {
        this.err.set('Please upload your CNIC picture (image under 5 MB).');
        return;
      }
      if (!this.licensePreview()) {
        this.err.set('Please upload your driving license picture (image under 5 MB).');
        return;
      }
      if (!this.vehicleDocPreview()) {
        this.err.set('Please upload your vehicle document picture (image under 5 MB).');
        return;
      }
    }

    this.busy.set(true);

    // Trigger OTP sending via SMS
    this.auth.sendRegistrationOtp(this.phone.trim()).subscribe({
      next: (res) => {
        this.busy.set(false);
        const devOtp = res?.data;
        if (devOtp && typeof devOtp === 'string' && devOtp.trim().length === 6) {
          this.otpCode = devOtp.trim();
          this.isDevModeOtp.set(true);
        } else {
          this.isDevModeOtp.set(false);
        }
        this.startResendCountdown(60);
        this.msg.set(res.message || 'OTP sent successfully!');
        this.step = 'OTP';
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || e.message || 'Failed to send OTP to mobile number.');
      }
    });
  }

  startResendCountdown(seconds = 60): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
    }
    this.resendTimer.set(seconds);
    this.timerInterval = setInterval(() => {
      const current = this.resendTimer();
      if (current <= 1) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
        this.resendTimer.set(0);
      } else {
        this.resendTimer.set(current - 1);
      }
    }, 1000);
  }

  resendOtp(): void {
    if (this.resendTimer() > 0) return;
    this.err.set('');
    this.msg.set('');
    this.busy.set(true);

    this.auth.sendRegistrationOtp(this.phone.trim()).subscribe({
      next: (res) => {
        this.busy.set(false);
        const devOtp = res?.data;
        if (devOtp && typeof devOtp === 'string' && devOtp.trim().length === 6) {
          this.otpCode = devOtp.trim();
          this.isDevModeOtp.set(true);
        }
        this.startResendCountdown(60);
        this.msg.set(res.message || 'New OTP code sent via SMS!');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Could not resend OTP.');
      }
    });
  }

  completeRegistrationWithOtp(): void {
    if (!this.otpCode || this.otpCode.trim().length !== 6) {
      this.err.set('Please enter the 6-digit OTP code.');
      return;
    }

    this.busy.set(true);
    this.err.set('');
    this.msg.set('');

    const body: RegisterRequest = {
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      email: this.email.trim(),
      phoneNumber: this.phone.trim(),
      whatsAppNumber: this.whatsAppNumber.trim() || undefined,
      password: this.password,
      confirmPassword: this.confirm,
      role: this.role,
      gender: Number(this.gender),
      otpCode: this.otpCode.trim()
    };

    if (this.role === 'Driver') {
      body.vehicleType = this.vehicleType;
      body.vehicleRegistrationNumber = this.vehicleRegistrationNumber.trim();
      body.vehiclePermitNumber = this.vehiclePermitNumber.trim();
      body.city = this.city;
      body.fullAddress = this.fullAddress.trim();
      body.cnicNumber = this.cnicNumber.trim();
      body.drivingLicenseNumber = this.drivingLicenseNumber.trim();
      body.cnicImageBase64 = this.cnicPreview();
      body.cnicFileName = this.cnicFileName;
      body.licenseImageBase64 = this.licensePreview();
      body.licenseFileName = this.licenseFileName;
      body.vehicleDocImageBase64 = this.vehicleDocPreview();
      body.vehicleDocFileName = this.vehicleDocFileName;
    }

    if (this.role === 'Passenger') {
      const fd = new FormData();
      fd.append('firstName', this.firstName.trim());
      fd.append('lastName', this.lastName.trim());
      fd.append('email', this.email.trim());
      fd.append('phoneNumber', this.phone.trim());
      fd.append('password', this.password);
      fd.append('gender', String(this.gender));
      if (this.passengerCnicNumber.trim()) fd.append('cnicNumber', this.passengerCnicNumber.trim());
      if (this.passengerCnicFrontFile) fd.append('cnicFrontImage', this.passengerCnicFrontFile);
      if (this.passengerCnicBackFile) fd.append('cnicBackImage', this.passengerCnicBackFile);

      this.http.post<any>(`${this.api}/auth/register-passenger`, fd).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res?.success) {
            this.err.set(res?.message || 'Registration failed.');
            return;
          }
          this.step = 'PENDING_APPROVAL';
        },
        error: (e) => {
          this.busy.set(false);
          const errors = e.error?.errors;
          this.err.set((Array.isArray(errors) && errors.length ? errors.join(' | ') : null) || e.error?.message || 'Registration failed.');
        }
      });
      return;
    }

    this.auth.register(body).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.err.set(res.message || 'Registration failed.');
          return;
        }
        if (this.role === 'Driver') {
          this.step = 'PENDING_APPROVAL';
          return;
        }
        this.msg.set('Account created successfully! Welcome to RideShare.pk.');
        const target = res.data?.user ? this.auth.getDefaultRouteForUser(res.data.user) : '/app/find-ride';
        setTimeout(() => {
          this.router.navigateByUrl(target);
        }, 1200);
      },
      error: (e) => {
        this.busy.set(false);
        const errors = e.error?.errors;
        let detail = e.error?.message || e.message || 'Registration failed.';
        if (Array.isArray(errors) && errors.length > 0) {
          detail = errors.join(' | ');
        } else if (errors && typeof errors === 'object') {
          const parts = Object.entries(errors)
            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
            .join(' | ');
          if (parts) detail = parts;
        }
        this.err.set(detail);
      }
    });
  }

  onDocFileSelected(event: Event, kind: 'cnic' | 'license' | 'vehicle'): void {
    this.err.set('');
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      this.err.set('Only JPG, PNG, or WebP image files are allowed for driver documents.');
      input.value = '';
      return;
    }

    const maxBytes = 5 * 1024 * 1024;
    if (file.size >= maxBytes) {
      this.err.set(`${file.name} is ${(file.size / (1024 * 1024)).toFixed(2)} MB. Each document picture must be under 5 MB.`);
      input.value = '';
      return;
    }

    const sizeLabel = file.size < 1024 * 1024
      ? `${Math.round(file.size / 1024)} KB`
      : `${(file.size / (1024 * 1024)).toFixed(2)} MB`;

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      if (kind === 'cnic') {
        this.cnicFileName = file.name;
        this.cnicSizeLabel.set(sizeLabel);
        this.cnicPreview.set(result);
      } else if (kind === 'license') {
        this.licenseFileName = file.name;
        this.licenseSizeLabel.set(sizeLabel);
        this.licensePreview.set(result);
      } else {
        this.vehicleDocFileName = file.name;
        this.vehicleDocSizeLabel.set(sizeLabel);
        this.vehicleDocPreview.set(result);
      }
    };
    reader.readAsDataURL(file);
  }

  onPassengerCnicSelected(event: Event, side: 'front' | 'back'): void {
    const input = event.target as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      this.err.set('CNIC image exceeds 5MB limit.');
      input.value = '';
      return;
    }
    if (side === 'front') {
      this.passengerCnicFrontFile = f;
      this.passengerCnicFrontName.set(f.name);
    } else {
      this.passengerCnicBackFile = f;
      this.passengerCnicBackName.set(f.name);
    }
    this.err.set('');
  }

  goToLogin(): void {
    this.router.navigateByUrl('/auth/login');
  }
}
