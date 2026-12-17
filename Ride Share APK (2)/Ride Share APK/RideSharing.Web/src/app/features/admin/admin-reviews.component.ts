import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { RsDropdownComponent, RsDropdownOption } from '../../shared/components/rs-dropdown.component';
import { RsReasonDialogComponent, ReasonDialogResult } from '../../shared/components/rs-reason-dialog.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-reviews',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, RsDropdownComponent, RsReasonDialogComponent],
  template: `
    <div class="pg">
      <div class="head">
        <div>
          <h1>Reviews and ratings</h1>
          <p class="sub">Hide abusive comments or remove invalid ratings.</p>
        </div>
      </div>

      <div class="bar">
        <div class="search">
          <app-rs-icon name="search" [size]="16" color="#64748b"></app-rs-icon>
          <input type="text" [(ngModel)]="q" (ngModelChange)="load()" placeholder="Search reviewer, driver, or comment..." />
        </div>
        <div class="dd">
          <app-rs-dropdown [options]="starOptions" [value]="stars" (valueChange)="stars = $event; load()" placeholder="Stars"></app-rs-dropdown>
        </div>
      </div>

      @if (msg()) { <div class="toast">{{ msg() }}</div> }

      @if (loading()) {
        <div class="skel"></div>
      } @else if (items().length === 0) {
        <div class="empty">
          <app-rs-icon name="star" [size]="30" color="#94a3b8"></app-rs-icon>
          <h3>No ratings found</h3>
          <p>Ratings submitted after completed rides will appear here.</p>
        </div>
      } @else {
        <div class="list">
          @for (r of items(); track r.id) {
            <div class="card" [class.invalid]="r.isInvalid">
              <div class="top">
                <div class="stars">{{ r.stars }} ★</div>
                <div class="meta">
                  <strong>{{ r.fromName }}</strong> → <strong>{{ r.toName }}</strong>
                  <span> · {{ r.createdAt | date:'mediumDate' }}</span>
                </div>
                @if (r.isInvalid) { <span class="pill red">Invalidated</span> }
                @if (r.isCommentHidden) { <span class="pill amber">Comment hidden</span> }
              </div>
              <p class="comment">{{ r.isCommentHidden ? '[Comment hidden by admin]' : (r.comment || 'No written review.') }}</p>
              @if (r.invalidReason) { <div class="reason">Invalidation reason: {{ r.invalidReason }}</div> }
              @if (canWrite() && !r.isInvalid) {
                <div class="acts">
                  @if (!r.isCommentHidden && r.comment) {
                    <button type="button" class="btn ghost" (click)="openAction(r, 'hide')">Hide comment</button>
                  }
                  <button type="button" class="btn red" (click)="openAction(r, 'invalidate')">Mark invalid</button>
                </div>
              }
            </div>
          }
        </div>
      }

      <app-rs-reason-dialog
        [open]="dialogOpen()"
        [title]="actionType() === 'hide' ? 'Hide abusive comment' : 'Mark rating invalid'"
        [confirmLabel]="actionType() === 'hide' ? 'Hide comment' : 'Invalidate rating'"
        [danger]="true"
        (confirmed)="onConfirm($event)"
        (cancelled)="dialogOpen.set(false)"
      ></app-rs-reason-dialog>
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
    .skel { height: 180px; border-radius: 16px; background: #e2e8f0; }
    .empty { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 18px; padding: 40px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .list { display: flex; flex-direction: column; gap: 12px; }
    .card { background: #fff; border: 1px solid rgba(15,23,42,0.08); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
    .card.invalid { opacity: 0.72; border-color: rgba(220,38,38,0.2); }
    .top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .stars { padding: 4px 10px; border-radius: 999px; background: #fffaeb; color: #b54708; font-weight: 700; font-size: 0.8rem; white-space: nowrap; }
    .meta { font-size: 0.85rem; color: #334155; }
    .comment { margin: 0; font-size: 0.88rem; color: #0f172a; }
    .reason { font-size: 0.8rem; color: #b42318; }
    .pill { padding: 3px 10px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
    .pill.red { background: #fef3f2; color: #b42318; }
    .pill.amber { background: #fffaeb; color: #b54708; }
    .acts { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn { min-height: 38px; padding: 0 14px; border-radius: 999px; border: none; font-weight: 600; font-size: 0.82rem; cursor: pointer; white-space: nowrap; }
    .btn.ghost { background: #f1f5f9; color: #0f172a; }
    .btn.red { background: #dc2626; color: #fff; }
  `]
})
export class AdminReviewsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin/reviews`;

  q = '';
  stars = '';
  loading = signal(true);
  items = signal<any[]>([]);
  msg = signal('');
  dialogOpen = signal(false);
  actionType = signal<'hide' | 'invalidate'>('hide');
  private selected: any = null;

  starOptions: RsDropdownOption[] = [
    { value: '', label: 'All ratings' },
    { value: '5', label: '5 stars' },
    { value: '4', label: '4 stars' },
    { value: '3', label: '3 stars' },
    { value: '2', label: '2 stars' },
    { value: '1', label: '1 star' }
  ];

  canWrite = computed(() => (this.auth.currentUser() as any)?.adminLevel !== 'SupportAgent');

  ngOnInit(): void {
    this.load();
    this.signalR.connect().catch(() => {});
    this.subs.push(
      this.signalR.rideRated$.subscribe(() => this.load())
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
  }

  load(): void {
    this.loading.set(true);
    let url = `${this.api}?page=1&pageSize=30`;
    if (this.q.trim()) url += `&q=${encodeURIComponent(this.q.trim())}`;
    if (this.stars) url += `&stars=${this.stars}`;
    this.http.get<any>(url).subscribe({
      next: (r) => { this.items.set(r?.data?.items || []); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  openAction(r: any, type: 'hide' | 'invalidate'): void {
    this.selected = r;
    this.actionType.set(type);
    this.dialogOpen.set(true);
  }

  onConfirm(res: ReasonDialogResult): void {
    this.dialogOpen.set(false);
    if (!this.selected) return;
    const ep = this.actionType() === 'hide' ? 'hide-comment' : 'invalidate';
    this.http.post<any>(`${this.api}/${this.selected.id}/${ep}`, { reason: res.reason }).subscribe({
      next: (r) => { this.msg.set(r?.message || 'Updated.'); setTimeout(() => this.msg.set(''), 4000); this.load(); }
    });
  }
}
