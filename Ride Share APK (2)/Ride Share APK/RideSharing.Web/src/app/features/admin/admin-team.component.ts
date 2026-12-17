import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { RsIconComponent } from '../../shared/rs-icon.component';
import { AuthService } from '../../core/services/auth.service';
import { AdminAuditLogComponent } from './admin-audit-log.component';

export interface AdminModuleDef {
  key: string;
  name: string;
  desc: string;
  icon: string;
}

export const ADMIN_MODULES: AdminModuleDef[] = [
  { key: 'live_operations', name: 'Live Operations', desc: 'Fleet map, GPS tracking & live KPIs', icon: 'activity' },
  { key: 'rides_dispatch', name: 'Rides & Dispatch', desc: 'Ride history, overrides, cancel/complete', icon: 'car' },
  { key: 'drivers', name: 'Drivers', desc: 'Driver profiles, CNIC, KYC & seat management', icon: 'user' },
  { key: 'passengers', name: 'Passengers', desc: 'Passenger directory, suspension & ride logs', icon: 'users' },
  { key: 'wallets_topups', name: 'Wallets & Top-ups', desc: 'EasyPaisa top-up approval queue & balance', icon: 'wallet' },
  { key: 'payments_commission', name: 'Payments & Commission', desc: 'Commission reports & revenue ledger', icon: 'banknote' },
  { key: 'sos_command', name: 'SOS Command', desc: 'Emergency dispatch, dials & incident resolution', icon: 'shield' },
  { key: 'support_faq', name: 'Support & FAQ', desc: 'Support tickets, reply composer & dynamic FAQ', icon: 'headset' },
  { key: 'system_settings', name: 'System Settings', desc: 'Platform parameters & per-km pricing', icon: 'sliders' }
];

export interface SubAdminItem {
  id: string;
  fullName: string;
  email: string;
  phoneNumber?: string;
  adminLevel: string;
  allowedModules: string[];
  isActive: boolean;
  createdAt: string;
}

@Component({
  selector: 'app-admin-team',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, AdminAuditLogComponent],
  template: `
    <div class="team-page">
      <!-- Header with Status Badges and Counter Pill -->
      <header class="page-header">
        <div class="header-left">
          <div class="badge-row">
            <span class="section-chip emerald">Super Admin Access</span>
            <span class="section-chip blue">Role-Based Access Control</span>
          </div>
          <h1 class="page-title">Admin Team &amp; Roles</h1>
          <p class="page-sub">
            Manage up to 10 sub-admins and choose which sections they can access.
          </p>
        </div>

        <div class="header-actions">
          <div class="limit-counter-pill" [class.maxed]="subAdmins().length >= maxLimit()">
            <span class="count-bold">{{ subAdmins().length }} / {{ maxLimit() }}</span>
            <span class="count-sub">Sub-admins used</span>
          </div>

          <button
            type="button"
            class="pill-btn primary create-btn"
            [disabled]="subAdmins().length >= maxLimit()"
            (click)="openCreateModal()"
          >
            <app-rs-icon name="plus" [size]="16" color="#ffffff"></app-rs-icon>
            <span>Create sub-admin</span>
          </button>
        </div>
      </header>

      <!-- Feedback Toast Banner -->
      @if (toastMessage()) {
        <div class="toast-banner" [class.error]="isToastError()">
          <app-rs-icon [name]="isToastError() ? 'alert-triangle' : 'check'" [size]="18" [color]="isToastError() ? '#dc2626' : '#12b76a'"></app-rs-icon>
          <span>{{ toastMessage() }}</span>
        </div>
      }

      <!-- Sub-Admin Cards List -->
      <div class="team-card glass">
        <div class="card-head">
          <div class="ch-left">
            <h2 class="ch-title">Sub-Admin Accounts</h2>
            <span class="ch-sub">Active administrators with tailored module permissions</span>
          </div>
          <button type="button" class="btn-refresh" (click)="loadTeam()" [disabled]="isLoading()">
            <app-rs-icon name="rotate-cw" [size]="16" color="#475569"></app-rs-icon>
            <span>Refresh</span>
          </button>
        </div>

        @if (isLoading()) {
          <div class="skeleton-list">
            <div class="skeleton-row" *ngFor="let i of [1,2,3]"></div>
          </div>
        } @else if (subAdmins().length === 0) {
          <div class="empty-state">
            <div class="empty-icon-wrap">
              <app-rs-icon name="users" [size]="36" color="#94a3b8"></app-rs-icon>
            </div>
            <h3 class="empty-title">No sub-admin accounts created</h3>
            <p class="empty-sub">
              Create up to 10 sub-admins and assign only the sections they need.
            </p>
            <button type="button" class="pill-btn primary" (click)="openCreateModal()">
              <app-rs-icon name="plus" [size]="16" color="#ffffff"></app-rs-icon>
              <span>Add sub-admin</span>
            </button>
          </div>
        } @else {
          <div class="subadmin-grid">
            @for (admin of subAdmins(); track admin.id) {
              <div class="admin-item-card" [class.inactive]="!admin.isActive">
                <div class="aic-main">
                  <div class="aic-avatar">{{ getInitials(admin.fullName) }}</div>
                  <div class="aic-details">
                    <div class="aic-title-row">
                      <strong class="aic-name">{{ admin.fullName }}</strong>
                      <span class="status-pill" [class.active]="admin.isActive" [class.inactive]="!admin.isActive">
                        {{ admin.isActive ? 'Active' : 'Deactivated' }}
                      </span>
                    </div>
                    <div class="aic-meta">
                      <span class="meta-item">{{ admin.email }}</span>
                      @if (admin.phoneNumber) {
                        <span class="meta-dot">•</span>
                        <span class="meta-item">{{ admin.phoneNumber }}</span>
                      }
                      <span class="meta-dot">•</span>
                      <span class="meta-item">Joined {{ admin.createdAt | date:'mediumDate' }}</span>
                    </div>
                  </div>
                </div>

                <!-- Assigned Modules Badges -->
                <div class="aic-modules-section">
                  <span class="modules-lbl">Assigned modules ({{ admin.allowedModules.length }}):</span>
                  <div class="module-chips-wrap">
                    @if (admin.allowedModules.length === 0) {
                      <span class="chip-empty">No modules assigned</span>
                    } @else {
                      @for (modKey of admin.allowedModules; track modKey) {
                        <span class="module-chip">
                          <app-rs-icon [name]="getModuleIcon(modKey)" [size]="12" color="#027a48"></app-rs-icon>
                          <span>{{ getModuleName(modKey) }}</span>
                        </span>
                      }
                    }
                  </div>
                </div>

                <!-- Card Actions -->
                <div class="aic-actions">
                  <button type="button" class="btn-action edit" (click)="openEditModal(admin)">
                    <app-rs-icon name="edit" [size]="15" color="#12b76a"></app-rs-icon>
                    <span>Edit permissions</span>
                  </button>

                  <button
                    type="button"
                    class="btn-action toggle"
                    [class.off]="admin.isActive"
                    (click)="toggleStatus(admin)"
                  >
                    <span>{{ admin.isActive ? 'Deactivate' : 'Activate' }}</span>
                  </button>

                  <button type="button" class="btn-action delete" (click)="openDeleteModal(admin)">
                    <app-rs-icon name="trash" [size]="15" color="#dc2626"></app-rs-icon>
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            }
          </div>
        }
      </div>

      <!-- ======================================================== -->
      <!-- CREATE SUB-ADMIN MODAL                                  -->
      <!-- ======================================================== -->
      @if (createModalOpen()) {
        <div class="modal-scrim" (click)="closeCreateModal()">
          <div class="modal-dialog glass" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="mh-icon emerald">
                <app-rs-icon name="users" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <div class="mh-text">
                <h3 class="mh-title">Create Sub-Admin User</h3>
                <span class="mh-sub">This user will only see the sections checked below.</span>
              </div>
              <button type="button" class="modal-close-btn" (click)="closeCreateModal()">
                <app-rs-icon name="x" [size]="18" color="#64748b"></app-rs-icon>
              </button>
            </div>

            @if (createError()) {
              <div class="inline-err-banner">
                <app-rs-icon name="alert-triangle" [size]="16" color="#dc2626"></app-rs-icon>
                <span>{{ createError() }}</span>
              </div>
            }

            <form class="modal-form" (ngSubmit)="submitCreate()">
              <div class="form-group">
                <label class="form-label">Full Name *</label>
                <input
                  type="text"
                  class="form-input"
                  [(ngModel)]="newAdmin.fullName"
                  name="fullName"
                  placeholder="e.g. Tariq Mehmood"
                  required
                />
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">Login Username / Email *</label>
                  <input
                    type="email"
                    class="form-input"
                    [(ngModel)]="newAdmin.email"
                    name="email"
                    placeholder="e.g. tariq@rideshare.pk"
                    required
                  />
                </div>
                <div class="form-group">
                  <label class="form-label">Phone Number</label>
                  <input
                    type="tel"
                    class="form-input"
                    [(ngModel)]="newAdmin.phoneNumber"
                    name="phoneNumber"
                    placeholder="e.g. 03001234567"
                  />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">Temporary Password *</label>
                <input
                  type="password"
                  class="form-input"
                  [(ngModel)]="newAdmin.password"
                  name="password"
                  placeholder="Minimum 6 characters"
                  required
                />
              </div>

              <!-- Module Checkbox Section -->
              <div class="form-group">
                <div class="modules-header-row">
                  <label class="form-label">Permitted Admin Modules ({{ selectedModules().length }} / 9) *</label>
                  <div class="quick-select-links">
                    <button type="button" class="btn-link" (click)="selectAllModules()">Select all</button>
                    <span class="link-sep">•</span>
                    <button type="button" class="btn-link" (click)="clearAllModules()">Clear</button>
                  </div>
                </div>

                <div class="modules-checklist-grid">
                  @for (mod of allModules; track mod.key) {
                    <label class="module-check-card" [class.selected]="isModuleSelected(mod.key)">
                      <input
                        type="checkbox"
                        class="chk-input"
                        [checked]="isModuleSelected(mod.key)"
                        (change)="toggleModule(mod.key)"
                      />
                      <div class="mcc-info">
                        <div class="mcc-title">
                          <app-rs-icon [name]="mod.icon" [size]="14" [color]="isModuleSelected(mod.key) ? '#12b76a' : '#64748b'"></app-rs-icon>
                          <span>{{ mod.name }}</span>
                        </div>
                        <span class="mcc-desc">{{ mod.desc }}</span>
                      </div>
                    </label>
                  }
                </div>
              </div>

              <div class="modal-footer">
                <button type="button" class="pill-btn outlined" (click)="closeCreateModal()">
                  Cancel
                </button>
                <button
                  type="submit"
                  class="pill-btn primary"
                  [disabled]="isSubmitting() || !newAdmin.fullName.trim() || !newAdmin.email.trim() || !newAdmin.password.trim() || selectedModules().length === 0"
                >
                  <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                  <span>{{ isSubmitting() ? 'Creating…' : 'Create sub-admin' }}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      }

      <!-- ======================================================== -->
      <!-- EDIT PERMISSIONS MODAL                                  -->
      <!-- ======================================================== -->
      @if (editModalOpen() && editingAdmin()) {
        <div class="modal-scrim" (click)="closeEditModal()">
          <div class="modal-dialog glass" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="mh-icon emerald">
                <app-rs-icon name="edit" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <div class="mh-text">
                <h3 class="mh-title">Edit Permissions: {{ editingAdmin()?.fullName }}</h3>
                <span class="mh-sub">{{ editingAdmin()?.email }}</span>
              </div>
              <button type="button" class="modal-close-btn" (click)="closeEditModal()">
                <app-rs-icon name="x" [size]="18" color="#64748b"></app-rs-icon>
              </button>
            </div>

            <div class="modules-header-row" style="margin-top: 14px;">
              <span class="form-label">Permitted Modules ({{ editSelectedModules().length }} / 9)</span>
              <div class="quick-select-links">
                <button type="button" class="btn-link" (click)="selectAllEditModules()">Select all</button>
                <span class="link-sep">•</span>
                <button type="button" class="btn-link" (click)="clearAllEditModules()">Clear</button>
              </div>
            </div>

            <div class="modules-checklist-grid" style="margin-top: 10px;">
              @for (mod of allModules; track mod.key) {
                <label class="module-check-card" [class.selected]="isEditModuleSelected(mod.key)">
                  <input
                    type="checkbox"
                    class="chk-input"
                    [checked]="isEditModuleSelected(mod.key)"
                    (change)="toggleEditModule(mod.key)"
                  />
                  <div class="mcc-info">
                    <div class="mcc-title">
                      <app-rs-icon [name]="mod.icon" [size]="14" [color]="isEditModuleSelected(mod.key) ? '#12b76a' : '#64748b'"></app-rs-icon>
                      <span>{{ mod.name }}</span>
                    </div>
                    <span class="mcc-desc">{{ mod.desc }}</span>
                  </div>
                </label>
              }
            </div>

            <div class="modal-footer" style="margin-top: 20px;">
              <button type="button" class="pill-btn outlined" (click)="closeEditModal()">
                Cancel
              </button>
              <button
                type="button"
                class="pill-btn primary"
                [disabled]="isSubmitting() || editSelectedModules().length === 0"
                (click)="submitEditPermissions()"
              >
                <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                <span>{{ isSubmitting() ? 'Saving…' : 'Save permissions' }}</span>
              </button>
            </div>
          </div>
        </div>
      }

      <!-- ======================================================== -->
      <!-- DELETE CONFIRMATION MODAL                               -->
      <!-- ======================================================== -->
      @if (deleteModalOpen() && deletingAdmin()) {
        <div class="modal-scrim" (click)="closeDeleteModal()">
          <div class="modal-dialog glass danger-modal" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="mh-icon red">
                <app-rs-icon name="trash" [size]="20" color="#dc2626"></app-rs-icon>
              </div>
              <div class="mh-text">
                <h3 class="mh-title">Remove Sub-Admin</h3>
                <span class="mh-sub">This will permanently revoke all administrative access for this user.</span>
              </div>
              <button type="button" class="modal-close-btn" (click)="closeDeleteModal()">
                <app-rs-icon name="x" [size]="18" color="#64748b"></app-rs-icon>
              </button>
            </div>

            <p class="delete-msg">
              Are you sure you want to remove <strong>{{ deletingAdmin()?.fullName }}</strong> ({{ deletingAdmin()?.email }})?
            </p>

            <div class="modal-footer">
              <button type="button" class="pill-btn outlined" (click)="closeDeleteModal()">
                Cancel
              </button>
              <button
                type="button"
                class="pill-btn danger"
                [disabled]="isSubmitting()"
                (click)="confirmDelete()"
              >
                <app-rs-icon name="trash" [size]="16" color="#ffffff"></app-rs-icon>
                <span>{{ isSubmitting() ? 'Removing…' : 'Confirm remove' }}</span>
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Immutable Audit Log -->
      <section style="margin-top: 28px;">
        <h2 style="margin: 0 0 12px; font-size: 1.15rem; color: #0f172a;">Audit log (immutable)</h2>
        <app-admin-audit-log></app-admin-audit-log>
      </section>
    </div>
  `,
  styles: [`
    .team-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: 100%;
      box-sizing: border-box;
    }

    .page-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }

    .section-chip {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 4px 10px;
      border-radius: 9999px;
      letter-spacing: 0.04em;
    }

    .section-chip.emerald {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .section-chip.blue {
      background: #eff8ff;
      color: #175cd3;
      border: 1px solid #b2ddff;
    }

    .page-title {
      font-size: 1.6rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 6px 0;
      letter-spacing: -0.02em;
    }

    .page-sub {
      font-size: 0.88rem;
      color: #64748b;
      margin: 0;
      max-width: 680px;
      line-height: 1.45;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }

    .limit-counter-pill {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 4px 14px;
      border-radius: 9999px;
      background: #ffffff;
      border: 1.5px solid #12b76a;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.12);
      min-height: 44px;
      box-sizing: border-box;
    }

    .limit-counter-pill.maxed {
      border-color: #d97706;
      background: #fffbeb;
    }

    .count-bold {
      font-size: 0.88rem;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.1;
    }

    .count-sub {
      font-size: 0.68rem;
      font-weight: 600;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .pill-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      border: none;
      transition: all 0.15s ease;
      white-space: nowrap;
      box-sizing: border-box;
    }

    .pill-btn.primary {
      background: #12b76a;
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(18, 183, 106, 0.25);
    }

    .pill-btn.primary:hover:not(:disabled) {
      background: #0e9355;
    }

    .pill-btn.primary:disabled {
      background: #94a3b8;
      cursor: not-allowed;
      box-shadow: none;
    }

    .pill-btn.outlined {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      color: #475569;
    }

    .pill-btn.outlined:hover {
      background: #f8fafc;
      border-color: #94a3b8;
    }

    .pill-btn.danger {
      background: #dc2626;
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(220, 38, 38, 0.25);
    }

    .pill-btn.danger:hover {
      background: #b91c1c;
    }

    .toast-banner {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 18px;
      border-radius: 12px;
      background: #ecfdf3;
      border: 1px solid #a6f4c5;
      color: #027a48;
      font-size: 0.85rem;
      font-weight: 600;
    }

    .toast-banner.error {
      background: #fef2f2;
      border-color: #fecaca;
      color: #dc2626;
    }

    .glass {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 16px;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
    }

    .team-card {
      padding: 20px;
      box-sizing: border-box;
      width: 100%;
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 20px;
      gap: 12px;
      flex-wrap: wrap;
    }

    .ch-title {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 2px 0;
    }

    .ch-sub {
      font-size: 0.8rem;
      color: #64748b;
    }

    .btn-refresh {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 9999px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      color: #475569;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .subadmin-grid {
      display: flex;
      flex-direction: column;
      gap: 14px;
      width: 100%;
      box-sizing: border-box;
    }

    .admin-item-card {
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 16px 18px;
      background: #fafafa;
      display: flex;
      flex-direction: column;
      gap: 12px;
      transition: all 0.15s ease;
      box-sizing: border-box;
    }

    .admin-item-card:hover {
      border-color: #cbd5e1;
      background: #ffffff;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.04);
    }

    .admin-item-card.inactive {
      opacity: 0.65;
      background: #f1f5f9;
    }

    .aic-main {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .aic-avatar {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #12b76a;
      color: #ffffff;
      font-size: 0.95rem;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .aic-details {
      flex: 1;
      min-width: 0;
    }

    .aic-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .aic-name {
      font-size: 0.96rem;
      font-weight: 800;
      color: #0f172a;
    }

    .status-pill {
      font-size: 0.7rem;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 9999px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .status-pill.active {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .status-pill.inactive {
      background: #f1f5f9;
      color: #64748b;
      border: 1px solid #cbd5e1;
    }

    .aic-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 4px;
      font-size: 0.8rem;
      color: #64748b;
      flex-wrap: wrap;
    }

    .meta-dot {
      color: #cbd5e1;
    }

    .aic-modules-section {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .modules-lbl {
      font-size: 0.74rem;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .module-chips-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .module-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 9999px;
      background: #ecfdf3;
      border: 1px solid #a6f4c5;
      color: #027a48;
      font-size: 0.74rem;
      font-weight: 600;
    }

    .chip-empty {
      font-size: 0.78rem;
      color: #94a3b8;
      font-style: italic;
    }

    .aic-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      flex-wrap: wrap;
    }

    .btn-action {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 38px;
      padding: 0 14px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #334155;
      transition: all 0.15s ease;
    }

    .btn-action.edit:hover {
      border-color: #12b76a;
      color: #027a48;
    }

    .btn-action.toggle {
      border-color: #cbd5e1;
    }

    .btn-action.toggle.off {
      color: #64748b;
    }

    .btn-action.delete {
      color: #dc2626;
      border-color: #fecaca;
    }

    .btn-action.delete:hover {
      background: #fef2f2;
    }

    /* Modals */
    .modal-scrim {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 1050;
      box-sizing: border-box;
    }

    .modal-dialog {
      width: 580px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      max-height: 90vh;
      overflow-y: auto;
      padding: 24px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.18);
    }

    .modal-dialog.danger-modal {
      width: 440px;
    }

    .modal-header {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 16px;
      position: relative;
    }

    .mh-icon {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .mh-icon.emerald {
      background: #ecfdf3;
    }

    .mh-icon.red {
      background: #fef2f2;
    }

    .mh-text {
      flex: 1;
    }

    .mh-title {
      font-size: 1.15rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 2px 0;
    }

    .mh-sub {
      font-size: 0.8rem;
      color: #64748b;
    }

    .modal-close-btn {
      background: transparent;
      border: none;
      cursor: pointer;
      padding: 4px;
    }

    .inline-err-banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #dc2626;
      font-size: 0.82rem;
      font-weight: 600;
      margin-bottom: 16px;
    }

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .form-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    @media (max-width: 540px) {
      .form-row {
        grid-template-columns: 1fr;
      }
    }

    .form-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .form-label {
      font-size: 0.82rem;
      font-weight: 700;
      color: #334155;
    }

    .form-input {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      font-size: 0.86rem;
      outline: none;
      box-sizing: border-box;
      background: #ffffff;
      font-family: inherit;
    }

    .form-input:focus {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.12);
    }

    .modules-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .quick-select-links {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .btn-link {
      background: transparent;
      border: none;
      color: #12b76a;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      padding: 0;
    }

    .btn-link:hover {
      text-decoration: underline;
    }

    .link-sep {
      color: #cbd5e1;
      font-size: 0.7rem;
    }

    .modules-checklist-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    @media (max-width: 540px) {
      .modules-checklist-grid {
        grid-template-columns: 1fr;
      }
    }

    .module-check-card {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      cursor: pointer;
      transition: all 0.15s ease;
      box-sizing: border-box;
    }

    .module-check-card:hover {
      border-color: #cbd5e1;
      background: #ffffff;
    }

    .module-check-card.selected {
      border-color: #12b76a;
      background: #ecfdf3;
    }

    .chk-input {
      margin-top: 3px;
      cursor: pointer;
      accent-color: #12b76a;
    }

    .mcc-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .mcc-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
      font-weight: 700;
      color: #0f172a;
    }

    .mcc-desc {
      font-size: 0.72rem;
      color: #64748b;
      line-height: 1.3;
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 10px;
    }

    .delete-msg {
      font-size: 0.88rem;
      color: #334155;
      line-height: 1.45;
      margin: 12px 0 16px 0;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 48px 16px;
    }

    .empty-icon-wrap {
      width: 72px;
      height: 72px;
      border-radius: 50%;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 14px;
    }

    .empty-title {
      font-size: 1.1rem;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 6px 0;
    }

    .empty-sub {
      font-size: 0.85rem;
      color: #64748b;
      max-width: 440px;
      margin: 0 0 20px 0;
      line-height: 1.45;
    }

    .skeleton-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .skeleton-row {
      height: 80px;
      border-radius: 12px;
      background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: pulse 1.5s infinite;
    }

    @keyframes pulse {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
  `]
})
export class AdminTeamComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = `${environment.apiUrl}/admin/team`;

  allModules = ADMIN_MODULES;
  maxLimit = signal<number>(10);
  subAdmins = signal<SubAdminItem[]>([]);
  isLoading = signal<boolean>(false);
  isSubmitting = signal<boolean>(false);

  toastMessage = signal<string | null>(null);
  isToastError = signal<boolean>(false);

  // Create Modal
  createModalOpen = signal<boolean>(false);
  createError = signal<string | null>(null);
  newAdmin = {
    fullName: '',
    email: '',
    password: '',
    phoneNumber: ''
  };
  selectedModules = signal<string[]>(['support_faq']);

  // Edit Permissions Modal
  editModalOpen = signal<boolean>(false);
  editingAdmin = signal<SubAdminItem | null>(null);
  editSelectedModules = signal<string[]>([]);

  // Delete Modal
  deleteModalOpen = signal<boolean>(false);
  deletingAdmin = signal<SubAdminItem | null>(null);

  ngOnInit(): void {
    this.loadTeam();
  }

  loadTeam(): void {
    this.isLoading.set(true);
    this.http.get<any>(this.api).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const data = res?.data || res || {};
        this.subAdmins.set(data.subAdmins || []);
        this.maxLimit.set(data.maxLimit || 10);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.showToast(err?.error?.message || 'Failed to load sub-admin team members.', true);
      }
    });
  }

  getInitials(name: string): string {
    if (!name) return 'SA';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }

  getModuleName(key: string): string {
    const found = ADMIN_MODULES.find(m => m.key === key);
    return found ? found.name : key;
  }

  getModuleIcon(key: string): string {
    const found = ADMIN_MODULES.find(m => m.key === key);
    return found ? found.icon : 'check';
  }

  // --- Create Modal Logic ---
  openCreateModal(): void {
    if (this.subAdmins().length >= this.maxLimit()) {
      this.showToast('Maximum limit of 10 sub-admin users reached.', true);
      return;
    }
    this.newAdmin = { fullName: '', email: '', password: '', phoneNumber: '' };
    this.selectedModules.set(['support_faq', 'live_operations']);
    this.createError.set(null);
    this.createModalOpen.set(true);
  }

  closeCreateModal(): void {
    this.createModalOpen.set(false);
  }

  isModuleSelected(key: string): boolean {
    return this.selectedModules().includes(key);
  }

  toggleModule(key: string): void {
    const curr = [...this.selectedModules()];
    const idx = curr.indexOf(key);
    if (idx >= 0) {
      curr.splice(idx, 1);
    } else {
      curr.push(key);
    }
    this.selectedModules.set(curr);
  }

  selectAllModules(): void {
    this.selectedModules.set(ADMIN_MODULES.map(m => m.key));
  }

  clearAllModules(): void {
    this.selectedModules.set([]);
  }

  submitCreate(): void {
    if (!this.newAdmin.fullName.trim() || !this.newAdmin.email.trim() || !this.newAdmin.password.trim()) {
      this.createError.set('Please fill out all required fields.');
      return;
    }
    if (this.selectedModules().length === 0) {
      this.createError.set('Please assign at least one permitted module.');
      return;
    }

    this.isSubmitting.set(true);
    this.createError.set(null);

    const payload = {
      fullName: this.newAdmin.fullName.trim(),
      email: this.newAdmin.email.trim(),
      password: this.newAdmin.password,
      phoneNumber: this.newAdmin.phoneNumber?.trim() || null,
      allowedModules: this.selectedModules()
    };

    this.http.post<any>(this.api, payload).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.closeCreateModal();
        this.showToast('Sub-admin user created successfully.');
        this.loadTeam();
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.createError.set(err?.error?.message || 'Failed to create sub-admin user.');
      }
    });
  }

  // --- Edit Permissions Modal Logic ---
  openEditModal(admin: SubAdminItem): void {
    this.editingAdmin.set(admin);
    this.editSelectedModules.set([...admin.allowedModules]);
    this.editModalOpen.set(true);
  }

  closeEditModal(): void {
    this.editModalOpen.set(false);
    this.editingAdmin.set(null);
  }

  isEditModuleSelected(key: string): boolean {
    return this.editSelectedModules().includes(key);
  }

  toggleEditModule(key: string): void {
    const curr = [...this.editSelectedModules()];
    const idx = curr.indexOf(key);
    if (idx >= 0) {
      curr.splice(idx, 1);
    } else {
      curr.push(key);
    }
    this.editSelectedModules.set(curr);
  }

  selectAllEditModules(): void {
    this.editSelectedModules.set(ADMIN_MODULES.map(m => m.key));
  }

  clearAllEditModules(): void {
    this.editSelectedModules.set([]);
  }

  submitEditPermissions(): void {
    const admin = this.editingAdmin();
    if (!admin) return;

    if (this.editSelectedModules().length === 0) {
      this.showToast('Please assign at least one module.', true);
      return;
    }

    this.isSubmitting.set(true);
    const payload = {
      allowedModules: this.editSelectedModules()
    };

    this.http.put<any>(`${this.api}/${admin.id}/permissions`, payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.closeEditModal();
        this.showToast('Permissions updated successfully.');
        this.loadTeam();
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.showToast(err?.error?.message || 'Failed to update permissions.', true);
      }
    });
  }

  // --- Toggle Status Logic ---
  toggleStatus(admin: SubAdminItem): void {
    const nextState = !admin.isActive;
    this.http.put<any>(`${this.api}/${admin.id}/status`, { isActive: nextState }).subscribe({
      next: () => {
        this.showToast(`Sub-admin ${admin.fullName} ${nextState ? 'activated' : 'deactivated'}.`);
        this.loadTeam();
      },
      error: (err) => {
        this.showToast(err?.error?.message || 'Failed to update status.', true);
      }
    });
  }

  // --- Delete Modal Logic ---
  openDeleteModal(admin: SubAdminItem): void {
    this.deletingAdmin.set(admin);
    this.deleteModalOpen.set(true);
  }

  closeDeleteModal(): void {
    this.deleteModalOpen.set(false);
    this.deletingAdmin.set(null);
  }

  confirmDelete(): void {
    const admin = this.deletingAdmin();
    if (!admin) return;

    this.isSubmitting.set(true);
    this.http.delete<any>(`${this.api}/${admin.id}`).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.closeDeleteModal();
        this.showToast(`Sub-admin ${admin.fullName} removed.`);
        this.loadTeam();
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.showToast(err?.error?.message || 'Failed to delete sub-admin.', true);
      }
    });
  }

  private showToast(msg: string, isError: boolean = false): void {
    this.toastMessage.set(msg);
    this.isToastError.set(isError);
    setTimeout(() => this.toastMessage.set(null), 4000);
  }
}
