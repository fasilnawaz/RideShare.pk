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
  selector: 'app-admin-driver-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, RsReasonDialogComponent],
  template: `
    <div class="dd-page">
      <div class="dd-top">
        <a routerLink="/app/admin/drivers" class="back-pill">
          <app-rs-icon name="arrow-left" [size]="16"></app-rs-icon>
          <span>Back to drivers</span>
        </a>
      </div>

      @if (loading()) {
        <div class="dd-skel"></div>
      } @else if (error()) {
        <div class="dd-error">{{ error() }}</div>
      } @else if (detail(); as d) {
        <div class="dd-hero">
          <div class="dd-id">
            <div class="dd-avatar">{{ initials(d.profile.fullName) }}</div>
            <div>
              <div class="dd-name-row">
                <h1>{{ d.profile.fullName }}</h1>
                <span class="pill" [class]="d.profile.verificationStatus.toLowerCase()">{{ d.profile.verificationStatus }}</span>
                <span class="pill" [class.online]="d.profile.isAvailable">{{ d.profile.isAvailable ? 'Online now' : 'Offline' }}</span>
              </div>
              <p class="dd-sub">{{ d.profile.phoneNumber || 'No phone' }} (read-only) · {{ d.profile.city }}</p>
              <div class="dd-kpis">
                <span><strong>{{ d.profile.averageRating | number:'1.1-1' }} ★</strong> rating</span>
                <span><strong>{{ d.profile.completedRides }}</strong> completed</span>
                <span><strong>{{ d.profile.acceptanceRate }}%</strong> acceptance</span>
                <span><strong>PKR {{ d.wallet.balance | number:'1.0-0' }}</strong> wallet</span>
              </div>
            </div>
          </div>
        </div>

        @if (actionMsg()) {
          <div class="dd-toast">{{ actionMsg() }}</div>
        }

        <div class="dd-tabs">
          @for (t of tabs; track t.key) {
            <button type="button" class="tab-pill" [class.active]="activeTab() === t.key" (click)="activeTab.set(t.key)">
              {{ t.label }}
            </button>
          }
        </div>

        <div class="dd-panel">
          @if (activeTab() === 'profile') {
            <div class="kv-grid">
              <div class="kv"><span>Full name</span><strong>{{ d.profile.fullName }}</strong></div>
              <div class="kv"><span>Phone (locked)</span><strong>{{ d.profile.phoneNumber || '—' }}</strong></div>
              <div class="kv"><span>City</span><strong>{{ d.profile.city }}</strong></div>
              <div class="kv"><span>Gender</span><strong>{{ d.profile.gender }}</strong></div>
              <div class="kv"><span>License number</span><strong>{{ d.profile.licenseNumber || '—' }}</strong></div>
              <div class="kv"><span>License expiry</span><strong>{{ d.profile.licenseExpiryDate || '—' }}</strong></div>
              <div class="kv"><span>Experience</span><strong>{{ d.profile.yearsOfExperience }} yrs</strong></div>
              <div class="kv"><span>Joined</span><strong>{{ d.profile.createdAt | date:'mediumDate' }}</strong></div>
            </div>
          }

          @if (activeTab() === 'documents') {
            @if (d.documents.length === 0) { <p class="muted">No documents uploaded.</p> }
            @for (doc of d.documents; track doc.id) {
              <div class="list-row">
                <div>
                  <strong>{{ doc.documentType }}</strong>
                  <div class="row-sub">{{ doc.fileName }} · Expiry: {{ doc.expiryDate || 'Not set' }} @if (doc.adminNote) { · Note: {{ doc.adminNote }} }</div>
                </div>
                <div class="row-right">
                  <span class="pill" [class]="doc.status.toLowerCase()">{{ doc.status }}</span>
                  <button type="button" class="btn-sm ghost" (click)="viewDoc(doc)">View</button>
                  @if (canWrite()) {
                    <button type="button" class="btn-sm green" (click)="approveDoc(doc)">Approve</button>
                    <button type="button" class="btn-sm red" (click)="openRejectDoc(doc)">Reject</button>
                  }
                </div>
              </div>
            }
          }

          @if (activeTab() === 'vehicle') {
            @if (d.vehicles.length === 0) { <p class="muted">No vehicles registered.</p> }
            @for (v of d.vehicles; track v.id) {
              <div class="veh-card">
                <div class="kv-grid">
                  <div class="kv"><span>Type</span><strong>{{ v.type }}</strong></div>
                  <div class="kv"><span>Vehicle</span><strong>{{ v.make }} {{ v.model }} ({{ v.year || '—' }})</strong></div>
                  <div class="kv"><span>Color</span><strong>{{ v.color || '—' }}</strong></div>
                  <div class="kv"><span>Registration</span><strong>{{ v.registrationNumber }}</strong></div>
                  <div class="kv"><span>Seats (locked for driver)</span><strong>{{ v.seatingCapacity }} seats</strong></div>
                </div>
                @if (canWrite()) {
                  <div class="seat-edit">
                    <input type="number" min="1" max="15" [(ngModel)]="seatDraft[v.id]" [placeholder]="v.seatingCapacity" class="inp-sm" />
                    <button type="button" class="btn-sm green" (click)="openSeatDialog(v)">Update seats</button>
                  </div>
                }
              </div>
            }
          }

          @if (activeTab() === 'trips') {
            @if (d.trips.length === 0) { <p class="muted">No declared trips.</p> }
            @for (t of d.trips; track t.id) {
              <div class="list-row">
                <div>
                  <strong>{{ t.sourceAddress }} → {{ t.destinationAddress }}</strong>
                  <div class="row-sub">{{ t.departureTime | date:'medium' }} · {{ t.distanceKm }} km · {{ t.totalSeats }} seats</div>
                </div>
                <span class="pill">{{ t.status }}</span>
              </div>
            }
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
                  <span class="pill">{{ r.status }}</span>
                  <a [routerLink]="['/app/admin/rides', r.id]" class="link-sm">View</a>
                </div>
              </div>
            }
          }

          @if (activeTab() === 'wallet') {
            <div class="wallet-head">
              <div>
                <span class="row-sub">Current balance</span>
                <h2>PKR {{ d.wallet.balance | number:'1.0-0' }}</h2>
              </div>
              @if (canWrite()) {
                <div class="wallet-adj">
                  <input type="number" [(ngModel)]="walletAdjustAmount" placeholder="Amount (+ / -)" class="inp-sm" />
                  <button type="button" class="btn-sm green" (click)="openWalletDialog()">Manual adjustment</button>
                </div>
              }
            </div>
            @if (d.wallet.transactions.length === 0) { <p class="muted">No wallet transactions.</p> }
            @for (tx of d.wallet.transactions; track tx.id) {
              <div class="list-row">
                <div>
                  <strong>{{ tx.type }} · PKR {{ tx.amount | number:'1.0-0' }}</strong>
                  <div class="row-sub">{{ tx.description || 'Ledger entry' }} · {{ tx.createdAt | date:'medium' }}</div>
                </div>
                <span class="row-sub">After: PKR {{ tx.balanceAfter | number:'1.0-0' }}</span>
              </div>
            }
          }

          @if (activeTab() === 'ratings') {
            @if (d.ratings.length === 0) { <p class="muted">No passenger ratings yet.</p> }
            @for (rt of d.ratings; track rt.id) {
              <div class="list-row">
                <div>
                  <strong>{{ rt.stars }} ★ — {{ rt.fromName }}</strong>
                  <div class="row-sub">{{ rt.comment || 'No comment' }}</div>
                </div>
                <span class="row-sub">{{ rt.createdAt | date:'mediumDate' }}</span>
              </div>
            }
          }

          @if (activeTab() === 'performance') {
            <div class="kv-grid">
              <div class="kv"><span>Completed rides</span><strong>{{ d.performance.completedRides }}</strong></div>
              <div class="kv"><span>Cancelled rides</span><strong>{{ d.performance.cancelledRides }}</strong></div>
              <div class="kv"><span>Acceptance rate</span><strong>{{ d.performance.acceptanceRate }}%</strong></div>
              <div class="kv"><span>Cancellation rate</span><strong>{{ d.performance.cancellationRate }}%</strong></div>
              <div class="kv"><span>Average rating</span><strong>{{ d.performance.averageRating | number:'1.1-1' }} ★</strong></div>
            </div>
          }

          @if (activeTab() === 'reports') {
            <h4>Reports</h4>
            @if (d.reports.length === 0) { <p class="muted">No reports filed.</p> }
            @for (rep of d.reports; track rep.id) {
              <div class="list-row">
                <div><strong>{{ rep.category }}</strong><div class="row-sub">{{ rep.description }}</div></div>
                <span class="pill">{{ rep.status }}</span>
              </div>
            }
            <h4 style="margin-top:16px">SOS alerts</h4>
            @if (d.sosAlerts.length === 0) { <p class="muted">No SOS alerts.</p> }
            @for (s of d.sosAlerts; track s.id) {
              <div class="list-row">
                <div><strong>SOS · {{ s.createdAt | date:'medium' }}</strong><div class="row-sub">{{ s.initialLatitude }}, {{ s.initialLongitude }}</div></div>
                <span class="pill">{{ s.status }}</span>
              </div>
            }
          }

          @if (activeTab() === 'activity') {
            @if (d.activity.length === 0) { <p class="muted">No sessions recorded.</p> }
            @for (a of d.activity; track a.id) {
              <div class="list-row">
                <div><strong>IP {{ a.createdByIp || 'Unknown' }}</strong><div class="row-sub">{{ a.createdAt | date:'medium' }}</div></div>
                <span class="pill">{{ a.isRevoked ? 'Revoked' : 'Active' }}</span>
              </div>
            }
          }

          @if (activeTab() === 'notes') {
            @if (canWrite()) {
              <div class="note-form">
                <textarea [(ngModel)]="newNote" rows="2" placeholder="Add internal note..." class="note-inp"></textarea>
                <button type="button" class="btn-sm green" (click)="addNote()">Add note</button>
              </div>
            }
            @if (d.notes.length === 0) { <p class="muted">No internal notes.</p> }
            @for (n of d.notes; track n.id) {
              <div class="list-row">
                <div><strong>{{ n.authorName }}</strong><div class="row-sub">{{ n.content }}</div></div>
                <span class="row-sub">{{ n.createdAt | date:'short' }}</span>
              </div>
            }
          }
        </div>
      }

      <!-- Document Viewer Modal (access-logged) -->
      @if (viewingDoc(); as doc) {
        <div class="scrim" (click)="viewingDoc.set(null)">
          <div class="doc-modal" (click)="$event.stopPropagation()">
            <div class="doc-head">
              <h3>{{ doc.documentType }} — {{ doc.fileName }}</h3>
              <button type="button" class="btn-sm ghost" (click)="viewingDoc.set(null)">Close</button>
            </div>
            <p class="row-sub">Access logged to audit trail · Status: {{ doc.status }} · Expiry: {{ doc.expiryDate || 'N/A' }}</p>
            <div class="doc-preview">
              @if (doc.storagePath) {
                <img [src]="doc.storagePath" alt="Document preview" class="doc-img" />
              } @else {
                <p class="muted">Document file reference: {{ doc.fileName }}</p>
              }
            </div>
          </div>
        </div>
      }

      <app-rs-reason-dialog
        [open]="reasonOpen()"
        [title]="reasonTitle()"
        [confirmLabel]="reasonConfirmLabel()"
        [danger]="reasonDanger()"
        (confirmed)="onReasonConfirm($event)"
        (cancelled)="reasonOpen.set(false)"
      ></app-rs-reason-dialog>
    </div>
  `,
  styles: [`
    .dd-page { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    .back-pill { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; background: #fff; border: 1px solid rgba(15,23,42,0.1); color: #0f172a; text-decoration: none; font-size: 0.85rem; font-weight: 600; width: fit-content; }
    .dd-hero { background: rgba(255,255,255,0.92); border: 1px solid rgba(15,23,42,0.08); border-radius: 20px; padding: 20px; }
    .dd-id { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
    .dd-avatar { width: 56px; height: 56px; border-radius: 16px; background: rgba(18,183,106,0.14); color: #067647; font-weight: 800; font-size: 1.2rem; display: grid; place-items: center; }
    .dd-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .dd-name-row h1 { margin: 0; font-size: 1.25rem; }
    .dd-sub { margin: 4px 0 8px; font-size: 0.85rem; color: #64748b; }
    .dd-kpis { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.82rem; color: #334155; }
    .pill { padding: 4px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; background: #f1f5f9; color: #334155; white-space: nowrap; }
    .pill.verified, .pill.approved, .pill.online { background: #ecfdf3; color: #067647; }
    .pill.pending { background: #fffaeb; color: #b54708; }
    .pill.rejected { background: #fef3f2; color: #b42318; }
    .dd-toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.86rem; }
    .dd-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
    .tab-pill { min-height: 38px; padding: 0 14px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.1); background: #fff; color: #475569; font-weight: 600; font-size: 0.82rem; cursor: pointer; white-space: nowrap; }
    .tab-pill.active { background: #12b76a; color: #fff; border-color: #12b76a; }
    .dd-panel { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 18px; }
    .kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
    .kv { display: flex; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 10px; background: #f8fafc; font-size: 0.84rem; }
    .kv span { color: #64748b; }
    .list-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid rgba(15,23,42,0.06); flex-wrap: wrap; }
    .row-sub { font-size: 0.8rem; color: #64748b; margin-top: 2px; }
    .row-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .btn-sm { min-height: 36px; padding: 0 12px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.8rem; cursor: pointer; white-space: nowrap; }
    .btn-sm.green { background: #12b76a; color: #fff; }
    .btn-sm.red { background: #dc2626; color: #fff; }
    .btn-sm.ghost { background: #f1f5f9; color: #0f172a; }
    .veh-card { background: #f8fafc; border-radius: 14px; padding: 14px; margin-bottom: 12px; }
    .seat-edit, .wallet-adj { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
    .wallet-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
    .wallet-head h2 { margin: 2px 0 0; }
    .inp-sm { width: 130px; min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(15,23,42,0.16); font-size: 0.85rem; }
    .note-form { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; margin-bottom: 14px; }
    .note-inp { width: 100%; box-sizing: border-box; padding: 10px; border-radius: 12px; border: 1px solid rgba(15,23,42,0.14); font-family: inherit; }
    .link-sm { color: #12b76a; font-weight: 600; font-size: 0.82rem; text-decoration: none; }
    .muted { color: #64748b; font-size: 0.86rem; }
    .dd-skel { height: 220px; border-radius: 18px; background: #e2e8f0; }
    .dd-error { padding: 14px; border-radius: 12px; background: #fef2f2; color: #991b1b; }
    .scrim { position: fixed; inset: 0; background: rgba(15,23,42,0.55); z-index: 1400; display: grid; place-items: center; padding: 12px; }
    .doc-modal { width: 540px; max-width: calc(100vw - 24px); box-sizing: border-box; background: #fff; border-radius: 18px; padding: 18px; }
    .doc-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .doc-preview { margin-top: 12px; min-height: 160px; background: #f8fafc; border-radius: 12px; display: grid; place-items: center; overflow: hidden; padding: 12px; }
    .doc-img { max-width: 100%; max-height: 360px; border-radius: 8px; }
  `]
})
export class AdminDriverDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = `${environment.apiUrl}/admin`;

  driverId = '';
  loading = signal(true);
  error = signal<string | null>(null);
  detail = signal<any>(null);
  activeTab = signal('profile');
  actionMsg = signal('');
  viewingDoc = signal<any>(null);

  seatDraft: Record<string, number> = {};
  walletAdjustAmount: number | null = null;
  newNote = '';

  reasonOpen = signal(false);
  reasonTitle = signal('');
  reasonConfirmLabel = signal('Confirm');
  reasonDanger = signal(true);
  private reasonAction: (() => (r: ReasonDialogResult) => void) | null = null;
  private pendingReasonHandler: ((r: ReasonDialogResult) => void) | null = null;

  tabs = [
    { key: 'profile', label: 'Profile' },
    { key: 'documents', label: 'Documents' },
    { key: 'vehicle', label: 'Vehicle' },
    { key: 'trips', label: 'Trips and routes' },
    { key: 'rides', label: 'Rides' },
    { key: 'wallet', label: 'Wallet' },
    { key: 'ratings', label: 'Ratings' },
    { key: 'performance', label: 'Performance' },
    { key: 'reports', label: 'Reports and SOS' },
    { key: 'activity', label: 'Activity' },
    { key: 'notes', label: 'Internal notes' }
  ];

  canWrite = computed(() => (this.auth.currentUser() as any)?.adminLevel !== 'SupportAgent');

  ngOnInit(): void {
    this.driverId = this.route.snapshot.paramMap.get('id') || '';
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.http.get<any>(`${this.api}/drivers/${this.driverId}`).subscribe({
      next: (res) => { this.detail.set(res?.data || null); this.loading.set(false); },
      error: (err) => { this.error.set(err?.error?.message || 'Failed to load driver.'); this.loading.set(false); }
    });
  }

  initials(name: string): string {
    return (name || 'D').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  }

  viewDoc(doc: any): void {
    this.viewingDoc.set(doc);
    this.http.post(`${this.api}/drivers/${this.driverId}/documents/${doc.id}/access-log`, {}).subscribe({ error: () => {} });
  }

  approveDoc(doc: any): void {
    this.http.post<any>(`${this.api}/drivers/${this.driverId}/documents/${doc.id}/review`, { decision: 'Approved' }).subscribe({
      next: () => { this.showMsg('Document approved.'); this.load(); },
      error: (e) => this.error.set(e?.error?.message || 'Failed to approve document.')
    });
  }

  openRejectDoc(doc: any): void {
    this.reasonTitle.set(`Reject ${doc.documentType}`);
    this.reasonConfirmLabel.set('Reject document');
    this.reasonDanger.set(true);
    this.pendingReasonHandler = (res) => {
      this.http.post<any>(`${this.api}/drivers/${this.driverId}/documents/${doc.id}/review`, {
        decision: 'Rejected', reason: res.reason
      }).subscribe({
        next: () => { this.showMsg('Document rejected.'); this.load(); },
        error: (e) => this.error.set(e?.error?.message || 'Failed to reject document.')
      });
    };
    this.reasonOpen.set(true);
  }

  openSeatDialog(v: any): void {
    const seats = Number(this.seatDraft[v.id] || v.seatingCapacity);
    this.reasonTitle.set(`Update vehicle seats to ${seats}`);
    this.reasonConfirmLabel.set('Update seats');
    this.reasonDanger.set(false);
    this.pendingReasonHandler = (res) => {
      this.http.put<any>(`${this.api}/vehicles/${v.id}/seats`, { seats, reason: res.reason }).subscribe({
        next: () => { this.showMsg('Seats updated.'); this.load(); },
        error: (e) => this.error.set(e?.error?.message || 'Failed to update seats.')
      });
    };
    this.reasonOpen.set(true);
  }

  openWalletDialog(): void {
    if (!this.walletAdjustAmount) return;
    const amt = Number(this.walletAdjustAmount);
    this.reasonTitle.set(`Adjust driver wallet by PKR ${amt}`);
    this.reasonConfirmLabel.set('Apply adjustment');
    this.reasonDanger.set(amt < 0);
    this.pendingReasonHandler = (res) => {
      this.http.post<any>(`${this.api}/wallet/drivers/${this.detail().profile.userId}/adjust`, {
        amount: amt, reason: res.reason
      }).subscribe({
        next: () => { this.walletAdjustAmount = null; this.showMsg('Wallet adjusted.'); this.load(); },
        error: (e) => this.error.set(e?.error?.message || 'Failed to adjust wallet.')
      });
    };
    this.reasonOpen.set(true);
  }

  onReasonConfirm(res: ReasonDialogResult): void {
    this.reasonOpen.set(false);
    this.pendingReasonHandler?.(res);
  }

  addNote(): void {
    if (!this.newNote.trim()) return;
    this.http.post<any>(`${this.api}/drivers/${this.detail().profile.userId}/notes`, { content: this.newNote }).subscribe({
      next: () => { this.newNote = ''; this.showMsg('Note added.'); this.load(); },
      error: (e) => this.error.set(e?.error?.message || 'Failed to add note.')
    });
  }

  private showMsg(msg: string): void {
    this.actionMsg.set(msg);
    setTimeout(() => this.actionMsg.set(''), 4000);
  }
}
