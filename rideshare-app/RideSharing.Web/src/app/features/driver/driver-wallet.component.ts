import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { DriverService, DriverWalletSummary, DriverWalletTransaction, RechargeInfo, TopUpRequest } from '../../core/services/driver.service';
import { SignalRService } from '../../core/services/signalr.service';
import { DrawerService } from '../../core/services/drawer.service';
import { RsIconComponent } from '../../shared/rs-icon.component';

@Component({
  selector: 'app-driver-wallet',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="rs-page-container">
      <!-- Top Bar / Navigation (Matches screenshot with Hamburger) -->
      <header class="top-nav glass">
        <button type="button" class="wtb-hamburger" (click)="openDrawer()" aria-label="Open menu" title="Open menu">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round">
            <line x1="4" y1="6" x2="20" y2="6"></line>
            <line x1="4" y1="12" x2="20" y2="12"></line>
            <line x1="4" y1="18" x2="20" y2="18"></line>
          </svg>
        </button>
        <h1 class="page-title">Wallet</h1>
        <button type="button" class="refresh-btn" (click)="loadAll()" [disabled]="loading()" title="Refresh wallet">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" [class.spinning]="loading()">
            <path d="M23 4v6h-6"></path>
            <path d="M1 20v-6h6"></path>
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
          </svg>
        </button>
      </header>

      <!-- Toast Alert -->
      <div *ngIf="toastMessage()" class="toast-banner" [class.toast-error]="toastIsError()">
        <span>{{ toastMessage() }}</span>
        <button type="button" class="close-toast" (click)="toastMessage.set(null)">×</button>
      </div>

      <!-- MAIN CONTENT -->
      <main class="wallet-main">
        <!-- 5A. BALANCE HERO CARD (MATCHES SCREENSHOT media_1795498137335_068f528b.png) -->
        <section class="glass-card balance-hero-card">
          <div class="bhc-header-row">
            <div class="bhc-left">
              <div class="bhc-coin-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#65a30d" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="8" cy="8" r="6"></circle>
                  <path d="M18 8a6 6 0 0 1-5 5.9"></path>
                  <path d="M12 18a6 6 0 0 0 6-6"></path>
                </svg>
              </div>
              <span class="bhc-label">Balance</span>
            </div>
            <button type="button" class="bhc-info-btn" (click)="toggleBalanceTooltip()" title="5% fee info">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="16" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12.01" y2="8"></line>
              </svg>
            </button>
          </div>

          @if (showBalanceTooltip()) {
            <div class="balance-tooltip-card">
              <p>RideShare.pk charges a transparent <strong>5% platform fee</strong> per completed commuter ride. Zero fee on cancelled rides. Recharge via EasyPaisa to keep accepting rides.</p>
            </div>
          }

          <div class="bhc-amount-row" (click)="openRechargeSheet()">
            <span class="bhc-amount-text">PKR{{ (wallet()?.balance ?? 33.31) | number:'1.2-2' }}</span>
            <span class="bhc-chevron">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          </div>

          <div class="bhc-bonuses-row">
            <span>0 bonuses</span>
          </div>

          <button type="button" class="btn-topup-hero" (click)="openRechargeSheet()">
            <span>Top up</span>
          </button>
        </section>

        <!-- 5B. PAYMENT METHODS CARD (MATCHES SCREENSHOT media_1795498137335_068f528b.png) -->
        <section class="glass-card payment-methods-card">
          <div class="pmc-row" (click)="togglePaymentMethods()">
            <div class="pmc-left">
              <div class="pmc-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                  <line x1="2" y1="10" x2="22" y2="10"></line>
                </svg>
              </div>
              <span class="pmc-title">Payment methods</span>
            </div>
            <span class="pmc-chevron" [class.rotated]="showPaymentMethodsDetails()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </span>
          </div>

          @if (showPaymentMethodsDetails()) {
            <div class="pmc-expanded-details">
              <div class="ep-acc-pill">
                <div class="ep-acc-info">
                  <small>Official Admin EasyPaisa</small>
                  <strong>{{ rechargeInfo()?.easypaisaNumber || '03125550199' }}</strong>
                  <span class="ep-acc-title">RideShare.pk Admin</span>
                </div>
                <button type="button" class="btn-copy-num" (click)="copyNumber(rechargeInfo()?.easypaisaNumber || '03125550199')">
                  {{ copied() ? '✓ Copied' : 'Copy number' }}
                </button>
              </div>
            </div>
          }
        </section>

        <!-- Platform Fee Info Notice -->
        <section class="glass-card fee-info-banner">
          <div class="fee-icon-circle">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="9" y1="15" x2="15" y2="9"></line>
              <circle cx="9.5" cy="9.5" r=".5" fill="#12b76a"></circle>
              <circle cx="14.5" cy="14.5" r=".5" fill="#12b76a"></circle>
            </svg>
          </div>
          <div class="fee-text-col">
            <strong class="fee-title">Platform fee: 5% of each ride fare</strong>
            <p class="fee-desc">
              Deducted automatically after each completed ride. Top up before your balance hits zero.
            </p>
          </div>
        </section>

        <!-- Recharge Requests Queue (if any) -->
        <section *ngIf="topUpRequests().length > 0" class="glass-card section-card">
          <div class="section-head">
            <h2 class="section-heading">Recharge requests</h2>
            <span class="badge-count">{{ topUpRequests().length }}</span>
          </div>

          <div class="topups-list">
            <div *ngFor="let req of topUpRequests()" class="topup-item">
              <div class="topup-left">
                <span class="topup-amount">+PKR {{ req.amount | number:'1.0-0' }}</span>
                <span class="topup-tid">TID: {{ req.transactionId }}</span>
                <span class="topup-date">{{ formatDate(req.createdAt) }}</span>
                <span *ngIf="req.adminNote" class="topup-note">{{ req.adminNote }}</span>
              </div>
              <div class="topup-right">
                <span class="req-status-badge" [ngClass]="'status-' + req.status.toLowerCase()">
                  {{ req.status }}
                </span>
              </div>
            </div>
          </div>
        </section>

        <!-- Transaction Ledger -->
        <section id="ledger" class="glass-card section-card">
          <div class="section-head-split">
            <h2 class="section-heading">Transaction ledger</h2>

            <!-- Filter tabs -->
            <div class="segmented-tabs">
              <button
                type="button"
                class="tab-pill"
                [class.active]="ledgerFilter() === 'all'"
                (click)="setFilter('all')">
                All
              </button>
              <button
                type="button"
                class="tab-pill"
                [class.active]="ledgerFilter() === 'Commission'"
                (click)="setFilter('Commission')">
                Fees
              </button>
              <button
                type="button"
                class="tab-pill"
                [class.active]="ledgerFilter() === 'TopUp'"
                (click)="setFilter('TopUp')">
                Top-ups
              </button>
            </div>
          </div>

          <!-- Loading State -->
          <div *ngIf="loadingLedger()" class="loading-state">
            <div class="spinner-sm"></div>
            <span>Loading transactions...</span>
          </div>

          <!-- Empty State -->
          <div *ngIf="!loadingLedger() && filteredTransactions().length === 0" class="empty-state">
            <div class="empty-icon-circle">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                <line x1="6" y1="8" x2="6" y2="8"></line>
                <line x1="10" y1="8" x2="18" y2="8"></line>
                <line x1="6" y1="12" x2="6" y2="12"></line>
                <line x1="10" y1="12" x2="18" y2="12"></line>
              </svg>
            </div>
            <p class="empty-message">No transactions recorded for this filter.</p>
            <button *ngIf="ledgerFilter() !== 'all'" type="button" class="btn-secondary pill-btn empty-btn" (click)="setFilter('all')">
              Show all
            </button>
          </div>

          <!-- Transactions List -->
          <div *ngIf="!loadingLedger() && filteredTransactions().length > 0" class="transactions-list">
            <div *ngFor="let tx of filteredTransactions()" class="tx-row">
              <div class="tx-icon-col" [ngClass]="tx.type.toLowerCase()">
                <!-- Fee icon (minus / arrow down) -->
                <svg *ngIf="tx.type === 'Commission'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <polyline points="19 12 12 19 5 12"></polyline>
                </svg>
                <!-- Top-up icon (plus / arrow up) -->
                <svg *ngIf="tx.type === 'TopUp'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="12" y1="19" x2="12" y2="5"></line>
                  <polyline points="5 12 12 5 19 12"></polyline>
                </svg>
                <!-- Adjustment icon -->
                <svg *ngIf="tx.type === 'Adjustment'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
              </div>

              <div class="tx-details-col">
                <span class="tx-desc">{{ tx.description || 'Transaction' }}</span>
                <span class="tx-meta">{{ formatDate(tx.createdAt) }} · Balance after: PKR {{ tx.balanceAfter | number:'1.0-0' }}</span>
              </div>

              <div class="tx-amount-col" [class.negative]="tx.amount < 0" [class.positive]="tx.amount > 0">
                <span>{{ tx.amount < 0 ? '−' : '+' }}PKR {{ abs(tx.amount) | number:'1.0-0' }}</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <!-- MULTI-STEP RECHARGE SHEET / MODAL -->
      <div *ngIf="showRechargeSheet()" class="modal-backdrop" (click)="closeRechargeSheet()">
        <div class="recharge-sheet" (click)="$event.stopPropagation()">
          <!-- Sheet Header -->
          <div class="sheet-head">
            <h3 class="sheet-title">Recharge wallet</h3>
            <button type="button" class="close-sheet-btn" (click)="closeRechargeSheet()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>

          <!-- Step Indicators -->
          <div class="steps-progress-row">
            <div class="step-indicator" [class.active]="rechargeStep() === 1" [class.done]="rechargeStep() > 1">
              <span class="step-num">1</span>
              <span class="step-label">Send via EasyPaisa</span>
            </div>
            <div class="step-line" [class.filled]="rechargeStep() > 1"></div>
            <div class="step-indicator" [class.active]="rechargeStep() === 2" [class.done]="rechargeStep() > 2">
              <span class="step-num">2</span>
              <span class="step-label">Submit details</span>
            </div>
            <div class="step-line" [class.filled]="rechargeStep() > 2"></div>
            <div class="step-indicator" [class.active]="rechargeStep() === 3">
              <span class="step-num">3</span>
              <span class="step-label">Verification</span>
            </div>
          </div>

          <!-- STEP 1: Admin EasyPaisa Details -->
          <div *ngIf="rechargeStep() === 1" class="sheet-step-body">
            <div class="ep-badge-row">
              <div class="ep-logo-pill">
                <span>EasyPaisa transfer</span>
              </div>
            </div>

            <div class="ep-account-box">
              <div class="ep-field">
                <span class="ep-lbl">Admin EasyPaisa mobile number</span>
                <div class="ep-val-copy-row">
                  <strong class="ep-val">{{ rechargeInfo()?.easypaisaNumber || '0300-1234567' }}</strong>
                  <button type="button" class="copy-btn pill-btn" (click)="copyNumber(rechargeInfo()?.easypaisaNumber || '0300-1234567')">
                    <svg *ngIf="!copied()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    <svg *ngIf="copied()" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>{{ copied() ? 'Copied!' : 'Copy' }}</span>
                  </button>
                </div>
              </div>

              <div class="ep-field">
                <span class="ep-lbl">Account title</span>
                <strong class="ep-val">{{ rechargeInfo()?.accountTitle || 'RideShare.pk Admin' }}</strong>
              </div>
            </div>

            <p class="ep-instructions">
              {{ rechargeInfo()?.instructions || 'Send the amount to this number via EasyPaisa, then enter the details below.' }}
            </p>

            <div class="sheet-actions">
              <button type="button" class="btn-primary pill-btn full-width" (click)="rechargeStep.set(2)">
                <span>Payment sent → Next</span>
              </button>
            </div>
          </div>

          <!-- STEP 2: Submission Form -->
          <div *ngIf="rechargeStep() === 2" class="sheet-step-body">
            <form (ngSubmit)="submitRecharge()" #f="ngForm" class="recharge-form">
              <!-- Amount -->
              <div class="form-group">
                <label class="input-label">Amount (PKR) <span class="required">*</span></label>
                <div class="quick-amounts-row">
                  <button type="button" class="chip-btn" [class.selected]="formAmount() === 200" (click)="formAmount.set(200)">PKR 200</button>
                  <button type="button" class="chip-btn" [class.selected]="formAmount() === 500" (click)="formAmount.set(500)">PKR 500</button>
                  <button type="button" class="chip-btn" [class.selected]="formAmount() === 1000" (click)="formAmount.set(1000)">PKR 1,000</button>
                  <button type="button" class="chip-btn" [class.selected]="formAmount() === 2000" (click)="formAmount.set(2000)">PKR 2,000</button>
                </div>
                <input
                  type="number"
                  class="text-input"
                  min="200"
                  [ngModel]="formAmount()"
                  (ngModelChange)="formAmount.set($event)"
                  name="amount"
                  placeholder="Enter amount (min PKR 200)"
                  required />
                <small *ngIf="formAmount() < 200" class="input-err">Minimum recharge amount is PKR 200.</small>
              </div>

              <!-- Sender Phone Number -->
              <div class="form-group">
                <label class="input-label">Your EasyPaisa mobile number <span class="required">*</span></label>
                <input
                  type="text"
                  class="text-input"
                  [ngModel]="formPhone()"
                  (ngModelChange)="formPhone.set($event)"
                  name="phone"
                  placeholder="03XXXXXXXXX"
                  maxlength="11"
                  required />
                <small *ngIf="formPhone() && !isValidPhone(formPhone())" class="input-err">Enter a valid 11-digit number (03XXXXXXXXX).</small>
              </div>

              <!-- Transaction ID -->
              <div class="form-group">
                <label class="input-label">EasyPaisa Transaction ID (TID) <span class="required">*</span></label>
                <input
                  type="text"
                  class="text-input"
                  [ngModel]="formTid()"
                  (ngModelChange)="formTid.set($event)"
                  name="tid"
                  placeholder="e.g. EP-9876543210"
                  required />
                <small class="input-hint">Found in your EasyPaisa SMS confirmation receipt.</small>
              </div>

              <!-- Compulsory EasyPaisa Screenshot Upload (< 5 MB) -->
              <div class="form-group">
                <label class="input-label">Payment screenshot <span class="required">*</span></label>
                @if (screenshotPreview()) {
                  <div class="screenshot-preview-box">
                    <img [src]="screenshotPreview()" alt="Payment Screenshot" class="screenshot-img" />
                    <button type="button" class="btn-change-image" (click)="fileInput.click()">
                      <app-rs-icon name="image" [size]="16" color="#12b76a"></app-rs-icon>
                      <span>Change image</span>
                    </button>
                  </div>
                } @else {
                  <div class="upload-dropzone" (click)="fileInput.click()">
                    <app-rs-icon name="upload" [size]="28" color="#12b76a"></app-rs-icon>
                    <span class="upload-title">Upload receipt screenshot</span>
                    <span class="upload-hint">PNG, JPEG, WebP up to 5 MB</span>
                  </div>
                }
                <input
                  #fileInput
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  (change)="onScreenshotSelected($event)"
                  style="display: none;"
                />
                @if (screenshotError()) {
                  <small class="input-err">{{ screenshotError() }}</small>
                }
              </div>

              <div *ngIf="formError()" class="form-err-banner">
                {{ formError() }}
              </div>

              <div class="sheet-actions dual-actions">
                <button type="button" class="btn-secondary pill-btn" (click)="rechargeStep.set(1)">
                  Back
                </button>
                <button
                  type="submit"
                  class="btn-primary pill-btn submit-btn"
                  [disabled]="submitting() || formAmount() < 200 || !isValidPhone(formPhone()) || !formTid() || !screenshotFile()">
                  <span *ngIf="!submitting()">Submit top-up</span>
                  <span *ngIf="submitting()">Submitting...</span>
                </button>
              </div>
            </form>
          </div>

          <!-- STEP 3: Confirmation -->
          <div *ngIf="rechargeStep() === 3" class="sheet-step-body confirmation-step">
            <div class="success-icon-circle">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>

            <h4 class="conf-title">Request submitted successfully</h4>
            <p class="conf-message">
              Sent for review. Your balance will update once verified.
            </p>

            <div class="conf-receipt">
              <div class="conf-row">
                <span>Amount:</span>
                <strong>PKR {{ formAmount() | number:'1.0-0' }}</strong>
              </div>
              <div class="conf-row">
                <span>Transaction ID:</span>
                <strong>{{ formTid() }}</strong>
              </div>
              <div class="conf-row">
                <span>Sender number:</span>
                <strong>{{ formPhone() }}</strong>
              </div>
            </div>

            <div class="sheet-actions">
              <button type="button" class="btn-primary pill-btn full-width" (click)="closeRechargeSheet()">
                Back to wallet
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .rs-page-container {
      max-width: 680px;
      margin: 0 auto;
      padding: 16px;
      color: #1e293b;
      font-family: inherit;
    }

    /* Top Nav */
    .top-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 56px;
      padding: 0 0.5rem;
      border-radius: 18px;
      margin-bottom: 20px;
    }
    .wtb-hamburger {
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 12px;
      cursor: pointer;
    }
    .wtb-hamburger:hover { background: #f1f5f9; }

    /* Balance Hero Card (Matches Screenshot media_1795498137335_068f528b.png) */
    .balance-hero-card {
      background: #ffffff;
      border-radius: 24px;
      padding: 1.5rem;
      margin-bottom: 1rem;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04);
    }
    .bhc-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
    }
    .bhc-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .bhc-coin-icon {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #ecfccb; /* lime light tint */
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .bhc-label {
      font-size: 1rem;
      font-weight: 700;
      color: #0f172a;
    }
    .bhc-info-btn {
      background: transparent;
      border: none;
      cursor: pointer;
      display: grid;
      place-items: center;
      padding: 4px;
      border-radius: 50%;
    }
    .bhc-info-btn:hover { background: #f1f5f9; }

    .balance-tooltip-card {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 12px;
      padding: 10px 14px;
      margin-bottom: 1rem;
    }
    .balance-tooltip-card p {
      margin: 0;
      font-size: 0.82rem;
      color: #166534;
      line-height: 1.45;
    }

    .bhc-amount-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      margin-bottom: 0.35rem;
    }
    .bhc-amount-text {
      font-size: 2.25rem;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -1px;
    }
    .bhc-chevron {
      display: grid;
      place-items: center;
    }

    .bhc-bonuses-row {
      font-size: 0.85rem;
      color: #64748b;
      font-weight: 600;
      margin-bottom: 1.25rem;
    }

    .btn-topup-hero {
      width: 100%;
      min-height: 48px;
      border-radius: 999px;
      border: none;
      background: #a3e635; /* Lime-green button matching screenshot */
      color: #0f172a;
      font-size: 1rem;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(163, 230, 53, 0.45);
      transition: all 0.2s ease;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .btn-topup-hero:hover {
      background: #84cc16;
      transform: translateY(-1px);
    }

    /* 5B. PAYMENT METHODS CARD */
    .payment-methods-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 1.15rem 1.25rem;
      margin-bottom: 1rem;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }
    .pmc-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
    }
    .pmc-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .pmc-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: #f1f5f9;
      display: grid;
      place-items: center;
    }
    .pmc-title {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
    }
    .pmc-chevron {
      display: grid;
      place-items: center;
      transition: transform 0.2s ease;
    }
    .pmc-chevron.rotated {
      transform: rotate(90deg);
    }

    .pmc-expanded-details {
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid #f1f5f9;
    }
    .ep-acc-pill {
      background: #f8fafc;
      border: 1.5px dashed #cbd5e1;
      border-radius: 14px;
      padding: 0.85rem 1rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .ep-acc-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ep-acc-info small {
      font-size: 0.70rem;
      font-weight: 700;
      color: #15803d;
      text-transform: uppercase;
    }
    .ep-acc-info strong {
      font-size: 1.15rem;
      color: #0f172a;
      letter-spacing: 0.5px;
    }
    .ep-acc-title {
      font-size: 0.75rem;
      color: #64748b;
    }
    .btn-copy-num {
      min-height: 38px;
      padding: 0 14px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      font-weight: 700;
      font-size: 0.78rem;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-copy-num:hover {
      background: #f1f5f9;
      border-color: #94a3b8;
    }
    .back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: #475569;
      text-decoration: none;
      font-weight: 500;
      font-size: 0.95rem;
      padding: 8px 12px;
      border-radius: 9999px;
      background: rgba(255, 255, 255, 0.7);
      backdrop-filter: blur(8px);
      transition: background 0.2s;
    }
    .back-link:hover {
      background: rgba(255, 255, 255, 0.95);
      color: #0f172a;
    }
    .page-title {
      font-size: 1.25rem;
      font-weight: 700;
      margin: 0;
      color: #0f172a;
    }
    .refresh-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      border-radius: 9999px;
      border: 1px solid rgba(226, 232, 240, 0.8);
      background: rgba(255, 255, 255, 0.8);
      cursor: pointer;
      color: #475569;
      transition: all 0.2s;
    }
    .refresh-btn:hover {
      background: #ffffff;
      color: #12b76a;
    }
    .spinning {
      animation: spin 1s linear infinite;
    }
    @keyframes spin {
      100% { transform: rotate(360deg); }
    }

    /* Toast */
    .toast-banner {
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #065f46;
      padding: 12px 16px;
      border-radius: 12px;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.9rem;
    }
    .toast-banner.toast-error {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }
    .close-toast {
      background: none;
      border: none;
      font-size: 1.2rem;
      cursor: pointer;
      color: inherit;
    }

    /* Glass Cards */
    .glass-card {
      background: rgba(255, 255, 255, 0.85);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.6);
      box-shadow: 0 8px 32px 0 rgba(18, 183, 106, 0.08);
      border-radius: 20px;
      padding: 24px;
      margin-bottom: 20px;
    }

    /* Balance Hero Card */
    .balance-hero-card {
      background: linear-gradient(135deg, rgba(255, 255, 255, 0.95), rgba(240, 253, 244, 0.85));
      border: 1px solid rgba(18, 183, 106, 0.2);
    }
    .balance-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;
    }
    .balance-label {
      font-size: 0.875rem;
      font-weight: 600;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .status-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 0.78rem;
      font-weight: 600;
    }
    .status-chip.chip-active {
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
    }
    .status-chip.chip-low {
      background: #fffbeb;
      color: #b45309;
      border: 1px solid #fde68a;
    }
    .status-chip.chip-blocked {
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 9999px;
      background: currentColor;
    }
    .balance-display-row {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 8px;
    }
    .currency-prefix {
      font-size: 1.4rem;
      font-weight: 700;
      color: #047857;
    }
    .balance-figure {
      font-size: 2.8rem;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.02em;
      line-height: 1;
    }
    .balance-subtext {
      margin: 0 0 20px 0;
      font-size: 0.875rem;
      color: #64748b;
    }
    .balance-subtext strong {
      color: #334155;
    }
    .actions-row {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }
    .pill-btn {
      min-height: 44px;
      border-radius: 9999px;
      padding: 10px 20px;
      font-size: 0.95rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.2s ease;
      text-decoration: none;
      border: none;
    }
    .btn-primary {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }
    .btn-primary:hover:not(:disabled) {
      background: #0ea35c;
      transform: translateY(-1px);
    }
    .btn-primary:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .btn-secondary {
      background: rgba(241, 245, 249, 0.9);
      color: #334155;
      border: 1px solid #cbd5e1;
    }
    .btn-secondary:hover {
      background: #e2e8f0;
      color: #0f172a;
    }
    .full-width {
      width: 100%;
    }

    /* Fee Info Banner */
    .fee-info-banner {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 18px 20px;
      background: rgba(240, 253, 244, 0.6);
      border: 1px solid rgba(167, 243, 208, 0.8);
    }
    .fee-icon-circle {
      width: 40px;
      height: 40px;
      border-radius: 9999px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.15);
    }
    .fee-text-col {
      flex: 1;
    }
    .fee-title {
      display: block;
      font-size: 0.95rem;
      color: #065f46;
      margin-bottom: 4px;
    }
    .fee-desc {
      margin: 0;
      font-size: 0.84rem;
      color: #047857;
      line-height: 1.45;
    }

    /* Section Cards */
    .section-card {
      padding: 20px 24px;
    }
    .section-head {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 16px;
    }
    .section-head-split {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
      flex-wrap: wrap;
      gap: 12px;
    }
    .section-heading {
      font-size: 1.1rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }
    .badge-count {
      padding: 2px 8px;
      border-radius: 9999px;
      background: #e2e8f0;
      color: #475569;
      font-size: 0.75rem;
      font-weight: 600;
    }

    /* Segmented Tabs */
    .segmented-tabs {
      display: flex;
      background: #f1f5f9;
      border-radius: 9999px;
      padding: 3px;
    }
    .tab-pill {
      background: none;
      border: none;
      padding: 6px 14px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 600;
      color: #64748b;
      cursor: pointer;
      transition: all 0.2s;
    }
    .tab-pill.active {
      background: #ffffff;
      color: #0f172a;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
    }

    /* Top-ups list */
    .topups-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .topup-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 14px;
      background: #f8fafc;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
    }
    .topup-left {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .topup-amount {
      font-weight: 700;
      color: #059669;
      font-size: 0.95rem;
    }
    .topup-tid {
      font-size: 0.78rem;
      color: #64748b;
      font-family: monospace;
    }
    .topup-date {
      font-size: 0.74rem;
      color: #94a3b8;
    }
    .topup-note {
      font-size: 0.75rem;
      color: #b91c1c;
      margin-top: 2px;
    }
    .req-status-badge {
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 600;
    }
    .req-status-badge.status-pending {
      background: #fffbeb;
      color: #b45309;
      border: 1px solid #fde68a;
    }
    .req-status-badge.status-approved {
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
    }
    .req-status-badge.status-rejected {
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }

    /* Ledger Rows */
    .transactions-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tx-row {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(248, 250, 252, 0.8);
      border: 1px solid #f1f5f9;
      transition: background 0.2s;
    }
    .tx-row:hover {
      background: #f8fafc;
    }
    .tx-icon-col {
      width: 38px;
      height: 38px;
      border-radius: 9999px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .tx-icon-col.commission {
      background: #fee2e2;
      color: #ef4444;
    }
    .tx-icon-col.topup {
      background: #dcfce7;
      color: #12b76a;
    }
    .tx-icon-col.adjustment {
      background: #e0f2fe;
      color: #0284c7;
    }
    .tx-details-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .tx-desc {
      font-size: 0.9rem;
      font-weight: 600;
      color: #1e293b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tx-meta {
      font-size: 0.78rem;
      color: #64748b;
    }
    .tx-amount-col {
      font-size: 0.95rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .tx-amount-col.negative {
      color: #dc2626;
    }
    .tx-amount-col.positive {
      color: #059669;
    }

    /* Loading / Empty States */
    .loading-state, .empty-state {
      padding: 32px 16px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      color: #64748b;
      font-size: 0.9rem;
    }
    .spinner-sm {
      width: 28px;
      height: 28px;
      border: 3px solid #e2e8f0;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    .empty-icon-circle {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .empty-message {
      margin: 0;
    }
    .empty-btn {
      font-size: 0.85rem;
      padding: 6px 16px;
    }

    /* Modal / Bottom Sheet */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.4);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
    }
    .recharge-sheet {
      background: #ffffff;
      border-radius: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.2);
      width: 100%;
      max-width: 480px;
      padding: 24px;
      animation: slideUp 0.25s ease-out;
    }
    @keyframes slideUp {
      from { transform: translateY(20px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    .sheet-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
    }
    .sheet-title {
      font-size: 1.2rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
    }
    .close-sheet-btn {
      background: none;
      border: none;
      cursor: pointer;
      color: #64748b;
      padding: 4px;
      border-radius: 9999px;
    }
    .close-sheet-btn:hover {
      background: #f1f5f9;
      color: #0f172a;
    }

    /* Step Indicators */
    .steps-progress-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid #f1f5f9;
    }
    .step-indicator {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.75rem;
      font-weight: 600;
      color: #94a3b8;
    }
    .step-indicator.active {
      color: #12b76a;
    }
    .step-indicator.done {
      color: #059669;
    }
    .step-num {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #e2e8f0;
      color: #475569;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
    }
    .step-indicator.active .step-num {
      background: #12b76a;
      color: #ffffff;
    }
    .step-indicator.done .step-num {
      background: #059669;
      color: #ffffff;
    }
    .step-line {
      flex: 1;
      height: 2px;
      background: #e2e8f0;
      margin: 0 8px;
    }
    .step-line.filled {
      background: #12b76a;
    }

    /* Step 1 Styles */
    .ep-badge-row {
      margin-bottom: 14px;
    }
    .ep-logo-pill {
      display: inline-block;
      padding: 4px 12px;
      background: #00ab4e;
      color: #ffffff;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 700;
    }
    .ep-account-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 16px;
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ep-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ep-lbl {
      font-size: 0.75rem;
      color: #64748b;
      text-transform: uppercase;
      font-weight: 600;
      letter-spacing: 0.05em;
    }
    .ep-val-copy-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .ep-val {
      font-size: 1.15rem;
      color: #0f172a;
      font-family: monospace;
    }
    .copy-btn {
      min-height: 32px;
      padding: 4px 12px;
      font-size: 0.8rem;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      color: #334155;
    }
    .copy-btn:hover {
      background: #f1f5f9;
    }
    .ep-instructions {
      font-size: 0.88rem;
      color: #475569;
      line-height: 1.5;
      margin-bottom: 24px;
    }

    /* Step 2 Form */
    .recharge-form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .form-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .input-label {
      font-size: 0.85rem;
      font-weight: 600;
      color: #334155;
    }
    .required {
      color: #dc2626;
    }
    .quick-amounts-row {
      display: flex;
      gap: 6px;
      margin-bottom: 4px;
      flex-wrap: wrap;
    }
    .chip-btn {
      padding: 6px 12px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      font-size: 0.8rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      transition: all 0.2s;
    }
    .chip-btn.selected, .chip-btn:hover {
      background: #ecfdf5;
      border-color: #12b76a;
      color: #047857;
    }
    .text-input {
      min-height: 44px;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      padding: 10px 14px;
      font-size: 0.95rem;
      outline: none;
      transition: border 0.2s;
    }
    .text-input:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }
    .input-err {
      color: #dc2626;
      font-size: 0.78rem;
    }
    .input-hint {
      color: #64748b;
      font-size: 0.78rem;
    }
    .form-err-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 0.85rem;
    }
    .dual-actions {
      display: flex;
      gap: 10px;
    }
    .dual-actions .submit-btn {
      flex: 1;
    }

    /* Compulsory EasyPaisa Screenshot Upload Styles */
    .screenshot-preview-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      align-items: flex-start;
      margin-top: 6px;
    }
    .screenshot-img {
      max-width: 100%;
      height: 140px;
      border-radius: 12px;
      object-fit: cover;
      border: 1px solid #e2e8f0;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    }
    .btn-change-image {
      min-height: 40px;
      padding: 0 14px;
      border-radius: 9999px;
      border: 1px solid #12b76a;
      background: #ecfdf3;
      color: #027a48;
      font-size: 0.82rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .upload-dropzone {
      border: 2px dashed #cbd5e1;
      border-radius: 12px;
      padding: 20px 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      background: #f8fafc;
      cursor: pointer;
      transition: all 0.2s ease;
      text-align: center;
      margin-top: 6px;
    }
    .upload-dropzone:hover {
      border-color: #12b76a;
      background: #f0fdf4;
    }
    .upload-title {
      font-size: 0.88rem;
      font-weight: 600;
      color: #1e293b;
    }
    .upload-hint {
      font-size: 0.75rem;
      color: #64748b;
    }

    /* Step 3 Confirmation */
    .confirmation-step {
      text-align: center;
      padding: 12px 0;
    }
    .success-icon-circle {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: #ecfdf5;
      border: 2px solid #a7f3d0;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 16px auto;
    }
    .conf-title {
      font-size: 1.15rem;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 8px 0;
    }
    .conf-message {
      font-size: 0.9rem;
      color: #475569;
      margin: 0 0 20px 0;
      line-height: 1.45;
    }
    .conf-receipt {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 14px;
      margin-bottom: 24px;
      text-align: left;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 0.88rem;
    }
    .conf-row {
      display: flex;
      justify-content: space-between;
    }
    .conf-row span {
      color: #64748b;
    }
    .conf-row strong {
      color: #0f172a;
    }

    /* Mobile First Bottom Sheet Rule */
    @media (max-width: 480px) {
      .modal-backdrop {
        align-items: flex-end;
        padding: 0;
      }
      .recharge-sheet {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
        max-height: 90vh;
        overflow-y: auto;
      }
    }
  `]
})
export class DriverWalletComponent implements OnInit, OnDestroy {
  private driverService = inject(DriverService);
  private signalr = inject(SignalRService);
  private drawerService = inject(DrawerService);

  readonly wallet = signal<DriverWalletSummary | null>(null);
  readonly rechargeInfo = signal<RechargeInfo | null>(null);
  readonly topUpRequests = signal<TopUpRequest[]>([]);
  readonly transactions = signal<DriverWalletTransaction[]>([]);

  readonly loading = signal<boolean>(false);
  readonly loadingLedger = signal<boolean>(false);
  readonly submitting = signal<boolean>(false);

  readonly toastMessage = signal<string | null>(null);
  readonly toastIsError = signal<boolean>(false);

  readonly ledgerFilter = signal<'all' | 'Commission' | 'TopUp'>('all');

  readonly showBalanceTooltip = signal<boolean>(false);
  readonly showPaymentMethodsDetails = signal<boolean>(false);

  // Recharge Sheet State
  readonly showRechargeSheet = signal<boolean>(false);
  readonly rechargeStep = signal<1 | 2 | 3>(1);
  readonly copied = signal<boolean>(false);

  readonly formAmount = signal<number>(500);
  readonly formPhone = signal<string>('');
  readonly formTid = signal<string>('');
  readonly formError = signal<string | null>(null);
  readonly screenshotFile = signal<File | null>(null);
  readonly screenshotPreview = signal<string | null>(null);
  readonly screenshotError = signal<string | null>(null);

  private subs: Subscription[] = [];

  openDrawer(): void {
    this.drawerService.open();
  }

  toggleBalanceTooltip(): void {
    this.showBalanceTooltip.update(v => !v);
  }

  togglePaymentMethods(): void {
    this.showPaymentMethodsDetails.update(v => !v);
  }

  ngOnInit(): void {
    this.loadAll();
    this.setupSignalR();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadAll(): void {
    this.loading.set(true);
    this.driverService.getWallet().subscribe({
      next: res => {
        if (res.success && res.data) {
          this.wallet.set(res.data);
        }
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });

    this.driverService.getRechargeInfo().subscribe({
      next: res => {
        if (res.success && res.data) {
          this.rechargeInfo.set(res.data);
        }
      }
    });

    this.driverService.getTopUpRequests().subscribe({
      next: res => {
        if (res.success && res.data) {
          this.topUpRequests.set(res.data);
        }
      }
    });

    this.loadTransactions();
  }

  loadTransactions(): void {
    this.loadingLedger.set(true);
    const filter = this.ledgerFilter() === 'all' ? undefined : this.ledgerFilter();
    this.driverService.getWalletTransactions(filter).subscribe({
      next: res => {
        if (res.success && res.data) {
          this.transactions.set(res.data);
        }
        this.loadingLedger.set(false);
      },
      error: () => this.loadingLedger.set(false)
    });
  }

  private setupSignalR(): void {
    // Listen for real-time wallet balance changes
    this.subs.push(
      this.signalr.driverWalletUpdated$.subscribe(data => {
        if (data) {
          this.showToast(`Wallet balance updated: PKR ${data.balance}`);
          this.loadAll();
        }
      })
    );

    this.subs.push(
      this.signalr.walletUpdated$.subscribe(data => {
        if (data) {
          this.showToast(`Wallet balance updated: PKR ${data.balance}`);
          this.loadAll();
        }
      })
    );

    this.subs.push(
      this.signalr.topUpApproved$.subscribe(data => {
        this.showToast(`Your EasyPaisa top-up of PKR ${data.amount} was approved!`);
        this.loadAll();
      })
    );

    this.subs.push(
      this.signalr.topUpRejected$.subscribe(data => {
        this.showToast(`Your top-up was rejected: ${data.reason || 'Verification failed'}`, true);
        this.loadAll();
      }),
      this.signalr.rideCompleted$.subscribe(() => this.loadAll()),
      this.signalr.rideHistoryUpdated$.subscribe(() => this.loadAll())
    );
  }

  setFilter(filter: 'all' | 'Commission' | 'TopUp'): void {
    this.ledgerFilter.set(filter);
    this.loadTransactions();
  }

  filteredTransactions(): DriverWalletTransaction[] {
    const list = this.transactions();
    const filter = this.ledgerFilter();
    if (filter === 'all') return list;
    return list.filter(t => t.type === filter);
  }

  statusChipText(): string {
    const w = this.wallet();
    if (!w) return 'Active';
    if (!w.canAcceptRides || w.balance <= 0) return 'Recharge required — you cannot accept rides';
    if (w.lowBalance) return 'Low balance';
    return 'Active';
  }

  statusChipClass(): string {
    const w = this.wallet();
    if (!w) return 'chip-active';
    if (!w.canAcceptRides || w.balance <= 0) return 'chip-blocked';
    if (w.lowBalance) return 'chip-low';
    return 'chip-active';
  }

  openRechargeSheet(): void {
    this.rechargeStep.set(1);
    this.formError.set(null);
    this.screenshotError.set(null);
    this.screenshotFile.set(null);
    this.screenshotPreview.set(null);
    this.copied.set(false);
    this.showRechargeSheet.set(true);
  }

  closeRechargeSheet(): void {
    this.showRechargeSheet.set(false);
    this.screenshotFile.set(null);
    this.screenshotPreview.set(null);
    this.screenshotError.set(null);
  }

  onScreenshotSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      this.screenshotError.set('Image size must be less than 5 MB.');
      this.screenshotFile.set(null);
      this.screenshotPreview.set(null);
      return;
    }

    this.screenshotError.set(null);
    this.screenshotFile.set(file);

    const reader = new FileReader();
    reader.onload = () => {
      this.screenshotPreview.set(reader.result as string);
    };
    reader.readAsDataURL(file);
  }

  copyNumber(num: string): void {
    navigator.clipboard.writeText(num);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  isValidPhone(phone: string): boolean {
    return /^03\d{9}$/.test(phone);
  }

  submitRecharge(): void {
    if (this.formAmount() < 200) {
      this.formError.set('Minimum top-up amount is PKR 200.');
      return;
    }
    if (!this.isValidPhone(this.formPhone())) {
      this.formError.set('Enter a valid 11-digit number (03XXXXXXXXX).');
      return;
    }
    if (!this.formTid().trim()) {
      this.formError.set('Transaction ID is required.');
      return;
    }
    if (!this.screenshotFile()) {
      this.screenshotError.set('Payment screenshot is required.');
      return;
    }

    this.submitting.set(true);
    this.formError.set(null);
    this.screenshotError.set(null);

    const formData = new FormData();
    formData.append('amount', this.formAmount().toString());
    formData.append('senderPhone', this.formPhone().trim());
    formData.append('transactionId', this.formTid().trim());
    formData.append('screenshot', this.screenshotFile()!);

    this.driverService.submitTopUpRequest(formData).subscribe({
      next: res => {
        this.submitting.set(false);
        if (res.success) {
          this.rechargeStep.set(3);
          this.driverService.getTopUpRequests().subscribe(r => {
            if (r.success && r.data) this.topUpRequests.set(r.data);
          });
        } else {
          this.formError.set(res.message || 'Submission failed. Please check your details.');
        }
      },
      error: err => {
        this.submitting.set(false);
        this.formError.set(err.error?.message || 'Server error submitting top-up request.');
      }
    });
  }

  showToast(msg: string, isError = false): void {
    this.toastMessage.set(msg);
    this.toastIsError.set(isError);
    setTimeout(() => this.toastMessage.set(null), 5000);
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  formatDate(d: string): string {
    if (!d) return '';
    try {
      const dt = new Date(d);
      return dt.toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return d;
    }
  }
}