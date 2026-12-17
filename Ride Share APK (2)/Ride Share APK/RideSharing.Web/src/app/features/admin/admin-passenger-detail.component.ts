import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsReasonDialogComponent, ReasonDialogResult } from '../../shared/components/rs-reason-dialog.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-passenger-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, RsReasonDialogComponent],
  template: `
    <div class="pd-page">
      <div class="pd-top">
        <a routerLink="/app/admin/passengers" class="back-pill">
          <app-rs-icon name="arrow-left" [size]="16"></app-rs-icon>
          <span>Back to passengers</span>
        </a>
      </div>

      @if (loading()) {
        <div class="pd-skel"></div>
      } @else if (error()) {
        <div class="pd-error">{{ error() }}</div>
      } @else if (detail(); as d) {
        <!-- Header Card -->
        <div class="pd-hero">
          <div class="pd-identity">
            <div class="pd-avatar">{{ initials(d.overview.fullName) }}</div>
            <div class="pd-meta">
              <div class="pd-name-row">
                <h1>{{ d.overview.fullName }}</h1>
                <span class="status-pill" [class]="d.overview.status.toLowerCase()">{{ d.overview.status }}</span>
              </div>
              <p class="pd-sub">
                <span>{{ d.overview.phoneNumber || 'No phone' }} (read-only)</span> ·
                <span>{{ d.overview.city }}</span>
              </p>
              <div class="pd-kpis">
                <span><strong>{{ d.overview.completedRides }}</strong> completed</span>
                <span><strong>{{ d.overview.cancelledRides }}</strong> cancelled</span>
                <span><strong>PKR {{ d.overview.totalSpent | number:'1.0-0' }}</strong> spent</span>
                <span>Joined {{ d.overview.createdAt | date:'mediumDate' }}</span>
              </div>
            </div>
          </div>

          @if (canWrite()) {
            <div class="pd-actions">
              @if (d.overview.status !== 'Suspended') {
                <button type="button" class="pill-btn amber" (click)="openModerate('Suspended')">Suspend</button>
              }
              @if (d.overview.status !== 'Banned') {
                <button type="button" class="pill-btn red" (click)="openModerate('Banned')">Ban</button>
              }
              @if (d.overview.status !== 'Active') {
                <button type="button" class="pill-btn green" (click)="openModerate('Active')">Reactivate</button>
              }
              <button type="button" class="pill-btn ghost" (click)="openRevoke()">Revoke sessions</button>
              <button type="button" class="pill-btn ghost" (click)="notifyOpen.set(true)">Send notification</button>
            </div>
          }
        </div>

        @if (actionMsg()) {
          <div class="pd-toast">{{ actionMsg() }}</div>
        }

        <!-- Tabs -->
        <div class="pd-tabs">
          @for (t of tabs; track t.key) {
            <button type="button" class="tab-pill" [class.active]="activeTab() === t.key" (click)="activeTab.set(t.key)">
              {{ t.label }}
            </button>
          }
        </div>

        <!-- Tab Panels -->
        <div class="pd-panel">
          @if (activeTab() === 'overview') {
            <div class="ov-grid">
              <div class="ov-card">
                <h3>Profile &amp; contact</h3>
                <div class="kv"><span>Full name</span><strong>{{ d.overview.fullName }}</strong></div>
                <div class="kv"><span>Phone (locked)</span><strong>{{ d.overview.phoneNumber || '—' }}</strong></div>
                <div class="kv"><span>Gender</span><strong>{{ d.overview.gender }}</strong></div>
                <div class="kv"><span>City</span><strong>{{ d.overview.city }}</strong></div>
                <div class="kv"><span>Institution</span><strong>{{ d.overview.institutionName || '—' }}</strong></div>
                <div class="kv"><span>Last active</span><strong>{{ d.overview.lastActiveAt ? (d.overview.lastActiveAt | date:'medium') : '—' }}</strong></div>
              </div>

              <div class="ov-card">
                <h3>Preferences &amp; commute pattern</h3>
                <div class="kv"><span>Women-only preference</span><strong>{{ d.overview.womenOnlyPreference ? 'Enabled' : 'No' }}</strong></div>
                <div class="kv"><span>Require chat request</span><strong>{{ d.overview.requireChatRequest ? 'Yes' : 'No' }}</strong></div>
                <div class="kv"><span>Home area</span><strong>{{ d.overview.homeArea || '—' }}</strong></div>
                <div class="kv"><span>Work area</span><strong>{{ d.overview.workArea || '—' }}</strong></div>
                <div class="kv"><span>Frequent origin</span><strong>{{ d.overview.commutePattern?.frequentOrigin }}</strong></div>
                <div class="kv"><span>Frequent destination</span><strong>{{ d.overview.commutePattern?.frequentDestination }}</strong></div>
              </div>

              <div class="ov-card">
                <h3>Emergency contacts</h3>
                @if (d.overview.emergencyContacts.length === 0) {
                  <p class="muted">No emergency contacts added.</p>
                } @else {
                  @for (ec of d.overview.emergencyContacts; track ec.id) {
                    <div class="kv"><span>{{ ec.name }} ({{ ec.relationship }})</span><strong>{{ ec.phoneNumber }}</strong></div>
                  }
                }
              </div>
            </div>
          }

          @if (activeTab() === 'rides') {
            @if (d.rides.length === 0) { <p class="muted">No rides recorded.</p> }
            @for (r of d.rides; track r.id) {
              <div class="list-row">
                <div>
                  <strong>{{ r.source }} → {{ r.destination }}</strong>
                  <div class="row-sub">{{ r.createdAt | date:'medium' }} · PKR {{ r.fare | number:'1.0-0' }}</div>
                </div>
                <div class="row-right">
                  <span class="badge">{{ r.status }}</span>
                  <a [routerLink]="['/app/admin/rides', r.id]" class="link-sm">View</a>
                </div>
              </div>
            }
          }

          @if (activeTab() === 'payments') {
            @if (d.payments.length === 0) { <p class="muted">No payments found.</p> }
            @for (p of d.payments; track p.id) {
              <div class="list-row">
                <div>
                  <strong>PKR {{ p.amount | number:'1.0-0' }} · {{ p.method }}</strong>
                  <div class="row-sub">{{ p.createdAt | date:'medium' }}</div>
                </div>
                <span class="badge">{{ p.status }}</span>
              </div>
            }
          }

          @if (activeTab() === 'reports') {
            @if (d.reports.length === 0) { <p class="muted">No reports or complaints.</p> }
            @for (rep of d.reports; track rep.id) {
              <div class="list-row">
                <div>
                  <strong>{{ rep.category }}</strong>
                  <div class="row-sub">{{ rep.description }}</div>
                </div>
                <span class="badge">{{ rep.status }}</span>
              </div>
            }
          }

          @if (activeTab() === 'sos') {
            @if (d.sosHistory.length === 0) { <p class="muted">No SOS alerts triggered.</p> }
            @for (s of d.sosHistory; track s.id) {
              <div class="list-row">
                <div>
                  <strong>{{ s.routeDescription || 'SOS Alert' }}</strong>
                  <div class="row-sub">{{ s.createdAt | date:'medium' }} · {{ s.latitude }}, {{ s.longitude }}</div>
                </div>
                <span class="badge">{{ s.status }}</span>
              </div>
            }
          }

          @if (activeTab() === 'support') {
            @if (d.supportMessages.length === 0) { <p class="muted">No support messages.</p> }
            @for (m of d.supportMessages; track m.id) {
              <div class="list-row">
                <div>
                  <strong>{{ m.subject || 'Support message' }}</strong>
                  <div class="row-sub">{{ m.message }}</div>
                </div>
                <span class="badge">{{ m.status }}</span>
              </div>
            }
          }

          @if (activeTab() === 'activity') {
            @if (d.activity.length === 0) { <p class="muted">No login sessions recorded.</p> }
            @for (a of d.activity; track a.id) {
              <div class="list-row">
                <div>
                  <strong>Session · IP {{ a.createdByIp || 'Unknown' }}</strong>
                  <div class="row-sub">Created {{ a.createdAt | date:'medium' }} · Expires {{ a.expiresAt | date:'mediumDate' }}</div>
                </div>
                <span class="badge">{{ a.isRevoked ? 'Revoked' : 'Active' }}</span>
              </div>
            }
          }

          @if (activeTab() === 'notes') {
            @if (canWrite()) {
              <div class="note-form">
                <textarea [(ngModel)]="newNote" rows="2" placeholder="Add internal admin note..." class="note-input"></textarea>
                <button type="button" class="pill-btn green" (click)="addNote()">Add note</button>
              </div>
            }
            @if (d.notes.length === 0) { <p class="muted">No internal notes yet.</p> }
            @for (n of d.notes; track n.id) {
              <div class="list-row">
                <div>
                  <strong>{{ n.authorName }}</strong>
                  <div class="row-sub">{{ n.content }}</div>
                </div>
                <span class="row-sub">{{ n.createdAt | date:'short' }}</span>
              </div>
            }
          }
        </div>
      }

      <!-- Reason dialog for Suspend / Ban / Reactivate / Revoke -->
      <app-rs-reason-dialog
        [open]="dialogOpen()"
        [title]="dialogTitle()"
        [subtitle]="dialogSubtitle()"
        [confirmLabel]="dialogConfirmLabel()"
        [danger]="dialogDanger()"
        [showUntilDate]="pendingAction() === 'Suspended'"
        [showForceOption]="(detail()?.overview?.activeRidesCount || 0) > 0 && pendingAction() !== 'Active' && pendingAction() !== 'Revoke'"
        (confirmed)="onDialogConfirm($event)"
        (cancelled)="dialogOpen.set(false)"
      ></app-rs-reason-dialog>

      <!-- Send Notification Modal -->
      @if (notifyOpen()) {
        <div class="rd-scrim" (click)="notifyOpen.set(false)">
          <div class="rd-modal" (click)="$event.stopPropagation()">
            <h3>Send notification</h3>
            <input type="text" [(ngModel)]="notifyTitle" placeholder="Title" class="n-inp" />
            <textarea [(ngModel)]="notifyMsg" rows="3" placeholder="Write a message..." class="n-inp"></textarea>
            <div class="n-acts">
              <button type="button" class="pill-btn ghost" (click)="notifyOpen.set(false)">Cancel</button>
              <button type="button" class="pill-btn green" (click)="sendNotification()">Send</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .pd-page { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    .back-pill { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; background: #fff; border: 1px solid rgba(15,23,42,0.1); color: #0f172a; text-decoration: none; font-size: 0.85rem; font-weight: 600; width: fit-content; }
    .pd-hero { background: rgba(255,255,255,0.92); border: 1px solid rgba(15,23,42,0.08); border-radius: 20px; padding: 20px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; align-items: flex-start; }
    .pd-identity { display: flex; gap: 14px; align-items: center; flex: 1; min-width: 240px; }
    .pd-avatar { width: 56px; height: 56px; border-radius: 16px; background: rgba(18,183,106,0.14); color: #067647; font-weight: 800; font-size: 1.2rem; display: grid; place-items: center; flex-shrink: 0; }
    .pd-name-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .pd-name-row h1 { margin: 0; font-size: 1.25rem; color: #0f172a; }
    .pd-sub { margin: 4px 0 8px; font-size: 0.85rem; color: #64748b; }
    .pd-kpis { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.82rem; color: #334155; }
    .status-pill { padding: 4px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 700; white-space: nowrap; }
    .status-pill.active { background: #ecfdf3; color: #067647; }
    .status-pill.suspended { background: #fffaeb; color: #b54708; }
    .status-pill.banned { background: #fef3f2; color: #b42318; }
    .pd-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .pill-btn { min-height: 40px; padding: 0 14px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.84rem; cursor: pointer; white-space: nowrap; }
    .pill-btn.green { background: #12b76a; color: #fff; }
    .pill-btn.amber { background: #f59e0b; color: #fff; }
    .pill-btn.red { background: #dc2626; color: #fff; }
    .pill-btn.ghost { background: #f1f5f9; color: #0f172a; }
    .pd-toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.86rem; }
    .pd-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
    .tab-pill { min-height: 38px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.1); background: #fff; color: #475569; font-weight: 600; font-size: 0.84rem; cursor: pointer; white-space: nowrap; }
    .tab-pill.active { background: #12b76a; color: #fff; border-color: #12b76a; }
    .pd-panel { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 18px; }
    .ov-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
    .ov-card { background: #f8fafc; border-radius: 14px; padding: 14px; }
    .ov-card h3 { margin: 0 0 10px; font-size: 0.95rem; color: #0f172a; }
    .kv { display: flex; justify-content: space-between; gap: 8px; padding: 6px 0; border-bottom: 1px solid rgba(15,23,42,0.06); font-size: 0.84rem; }
    .kv span { color: #64748b; }
    .list-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid rgba(15,23,42,0.06); flex-wrap: wrap; }
    .row-sub { font-size: 0.8rem; color: #64748b; margin-top: 2px; }
    .row-right { display: flex; align-items: center; gap: 8px; }
    .badge { padding: 4px 10px; border-radius: 999px; background: #f1f5f9; color: #334155; font-size: 0.76rem; font-weight: 600; white-space: nowrap; }
    .link-sm { color: #12b76a; font-weight: 600; font-size: 0.82rem; text-decoration: none; }
    .muted { color: #64748b; font-size: 0.88rem; }
    .note-form { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; align-items: flex-start; }
    .note-input, .n-inp { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid rgba(15,23,42,0.14); border-radius: 12px; font-family: inherit; font-size: 0.875rem; }
    .pd-skel { height: 220px; border-radius: 18px; background: #e2e8f0; }
    .pd-error { padding: 14px; border-radius: 12px; background: #fef2f2; color: #991b1b; }
    .rd-scrim { position: fixed; inset: 0; background: rgba(15,23,42,0.5); z-index: 1400; display: grid; place-items: center; padding: 12px; }
    .rd-modal { width: 420px; max-width: calc(100vw - 24px); box-sizing: border-box; background: #fff; border-radius: 18px; padding: 20px; display: flex; flex-direction: column; gap: 10px; }
    .n-acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
  `]
})
export class AdminPassengerDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = `${environment.apiUrl}/admin/passengers`;

  passengerId = '';
  loading = signal(true);
  error = signal<string | null>(null);
  detail = signal<any>(null);
  activeTab = signal('overview');
  actionMsg = signal('');

  dialogOpen = signal(false);
  pendingAction = signal<'Suspended' | 'Banned' | 'Active' | 'Revoke'>('Suspended');
  dialogTitle = signal('');
  dialogSubtitle = signal('');
  dialogConfirmLabel = signal('Confirm');
  dialogDanger = signal(true);

  notifyOpen = signal(false);
  notifyTitle = '';
  notifyMsg = '';
  newNote = '';

  tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'rides', label: 'Rides' },
    { key: 'payments', label: 'Payments' },
    { key: 'reports', label: 'Reports' },
    { key: 'sos', label: 'SOS history' },
    { key: 'support', label: 'Support messages' },
    { key: 'activity', label: 'Activity' },
    { key: 'notes', label: 'Internal notes' }
  ];

  canWrite = computed(() => {
    const u: any = this.auth.currentUser();
    return u?.adminLevel !== 'SupportAgent';
  });

  ngOnInit(): void {
    this.passengerId = this.route.snapshot.paramMap.get('id') || '';
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.http.get<any>(`${this.api}/${this.passengerId}`).subscribe({
      next: (res) => {
        this.detail.set(res?.data || null);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(err?.error?.message || 'Failed to load passenger details.');
        this.loading.set(false);
      }
    });
  }

  initials(name: string): string {
    return (name || 'P').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  }

  openModerate(status: 'Suspended' | 'Banned' | 'Active'): void {
    this.pendingAction.set(status);
    this.dialogTitle.set(status === 'Active' ? 'Reactivate passenger' : `${status === 'Banned' ? 'Ban' : 'Suspend'} passenger`);
    this.dialogSubtitle.set('This action will be recorded in the audit log.');
    this.dialogConfirmLabel.set(status === 'Active' ? 'Reactivate' : status);
    this.dialogDanger.set(status !== 'Active');
    this.dialogOpen.set(true);
  }

  openRevoke(): void {
    this.pendingAction.set('Revoke');
    this.dialogTitle.set('Revoke all sessions');
    this.dialogSubtitle.set('The passenger will be logged out of all devices.');
    this.dialogConfirmLabel.set('Revoke sessions');
    this.dialogDanger.set(true);
    this.dialogOpen.set(true);
  }

  onDialogConfirm(res: ReasonDialogResult): void {
    this.dialogOpen.set(false);
    const act = this.pendingAction();
    if (act === 'Revoke') {
      this.http.post<any>(`${this.api}/${this.passengerId}/revoke-sessions`, { reason: res.reason }).subscribe({
        next: (r) => { this.showMsg(r?.message || 'Sessions revoked.'); this.load(); },
        error: (e) => this.error.set(e?.error?.message || 'Failed to revoke sessions.')
      });
      return;
    }

    this.http.post<any>(`${this.api}/${this.passengerId}/moderate`, {
      status: act,
      reason: res.reason,
      suspendedUntil: res.untilDate ? new Date(res.untilDate).toISOString() : null,
      force: !!res.force
    }).subscribe({
      next: (r) => { this.showMsg(r?.message || 'Status updated.'); this.load(); },
      error: (e) => this.error.set(e?.error?.message || 'Failed to update passenger status.')
    });
  }

  sendNotification(): void {
    if (!this.notifyMsg.trim()) return;
    this.http.post<any>(`${this.api}/${this.passengerId}/notify`, {
      title: this.notifyTitle || 'RideShare.pk Admin',
      message: this.notifyMsg
    }).subscribe({
      next: () => {
        this.notifyOpen.set(false);
        this.notifyTitle = '';
        this.notifyMsg = '';
        this.showMsg('Notification sent to passenger.');
      },
      error: (e) => this.error.set(e?.error?.message || 'Failed to send notification.')
    });
  }

  addNote(): void {
    if (!this.newNote.trim()) return;
    this.http.post<any>(`${this.api}/${this.passengerId}/notes`, { content: this.newNote }).subscribe({
      next: () => {
        this.newNote = '';
        this.showMsg('Internal note added.');
        this.load();
      },
      error: (e) => this.error.set(e?.error?.message || 'Failed to add note.')
    });
  }

  private showMsg(msg: string): void {
    this.actionMsg.set(msg);
    setTimeout(() => this.actionMsg.set(''), 4000);
  }
}
