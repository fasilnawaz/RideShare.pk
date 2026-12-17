import { Component, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { RsIconComponent } from '../../shared/rs-icon.component';

interface FaqItem {
  id: number;
  question: string;
  answer: string;
  category: string;
  highlight?: boolean;
}

@Component({
  selector: 'app-faq',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="faq-page-viewport">
      <div class="faq-container">
        <!-- Back Navigation & Title -->
        <div class="header-nav">
          <button type="button" class="back-btn" (click)="goBack()">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
            <span>Back</span>
          </button>
        </div>

        <div class="faq-hero">
          <div class="hero-badge">
            <app-rs-icon name="help-circle" [size]="16" color="#12b76a"></app-rs-icon>
            <span>Help Center</span>
          </div>
          <h1 class="page-title">Help &amp; FAQs</h1>
          <p class="page-subtitle">
            Quick answers about rides, fares, and safety.
          </p>

          <!-- Search Bar -->
          <div class="search-box">
            <app-rs-icon name="search" [size]="18" color="#94a3b8"></app-rs-icon>
            <input
              type="text"
              class="search-input"
              [(ngModel)]="searchQuery"
              placeholder="Search help topics or keywords..."
            />
            <button
              *ngIf="searchQuery.trim()"
              type="button"
              class="clear-btn"
              (click)="searchQuery = ''"
            >
              ✕
            </button>
          </div>
        </div>

        <!-- FAQ Accordion List -->
        <div class="accordion-list">
          <div
            *ngFor="let item of filteredFaqs(); let i = index"
            class="faq-card"
            [class.open]="openId === item.id"
            [class.emergency]="item.highlight"
          >
            <button
              type="button"
              class="faq-header"
              (click)="toggle(item.id)"
              [attr.aria-expanded]="openId === item.id"
            >
              <div class="q-content">
                <span class="q-cat" *ngIf="item.category">{{ item.category }}</span>
                <span class="q-title">{{ item.question }}</span>
              </div>
              <span class="chevron" [class.rotated]="openId === item.id">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/>
                </svg>
              </span>
            </button>

            <div class="faq-body" *ngIf="openId === item.id">
              <p class="faq-answer-text">{{ item.answer }}</p>
            </div>
          </div>

          <!-- Empty search result -->
          <div *ngIf="filteredFaqs().length === 0" class="empty-state">
            <app-rs-icon name="search" [size]="36" color="#cbd5e1"></app-rs-icon>
            <h3>No matching questions found</h3>
            <p>Try searching for different keywords or reach out to our team directly.</p>
          </div>
        </div>

        <!-- Contact Support Footer Card -->
        <div class="support-cta-card">
          <div class="cta-info">
            <div class="cta-icon-wrap">
              <app-rs-icon name="headset" [size]="24" color="#12b76a"></app-rs-icon>
            </div>
            <div>
              <h3 class="cta-title">Still need help?</h3>
              <p class="cta-desc">Our dedicated support team is available 24/7 to assist you.</p>
            </div>
          </div>
          <button type="button" class="btn-support" (click)="goToSupport()">
            Get help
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
      padding: 1.5rem 1rem 3.5rem;
    }
    .faq-page-viewport {
      display: flex;
      justify-content: center;
      width: 100%;
    }
    .faq-container {
      width: 100%;
      max-width: 680px;
    }
    .header-nav {
      margin-bottom: 1rem;
    }
    .back-btn {
      background: transparent;
      border: none;
      font-size: 0.95rem;
      font-weight: 600;
      color: #475569;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0.4rem 0.6rem;
      border-radius: 8px;
      transition: all 0.15s ease;
    }
    .back-btn:hover {
      background: rgba(0, 0, 0, 0.05);
      color: #0f172a;
    }
    .faq-hero {
      text-align: center;
      margin-bottom: 2rem;
    }
    .hero-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #e8faf3;
      color: #12b76a;
      font-size: 0.8rem;
      font-weight: 700;
      padding: 4px 12px;
      border-radius: 999px;
      margin-bottom: 0.75rem;
      border: 1px solid rgba(18, 183, 106, 0.25);
    }
    .page-title {
      font-size: 1.85rem;
      font-weight: 900;
      color: #0f172a;
      margin: 0 0 0.5rem;
      letter-spacing: -0.02em;
    }
    .page-subtitle {
      font-size: 0.95rem;
      color: #64748b;
      margin: 0 auto 1.5rem;
      max-width: 520px;
      line-height: 1.5;
    }
    .search-box {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      border-radius: 999px;
      padding: 0.6rem 1.1rem;
      max-width: 520px;
      margin: 0 auto;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .search-box:focus-within {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.12);
    }
    .search-input {
      border: none;
      outline: none;
      font-size: 0.92rem;
      color: #1e293b;
      width: 100%;
      background: transparent;
    }
    .clear-btn {
      background: none;
      border: none;
      font-size: 0.9rem;
      color: #94a3b8;
      cursor: pointer;
      padding: 0 4px;
    }
    .clear-btn:hover { color: #475569; }

    /* Accordion List */
    .accordion-list {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      margin-bottom: 2rem;
    }
    .faq-card {
      background: #ffffff;
      border: 1px solid #eef2f6;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
      transition: all 0.2s ease;
    }
    .faq-card:hover {
      border-color: #cbd5e1;
    }
    .faq-card.open {
      border-color: rgba(18, 183, 106, 0.4);
      box-shadow: 0 6px 20px rgba(18, 183, 106, 0.08);
    }
    .faq-card.emergency.open {
      border-color: rgba(239, 68, 68, 0.4);
      box-shadow: 0 6px 20px rgba(239, 68, 68, 0.08);
    }
    .faq-header {
      width: 100%;
      text-align: left;
      background: none;
      border: none;
      padding: 1.1rem 1.25rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      cursor: pointer;
    }
    .q-content {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .q-cat {
      font-size: 0.72rem;
      font-weight: 700;
      color: #12b76a;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .emergency .q-cat {
      color: #dc2626;
    }
    .q-title {
      font-size: 1rem;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.4;
    }
    .chevron {
      color: #94a3b8;
      display: inline-flex;
      transition: transform 0.2s ease;
      flex-shrink: 0;
    }
    .chevron.rotated {
      transform: rotate(180deg);
      color: #12b76a;
    }
    .emergency .chevron.rotated {
      color: #dc2626;
    }
    .faq-body {
      padding: 0 1.25rem 1.25rem;
      border-top: 1px solid #f1f5f9;
      animation: fadeIn 0.2s ease;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .faq-answer-text {
      margin: 0.85rem 0 0;
      font-size: 0.92rem;
      color: #475569;
      line-height: 1.6;
    }

    /* Empty state */
    .empty-state {
      background: #ffffff;
      border-radius: 16px;
      padding: 2.5rem 1.5rem;
      text-align: center;
      border: 1px dashed #cbd5e1;
    }
    .empty-state h3 {
      font-size: 1.05rem;
      font-weight: 700;
      color: #1e293b;
      margin: 0.75rem 0 0.25rem;
    }
    .empty-state p {
      font-size: 0.88rem;
      color: #64748b;
      margin: 0;
    }

    /* Support CTA Card */
    .support-cta-card {
      background: #ffffff;
      border-radius: 18px;
      padding: 1.4rem 1.5rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1.25rem;
      border: 1px solid #eef2f6;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05);
      flex-wrap: wrap;
    }
    .cta-info {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 240px;
      flex: 1;
    }
    .cta-icon-wrap {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: #e8faf3;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .cta-title {
      font-size: 1rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 2px;
    }
    .cta-desc {
      font-size: 0.84rem;
      color: #64748b;
      margin: 0;
    }
    .btn-support {
      background: #12b76a;
      color: #ffffff;
      border: none;
      padding: 0.65rem 1.4rem;
      font-size: 0.92rem;
      font-weight: 700;
      border-radius: 999px;
      cursor: pointer;
      min-height: 44px;
      transition: all 0.15s ease;
      white-space: nowrap;
    }
    .btn-support:hover {
      background: #0ea25d;
      transform: translateY(-1px);
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.3);
    }
  `]
})
export class FaqComponent {
  private router = inject(Router);

  searchQuery = '';
  openId: number | null = 1; // Open first question by default

  faqs: FaqItem[] = [
    {
      id: 1,
      category: 'Fares & Payments',
      question: 'How does shared commute fare calculation work?',
      answer: 'Fares are based on standard route distance and corridor capacity. Fuel and car costs are shared equally among riders traveling along the same corridor.'
    },
    {
      id: 2,
      category: 'Rides & Scheduling',
      question: 'How do I cancel or reschedule an active ride?',
      answer: 'Navigate to your History page, locate your active ride card at the top, and tap "Cancel ride". Please cancel at least 30 minutes in advance so other commuters can plan.'
    },
    {
      id: 3,
      category: 'Safety & Preferences',
      question: 'What is the Women-Only commute filter?',
      answer: 'Female drivers and passengers can select "Women only" in their booking filter to ensure they are matched exclusively with verified female commuter peers.'
    },
    {
      id: 4,
      category: 'Emergency & Safety',
      question: 'What should I do in an emergency?',
      answer: 'Tap the SOS button in the top bar immediately. This instantly broadcasts your coordinates to our safety dispatch and provides one-tap connection to Police 15 and Rescue 1122.',
      highlight: true
    }
  ];

  filteredFaqs = computed(() => {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.faqs;
    return this.faqs.filter(
      item =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  });

  toggle(id: number): void {
    this.openId = this.openId === id ? null : id;
  }

  goToSupport(): void {
    this.router.navigate(['/app/support']);
  }

  goBack(): void {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      this.router.navigate(['/app/find-ride']);
    }
  }
}
