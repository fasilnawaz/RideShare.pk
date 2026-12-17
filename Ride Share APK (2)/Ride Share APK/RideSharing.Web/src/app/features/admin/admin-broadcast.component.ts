import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-broadcast',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="pg">
      <div>
        <h1>Broadcast notifications</h1>
        <p class="sub">Send an in-app announcement to users.</p>
      </div>

      @if (msg()) { <div class="toast">{{ msg() }}</div> }

      <div class="grid">
        <div class="card">
          <h3>Compose broadcast</h3>
          <div class="field">
            <label>Target audience</label>
            <app-rs-dropdown [options]="segments" [value]="segment" (valueChange)="segment = $event" placeholder="Select segment"></app-rs-dropdown>
          </div>
          @if (segment === 'City' || segment === 'SingleUser') {
            <div class="field">
              <label>{{ segment === 'City' ? 'City name' : 'User ID (GUID)' }}</label>
              <input type="text" [(ngModel)]="filterValue" class="inp" [placeholder]="segment === 'City' ? 'e.g. Islamabad' : 'User GUID'" />
            </div>
          }
          <div class="field">
            <label>Title</label>
            <input type="text" [(ngModel)]="title" class="inp" placeholder="Announcement title" />
          </div>
          <div class="field">
            <label>Message</label>
            <textarea [(ngModel)]="message" rows="4" class="inp" placeholder="Write the notification message..."></textarea>
          </div>
          <button type="button" class="btn green" [disabled]="sending()" (click)="send()">
            <app-rs-icon name="megaphone" [size]="16" color="#fff"></app-rs-icon>
            <span>{{ sending() ? 'Sending...' : 'Send broadcast' }}</span>
          </button>
        </div>

        <div class="card">
          <h3>Broadcast history</h3>
          @if (history().length === 0) {
            <p class="muted">No broadcasts sent yet.</p>
          } @else {
            @for (b of history(); track b.id) {
              <div class="row">
                <div>
                  <strong>{{ b.title }}</strong>
                  <div class="row-sub">{{ b.message }}</div>
                  <div class="row-sub">{{ b.targetSegment }} {{ b.targetFilterValue ? '(' + b.targetFilterValue + ')' : '' }} · {{ b.createdAt | date:'medium' }}</div>
                </div>
                <span class="pill">{{ b.recipientCount }} delivered</span>
              </div>
            }
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .pg { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    h1 { margin: 0; font-size: 1.35rem; color: #0f172a; }
    .sub { margin: 4px 0 0; font-size: 0.875rem; color: #64748b; }
    .toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.85rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
    .card h3 { margin: 0; font-size: 1rem; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: 0.82rem; font-weight: 600; color: #334155; }
    .inp { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid rgba(15,23,42,0.14); border-radius: 12px; font-family: inherit; font-size: 0.875rem; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 18px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.88rem; cursor: pointer; white-space: nowrap; }
    .btn.green { background: #12b76a; color: #fff; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 10px 0; border-bottom: 1px solid rgba(15,23,42,0.06); flex-wrap: wrap; }
    .row-sub { font-size: 0.8rem; color: #64748b; margin-top: 2px; }
    .pill { padding: 4px 10px; border-radius: 999px; background: #ecfdf3; color: #067647; font-weight: 700; font-size: 0.76rem; white-space: nowrap; }
    .muted { color: #64748b; font-size: 0.86rem; }
  `]
})
export class AdminBroadcastComponent implements OnInit {
  private http = inject(HttpClient);
  private api = `${environment.apiUrl}/admin/broadcasts`;

  segment = 'AllPassengers';
  filterValue = '';
  title = '';
  message = '';
  sending = signal(false);
  msg = signal('');
  history = signal<any[]>([]);

  segments: RsDropdownOption[] = [
    { value: 'AllPassengers', label: 'All passengers' },
    { value: 'AllDrivers', label: 'All drivers' },
    { value: 'City', label: 'Users in a city' },
    { value: 'LowBalanceDrivers', label: 'Low-balance drivers' },
    { value: 'SingleUser', label: 'Single user (by ID)' }
  ];

  ngOnInit(): void { this.load(); }

  load(): void {
    this.http.get<any>(this.api).subscribe({ next: (r) => this.history.set(r?.data?.items || []) });
  }

  send(): void {
    if (!this.title.trim() || !this.message.trim()) return;
    this.sending.set(true);
    this.http.post<any>(this.api, {
      title: this.title,
      message: this.message,
      targetSegment: this.segment,
      targetFilterValue: this.filterValue || null
    }).subscribe({
      next: (r) => {
        this.sending.set(false);
        this.title = '';
        this.message = '';
        this.msg.set(r?.message || 'Broadcast sent.');
        setTimeout(() => this.msg.set(''), 4000);
        this.load();
      },
      error: () => this.sending.set(false)
    });
  }
}
