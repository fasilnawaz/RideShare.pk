import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export interface EmergencyContactItem {
  id: string;
  userId?: string;
  name: string;
  phoneNumber: string;
  phone?: string;
  relationship?: string;
  email?: string;
  isPrimary?: boolean;
}

@Component({
  selector: 'app-safety-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="rs-page">
      <!-- TOAST NOTIFICATIONS -->
      @if (toast()) {
        <div class="toast" [class.success]="toast()!.type === 'success'" [class.error]="toast()!.type === 'error'">
          <span>{{ toast()!.message }}</span>
          <button type="button" class="toast-close" (click)="toast.set(null)">×</button>
        </div>
      }

      <section class="sos-banner">
        <div>
          <div class="chips">
            <button type="button" class="chip red chip-btn" (click)="triggerSos()" [disabled]="sosBusy()" title="Trigger Emergency SOS">Emergency SOS</button>
            <button type="button" class="chip gold chip-btn" (click)="callRescue1122()" [disabled]="sosBusy()" title="Call Rescue 1122 &amp; log emergency alert">Rescue 1122 Integration</button>
          </div>
          <h1>Emergency SOS Guardrails</h1>
          <p>
            During an active ride, tap SOS. The system stores ride ID, timestamp, and live GPS,
            and notifies registered contacts and safety response channels.
          </p>
        </div>
        <button type="button" class="btn sos" (click)="triggerSos()" [disabled]="sosBusy()">
          @if (sosBusy()) {
            <span class="spinner-sm"></span> Alerting...
          } @else {
            🛡 Send SOS
          }
        </button>
      </section>
      @if (sosMsg()) { <p class="ok">{{ sosMsg() }}</p> }
      @if (sosErr()) { <p class="err">{{ sosErr() }}</p> }

      <!-- RIDE MATCHING PREFERENCES -->
      <section class="card">
        <div class="pref-head">
          <div>
            <h2>Ride Preferences</h2>
            <p class="muted">Choose who you'd like to ride with.</p>
          </div>
          <div class="meta">Gender: {{ genderLabel() }}</div>
        </div>

        <label class="check">
          <input type="checkbox" [(ngModel)]="womenOnly" [disabled]="!canWomenOnly()" />
          <span>
            <strong>Women-only ride matching</strong>
            <small>Only female accounts can enable this.@if (!canWomenOnly()) { (Only available for female riders) }</small>
          </span>
        </label>

        <div class="pref-actions">
          <button
            type="button"
            class="btn primary"
            (click)="savePref()"
            [disabled]="prefBusy() || !canWomenOnly()"
            [class.saved]="prefSaved()">
            @if (prefBusy()) {
              <span class="spinner-sm"></span> Saving...
            } @else if (prefSaved()) {
              ✓ Saved!
            } @else {
              Save
            }
          </button>
        </div>

        @if (!canWomenOnly()) {
          <p class="muted info-hint">Only female accounts can turn this on.</p>
        }
      </section>

      <!-- EMERGENCY CONTACTS -->
      <section class="card">
        <h2>Emergency Contacts</h2>
        <p class="muted">People we'll alert if you ever tap SOS.</p>

        <!-- CONTACT LIST -->
        <div class="contacts-grid">
          @for (c of contacts(); track c.id || c.phoneNumber) {
            <article class="contact-card">
              <div class="avatar-circle">
                {{ getInitials(c.name) }}
              </div>
              <div class="contact-info">
                <div class="name-row">
                  <strong>{{ c.name }}</strong>
                  @if (c.isPrimary) {
                    <span class="chip gold">Primary</span>
                  }
                </div>
                <div class="rel-tag">{{ c.relationship || 'Contact' }}</div>
                <div class="phone-num">📞 {{ c.phoneNumber || c.phone }}</div>
                @if (c.email) {
                  <div class="email-row">✉ {{ c.email }}</div>
                }
              </div>
              <button type="button" class="delete-btn" (click)="removeContact(c)" title="Delete contact">×</button>
            </article>
          } @empty {
            <div class="empty-state">
              <div class="empty-icon">🛡</div>
              <h3>No emergency contacts yet</h3>
              <p>Add family or campus security contacts below for safety alerts.</p>
            </div>
          }
        </div>

        <hr class="divider" />

        <!-- ADD CONTACT FORM -->
        <h3>Add Emergency Contact</h3>
        <form (ngSubmit)="addContact()" class="contact-form">
          <div class="form-grid">
            <label class="lbl">
              Name <span class="req">*</span>
              <input
                class="inp"
                [(ngModel)]="newName"
                name="name"
                placeholder="e.g. Tariq Khan"
                required
                minlength="2" />
            </label>

            <label class="lbl">
              Phone (03XXXXXXXXX) <span class="req">*</span>
              <input
                class="inp"
                [(ngModel)]="newPhone"
                name="phone"
                placeholder="03001234567"
                maxlength="11"
                required />
            </label>

            <label class="lbl">
              Relationship
              <select class="inp select-inp" [(ngModel)]="newRel" name="rel">
                <option value="Family">Family</option>
                <option value="Friend">Friend</option>
                <option value="Colleague">Colleague</option>
                <option value="Campus Security">Campus Security</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label class="lbl">
              Email (Optional)
              <input
                type="email"
                class="inp"
                [(ngModel)]="newEmail"
                name="email"
                placeholder="contact@example.com" />
            </label>
          </div>

          <label class="check compact">
            <input type="checkbox" [(ngModel)]="newPrimary" name="primary" />
            <span>Set as primary emergency contact</span>
          </label>

          @if (contactErr()) {
            <p class="err-inline">{{ contactErr() }}</p>
          }

          <div class="form-actions">
            <button
              type="submit"
              class="btn primary add-btn"
              [disabled]="contactBusy()">
              @if (contactBusy()) {
                <span class="spinner-sm"></span> Adding...
              } @else {
                + Add Contact
              }
            </button>
          </div>
        </form>
      </section>

      <p class="hint">You can also tap SOS anytime from the top bar.</p>
    </div>
  `,
  styles: [`
    .rs-page {
      max-width: 960px;
      margin: 0 auto;
      padding-bottom: 2rem;
    }

    /* TOAST */
    .toast {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 18px;
      border-radius: 999px;
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 1rem;
      animation: fadeIn 0.25s ease;
      box-shadow: 0 4px 14px rgba(0,0,0,0.08);
    }
    .toast.success {
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #a7f3d0;
    }
    .toast.error {
      background: #fef2f2;
      color: #991b1b;
      border: 1px solid #fecaca;
    }
    .toast-close {
      background: transparent;
      border: none;
      font-size: 18px;
      cursor: pointer;
      color: inherit;
      padding: 0 4px;
      margin-left: 10px;
    }

    /* BANNER */
    .sos-banner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      background: linear-gradient(135deg, #ef4444, #dc2626);
      color: #fff;
      border-radius: 20px;
      padding: 1.25rem 1.35rem;
      margin-bottom: 1rem;
      box-shadow: 0 12px 32px rgba(220, 38, 38, 0.3);
    }
    .sos-banner h1 {
      margin: 0.4rem 0 0.35rem;
      font-size: clamp(1.15rem, 3vw, 1.5rem);
      font-weight: 800;
    }
    .sos-banner p {
      margin: 0;
      opacity: 0.95;
      font-size: 0.9rem;
      max-width: 36rem;
      line-height: 1.45;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .chip {
      font-size: 0.72rem;
      font-weight: 800;
      padding: 0.3rem 0.7rem;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.25);
    }
    .chip.gold {
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #fde68a;
    }
    .chip-btn {
      border: none;
      color: inherit;
      cursor: pointer;
      font-family: inherit;
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .chip-btn:hover:not(:disabled) {
      transform: translateY(-1px);
      filter: brightness(0.95);
    }
    .chip-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .btn.sos {
      min-height: 48px;
      padding: 0 1.25rem;
      border-radius: 999px;
      border: 2px solid rgba(255, 255, 255, 0.4);
      cursor: pointer;
      background: rgba(255, 255, 255, 0.2);
      color: #fff;
      font-weight: 800;
      font-size: 0.85rem;
      backdrop-filter: blur(8px);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      transition: background 0.2s;
    }
    .btn.sos:hover {
      background: rgba(255, 255, 255, 0.35);
    }
    .btn.sos:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    /* CARD */
    .card {
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(229, 231, 235, 0.8);
      border-radius: 20px;
      padding: 1.25rem 1.35rem;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.04);
      margin-bottom: 1.25rem;
    }
    .pref-head {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .pref-head h2, .card h2 {
      margin: 0 0 0.25rem;
      font-size: 1.2rem;
      font-weight: 700;
      color: #111827;
    }
    .card h3 {
      margin: 1.25rem 0 0.75rem;
      font-size: 1.05rem;
      font-weight: 700;
      color: #1f2937;
    }
    .meta {
      font-size: 0.82rem;
      font-weight: 600;
      padding: 4px 10px;
      background: #f3f4f6;
      border-radius: 999px;
      color: #4b5563;
      align-self: flex-start;
    }
    .check {
      display: flex;
      gap: 0.75rem;
      align-items: flex-start;
      padding: 0.9rem;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      margin-bottom: 0.75rem;
      background: #fafafa;
      cursor: pointer;
    }
    .check input[type="checkbox"] {
      width: 18px;
      height: 18px;
      margin-top: 2px;
      accent-color: #12b76a;
    }
    .check strong {
      display: block;
      color: #111827;
      font-size: 0.95rem;
    }
    .check small {
      display: block;
      color: #6b7280;
      font-size: 0.82rem;
      margin-top: 0.2rem;
    }
    .check.compact {
      background: transparent;
      border: none;
      padding: 0.4rem 0;
      margin-top: 0.25rem;
    }

    .btn.primary {
      min-height: 44px;
      padding: 0 1.5rem;
      border-radius: 999px;
      border: none;
      cursor: pointer;
      background: #12b76a;
      color: #fff;
      font-weight: 700;
      font-size: 0.9rem;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.3);
      transition: all 0.2s;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn.primary:hover:not(:disabled) {
      background: #0ea35d;
      transform: translateY(-1px);
    }
    .btn.primary:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .btn.primary.saved {
      background: #059669;
    }

    /* CONTACT LIST */
    .contacts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 0.75rem;
      margin: 1rem 0;
    }
    .contact-card {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      padding: 0.9rem;
      background: #fff;
      box-shadow: 0 2px 8px rgba(0,0,0,0.02);
      position: relative;
    }
    .avatar-circle {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      background: #12b76a;
      color: #fff;
      font-weight: 700;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .contact-info {
      flex: 1;
      min-width: 0;
    }
    .name-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 2px;
    }
    .name-row strong {
      font-size: 0.92rem;
      color: #111827;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rel-tag {
      font-size: 0.75rem;
      color: #6b7280;
      font-weight: 500;
    }
    .phone-num {
      font-size: 0.82rem;
      color: #374151;
      font-weight: 600;
      margin-top: 3px;
    }
    .email-row {
      font-size: 0.75rem;
      color: #9ca3af;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .delete-btn {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #dc2626;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.2s;
    }
    .delete-btn:hover {
      background: #fee2e2;
      color: #b91c1c;
    }

    .empty-state {
      grid-column: 1 / -1;
      text-align: center;
      padding: 2rem 1rem;
      border: 2px dashed #e5e7eb;
      border-radius: 16px;
      color: #6b7280;
    }
    .empty-icon {
      font-size: 2.2rem;
      margin-bottom: 0.4rem;
    }
    .empty-state h3 {
      margin: 0 0 0.25rem;
      color: #374151;
    }
    .empty-state p {
      margin: 0;
      font-size: 0.88rem;
    }

    .divider {
      border: none;
      border-top: 1px solid #f3f4f6;
      margin: 1.5rem 0 1rem;
    }

    /* FORM */
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.85rem;
    }
    @media(max-width: 650px) {
      .form-grid {
        grid-template-columns: 1fr;
      }
    }
    .lbl {
      display: block;
      font-size: 0.8rem;
      font-weight: 700;
      color: #4b5563;
    }
    .req {
      color: #ef4444;
    }
    .inp {
      display: block;
      width: 100%;
      margin-top: 0.35rem;
      min-height: 44px;
      padding: 0.55rem 0.85rem;
      border-radius: 12px;
      border: 1.5px solid #e5e7eb;
      background: #fff;
      font-size: 0.9rem;
      outline: none;
      transition: border-color 0.2s;
      box-sizing: border-box;
    }
    .inp:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }
    .select-inp {
      cursor: pointer;
    }
    .err-inline {
      color: #dc2626;
      font-size: 0.82rem;
      font-weight: 600;
      margin: 0.5rem 0 0;
    }
    .form-actions {
      margin-top: 0.85rem;
    }
    .add-btn {
      min-width: 160px;
    }

    .spinner-sm {
      display: inline-block;
      width: 14px;
      height: 14px;
      border: 2px solid rgba(255,255,255,0.4);
      border-radius: 50%;
      border-top-color: #fff;
      animation: spin 0.6s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .muted { color: #6b7280; font-size: 0.88rem; }
    .hint { color: #9ca3af; font-size: 0.85rem; margin-top: 1rem; }
    .info-hint { margin-top: 0.5rem; }
    .err { color: #dc2626; }
    .ok { color: #12b76a; font-weight: 600; }
  `]
})
export class SafetyPageComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  rideId: string | null = null;
  contacts = signal<EmergencyContactItem[]>([]);
  womenOnly = false;
  gender = '';

  // Form fields
  newName = '';
  newPhone = '';
  newRel = 'Family';
  newEmail = '';
  newPrimary = false;

  // States
  sosBusy = signal(false);
  prefBusy = signal(false);
  prefSaved = signal(false);
  contactBusy = signal(false);

  sosMsg = signal('');
  sosErr = signal('');
  contactErr = signal('');

  // Toast
  toast = signal<{ message: string; type: 'success' | 'error' } | null>(null);

  ngOnInit(): void {
    this.rideId = this.route.snapshot.queryParams['rideId'] ?? null;
    this.loadContacts();
    this.loadSettings();

    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.gender = d?.gender ?? '';
        if (d?.womenOnlyPreference != null || d?.womenOnly != null) {
          this.womenOnly = !!(d?.womenOnlyPreference || d?.womenOnly);
        }
      },
      error: () => {}
    });
  }

  showToast(message: string, type: 'success' | 'error' = 'success'): void {
    this.toast.set({ message, type });
    setTimeout(() => {
      if (this.toast()?.message === message) {
        this.toast.set(null);
      }
    }, 4000);
  }

  loadSettings(): void {
    this.http.get<any>(`${this.api}/safety/settings`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        if (d) {
          this.womenOnly = !!d.womenOnlyPreference;
          if (d.gender) this.gender = d.gender;
        }
      },
      error: () => {}
    });
  }

  loadContacts(): void {
    this.http.get<any>(`${this.api}/safety/contacts`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? [];
        this.contacts.set(list);
      },
      error: () => this.contacts.set([])
    });
  }

  canWomenOnly(): boolean {
    const g = String(this.gender ?? '').trim().toLowerCase();
    return g === 'female' || g === '2' || g === 'f';
  }

  genderLabel(): string {
    const g = String(this.gender);
    if (!g) return '—';
    if (g === '1' || g.toLowerCase() === 'male') return 'Male';
    if (g === '2' || g.toLowerCase() === 'female') return 'Female';
    return g;
  }

  getInitials(name: string): string {
    if (!name) return 'EC';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  triggerSos(): void {
    if (!confirm('Trigger emergency SOS? This will notify your emergency contacts and campus security.')) return;
    this.sosBusy.set(true);
    this.sosErr.set('');
    this.sosMsg.set('');
    navigator.geolocation.getCurrentPosition(
      (pos) => this.postSos(pos.coords.latitude, pos.coords.longitude, 'SOS from Safety page'),
      () => this.postSos(undefined, undefined, 'SOS from Safety page'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  callRescue1122(): void {
    if (!confirm('Connect to Rescue 1122 and send your live GPS emergency alert?')) return;
    this.sosBusy.set(true);
    this.sosErr.set('');
    this.sosMsg.set('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.postSos(pos.coords.latitude, pos.coords.longitude, 'Rescue 1122 Emergency Call');
        if (typeof window !== 'undefined') window.location.href = 'tel:1122';
      },
      () => {
        this.postSos(undefined, undefined, 'Rescue 1122 Emergency Call');
        if (typeof window !== 'undefined') window.location.href = 'tel:1122';
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  private postSos(lat?: number, lng?: number, note = 'SOS from Safety page'): void {
    const body: any = { latitude: lat, longitude: lng, note };
    if (this.rideId) {
      body.rideId = this.rideId;
    }
    this.http.post<any>(`${this.api}/safety/sos`, body).subscribe({
      next: (r) => {
        this.sosBusy.set(false);
        this.sosMsg.set(r?.message || 'SOS alert recorded and sent');
        this.showToast('SOS alert triggered successfully', 'success');
      },
      error: (e) => {
        this.sosBusy.set(false);
        this.sosErr.set(e.error?.message || 'SOS failed to send');
        this.showToast('Failed to trigger SOS. Call 1122 directly.', 'error');
      }
    });
  }

  savePref(): void {
    if (!this.canWomenOnly() && this.womenOnly) {
      this.showToast('Only female accounts can enable women-only matching.', 'error');
      return;
    }
    this.prefBusy.set(true);
    this.prefSaved.set(false);

    const payload = { womenOnlyPreference: !!this.womenOnly };

    this.http.put<any>(`${this.api}/users/me/preferences`, payload).subscribe({
      next: () => {
        this.prefBusy.set(false);
        this.prefSaved.set(true);
        this.showToast('Women-only preference updated', 'success');
        setTimeout(() => this.prefSaved.set(false), 2000);
      },
      error: (err) => {
        // Fallback to safety settings
        this.http.put<any>(`${this.api}/safety/settings`, payload).subscribe({
          next: () => {
            this.prefBusy.set(false);
            this.prefSaved.set(true);
            this.showToast('Women-only preference updated', 'success');
            setTimeout(() => this.prefSaved.set(false), 2000);
          },
          error: (e) => {
            this.prefBusy.set(false);
            console.error('Failed to save preference:', e || err);
            this.showToast('Failed to save. Try again.', 'error');
          }
        });
      }
    });
  }

  addContact(): void {
    this.contactErr.set('');
    const name = this.newName?.trim();
    const phone = this.newPhone?.trim().replace(/[-\s]/g, '');

    if (!name || name.length < 2) {
      this.contactErr.set('Name is required (minimum 2 characters)');
      return;
    }

    if (!phone || !/^03\d{9}$/.test(phone)) {
      this.contactErr.set('Enter a valid 11-digit number (03XXXXXXXXX)');
      return;
    }

    this.contactBusy.set(true);
    const body = {
      name,
      phoneNumber: phone,
      relationship: this.newRel || 'Other',
      email: this.newEmail?.trim() || null,
      isPrimary: !!this.newPrimary
    };

    this.http.post<any>(`${this.api}/safety/emergency-contacts`, body).subscribe({
      next: (res) => {
        this.contactBusy.set(false);
        const savedContact: EmergencyContactItem = res?.data ?? res ?? {
          id: 'temp-' + Date.now(),
          name: body.name,
          phoneNumber: body.phoneNumber,
          relationship: body.relationship,
          isPrimary: body.isPrimary
        };

        // If primary, mark others non-primary
        if (savedContact.isPrimary) {
          this.contacts.update(list => list.map(c => ({ ...c, isPrimary: false })));
        }

        // Add to list immediately without reload
        this.contacts.update(list => [savedContact, ...list]);

        // Reset form
        this.newName = '';
        this.newPhone = '';
        this.newRel = 'Family';
        this.newEmail = '';
        this.newPrimary = false;

        this.showToast('Contact added successfully', 'success');
      },
      error: (e) => {
        this.contactBusy.set(false);
        const errMsg = e.error?.message || e.error?.title || 'Server error adding contact';
        this.contactErr.set(errMsg);
        this.showToast(errMsg, 'error');
      }
    });
  }

  removeContact(c: EmergencyContactItem): void {
    const id = c.id;
    if (!id || !confirm(`Remove ${c.name} from emergency contacts?`)) return;

    this.http.delete(`${this.api}/safety/emergency-contacts/${id}`).subscribe({
      next: () => {
        this.contacts.update(list => list.filter(item => item.id !== id));
        this.showToast('Contact removed', 'success');
      },
      error: (e) => {
        console.error('Delete error', e);
        this.showToast('Failed to remove contact', 'error');
      }
    });
  }
}
