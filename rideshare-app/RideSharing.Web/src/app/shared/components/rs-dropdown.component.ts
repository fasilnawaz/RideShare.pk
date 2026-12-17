import { Component, Input, Output, EventEmitter, HostListener, ElementRef, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RsIconComponent } from '../rs-icon.component';

export interface RsDropdownOption {
  value: string;
  label: string;
}

@Component({
  selector: 'app-rs-dropdown',
  standalone: true,
  imports: [CommonModule, RsIconComponent],
  template: `
    <div class="rs-dd-wrap">
      <button
        type="button"
        class="rs-dd-trigger"
        [class.open]="open()"
        [disabled]="disabled"
        (click)="toggle($event)"
        [attr.aria-expanded]="open()"
      >
        <span class="rs-dd-label">{{ selectedLabel() }}</span>
        <app-rs-icon name="chevron-down" [size]="16" color="#64748b"></app-rs-icon>
      </button>

      @if (open()) {
        <div class="rs-dd-scrim" (click)="close()"></div>
        <div
          class="rs-dd-menu"
          [class.align-right]="alignRight()"
          role="listbox"
          (click)="$event.stopPropagation()"
        >
          <div class="rs-dd-sheet-head">
            <span>{{ placeholder || 'Select option' }}</span>
            <button type="button" class="rs-dd-close" (click)="close()" aria-label="Close">
              <app-rs-icon name="x" [size]="18" color="#475569"></app-rs-icon>
            </button>
          </div>
          <div class="rs-dd-options">
            @for (opt of options; track opt.value) {
              <button
                type="button"
                class="rs-dd-opt"
                [class.selected]="opt.value === value"
                (click)="select(opt)"
              >
                <span>{{ opt.label }}</span>
                @if (opt.value === value) {
                  <app-rs-icon name="check" [size]="16" color="#12b76a"></app-rs-icon>
                }
              </button>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .rs-dd-wrap {
      position: relative;
      display: inline-block;
      width: 100%;
      max-width: 100%;
    }

    .rs-dd-trigger {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 40px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid rgba(15, 23, 42, 0.14);
      background: rgba(255, 255, 255, 0.92);
      color: #0f172a;
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      box-sizing: border-box;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .rs-dd-trigger:hover:not(:disabled) {
      border-color: rgba(18, 183, 106, 0.55);
    }

    .rs-dd-trigger.open {
      border-color: #12b76a;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14);
    }

    .rs-dd-trigger:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .rs-dd-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: left;
    }

    .rs-dd-scrim {
      display: none;
    }

    .rs-dd-menu {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      min-width: 100%;
      max-width: calc(100vw - 24px);
      max-height: 260px;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.1);
      border-radius: 16px;
      box-shadow: 0 16px 36px rgba(15, 23, 42, 0.14);
      z-index: 1200;
      overflow: hidden;
      box-sizing: border-box;
    }

    .rs-dd-menu.align-right {
      left: auto;
      right: 0;
    }

    .rs-dd-sheet-head {
      display: none;
    }

    .rs-dd-options {
      max-height: 252px;
      overflow-y: auto;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .rs-dd-opt {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      padding: 9px 12px;
      border: none;
      border-radius: 10px;
      background: transparent;
      color: #1e293b;
      font-size: 0.875rem;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      white-space: nowrap;
    }

    .rs-dd-opt:hover {
      background: #f1f5f9;
    }

    .rs-dd-opt.selected {
      background: rgba(18, 183, 106, 0.1);
      color: #067647;
      font-weight: 600;
    }

    @media (max-width: 768px) {
      .rs-dd-scrim {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.45);
        backdrop-filter: blur(3px);
        z-index: 1300;
      }

      .rs-dd-menu {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        top: auto;
        width: 100%;
        max-width: 100vw;
        max-height: 70vh;
        border-radius: 20px 20px 0 0;
        z-index: 1301;
        padding-bottom: env(safe-area-inset-bottom, 12px);
      }

      .rs-dd-sheet-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px 10px;
        border-bottom: 1px solid rgba(15, 23, 42, 0.08);
        font-weight: 600;
        font-size: 0.95rem;
        color: #0f172a;
      }

      .rs-dd-close {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: none;
        background: #f1f5f9;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .rs-dd-options {
        max-height: calc(70vh - 60px);
        padding: 8px 12px 16px;
      }

      .rs-dd-opt {
        min-height: 44px;
        font-size: 0.95rem;
      }
    }
  `]
})
export class RsDropdownComponent {
  private elRef = inject(ElementRef);

  @Input() options: RsDropdownOption[] = [];
  @Input() value: string = '';
  @Input() placeholder: string = 'Select...';
  @Input() disabled = false;
  @Output() valueChange = new EventEmitter<string>();

  open = signal(false);
  alignRight = signal(false);

  selectedLabel = computed(() => {
    const match = this.options.find(o => o.value === this.value);
    return match ? match.label : this.placeholder;
  });

  toggle(event: Event): void {
    event.stopPropagation();
    if (this.disabled) return;
    const next = !this.open();
    if (next) {
      const rect = this.elRef.nativeElement.getBoundingClientRect();
      this.alignRight.set(rect.left > window.innerWidth * 0.6);
    }
    this.open.set(next);
  }

  select(opt: RsDropdownOption): void {
    this.value = opt.value;
    this.valueChange.emit(opt.value);
    this.open.set(false);
  }

  close(): void {
    this.open.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(event: Event): void {
    if (this.open() && !this.elRef.nativeElement.contains(event.target)) {
      this.open.set(false);
    }
  }
}
