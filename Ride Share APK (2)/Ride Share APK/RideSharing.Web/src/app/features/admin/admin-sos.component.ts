import { Component, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { SignalRService } from '../../core/services/signalr.service';
import { RsIconComponent } from '../../shared/rs-icon.component';
import {
  UnifiedMapComponent,
  UnifiedMapMarker,
  UnifiedMapCircle
} from '../../shared/components/unified-map/unified-map.component';
import { UnifiedGeoService } from '../../core/services/unified-geo.service';
import { environment } from '../../../environments/environment';

declare const L: any;

export interface SosAlertItem {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  userRole: string;
  rideId?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  status: string; // 'Active', 'Acknowledged', 'Resolved', 'CancelledByUser'
  triggeredAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  vehiclePlate?: string;
  driverName?: string;
  coPassengers?: string[];
  routeDescription?: string;
}

@Component({
  selector: 'app-admin-sos',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent, UnifiedMapComponent],
  template: `
    <div class="sos-page">
      <!-- Page Header -->
      <div class="page-header">
        <div>
          <div class="badge-row">
            <span class="section-chip red">Emergency Response</span>
            <span class="section-chip green">Live Dispatch Sync</span>
          </div>
          <h1 class="page-title">SOS Command Center</h1>
          <p class="page-sub">Track live SOS alerts, locations, and emergency calls.</p>
        </div>

        <div class="emergency-dials">
          <a href="tel:15" class="btn-dial police">
            <app-rs-icon name="phone" [size]="16" color="#ffffff"></app-rs-icon>
            <span>Police (15)</span>
          </a>
          <a href="tel:1122" class="btn-dial rescue">
            <app-rs-icon name="phone" [size]="16" color="#ffffff"></app-rs-icon>
            <span>Rescue (1122)</span>
          </a>
        </div>
      </div>

      <!-- Quick KPI Counters -->
      <div class="kpi-strip">
        <div class="kpi-card" [class.alert]="activeCount() > 0">
          <div class="kpi-icon red">
            <app-rs-icon name="shield" [size]="20" color="#dc2626"></app-rs-icon>
          </div>
          <div class="kpi-meta">
            <span class="kpi-label">Active emergencies</span>
            <strong class="kpi-val">{{ activeCount() }}</strong>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon amber">
            <app-rs-icon name="clock" [size]="20" color="#d97706"></app-rs-icon>
          </div>
          <div class="kpi-meta">
            <span class="kpi-label">Dispatched &amp; acknowledged</span>
            <strong class="kpi-val">{{ ackCount() }}</strong>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon green">
            <app-rs-icon name="check" [size]="20" color="#12b76a"></app-rs-icon>
          </div>
          <div class="kpi-meta">
            <span class="kpi-label">Resolved incidents</span>
            <strong class="kpi-val">{{ resolvedCount() }}</strong>
          </div>
        </div>
      </div>

      <!-- Main Split View: Incidents List + GPS Tracking Map -->
      <div class="sos-split-container">
        <!-- Left Panel: Incident List -->
        <div class="incident-column">
          <div class="toolbar-card">
            <div class="search-box">
              <app-rs-icon name="search" [size]="16" color="#94a3b8"></app-rs-icon>
              <input
                type="text"
                [(ngModel)]="searchQuery"
                placeholder="Search by name, phone, or ride ID..."
                class="search-input"
              />
              @if (searchQuery) {
                <button type="button" class="clear-btn" (click)="searchQuery = ''">
                  <app-rs-icon name="x" [size]="14" color="#64748b"></app-rs-icon>
                </button>
              }
            </div>

            <div class="filter-tabs">
              <button
                type="button"
                class="tab-pill"
                [class.active]="selectedTab() === 'All'"
                (click)="selectedTab.set('All')"
              >
                All ({{ alerts().length }})
              </button>
              <button
                type="button"
                class="tab-pill red-tab"
                [class.active]="selectedTab() === 'Active'"
                (click)="selectedTab.set('Active')"
              >
                Active ({{ activeCount() }})
              </button>
              <button
                type="button"
                class="tab-pill amber-tab"
                [class.active]="selectedTab() === 'Acknowledged'"
                (click)="selectedTab.set('Acknowledged')"
              >
                Acknowledged ({{ ackCount() }})
              </button>
              <button
                type="button"
                class="tab-pill"
                [class.active]="selectedTab() === 'Resolved'"
                (click)="selectedTab.set('Resolved')"
              >
                Resolved
              </button>
            </div>
          </div>

          <!-- Incidents Feed -->
          <div class="incident-feed">
            @if (loading()) {
              <div class="skeleton-card"></div>
              <div class="skeleton-card"></div>
            } @else if (filteredAlerts().length === 0) {
              <div class="empty-state">
                <app-rs-icon name="shield" [size]="44" color="#12b76a"></app-rs-icon>
                <h3>No emergency incidents</h3>
                <p>No active emergencies. New SOS alerts will appear here.</p>
              </div>
            } @else {
              @for (alert of filteredAlerts(); track alert.id) {
                <div
                  class="incident-card"
                  [class.selected]="selectedAlert()?.id === alert.id"
                  [class.is-emergency]="alert.status === 'Active'"
                  (click)="selectAlert(alert)"
                >
                  <div class="card-top">
                    <div class="status-tags">
                      <span class="status-pill" [ngClass]="getStatusPillClass(alert.status)">
                        @if (alert.status === 'Active') {
                          <span class="pulse-dot"></span>
                        }
                        {{ getStatusLabel(alert.status) }}
                      </span>
                      <span class="role-chip">{{ alert.userRole }}</span>
                    </div>
                    <span class="incident-time">{{ alert.triggeredAt | date:'shortTime' }}</span>
                  </div>

                  <div class="incident-body">
                    <div class="user-row">
                      <strong class="user-name">{{ alert.userName }}</strong>
                      <a [href]="'tel:' + alert.userPhone" class="phone-link" (click)="$event.stopPropagation()">
                        <app-rs-icon name="phone" [size]="14" color="#12b76a"></app-rs-icon>
                        <span>{{ alert.userPhone }}</span>
                      </a>
                    </div>

                    <div class="location-row">
                      <app-rs-icon name="map-pin" [size]="14" color="#ef4444"></app-rs-icon>
                      <span class="coords-text">{{ alert.latitude | number:'1.4-4' }}, {{ alert.longitude | number:'1.4-4' }}</span>
                    </div>

                    @if (alert.routeDescription) {
                      <div class="route-preview">
                        <app-rs-icon name="navigation" [size]="14" color="#64748b"></app-rs-icon>
                        <span>{{ alert.routeDescription }}</span>
                      </div>
                    }
                  </div>

                  <!-- Quick Action Strip -->
                  <div class="card-footer">
                    @if (alert.status === 'Active') {
                      <button
                        type="button"
                        class="pill-btn danger"
                        (click)="acknowledge(alert.id, $event)"
                      >
                        <app-rs-icon name="shield" [size]="15" color="#ffffff"></app-rs-icon>
                        <span>Acknowledge &amp; dispatch</span>
                      </button>
                    } @else if (alert.status === 'Acknowledged') {
                      <button
                        type="button"
                        class="pill-btn success"
                        (click)="openResolveModal(alert, $event)"
                      >
                        <app-rs-icon name="check" [size]="15" color="#ffffff"></app-rs-icon>
                        <span>Mark resolved</span>
                      </button>
                    } @else {
                      <span class="resolved-note">
                        Resolved {{ alert.resolvedAt ? (alert.resolvedAt | date:'short') : 'Closed' }}
                      </span>
                    }
                  </div>
                </div>
              }
            }
          </div>
        </div>

        <!-- Right Panel: Live Map & Selected Incident Dossier -->
        <div class="map-column">
          <!-- Live Map Container -->
          <div class="map-card">
            <div class="map-header">
              <div class="map-title-row">
                <app-rs-icon name="map-pin" [size]="18" color="#dc2626"></app-rs-icon>
                <strong>Incident GPS Tracking Map</strong>
              </div>
              @if (selectedAlert()) {
                <span class="tracking-target">Tracking: {{ selectedAlert()?.userName }} ({{ selectedAlert()?.userRole }})</span>
              }
            </div>
            <app-unified-map
              #unifiedSosMap
              class="sos-map-host"
              [center]="sosMapCenter()"
              [zoom]="14"
              [markers]="sosMapMarkers()"
              [circles]="sosMapCircles()"
              [showProviderBadge]="true"
            ></app-unified-map>
          </div>

          <!-- Incident Detailed Dossier -->
          @if (selectedAlert()) {
            <div class="dossier-card">
              <div class="dossier-header">
                <div>
                  <span class="dossier-tag">Incident Dossier</span>
                  <h3 class="dossier-title">{{ selectedAlert()?.userName }}</h3>
                </div>
                <span class="status-pill" [ngClass]="getStatusPillClass(selectedAlert()!.status)">
                  {{ getStatusLabel(selectedAlert()!.status) }}
                </span>
              </div>

              <div class="dossier-grid">
                <div class="dossier-item">
                  <span class="item-label">Contact Phone</span>
                  <strong class="item-value">
                    <a [href]="'tel:' + selectedAlert()?.userPhone" class="phone-link">
                      {{ selectedAlert()?.userPhone }}
                    </a>
                  </strong>
                </div>

                <div class="dossier-item">
                  <span class="item-label">Vehicle Plate</span>
                  <strong class="item-value">{{ selectedAlert()?.vehiclePlate || 'N/A' }}</strong>
                </div>

                <div class="dossier-item">
                  <span class="item-label">Assigned Driver</span>
                  <strong class="item-value">{{ selectedAlert()?.driverName || 'N/A' }}</strong>
                </div>

                <div class="dossier-item">
                  <span class="item-label">GPS Coordinates</span>
                  <strong class="item-value">{{ selectedAlert()?.latitude }}, {{ selectedAlert()?.longitude }}</strong>
                  @if (resolvedSosAddress()) {
                    <span style="font-size:0.78rem;color:#475569;margin-top:2px;">{{ resolvedSosAddress() }}</span>
                  }
                </div>

                <div class="dossier-item full-width">
                  <span class="item-label">Active Route &amp; Corridor</span>
                  <strong class="item-value">{{ selectedAlert()?.routeDescription || 'N/A' }}</strong>
                </div>

                @if (selectedAlert()?.coPassengers && selectedAlert()!.coPassengers!.length > 0) {
                  <div class="dossier-item full-width">
                    <span class="item-label">Co-Passengers in Vehicle</span>
                    <div class="passengers-tags">
                      @for (p of selectedAlert()!.coPassengers; track p) {
                        <span class="passenger-tag">{{ p }}</span>
                      }
                    </div>
                  </div>
                }

                @if (selectedAlert()?.resolutionNotes) {
                  <div class="dossier-item full-width">
                    <span class="item-label">Dispatch &amp; Resolution Notes</span>
                    <div class="notes-quote">{{ selectedAlert()?.resolutionNotes }}</div>
                  </div>
                }
              </div>

              <!-- Dossier Action Bar -->
              <div class="dossier-actions">
                @if (selectedAlert()?.status === 'Active') {
                  <button
                    type="button"
                    class="dossier-btn danger"
                    (click)="acknowledge(selectedAlert()!.id)"
                  >
                    <app-rs-icon name="shield" [size]="16" color="#ffffff"></app-rs-icon>
                    <span>Acknowledge</span>
                  </button>
                  <button
                    type="button"
                    class="dossier-btn slate"
                    (click)="resolveWithNote(selectedAlert()!.id, 'False alarm (investigated by dispatch)')"
                  >
                    <span>False alarm</span>
                  </button>
                } @else if (selectedAlert()?.status === 'Acknowledged') {
                  <button
                    type="button"
                    class="dossier-btn success"
                    (click)="openResolveModal(selectedAlert()!)"
                  >
                    <app-rs-icon name="check" [size]="16" color="#ffffff"></app-rs-icon>
                    <span>Mark resolved</span>
                  </button>
                }
              </div>
            </div>
          }
        </div>
      </div>

      <!-- Resolution Notes Modal -->
      @if (resolveModalOpen()) {
        <div class="modal-backdrop" (click)="resolveModalOpen.set(false)">
          <div class="modal-card" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="modal-icon green">
                <app-rs-icon name="check" [size]="20" color="#12b76a"></app-rs-icon>
              </div>
              <h3 class="modal-title">Resolve emergency incident</h3>
            </div>

            <p class="modal-desc">
              Add closing notes for this SOS alert.
            </p>

            <div class="input-group">
              <label class="input-label">Resolution &amp; Dispatch Notes</label>
              <textarea
                [(ngModel)]="resolutionNote"
                rows="3"
                placeholder="e.g. Police responder reached site. Passenger is safe and escorted home."
                class="form-textarea"
              ></textarea>
            </div>

            <div class="modal-actions">
              <button type="button" class="btn-cancel" (click)="resolveModalOpen.set(false)">
                Cancel
              </button>
              <button type="button" class="btn-confirm-success" (click)="confirmResolve()">
                Confirm resolution
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .sos-page {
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
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .section-chip.red {
      background: #fef2f2;
      color: #b42318;
      border: 1px solid #fecdca;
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

    .emergency-dials {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      width: 100%;
      box-sizing: border-box;
    }

    @media (min-width: 641px) {
      .emergency-dials {
        display: flex;
        width: auto;
      }
    }

    .btn-dial {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      color: #ffffff;
      text-decoration: none;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
      transition: all 0.15s ease;
      width: 100%;
      box-sizing: border-box;
    }

    @media (min-width: 641px) {
      .btn-dial {
        width: auto;
      }
    }

    .btn-dial.police {
      background: #1e3a8a;
    }

    .btn-dial.rescue {
      background: #b91c1c;
    }

    /* KPI Strip */
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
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
      transition: all 0.2s ease;
    }

    .kpi-card.alert {
      border-color: #f87171;
      background: #fef2f2;
      animation: pulse-border 2s infinite;
    }

    .kpi-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .kpi-icon.red { background: #fee2e2; }
    .kpi-icon.amber { background: #fef3c7; }
    .kpi-icon.green { background: #ecfdf3; }

    .kpi-meta {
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

    /* Split View */
    .sos-split-container {
      display: grid;
      grid-template-columns: 420px 1fr;
      gap: 16px;
      align-items: start;
    }

    @media (max-width: 1024px) {
      .sos-split-container {
        grid-template-columns: 1fr;
      }
    }

    /* Left Incident Column */
    .incident-column {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .toolbar-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .search-box {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 9999px;
      padding: 6px 14px;
      min-height: 44px;
      box-sizing: border-box;
    }

    .search-input {
      flex: 1;
      border: none;
      background: none;
      outline: none;
      font-size: 0.84rem;
      color: #0f172a;
    }

    .clear-btn {
      background: none;
      border: none;
      padding: 4px;
      cursor: pointer;
    }

    .filter-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      width: 100%;
      box-sizing: border-box;
      padding-bottom: 2px;
    }

    @media (min-width: 641px) {
      .filter-tabs {
        display: flex;
        flex-wrap: wrap;
        width: auto;
      }
    }

    .tab-pill {
      min-height: 44px;
      padding: 6px 14px;
      border-radius: 9999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.15s ease;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      width: 100%;
      box-sizing: border-box;
    }

    @media (min-width: 641px) {
      .tab-pill {
        width: auto;
      }
    }

    .tab-pill.active {
      background: #0f172a;
      color: #ffffff;
      border-color: #0f172a;
    }

    .tab-pill.red-tab.active {
      background: #dc2626;
      border-color: #dc2626;
      color: #ffffff;
    }

    .tab-pill.amber-tab.active {
      background: #d97706;
      border-color: #d97706;
      color: #ffffff;
    }

    /* Incidents Feed */
    .incident-feed {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 650px;
      overflow-y: auto;
    }

    .incident-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      cursor: pointer;
      transition: all 0.15s ease;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
    }

    .incident-card:hover {
      border-color: #cbd5e1;
      transform: translateY(-1px);
    }

    .incident-card.selected {
      border-color: #12b76a;
      box-shadow: 0 0 0 2px rgba(18, 183, 106, 0.2);
    }

    .incident-card.is-emergency {
      border-color: #fca5a5;
      background: #fffafa;
    }

    .card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .status-tags {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 9999px;
      font-size: 0.74rem;
      font-weight: 700;
    }

    .status-pill.emergency {
      background: #fee2e2;
      color: #dc2626;
      border: 1px solid #fca5a5;
    }

    .status-pill.ack {
      background: #fef3c7;
      color: #b45309;
      border: 1px solid #fde68a;
    }

    .status-pill.resolved {
      background: #ecfdf3;
      color: #027a48;
      border: 1px solid #a6f4c5;
    }

    .status-pill.cancelled {
      background: #f1f5f9;
      color: #475569;
      border: 1px solid #cbd5e1;
    }

    .pulse-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: #dc2626;
      animation: pulse 1s infinite;
    }

    .role-chip {
      padding: 2px 8px;
      border-radius: 6px;
      background: #f1f5f9;
      font-size: 0.72rem;
      font-weight: 600;
      color: #475569;
    }

    .incident-time {
      font-size: 0.76rem;
      color: #64748b;
    }

    .incident-body {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .user-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .user-name {
      font-size: 0.95rem;
      color: #0f172a;
    }

    .phone-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.8rem;
      color: #12b76a;
      text-decoration: none;
      font-weight: 600;
    }

    .location-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      color: #64748b;
    }

    .coords-text {
      font-family: monospace;
      color: #475569;
    }

    .route-preview {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.78rem;
      color: #475569;
      background: #f8fafc;
      padding: 6px 10px;
      border-radius: 8px;
    }

    .card-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding-top: 6px;
      border-top: 1px solid #f1f5f9;
    }

    .pill-btn {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 9999px;
      font-size: 0.8rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: none;
      cursor: pointer;
    }

    .pill-btn.danger {
      background: #dc2626;
      color: #ffffff;
    }

    .pill-btn.success {
      background: #12b76a;
      color: #ffffff;
    }

    .resolved-note {
      font-size: 0.76rem;
      color: #94a3b8;
    }

    /* Right Map Column */
    .map-column {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .map-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .map-header {
      padding: 12px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid #e2e8f0;
      background: #ffffff;
    }

    .map-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.9rem;
      color: #0f172a;
    }

    .tracking-target {
      font-size: 0.8rem;
      font-weight: 600;
      color: #dc2626;
      background: #fef2f2;
      padding: 3px 10px;
      border-radius: 9999px;
    }

    .sos-map-host {
      width: 100%;
      height: 380px;
      background: #f1f5f9;
    }

    /* Dossier Card */
    .dossier-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }

    .dossier-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .dossier-tag {
      font-size: 0.72rem;
      font-weight: 700;
      color: #dc2626;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .dossier-title {
      font-size: 1.25rem;
      font-weight: 800;
      color: #0f172a;
      margin: 2px 0 0 0;
    }

    .dossier-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 14px;
    }

    .dossier-item {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .dossier-item.full-width {
      grid-column: 1 / -1;
    }

    .item-label {
      font-size: 0.74rem;
      color: #64748b;
      font-weight: 600;
    }

    .item-value {
      font-size: 0.9rem;
      color: #0f172a;
    }

    .passengers-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }

    .passenger-tag {
      padding: 4px 10px;
      border-radius: 9999px;
      background: #f1f5f9;
      font-size: 0.78rem;
      font-weight: 600;
      color: #334155;
    }

    .notes-quote {
      background: #f8fafc;
      border-left: 3px solid #12b76a;
      padding: 8px 12px;
      border-radius: 0 8px 8px 0;
      font-size: 0.85rem;
      color: #334155;
      margin-top: 4px;
    }

    .dossier-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding-top: 12px;
      border-top: 1px solid #f1f5f9;
    }

    .dossier-btn {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      font-size: 0.82rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      border: 1px solid transparent;
    }

    .dossier-btn.danger {
      background: #dc2626;
      color: #ffffff;
    }

    .dossier-btn.success {
      background: #12b76a;
      color: #ffffff;
    }

    .dossier-btn.slate {
      background: #ffffff;
      border-color: #cbd5e1;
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
      width: 460px;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    }

    .modal-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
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

    .modal-desc {
      color: #64748b;
      font-size: 0.88rem;
      margin: 0 0 16px 0;
      line-height: 1.4;
    }

    .input-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 20px;
    }

    .input-label {
      font-size: 0.8rem;
      font-weight: 700;
      color: #334155;
    }

    .form-textarea {
      width: 100%;
      padding: 10px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      font-size: 0.88rem;
      outline: none;
      box-sizing: border-box;
      resize: vertical;
    }

    .form-textarea:focus {
      border-color: #12b76a;
    }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
    }

    .btn-cancel {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 9999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #475569;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-confirm-success {
      min-height: 44px;
      padding: 0 20px;
      border-radius: 9999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 700;
      cursor: pointer;
    }

    .skeleton-card {
      height: 110px;
      background: #f1f5f9;
      border-radius: 16px;
      animation: pulse 1.5s infinite;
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
      font-size: 1.05rem;
      color: #0f172a;
    }

    .empty-state p {
      margin: 0;
      font-size: 0.84rem;
      color: #64748b;
    }

    @keyframes pulse-border {
      0%, 100% { border-color: #f87171; box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.4); }
      50% { border-color: #ef4444; box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.2); }
    }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
  `]
})
export class AdminSosComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('unifiedSosMap') unifiedSosMap?: UnifiedMapComponent;

  private http = inject(HttpClient);
  private signalR = inject(SignalRService);
  private unifiedGeo = inject(UnifiedGeoService);

  sosMapCenter = signal<{ lat: number; lng: number }>({ lat: 33.6844, lng: 73.0479 });
  sosMapMarkers = signal<UnifiedMapMarker[]>([]);
  sosMapCircles = signal<UnifiedMapCircle[]>([]);
  resolvedSosAddress = signal<string>('');

  loading = signal(false);
  alerts = signal<SosAlertItem[]>([]);
  selectedAlert = signal<SosAlertItem | null>(null);

  searchQuery = '';
  selectedTab = signal<string>('All');

  resolveModalOpen = signal(false);
  resolutionNote = '';

  private map: any = null;
  private currentMarker: any = null;
  private currentCircle: any = null;
  private subs: Subscription[] = [];
  private api = `${environment.apiUrl}/admin`;

  activeCount = computed(() => this.alerts().filter(a => a.status === 'Active').length);
  ackCount = computed(() => this.alerts().filter(a => a.status === 'Acknowledged').length);
  resolvedCount = computed(() => this.alerts().filter(a => a.status === 'Resolved').length);

  filteredAlerts = computed(() => {
    let list = this.alerts();
    const tab = this.selectedTab();
    if (tab === 'Active') {
      list = list.filter(a => a.status === 'Active');
    } else if (tab === 'Acknowledged') {
      list = list.filter(a => a.status === 'Acknowledged');
    } else if (tab === 'Resolved') {
      list = list.filter(a => a.status === 'Resolved' || a.status === 'CancelledByUser' || a.status === 'CancelledUserSafe');
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(a =>
        a.userName.toLowerCase().includes(q) ||
        a.userPhone.includes(q) ||
        (a.rideId && a.rideId.toLowerCase().includes(q)) ||
        (a.vehiclePlate && a.vehiclePlate.toLowerCase().includes(q))
      );
    }
    return list;
  });

  ngOnInit(): void {
    this.loadAlerts();

    // SignalR listeners for real-time SOS lifecycle
    this.subs.push(
      this.signalR.sosAlert$.subscribe(() => {
        this.loadAlerts();
      }),
      this.signalR.sosStatusChanged$.subscribe(() => {
        this.loadAlerts();
      }),
      this.signalR.sosResolved$.subscribe(() => {
        this.loadAlerts();
      }),
      this.signalR.sosCancelledSafe$.subscribe(() => {
        this.loadAlerts();
      })
    );
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.initMap();
    }, 200);
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  loadAlerts(): void {
    this.loading.set(true);
    this.http.get<any>(`${this.api}/sos`).subscribe({
      next: (res) => {
        this.loading.set(false);
        const data: SosAlertItem[] = res?.data || [];
        this.alerts.set(data);

        // Auto-select first active or first alert if none selected
        if (!this.selectedAlert() && data.length > 0) {
          const activeFirst = data.find(a => a.status === 'Active') || data[0];
          this.selectAlert(activeFirst);
        } else if (this.selectedAlert()) {
          const updated = data.find(a => a.id === this.selectedAlert()!.id);
          if (updated) {
            this.selectedAlert.set(updated);
            this.updateMapMarker(updated);
          }
        }
      },
      error: () => {
        this.loading.set(false);
      }
    });
  }

  selectAlert(alert: SosAlertItem): void {
    this.selectedAlert.set(alert);
    this.updateMapMarker(alert);
  }

  private initMap(): void {
    if (this.selectedAlert()) {
      this.updateMapMarker(this.selectedAlert()!);
    }
  }

  private updateMapMarker(alert: SosAlertItem): void {
    const lat = alert.latitude || 33.6844;
    const lng = alert.longitude || 73.0479;
    const markerColor = alert.status === 'Active' ? '#dc2626' : alert.status === 'Acknowledged' ? '#d97706' : '#12b76a';

    this.sosMapCenter.set({ lat, lng });
    this.sosMapMarkers.set([
      {
        id: alert.id,
        lat,
        lng,
        type: 'sos',
        label: `${alert.userName} (${alert.status})`,
        popupHtml: `<div style="font-size:13px;"><strong>${alert.userName}</strong><br/>Role: ${alert.userRole} | Phone: ${alert.userPhone}<br/>Status: ${alert.status}</div>`
      }
    ]);
    this.sosMapCircles.set(
      alert.accuracyMeters
        ? [
            {
              id: 'sos-accuracy',
              center: { lat, lng },
              radiusMeters: alert.accuracyMeters,
              strokeColor: markerColor,
              fillColor: markerColor,
              fillOpacity: 0.15
            }
          ]
        : []
    );

    this.resolvedSosAddress.set('');
    this.unifiedGeo.reverseGeocode(lat, lng).subscribe((addr) => {
      this.resolvedSosAddress.set(addr);
    });
  }

  acknowledge(id: string, event?: Event): void {
    if (event) event.stopPropagation();

    this.http.post<any>(`${this.api}/sos/${id}/acknowledge`, { notes: 'Help dispatched via SOS Command Center.' }).subscribe({
      next: () => {
        this.loadAlerts();
      }
    });
  }

  openResolveModal(alert: SosAlertItem, event?: Event): void {
    if (event) event.stopPropagation();
    this.selectedAlert.set(alert);
    this.resolutionNote = '';
    this.resolveModalOpen.set(true);
  }

  confirmResolve(): void {
    const alert = this.selectedAlert();
    if (!alert) return;

    this.resolveWithNote(alert.id, this.resolutionNote || 'Incident closed by safety dispatch.');
    this.resolveModalOpen.set(false);
  }

  resolveWithNote(id: string, notes: string): void {
    this.http.post<any>(`${this.api}/sos/${id}/resolve`, { notes }).subscribe({
      next: () => {
        this.loadAlerts();
      }
    });
  }

  getStatusLabel(status: string): string {
    switch (status) {
      case 'Active': return 'Active emergency';
      case 'Acknowledged': return 'Acknowledged';
      case 'CancelledUserSafe': return 'Cancelled · User is safe';
      case 'CancelledByUser': return 'Cancelled · User is safe';
      case 'Resolved': return 'Resolved';
      default: return status;
    }
  }

  getStatusPillClass(status: string): string {
    switch (status) {
      case 'Active': return 'emergency';
      case 'Acknowledged': return 'ack';
      case 'Resolved': return 'resolved';
      case 'CancelledUserSafe': return 'cancelled';
      case 'CancelledByUser': return 'cancelled';
      default: return '';
    }
  }
}
