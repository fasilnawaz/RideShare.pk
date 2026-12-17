import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { RsReasonDialogComponent, ReasonDialogResult } from '../../shared/components/rs-reason-dialog.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-applications',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent, RsDropdownComponent, RsReasonDialogComponent],
  template: `
    <div class="app-page">
      <div class="app-head">
        <div>
          <h1>Driver applications</h1>
          <p class="sub">Review driver applications and documents.</p>
        </div>
      </div>

      <div class="filter-bar">
        <div class="search-box">
          <app-rs-icon name="search" [size]="16" color="#64748b"></app-rs-icon>
          <input type="text" [(ngModel)]="q" (ngModelChange)="load()" placeholder="Search applicant name, phone, email..." />
        </div>
        <div class="dd-box">
          <app-rs-dropdown [options]="statusOptions" [value]="status" (valueChange)="status = $event; load()" placeholder="Status"></app-rs-dropdown>
        </div>
      </div>

      @if (msg()) { <div class="toast">{{ msg() }}</div> }

      @if (loading()) {
        <div class="skel"></div>
      } @else if (items().length === 0) {
        <div class="empty">
          <app-rs-icon name="file-text" [size]="32" color="#94a3b8"></app-rs-icon>
          <h3>No applications in this queue</h3>
          <p>All applications have been reviewed.</p>
        </div>
      } @else {
        <div class="cards">
          @for (a of items(); track a.driverId) {
            <div class="card">
              <div class="card-top">
                <div>
                  <div class="name-row">
                    <strong>{{ a.fullName }}</strong>
                    <span class="pill" [class]="a.status.toLowerCase()">{{ a.status }}</span>
                    <span class="wait-pill">Waiting {{ a.waitingHours }}h</span>
                  </div>
                  <div class="meta">{{ a.phoneNumber || 'No phone' }} · {{ a.city }}</div>
                </div>
                <a [routerLink]="['/app/admin/drivers', a.driverId]" class="link-sm">Full profile</a>
              </div>

              <div class="info-grid">
                <div class="info-item"><span>License</span><strong>{{ a.licenseNumber || 'Not provided' }}</strong></div>
                <div class="info-item"><span>Vehicle</span><strong>{{ a.vehicle ? (a.vehicle.type + ' · ' + a.vehicle.make + ' ' + a.vehicle.model + ' (' + a.vehicle.registrationNumber + ')') : 'None' }}</strong></div>
                <div class="info-item"><span>Documents</span><strong>{{ a.documents.length }} uploaded</strong></div>
              </div>

              @if (a.documents.length > 0) {
                <div class="doc-chips">
                  @for (d of a.documents; track d.id) {
                    <button type="button" class="doc-chip-btn" (click)="openDocPreview(d)">
                      <app-rs-icon name="eye" [size]="14" color="#0284c7"></app-rs-icon>
                      <span>{{ d.documentType }} ({{ d.status }})</span>
                    </button>
                  }
                </div>
              }

              <div class="card-actions">
                <button type="button" class="btn green" (click)="approve(a)">Approve</button>
                <button type="button" class="btn amber" (click)="openDecision(a, 'RequestChanges')">Request changes</button>
                <button type="button" class="btn red" (click)="openDecision(a, 'Reject')">Reject</button>
              </div>
            </div>
          }
        </div>
      }

      <app-rs-reason-dialog
        [open]="dialogOpen()"
        [title]="dialogTitle()"
        [confirmLabel]="dialogConfirm()"
        [danger]="pendingDecision() === 'Reject'"
        [reasonPlaceholder]="pendingDecision() === 'RequestChanges' ? 'Message to applicant explaining required changes...' : 'Reason for rejection...'"
        (confirmed)="onConfirmDecision($event)"
        (cancelled)="dialogOpen.set(false)" />

      @if (previewDoc()) {
        <div class="doc-modal-scrim" (click)="closeDocPreview()">
          <div class="rs-modal-dialog doc-modal-card" (click)="$event.stopPropagation()">
            <div class="doc-modal-head">
              <strong>{{ previewDoc()!.documentType }} — {{ previewDoc()!.fileName }}</strong>
              <button type="button" class="btn-close-doc" (click)="closeDocPreview()">✕</button>
            </div>
            @if (previewLoading()) {
              <p class="sub" style="padding:1.5rem 0;text-align:center;">Loading document image...</p>
            } @else if (previewUrl()) {
              <img [src]="previewUrl()" [alt]="previewDoc()!.documentType" class="doc-preview-img" />
            } @else {
              <p class="sub" style="padding:1.5rem 0;text-align:center;color:#dc2626;">Could not load document image.</p>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .app-page { display: flex; flex-direction: column; gap: 16px; max-width: 1200px; margin: 0 auto; width: 100%; box-sizing: border-box; }
    .app-head h1 { margin: 0; font-size: 1.35rem; color: #0f172a; }
    .sub { margin: 4px 0 0; font-size: 0.875rem; color: #64748b; }
    .filter-bar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .search-box { flex: 1; min-width: 220px; display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid rgba(15,23,42,0.12); border-radius: 999px; padding: 0 14px; min-height: 40px; }
    .search-box input { border: none; outline: none; width: 100%; font-size: 0.875rem; background: transparent; }
    .dd-box { width: 180px; }
    .toast { padding: 10px 14px; border-radius: 12px; background: #ecfdf3; color: #067647; font-weight: 600; font-size: 0.85rem; }
    .skel { height: 180px; border-radius: 16px; background: #e2e8f0; }
    .empty { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 40px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .empty h3 { margin: 6px 0 0; } .empty p { margin: 0; color: #64748b; font-size: 0.86rem; }
    .cards { display: flex; flex-direction: column; gap: 12px; }
    .card { background: rgba(255,255,255,0.94); border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
    .name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .meta { font-size: 0.82rem; color: #64748b; margin-top: 2px; }
    .pill { padding: 3px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; background: #f1f5f9; white-space: nowrap; }
    .pill.pending { background: #fffaeb; color: #b54708; }
    .pill.verified { background: #ecfdf3; color: #067647; }
    .pill.rejected { background: #fef3f2; color: #b42318; }
    .wait-pill { padding: 3px 8px; border-radius: 999px; font-size: 0.72rem; background: #f1f5f9; color: #475569; white-space: nowrap; }
    .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
    .info-item { background: #f8fafc; border-radius: 10px; padding: 8px 12px; font-size: 0.82rem; display: flex; flex-direction: column; gap: 2px; }
    .info-item span { color: #64748b; font-size: 0.75rem; }
    .doc-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .doc-chip { padding: 4px 10px; border-radius: 999px; background: #ecfdf3; color: #067647; font-size: 0.76rem; font-weight: 600; }
    .doc-chip-btn {
      min-height: 44px; padding: 0 12px; border-radius: 999px;
      border: 1px solid #bae6fd; background: #f0f9ff; color: #0369a1;
      font-size: 0.78rem; font-weight: 600; cursor: pointer;
      display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    }
    .doc-chip-btn:hover { background: #e0f2fe; }
    .doc-modal-scrim {
      position: fixed; inset: 0; z-index: 200; background: rgba(15, 23, 42, 0.55);
      display: flex; align-items: center; justify-content: center; padding: 12px;
    }
    .doc-modal-card {
      background: #fff; border-radius: 18px; padding: 16px;
      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
    }
    .doc-modal-head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px;
    }
    .btn-close-doc {
      min-height: 44px; min-width: 44px; border-radius: 999px; border: 1px solid #e2e8f0;
      background: #f8fafc; cursor: pointer; font-weight: 700;
    }
    .doc-preview-img {
      width: 100%; max-height: 65dvh; object-fit: contain; border-radius: 12px; border: 1px solid #e2e8f0;
    }
    .btn-close-doc-end { display: none; }
    .card-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn { min-height: 40px; padding: 0 16px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.84rem; cursor: pointer; white-space: nowrap; }
    .btn.green { background: #12b76a; color: #fff; }
    .btn.amber { background: #f59e0b; color: #fff; }
    .btn.red { background: #dc2626; color: #fff; }
    .link-sm { color: #12b76a; font-weight: 600; font-size: 0.84rem; text-decoration: none; white-space: nowrap; }
  `]
})
export class AdminApplicationsComponent implements OnInit {
  private http = inject(HttpClient);
  private api = `${environment.apiUrl}/admin/applications`;

  q = '';
  status = 'Pending';
  loading = signal(true);
  items = signal<any[]>([]);
  msg = signal('');

  dialogOpen = signal(false);
  dialogTitle = signal('');
  dialogConfirm = signal('');
  pendingDecision = signal<'Reject' | 'RequestChanges'>('Reject');
  private selectedApplicant: any = null;

  previewDoc = signal<any>(null);
  previewUrl = signal<string>('');
  previewLoading = signal(false);

  statusOptions: RsDropdownOption[] = [
    { value: 'Pending', label: 'Pending' },
    { value: 'Verified', label: 'Approved' },
    { value: 'Rejected', label: 'Rejected' },
    { value: 'All', label: 'All' }
  ];

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    let url = `${this.api}?status=${encodeURIComponent(this.status)}`;
    if (this.q.trim()) url += `&q=${encodeURIComponent(this.q.trim())}`;
    this.http.get<any>(url).subscribe({
      next: (res) => { this.items.set(res?.data?.items || []); this.loading.set(false); },
      error: () => { this.loading.set(false); }
    });
  }

  approve(a: any): void {
    this.http.post<any>(`${this.api}/${a.driverId}/decision`, { action: 'Approve' }).subscribe({
      next: () => { this.showMsg(`${a.fullName} approved and notified.`); this.load(); }
    });
  }

  openDecision(a: any, type: 'Reject' | 'RequestChanges'): void {
    this.selectedApplicant = a;
    this.pendingDecision.set(type);
    this.dialogTitle.set(type === 'Reject' ? `Reject ${a.fullName}` : `Request changes from ${a.fullName}`);
    this.dialogConfirm.set(type === 'Reject' ? 'Reject' : 'Send request');
    this.dialogOpen.set(true);
  }

  onConfirmDecision(res: ReasonDialogResult): void {
    this.dialogOpen.set(false);
    if (!this.selectedApplicant) return;
    this.http.post<any>(`${this.api}/${this.selectedApplicant.driverId}/decision`, {
      action: this.pendingDecision(),
      reason: res.reason
    }).subscribe({
      next: () => { this.showMsg('Decision saved and driver notified.'); this.load(); }
    });
  }

  private showMsg(m: string): void {
    this.msg.set(m);
    setTimeout(() => this.msg.set(''), 4000);
  }

  openDocPreview(doc: any): void {
    this.closeDocPreview();
    this.previewDoc.set(doc);
    this.previewLoading.set(true);
    this.http.get(`${environment.apiUrl}/admin/drivers/documents/${doc.id}/file`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.previewUrl.set(URL.createObjectURL(blob));
        this.previewLoading.set(false);
      },
      error: () => {
        this.previewLoading.set(false);
      }
    });
  }

  closeDocPreview(): void {
    const u = this.previewUrl();
    if (u) URL.revokeObjectURL(u);
    this.previewUrl.set('');
    this.previewDoc.set(null);
    this.previewLoading.set(false);
  }
}
