import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent],
  template: `
    <div class="pg">
      <div>
        <h1>Reports and complaints</h1>
        <p class="sub">Review user and ride reports.</p>
      </div>

      <div class="bar">
        <div class="search">
          <app-rs-icon name="search" [size]="16" color="#64748b"></app-rs-icon>
          <input type="text" [(ngModel)]="q" (ngModelChange)="load()" placeholder="Search category or description..." />
        </div>
        <div class="dd">
          <app-rs-dropdown [options]="statusOptions" [value]="status" (valueChange)="status = $event; load()" placeholder="Status"></app-rs-dropdown>
        </div>
      </div>

      @if (msg()) { <div class="toast">{{ msg() }}</div> }

      @if (loading()) {
        <div class="skel"></div>
      } @else if (items().length === 0) {
        <div class="empty">
          <app-rs-icon name="flag" [size]="30" color="#94a3b8"></app-rs-icon>
          <h3>No reports in queue</h3>
          <p>Reports filed by passengers or drivers will appear here.</p>
        </div>
      } @else {
        <div class="list">
          @for (rep of items(); track rep.id) {
            <div class="card">
              <div class="top">
                <span class="pill">{{ rep.category }}</span>
                <span class="pill st">{{ rep.status }}</span>
                <span class="meta">{{ rep.targetType }} · {{ rep.createdAt | date:'medium' }}</span>
              </div>
              <p class="desc">{{ rep.description }}</p>
              @if (rep.resolutionNote) { <div class="note">Resolution: {{ rep.resolutionNote }}</div> }
              <div class="acts">
                @if (rep.rideId) {
                  <button type="button" class="btn ghost" (click)="viewAttachedChats(rep)">View chat</button>
                }
                @if (canWrite() && rep.status !== 'Resolved') {
                  <button type="button" class="btn green" (click)="resolve(rep, 'Resolved')">Mark resolved</button>
                  <button type="button" class="btn ghost" (click)="resolve(rep, 'Dismissed')">Dismiss</button>
                }
              </div>
            </div>
          }
        </div>
      }

      @if (chatsOpen()) {
        <div class="scrim" (click)="chatsOpen.set(false)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="m-head">
              <h3>Ride chat</h3>
              <button type="button" class="btn ghost" (click)="chatsOpen.set(false)">Close</button>
            </div>
            @if (attachedChats().length === 0) {
              <p class="muted">No chat messages on this ride.</p>
            } @else {
              <div class="chat-list">
                @for (c of attachedChats(); track c.id) {
                  <div class="chat-item">
                    <strong>{{ c.senderName }}</strong> <small>{{ c.createdAt | date:'short' }}</small>
                    <div>{{ c.content }}</div>
                  </div>
                }
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .pg { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    h1 { margin: 0; font-size: 1.35rem; color: #0f172a; }
    .sub { margin: 4px 0 0; font-size: 0.875rem; color: #64748b; }
    .bar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .search { flex: 1; min-width: 220px; display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid rgba(15,23,42,0.12); border-radius: 999px; padding: 0 14px; min-height: 40px; }
    .search input { border: none; outline: none; width: 100%; background: transparent; font-size: 0.875rem; }
    .dd { width: 160px; }
    .toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.85rem; }
    .skel { height: 160px; border-radius: 16px; background: #e2e8f0; }
    .empty { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 40px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .list { display: flex; flex-direction: column; gap: 12px; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
    .top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .pill { padding: 3px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; background: #fef3f2; color: #b42318; white-space: nowrap; }
    .pill.st { background: #f1f5f9; color: #334155; }
    .meta { font-size: 0.8rem; color: #64748b; }
    .desc { margin: 0; font-size: 0.88rem; color: #0f172a; }
    .note { font-size: 0.82rem; color: #067647; }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn { min-height: 38px; padding: 0 14px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.82rem; cursor: pointer; white-space: nowrap; }
    .btn.green { background: #12b76a; color: #fff; }
    .btn.ghost { background: #f1f5f9; color: #0f172a; }
    .scrim { position: fixed; inset: 0; background: rgba(15,23,42,0.5); z-index: 1400; display: grid; place-items: center; padding: 12px; }
    .modal { width: 480px; max-width: calc(100vw - 24px); box-sizing: border-box; background: #fff; border-radius: 18px; padding: 18px; }
    .m-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; }
    .chat-list { display: flex; flex-direction: column; gap: 8px; max-height: 320px; overflow-y: auto; }
    .chat-item { background: #f8fafc; border-radius: 10px; padding: 10px; font-size: 0.85rem; }
    .muted { color: #64748b; font-size: 0.86rem; }
  `]
})
export class AdminReportsComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = `${environment.apiUrl}/admin/reports`;

  q = '';
  status = 'All';
  loading = signal(true);
  items = signal<any[]>([]);
  msg = signal('');
  chatsOpen = signal(false);
  attachedChats = signal<any[]>([]);

  statusOptions: RsDropdownOption[] = [
    { value: 'All', label: 'All statuses' },
    { value: 'New', label: 'New' },
    { value: 'InProgress', label: 'In progress' },
    { value: 'Resolved', label: 'Resolved' },
    { value: 'Dismissed', label: 'Dismissed' }
  ];

  canWrite = computed(() => (this.auth.currentUser() as any)?.adminLevel !== 'SupportAgent');

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    let url = `${this.api}?status=${encodeURIComponent(this.status)}`;
    if (this.q.trim()) url += `&q=${encodeURIComponent(this.q.trim())}`;
    this.http.get<any>(url).subscribe({
      next: (r) => { this.items.set(r?.data?.items || []); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  viewAttachedChats(rep: any): void {
    this.http.get<any>(`${this.api}/${rep.id}/chats`).subscribe({
      next: (r) => { this.attachedChats.set(r?.data || []); this.chatsOpen.set(true); }
    });
  }

  resolve(rep: any, status: string): void {
    this.http.put<any>(`${this.api}/${rep.id}`, { status, resolutionNote: `Marked ${status} by admin` }).subscribe({
      next: () => { this.msg.set(`Report marked ${status}.`); setTimeout(() => this.msg.set(''), 4000); this.load(); }
    });
  }
}
