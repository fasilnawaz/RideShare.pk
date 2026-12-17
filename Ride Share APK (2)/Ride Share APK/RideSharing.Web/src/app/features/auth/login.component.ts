import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';

/** UI Phase 2 — Glass login */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card">
        <div class="brand">
          <img src="assets/logo.png" alt="RideShare.pk" style="width:40px;height:40px;border-radius:10px;object-fit:contain;display:block;flex-shrink:0;" />
          <div>
            <strong>RideShare.pk</strong>
            <small>Daily shared rides</small>
          </div>
        </div>

        @if (!forgotMode()) {
          <h1>Welcome back</h1>
          <p class="sub">Sign in to book or share daily rides.</p>

          @if (err()) {
            <p class="err">{{ err() }}</p>
          }
          @if (restrictedAccount()) {
            <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
              <strong style="display:block;font-size:0.84rem;color:#92400e;">Account Restricted</strong>
              <p style="font-size:0.78rem;color:#78350f;margin:4px 0 8px;">Your account is currently restricted. You can submit an appeal for review.</p>
              <button type="button" class="btn primary full" (click)="appealMode.set(true)" style="margin-bottom:6px;">Submit Appeal</button>
              @if (appealMode()) {
                <textarea class="inp" rows="3" [(ngModel)]="appealReason" name="appealReason" placeholder="Explain why your account should be reinstated..." style="margin:6px 0;"></textarea>
                <input class="inp" type="text" [(ngModel)]="appealSupport" name="appealSupport" placeholder="Supporting info (optional)" style="margin-bottom:6px;" />
                <button type="button" class="btn primary full" (click)="submitAppeal()" [disabled]="busy()">Send Appeal</button>
              }
              @if (appealRef()) {
                <p class="ok" style="margin-top:6px;">Appeal Reference: <strong>{{ appealRef() }}</strong> (Status: Submitted)</p>
              }
            </div>
          }
          @if (infoMsg()) {
            <p class="ok">{{ infoMsg() }}</p>
          }

          <form (ngSubmit)="login()">
            <label class="lbl">Email or phone
              <input class="inp" type="text" [(ngModel)]="email" name="email"
                autocomplete="username" placeholder="you@email.com or 03XXXXXXXXX" />
            </label>

            <label class="lbl">Password
              <div class="pw-wrap">
                <input class="inp pw-inp" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password" name="password"
                  autocomplete="current-password" placeholder="Your password" />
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

            <button type="submit" class="btn primary full" [disabled]="busy()">
              {{ busy() ? 'Signing in…' : 'Sign in' }}
            </button>
          </form>

          <p class="foot">
            <button type="button" class="link-btn" (click)="openForgot()">Forgot password?</button>
          </p>
        } @else {
          <h1>Reset password</h1>
          <p class="sub">Enter your email or phone to get a reset code.</p>

          @if (err()) {
            <p class="err">{{ err() }}</p>
          }
          @if (restrictedAccount()) {
            <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
              <strong style="display:block;font-size:0.84rem;color:#92400e;">Account Restricted</strong>
              <p style="font-size:0.78rem;color:#78350f;margin:4px 0 8px;">Your account is currently restricted. You can submit an appeal for review.</p>
              <button type="button" class="btn primary full" (click)="appealMode.set(true)" style="margin-bottom:6px;">Submit Appeal</button>
              @if (appealMode()) {
                <textarea class="inp" rows="3" [(ngModel)]="appealReason" name="appealReason" placeholder="Explain why your account should be reinstated..." style="margin:6px 0;"></textarea>
                <input class="inp" type="text" [(ngModel)]="appealSupport" name="appealSupport" placeholder="Supporting info (optional)" style="margin-bottom:6px;" />
                <button type="button" class="btn primary full" (click)="submitAppeal()" [disabled]="busy()">Send Appeal</button>
              }
              @if (appealRef()) {
                <p class="ok" style="margin-top:6px;">Appeal Reference: <strong>{{ appealRef() }}</strong> (Status: Submitted)</p>
              }
            </div>
          }
          @if (infoMsg()) {
            <p class="ok">{{ infoMsg() }}</p>
          }

          <label class="lbl">Email or phone
            <input class="inp" type="text" [(ngModel)]="resetIdentifier" name="resetId"
              placeholder="you@email.com or 03XXXXXXXXX" />
          </label>

          @if (!resetOtpSent()) {
            <button type="button" class="btn primary full" (click)="sendResetOtp()" [disabled]="busy()">
              {{ busy() ? 'Sending code…' : 'Send code' }}
            </button>
          } @else {
            <label class="lbl">6-digit reset code
              <input class="inp" type="text" [(ngModel)]="resetOtp" name="resetOtp" maxlength="6" placeholder="000000" />
            </label>
            <label class="lbl">New password
              <div class="pw-wrap">
                <input class="inp pw-inp" [type]="showResetPassword() ? 'text' : 'password'" [(ngModel)]="resetNewPassword" name="resetPw"
                  placeholder="Min 8 chars, 1 number" (keyup.enter)="confirmResetPassword()" />
                <button
                  type="button"
                  class="pw-eye"
                  (click)="showResetPassword.set(!showResetPassword())"
                  [attr.aria-label]="showResetPassword() ? 'Hide password' : 'Show password'"
                  [title]="showResetPassword() ? 'Hide password' : 'Show password'"
                >
                  @if (showResetPassword()) {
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
            <button type="button" class="btn primary full" (click)="confirmResetPassword()" [disabled]="busy()">
              {{ busy() ? 'Resetting…' : 'Reset password' }}
            </button>
          }

          <p class="foot">
            <button type="button" class="link-btn" (click)="closeForgot()">← Sign in</button>
          </p>
        }

        <p class="foot">
          New here?
          <a routerLink="/auth/register">Create account</a>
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
}
.google-btn:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
}
.google-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.g-icon { width: 18px; height: 18px; flex-shrink: 0; }
.auth-divider {
  display: flex;
  align-items: center;
  text-align: center;
  color: #94a3b8;
  font-size: 0.82rem;
  margin: 1.15rem 0 1rem;
}
.auth-divider::before, .auth-divider::after {
  content: '';
  flex: 1;
  border-bottom: 1px solid #e2e8f0;
}
.auth-divider span {
  padding: 0 0.85rem;
}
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
  max-width: 440px;
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.85);
  border-radius: 24px;
  padding: 1.75rem 1.5rem 1.5rem;
  box-shadow:
    0 20px 50px rgba(15, 23, 42, 0.1),
    0 4px 12px rgba(15, 23, 42, 0.04);
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  margin-bottom: 1.35rem;
}
.logo {
  width: 48px;
  height: 48px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #4ade80 0%, #22c55e 42%, #16a34a 100%);
  color: #fff;
  font-weight: 900;
  font-size: 1.15rem;
  box-shadow:
    0 1px 0 rgba(255,255,255,.45) inset,
    0 -3px 6px rgba(0,0,0,.12) inset,
    0 8px 18px rgba(22,163,74,.38);
  position: relative;
}
.logo::before {
  content: '';
  position: absolute;
  left: 4px; right: 4px; top: 3px; height: 42%;
  border-radius: 12px 12px 40% 40%;
  background: linear-gradient(180deg, rgba(255,255,255,.5), transparent);
  pointer-events: none;
}
.brand strong { display: block; color: #12b76a; font-size: 1.12rem; font-weight: 800; }
.brand small { color: #64748b; font-size: 0.75rem; }
h1 { margin: 0; font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; }
.sub { margin: 0.35rem 0 1.15rem; color: #64748b; font-size: 0.9rem; line-height: 1.45; }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
@media (max-width: 480px) {
  .row2 { grid-template-columns: 1fr; }
  .auth-card { padding: 1.4rem 1.15rem; border-radius: 20px; }
}
.lbl {
  display: block;
  font-size: 0.78rem;
  font-weight: 700;
  color: #64748b;
  margin-bottom: 0.7rem;
}
.inp {
  display: block;
  width: 100%;
  margin-top: 0.3rem;
  min-height: 48px;
  padding: 0.55rem 0.9rem;
  border-radius: 14px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.9);
  font-size: 0.95rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.inp:focus {
  border-color: rgba(18, 183, 106, 0.55);
  box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
}
select.inp { cursor: pointer; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 50px;
  padding: 0 1.2rem;
  border-radius: 999px;
  border: none;
  font-weight: 800;
  font-size: 0.95rem;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, opacity 0.15s;
}
.btn:active { transform: scale(0.98); }
.btn:disabled { opacity: 0.65; cursor: not-allowed; }
.btn.primary {
  background: linear-gradient(180deg, #34d399, #12b76a);
  color: #fff;
  box-shadow: 0 8px 20px rgba(18, 183, 106, 0.35);
}
.btn.primary:hover:not(:disabled) {
  box-shadow: 0 10px 24px rgba(18, 183, 106, 0.45);
}
.btn.full { width: 100%; margin-top: 0.35rem; }
.foot {
  margin: 1.15rem 0 0;
  text-align: center;
  font-size: 0.88rem;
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
  font-size: 0.88rem;
  margin-bottom: 0.9rem;
}
.ok {
  background: rgba(236, 253, 245, 0.95);
  border: 1px solid #a7f3d0;
  color: #047857;
  border-radius: 12px;
  padding: 0.6rem 0.85rem;
  font-size: 0.88rem;
  margin-bottom: 0.9rem;
}
.role-pills {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
  margin-top: 0.3rem;
}
.role-pill {
  min-height: 44px;
  border-radius: 12px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.85);
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
  color: #475569;
  transition: all 0.15s ease;
}
.role-pill.on {
  background: rgba(18, 183, 106, 0.14);
  border-color: rgba(18, 183, 106, 0.35);
  color: #0d9f6e;
  box-shadow: inset 0 0 0 1px rgba(18, 183, 106, 0.15);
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
.link-btn {
  background: none;
  border: none;
  color: #0d9f6e;
  font-weight: 700;
  font-size: 0.86rem;
  cursor: pointer;
  padding: 4px 8px;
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
  transition: color 0.15s ease, background 0.15s ease;
}
.pw-eye:hover {
  color: #0f172a;
  background: rgba(15, 23, 42, 0.06);
}
`]
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  restrictedAccount = signal<boolean>(false);
  appealMode = signal<boolean>(false);
  appealReason = '';
  appealSupport = '';
  appealRef = signal<string>('');

  email = '';
  password = '';
  showPassword = signal(false);
  showResetPassword = signal(false);
  busy = signal(false);
  err = signal('');
  infoMsg = signal('');

  forgotMode = signal(false);
  resetOtpSent = signal(false);
  resetIdentifier = '';
  resetOtp = '';
  resetNewPassword = '';

  openForgot(): void {
    this.err.set('');
    this.infoMsg.set('');
    this.resetIdentifier = this.email;
    this.resetOtpSent.set(false);
    this.forgotMode.set(true);
  }

  closeForgot(): void {
    this.err.set('');
    this.forgotMode.set(false);
  }

  sendResetOtp(): void {
    this.err.set('');
    this.infoMsg.set('');
    if (!this.resetIdentifier.trim()) {
      this.err.set('Email or phone number is required.');
      return;
    }
    this.busy.set(true);
    this.auth.forgotPassword(this.resetIdentifier.trim()).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.resetOtpSent.set(true);
        if (res?.data && typeof res.data === 'string' && res.data.length === 6) {
          this.resetOtp = res.data;
        }
        this.infoMsg.set(res.message || 'Reset code sent.');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Could not send reset code.');
      }
    });
  }

  confirmResetPassword(): void {
    this.err.set('');
    this.infoMsg.set('');
    if (!this.resetOtp.trim() || !this.resetNewPassword) {
      this.err.set('Reset code and new password are required.');
      return;
    }
    this.busy.set(true);
    this.auth.resetPassword(this.resetIdentifier.trim(), this.resetOtp.trim(), this.resetNewPassword).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.email = this.resetIdentifier.trim();
        this.password = '';
        this.forgotMode.set(false);
        this.infoMsg.set(res.message || 'Password updated. Sign in with your new password.');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Could not reset password.');
      }
    });
  }

  continueWithGoogle(): void {
    const promptEmail = prompt('Enter your Google Account email to continue:', 'user@gmail.com');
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
          const gData = res?.data || res;
          localStorage.setItem('google_signup', JSON.stringify(gData));
          this.router.navigate(['/auth/register'], { queryParams: { google: '1' } });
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

  login(): void {
    this.err.set('');
    if (!this.email.trim() || !this.password) {
      this.err.set('Email and password required');
      return;
    }
    this.busy.set(true);
    const request = { email: this.email.trim(), password: this.password };
    this.auth.login(request).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.restrictedAccount.set(false);
        if (res.success && res.data) {
          const target = this.auth.getDefaultRouteForUser(res.data.user);
          this.router.navigateByUrl(target);
        } else {
          const errs = res.errors || [];
          if (Array.isArray(errs) && errs.some((x: string) => String(x).startsWith('ACCOUNT_RESTRICTED:'))) {
            this.restrictedAccount.set(true);
          }
          this.err.set(res.message || 'Wrong email or password');
        }
      },
      error: (e: any) => {
        this.busy.set(false);
        const errs = e.error?.errors;
        if (Array.isArray(errs) && errs.some((x: string) => String(x).startsWith('ACCOUNT_RESTRICTED:'))) {
          this.restrictedAccount.set(true);
        }
        const firstErr = Array.isArray(errs) && errs.length ? errs[0] : null;
        this.err.set(
          (firstErr && !String(firstErr).startsWith('ACCOUNT_RESTRICTED:') ? firstErr : null) ||
          e.error?.message || e.error?.title || e.message || 'Login failed'
        );
      }
    });
  }

  submitAppeal(): void {
    if (!this.appealReason.trim()) {
      this.err.set('Please enter your appeal reason.');
      return;
    }
    this.busy.set(true);
    this.http.post<any>(`${this.api}/appeals`, {
      email: this.email.trim(),
      password: this.password,
      reason: this.appealReason.trim(),
      supportingInfo: this.appealSupport.trim() || undefined
    }).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.appealRef.set(res?.data?.referenceNumber || 'Submitted');
        this.infoMsg.set(res?.message || 'Appeal submitted.');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e?.error?.message || 'Could not submit appeal.');
      }
    });
  }
}
