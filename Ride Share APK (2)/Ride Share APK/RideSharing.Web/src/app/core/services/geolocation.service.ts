import { Injectable, signal } from '@angular/core';
import { Observable, Subscriber, from, switchMap, of, catchError, throwError } from 'rxjs';
import { Capacitor } from '@capacitor/core';

export interface BrowserPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
  heading?: number | null;
  speed?: number | null;
}

export type LocationPermissionState = 'prompt' | 'granted' | 'denied' | 'unavailable';

/**
 * Phase 7 — Geolocation
 * Native (Capacitor Android): @capacitor/geolocation
 * Web / ng serve: browser navigator.geolocation
 */
@Injectable({ providedIn: 'root' })
export class GeolocationService {
  readonly lastPosition = signal<BrowserPosition | null>(null);
  readonly error = signal<string>('');
  readonly permissionDenied = signal(false);
  readonly permissionState = signal<LocationPermissionState>('prompt');
  readonly trackingActive = signal(false);
  private activeBrowserWatches = new Set<number>();
  private activeNativeWatches = new Set<string>();

  isNative(): boolean {
    try {
      return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform?.() === true;
    } catch {
      return false;
    }
  }

  isSupported(): boolean {
    if (this.isNative()) return true;
    return typeof navigator !== 'undefined' && !!navigator.geolocation;
  }

  getCurrentPosition(options?: PositionOptions): Observable<BrowserPosition> {
    if (this.isNative()) {
      return from(this.getNativePosition()).pipe(
        catchError(err => {
          this.handleNativeError(err);
          return throwError(() => err);
        })
      );
    }
    return this.getBrowserPosition(options);
  }

  private async getNativePosition(): Promise<BrowserPosition> {
    const { Geolocation } = await import('@capacitor/geolocation');
    // Request permission on Android 6+
    try {
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          this.permissionDenied.set(true);
          this.error.set('Location permission denied.');
          throw new Error('permission denied');
        }
      }
    } catch (e) {
      // Some platforms may not implement checkPermissions the same way
      if ((e as Error)?.message === 'permission denied') throw e;
    }

    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000
    });

    const p: BrowserPosition = {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? 0,
      timestamp: pos.timestamp ?? Date.now(),
      heading: pos.coords.heading ?? null,
      speed: pos.coords.speed ?? null
    };
    this.lastPosition.set(p);
    this.error.set('');
    this.permissionDenied.set(false);
    this.permissionState.set('granted');
    return p;
  }

  private handleNativeError(err: unknown): void {
    const msg = (err as Error)?.message || String(err);
    if (/permission/i.test(msg)) {
      this.permissionDenied.set(true);
      this.error.set('Location permission denied.');
    } else if (/timeout/i.test(msg)) {
      this.error.set('Location request timed out.');
    } else if (/unavailable/i.test(msg)) {
      this.error.set('Position unavailable. Enable GPS.');
    } else {
      this.error.set(msg || 'Failed to get location.');
    }
  }

  private getBrowserPosition(options?: PositionOptions): Observable<BrowserPosition> {
    return new Observable((sub: Subscriber<BrowserPosition>) => {
      if (!this.isSupported()) {
        this.error.set('Geolocation is not supported by this browser.');
        sub.error(new Error('unsupported'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        pos => {
          const p: BrowserPosition = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp || Date.now(),
            heading: pos.coords.heading ?? null,
            speed: pos.coords.speed ?? null
          };
          this.lastPosition.set(p);
          this.error.set('');
          this.permissionDenied.set(false);
          this.permissionState.set('granted');
          sub.next(p);
          sub.complete();
        },
        err => {
          const msg =
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied. Enable location access in your browser settings.'
              : err.code === err.POSITION_UNAVAILABLE
              ? 'Position unavailable. Ensure device GPS / location services are enabled.'
              : err.code === err.TIMEOUT
              ? 'Location request timed out.'
              : 'Failed to get location.';
          this.error.set(msg);
          if (err.code === err.PERMISSION_DENIED) {
            this.permissionDenied.set(true);
            this.permissionState.set('denied');
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            this.permissionState.set('unavailable');
          }
          sub.error(err);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000, ...options }
      );
    });
  }

  async checkPermissionState(): Promise<LocationPermissionState> {
    if (!this.isSupported()) {
      this.permissionState.set('unavailable');
      return 'unavailable';
    }
    if (this.isNative()) {
      try {
        const { Geolocation } = await import('@capacitor/geolocation');
        const perm = await Geolocation.checkPermissions();
        const st: LocationPermissionState =
          perm.location === 'granted' || perm.coarseLocation === 'granted'
            ? 'granted'
            : perm.location === 'denied'
            ? 'denied'
            : 'prompt';
        this.permissionState.set(st);
        this.permissionDenied.set(st === 'denied');
        return st;
      } catch {
        return this.permissionState();
      }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        const st: LocationPermissionState =
          res.state === 'granted' ? 'granted' : res.state === 'denied' ? 'denied' : 'prompt';
        this.permissionState.set(st);
        this.permissionDenied.set(st === 'denied');
        return st;
      }
    } catch { /* ignore browsers without Permissions API */ }
    return this.permissionState();
  }

  isPositionStale(pos: BrowserPosition | null = this.lastPosition(), maxAgeMs = 60000): boolean {
    if (!pos || !pos.timestamp) return true;
    return Date.now() - pos.timestamp > maxAgeMs;
  }

  /**
   * Continuous authentic device location watch (no fake timers or random coordinates).
   * Returns a stop() function that terminates the watch cleanly.
   */
  watchPosition(
    onPosition: (pos: BrowserPosition) => void,
    onError?: (message: string, state: LocationPermissionState) => void,
    options?: PositionOptions
  ): () => void {
    if (!this.isSupported()) {
      const msg = 'Geolocation is not supported by this browser/device.';
      this.error.set(msg);
      this.permissionState.set('unavailable');
      onError?.(msg, 'unavailable');
      return () => {};
    }

    if (this.isNative()) {
      let stopped = false;
      let nativeWatchId: string | null = null;
      (async () => {
        try {
          const { Geolocation } = await import('@capacitor/geolocation');
          const perm = await Geolocation.checkPermissions();
          if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
            const req = await Geolocation.requestPermissions();
            if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
              this.permissionDenied.set(true);
              this.permissionState.set('denied');
              const msg = 'Location permission denied. Enable location access in app settings.';
              this.error.set(msg);
              onError?.(msg, 'denied');
              return;
            }
          }
          if (stopped) return;
          this.trackingActive.set(true);
          nativeWatchId = await Geolocation.watchPosition(
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
            (pos, err) => {
              if (stopped) return;
              if (err) {
                this.handleNativeError(err);
                onError?.(this.error(), this.permissionState());
                return;
              }
              if (!pos) return;
              const p: BrowserPosition = {
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy ?? 0,
                timestamp: pos.timestamp ?? Date.now(),
                heading: pos.coords.heading ?? null,
                speed: pos.coords.speed ?? null
              };
              this.lastPosition.set(p);
              this.error.set('');
              this.permissionDenied.set(false);
              this.permissionState.set('granted');
              onPosition(p);
            }
          );
          if (nativeWatchId) {
            this.activeNativeWatches.add(nativeWatchId);
          }
        } catch (err) {
          this.handleNativeError(err);
          onError?.(this.error(), this.permissionState());
        }
      })();

      return () => {
        stopped = true;
        if (nativeWatchId) {
          this.activeNativeWatches.delete(nativeWatchId);
          void import('@capacitor/geolocation').then(({ Geolocation }) =>
            Geolocation.clearWatch({ id: nativeWatchId! })
          ).catch(() => {});
        }
        if (this.activeBrowserWatches.size === 0 && this.activeNativeWatches.size === 0) {
          this.trackingActive.set(false);
        }
      };
    }

    this.trackingActive.set(true);
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        const p: BrowserPosition = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
          heading: pos.coords.heading ?? null,
          speed: pos.coords.speed ?? null
        };
        this.lastPosition.set(p);
        this.error.set('');
        this.permissionDenied.set(false);
        this.permissionState.set('granted');
        onPosition(p);
      },
      err => {
        let msg = 'Unable to retrieve device location.';
        let st: LocationPermissionState = 'unavailable';
        if (err.code === err.PERMISSION_DENIED) {
          msg = 'Location permission denied. Enable location access in your browser settings to share live GPS.';
          st = 'denied';
          this.permissionDenied.set(true);
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = 'Device location unavailable. Ensure GPS / location services are turned on.';
          st = 'unavailable';
        } else if (err.code === err.TIMEOUT) {
          msg = 'GPS fix timed out. Waiting for device location signal...';
          st = this.permissionState();
        }
        this.error.set(msg);
        this.permissionState.set(st);
        onError?.(msg, st);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000, ...options }
    );
    this.activeBrowserWatches.add(watchId);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      this.activeBrowserWatches.delete(watchId);
      if (this.activeBrowserWatches.size === 0 && this.activeNativeWatches.size === 0) {
        this.trackingActive.set(false);
      }
    };
  }

  stopAllWatches(): void {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      for (const id of this.activeBrowserWatches) {
        navigator.geolocation.clearWatch(id);
      }
    }
    this.activeBrowserWatches.clear();
    if (this.activeNativeWatches.size > 0 && this.isNative()) {
      const ids = Array.from(this.activeNativeWatches);
      void import('@capacitor/geolocation').then(({ Geolocation }) => {
        ids.forEach(id => void Geolocation.clearWatch({ id }).catch(() => {}));
      }).catch(() => {});
    }
    this.activeNativeWatches.clear();
    this.trackingActive.set(false);
  }
}
