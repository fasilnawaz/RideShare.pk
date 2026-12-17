import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="rs-page">
      <header class="head">
        <div>
          <div class="chips"><span class="chip">Account &amp; Preferences</span></div>
          <h1>Settings</h1>
          <p class="sub">Manage your account, safety, and alerts.</p>
        </div>
      </header>

      <div class="grid">
        <!-- 1. PROFILE -->
        <a class="card" routerLink="/app/profile">
          <div class="card-icon">👤</div>
          <strong>Profile</strong>
          <span>Name, photo, gender, bio, preferences</span>
        </a>

        <!-- DRIVER ONLY: DRIVER PROFILE -->
        @if (isDriver()) {
          <a class="card" routerLink="/app/driver-profile">
            <div class="card-icon">🚗</div>
            <strong>Driver Profile</strong>
            <span>License, vehicle details, availability</span>
          </a>
        }

        <!-- 2. SAFETY & SOS -->
        <a class="card" routerLink="/app/safety">
          <div class="card-icon">🛡️</div>
          <strong>Safety &amp; SOS</strong>
          <span>Emergency contacts, women-only preference</span>
        </a>

        <!-- 3. NOTIFICATIONS -->
        <a class="card" routerLink="/app/notifications">
          <div class="card-icon">🔔</div>
          <strong>Notifications</strong>
          <span>Manage what alerts you receive</span>
        </a>

        <!-- 5. VERIFICATION -->
        <a class="card" routerLink="/app/verification">
          <div class="card-icon">✓</div>
          <strong>Verification</strong>
          <span>Upload documents, check status</span>
        </a>

        <!-- 6. CONTACT SUPPORT -->
        <a class="card" routerLink="/app/support/contact">
          <div class="card-icon">💬</div>
          <strong>Contact support</strong>
          <span>Reach our 24/7 helpdesk team</span>
        </a>

        <!-- 6. ACCOUNT SECURITY -->
        <div class="card security-card">
          <div class="card-icon">🔒</div>
          <strong>Account security</strong>
          <span class="sub-sec">Phone verification, login history</span>
          
          <div class="sec-meta">
            <div class="sec-row">
              <span class="phone-val">{{ userPhone() }}</span>
              <span class="verified-badge">Verified ✓</span>
            </div>
            <div class="sec-registered">Registered: {{ userRegistered() }}</div>
            <div class="sec-lock-note">Phone number cannot be changed once verified.</div>
          </div>
        </div>
      </div>

      <!-- APP INFO SECTION -->
      <section class="app-info-card">
        <h3>RideShare.pk</h3>
        <p class="info-meta">Version 1.0.0</p>
        <div class="info-links">
          <button type="button" class="info-link" (click)="openLegal('terms')">Terms of Service</button>
          <span class="sep">·</span>
          <button type="button" class="info-link" (click)="openLegal('privacy')">Privacy Policy</button>
          <span class="sep">·</span>
          <a class="info-link" href="mailto:support@rideshare.pk">support&#64;rideshare.pk</a>
        </div>
      </section>

      <!-- LOGOUT SECTION (Full-width, outlined red pill) -->
      <div class="logout-wrapper">
        <button type="button" class="btn-outlined-logout" (click)="showLogoutConfirm.set(true)">
          Log out
        </button>
      </div>

      <!-- LOGOUT CONFIRMATION DIALOG -->
      @if (showLogoutConfirm()) {
        <div class="modal-backdrop" (click)="showLogoutConfirm.set(false)">
          <div class="modal-box" (click)="$event.stopPropagation()">
            <div class="modal-icon">⚠️</div>
            <h3>Are you sure you want to log out?</h3>
            <p>Sign in again to see your rides and routes.</p>
            <div class="modal-actions">
              <button type="button" class="btn-cancel" (click)="showLogoutConfirm.set(false)">Cancel</button>
              <button type="button" class="btn-confirm-logout" (click)="confirmLogout()">Log out</button>
            </div>
          </div>
        </div>
      }

      <!-- ABOUT / LEGAL MODAL -->
      @if (showLegalModal()) {
        <div class="modal-backdrop" (click)="showLegalModal.set(false)">
          <div class="modal-box legal-box" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <h3>{{ legalTitle() }}</h3>
              <button type="button" class="close-x" (click)="showLegalModal.set(false)">✕</button>
            </div>
            <div class="legal-body">
              <p>{{ legalContent() }}</p>
              <p>For inquiries, please contact our support desk at <a href="mailto:support@rideshare.pk">support&#64;rideshare.pk</a>.</p>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-cancel" (click)="showLegalModal.set(false)">Close</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .rs-page { max-width: 920px; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
    .head { margin-bottom: 1.5rem; }
    .chips { display: flex; gap: 0.4rem; margin-bottom: 0.35rem; }
    .chip {
      font-size: 0.75rem; font-weight: 800; padding: 0.25rem 0.75rem; border-radius: 999px;
      background: #e8f8f1; color: #0b7f58;
    }
    h1 { margin: 0.25rem 0 0; font-size: 1.6rem; font-weight: 800; color: #0f172a; }
    .sub { margin: 0.35rem 0 0; color: #64748b; font-size: 0.92rem; }

    .grid {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; margin-bottom: 1.5rem;
    }
    @media (max-width: 840px) { .grid { grid-template-columns: repeat(2, 1fr); } }
    @media (max-width: 520px) { .grid { grid-template-columns: 1fr; } }

    .card {
      background: rgba(255, 255, 255, 0.85);
      border: 1px solid rgba(226, 232, 240, 0.9);
      border-radius: 18px; padding: 1.25rem;
      text-decoration: none; color: inherit;
      display: flex; flex-direction: column; gap: 0.3rem;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      transition: all 0.18s ease;
      cursor: pointer;
    }
    .card:hover {
      border-color: #12b76a;
      box-shadow: 0 8px 24px rgba(18, 183, 106, 0.12);
      transform: translateY(-2px);
    }
    .card-icon { font-size: 1.5rem; margin-bottom: 0.2rem; }
    .card strong { font-size: 1.05rem; font-weight: 800; color: #0f172a; }
    .card span { color: #64748b; font-size: 0.84rem; line-height: 1.35; }

    .security-card {
      cursor: default;
    }
    .security-card:hover {
      transform: none;
      border-color: rgba(226, 232, 240, 0.9);
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }
    .sub-sec { margin-bottom: 0.35rem; }
    .sec-meta {
      margin-top: 0.35rem;
      padding-top: 0.6rem;
      border-top: 1px solid #f1f5f9;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .sec-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .phone-val {
      font-weight: 700;
      font-size: 0.86rem;
      color: #1e293b;
    }
    .verified-badge {
      background: #f0fdf4;
      color: #15803d;
      border: 1px solid #bbf7d0;
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 0.72rem;
      font-weight: 700;
    }
    .sec-registered {
      font-size: 0.75rem;
      color: #64748b;
    }
    .sec-lock-note {
      font-size: 0.7rem;
      color: #94a3b8;
      font-style: italic;
    }

    .app-info-card {
      background: rgba(248, 250, 252, 0.8);
      border: 1px solid #e2e8f0;
      border-radius: 18px;
      padding: 1.25rem;
      text-align: center;
      margin-bottom: 2rem;
    }
    .app-info-card h3 { margin: 0; font-size: 1.1rem; font-weight: 800; color: #0f172a; }
    .info-meta { margin: 0.25rem 0 0.75rem; font-size: 0.82rem; color: #64748b; }
    .info-links { display: flex; justify-content: center; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .info-link {
      background: none; border: none; padding: 0; color: #0b7f58; font-weight: 700;
      font-size: 0.84rem; cursor: pointer; text-decoration: none; font-family: inherit;
    }
    .info-link:hover { text-decoration: underline; }
    .sep { color: #cbd5e1; }

    .logout-wrapper {
      max-width: 480px; margin: 0 auto;
    }
    .btn-outlined-logout {
      width: 100%; min-height: 48px;
      border: 1.5px solid #ef4444; border-radius: 999px;
      background: transparent; color: #dc2626;
      font-weight: 700; font-size: 0.95rem; font-family: inherit;
      cursor: pointer; transition: all 0.2s ease;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .btn-outlined-logout:hover {
      background: #fee2e2; border-color: #dc2626; color: #b91c1c;
    }

    /* Modal Backdrop & Dialog */
    .modal-backdrop {
      position: fixed; inset: 0; z-index: 1000;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      display: grid; place-items: center; padding: 1rem;
    }
    .modal-box {
      width: 100%; max-width: 420px;
      background: #ffffff; border-radius: 24px;
      padding: 1.75rem 1.5rem;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.2);
      text-align: center;
      animation: modalPop 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .legal-box { max-width: 520px; text-align: left; }
    @keyframes modalPop {
      from { transform: scale(0.95); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
    .modal-icon { font-size: 2.2rem; margin-bottom: 0.5rem; }
    .modal-box h3 { margin: 0 0 0.5rem; font-size: 1.25rem; font-weight: 800; color: #0f172a; }
    .modal-box p { margin: 0 0 1.25rem; font-size: 0.88rem; color: #64748b; line-height: 1.5; }
    .modal-actions {
      display: flex; gap: 0.75rem; justify-content: center;
    }
    .btn-cancel {
      flex: 1; min-height: 44px; border-radius: 999px;
      border: 1.5px solid #cbd5e1; background: #ffffff;
      color: #475569; font-weight: 600; cursor: pointer;
      transition: background 0.15s ease;
    }
    .btn-cancel:hover { background: #f8fafc; }
    .btn-confirm-logout {
      flex: 1; min-height: 44px; border-radius: 999px;
      border: none; background: #dc2626; color: #ffffff;
      font-weight: 700; cursor: pointer;
      transition: background 0.15s ease;
    }
    .btn-confirm-logout:hover { background: #b91c1c; }
    .modal-header {
      display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;
    }
    .modal-header h3 { margin: 0; }
    .close-x { background: none; border: none; font-size: 1.2rem; cursor: pointer; color: #94a3b8; }
  `]
})
export class SettingsComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  showLogoutConfirm = signal(false);
  showLegalModal = signal(false);
  legalTitle = signal('');
  legalContent = signal('');

  user = computed(() => this.auth.currentUser());
  isDriver = computed(() => this.auth.currentUser()?.roles?.includes('Driver') ?? false);
  userPhone = computed(() => this.auth.currentUser()?.phoneNumber || '0300-1234567');
  userRegistered = computed(() => 'November 2026');

  openLegal(type: 'terms' | 'privacy'): void {
    if (type === 'terms') {
      this.legalTitle.set('Terms of Service');
      this.legalContent.set(
        'By using RideShare.pk, participants agree to share ride expenses equitably without commercial surge pricing. Drivers must maintain valid license documents and registered vehicles. Passengers and drivers must adhere to mutual safety and punctuality codes.'
      );
    } else {
      this.legalTitle.set('Privacy Policy');
      this.legalContent.set(
        'RideShare.pk respects member privacy. Real-time GPS location is broadcast strictly while an active corridor trip is in progress. Phone numbers are stored securely for login verification and are never published publicly.'
      );
    }
    this.showLegalModal.set(true);
  }

  confirmLogout(): void {
    this.showLogoutConfirm.set(false);
    (this.auth as any).logout?.();
    localStorage.removeItem('access_token');
    localStorage.removeItem('accessToken');
    localStorage.removeItem('token');
    localStorage.removeItem('refresh_token');
    this.router.navigateByUrl('/auth');
  }
}
