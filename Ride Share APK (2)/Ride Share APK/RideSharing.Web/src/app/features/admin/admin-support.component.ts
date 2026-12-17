import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { environment } from '../../../environments/environment';

export interface SupportTicketItem {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  subject: string;
  message: string;
  status: string; // 'New', 'Open', 'InProgress', 'Resolved'
  adminNotes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface FaqItemModel {
  id: string;
  question: string;
  answer: string;
  category: string;
  displayOrder: number;
  isActive: boolean;
  highlight: boolean;
}

@Component({
  selector: 'app-admin-support',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    <div class="support-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip">Communications</span>
            <span class="section-chip green">Live Inquiries Sync</span>
          </div>
          <h1 class="page-title">Support &amp; FAQ Manager</h1>
          <p class="page-sub">Reply to support tickets and manage FAQs.</p>
        </div>

        <div class="header-nav-tabs">
          <button
            type="button"
            class="header-tab-pill"
            [class.active]="activeTab() === 'tickets'"
            (click)="activeTab.set('tickets')"
          >
            <app-rs-icon name="headset" [size]="16"></app-rs-icon>
            <span>Support tickets ({{ newTicketsCount() }})</span>
          </button>
          <button
            type="button"
            class="header-tab-pill"
            [class.active]="activeTab() === 'faq'"
            (click)="activeTab.set('faq')"
          >
            <app-rs-icon name="help-circle" [size]="16"></app-rs-icon>
            <span>FAQ knowledge base</span>
          </button>
        </div>
      </div>

      <!-- ════════════════════════════════════════════════════════ -->
      <!-- TAB 1: SUPPORT TICKETS -->
      <!-- ════════════════════════════════════════════════════════ -->
      @if (activeTab() === 'tickets') {
        <!-- Summary KPI Strip -->
        <div class="kpi-strip">
          <div class="kpi-card">
            <div class="kpi-icon-wrap grey">
              <app-rs-icon name="headset" [size]="20" color="#475569"></app-rs-icon>
            </div>
            <div class="kpi-content">
              <span class="kpi-label">Total tickets</span>
              <strong class="kpi-val">{{ tickets().length }}</strong>
            </div>
          </div>
          <div class="kpi-card" [class.highlight]="newTicketsCount() > 0">
            <div class="kpi-icon-wrap amber">
              <app-rs-icon name="clock" [size]="20" color="#d97706"></app-rs-icon>
            </div>
            <div class="kpi-content">
              <span class="kpi-label">New / Open</span>
              <strong class="kpi-val">{{ newTicketsCount() }}</strong>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon-wrap blue">
              <app-rs-icon name="navigation" [size]="20" color="#2563eb"></app-rs-icon>
            </div>
            <div class="kpi-content">
              <span class="kpi-label">In progress</span>
              <strong class="kpi-val">{{ inProgressCount() }}</strong>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-icon-wrap green">
              <app-rs-icon name="check" [size]="20" color="#12b76a"></app-rs-icon>
            </div>
            <div class="kpi-content">
              <span class="kpi-label">Resolved</span>
              <strong class="kpi-val">{{ resolvedCount() }}</strong>
            </div>
          </div>
        </div>

        <!-- Single-Row Toolbar -->
        <div class="toolbar-card">
          <div class="search-box">
            <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
            <input
              type="text"
              [(ngModel)]="searchTicketQuery"
              placeholder="Search by subject, user, phone, or issue..."
              class="search-input"
            />
            @if (searchTicketQuery) {
              <button type="button" class="clear-btn" (click)="searchTicketQuery = ''">
                <app-rs-icon name="x" [size]="14" color="#64748b"></app-rs-icon>
              </button>
            }
          </div>

          <div class="status-tab-strip">
            <button
              type="button"
              class="filter-pill"
              [class.active]="ticketStatusFilter() === 'All'"
              (click)="ticketStatusFilter.set('All')"
            >
              All ({{ tickets().length }})
            </button>
            <button
              type="button"
              class="filter-pill amber"
              [class.active]="ticketStatusFilter() === 'Open'"
              (click)="ticketStatusFilter.set('Open')"
            >
              Open ({{ newTicketsCount() }})
            </button>
            <button
              type="button"
              class="filter-pill blue"
              [class.active]="ticketStatusFilter() === 'InProgress'"
              (click)="ticketStatusFilter.set('InProgress')"
            >
              In progress ({{ inProgressCount() }})
            </button>
            <button
              type="button"
              class="filter-pill green"
              [class.active]="ticketStatusFilter() === 'Resolved'"
              (click)="ticketStatusFilter.set('Resolved')"
            >
              Resolved ({{ resolvedCount() }})
            </button>
          </div>
        </div>

        <!-- Tickets List -->
        <div class="tickets-container">
          @if (loadingTickets()) {
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
          } @else if (filteredTickets().length === 0) {
            <div class="empty-state">
              <app-rs-icon name="headset" [size]="48" color="#cbd5e1"></app-rs-icon>
              <h3>No support tickets in this queue</h3>
              <p>All inquiries in this view have been attended to.</p>
            </div>
          } @else {
            @for (t of filteredTickets(); track t.id) {
              <div class="ticket-card" [class.is-resolved]="t.status === 'Resolved'">
                <!-- Ticket Top Bar -->
                <div class="ticket-top">
                  <div class="ticket-status-group">
                    <span class="status-badge" [ngClass]="getTicketStatusClass(t.status)">
                      {{ getTicketStatusLabel(t.status) }}
                    </span>
                    <strong class="ticket-subject">{{ t.subject }}</strong>
                  </div>
                  <span class="ticket-timestamp">{{ t.createdAt | date:'medium' }}</span>
                </div>

                <!-- User Meta Row -->
                <div class="ticket-user-meta">
                  <div class="user-info">
                    <app-rs-icon name="users" [size]="14" color="#64748b"></app-rs-icon>
                    <span class="user-name">{{ t.userName || 'Commuter' }}</span>
                    @if (t.userPhone) {
                      <span class="meta-dot">·</span>
                      <a [href]="'tel:' + t.userPhone" class="phone-link">
                        <app-rs-icon name="phone" [size]="12" color="#12b76a"></app-rs-icon>
                        <span>{{ t.userPhone }}</span>
                      </a>
                    }
                    @if (t.userEmail) {
                      <span class="meta-dot">·</span>
                      <span class="user-email">{{ t.userEmail }}</span>
                    }
                  </div>

                  <div class="status-quick-switch">
                    @if (t.status !== 'InProgress' && t.status !== 'Resolved') {
                      <button
                        type="button"
                        class="quick-btn blue"
                        (click)="updateStatus(t.id, 'InProgress')"
                      >
                        Mark in progress
                      </button>
                    }
                    @if (t.status !== 'Resolved') {
                      <button
                        type="button"
                        class="quick-btn green"
                        (click)="updateStatus(t.id, 'Resolved')"
                      >
                        Mark resolved
                      </button>
                    }
                  </div>
                </div>

                <!-- User Message -->
                <div class="ticket-message-box">
                  <p class="message-text">{{ t.message }}</p>
                </div>

                <!-- Previous Admin Reply if exists -->
                @if (t.adminNotes) {
                  <div class="admin-reply-display">
                    <div class="reply-header">
                      <app-rs-icon name="check" [size]="14" color="#12b76a"></app-rs-icon>
                      <strong>Official support reply:</strong>
                      @if (t.resolvedAt) {
                        <span class="reply-time">Sent {{ t.resolvedAt | date:'short' }}</span>
                      }
                    </div>
                    <p class="reply-content">{{ t.adminNotes }}</p>
                  </div>
                }

                <!-- Inline Reply Composer (Hidden for Resolved/Closed tickets) -->
                @if (t.status !== 'Resolved' && t.status !== 'Closed') {
                  <div class="reply-composer-strip">
                    <div class="composer-input-wrap">
                      <textarea
                        rows="2"
                        [(ngModel)]="replyTexts[t.id]"
                        placeholder="Write an official reply to the user..."
                        class="reply-textarea"
                      ></textarea>
                    </div>
                    <button
                      type="button"
                      class="send-reply-btn"
                      [disabled]="!replyTexts[t.id]?.trim()"
                      (click)="sendReply(t.id)"
                    >
                      <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                      <span>Reply &amp; resolve</span>
                    </button>
                  </div>
                }
              </div>
            }
          }
        </div>
      }

      <!-- ════════════════════════════════════════════════════════ -->
      <!-- TAB 2: FAQ MANAGER (DYNAMIC CMS) -->
      <!-- ════════════════════════════════════════════════════════ -->
      @if (activeTab() === 'faq') {
        <!-- FAQ Action Top Bar -->
        <div class="faq-top-bar">
          <div class="category-filter-chips">
            @for (cat of faqCategories; track cat) {
              <button
                type="button"
                class="category-chip"
                [class.active]="selectedFaqCategory() === cat"
                (click)="selectedFaqCategory.set(cat)"
              >
                {{ cat }}
              </button>
            }
          </div>

          <button type="button" class="btn-create-faq" (click)="openAddFaqModal()">
            <app-rs-icon name="plus" [size]="16" color="#ffffff"></app-rs-icon>
            <span>Add FAQ</span>
          </button>
        </div>

        <!-- FAQ Items Grid / List -->
        <div class="faq-items-list">
          @if (loadingFaq()) {
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
          } @else if (filteredFaqs().length === 0) {
            <div class="empty-state">
              <app-rs-icon name="help-circle" [size]="48" color="#cbd5e1"></app-rs-icon>
              <h3>No FAQ items in this category</h3>
              <p>Click "Add FAQ" to publish helpful guides for passengers and drivers.</p>
              <button type="button" class="btn-clear" (click)="openAddFaqModal()">Add FAQ</button>
            </div>
          } @else {
            @for (faq of filteredFaqs(); track faq.id) {
              <div class="faq-card" [class.is-inactive]="!faq.isActive">
                <div class="faq-card-header">
                  <div class="faq-meta-left">
                    <span class="faq-order-badge">#{{ faq.displayOrder }}</span>
                    <span class="faq-category-badge">{{ faq.category }}</span>
                    @if (faq.highlight) {
                      <span class="faq-highlight-badge">Featured</span>
                    }
                    @if (!faq.isActive) {
                      <span class="faq-inactive-badge">Hidden</span>
                    }
                  </div>

                  <div class="faq-actions-group">
                    <button type="button" class="btn-reorder" (click)="reorderFaq(faq, -1)" title="Move up">
                      ↑
                    </button>
                    <button type="button" class="btn-reorder" (click)="reorderFaq(faq, 1)" title="Move down">
                      ↓
                    </button>
                    <button type="button" class="btn-edit-faq" (click)="openEditFaqModal(faq)">
                      <app-rs-icon name="edit" [size]="14" color="#027a48"></app-rs-icon>
                      <span>Edit</span>
                    </button>
                    <button type="button" class="btn-delete-faq" (click)="deleteFaq(faq.id)">
                      <app-rs-icon name="trash" [size]="14" color="#dc2626"></app-rs-icon>
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                <div class="faq-card-body">
                  <h3 class="faq-question">{{ faq.question }}</h3>
                  <p class="faq-answer">{{ faq.answer }}</p>
                </div>
              </div>
            }
          }
        </div>
      }

      <!-- FAQ Add / Edit Modal -->
      @if (showFaqModal()) {
        <div class="modal-backdrop" (click)="showFaqModal.set(false)">
          <div class="modal-card" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon green">
                <app-rs-icon name="help-circle" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <h3 class="modal-title">{{ editingFaqId ? 'Edit FAQ Item' : 'Create New FAQ Item' }}</h3>
            </div>

            <div class="modal-form-content">
              <div class="input-field">
                <label class="field-label">Question</label>
                <input
                  type="text"
                  [(ngModel)]="faqForm.question"
                  placeholder="e.g. How does the 5% platform commission work?"
                  class="form-input"
                />
              </div>

              <div class="field-row">
                <div class="input-field flex-1">
                  <label class="field-label">Category</label>
                  <select [(ngModel)]="faqForm.category" class="form-select">
                    <option value="General">General</option>
                    <option value="Booking & Fares">Booking &amp; Fares</option>
                    <option value="Payments & Top-ups">Payments &amp; Top-ups</option>
                    <option value="Safety & SOS">Safety &amp; SOS</option>
                    <option value="Driver & Fleet">Driver &amp; Fleet</option>
                  </select>
                </div>

                <div class="input-field width-100">
                  <label class="field-label">Display Order</label>
                  <input
                    type="number"
                    [(ngModel)]="faqForm.displayOrder"
                    class="form-input"
                    min="1"
                  />
                </div>
              </div>

              <div class="input-field">
                <label class="field-label">Detailed Answer</label>
                <textarea
                  rows="4"
                  [(ngModel)]="faqForm.answer"
                  placeholder="Provide a clear, sentence case answer for commuters and drivers..."
                  class="form-textarea"
                ></textarea>
              </div>

              <div class="field-toggles">
                <label class="checkbox-label">
                  <input type="checkbox" [(ngModel)]="faqForm.isActive" />
                  <span>Visible to public in app</span>
                </label>
                <label class="checkbox-label">
                  <input type="checkbox" [(ngModel)]="faqForm.highlight" />
                  <span>Highlight on top (Featured)</span>
                </label>
              </div>
            </div>

            <div class="modal-actions">
              <button type="button" class="btn-cancel" (click)="showFaqModal.set(false)">
                Cancel
              </button>
              <button
                type="button"
                class="btn-save"
                [disabled]="!faqForm.question.trim() || !faqForm.answer.trim()"
                (click)="saveFaqItem()"
              >
                {{ editingFaqId ? 'Save changes' : 'Publish FAQ item' }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .support-page {
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-width: 1400px;
      margin: 0 auto;
    }

    .badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .section-chip.green {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .page-title {
      font-size: 1.5rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.02em;
    }

    .page-sub {
      color: #64748b;
      font-size: 0.88rem;
      margin: 4px 0 0 0;
    }

    .header-nav-tabs {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .header-tab-pill {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 9999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 0.82rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .header-tab-pill.active {
      background: #12b76a;
      color: #ffffff;
      border-color: #12b76a;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
    }

    /* KPI Strip */
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
    }

    .kpi-card {
      background: rgba(255, 255, 255, 0.95);
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 14px 18px;
      display: flex;
      align-items: center;
      gap: 14px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .kpi-card.highlight {
      border-color: #fde68a;
      background: #fffbeb;
    }

    .kpi-icon-wrap {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .kpi-icon-wrap.grey { background: #f8fafc; border: 1px solid #e2e8f0; }
    .kpi-icon-wrap.amber { background: #fef3c7; border: 1px solid #fde68a; }
    .kpi-icon-wrap.blue { background: #eff6ff; border: 1px solid #bfdbfe; }
    .kpi-icon-wrap.green { background: #ecfdf3; border: 1px solid #a6f4c5; }

    .kpi-content {
      display: flex;
      flex-direction: column;
    }

    .kpi-label {
      font-size: 0.78rem;
      color: #64748b;
      font-weight: 600;
    }

    .kpi-val {
      font-size: 1.35rem;
      font-weight: 800;
      color: #0f172a;
    }

    /* Toolbar Card */
    .toolbar-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 12px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    .search-box {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 8px 16px;
      flex: 1;
      min-width: 260px;
      max-width: 440px;
      min-height: 44px;
      box-sizing: border-box;
    }

    .search-input {
      flex: 1;
      border: none;
      background: none;
      outline: none;
      font-size: 0.86rem;
      color: #0f172a;
    }

    .clear-btn {
      background: none;
      border: none;
      padding: 4px;
      cursor: pointer;
    }

    .status-tab-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
    }

    .filter-pill {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.15s ease;
    }

    .filter-pill.active {
      background: #0f172a;
      color: #ffffff;
      border-color: #0f172a;
    }

    .filter-pill.amber.active {
      background: #d97706;
      border-color: #d97706;
      color: #ffffff;
    }

    .filter-pill.blue.active {
      background: #2563eb;
      border-color: #2563eb;
      color: #ffffff;
    }

    .filter-pill.green.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    /* Tickets List */
    .tickets-container {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .ticket-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .ticket-card.is-resolved {
      opacity: 0.85;
      background: #fafafa;
    }

    .ticket-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .ticket-status-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .status-badge {
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 9999px;
    }

    .status-badge.open {
      background: #fef3c7;
      color: #b45309;
      border: 1px solid #fde68a;
    }

    .status-badge.progress {
      background: #eff6ff;
      color: #1d4ed8;
      border: 1px solid #bfdbfe;
    }

    .status-badge.resolved {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .ticket-subject {
      font-size: 1.05rem;
      color: #0f172a;
    }

    .ticket-timestamp {
      font-size: 0.78rem;
      color: #64748b;
    }

    .ticket-user-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 8px;
      border-bottom: 1px solid #f1f5f9;
      flex-wrap: wrap;
      gap: 10px;
    }

    .user-info {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
      color: #475569;
    }

    .user-name {
      font-weight: 700;
      color: #0f172a;
    }

    .meta-dot {
      color: #cbd5e1;
    }

    .phone-link {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: #12b76a;
      text-decoration: none;
      font-weight: 600;
    }

    .user-email {
      color: #64748b;
    }

    .status-quick-switch {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .quick-btn {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 9999px;
      font-size: 0.78rem;
      font-weight: 700;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      border: 1px solid transparent;
    }

    .quick-btn.blue {
      background: #eff6ff;
      color: #2563eb;
      border-color: #bfdbfe;
    }

    .quick-btn.green {
      background: #ecfdf3;
      color: #027a48;
      border-color: #a6f4c5;
    }

    .ticket-message-box {
      background: #f8fafc;
      padding: 12px 16px;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
    }

    .message-text {
      margin: 0;
      font-size: 0.88rem;
      line-height: 1.5;
      color: #334155;
    }

    .admin-reply-display {
      background: #f0fdf4;
      border-left: 3px solid #12b76a;
      padding: 10px 14px;
      border-radius: 0 12px 12px 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .reply-header {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      color: #027a48;
    }

    .reply-time {
      font-size: 0.74rem;
      color: #64748b;
    }

    .reply-content {
      margin: 0;
      font-size: 0.86rem;
      color: #1e293b;
    }

    /* Reply Composer */
    .reply-composer-strip {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 8px;
      width: 100%;
      box-sizing: border-box;
    }

    .composer-input-wrap {
      width: 100%;
      box-sizing: border-box;
    }

    .reply-textarea {
      width: 100%;
      min-height: 64px;
      padding: 10px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      font-size: 0.86rem;
      outline: none;
      box-sizing: border-box;
      resize: vertical;
      font-family: inherit;
    }

    .reply-textarea:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.12);
    }

    .send-reply-btn {
      min-height: 44px;
      width: 100%;
      border-radius: 9999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
      transition: all 0.15s ease;
      box-sizing: border-box;
    }

    .send-reply-btn:disabled {
      background: #94a3b8;
      cursor: not-allowed;
      box-shadow: none;
    }

    /* FAQ Tab Styles */
    .faq-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    .category-filter-chips {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
    }

    .category-chip {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }

    .category-chip.active {
      background: #12b76a;
      color: #ffffff;
      border-color: #12b76a;
    }

    .btn-create-faq {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.82rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
    }

    .faq-items-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .faq-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .faq-card.is-inactive {
      opacity: 0.6;
    }

    .faq-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .faq-meta-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .faq-order-badge {
      font-size: 0.74rem;
      font-weight: 800;
      background: #f1f5f9;
      color: #475569;
      padding: 3px 8px;
      border-radius: 6px;
    }

    .faq-category-badge {
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 9999px;
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .faq-highlight-badge {
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #fffbeb;
      color: #b45309;
      border: 1px solid #fde68a;
    }

    .faq-inactive-badge {
      font-size: 0.74rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #f1f5f9;
      color: #64748b;
    }

    .faq-actions-group {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .btn-reorder {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      cursor: pointer;
      font-weight: 700;
    }

    .btn-edit-faq {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      border: 1px solid #a6f4c5;
      background: #ecfdf3;
      color: #027a48;
      font-size: 0.8rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }

    .btn-delete-faq {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      border: 1px solid #fecdca;
      background: #fef2f2;
      color: #b42318;
      font-size: 0.8rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }

    .faq-card-body {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .faq-question {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: #0f172a;
    }

    .faq-answer {
      margin: 0;
      font-size: 0.88rem;
      line-height: 1.5;
      color: #475569;
    }

    /* Modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(4px);
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .modal-card {
      background: #ffffff;
      border-radius: 20px;
      padding: 24px;
      width: 100%;
      max-width: calc(100vw - 24px);
      width: 520px;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    }

    .modal-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }

    .modal-icon.green {
      width: 40px;
      height: 40px;
      border-radius: 9999px;
      background: #ecfdf3;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .modal-title {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }

    .modal-form-content {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .input-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .field-label {
      font-size: 0.78rem;
      font-weight: 700;
      color: #334155;
    }

    .form-input, .form-select {
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      font-size: 0.86rem;
      outline: none;
      box-sizing: border-box;
      width: 100%;
    }

    .form-input:focus, .form-select:focus, .form-textarea:focus {
      border-color: #12b76a;
    }

    .form-textarea {
      padding: 10px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      font-size: 0.86rem;
      outline: none;
      box-sizing: border-box;
      resize: vertical;
    }

    .field-row {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .flex-1 { flex: 1; }
    .width-100 { width: 100px; }

    .field-toggles {
      display: flex;
      align-items: center;
      gap: 20px;
      padding-top: 4px;
    }

    .checkbox-label {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.82rem;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
    }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 20px;
    }

    .btn-cancel {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-save {
      min-height: 44px;
      padding: 0 22px;
      border-radius: 9999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-save:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .empty-state {
      padding: 40px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .empty-state h3 {
      margin: 0;
      font-size: 1.1rem;
      color: #0f172a;
    }

    .empty-state p {
      margin: 0;
      font-size: 0.86rem;
      color: #64748b;
    }

    .btn-clear {
      margin-top: 10px;
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: 1px solid #12b76a;
      background: #ffffff;
      color: #027a48;
      font-weight: 700;
      cursor: pointer;
    }

    .skeleton-card {
      height: 120px;
      background: #f1f5f9;
      border-radius: 16px;
      animation: pulse 1.5s infinite;
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
  `]
})
export class AdminSupportComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private signalR = inject(SignalRService);

  activeTab = signal<'tickets' | 'faq'>('tickets');

  // Support Tickets State
  loadingTickets = signal(false);
  tickets = signal<SupportTicketItem[]>([]);
  searchTicketQuery = '';
  ticketStatusFilter = signal<string>('All');
  replyTexts: Record<string, string> = {};

  // FAQ State
  loadingFaq = signal(false);
  faqItems = signal<FaqItemModel[]>([]);
  faqCategories = ['All', 'General', 'Booking & Fares', 'Payments & Top-ups', 'Safety & SOS', 'Driver & Fleet'];
  selectedFaqCategory = signal<string>('All');

  // FAQ Add/Edit Modal
  showFaqModal = signal(false);
  editingFaqId: string | null = null;
  faqForm: FaqItemModel = {
    id: '',
    question: '',
    answer: '',
    category: 'General',
    displayOrder: 1,
    isActive: true,
    highlight: false
  };

  private api = `${environment.apiUrl}/admin`;
  private subs: Subscription[] = [];

  newTicketsCount = computed(() => this.tickets().filter(t => t.status === 'New' || t.status === 'Open').length);
  inProgressCount = computed(() => this.tickets().filter(t => t.status === 'InProgress').length);
  resolvedCount = computed(() => this.tickets().filter(t => t.status === 'Resolved').length);

  filteredTickets = computed(() => {
    let list = this.tickets();
    const filter = this.ticketStatusFilter();
    if (filter === 'Open') {
      list = list.filter(t => t.status === 'New' || t.status === 'Open');
    } else if (filter === 'InProgress') {
      list = list.filter(t => t.status === 'InProgress');
    } else if (filter === 'Resolved') {
      list = list.filter(t => t.status === 'Resolved');
    }

    const q = this.searchTicketQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(t =>
        t.subject.toLowerCase().includes(q) ||
        t.message.toLowerCase().includes(q) ||
        (t.userName && t.userName.toLowerCase().includes(q)) ||
        (t.userPhone && t.userPhone.includes(q))
      );
    }
    return list;
  });

  filteredFaqs = computed(() => {
    let list = this.faqItems();
    const cat = this.selectedFaqCategory();
    if (cat !== 'All') {
      list = list.filter(f => f.category === cat);
    }
    return list;
  });

  ngOnInit(): void {
    this.loadTickets();
    this.loadFaq();

    // SignalR listener for live support updates
    this.subs.push(
      this.signalR.supportTicketUpdated$.subscribe(() => {
        this.loadTickets();
      }),
      this.signalR.supportMessage$.subscribe(() => {
        this.loadTickets();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  loadTickets(): void {
    this.loadingTickets.set(true);
    this.http.get<any>(`${this.api}/support/tickets`).subscribe({
      next: (res) => {
        this.loadingTickets.set(false);
        this.tickets.set(res?.data || []);
      },
      error: () => {
        this.loadingTickets.set(false);
      }
    });
  }

  loadFaq(): void {
    this.loadingFaq.set(true);
    this.http.get<any>(`${this.api}/faq`).subscribe({
      next: (res) => {
        this.loadingFaq.set(false);
        this.faqItems.set(res?.data || []);
      },
      error: () => {
        this.loadingFaq.set(false);
      }
    });
  }

  updateStatus(id: string, status: string): void {
    this.http.post<any>(`${this.api}/support/tickets/${id}/reply`, {
      reply: 'Ticket status updated by support coordinator.',
      status
    }).subscribe({
      next: () => {
        this.loadTickets();
      }
    });
  }

  sendReply(id: string): void {
    const text = this.replyTexts[id]?.trim();
    if (!text) return;

    this.http.post<any>(`${this.api}/support/tickets/${id}/reply`, {
      reply: text,
      status: 'Resolved'
    }).subscribe({
      next: () => {
        delete this.replyTexts[id];
        this.loadTickets();
      }
    });
  }

  openAddFaqModal(): void {
    this.editingFaqId = null;
    this.faqForm = {
      id: '',
      question: '',
      answer: '',
      category: this.selectedFaqCategory() !== 'All' ? this.selectedFaqCategory() : 'General',
      displayOrder: this.faqItems().length + 1,
      isActive: true,
      highlight: false
    };
    this.showFaqModal.set(true);
  }

  openEditFaqModal(faq: FaqItemModel): void {
    this.editingFaqId = faq.id;
    this.faqForm = { ...faq };
    this.showFaqModal.set(true);
  }

  saveFaqItem(): void {
    if (!this.faqForm.question.trim() || !this.faqForm.answer.trim()) return;

    if (this.editingFaqId) {
      this.http.put<any>(`${this.api}/faq/${this.editingFaqId}`, this.faqForm).subscribe({
        next: () => {
          this.showFaqModal.set(false);
          this.loadFaq();
        }
      });
    } else {
      this.http.post<any>(`${this.api}/faq`, this.faqForm).subscribe({
        next: () => {
          this.showFaqModal.set(false);
          this.loadFaq();
        }
      });
    }
  }

  deleteFaq(id: string): void {
    if (!confirm('Are you sure you want to delete this FAQ item?')) return;
    this.http.delete<any>(`${this.api}/faq/${id}`).subscribe({
      next: () => {
        this.loadFaq();
      }
    });
  }

  reorderFaq(faq: FaqItemModel, delta: number): void {
    const newOrder = Math.max(1, faq.displayOrder + delta);
    const updated = { ...faq, displayOrder: newOrder };
    this.http.put<any>(`${this.api}/faq/${faq.id}`, updated).subscribe({
      next: () => {
        this.loadFaq();
      }
    });
  }

  getTicketStatusLabel(status: string): string {
    switch (status) {
      case 'New':
      case 'Open': return 'New / Open';
      case 'InProgress': return 'In progress';
      case 'Resolved': return 'Resolved';
      default: return status;
    }
  }

  getTicketStatusClass(status: string): string {
    switch (status) {
      case 'New':
      case 'Open': return 'open';
      case 'InProgress': return 'progress';
      case 'Resolved': return 'resolved';
      default: return '';
    }
  }
}
