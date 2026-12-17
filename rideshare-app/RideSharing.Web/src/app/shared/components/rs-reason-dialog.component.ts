import { Component, Input, Output, EventEmitter, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RsIconComponent } from '../rs-icon.component';

export interface ReasonDialogResult {
  reason: string;
  untilDate?: string;
  force?: boolean;
}

@Component({
  selector: 'app-rs-reason-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, RsIconComponent],
  template: `
    @if (open) {
      <div class="rd-scrim" (click)="cancel()">
        <div class="rd-modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div class="rd-head">
            <div class="rd-icon" [class.danger]="danger">
              <app-rs-icon [name]="danger ? 'alert-triangle' : 'shield'" [size]="20" [color]="danger ? '#dc2626' : '#12b76a'"></app-rs-icon>
            </div>
            <div class="rd-titles">
              <h3>{{ title }}</h3>
              @if (subtitle) {
                <p>{{ subtitle }}</p>
              }
            </div>
            <button type="button" class="rd-x" (click)="cancel()" aria-label="Close">
              <app-rs-icon name="x" [size]="18" color="#64748b"></app-rs-icon>
            </button>
          </div>

          <div class="rd-body">
            @if (showUntilDate) {
              <div class="rd-field">
                <label>Suspend until (optional)</label>
                <input type="date" [(ngModel)]="untilDate" class="rd-input" />
              </div>
            }

            <div class="rd-field">
              <label>{{ reasonLabel }} <span class="req">*</span></label>
              <textarea
                [(ngModel)]="reason"
                rows="3"
                class="rd-textarea"
                [placeholder]="reasonPlaceholder"
              ></textarea>
              @if (errorMsg()) {
                <span class="rd-error">{{ errorMsg() }}</span>
              }
            </div>

            @if (showForceOption) {
              <label class="rd-check">
                <input type="checkbox" [(ngModel)]="force" />
                <span>{{ forceLabel }}</span>
              </label>
            }
          </div>

          <div class="rd-actions">
            <button type="button" class="rd-btn ghost" (click)="cancel()">Cancel</button>
            <button type="button" class="rd-btn" [class.danger]="danger" (click)="submit()">
              {{ confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .rd-scrim {
      position: fixed;
      inset: 0;
      z-index: 1400;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(4px);
      display: grid;
      place-items: center;
      padding: 12px;
    }

    .rd-modal {
      width: 440px;
      max-width: calc(100vw - 24px);
      box-sizing: border-box;
      background: #ffffff;
      border-radius: 20px;
      border: 1px solid rgba(15, 23, 42, 0.08);
      box-shadow: 0 24px 56px rgba(15, 23, 42, 0.22);
      padding: 20px;
    }

    .rd-head {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 16px;
    }

    .rd-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: rgba(18, 183, 106, 0.12);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .rd-icon.danger {
      background: rgba(220, 38, 38, 0.12);
    }

    .rd-titles {
      flex: 1;
      min-width: 0;
    }

    .rd-titles h3 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: #0f172a;
    }

    .rd-titles p {
      margin: 4px 0 0;
      font-size: 0.85rem;
      color: #64748b;
      line-height: 1.4;
    }

    .rd-x {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: none;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex-shrink: 0;
    }

    .rd-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .rd-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .rd-field label {
      font-size: 0.82rem;
      font-weight: 600;
      color: #334155;
    }

    .req { color: #dc2626; }

    .rd-input, .rd-textarea {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid rgba(15, 23, 42, 0.16);
      border-radius: 12px;
      padding: 10px 12px;
      font-size: 0.875rem;
      font-family: inherit;
      color: #0f172a;
      background: #f8fafc;
    }

    .rd-input:focus, .rd-textarea:focus {
      outline: none;
      border-color: #12b76a;
      background: #ffffff;
    }

    .rd-error {
      font-size: 0.78rem;
      color: #dc2626;
      font-weight: 500;
    }

    .rd-check {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 0.83rem;
      color: #334155;
      cursor: pointer;
      padding: 8px 10px;
      border-radius: 10px;
      background: #fef2f2;
      border: 1px solid rgba(220, 38, 38, 0.16);
    }

    .rd-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 18px;
      flex-wrap: wrap;
    }

    .rd-btn {
      min-height: 44px;
      padding: 0 18px;
      border-radius: 999px;
      border: none;
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      background: #12b76a;
      color: #ffffff;
    }

    .rd-btn.ghost {
      background: #f1f5f9;
      color: #334155;
    }

    .rd-btn.danger {
      background: #dc2626;
      color: #ffffff;
    }
  `]
})
export class RsReasonDialogComponent {
  @Input() open = false;
  @Input() title = 'Confirm action';
  @Input() subtitle = '';
  @Input() confirmLabel = 'Confirm';
  @Input() reasonLabel = 'Reason';
  @Input() reasonPlaceholder = 'Enter a clear reason for the audit log...';
  @Input() danger = true;
  @Input() showUntilDate = false;
  @Input() showForceOption = false;
  @Input() forceLabel = 'Force action even if user has active rides';

  @Output() confirmed = new EventEmitter<ReasonDialogResult>();
  @Output() cancelled = new EventEmitter<void>();

  reason = '';
  untilDate = '';
  force = false;
  errorMsg = signal('');

  submit(): void {
    const trimmed = this.reason.trim();
    if (trimmed.length < 3) {
      this.errorMsg.set('Please provide a reason (at least 3 characters).');
      return;
    }
    this.errorMsg.set('');
    this.confirmed.emit({
      reason: trimmed,
      untilDate: this.untilDate || undefined,
      force: this.force
    });
    this.reset();
  }

  cancel(): void {
    this.reset();
    this.cancelled.emit();
  }

  private reset(): void {
    this.reason = '';
    this.untilDate = '';
    this.force = false;
    this.errorMsg.set('');
  }
}
