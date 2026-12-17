import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DrawerService } from '../../core/services/drawer.service';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';

@Component({
  selector: 'app-driver-performance',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="driver-perf-page">
      <!-- 4A. TOP BAR (Height 56px) -->
      <header class="dp-top-bar glass">
        <button
          type="button"
          class="dp-icon-btn"
          (click)="openDrawer()"
          aria-label="Open menu"
          title="Open menu"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round">
            <line x1="4" y1="6" x2="20" y2="6"></line>
            <line x1="4" y1="12" x2="20" y2="12"></line>
            <line x1="4" y1="18" x2="20" y2="18"></line>
          </svg>
        </button>

        <h1 class="dp-page-title">Performance</h1>

        <div class="dp-top-spacer"></div>
      </header>

      <!-- 4B. FUEL VOUCHERS / PRIZE CAROUSEL CARD (MATCHES SCREENSHOT media_1795498141079_5a1b3d19.jpg) -->
      <section class="prize-carousel-card">
        <div class="pcc-header">
          <span class="pcc-title">Get Platinum to win prizes</span>
        </div>
        <div class="pcc-content">
          <div class="voucher-box">
            <div class="voucher-icon-wrap">
              <!-- Gas Pump / Fuel Nozzle Graphic -->
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 22V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v17"></path>
                <path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"></path>
                <path d="M7 10h2"></path>
              </svg>
            </div>
            <div class="voucher-details">
              <strong>20,000 PKR - Fuel Vouchers</strong>
              <small>290 prizes</small>
            </div>
          </div>

          <div class="voucher-box secondary-v">
            <div class="voucher-icon-wrap lime-bg">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#15803d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2v20"></path>
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
              </svg>
            </div>
            <div class="voucher-details">
              <strong>10,000 PKR Bonus</strong>
              <small>150 prizes</small>
            </div>
          </div>
        </div>
      </section>

      <!-- 4C. TODAY'S INCOME CARD (MATCHES SCREENSHOT media_1795498141079_5a1b3d19.jpg) -->
      <section class="perf-card glass">
        <!-- Today's Income Header -->
        <div class="card-clickable-header" routerLink="/driver/my-rides">
          <span class="cch-label">Today's income</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        </div>

        <div class="bold-income-display">
          <span class="income-num">PKR{{ todayEarnings() | number:'1.0-0' }}</span>
        </div>

        <!-- Add Daily Goal Pill Button -->
        @if (dailyGoal() <= 0) {
          <button type="button" class="btn-add-daily-goal" (click)="openGoalModal()">
            <span class="plus-sign">+</span>
            <span>Add daily goal</span>
          </button>
        } @else {
          <div class="daily-goal-progress-wrap" (click)="openGoalModal()">
            <div class="dgp-labels">
              <span class="dgp-target">Daily Goal: PKR {{ dailyGoal() | number:'1.0-0' }}</span>
              <span class="dgp-pct">{{ goalPercent() }}%</span>
            </div>
            <div class="dgp-track">
              <div class="dgp-fill" [style.width.%]="goalPercent()"></div>
            </div>
            <div class="dgp-footer">
              <small>PKR {{ todayEarnings() }} / PKR {{ dailyGoal() }} earned today</small>
              <small class="dgp-edit">Edit goal ›</small>
            </div>
          </div>
        }

        <!-- Wallet balance row -->
        <div class="income-sub-row">
          <div class="isr-left">
            <div class="isr-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                <line x1="2" y1="10" x2="22" y2="10"></line>
              </svg>
            </div>
            <div class="isr-text">
              <strong class="isr-val">PKR{{ walletBalance() | number:'1.2-2' }}</strong>
              <small class="isr-sub">Wallet balance</small>
            </div>
          </div>
          <a routerLink="/driver/wallet" class="btn-topup-pill">
            Top up
          </a>
        </div>

        <!-- Bonuses row -->
        <div class="income-sub-row" (click)="showBonusesInfo.set(true)">
          <div class="isr-left">
            <div class="isr-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
            </div>
            <div class="isr-text">
              <strong class="isr-val">0</strong>
              <small class="isr-sub">Bonuses</small>
            </div>
          </div>
          <span class="row-chevron">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </span>
        </div>

        <!-- 4D. PLATFORM COMMISSION ROW (5% platform fee deducted) -->
        <div class="income-sub-row" (click)="toggleCommissionDetails()">
          <div class="isr-left">
            <div class="isr-icon fee-icon">
              <app-rs-icon name="percent" [size]="18" color="#12b76a"></app-rs-icon>
            </div>
            <div class="isr-text">
              <strong class="isr-val">PKR {{ totalCommissionPaid() | number:'1.0-0' }}</strong>
              <small class="isr-sub">5% platform fee deducted</small>
            </div>
          </div>
          <span class="row-chevron">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </span>
        </div>

        @if (showCommissionDetails()) {
          <div class="commission-breakdown-card">
            <div class="cbd-head">
              <strong>Transparent 5% Platform Model</strong>
            </div>
            <p>We only deduct 5% after a ride is completed. Cancelled rides have no fee.</p>
            <div class="cbd-stats">
              <div class="cbd-item">
                <small>Gross Fare</small>
                <span>PKR {{ grossFare() | number:'1.0-0' }}</span>
              </div>
              <div class="cbd-item">
                <small>5% Platform Fee</small>
                <span class="fee-red">-PKR {{ totalCommissionPaid() | number:'1.0-0' }}</span>
              </div>
              <div class="cbd-item">
                <small>Net Earnings</small>
                <span class="fee-green">PKR {{ netEarnings() | number:'1.0-0' }}</span>
              </div>
            </div>
          </div>
        }
      </section>

      <!-- 4E. METRICS STRIP & GROWTH ROWS -->
      <section class="perf-card glass metrics-strip-card">
        <h3 class="section-title">Performance metrics</h3>
        <div class="kpi-strip">
          <div class="kpi-cell">
            <span class="kpi-num star-color">★ {{ rating().toFixed(2) }}</span>
            <small class="kpi-lbl">Rating</small>
          </div>
          <div class="kpi-divider"></div>
          <div class="kpi-cell">
            <span class="kpi-num">{{ completionRate() }}%</span>
            <small class="kpi-lbl">Completion</small>
          </div>
          <div class="kpi-divider"></div>
          <div class="kpi-cell">
            <span class="kpi-num">{{ acceptanceRate() }}%</span>
            <small class="kpi-lbl">Acceptance</small>
          </div>
        </div>

        <!-- 7-day mini trend visual -->
        <div class="mini-trend-box">
          <div class="mtb-label">Last 7 days commuter income</div>
          <div class="mtb-bars">
            <div class="mtb-bar-col" *ngFor="let day of weeklyTrend">
              <div class="mtb-bar" [style.height.%]="day.height"></div>
              <small>{{ day.day }}</small>
            </div>
          </div>
        </div>
      </section>

      <!-- GROWTH ROWS (MATCHES SCREENSHOT media_1795498141079_5a1b3d19.jpg) -->
      <section class="perf-card glass list-card">
        <!-- Invite Friends Row -->
        <div class="list-nav-row" (click)="showInviteModal.set(true)">
          <div class="lnr-left">
            <div class="lnr-icon gift-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 12 20 22 4 22 4 12"></polyline>
                <rect x="2" y="7" width="20" height="5"></rect>
                <line x1="12" y1="22" x2="12" y2="7"></line>
                <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
                <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
              </svg>
            </div>
            <span class="lnr-title">Invite friends</span>
          </div>
          <span class="row-chevron">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </span>
        </div>

        <!-- Achievements Row -->
        <div class="list-nav-row" (click)="showAchievementsModal.set(true)">
          <div class="lnr-left">
            <div class="lnr-icon flag-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
                <line x1="4" y1="22" x2="4" y2="15"></line>
              </svg>
            </div>
            <span class="lnr-title">Achievements</span>
          </div>
          <span class="row-chevron">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </span>
        </div>
      </section>

      <!-- DAILY GOAL MODAL -->
      @if (showGoalModal()) {
        <div class="modal-scrim" (click)="showGoalModal.set(false)">
          <div class="modal-sheet glass" (click)="$event.stopPropagation()">
            <div class="ms-head">
              <h3>Set your daily goal</h3>
              <button type="button" class="ms-close-btn" (click)="showGoalModal.set(false)">✕</button>
            </div>
            <p class="ms-sub">Track your daily income progress and receive bonuses when target is hit.</p>

            <div class="goal-input-wrap">
              <span class="currency-prefix">PKR</span>
              <input
                type="number"
                class="goal-input"
                [(ngModel)]="tempGoal"
                placeholder="2000"
                min="500"
                step="500"
              />
            </div>

            <div class="quick-chips">
              <button type="button" class="chip" (click)="tempGoal = 1500">1,500</button>
              <button type="button" class="chip" (click)="tempGoal = 2500">2,500</button>
              <button type="button" class="chip" (click)="tempGoal = 4000">4,000</button>
              <button type="button" class="chip" (click)="tempGoal = 6000">6,000</button>
            </div>

            <div class="ms-btns">
              <button type="button" class="pill-btn primary" (click)="saveGoal()">Save goal</button>
              <button type="button" class="pill-btn secondary" (click)="showGoalModal.set(false)">Cancel</button>
            </div>
          </div>
        </div>
      }

      <!-- INVITE FRIENDS MODAL -->
      @if (showInviteModal()) {
        <div class="modal-scrim" (click)="showInviteModal.set(false)">
          <div class="modal-sheet glass" (click)="$event.stopPropagation()">
            <div class="ms-head">
              <h3>Invite friends &amp; earn</h3>
              <button type="button" class="ms-close-btn" (click)="showInviteModal.set(false)">✕</button>
            </div>
            <p class="ms-sub">Share your referral link with fellow commuter drivers in Islamabad &amp; Rawalpindi. Earn PKR 500 wallet credit when they complete 5 rides.</p>
            <div class="ref-code-box">
              <span class="ref-label">Your Referral Code</span>
              <strong class="ref-code">{{ referralCode }}</strong>
              <button type="button" class="copy-btn" (click)="copyReferral()">{{ copiedText() }}</button>
            </div>
            <button type="button" class="pill-btn primary full" (click)="showInviteModal.set(false)">Done</button>
          </div>
        </div>
      }

      <!-- ACHIEVEMENTS MODAL -->
      @if (showAchievementsModal()) {
        <div class="modal-scrim" (click)="showAchievementsModal.set(false)">
          <div class="modal-sheet glass" (click)="$event.stopPropagation()">
            <div class="ms-head">
              <h3>Driver achievements</h3>
              <button type="button" class="ms-close-btn" (click)="showAchievementsModal.set(false)">✕</button>
            </div>
            <div class="achieve-list">
              <div class="achieve-row done">
                <span class="achieve-badge">✓</span>
                <div>
                  <strong>First 10 Rides</strong>
                  <small>Completed early commuter milestones</small>
                </div>
              </div>
              <div class="achieve-row done">
                <span class="achieve-badge">✓</span>
                <div>
                  <strong>5-Star Commuter Streak</strong>
                  <small>15 consecutive 5.0 ratings</small>
                </div>
              </div>
              <div class="achieve-row">
                <span class="achieve-badge lock">🔒</span>
                <div>
                  <strong>Century Hero</strong>
                  <small>Complete 100 rides on RideShare.pk</small>
                </div>
              </div>
            </div>
            <button type="button" class="pill-btn secondary full" (click)="showAchievementsModal.set(false)">Close</button>
          </div>
        </div>
      }

      <!-- Passenger Feedback Card -->
      <section class="glass" style="margin-top:12px;padding:16px;border-radius:18px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h2 style="margin:0;font-size:1rem;font-weight:700;color:#0f172a;">Passenger feedback</h2>
          <span style="font-size:12px;font-weight:600;color:#12b76a;">{{ reviews().length }} recent</span>
        </div>
        @if (reviews().length === 0) {
          <p style="margin:0;font-size:13px;color:#64748b;">No reviews yet. Passenger ratings will show up here.</p>
        } @else {
          <div style="display:flex;flex-direction:column;gap:10px;">
            @for (rev of reviews(); track rev.id) {
              <div style="padding:12px;border-radius:12px;background:rgba(248,250,252,0.9);border:1px solid #e2e8f0;">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                  <strong style="font-size:13px;color:#0f172a;">{{ rev.passengerFirstName || 'Passenger' }}</strong>
                  <span style="display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;color:#b45309;">
                    <app-rs-icon name="star" [size]="14" color="#f59e0b"></app-rs-icon>
                    {{ rev.stars }}/5
                  </span>
                </div>
                <p style="margin:0;font-size:13px;color:#334155;line-height:1.4;">{{ rev.comment }}</p>
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      min-height: 100%;
      background: #f8fafc;
      color: #0f172a;
      font-family: var(--rs-font, system-ui, -apple-system, sans-serif);
      padding-bottom: 2rem;
    }

    .driver-perf-page {
      max-width: 680px;
      margin: 0 auto;
      padding: 0.5rem 0.65rem;
    }

    /* 4A. TOP BAR (Height 56px) */
    .dp-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 56px;
      padding: 0 0.5rem;
      border-radius: 18px;
      margin-bottom: 0.75rem;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(14px);
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.05);
      border: 1px solid rgba(226, 232, 240, 0.8);
    }

    .dp-icon-btn {
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: none;
      background: transparent;
      border-radius: 12px;
      cursor: pointer;
    }
    .dp-icon-btn:hover { background: #f1f5f9; }

    .dp-page-title {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .dp-top-spacer { width: 44px; }

    /* 4B. PRIZE CAROUSEL CARD (MATCHES SCREENSHOT media_1795498141079_5a1b3d19.jpg) */
    .prize-carousel-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 1.1rem 1.15rem;
      margin-bottom: 0.75rem;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }
    .pcc-header {
      margin-bottom: 0.85rem;
    }
    .pcc-title {
      font-size: 0.92rem;
      font-weight: 800;
      color: #334155;
    }
    .pcc-content {
      display: flex;
      gap: 12px;
      overflow-x: auto;
      padding-bottom: 4px;
      scrollbar-width: none;
    }
    .pcc-content::-webkit-scrollbar { display: none; }

    .voucher-box {
      flex: 0 0 240px;
      background: #f8fafc;
      border-radius: 16px;
      padding: 0.85rem;
      display: flex;
      align-items: center;
      gap: 12px;
      border: 1px solid #e2e8f0;
    }
    .voucher-icon-wrap {
      width: 52px;
      height: 52px;
      border-radius: 14px;
      background: #bef264; /* Lime green graphic */
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .voucher-icon-wrap.lime-bg {
      background: #a7f3d0;
    }
    .voucher-details {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .voucher-details strong {
      font-size: 0.85rem;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.25;
    }
    .voucher-details small {
      font-size: 0.72rem;
      color: #64748b;
      font-weight: 600;
    }

    /* 4C. TODAY'S INCOME CARD */
    .perf-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 1.25rem;
      margin-bottom: 0.75rem;
      border: 1px solid #e2e8f0;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.04);
    }

    .card-clickable-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      margin-bottom: 0.35rem;
    }
    .cch-label {
      font-size: 0.88rem;
      font-weight: 700;
      color: #64748b;
    }

    .bold-income-display {
      margin-bottom: 0.85rem;
    }
    .income-num {
      font-size: 2.15rem;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -1px;
    }

    /* Add Daily Goal Pill Button */
    .btn-add-daily-goal {
      width: 100%;
      min-height: 46px;
      background: #f1f5f9;
      border: none;
      border-radius: 999px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 0.90rem;
      font-weight: 700;
      color: #0f172a;
      cursor: pointer;
      transition: background 0.15s ease;
      margin-bottom: 1.15rem;
    }
    .btn-add-daily-goal:hover { background: #e2e8f0; }
    .plus-sign { font-size: 1.1rem; font-weight: 800; }

    /* Daily Goal Progress Bar */
    .daily-goal-progress-wrap {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 0.85rem;
      margin-bottom: 1.15rem;
      cursor: pointer;
    }
    .dgp-labels {
      display: flex;
      justify-content: space-between;
      font-size: 0.82rem;
      font-weight: 800;
      margin-bottom: 6px;
    }
    .dgp-target { color: #0f172a; }
    .dgp-pct { color: #12b76a; }
    .dgp-track {
      height: 8px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .dgp-fill {
      height: 100%;
      background: #12b76a;
      border-radius: 999px;
      transition: width 0.4s ease;
    }
    .dgp-footer {
      display: flex;
      justify-content: space-between;
      margin-top: 5px;
      font-size: 0.72rem;
      color: #64748b;
    }
    .dgp-edit { color: #12b76a; font-weight: 700; }

    /* SUB ROWS (Wallet balance, bonuses, commission) */
    .income-sub-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.95rem 0;
      border-top: 1px solid #f1f5f9;
      cursor: pointer;
    }
    .isr-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .isr-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .isr-icon.fee-icon {
      background: #ecfdf5;
    }
    .isr-text {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .isr-val {
      font-size: 0.98rem;
      font-weight: 800;
      color: #0f172a;
    }
    .isr-sub {
      font-size: 0.75rem;
      color: #64748b;
    }

    .btn-topup-pill {
      min-height: 40px;
      padding: 0 16px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #0f172a;
      font-size: 0.85rem;
      font-weight: 700;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease;
    }
    .btn-topup-pill:hover { background: #e2e8f0; }

    .commission-breakdown-card {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 14px;
      padding: 0.9rem;
      margin-top: 0.5rem;
    }
    .cbd-head strong { font-size: 0.85rem; color: #15803d; }
    .cbd-head p, .commission-breakdown-card p {
      font-size: 0.76rem;
      color: #166534;
      margin: 4px 0 8px;
      line-height: 1.4;
    }
    .cbd-stats {
      display: flex;
      justify-content: space-between;
      border-top: 1px solid #dcfce7;
      padding-top: 8px;
    }
    .cbd-item {
      display: flex;
      flex-direction: column;
    }
    .cbd-item small { font-size: 0.68rem; color: #15803d; font-weight: 600; }
    .cbd-item span { font-size: 0.85rem; font-weight: 800; }
    .fee-red { color: #dc2626; }
    .fee-green { color: #15803d; }

    /* 4E. METRICS STRIP */
    .metrics-strip-card .section-title {
      font-size: 0.95rem;
      font-weight: 800;
      margin: 0 0 0.85rem;
    }
    .kpi-strip {
      display: flex;
      align-items: center;
      justify-content: space-around;
      background: #f8fafc;
      border-radius: 14px;
      padding: 0.85rem 0.5rem;
      border: 1px solid #e2e8f0;
      margin-bottom: 1rem;
    }
    .kpi-cell {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }
    .kpi-num {
      font-size: 1.15rem;
      font-weight: 900;
      color: #0f172a;
    }
    .kpi-num.star-color { color: #f59e0b; }
    .kpi-lbl {
      font-size: 0.72rem;
      color: #64748b;
      font-weight: 600;
    }
    .kpi-divider {
      width: 1px;
      height: 28px;
      background: #e2e8f0;
    }

    .mini-trend-box {
      border-top: 1px solid #f1f5f9;
      padding-top: 0.85rem;
    }
    .mtb-label {
      font-size: 0.75rem;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 8px;
    }
    .mtb-bars {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      height: 60px;
      padding: 0 4px;
    }
    .mtb-bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      flex: 1;
    }
    .mtb-bar {
      width: 16px;
      background: linear-gradient(180deg, #12b76a, #059669);
      border-radius: 4px 4px 0 0;
      min-height: 4px;
    }
    .mtb-bar-col small {
      font-size: 0.65rem;
      color: #94a3b8;
    }

    /* GROWTH ROWS */
    .list-card {
      padding: 0.4rem 1.15rem;
    }
    .list-nav-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1rem 0;
      border-bottom: 1px solid #f1f5f9;
      cursor: pointer;
    }
    .list-nav-row:last-child { border-bottom: none; }
    .lnr-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .lnr-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: grid;
      place-items: center;
    }
    .lnr-title {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* MODAL */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      z-index: 1050;
      display: grid;
      place-items: center;
      padding: 1rem;
    }
    .modal-sheet {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border-radius: 20px;
      padding: 1.5rem;
      box-shadow: 0 20px 40px rgba(15, 23, 42, 0.18);
    }
    .ms-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.5rem;
    }
    .ms-head h3 { font-size: 1.15rem; font-weight: 800; margin: 0; }
    .ms-close-btn {
      background: transparent;
      border: none;
      font-size: 1.1rem;
      cursor: pointer;
      color: #64748b;
    }
    .ms-sub { font-size: 0.85rem; color: #64748b; margin-bottom: 1rem; line-height: 1.45; }

    .goal-input-wrap {
      display: flex;
      align-items: center;
      background: #f8fafc;
      border: 1.5px solid #cbd5e1;
      border-radius: 12px;
      padding: 0 12px;
      margin-bottom: 0.85rem;
    }
    .currency-prefix {
      font-size: 0.92rem;
      font-weight: 800;
      color: #64748b;
      margin-right: 6px;
    }
    .goal-input {
      flex: 1;
      height: 44px;
      border: none;
      background: transparent;
      font-size: 1.25rem;
      font-weight: 800;
      color: #0f172a;
      outline: none;
    }
    .quick-chips {
      display: flex;
      gap: 8px;
      margin-bottom: 1.25rem;
    }
    .chip {
      flex: 1;
      min-height: 36px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      font-size: 0.78rem;
      font-weight: 700;
      color: #334155;
      cursor: pointer;
    }
    .chip:hover { background: #f1f5f9; }

    .ms-btns {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pill-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 1.25rem;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
      text-decoration: none;
      border: none;
    }
    .pill-btn.primary { background: #12b76a; color: #fff; }
    .pill-btn.primary:hover { background: #0ea35c; }
    .pill-btn.secondary { background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; }
    .pill-btn.full { width: 100%; }

    .ref-code-box {
      background: #f0fdf4;
      border: 1.5px dashed #86efac;
      border-radius: 14px;
      padding: 1rem;
      text-align: center;
      margin-bottom: 1.25rem;
    }
    .ref-label { font-size: 0.75rem; color: #15803d; font-weight: 700; text-transform: uppercase; }
    .ref-code { display: block; font-size: 1.6rem; font-weight: 900; color: #0f172a; letter-spacing: 2px; margin: 4px 0 8px; }
    .copy-btn {
      min-height: 34px;
      padding: 0 14px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #fff;
      font-weight: 700;
      font-size: 0.78rem;
      cursor: pointer;
    }

    .achieve-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 1.25rem;
    }
    .achieve-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 10px;
      border-radius: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
    }
    .achieve-row.done {
      background: #f0fdf4;
      border-color: #bbf7d0;
    }
    .achieve-badge {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: #12b76a;
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 900;
    }
    .achieve-badge.lock {
      background: #e2e8f0;
      color: #64748b;
    }
  `]
})
export class DriverPerformanceComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private drawerService = inject(DrawerService);
  private router = inject(Router);
  private signalR = inject(SignalRService);
  private subs: Subscription[] = [];
  private api = environment.apiUrl;

  todayEarnings = signal<number>(0);
  dailyGoal = signal<number>(2500);
  tempGoal: number = 2500;
  walletBalance = signal<number>(33.31);
  totalCommissionPaid = signal<number>(95);
  rating = signal<number>(5.0);
  completionRate = signal<number>(98);
  acceptanceRate = signal<number>(94);
  reviews = signal<any[]>([]);

  showCommissionDetails = signal<boolean>(false);
  showGoalModal = signal<boolean>(false);
  showBonusesInfo = signal<boolean>(false);
  showInviteModal = signal<boolean>(false);
  showAchievementsModal = signal<boolean>(false);
  referralCode = 'RS-COMMUTER-77';
  copiedText = signal<string>('Copy code');

  weeklyTrend = [
    { day: 'Mon', height: 40 },
    { day: 'Tue', height: 65 },
    { day: 'Wed', height: 85 },
    { day: 'Thu', height: 50 },
    { day: 'Fri', height: 95 },
    { day: 'Sat', height: 70 },
    { day: 'Sun', height: 30 }
  ];

  goalPercent = computed(() => {
    if (this.dailyGoal() <= 0) return 0;
    const pct = Math.round((this.todayEarnings() / this.dailyGoal()) * 100);
    return Math.min(100, Math.max(0, pct));
  });

  grossFare = computed(() => {
    if (this.totalCommissionPaid() > 0) {
      return Math.round(this.totalCommissionPaid() / 0.05);
    }
    return Math.round(this.todayEarnings() > 0 ? this.todayEarnings() * 1.05 : 0);
  });

  netEarnings = computed(() => {
    return Math.max(0, this.grossFare() - this.totalCommissionPaid());
  });

  ngOnInit(): void {
    this.loadPerformanceData();
    this.loadWallet();
    this.signalR.connect().catch(() => {});
    this.subs.push(
      this.signalR.rideHistoryUpdated$.subscribe(() => {
        this.loadPerformanceData();
        this.loadWallet();
      }),
      this.signalR.rideCompleted$.subscribe(() => {
        this.loadPerformanceData();
        this.loadWallet();
      }),
      this.signalR.rideRated$.subscribe(() => {
        this.loadPerformanceData();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
  }

  openDrawer(): void {
    this.drawerService.open();
  }

  loadPerformanceData(): void {
    this.http.get<any>(`${this.api}/drivers/me/performance?range=week`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d) {
          if (d.averageRating) this.rating.set(d.averageRating);
          if (d.acceptanceRate) this.acceptanceRate.set(d.acceptanceRate);
          if (d.completedRides && (d.completedRides + (d.cancelledRides || 0)) > 0) {
            const comp = Math.round((d.completedRides / (d.completedRides + (d.cancelledRides || 0))) * 100);
            this.completionRate.set(comp);
          }
          if (d.platformFeesPaid) this.totalCommissionPaid.set(d.platformFeesPaid);
          if (d.grossEarnings !== undefined) {
            this.todayEarnings.set(d.grossEarnings);
          }
          if (Array.isArray(d.reviews)) {
            this.reviews.set(d.reviews);
          }
        }
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/driver/stats`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d?.todayEarned !== undefined) {
          this.todayEarnings.set(d.todayEarned);
        }
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/driver/settings`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (d?.dailyGoal) {
          this.dailyGoal.set(d.dailyGoal);
          this.tempGoal = d.dailyGoal;
        }
      },
      error: () => {}
    });
  }

  loadWallet(): void {
    this.http.get<any>(`${this.api}/drivers/me/wallet`).subscribe({
      next: (res) => {
        const w = res?.data ?? res;
        if (w?.balance !== undefined) {
          this.walletBalance.set(w.balance);
        }
        if (w?.totalCommissionPaid !== undefined) {
          this.totalCommissionPaid.set(w.totalCommissionPaid);
        }
      },
      error: () => {}
    });
  }

  toggleCommissionDetails(): void {
    this.showCommissionDetails.update(v => !v);
  }

  openGoalModal(): void {
    this.tempGoal = this.dailyGoal() || 2500;
    this.showGoalModal.set(true);
  }

  saveGoal(): void {
    if (this.tempGoal > 0) {
      this.http.put(`${this.api}/driver/daily-goal`, { goalAmount: this.tempGoal }).subscribe({
        next: () => {
          this.dailyGoal.set(this.tempGoal);
          this.showGoalModal.set(false);
        },
        error: () => {
          this.dailyGoal.set(this.tempGoal);
          this.showGoalModal.set(false);
        }
      });
    }
  }

  copyReferral(): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(this.referralCode);
      this.copiedText.set('Copied!');
      setTimeout(() => this.copiedText.set('Copy code'), 2500);
    }
  }
}
