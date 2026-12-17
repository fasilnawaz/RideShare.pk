import { Component, Input, Output, EventEmitter, TemplateRef, ContentChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RsIconComponent } from '../rs-icon.component';

export interface RsTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
}

@Component({
  selector: 'app-rs-data-table',
  standalone: true,
  imports: [CommonModule, RsIconComponent],
  template: `
    <div class="dt-shell">
      @if (error) {
        <div class="dt-error">
          <app-rs-icon name="alert-triangle" [size]="18" color="#dc2626"></app-rs-icon>
          <span>{{ error }}</span>
          <button type="button" class="dt-retry" (click)="retry.emit()">Retry</button>
        </div>
      }

      @if (loading) {
        <div class="dt-skeletons">
          @for (n of [1,2,3,4,5]; track n) {
            <div class="dt-skel-row"></div>
          }
        </div>
      } @else if (items.length === 0) {
        <div class="dt-empty">
          <div class="dt-empty-icon">
            <app-rs-icon [name]="emptyIcon" [size]="28" color="#64748b"></app-rs-icon>
          </div>
          <h4>{{ emptyTitle }}</h4>
          <p>{{ emptyMessage }}</p>
          @if (emptyActionLabel) {
            <button type="button" class="dt-empty-btn" (click)="emptyAction.emit()">
              {{ emptyActionLabel }}
            </button>
          }
        </div>
      } @else {
        <!-- Desktop Table -->
        <div class="dt-table-wrap">
          <table class="dt-table">
            <thead>
              <tr>
                @for (col of columns; track col.key) {
                  <th [style.text-align]="col.align || 'left'">
                    @if (col.sortable) {
                      <button type="button" class="dt-sort-btn" (click)="onSort(col.key)">
                        <span>{{ col.label }}</span>
                        @if (sortKey === col.key) {
                          <span class="dt-sort-ind">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
                        }
                      </button>
                    } @else {
                      {{ col.label }}
                    }
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (item of items; track trackByFn(item, $index)) {
                <tr (click)="rowClick.emit(item)" [class.clickable]="clickableRows">
                  <ng-container *ngTemplateOutlet="rowTpl || null; context: { $implicit: item }"></ng-container>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <!-- Mobile Card List (<=768px) -->
        <div class="dt-cards">
          @for (item of items; track trackByFn(item, $index)) {
            <div class="dt-card" (click)="rowClick.emit(item)">
              <ng-container *ngTemplateOutlet="cardTpl || null; context: { $implicit: item }"></ng-container>
            </div>
          }
        </div>

        <!-- Pagination Footer -->
        <div class="dt-footer">
          <span class="dt-count">
            Showing {{ startIdx() }}–{{ endIdx() }} of {{ total }}
          </span>
          <div class="dt-pages">
            <button
              type="button"
              class="dt-page-btn"
              [disabled]="page <= 1"
              (click)="pageChange.emit(page - 1)"
              aria-label="Previous page"
            >
              <app-rs-icon name="chevron-left" [size]="16"></app-rs-icon>
            </button>
            <span class="dt-page-num">Page {{ page }} of {{ totalPages() }}</span>
            <button
              type="button"
              class="dt-page-btn"
              [disabled]="page >= totalPages()"
              (click)="pageChange.emit(page + 1)"
              aria-label="Next page"
            >
              <app-rs-icon name="chevron-right" [size]="16"></app-rs-icon>
            </button>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .dt-shell {
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 18px;
      overflow: hidden;
      width: 100%;
      box-sizing: border-box;
    }

    .dt-error {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
      border-bottom: 1px solid rgba(220, 38, 38, 0.14);
      flex-wrap: wrap;
    }

    .dt-retry {
      margin-left: auto;
      padding: 6px 14px;
      border-radius: 999px;
      border: 1px solid #dc2626;
      background: #ffffff;
      color: #dc2626;
      font-weight: 600;
      font-size: 0.8rem;
      cursor: pointer;
    }

    .dt-skeletons {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .dt-skel-row {
      height: 48px;
      border-radius: 12px;
      background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
      background-size: 200% 100%;
      animation: shimmer 1.2s infinite;
    }

    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }

    .dt-empty {
      padding: 48px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .dt-empty-icon {
      width: 56px;
      height: 56px;
      border-radius: 16px;
      background: #f1f5f9;
      display: grid;
      place-items: center;
      margin-bottom: 4px;
    }

    .dt-empty h4 { margin: 0; font-size: 1rem; color: #0f172a; }
    .dt-empty p { margin: 0; font-size: 0.875rem; color: #64748b; max-width: 340px; }

    .dt-empty-btn {
      margin-top: 8px;
      min-height: 40px;
      padding: 0 18px;
      border-radius: 999px;
      border: none;
      background: #12b76a;
      color: #ffffff;
      font-weight: 600;
      font-size: 0.875rem;
      cursor: pointer;
      white-space: nowrap;
    }

    .dt-table-wrap {
      overflow-x: auto;
      width: 100%;
    }

    .dt-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.875rem;
    }

    .dt-table th {
      padding: 12px 14px;
      background: #f8fafc;
      color: #475569;
      font-weight: 600;
      font-size: 0.78rem;
      text-transform: none;
      border-bottom: 1px solid rgba(15, 23, 42, 0.08);
      white-space: nowrap;
    }

    .dt-table :where(td) {
      padding: 12px 14px;
      border-bottom: 1px solid rgba(15, 23, 42, 0.05);
      color: #0f172a;
      vertical-align: middle;
    }

    .dt-table tr.clickable { cursor: pointer; }
    .dt-table tbody tr:hover { background: rgba(18, 183, 106, 0.04); }

    .dt-sort-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
      padding: 0;
    }

    .dt-cards {
      display: none;
      padding: 12px;
      gap: 10px;
      flex-direction: column;
    }

    .dt-card {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 14px;
      padding: 14px;
      box-sizing: border-box;
      width: 100%;
    }

    .dt-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-top: 1px solid rgba(15, 23, 42, 0.06);
      background: #f8fafc;
      flex-wrap: wrap;
    }

    .dt-count { font-size: 0.82rem; color: #64748b; }
    .dt-pages { display: flex; align-items: center; gap: 8px; }

    .dt-page-btn {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      border: 1px solid rgba(15, 23, 42, 0.14);
      background: #ffffff;
      color: #0f172a;
      display: grid;
      place-items: center;
      cursor: pointer;
    }

    .dt-page-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .dt-page-num { font-size: 0.82rem; font-weight: 600; color: #334155; white-space: nowrap; }

    @media (max-width: 768px) {
      .dt-table-wrap { display: none; }
      .dt-cards { display: flex; }
    }
  `]
})
export class RsDataTableComponent<T = any> {
  @Input() columns: RsTableColumn[] = [];
  @Input() items: T[] = [];
  @Input() total = 0;
  @Input() page = 1;
  @Input() pageSize = 20;
  @Input() loading = false;
  @Input() error: string | null = null;
  @Input() sortKey = '';
  @Input() sortDir: 'asc' | 'desc' = 'desc';
  @Input() clickableRows = false;
  @Input() emptyIcon = 'search';
  @Input() emptyTitle = 'No records found';
  @Input() emptyMessage = 'Try adjusting your search or filter criteria.';
  @Input() emptyActionLabel = '';
  @Input() trackByFn: (item: T, index: number) => any = (item: any, i: number) => item?.id ?? i;

  @ContentChild('rowTemplate') rowTpl?: TemplateRef<any>;
  @ContentChild('cardTemplate') cardTpl?: TemplateRef<any>;

  @Output() pageChange = new EventEmitter<number>();
  @Output() sortChange = new EventEmitter<{ key: string; dir: 'asc' | 'desc' }>();
  @Output() rowClick = new EventEmitter<T>();
  @Output() retry = new EventEmitter<void>();
  @Output() emptyAction = new EventEmitter<void>();

  totalPages(): number {
    return Math.max(1, Math.ceil(this.total / Math.max(1, this.pageSize)));
  }

  startIdx(): number {
    if (this.total === 0) return 0;
    return (this.page - 1) * this.pageSize + 1;
  }

  endIdx(): number {
    return Math.min(this.total, this.page * this.pageSize);
  }

  onSort(key: string): void {
    const dir: 'asc' | 'desc' = this.sortKey === key && this.sortDir === 'desc' ? 'asc' : 'desc';
    this.sortChange.emit({ key, dir });
  }
}
