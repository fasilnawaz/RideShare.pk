import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class DriverStateService {
  private http = inject(HttpClient);
  private api = environment.apiUrl;

  readonly isOnline = signal<boolean>(true);
  readonly hasActiveRide = signal<boolean>(false);
  readonly selectedViaRoute = signal<string>('');
  readonly walletBalance = signal<number>(200);
  readonly activeCorridor = signal<any | null>(null);
  readonly activeCorridor$ = new BehaviorSubject<any | null>(null);

  setActiveCorridor(corridor: any | null): void {
    this.activeCorridor.set(corridor);
    this.activeCorridor$.next(corridor);
  }

  syncFromProfile(): void {
    this.http.get<any>(`${this.api}/drivers/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.isOnline.set(!!(d?.isAvailable ?? d?.available));
      },
      error: () => {}
    });
    this.syncActiveRideStatus();
  }

  syncActiveRideStatus(): void {
    this.http.get<any>(`${this.api}/rides/active-manifest`).subscribe({
      next: (r) => {
        const riders = r?.data?.riders;
        if (Array.isArray(riders) && riders.length > 0) {
          this.hasActiveRide.set(true);
        } else {
          this.http.get<any>(`${this.api}/driver/active-ride`).subscribe({
            next: (ar) => this.hasActiveRide.set(Boolean(ar?.data?.id)),
            error: () => this.hasActiveRide.set(false)
          });
        }
      },
      error: () => {}
    });
  }

  updateAvailability(nextOnline: boolean): Observable<any> {
    return this.http.put<any>(`${this.api}/drivers/me/availability`, { isAvailable: nextOnline }).pipe(
      tap(() => {
        this.isOnline.set(nextOnline);
      })
    );
  }
}
