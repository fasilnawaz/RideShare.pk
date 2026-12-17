import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-contact-support',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="support-page-viewport">
      <div class="support-card-container">
        <!-- Emergency Notice Banner -->
        <div class="emergency-sos-notice">
          <span class="notice-icon">🚨</span>
          <div class="notice-content">
            <strong>Immediate danger or safety emergency?</strong>
            <p>Do not wait for a support ticket. Use the <strong>SOS button</strong> in the top bar or call Police (15) immediately.</p>
          </div>
          <a href="tel:15" class="notice-call-btn">Call 15</a>
        </div>

        <!-- Back Navigation -->
        <div class="nav-back-row">
          <button type="button" class="back-link-btn" (click)="goBack()">
            ← Back
          </button>
        </div>

        <div class="contact-card">
          <header class="contact-card-header">
            <h1 class="contact-title">Contact Support</h1>
            <p class="contact-subtitle">We're here 24/7 and usually reply within 2 hours.</p>
          </header>

          <form (ngSubmit)="sendMessage()" #supportForm="ngForm" class="contact-form">
            <!-- Row 1: Name and Phone -->
            <div class="form-grid-2">
              <div class="form-field-group">
                <label class="field-label">
                  Your name <span class="req">*</span>
                </label>
                <input
                  type="text"
                  name="userName"
                  class="field-input"
                  [(ngModel)]="name"
                  placeholder="e.g. Fatima Noor"
                  required
                />
              </div>

              <div class="form-field-group">
                <label class="field-label">
                  Phone number <span class="req">*</span>
                </label>
                <input
                  type="tel"
                  name="userPhone"
                  class="field-input"
                  [(ngModel)]="phone"
                  placeholder="03XXXXXXXXX"
                  pattern="^03[0-9]{9}$"
                  required
                  #phoneCtrl="ngModel"
                />
                <small *ngIf="phoneCtrl.invalid && phoneCtrl.touched" class="field-error">
                  Please enter a valid Pakistani mobile number (03XXXXXXXXX).
                </small>
              </div>
            </div>

            <!-- Row 2: Email and Subject -->
            <div class="form-grid-2">
              <div class="form-field-group">
                <label class="field-label">
                  Email address <span class="req">*</span>
                </label>
                <input
                  type="email"
                  name="userEmail"
                  class="field-input"
                  [(ngModel)]="email"
                  placeholder="name@example.com"
                  email
                  required
                  #emailCtrl="ngModel"
                />
                <small *ngIf="emailCtrl.invalid && emailCtrl.touched" class="field-error">
                  Please enter a valid email address.
                </small>
              </div>

              <div class="form-field-group">
                <label class="field-label">
                  Subject <span class="req">*</span>
                </label>
                <select name="subject" class="field-input field-select" [(ngModel)]="subject" required>
                  <option value="">Select subject</option>
                  <option value="Booking issue">Booking issue</option>
                  <option value="Fare dispute">Fare dispute</option>
                  <option value="Driver feedback">Driver feedback</option>
                  <option value="Account issue">Account issue</option>
                  <option value="App bug">App bug</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <!-- Row 3: Message Details -->
            <div class="form-field-group full-width">
              <div class="label-with-counter">
                <label class="field-label">
                  Message details <span class="req">*</span>
                </label>
                <span class="char-counter" [class.warn]="message.length < 20">
                  {{ message.length }}/1000 characters
                </span>
              </div>
              <textarea
                name="userMessage"
                class="field-textarea"
                [(ngModel)]="message"
                placeholder="Write your message details here... (min 20 characters)"
                rows="4"
                minlength="20"
                maxlength="1000"
                required
                #msgCtrl="ngModel"
              ></textarea>
              <small *ngIf="message.length > 0 && message.length < 20" class="field-error">
                Message must be at least 20 characters long (currently {{ message.length }}).
              </small>
            </div>

            <!-- Server Error -->
            <div *ngIf="serverError()" class="server-error-banner">
              ⚠️ {{ serverError() }}
            </div>

            <!-- Submit Button -->
            <div class="submit-action-wrap">
              <button
                type="submit"
                class="btn-primary submit-support-btn"
                [disabled]="isSubmitting() || !isFormValid()"
              >
                <span *ngIf="isSubmitting()" class="spinner-dot"></span>
                <span>{{ isSubmitting() ? 'Sending message...' : 'Send' }}</span>
              </button>
            </div>
          </form>
        </div>

        <!-- PREVIOUS SUPPORT TICKETS -->
        <div class="tickets-section card-box">
          <h2 class="sub-section-title">Your Previous Tickets</h2>
          <div *ngIf="loadingTickets()" class="loading-state">Loading your support history...</div>
          <div *ngIf="!loadingTickets() && myTickets().length === 0" class="empty-tickets">
            <span class="empty-icon">💬</span>
            <p>You have not submitted any support tickets yet.</p>
          </div>
          <div *ngFor="let t of myTickets()" class="ticket-card">
            <div class="ticket-top">
              <span class="ticket-subject">{{ t.subject }}</span>
              <span class="status-badge" [ngClass]="t.status.toLowerCase()">{{ t.status }}</span>
            </div>
            <div class="ticket-msg">"{{ t.message }}"</div>
            <div *ngIf="t.adminNotes" class="ticket-reply">
              <strong>Admin response:</strong> {{ t.adminNotes }}
            </div>
            <span class="ticket-date">{{ t.createdAt | date:'d MMM yyyy, h:mm a' }}</span>
          </div>
        </div>
      </div>

      <!-- SUCCESS MODAL POPUP -->
      <div *ngIf="showSuccessModal()" class="success-modal-backdrop">
        <div class="success-modal-card">
          <div class="success-checkmark-circle">✓</div>
          <h2 class="modal-success-title">Thank you!</h2>
          <p class="modal-success-text">
            We've got your message and will reply within 24 hours.
          </p>
          <button type="button" class="btn-primary modal-done-btn" (click)="onDoneClick()">
            Done
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      min-height: 100%;
      background: linear-gradient(165deg, #e8faf3 0%, #eef6ff 40%, #f8fafc 100%);
      padding: 1.5rem 1rem 3rem;
    }
    .support-page-viewport {
      display: flex;
      justify-content: center;
      width: 100%;
    }
    .support-card-container {
      width: 100%;
      max-width: 680px;
    }
    .nav-back-row {
      margin-bottom: 1rem;
    }
    .back-link-btn {
      background: transparent;
      border: none;
      font-size: 0.95rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      padding: 0.4rem 0.6rem;
      border-radius: 8px;
      transition: all 0.15s ease;
    }
    .back-link-btn:hover {
      background: rgba(0, 0, 0, 0.04);
      color: #0f172a;
    }
    .contact-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 2.25rem 2.5rem;
      box-shadow: 0 10px 40px rgba(15, 23, 42, 0.07);
      border: 1px solid #eef2f6;
    }
    .contact-card-header {
      margin-bottom: 2rem;
    }
    .contact-title {
      font-size: 1.85rem;
      font-weight: 900;
      color: #0f172a;
      margin: 0 0 0.5rem;
      letter-spacing: -0.02em;
    }
    .contact-subtitle {
      font-size: 0.95rem;
      color: #64748b;
      margin: 0;
      line-height: 1.5;
    }
    .contact-form {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .form-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.25rem;
    }
    @media (max-width: 640px) {
      .form-grid-2 {
        grid-template-columns: 1fr;
        gap: 1rem;
      }
      .contact-card {
        padding: 1.5rem 1.25rem;
      }
    }
    .form-field-group {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .field-label {
      font-size: 0.85rem;
      font-weight: 700;
      color: #334155;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .req {
      color: #ef4444;
      font-weight: 700;
    }
    .field-input, .field-textarea {
      width: 100%;
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      border-radius: 14px;
      padding: 0.75rem 1rem;
      font-size: 0.95rem;
      color: #0f172a;
      transition: all 0.2s ease;
      box-sizing: border-box;
      outline: none;
    }
    .field-input:focus, .field-textarea:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }
    .field-select {
      height: 48px;
      cursor: pointer;
    }
    .field-textarea {
      resize: vertical;
      min-height: 110px;
      line-height: 1.5;
    }
    .label-with-counter {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .char-counter {
      font-size: 0.8rem;
      color: #94a3b8;
      font-weight: 600;
    }
    .char-counter.warn {
      color: #f59e0b;
    }
    .field-error {
      color: #ef4444;
      font-size: 0.8rem;
      font-weight: 600;
    }
    .server-error-banner {
      background: #fee2e2;
      border: 1px solid #fca5a5;
      color: #dc2626;
      border-radius: 12px;
      padding: 0.75rem 1rem;
      font-size: 0.9rem;
      font-weight: 600;
    }
    .submit-action-wrap {
      margin-top: 0.75rem;
    }
    .submit-support-btn {
      width: 100%;
      height: 52px;
      font-size: 1rem;
      font-weight: 800;
      letter-spacing: 0.03em;
    }
    .spinner-dot {
      width: 16px;
      height: 16px;
      border: 2.5px solid rgba(255, 255, 255, 0.35);
      border-top-color: #ffffff;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* SUCCESS MODAL */
    .success-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2500;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.25rem;
      animation: modalFade 0.25s ease;
    }
    @keyframes modalFade {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .success-modal-card {
      background: #ffffff;
      border-radius: 24px;
      max-width: 440px;
      width: 100%;
      padding: 2.5rem 2rem;
      text-align: center;
      box-shadow: 0 25px 60px rgba(15, 23, 42, 0.2);
      animation: popIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes popIn {
      from { transform: scale(0.92); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
    .success-checkmark-circle {
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: #e8faf3;
      color: #12b76a;
      font-size: 2.2rem;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 1.25rem;
      border: 3px solid #12b76a;
    }
    .modal-success-title {
      font-size: 1.6rem;
      font-weight: 900;
      color: #0f172a;
      margin: 0 0 0.75rem;
    }
    .modal-success-text {
      font-size: 0.95rem;
      color: #64748b;
      margin: 0 0 1.75rem;
      line-height: 1.5;
    }
    .modal-done-btn {
      width: 100%;
      height: 48px;
      font-size: 1rem;
    }

    /* Emergency Notice */
    .emergency-sos-notice {
      display: flex;
      align-items: center;
      gap: 1rem;
      background: #fef2f2;
      border: 1.5px solid #fecdd3;
      border-radius: 16px;
      padding: 1rem 1.25rem;
      margin-bottom: 1.25rem;
    }
    .notice-icon { font-size: 1.8rem; }
    .notice-content { flex: 1; }
    .notice-content strong { display: block; font-size: 0.95rem; color: #dc2626; margin-bottom: 2px; }
    .notice-content p { margin: 0; font-size: 0.82rem; color: #7f1d1d; }
    .notice-call-btn {
      background: #dc2626;
      color: white;
      text-decoration: none;
      padding: 6px 14px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.82rem;
      white-space: nowrap;
    }

    /* Card Boxes */
    .card-box {
      background: #ffffff;
      border-radius: 20px;
      padding: 1.75rem 2rem;
      margin-top: 1.5rem;
      box-shadow: 0 10px 40px rgba(15, 23, 42, 0.07);
      border: 1px solid #eef2f6;
    }
    .sub-section-title {
      font-size: 1.25rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 1rem;
    }
    .loading-state, .empty-tickets {
      text-align: center;
      padding: 1.5rem;
      color: #64748b;
      font-size: 0.9rem;
    }
    .empty-icon { font-size: 2rem; display: block; margin-bottom: 0.25rem; }
    .ticket-card {
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 1rem;
      margin-bottom: 0.75rem;
      background: #f8fafc;
    }
    .ticket-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.5rem;
    }
    .ticket-subject { font-weight: 700; font-size: 0.95rem; color: #1e293b; }
    .status-badge {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      text-transform: capitalize;
    }
    .status-badge.new { background: #fef3c7; color: #b45309; }
    .status-badge.inprogress { background: #e0f2fe; color: #0369a1; }
    .status-badge.resolved { background: #dcfce7; color: #15803d; }
    .ticket-msg {
      font-size: 0.85rem;
      color: #475569;
      line-height: 1.45;
      margin-bottom: 0.5rem;
    }
    .ticket-reply {
      background: #f0fdf4;
      border-left: 3px solid #12b76a;
      padding: 0.5rem 0.75rem;
      border-radius: 6px;
      font-size: 0.82rem;
      color: #166534;
      margin-bottom: 0.5rem;
    }
    .ticket-date {
      display: block;
      font-size: 0.75rem;
      color: #94a3b8;
    }
  `]
})
export class ContactSupportComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private router = inject(Router);

  name: string = '';
  phone: string = '';
  email: string = '';
  subject: string = '';
  message: string = '';

  isSubmitting = signal(false);
  serverError = signal<string | null>(null);
  showSuccessModal = signal(false);

  myTickets = signal<any[]>([]);
  loadingTickets = signal(false);

  ngOnInit(): void {
    const user: any = this.auth.currentUser?.() ?? (this.auth as any).user?.();
    if (user) {
      this.name = `${user.firstName || ''} ${user.lastName || ''}`.trim();
      this.phone = user.phoneNumber || '';
      this.email = user.email || '';
    }
    if (!this.subject) {
      this.subject = 'Booking issue';
    }
    this.loadMyTickets();
  }

  loadMyTickets(): void {
    this.loadingTickets.set(true);
    this.http.get<any>(`${environment.apiUrl}/support/messages/my`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        this.myTickets.set(Array.isArray(d) ? d : []);
        this.loadingTickets.set(false);
      },
      error: () => {
        this.loadingTickets.set(false);
      }
    });
  }

  isFormValid(): boolean {
    return !!(
      this.name.trim() &&
      this.phone.trim() &&
      this.email.trim() &&
      this.subject.trim() &&
      this.message.trim().length >= 20
    );
  }

  sendMessage(): void {
    if (!this.isFormValid() || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    this.serverError.set(null);

    const payload = {
      name: this.name.trim(),
      phone: this.phone.trim(),
      email: this.email.trim(),
      subject: this.subject.trim(),
      message: this.message.trim()
    };

    this.http.post<any>(`${environment.apiUrl}/support/messages`, payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.showSuccessModal.set(true);
        this.message = '';
        this.loadMyTickets();
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.serverError.set(err?.error?.message || 'Could not send your message. Try again.');
      }
    });
  }

  onDoneClick(): void {
    this.showSuccessModal.set(false);
    const user: any = this.auth.currentUser?.() ?? (this.auth as any).user?.();
    const isDriver = (user?.roles || []).includes('Driver');
    if (isDriver) {
      this.router.navigate(['/app/dashboard']);
    } else {
      this.router.navigate(['/app/find-ride']);
    }
  }

  goBack(): void {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      this.router.navigate(['/app/find-ride']);
    }
  }
}
