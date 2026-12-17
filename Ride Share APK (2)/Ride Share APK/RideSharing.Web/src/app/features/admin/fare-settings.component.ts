import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AdminService, FareSettings } from '../../core/services/admin.service';

@Component({
  selector: 'app-fare-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-page">
      <div class="page-header">
        <a routerLink="/app/admin/dashboard" class="back-link">← Back to dashboard</a>
        <h1>Fare settings</h1>
        <p class="subtitle">Set base fare and per-km pricing.</p>
      </div>

      @if (loading()) {
        <div class="card skeleton-card">
          <div class="skeleton-line full"></div>
          <div class="skeleton-line half"></div>
          <div class="skeleton-line full"></div>
        </div>
      } @else {
        @if (successMsg()) {
          <div class="alert alert-success">
            ✓ {{ successMsg() }}
          </div>
        }
        @if (errorMsg()) {
          <div class="alert alert-error">
            {{ errorMsg() }}
          </div>
        }

        <div class="fare-grid">
          <div class="card form-card">
            <h3>Pricing configuration</h3>

            <div class="form-group">
              <label for="baseFare">Base fare (PKR)</label>
              <input
                id="baseFare"
                type="number"
                min="0"
                class="form-control"
                [(ngModel)]="baseFare"
                (ngModelChange)="onCalculatePreview()"
              />
              <span class="hint">Fixed amount added to every ride</span>
            </div>

            <div class="form-group">
              <label for="pricePerKm">Price per kilometer (PKR)</label>
              <input
                id="pricePerKm"
                type="number"
                min="0"
                class="form-control"
                [(ngModel)]="pricePerKm"
                (ngModelChange)="onCalculatePreview()"
              />
              <span class="hint">Charged per km of actual road distance</span>
            </div>

            <div class="form-group">
              <label for="minimumFare">Minimum fare (PKR)</label>
              <input
                id="minimumFare"
                type="number"
                min="0"
                class="form-control"
                [(ngModel)]="minimumFare"
                (ngModelChange)="onCalculatePreview()"
              />
              <span class="hint">Minimum charge for any ride, regardless of distance</span>
            </div>

            <div class="last-updated-row">
              <span class="last-updated-text">
                {{ lastUpdatedText() }}
              </span>
            </div>

            <button
              type="button"
              class="btn btn-save"
              (click)="saveSettings()"
              [disabled]="saving()"
            >
              {{ saving() ? 'Saving settings…' : 'Save fares' }}
            </button>
          </div>

          <div class="card preview-card">
            <h3>Live fare preview calculator</h3>
            <p class="preview-desc">Preview fare for a sample ride based on your settings:</p>

            <div class="calc-row">
              <div class="calc-field">
                <label>Sample distance (km)</label>
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  class="form-control"
                  [(ngModel)]="sampleDistance"
                  (ngModelChange)="onCalculatePreview()"
                />
              </div>

              <div class="calc-field">
                <label>Seats booked</label>
                <input
                  type="number"
                  min="1"
                  max="4"
                  class="form-control"
                  [(ngModel)]="sampleSeats"
                  (ngModelChange)="onCalculatePreview()"
                />
              </div>
            </div>

            <div class="result-banner">
              <span class="result-label">Estimated fare range:</span>
              <div class="result-price">
                PKR {{ previewMin() }} – {{ previewMax() }}
              </div>
              <small class="result-breakdown">
                Total ride fare: PKR {{ previewTotal() }} ({{ sampleDistance }} km) · PKR {{ previewPerSeat() }} per passenger
              </small>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .rs-page {
      max-width: 900px;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
    }
    .page-header {
      margin-bottom: 1.5rem;
    }
    .back-link {
      display: inline-block;
      color: #12b76a;
      text-decoration: none;
      font-size: 0.9rem;
      margin-bottom: 0.5rem;
      font-weight: 500;
    }
    .page-header h1 {
      font-size: 1.8rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 0.25rem;
    }
    .subtitle {
      color: #64748b;
      font-size: 0.95rem;
      margin: 0;
    }
    .card {
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(226, 232, 240, 0.8);
      border-radius: 1rem;
      padding: 1.5rem;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }
    .fare-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.5rem;
    }
    @media (max-width: 768px) {
      .fare-grid {
        grid-template-columns: 1fr;
      }
    }
    h3 {
      font-size: 1.15rem;
      font-weight: 600;
      color: #1e293b;
      margin: 0 0 1.25rem;
    }
    .form-group {
      margin-bottom: 1.25rem;
    }
    .form-group label, .calc-field label {
      display: block;
      font-size: 0.88rem;
      font-weight: 600;
      color: #334155;
      margin-bottom: 0.35rem;
    }
    .form-control {
      width: 100%;
      height: 44px;
      border: 1px solid #cbd5e1;
      border-radius: 0.5rem;
      padding: 0 0.75rem;
      font-size: 1rem;
      color: #0f172a;
      background: #f8fafc;
      box-sizing: border-box;
      transition: border-color 0.15s ease;
    }
    .form-control:focus {
      outline: none;
      border-color: #12b76a;
      background: #fff;
    }
    .hint {
      display: block;
      font-size: 0.78rem;
      color: #64748b;
      margin-top: 0.25rem;
    }
    .last-updated-row {
      margin: 1rem 0;
      padding-top: 0.75rem;
      border-top: 1px solid #f1f5f9;
    }
    .last-updated-text {
      font-size: 0.82rem;
      color: #64748b;
      font-style: italic;
    }
    .btn-save {
      width: 100%;
      min-height: 44px;
      border-radius: 999px;
      background: #12b76a;
      color: #fff;
      font-weight: 600;
      border: none;
      cursor: pointer;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.25);
      transition: background 0.15s ease;
    }
    .btn-save:hover:not(:disabled) {
      background: #0ea35c;
    }
    .btn-save:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .preview-desc {
      font-size: 0.88rem;
      color: #64748b;
      margin-bottom: 1.25rem;
    }
    .calc-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
      margin-bottom: 1.5rem;
    }
    .result-banner {
      background: #ecfdf3;
      border: 1px solid #a6f4c5;
      border-radius: 0.75rem;
      padding: 1.25rem;
      text-align: center;
    }
    .result-label {
      font-size: 0.85rem;
      color: #027a48;
      font-weight: 500;
      display: block;
      margin-bottom: 0.25rem;
    }
    .result-price {
      font-size: 1.75rem;
      font-weight: 800;
      color: #054f31;
      margin-bottom: 0.35rem;
    }
    .result-breakdown {
      font-size: 0.78rem;
      color: #027a48;
      display: block;
    }
    .alert {
      padding: 0.85rem 1.25rem;
      border-radius: 0.5rem;
      margin-bottom: 1rem;
      font-size: 0.9rem;
    }
    .alert-success {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }
    .alert-error {
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }
    .skeleton-card {
      padding: 2rem;
    }
    .skeleton-line {
      height: 20px;
      background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: pulse 1.5s infinite;
      border-radius: 4px;
      margin-bottom: 1rem;
    }
    .skeleton-line.full { width: 100%; }
    .skeleton-line.half { width: 50%; }
    @keyframes pulse {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
  `]
})
export class FareSettingsComponent implements OnInit {
  private adminService = inject(AdminService);

  loading = signal(true);
  saving = signal(false);
  successMsg = signal('');
  errorMsg = signal('');
  lastUpdatedText = signal('Last updated: Not configured yet');

  baseFare = 50;
  pricePerKm = 18;
  minimumFare = 80;

  // Preview calculator inputs
  sampleDistance = 7.6;
  sampleSeats = 1;

  previewMin = signal(158);
  previewMax = signal(215);
  previewTotal = signal(186.8);
  previewPerSeat = signal(186.8);

  ngOnInit(): void {
    this.fetchSettings();
  }

  fetchSettings(): void {
    this.loading.set(true);
    this.adminService.getFareSettings().subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.data) {
          this.baseFare = Number(res.data.baseFare) || 50;
          this.pricePerKm = Number(res.data.pricePerKm) || 18;
          this.minimumFare = Number(res.data.minimumFare) || 80;
          if (res.data.updatedAt) {
            const d = new Date(res.data.updatedAt);
            this.lastUpdatedText.set(`Last updated: ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} by Admin`);
          } else {
            this.lastUpdatedText.set('Last updated: Default configuration');
          }
        }
        this.onCalculatePreview();
      },
      error: () => {
        this.loading.set(false);
        this.onCalculatePreview();
      }
    });
  }

  onCalculatePreview(): void {
    const dist = Math.max(0.1, Number(this.sampleDistance) || 0.1);
    const seats = Math.max(1, Number(this.sampleSeats) || 1);
    const bf = Math.max(0, Number(this.baseFare) || 0);
    const ppk = Math.max(0, Number(this.pricePerKm) || 0);
    const minF = Math.max(0, Number(this.minimumFare) || 0);

    let total = bf + (dist * ppk);
    if (total < minF) total = minF;
    const perSeat = total / seats;

    const min = Math.max(minF, Math.round(perSeat * 0.85));
    const max = Math.round(perSeat * 1.15);

    this.previewTotal.set(Math.round(total * 10) / 10);
    this.previewPerSeat.set(Math.round(perSeat * 10) / 10);
    this.previewMin.set(min);
    this.previewMax.set(max);
  }

  saveSettings(): void {
    if (this.baseFare <= 0 || this.pricePerKm <= 0 || this.minimumFare <= 0) {
      this.errorMsg.set('All fare values must be greater than zero.');
      return;
    }

    this.saving.set(true);
    this.errorMsg.set('');
    this.successMsg.set('');

    this.adminService.updateFareSettings({
      baseFare: this.baseFare,
      pricePerKm: this.pricePerKm,
      minimumFare: this.minimumFare
    }).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.successMsg.set('Fare settings updated successfully.');
        if (res.data?.updatedAt) {
          const d = new Date(res.data.updatedAt);
          this.lastUpdatedText.set(`Last updated: ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} by Admin`);
        }
        setTimeout(() => this.successMsg.set(''), 4000);
      },
      error: (e) => {
        this.saving.set(false);
        this.errorMsg.set(e?.error?.message || 'Failed to update fare settings.');
      }
    });
  }
}
