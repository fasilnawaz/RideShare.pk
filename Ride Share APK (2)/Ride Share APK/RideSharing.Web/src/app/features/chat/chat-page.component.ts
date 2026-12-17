import {
  Component, OnInit, OnDestroy, HostListener, inject, signal, computed, ViewChild, ElementRef
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService, RideStatusEvent } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';

export interface ChatParticipant {
  userId: string;
  fullName: string;
  role: string;
  profileImageUrl?: string;
  isCurrentUser?: boolean;
}

export interface ChatThreadItem {
  rideId: string;
  title: string;
  status: string;
  isReadOnly?: boolean;
  driverName?: string;
  driverId?: string;
  vehicleInfo?: string;
  vehicleType?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  unreadCount: number;
  participants: ChatParticipant[];
  isArchived?: boolean;
  rideDate?: string;
}

@Component({
  selector: 'app-chat-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RsIconComponent],
  template: `
    <div class="chat-page-wrapper">
      <!-- Header -->
      <header class="chat-header" *ngIf="!isMobile() || mobileView() === 'list'">
        <div class="chat-header-top">
          <div class="chat-header-info">
            <div class="chips-row">
              <span class="chip-badge chip-green">Ride Chat</span>
              <span class="chip-badge chip-muted">Live Sync</span>
            </div>
            <h1>Messages</h1>
            <p class="subtitle">{{ isDriver() ? 'Coordinate pickups, stops, and trip details with your passengers.' : 'Message your driver and co-riders about pickup.' }}</p>
          </div>

          <div class="header-action-buttons">
            <!-- Calendar Filter Button -->
            <button
              type="button"
              class="hdr-action-btn"
              [class.active]="filterDate"
              (click)="toggleCalendarPicker()"
              title="Filter by date"
            >
              <app-rs-icon name="calendar" [size]="16" [color]="filterDate ? '#12b76a' : '#475569'"></app-rs-icon>
              <span>{{ filterDate ? formatDisplayDate(filterDate) : 'Date' }}</span>
            </button>

            <!-- Archive Button (Clockwise History SVG) -->
            <button
              type="button"
              class="hdr-action-btn"
              (click)="openArchivedModal()"
              title="Archived chats"
            >
              <app-rs-icon name="rotate-cw" [size]="16" color="#475569"></app-rs-icon>
              <span>Archived</span>
            </button>
          </div>
        </div>

        <!-- Inline Full-Width Expandable Date Bar (CHANGE 2) -->
        <div *ngIf="showCalendarPicker" class="inline-date-filter-panel glass">
          <div class="idfp-label">Filter rides by date</div>
          <div class="idfp-row">
            <input
              type="date"
              class="idfp-date-input"
              [(ngModel)]="filterDate"
              (change)="onDateFilterChange()"
              aria-label="Filter rides by date"
            />
            <button
              type="button"
              class="idfp-btn-clear"
              (click)="clearDateFilter()"
              title="Reset date filter and close"
            >
              Clear
            </button>
            <button
              type="button"
              class="idfp-btn-done"
              (click)="applyAndCloseDateFilter()"
              title="Done filtering"
            >
              Done
            </button>
          </div>
        </div>

        <!-- AUTO-CLEANUP PROMPT BANNER (if 5+ old chats exist) -->
        <div *ngIf="unreviewedOldCount() >= 5" class="cleanup-prompt-card">
          <div class="cpc-icon">
            <app-rs-icon name="archive" [size]="22" color="#12b76a"></app-rs-icon>
          </div>
          <div class="cpc-body">
            <div class="cpc-title">Older ride chats</div>
            <div class="cpc-text">
              You have {{ unreviewedOldCount() }} older ride chats (5+ days old). Delete them or keep them in your history archive?
            </div>
            <div class="cpc-actions">
              <button type="button" class="cpc-btn delete-btn" (click)="deleteOldChats()">
                Delete old chats
              </button>
              <button type="button" class="cpc-btn keep-btn" (click)="dismissCleanup()">
                Keep in archive
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- Layout: Threads on Left, Active Chat on Right -->
      <div class="chat-layout" [class.mobile-layout]="isMobile()">
        <!-- Sidebar / Thread List (visible on desktop or on mobile list view) -->
        <aside
          class="threads-sidebar"
          *ngIf="!isMobile() || mobileView() === 'list'"
          [class.mobile-full]="isMobile()"
        >
          <div class="threads-header">
            <h2>Recent Rides</h2>
            <span class="threads-count">{{ threads().length }} shown</span>
          </div>

          @if (loadingRides()) {
            <div class="loading-state">
              <span class="spinner"></span>
              <p>Loading rides…</p>
            </div>
          }

          <div class="threads-list">
            @for (t of threads(); track t.rideId) {
              <div 
                class="thread-card" 
                [class.selected]="selectedRideId() === t.rideId"
                (click)="selectRide(t.rideId)">
                
                <!-- Avatar -->
                <div class="avatar-circle">
                  {{ getInitials(t.driverName || 'Driver') }}
                </div>

                <!-- Info -->
                <div class="thread-info">
                  <div class="thread-top-row">
                    <strong class="partner-name">{{ t.title }}</strong>
                    <span class="time-meta">{{ formatRelative(t.lastMessageAt) }}</span>
                  </div>

                  <div class="thread-status-row">
                    <span class="status-pill" [ngClass]="getStatusPillClass(t.status)">
                      {{ getStatusDisplay(t.status) }}
                    </span>
                    <span class="driver-tag">
                      <app-rs-icon name="car" [size]="14" color="#64748b"></app-rs-icon>
                      {{ t.driverName || 'Driver' }}
                    </span>
                  </div>

                  <!-- Participants preview pills -->
                  @if (getCoPassengers(t.participants).length > 0) {
                    <div class="copassengers-preview">
                      @for (p of getCoPassengers(t.participants); track p.userId) {
                        <span class="copassenger-chip">
                          <app-rs-icon name="user" [size]="12" color="#475569"></app-rs-icon>
                          {{ p.fullName }}
                          <span class="riding-with-you-mini">Riding with you</span>
                        </span>
                      }
                    </div>
                  }

                  <div class="thread-preview-row">
                    <p class="preview-text">{{ t.lastMessage || 'Say salaam to coordinate pickup details' }}</p>
                    @if (t.unreadCount > 0) {
                      <span class="unread-badge">{{ t.unreadCount }}</span>
                    }
                  </div>
                </div>
              </div>
            }

            @if (!loadingRides() && threads().length === 0) {
              <div class="empty-threads-clean">
                <div class="empty-chat-icon-box">
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#12b76a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                    <path d="M8 9h8"></path>
                    <path d="M8 13h5"></path>
                  </svg>
                </div>
                <h3>{{ isDriver() ? 'No passenger chats yet' : 'No ride conversations yet' }}</h3>
                <p>{{ isDriver() ? 'Go online on your active route to accept live rides and chat with passengers here.' : 'Book a ride to chat with your driver and co-riders.' }}</p>
                <a [routerLink]="isDriver() ? '/driver/routes' : '/app/find-ride'" class="btn-find-ride-cta">{{ isDriver() ? 'Go to live map' : 'Find a ride' }}</a>
              </div>
            }
          </div>
        </aside>

        <!-- Main Chat Window (visible on desktop or on mobile thread view) -->
        <main
          class="chat-window"
          *ngIf="!isMobile() || mobileView() === 'thread'"
          [class.mobile-full]="isMobile()"
        >
          @if (!selectedRideId()) {
            @if (!isMobile()) {
              <div class="no-selection">
                <span class="no-sel-icon">
                  <app-rs-icon name="chat" [size]="40" color="#94a3b8"></app-rs-icon>
                </span>
                <h3>Select a conversation</h3>
                <p>{{ isDriver() ? 'Pick a ride from the list on the left to coordinate with your passengers.' : 'Pick a ride from the list on the left to coordinate with your driver and co-passengers.' }}</p>
              </div>
            }
          } @else {
            <!-- Chat Window Header -->
            <div class="window-header">
              <!-- Mobile Back Button -->
              <button
                *ngIf="isMobile()"
                type="button"
                class="back-to-inbox-btn"
                (click)="backToInbox()"
                aria-label="Back to conversations"
              >
                <app-rs-icon name="arrow-left" [size]="20" color="#334155"></app-rs-icon>
                <span>Back</span>
              </button>

              <div class="window-partner">
                <div class="avatar-circle large">
                  {{ getInitials(activeRecipientName()) }}
                </div>
                <div class="window-meta">
                  <div class="name-badge-row">
                    <h3>{{ activeRecipientName() }}</h3>
                    <span class="role-pill" [class.passenger]="isPassengerRecipient()">
                      {{ isPassengerRecipient() ? 'Passenger' : 'Driver' }}
                    </span>
                    @if (isPassengerRecipient()) {
                      <span class="riding-with-you-badge">Riding with you</span>
                    }
                  </div>
                  <p class="ride-subtext">
                    {{ selectedThread()?.title }} · 
                    {{ currentRideDetails()?.vehicleType || 'Car' }} {{ currentRideDetails()?.vehicleInfo || '' }}
                  </p>
                </div>
              </div>

              @if (!isDriver() && selectedThread() && ['Requested','Confirmed','DriverArriving','DriverArrived','InProgress'].includes(selectedThread()!.status)) {
                <a
                  [routerLink]="['/app/find-ride']"
                  [queryParams]="{ rideId: selectedRideId() }"
                  class="active-ride-return-pill"
                  title="Return to Active Ride lifecycle"
                >
                  <app-rs-icon name="navigation" [size]="15" color="#ffffff"></app-rs-icon>
                  <span>Active Ride</span>
                </a>
              }

              <!-- Participant Switcher (Switch between Driver & Co-passengers) -->
              @if (availableParticipants().length > 1) {
                <div class="participant-switcher">
                  <label>Chatting with:</label>
                  <div class="participant-chips">
                    @for (p of availableParticipants(); track p.userId) {
                      <button
                        type="button"
                        class="p-chip-btn"
                        [class.active]="selectedParticipantId() === p.userId"
                        (click)="switchParticipant(p.userId)"
                      >
                        <app-rs-icon [name]="p.role === 'Driver' ? 'car' : 'user'" [size]="12"></app-rs-icon>
                        {{ p.fullName }}
                        @if (p.role === 'Passenger') {
                          <span class="mini-tag">Co-rider</span>
                        }
                      </button>
                    }
                  </div>
                </div>
              }
            </div>

            <!-- Read-only Banner for completed/cancelled rides -->
            @if (isCurrentRideReadOnly()) {
              <div class="request-banner readonly-banner">
                <app-rs-icon name="shield" [size]="16" color="#475569"></app-rs-icon>
                <p>This ride has ended. You can't send new messages.</p>
              </div>
            }

            <!-- Permission / Request Banners for Passenger-to-Passenger (CHANGE 6B) -->
            @if (!isCurrentRideReadOnly()) {
              @if (incomingRequest()) {
                <div class="request-banner incoming">
                  <div class="banner-text">
                    <app-rs-icon name="chat" [size]="18" color="#166534"></app-rs-icon>
                    <div>
                      <strong>{{ incomingRequest()?.senderName }}</strong> wants to chat with you in this ride.
                    </div>
                  </div>
                  <div class="banner-actions">
                    <button type="button" class="btn-accept" (click)="acceptRequest()">Accept</button>
                    <button type="button" class="btn-ignore" (click)="rejectRequest()">Ignore</button>
                  </div>
                </div>
              } @else if (chatPermission()?.requestPending && chatPermission()?.isSender) {
                <div class="request-banner pending">
                  <app-rs-icon name="clock" [size]="16" color="#92400e"></app-rs-icon>
                  <p>Chat request sent. Waiting for <strong>{{ activeRecipientName() }}</strong> to accept.</p>
                </div>
              } @else if (chatPermission()?.isRejected && chatPermission()?.isSender) {
                <div class="request-banner rejected">
                  <app-rs-icon name="x" [size]="16" color="#991b1b"></app-rs-icon>
                  <p><strong>{{ activeRecipientName() }}</strong> did not accept your chat request.</p>
                </div>
              } @else if (chatPermission() && !chatPermission()!.canChat && !chatPermission()!.requestPending) {
                <div class="request-banner notice">
                  <app-rs-icon name="shield" [size]="16" color="#475569"></app-rs-icon>
                  <p>{{ chatPermission()?.noticeMessage || 'Send a chat request to message this rider.' }}</p>
                  @if (canSendRequest()) {
                    <button type="button" class="btn-send-req" (click)="requestChatAccess()">Send Request</button>
                  }
                </div>
              } @else if (isPassengerRecipient() && chatPermission()?.messagesRemaining < 3) {
                <div class="messages-remaining-hint">
                  <app-rs-icon name="help-circle" [size]="14" color="#2563eb"></app-rs-icon>
                  {{ chatPermission()?.messagesRemaining }} message(s) left before a chat request is required.
                </div>
              }
            }

            <!-- Messages Stream -->
            <div class="messages-container" #msgBox>
              @for (m of messages(); track m.id || $index) {
                <div class="message-bubble-wrapper" [class.mine]="isMine(m)">
                  <div class="message-bubble" [class.mine]="isMine(m)">
                    @if (!isMine(m)) {
                      <span class="sender-label">{{ m.senderName || 'Rider' }}</span>
                    }
                    <p class="bubble-content">{{ m.message || m.body || m.content }}</p>
                    <span class="bubble-time">{{ formatTime(m.sentAt || m.createdAt) }}</span>
                  </div>
                </div>
              }

              @if (messages().length === 0) {
                <div class="empty-conversation">
                  <div class="empty-conv-icon-box">
                    <app-rs-icon name="chat" [size]="32" color="#12b76a"></app-rs-icon>
                  </div>
                  <p>No messages yet. Say salaam to coordinate details.</p>
                </div>
              }
            </div>

            <!-- Composer / Input Form -->
            <div class="composer-container" [class.mobile-composer]="isMobile()">
              <input 
                class="composer-input" 
                type="text" 
                [(ngModel)]="draft" 
                name="draft"
                [placeholder]="getInputPlaceholder()"
                (keyup.enter)="sendMessage()" 
                [disabled]="isInputDisabled()" />
              
              <button 
                type="button" 
                class="btn-send" 
                (click)="sendMessage()" 
                [disabled]="isInputDisabled() || !draft.trim()">
                Send
              </button>
            </div>

            @if (err()) {
              <div class="error-strip">{{ err() }}</div>
            }
          }
        </main>
      </div>

      <!-- ARCHIVED CONVERSATIONS MODAL (CHANGE 1) -->
      <div *ngIf="showArchivedModal()" class="rs-modal-scrim" (click)="showArchivedModal.set(false)">
        <div class="archived-modal-dialog" (click)="$event.stopPropagation()">
          <div class="archived-modal-head">
            <div class="amh-title">
              <app-rs-icon name="rotate-cw" [size]="20" color="#12b76a"></app-rs-icon>
              <h3>Archived chats</h3>
            </div>
            <button type="button" class="close-btn" (click)="showArchivedModal.set(false)" title="Close archived chats">✕</button>
          </div>

          <!-- Date Filter inside Archived Modal (Full Container Width) -->
          <div class="archived-filter-container">
            <div class="archived-input-wrapper">
              <app-rs-icon name="calendar" [size]="18" color="#64748b"></app-rs-icon>
              <input
                type="date"
                class="archived-date-input"
                [(ngModel)]="archivedFilterDate"
                (change)="loadArchivedThreads()"
                aria-label="Filter archived chats by date"
              />
              <button
                *ngIf="archivedFilterDate"
                type="button"
                class="btn-clear-archived-date"
                (click)="archivedFilterDate = ''; loadArchivedThreads()"
                title="Clear date filter"
              >
                Clear
              </button>
            </div>
          </div>

          <div class="archived-list">
            <div *ngIf="loadingArchived()" class="archived-loading">
              Loading archived chats...
            </div>
            <div *ngIf="!loadingArchived() && archivedThreads().length === 0" class="archived-empty">
              <app-rs-icon name="chat" [size]="32" color="#94a3b8"></app-rs-icon>
              <p>No archived conversations found.</p>
            </div>

            <!-- Vertical Stacked Card Layout (Zero Horizontal Clipping) -->
            <div *ngFor="let at of archivedThreads()" class="archived-thread-card">
              <!-- 1. Top Row: Route Title + Status Pill -->
              <div class="at-card-top-row">
                <strong class="at-card-route-title">{{ at.title }}</strong>
                <span class="at-card-status-pill" [ngClass]="getStatusPillClass(at.status)">
                  {{ at.status }}
                </span>
              </div>

              <!-- 2. Middle Row: Emerald Car SVG + Driver Name + Date -->
              <div class="at-card-middle-row">
                <app-rs-icon name="car" [size]="16" color="#12b76a"></app-rs-icon>
                <span class="at-card-driver-name">{{ at.driverName || 'Driver' }}</span>
                <span class="at-card-dot-sep">·</span>
                <span class="at-card-date">{{ formatRelative(at.lastMessageAt || at.rideDate) }}</span>
              </div>

              <!-- 3. Preview Row: Single-line Truncated Last Message -->
              <div class="at-card-preview-row">
                <p class="at-card-preview-text">{{ at.lastMessage || 'No recent messages' }}</p>
              </div>

              <!-- 4. Bottom Action Row: [View chat] primary pill + [Delete] 44px trash button -->
              <div class="at-card-bottom-actions">
                <button
                  type="button"
                  class="btn-at-view-chat"
                  (click)="selectArchivedThread(at.rideId)"
                  title="Open archived conversation"
                >
                  View chat
                </button>
                <button
                  type="button"
                  class="btn-at-delete-chat"
                  (click)="deleteThread(at.rideId)"
                  title="Delete conversation"
                >
                  <app-rs-icon name="trash" [size]="18" color="#dc2626"></app-rs-icon>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .chat-page-wrapper {
      max-width: 1100px;
      margin: 0 auto;
      padding: 1.5rem 1rem 2rem;
    }

    .chat-header {
      margin-bottom: 1.25rem;
    }

    .chips-row {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.4rem;
    }

    .chip-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
    }

    .chip-green {
      background: #ecfdf5;
      color: #059669;
      border: 1px solid #a7f3d0;
    }

    .chip-muted {
      background: #f3f4f6;
      color: #6b7280;
      border: 1px solid #e5e7eb;
    }

    h1 {
      margin: 0;
      font-size: 1.6rem;
      font-weight: 800;
      color: #111827;
      letter-spacing: -0.02em;
    }

    .subtitle {
      margin: 0.35rem 0 0;
      color: #6b7280;
      font-size: 0.92rem;
    }

    .chat-layout {
      display: grid;
      grid-template-columns: 340px 1fr;
      gap: 1.25rem;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      min-height: 580px;
      overflow: hidden;
      box-shadow: 0 4px 20px rgba(0,0,0,0.03);
    }

    @media (max-width: 768px) {
      .chat-page-wrapper {
        padding: 0.75rem 0.75rem 1.5rem;
      }
      .chat-layout {
        grid-template-columns: 1fr;
      }
    }

    /* Sidebar */
    .threads-sidebar {
      border-right: 1px solid #e5e7eb;
      background: #fafbfc;
      display: flex;
      flex-direction: column;
    }

    .threads-header {
      padding: 1rem 1.15rem;
      border-bottom: 1px solid #e5e7eb;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .threads-header h2 {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: #111827;
    }

    .threads-count {
      font-size: 11px;
      font-weight: 600;
      background: #e5e7eb;
      color: #4b5563;
      padding: 2px 8px;
      border-radius: 999px;
    }

    .threads-list {
      flex: 1;
      overflow-y: auto;
      padding: 0.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .thread-card {
      display: flex;
      gap: 0.75rem;
      padding: 0.75rem;
      border-radius: 12px;
      cursor: pointer;
      background: #ffffff;
      border: 1px solid transparent;
      transition: all 0.15s ease;
    }

    .thread-card:hover {
      background: #f3f4f6;
    }

    .thread-card.selected {
      background: #f0fdf4;
      border-color: #bbf7d0;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.08);
    }

    .avatar-circle {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: #e0f2fe;
      color: #0369a1;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 14px;
      flex-shrink: 0;
    }

    .avatar-circle.large {
      width: 46px;
      height: 46px;
      font-size: 16px;
      background: #dcfce7;
      color: #15803d;
    }

    .thread-info {
      flex: 1;
      min-width: 0;
      overflow: hidden;
    }

    .thread-top-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 2px;
      gap: 6px;
      width: 100%;
    }

    .partner-name {
      font-size: 0.9rem;
      font-weight: 700;
      color: #1f2937;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
      min-width: 0;
    }

    .time-meta {
      font-size: 11px;
      color: #9ca3af;
      flex-shrink: 0;
      white-space: nowrap;
    }

    .thread-status-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 4px;
    }

    .status-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }

    .completed-pill {
      background: #dcfce7;
      color: #15803d;
    }

    .cancelled-pill {
      background: #fee2e2;
      color: #b91c1c;
    }

    .active-pill {
      background: #eff6ff;
      color: #2563eb;
    }

    .driver-tag {
      font-size: 11px;
      color: #4b5563;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .copassengers-preview {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-bottom: 4px;
    }

    .copassenger-chip {
      font-size: 10.5px;
      color: #374151;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .riding-with-you-mini {
      font-size: 9px;
      background: #dbeafe;
      color: #1d4ed8;
      padding: 1px 5px;
      border-radius: 999px;
      font-weight: 600;
    }

    .thread-preview-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      width: 100%;
    }

    .preview-text {
      margin: 0;
      font-size: 12px;
      color: #6b7280;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1;
      min-width: 0;
    }

    .unread-badge {
      background: #12b76a;
      color: #ffffff;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      flex-shrink: 0;
    }

    /* Main Chat Window */
    .chat-window {
      display: flex;
      flex-direction: column;
      background: #ffffff;
      position: relative;
    }

    .no-selection {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 2rem;
      text-align: center;
      color: #6b7280;
    }

    .no-sel-icon {
      font-size: 3rem;
      margin-bottom: 1rem;
    }

    .window-header {
      padding: 0.85rem 1.25rem;
      border-bottom: 1px solid #e5e7eb;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      background: #ffffff;
    }

    .window-partner {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .name-badge-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .name-badge-row h3 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: #111827;
    }

    .role-pill {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #e0f2fe;
      color: #0369a1;
    }

    .role-pill.passenger {
      background: #fef3c7;
      color: #b45309;
    }

    .riding-with-you-badge {
      font-size: 11px;
      font-weight: 600;
      background: #dbeafe;
      color: #1e40af;
      padding: 2px 8px;
      border-radius: 999px;
    }

    .ride-subtext {
      margin: 2px 0 0;
      font-size: 12px;
      color: #6b7280;
    }

    .participant-switcher {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .participant-switcher label {
      font-size: 12px;
      font-weight: 600;
      color: #6b7280;
    }

    .participant-chips {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }

    .p-chip-btn {
      background: #f3f4f6;
      border: 1px solid #e5e7eb;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 12px;
      font-weight: 600;
      color: #374151;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s ease;
    }

    .p-chip-btn.active {
      background: #12b76a;
      border-color: #12b76a;
      color: #ffffff;
    }

    .mini-tag {
      font-size: 10px;
      opacity: 0.85;
    }

    /* Banners */
    .request-banner {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 1.25rem;
      font-size: 13px;
      font-weight: 500;
      border-bottom: 1px solid transparent;
    }

    .request-banner.readonly-banner {
      background: #f8fafc;
      color: #475569;
      border-color: #e2e8f0;
    }

    .request-banner.incoming {
      background: #f0fdf4;
      border-color: #bbf7d0;
      color: #166534;
      justify-content: space-between;
    }

    .request-banner.pending {
      background: #fffbeb;
      border-color: #fde68a;
      color: #92400e;
    }

    .request-banner.rejected {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }

    .request-banner.notice {
      background: #f9fafb;
      border-color: #e5e7eb;
      color: #374151;
      justify-content: space-between;
    }

    .banner-text {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .banner-actions {
      display: flex;
      gap: 0.5rem;
    }

    .btn-accept {
      background: #12b76a;
      color: #ffffff;
      border: none;
      padding: 5px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-ignore {
      background: #f3f4f6;
      color: #4b5563;
      border: 1px solid #d1d5db;
      padding: 5px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-send-req {
      background: #12b76a;
      color: #ffffff;
      border: none;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .messages-remaining-hint {
      background: #eff6ff;
      color: #1d4ed8;
      font-size: 11.5px;
      padding: 4px 1.25rem;
      border-bottom: 1px solid #dbeafe;
    }

    /* Messages Stream */
    .messages-container {
      flex: 1;
      overflow-y: auto;
      padding: 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .message-bubble-wrapper {
      display: flex;
      justify-content: flex-start;
    }

    .message-bubble-wrapper.mine {
      justify-content: flex-end;
    }

    .message-bubble {
      max-width: 70%;
      background: #f3f4f6;
      color: #1f2937;
      padding: 0.65rem 0.95rem;
      border-radius: 14px 14px 14px 4px;
      font-size: 0.92rem;
      box-shadow: 0 1px 2px rgba(0,0,0,0.02);
    }

    .message-bubble.mine {
      background: #12b76a;
      color: #ffffff;
      border-radius: 14px 14px 4px 14px;
    }

    .sender-label {
      display: block;
      font-size: 10.5px;
      font-weight: 700;
      color: #059669;
      margin-bottom: 2px;
    }

    .bubble-content {
      margin: 0;
      line-height: 1.35;
      word-break: break-word;
    }

    .bubble-time {
      display: block;
      font-size: 10px;
      color: #9ca3af;
      margin-top: 4px;
      text-align: right;
    }

    .message-bubble.mine .bubble-time {
      color: #d1fae5;
    }

    .empty-conversation {
      margin: auto;
      text-align: center;
      color: #9ca3af;
    }

    .empty-conv-icon {
      font-size: 2.2rem;
    }

    /* Composer */
    .composer-container {
      display: flex;
      gap: 0.6rem;
      padding: 0.85rem 1.25rem;
      border-top: 1px solid #e5e7eb;
      background: #ffffff;
    }

    .composer-input {
      flex: 1;
      background: #f9fafb;
      border: 1.5px solid #e5e7eb;
      border-radius: 999px;
      padding: 0.65rem 1.15rem;
      font-size: 0.92rem;
      color: #1f2937;
      outline: none;
      transition: border-color 0.15s;
    }

    .composer-input:focus {
      border-color: #12b76a;
      background: #ffffff;
    }

    .composer-input:disabled {
      background: #f3f4f6;
      color: #9ca3af;
      cursor: not-allowed;
    }

    .btn-send {
      background: #12b76a;
      border: none;
      color: #ffffff;
      font-weight: 600;
      font-size: 0.9rem;
      padding: 0 1.25rem;
      border-radius: 999px;
      cursor: pointer;
      min-height: 42px;
      transition: background 0.15s ease;
    }

    .btn-send:hover:not(:disabled) {
      background: #0ea25d;
    }

    .btn-send:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .error-strip {
      padding: 0.5rem 1.25rem;
      background: #fef2f2;
      color: #dc2626;
      font-size: 12px;
    }

    .loading-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
      padding: 2rem 1rem;
      color: #6b7280;
    }

    .empty-threads-clean {
      padding: 3rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    .empty-chat-icon-box {
      width: 72px;
      height: 72px;
      border-radius: 50%;
      background: #ecfdf5;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 1rem;
    }
    .empty-threads-clean h3 {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 0.5rem;
    }
    .empty-threads-clean p {
      font-size: 0.88rem;
      color: #64748b;
      max-width: 300px;
      margin: 0 0 1.25rem;
      line-height: 1.45;
    }
    .btn-find-ride-cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 1.75rem;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.92rem;
      font-weight: 700;
      border-radius: 999px;
      text-decoration: none;
      transition: all 0.2s ease;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.25);
    }
    .btn-find-ride-cta:hover {
      background: #0ea25d;
      transform: translateY(-1px);
    }

    .spinner {
      width: 24px;
      height: 24px;
      border: 2px solid #e5e7eb;
      border-top-color: #12b76a;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* CHANGE 4 STYLING: Header Actions, Calendar Popover, Auto-Cleanup, Archived Modal & Mobile Master-Detail */
    .chat-header-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .header-action-buttons {
      display: flex;
      align-items: center;
      gap: 0.65rem;
    }
    .action-btn-dropdown {
      position: relative;
    }
    .hdr-action-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      color: #334155;
      font-size: 0.85rem;
      font-weight: 600;
      border-radius: 999px;
      padding: 6px 14px;
      min-height: 38px;
      cursor: pointer;
      transition: all 0.15s ease;
      white-space: nowrap;
    }
    .hdr-action-btn:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }
    .hdr-action-btn.active {
      border-color: #12b76a;
      background: #e8faf3;
      color: #12b76a;
    }
    /* Inline Full-Width Date Filter Panel (CHANGE 2) */
    .inline-date-filter-panel {
      width: 100%;
      box-sizing: border-box;
      margin-top: 0.85rem;
      padding: 0.85rem 1rem;
      border-radius: 16px;
      border: 1.5px solid #bbf7d0;
      background: #f0fdf4;
      box-shadow: 0 4px 14px rgba(18, 183, 106, 0.08);
      animation: fadeIn 0.15s ease-out;
    }
    .idfp-label {
      font-size: 0.8rem;
      font-weight: 700;
      color: #166534;
      margin-bottom: 0.5rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .idfp-row {
      display: flex;
      gap: 8px;
      align-items: center;
      width: 100%;
      box-sizing: border-box;
    }
    .idfp-date-input {
      flex: 1;
      min-width: 0;
      min-height: 44px;
      padding: 0 14px;
      border: 1.5px solid #86efac;
      border-radius: 999px;
      background: #ffffff;
      font-size: 0.88rem;
      color: #1e293b;
      outline: none;
      box-sizing: border-box;
      font-family: inherit;
      transition: border-color 0.15s ease;
    }
    .idfp-date-input:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
    }
    .idfp-btn-clear {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
      transition: all 0.15s ease;
    }
    .idfp-btn-clear:hover {
      background: #f1f5f9;
      color: #1e293b;
    }
    .idfp-btn-done {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
      transition: all 0.15s ease;
    }
    .idfp-btn-done:hover {
      background: #0ea35c;
    }

    /* Auto-cleanup prompt card */
    .cleanup-prompt-card {
      margin-top: 1rem;
      background: linear-gradient(135deg, #f0fdf4 0%, #ffffff 100%);
      border: 1.5px solid rgba(18, 183, 106, 0.35);
      border-radius: 16px;
      padding: 1rem 1.25rem;
      display: flex;
      gap: 12px;
      align-items: flex-start;
      box-shadow: 0 4px 16px rgba(18, 183, 106, 0.08);
      animation: fadeIn 0.25s ease;
    }
    .cpc-icon {
      font-size: 1.6rem;
      line-height: 1;
    }
    .cpc-body {
      flex: 1;
    }
    .cpc-title {
      font-size: 0.95rem;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .cpc-text {
      font-size: 0.88rem;
      color: #475569;
      line-height: 1.45;
      margin-bottom: 0.75rem;
    }
    .cpc-actions {
      display: flex;
      gap: 0.65rem;
      flex-wrap: wrap;
    }
    .cpc-btn {
      border-radius: 999px;
      padding: 6px 16px;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      min-height: 36px;
      transition: all 0.15s ease;
    }
    .cpc-btn.delete-btn {
      background: #fee2e2;
      border: 1.5px solid #fca5a5;
      color: #dc2626;
    }
    .cpc-btn.delete-btn:hover {
      background: #fecaca;
    }
    .cpc-btn.keep-btn {
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      color: #334155;
    }
    .cpc-btn.keep-btn:hover {
      background: #f8fafc;
      border-color: #cbd5e1;
    }

    /* Back button on mobile thread view */
    .back-to-inbox-btn {
      background: transparent;
      border: none;
      color: #334155;
      font-size: 0.92rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0.4rem 0.6rem;
      margin-right: 0.5rem;
      border-radius: 8px;
      transition: background 0.15s ease;
    }
    .active-ride-return-pill {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      min-height: 44px; padding: 0 14px; border-radius: 999px;
      background: #12b76a; color: #ffffff; font-weight: 700; font-size: 0.84rem;
      text-decoration: none; white-space: nowrap; flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(18, 183, 106, 0.28);
    }
    .active-ride-return-pill:hover { background: #0ea35d; }
    .back-to-inbox-btn:hover {
      background: rgba(0, 0, 0, 0.05);
    }

    /* Modal scrim & Archived dialog (CHANGE 1) */
    .rs-modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      box-sizing: border-box;
      animation: fadeIn 0.15s ease-out;
    }
    .archived-modal-dialog {
      background: #ffffff;
      border-radius: 20px;
      width: calc(100vw - 24px);
      max-width: 480px;
      max-height: 85dvh;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      overflow-x: hidden;
      overflow-y: hidden;
      padding: 1.25rem;
      box-shadow: 0 16px 48px rgba(15, 23, 42, 0.2);
    }
    .archived-modal-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.85rem;
      flex-shrink: 0;
    }
    .amh-title {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .amh-title h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
    }
    .close-btn {
      background: none;
      border: none;
      font-size: 1.1rem;
      color: #94a3b8;
      cursor: pointer;
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
    }
    .close-btn:hover {
      background: #f1f5f9;
      color: #334155;
    }
    /* Date filter inside modal at full container width */
    .archived-filter-container {
      width: 100%;
      margin-bottom: 0.85rem;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .archived-input-wrapper {
      width: 100%;
      min-height: 44px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 12px;
      border: 1.5px solid #e2e8f0;
      border-radius: 999px;
      background: #f8fafc;
      box-sizing: border-box;
      transition: border-color 0.15s ease;
    }
    .archived-input-wrapper:focus-within {
      border-color: #12b76a;
      background: #ffffff;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.12);
    }
    .archived-date-input {
      flex: 1;
      min-width: 0;
      min-height: 40px;
      border: none;
      background: transparent;
      font-size: 0.88rem;
      color: #1e293b;
      outline: none;
      font-family: inherit;
    }
    .btn-clear-archived-date {
      background: #e2e8f0;
      color: #475569;
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
      min-height: 28px;
      flex-shrink: 0;
    }
    .btn-clear-archived-date:hover {
      background: #cbd5e1;
    }
    .archived-list {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      padding-right: 2px;
      box-sizing: border-box;
    }
    .archived-loading, .archived-empty {
      text-align: center;
      padding: 2.5rem 1rem;
      color: #64748b;
      font-size: 0.9rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }

    /* Vertical Stacked Card Layout (Zero Horizontal Clipping) */
    .archived-thread-card {
      width: 100%;
      box-sizing: border-box;
      overflow: hidden;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 0.85rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 6px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      transition: all 0.15s ease;
    }
    .archived-thread-card:hover {
      border-color: #cbd5e1;
      box-shadow: 0 3px 8px rgba(15, 23, 42, 0.06);
    }
    /* 1. Top Row */
    .at-card-top-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
    }
    .at-card-route-title {
      flex: 1;
      min-width: 0;
      word-break: break-word;
      font-weight: 600;
      font-size: 0.92rem;
      color: #0f172a;
      line-height: 1.35;
    }
    .at-card-status-pill {
      flex-shrink: 0;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #e2e8f0;
      color: #475569;
    }
    /* 2. Middle Row */
    .at-card-middle-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      color: #64748b;
    }
    .at-card-driver-name {
      font-weight: 600;
      color: #334155;
    }
    .at-card-dot-sep {
      color: #94a3b8;
    }
    .at-card-date {
      color: #64748b;
    }
    /* 3. Preview Row */
    .at-card-preview-row {
      width: 100%;
      overflow: hidden;
    }
    .at-card-preview-text {
      margin: 0;
      font-size: 0.82rem;
      color: #475569;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      line-height: 1.4;
    }
    /* 4. Bottom Action Row */
    .at-card-bottom-actions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid rgba(0,0,0,0.06);
      margin-top: 2px;
      width: 100%;
    }
    .btn-at-view-chat {
      background: #12b76a;
      color: #ffffff;
      border: none;
      min-height: 40px;
      padding: 0 16px;
      border-radius: 999px;
      font-size: 0.84rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease;
    }
    .btn-at-view-chat:hover {
      background: #0ea35c;
    }
    .btn-at-delete-chat {
      width: 44px;
      height: 44px;
      flex-shrink: 0;
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-at-delete-chat:hover {
      background: #fee2e2;
      border-color: #fca5a5;
    }

    .mobile-full {
      width: 100% !important;
      display: flex !important;
      flex-direction: column !important;
    }
    .composer-container.mobile-composer {
      padding-bottom: calc(72px + env(safe-area-inset-bottom)) !important;
    }
    .empty-conv-icon-box {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #ecfdf5;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 0.75rem;
    }

    @media (max-width: 767px) {
      .mob-only {
        display: inline-flex !important;
      }
      .chat-layout {
        display: block !important;
        border: none !important;
        background: transparent !important;
        box-shadow: none !important;
      }
      .threads-sidebar {
        width: 100% !important;
        border-right: none !important;
        border: 1px solid #e5e7eb;
        border-radius: 16px;
        background: #ffffff;
        box-shadow: 0 4px 16px rgba(0,0,0,0.04);
      }
      .threads-sidebar.hidden-mobile {
        display: none !important;
      }
      .chat-window {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100vw !important;
        height: 100dvh !important;
        z-index: 999 !important;
        background: #ffffff !important;
        border-radius: 0 !important;
        border: none !important;
      }
      .chat-window.hidden-mobile {
        display: none !important;
      }
      .window-header {
        position: sticky;
        top: 0;
        z-index: 10;
        background: #ffffff;
        border-bottom: 1px solid #eef2f6;
        padding-top: max(0.85rem, env(safe-area-inset-top));
      }
      .composer-container {
        position: sticky;
        bottom: 0;
        z-index: 10;
        background: #ffffff;
        border-top: 1px solid #eef2f6;
        padding-bottom: calc(72px + env(safe-area-inset-bottom)) !important;
      }
    }
    @media (min-width: 768px) {
      .mob-only {
        display: none !important;
      }
      .hidden-mobile {
        display: flex !important;
      }
    }
  `]
})
export class ChatPageComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  isDriver = computed(() => this.auth.hasRole('Driver') || this.router.url.includes('/driver'));

  @ViewChild('msgBox') msgBox?: ElementRef<HTMLDivElement>;

  threads = signal<ChatThreadItem[]>([]);
  loadingRides = signal(true);
  messages = signal<any[]>([]);
  selectedRideId = signal('');
  selectedParticipantId = signal('');
  availableParticipants = signal<ChatParticipant[]>([]);
  currentRideDetails = signal<any>(null);
  isCurrentRideReadOnly = signal(false);

  // Master-detail state for mobile
  isMobile = signal<boolean>(false);
  mobileView = signal<'list' | 'thread'>('list');

  chatPermission = signal<any>(null);
  incomingRequest = signal<any>(null);

  unreviewedOldCount = signal(0);
  filterDate = '';
  showCalendarPicker = false;

  showArchivedModal = signal(false);
  archivedThreads = signal<ChatThreadItem[]>([]);
  loadingArchived = signal(false);
  archivedFilterDate = '';

  draft = '';
  busy = signal(false);
  err = signal('');

  private pollTimer: any = null;
  private chatSub?: Subscription;
  private statusSub?: Subscription;

  @HostListener('window:resize')
  onResize(): void {
    this.checkViewport();
  }

  private checkViewport(): void {
    if (typeof window !== 'undefined') {
      const mob = window.innerWidth < 768;
      this.isMobile.set(mob);
    }
  }

  selectedThread = computed(() => {
    return this.threads().find(t => t.rideId === this.selectedRideId());
  });

  activeRecipientName = computed(() => {
    const partId = this.selectedParticipantId();
    if (partId) {
      const p = this.availableParticipants().find(x => x.userId === partId);
      if (p) return p.fullName;
    }
    return this.selectedThread()?.driverName || 'Driver';
  });

  isPassengerRecipient = computed(() => {
    const partId = this.selectedParticipantId();
    if (!partId) return false;
    const p = this.availableParticipants().find(x => x.userId === partId);
    return p?.role === 'Passenger';
  });

  ngOnInit(): void {
    this.checkViewport();
    const qRide = this.route.snapshot.queryParamMap.get('rideId') || '';
    const qUser = this.route.snapshot.queryParamMap.get('userId') || '';
    if (qUser) {
      this.selectedParticipantId.set(qUser);
    }

    if (qRide) {
      this.selectedRideId.set(qRide);
      if (this.isMobile()) {
        this.mobileView.set('thread');
      }
      this.loadThreads(qRide);
      this.loadMessages();
    } else {
      if (this.isMobile()) {
        this.mobileView.set('list');
      }
      this.loadThreads();
    }

    // Listen for live incoming SignalR chat messages
    this.chatSub = this.signalR.chatMessage$.subscribe((m: any) => {
      const rid = m?.rideId || m?.RideId;
      if (!rid || String(rid) !== String(this.selectedRideId())) {
        this.threads.update(list => list.map(t => {
          if (String(t.rideId) === String(rid)) {
            return { ...t, unreadCount: t.unreadCount + 1, lastMessage: m.message || m.body };
          }
          return t;
        }));
        return;
      }

      this.messages.update((list) => {
        const id = m?.id || m?.Id;
        if (id && list.some((x) => String(x.id || x.Id) === String(id))) return list;
        return [...list, m];
      });
      this.scrollToBottom();
    });

    // Listen for ride status changes (real-time read-only switch)
    this.statusSub = this.signalR.status$.subscribe((ev: RideStatusEvent) => {
      if (!ev || !ev.rideId) return;
      if (String(ev.rideId) === String(this.selectedRideId())) {
        const s = (ev.status || '').toLowerCase();
        if (s.includes('complet') || s.includes('cancel')) {
          this.isCurrentRideReadOnly.set(true);
        }
      }
      this.threads.update(list => list.map(t => {
        if (String(t.rideId) === String(ev.rideId)) {
          const isEnd = ev.status === 'Completed' || ev.status === 'Cancelled';
          return { ...t, status: ev.status, isReadOnly: isEnd };
        }
        return t;
      }));
    });
  }

  ngOnDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.chatSub?.unsubscribe();
    this.statusSub?.unsubscribe();
  }

  loadThreads(preselectRideId = ''): void {
    this.loadingRides.set(true);

    let url = `${this.api}/chat/conversations?scope=recent`;
    if (this.filterDate) {
      url += `&date=${encodeURIComponent(this.filterDate)}`;
    }

    this.http.get<any>(url).subscribe({
      next: (cResp) => {
        const cData = cResp?.data ?? cResp;
        const chatThreads: any[] = cData?.conversations ?? (Array.isArray(cData) ? cData : cData?.items ?? []);
        this.unreviewedOldCount.set(cData?.unreviewedOldCount ?? 0);

        const mapped: ChatThreadItem[] = chatThreads.map((ct: any) => ({
          rideId: ct.rideId,
          title: ct.title || 'Ride Corridor',
          status: ct.status,
          isReadOnly: ct.isReadOnly || ct.status === 'Completed' || ct.status === 'Cancelled',
          driverName: ct.driverName || 'Driver',
          driverId: ct.driverId,
          vehicleInfo: ct.vehicleInfo || '',
          vehicleType: ct.vehicleType || 'Car',
          lastMessage: ct.lastMessage || '',
          lastMessageAt: ct.lastMessageAt,
          unreadCount: ct.unreadCount || 0,
          participants: ct.participants || [],
          isArchived: ct.isArchived || false,
          rideDate: ct.rideDate
        }));

        this.threads.set(mapped);
        this.loadingRides.set(false);

        if (preselectRideId && mapped.some(x => x.rideId === preselectRideId)) {
          this.selectRide(preselectRideId);
        } else if (mapped.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768 && !this.selectedRideId()) {
          this.selectRide(mapped[0].rideId);
        }
      },
      error: () => {
        this.threads.set([]);
        this.loadingRides.set(false);
      }
    });
  }

  backToInbox(): void {
    this.selectedRideId.set('');
    this.mobileView.set('list');
  }

  deleteOldChats(): void {
    this.http.post<any>(`${this.api}/chat/cleanup/delete`, {}).subscribe({
      next: () => {
        this.unreviewedOldCount.set(0);
        this.loadThreads();
      }
    });
  }

  dismissCleanup(): void {
    this.http.post<any>(`${this.api}/chat/cleanup/dismiss`, {}).subscribe({
      next: () => {
        this.unreviewedOldCount.set(0);
      }
    });
  }

  openArchivedModal(): void {
    this.showArchivedModal.set(true);
    this.loadArchivedThreads();
  }

  loadArchivedThreads(): void {
    this.loadingArchived.set(true);
    let url = `${this.api}/chat/conversations?scope=archived`;
    if (this.archivedFilterDate) {
      url += `&date=${encodeURIComponent(this.archivedFilterDate)}`;
    }
    this.http.get<any>(url).subscribe({
      next: (cResp) => {
        const cData = cResp?.data ?? cResp;
        const chatThreads: any[] = cData?.conversations ?? (Array.isArray(cData) ? cData : cData?.items ?? []);
        const mapped: ChatThreadItem[] = chatThreads.map((ct: any) => ({
          rideId: ct.rideId,
          title: ct.title || 'Ride Corridor',
          status: ct.status,
          isReadOnly: ct.isReadOnly || ct.status === 'Completed' || ct.status === 'Cancelled',
          driverName: ct.driverName || 'Driver',
          driverId: ct.driverId,
          vehicleInfo: ct.vehicleInfo || '',
          vehicleType: ct.vehicleType || 'Car',
          lastMessage: ct.lastMessage || '',
          lastMessageAt: ct.lastMessageAt,
          unreadCount: ct.unreadCount || 0,
          participants: ct.participants || [],
          isArchived: true,
          rideDate: ct.rideDate
        }));
        this.archivedThreads.set(mapped);
        this.loadingArchived.set(false);
      },
      error: () => {
        this.loadingArchived.set(false);
      }
    });
  }

  deleteThread(rideId: string): void {
    this.http.post<any>(`${this.api}/chat/threads/${rideId}/delete`, {}).subscribe({
      next: () => {
        this.archivedThreads.update(list => list.filter(t => t.rideId !== rideId));
        this.threads.update(list => list.filter(t => t.rideId !== rideId));
        if (this.selectedRideId() === rideId) {
          this.selectedRideId.set('');
        }
      }
    });
  }

  selectArchivedThread(rideId: string): void {
    this.showArchivedModal.set(false);
    this.selectRide(rideId);
  }

  toggleCalendarPicker(): void {
    this.showCalendarPicker = !this.showCalendarPicker;
  }

  onDateFilterChange(): void {
    this.loadThreads();
  }

  applyAndCloseDateFilter(): void {
    this.showCalendarPicker = false;
    this.loadThreads();
  }

  clearDateFilter(): void {
    this.filterDate = '';
    this.showCalendarPicker = false;
    this.loadThreads();
  }

  formatDisplayDate(dStr: string): string {
    if (!dStr) return '';
    try {
      const dt = new Date(dStr);
      return dt.toLocaleDateString('en-PK', { day: 'numeric', month: 'short' });
    } catch {
      return dStr;
    }
  }

  getCoPassengers(participants?: ChatParticipant[]): ChatParticipant[] {
    if (!participants) return [];
    return participants.filter(p => p.role === 'Passenger' && !p.isCurrentUser);
  }

  getStatusDisplay(status?: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('completed')) return '✓ Completed';
    if (s.includes('cancelled')) return '✕ Cancelled';
    if (s.includes('progress')) return '● In progress';
    if (s.includes('confirm')) return '● Confirmed';
    if (s.includes('arriv')) return '● Arriving';
    return status || '';
  }

  getStatusPillClass(status?: string): string {
    const s = (status || '').toLowerCase();
    if (s.includes('completed')) return 'completed-pill';
    if (s.includes('cancelled')) return 'cancelled-pill';
    return 'active-pill';
  }

  async selectRide(rideId: string): Promise<void> {
    this.selectedRideId.set(rideId);
    if (this.isMobile()) {
      this.mobileView.set('thread');
    }
    this.err.set('');

    const thread = this.threads().find(t => t.rideId === rideId);
    if (thread) {
      this.isCurrentRideReadOnly.set(!!thread.isReadOnly);
      this.currentRideDetails.set({
        vehicleInfo: thread.vehicleInfo,
        vehicleType: thread.vehicleType,
        route: thread.title
      });

      // Populate available participants excluding current user
      const otherParts = (thread.participants || []).filter((p: any) => !p.isCurrentUser);
      this.availableParticipants.set(otherParts);

      // Default selected participant (driver first, or first participant)
      const driver = otherParts.find(p => p.role === 'Driver');
      if (driver) {
        this.selectedParticipantId.set(driver.userId);
      } else if (otherParts.length > 0) {
        this.selectedParticipantId.set(otherParts[0].userId);
      } else {
        this.selectedParticipantId.set('');
      }
    }

    this.loadMessages();
    this.checkPermissionAndRequests();

    // Mark messages as read
    this.http.post(`${this.api}/chats/${rideId}/read`, {}).subscribe({
      next: () => {
        this.threads.update(list => list.map(t => t.rideId === rideId ? { ...t, unreadCount: 0 } : t));
      },
      error: () => {}
    });

    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.loadMessages(true), 15000);

    try {
      await this.signalR.connect();
      await this.signalR.joinRide(rideId);
    } catch {
      // fallback
    }
  }

  switchParticipant(userId: string): void {
    this.selectedParticipantId.set(userId);
    this.checkPermissionAndRequests();
  }

  loadMessages(silent = false): void {
    const rid = this.selectedRideId();
    if (!rid) return;

    this.http.get<any>(`${this.api}/chats/${rid}`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const rawList = Array.isArray(d) ? d : d?.messages ?? d?.items ?? [];
        const seenIds = new Set<string>();
        const list = rawList.filter((m: any) => {
          const mid = String(m?.id || m?.Id || '');
          if (mid && seenIds.has(mid)) return false;
          if (mid) seenIds.add(mid);
          return true;
        });
        this.messages.set(list);
        this.scrollToBottom();
      },
      error: () => {
        if (!silent) this.err.set('Could not load messages.');
      }
    });
  }

  checkPermissionAndRequests(): void {
    const rid = this.selectedRideId();
    const targetId = this.selectedParticipantId();
    if (!rid) return;

    // Check pending requests
    this.http.get<any>(`${this.api}/chats/request/pending`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list: any[] = Array.isArray(d) ? d : [];
        const incoming = list.find(x => x.rideId === rid);
        this.incomingRequest.set(incoming || null);
      },
      error: () => {}
    });

    // Check permission if chatting with a specific participant
    if (targetId) {
      this.http.get<any>(`${this.api}/chats/permission/${rid}/${targetId}`).subscribe({
        next: (r) => {
          this.chatPermission.set(r?.data ?? r);
        },
        error: () => {}
      });
    } else {
      this.chatPermission.set({ canChat: true, messagesRemaining: 999 });
    }
  }

  acceptRequest(): void {
    const req = this.incomingRequest();
    if (!req) return;
    this.http.post(`${this.api}/chats/request/${req.id}/accept`, {}).subscribe({
      next: () => {
        this.incomingRequest.set(null);
        this.checkPermissionAndRequests();
      },
      error: () => {}
    });
  }

  rejectRequest(): void {
    const req = this.incomingRequest();
    if (!req) return;
    this.http.post(`${this.api}/chats/request/${req.id}/reject`, {}).subscribe({
      next: () => {
        this.incomingRequest.set(null);
      },
      error: () => {}
    });
  }

  requestChatAccess(): void {
    const rid = this.selectedRideId();
    const targetId = this.selectedParticipantId();
    if (!rid || !targetId) return;

    this.http.post(`${this.api}/chats/request/${targetId}/${rid}`, {}).subscribe({
      next: () => {
        this.checkPermissionAndRequests();
      },
      error: (e) => {
        this.err.set(e.error?.message || 'Failed to send request');
      }
    });
  }

  canSendRequest(): boolean {
    const perm = this.chatPermission();
    return perm && !perm.canChat && !perm.requestPending && !perm.isRejected;
  }

  isInputDisabled(): boolean {
    if (this.busy()) return true;
    if (this.isCurrentRideReadOnly()) return true;
    const perm = this.chatPermission();
    if (perm && !perm.canChat) return true;
    return false;
  }

  getInputPlaceholder(): string {
    if (this.isCurrentRideReadOnly()) {
      return 'Ride has ended — chat is read-only';
    }
    const perm = this.chatPermission();
    if (perm && !perm.canChat) {
      if (perm.isRejected) return `${this.activeRecipientName()} did not accept your request`;
      if (perm.requestPending && perm.isSender) return `Waiting for ${this.activeRecipientName()} to accept...`;
      return 'Chat request required before messaging';
    }
    return 'Type a message…';
  }

  sendMessage(): void {
    const text = this.draft.trim();
    const rid = this.selectedRideId();
    if (!text || !rid || this.isInputDisabled() || this.busy()) return;

    this.busy.set(true);
    this.err.set('');

    const clientMessageId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const payload: any = { message: text, clientMessageId };
    const receiverId = this.selectedParticipantId();
    if (receiverId) payload.receiverId = receiverId;

    this.http.post<any>(`${this.api}/chats/${rid}/messages`, payload).subscribe({
      next: (res) => {
        this.draft = '';
        this.busy.set(false);
        const newMsg = res?.data ?? res;
        if (newMsg?.message) {
          const newId = newMsg?.id || newMsg?.Id;
          this.messages.update(list => {
            if (newId && list.some(x => String(x.id || x.Id) === String(newId))) return list;
            return [...list, newMsg];
          });
          this.scrollToBottom();
        } else {
          this.loadMessages();
        }
        this.checkPermissionAndRequests();
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Send failed');
      }
    });
  }

  isMine(m: any): boolean {
    if (m.isMine !== undefined) return m.isMine;
    const myId = this.getCurrentUserId();
    const sender = m.senderId || m.SenderId || m.userId;
    return !!(myId && sender && String(myId).toLowerCase() === String(sender).toLowerCase());
  }

  getCurrentUserId(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.();
    return u?.id || u?.userId || '';
  }

  getInitials(name: string): string {
    if (!name) return 'R';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0]?.[0] || 'R').toUpperCase();
  }

  formatRelative(d?: string | Date): string {
    if (!d) return '';
    try {
      const now = new Date().getTime();
      const past = new Date(d).getTime();
      const diffMs = now - past;
      if (diffMs < 0) return 'Now';
      const sec = Math.floor(diffMs / 1000);
      if (sec < 60) return 'Just now';
      const min = Math.floor(sec / 60);
      if (min < 60) return `${min}m`;
      const hrs = Math.floor(min / 60);
      if (hrs < 24) return `${hrs}h`;
      const days = Math.floor(hrs / 24);
      if (days === 1) return 'Yesterday';
      if (days < 7) return `${days}d`;
      return new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  }

  formatTime(t?: string | Date): string {
    if (!t) return '';
    try {
      return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  scrollToBottom(): void {
    setTimeout(() => {
      const el = this.msgBox?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    }, 50);
  }
}

export { ChatPageComponent as ChatComponent };
