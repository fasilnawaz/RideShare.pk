import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-audit-log',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="al-wrap">
      <div class="al-bar">
        <div class="search">
          <app-rs-icon name="search" [size]="16" color="#64748b"></app-rs-icon>
          <input type="text" [(ngModel)]="q" (ngModelChange)="page = 1; load()" placeholder="Search user, action, or reason..." />
        </div>
        <div class="dd">
          <app-rs-dropdown [options]="moduleOptions" [value]="module" (valueChange)="module = $event; page = 1; load()" placeholder="Module"></app-rs-dropdown>
        </div>
        <button type="button" class="exp-btn" (click)="exportCsv()">
          <app-rs-icon name="download" [size]="16"></app-rs-icon>
          <span>Export CSV</span>
        </button>
      </div>

      @if (loading()) {
        <div class="skel"></div>
      } @else if (items().length === 0) {
        <p class="muted">No matching log entries.</p>
      } @else {
        <div class="list">
          @for (a of items(); track a.id) {
            <div class="entry">
              <div class="top">
                <span class="pill">{{ a.action }}</span>
                <span class="pill mod">{{ a.module }}</span>
                <strong>{{ a.actorName }}</strong> <small>({{ a.actorRole }})</small>
                <span class="time">{{ a.createdAt | date:'medium' }}</span>
              </div>
              <div class="meta">
                Target: <strong>{{ a.targetType }}</strong> {{ a.targetLabel || a.targetId || '' }}
                @if (a.reason) { · Reason: <em>{{ a.reason }}</em> }
                @if (a.ipAddress) { · IP: {{ a.ipAddress }} }
              </div>
              @if (a.beforeJson || a.afterJson) {
                <div class="diff">
                  @if (a.beforeJson) { <div><strong>Before:</strong> <code>{{ a.beforeJson }}</code></div> }
                  @if (a.afterJson) { <div><strong>After:</strong> <code>{{ a.afterJson }}</code></div> }
                </div>
              }
            </div>
          }
        </div>

        <div class="pager">
          <span>Total: {{ total() }} entries (immutable)</span>
          <div class="pg-btns">
            <button type="button" class="pg-btn" [disabled]="page <= 1" (click)="page = page - 1; load()">Prev</button>
            <span>Page {{ page }}</span>
            <button type="button" class="pg-btn" [disabled]="page * 20 >= total()" (click)="page = page + 1; load()">Next</button>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .al-wrap { display: flex; flex-direction: column; gap: 12px; }
    .al-bar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .search { flex: 1; min-width: 200px; display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid rgba(15,23,42,0.12); border-radius: 999px; padding: 0 14px; min-height: 40px; }
    .search input { border: none; outline: none; width: 100%; background: transparent; font-size: 0.85rem; }
    .dd { width: 170px; }
    .exp-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.14); background: #fff; font-weight: 600; font-size: 0.84rem; cursor: pointer; white-space: nowrap; }
    .skel { height: 140px; border-radius: 14px; background: #e2e8f0; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .entry { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
    .top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 0.84rem; }
    .pill { padding: 3px 9px; border-radius: 999px; background: #ecfdf3; color: #067647; font-weight: 700; font-size: 0.74rem; white-space: nowrap; }
    .pill.mod { background: #f1f5f9; color: #334155; }
    .time { margin-left: auto; font-size: 0.78rem; color: #64748b; }
    .meta { font-size: 0.8rem; color: #475569; }
    .diff { font-size: 0.76rem; color: #334155; background: #f8fafc; padding: 8px; border-radius: 8px; overflow-x: auto; }
    .diff code { font-family: monospace; word-break: break-all; }
    .pager { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 0.82rem; color: #64748b; flex-wrap: wrap; }
    .pg-btns { display: flex; align-items: center; gap: 8px; }
    .pg-btn { min-height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.14); background: #fff; cursor: pointer; }
    .pg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .muted { color: #64748b; font-size: 0.85rem; }
  `]
})
export class AdminAuditLogComponent implements OnInit {
  private http = inject(HttpClient);
  private api = `${environment.apiUrl}/admin/audit-logs`;

  q = '';
  module = 'all';
  page = 1;
  loading = signal(true);
  items = signal<any[]>([]);
  total = signal(0);

  moduleOptions: RsDropdownOption[] = [
    { value: 'all', label: 'All modules' },
    { value: 'team', label: 'Admins & roles' },
    { value: 'passengers', label: 'Passengers' },
    { value: 'drivers', label: 'Drivers' },
    { value: 'rides_dispatch', label: 'Rides' },
    { value: 'sos_command', label: 'SOS' },
    { value: 'support_faq', label: 'Support' },
    { value: 'reviews_reports', label: 'Reviews & reports' },
    { value: 'broadcast', label: 'Broadcast' },
    { value: 'system_settings', label: 'Settings' }
  ];

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    let url = `${this.api}?page=${this.page}&pageSize=20&module=${encodeURIComponent(this.module)}`;
    if (this.q.trim()) url += `&q=${encodeURIComponent(this.q.trim())}`;
    this.http.get<any>(url).subscribe({
      next: (r) => { this.items.set(r?.data?.items || []); this.total.set(r?.data?.total || 0); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  exportCsv(): void {
    let url = `${this.api}/export?module=${encodeURIComponent(this.module)}`;
    if (this.q.trim()) url += `&q=${encodeURIComponent(this.q.trim())}`;
    this.http.get(url, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    });
  }
}
