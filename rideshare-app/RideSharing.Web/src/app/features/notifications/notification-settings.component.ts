import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-notification-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-page">
      <header class="head">
        <div>
          <div class="chips"><span class="chip">Notifications</span></div>
          <h1>Notification Settings</h1>
          <p class="sub">Choose which updates and alerts you wish to receive.</p>
        </div>
        <a routerLink="/app/settings" class="btn ghost">← Back to Settings</a>
      </header>

      @if (msg()) {
        <div class="toast ok-toast">{{ msg() }}</div>
      }
      @if (err()) {
        <div class="toast err-toast">{{ err() }}</div>
      }

      <div class="card">
        <div class="toggle-row">
          <div class="toggle-text">
            <strong>Match notifications</strong>
            <p>Get alerted when a ride matches your route.</p>
          </div>
          <label class="switch">
            <input type="checkbox" [(ngModel)]="matchAlerts" (ngModelChange)="savePref()" />
            <span class="slider round"></span>
          </label>
        </div>

        <div class="toggle-row">
          <div class="toggle-text">
            <strong>Chat messages</strong>
            <p>Receive sound and banner alerts when new messages arrive.</p>
          </div>
          <label class="switch">
            <input type="checkbox" [(ngModel)]="chatMessages" (ngModelChange)="savePref()" />
            <span class="slider round"></span>
          </label>
        </div>

        <div class="toggle-row">
          <div class="toggle-text">
            <strong>Ride status updates</strong>
            <p>Live tracking alerts: driver arriving, pickup confirmation, trip started and completed.</p>
          </div>
          <label class="switch">
            <input type="checkbox" [(ngModel)]="rideStatusUpdates" (ngModelChange)="savePref()" />
            <span class="slider round"></span>
          </label>
        </div>

        <div class="toggle-row">
          <div class="toggle-text">
            <strong>Payment alerts</strong>
            <p>Receipts, fare confirmations, and wallet balance notifications.</p>
          </div>
          <label class="switch">
            <input type="checkbox" [(ngModel)]="paymentAlerts" (ngModelChange)="savePref()" />
            <span class="slider round"></span>
          </label>
        </div>

        <div class="toggle-row locked-row">
          <div class="toggle-text">
            <strong>SOS &amp; emergency alerts</strong>
            <p>Emergency alerts are always on for your safety.</p>
          </div>
          <label class="switch disabled">
            <input type="checkbox" [checked]="true" disabled />
            <span class="slider round locked"></span>
          </label>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .rs-page { max-width: 720px; margin: 0 auto; padding: 1.2rem; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1.2rem; flex-wrap: wrap; }
    .chips { margin-bottom: 0.35rem; }
    .chip { font-size: 0.72rem; font-weight: 800; padding: 0.25rem 0.65rem; border-radius: 999px; background: #e8f8f1; color: #0b7f58; }
    h1 { margin: 0; font-size: 1.45rem; font-weight: 800; color: #0f172a; }
    .sub { margin: 0.25rem 0 0; color: #64748b; font-size: 0.9rem; }

    .card {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(16px);
      border: 1px solid #b7ebc9;
      border-radius: 18px;
      padding: 0.6rem 1.4rem;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
    }

    .toggle-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1.1rem 0;
      border-bottom: 1px solid #f1f5f9;
      gap: 1.2rem;
    }
    .toggle-row:last-child { border-bottom: none; }
    .toggle-text strong { display: block; font-size: 0.96rem; color: #0f172a; font-weight: 700; }
    .toggle-text p { margin: 0.25rem 0 0; color: #64748b; font-size: 0.83rem; line-height: 1.4; }

    .switch { position: relative; display: inline-block; width: 46px; height: 26px; flex-shrink: 0; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: #cbd5e1; transition: .25s; border-radius: 999px; }
    .slider:before { position: absolute; content: ""; height: 20px; width: 20px; left: 3px; bottom: 3px; background-color: white; transition: .25s; border-radius: 50%; box-shadow: 0 2px 4px rgba(0,0,0,0.15); }
    input:checked + .slider { background-color: #12b76a; }
    input:checked + .slider:before { transform: translateX(20px); }

    .locked-row { background: #fafafa; margin: 0 -1.4rem; padding: 1.1rem 1.4rem; border-radius: 0 0 16px 16px; }
    .slider.locked { background-color: #94a3b8; cursor: not-allowed; }
    .switch.disabled { cursor: not-allowed; }

    .toast { padding: 0.65rem 1rem; border-radius: 10px; margin-bottom: 1rem; font-size: 0.84rem; font-weight: 700; }
    .ok-toast { background: #ecfdf5; color: #047857; border: 1px solid #86efac; }
    .err-toast { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }

    .btn { display: inline-flex; align-items: center; min-height: 42px; padding: 0.4rem 1.1rem; border-radius: 999px; font-weight: 800; border: none; cursor: pointer; text-decoration: none; font-size: 0.88rem; }
    .btn.ghost { background: #fff; border: 1px solid #e2e8f0; color: #0f172a; }
  `]
})
export class NotificationSettingsComponent implements OnInit {
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  matchAlerts = true;
  chatMessages = true;
  rideStatusUpdates = true;
  paymentAlerts = true;

  msg = signal('');
  err = signal('');
  private timer: any;

  ngOnInit(): void {
    this.http.get<any>(`${this.api}/notifications/preferences`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d) {
          this.matchAlerts = d.matchAlerts ?? true;
          this.chatMessages = d.chatMessages ?? true;
          this.rideStatusUpdates = d.rideStatusUpdates ?? true;
          this.paymentAlerts = d.paymentAlerts ?? true;
        }
      },
      error: () => {}
    });
  }

  savePref(): void {
    clearTimeout(this.timer);
    const body = {
      matchAlerts: this.matchAlerts,
      chatMessages: this.chatMessages,
      rideStatusUpdates: this.rideStatusUpdates,
      paymentAlerts: this.paymentAlerts,
      sosAlerts: true
    };

    this.http.put<any>(`${this.api}/notifications/preferences`, body).subscribe({
      next: () => {
        this.msg.set('Preferences updated');
        this.timer = setTimeout(() => this.msg.set(''), 2500);
      },
      error: (e) => {
        this.err.set(e.error?.message || 'Failed to save preference');
        this.timer = setTimeout(() => this.err.set(''), 3000);
      }
    });
  }
}
