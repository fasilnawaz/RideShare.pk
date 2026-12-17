import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom, of, catchError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TokenStorageService } from './token-storage.service';

export type MapProviderType = 'google' | 'leaflet';

export interface MapConfigSnapshot {
  preferGoogleMaps: boolean;
  googleMapsApiKey: string;
}

declare global {
  interface Window {
    gm_authFailure?: () => void;
    google?: any;
  }
}

const FAILOVER_TRIGGER_STATUSES = new Set([
  'OVER_QUERY_LIMIT',
  'REQUEST_DENIED',
  'INVALID_REQUEST',
  'UNKNOWN_ERROR',
  '403',
  '429'
]);

@Injectable({ providedIn: 'root' })
export class MapProviderService {
  private http = inject(HttpClient);
  private tokenStorage = inject(TokenStorageService);

  private readonly activeProviderSubject = new BehaviorSubject<MapProviderType>(
    environment.preferGoogleMaps !== false && !!environment.googleMapsApiKey ? 'google' : 'leaflet'
  );
  readonly activeProvider$ = this.activeProviderSubject.asObservable();

  private readonly fallbackReasonSubject = new BehaviorSubject<string | null>(null);
  readonly fallbackReason$ = this.fallbackReasonSubject.asObservable();

  private readonly configSubject = new BehaviorSubject<MapConfigSnapshot>({
    preferGoogleMaps: environment.preferGoogleMaps !== false,
    googleMapsApiKey: environment.googleMapsApiKey || ''
  });
  readonly config$ = this.configSubject.asObservable();

  private sdkLoadPromise: Promise<boolean> | null = null;
  private loadedKey: string | null = null;
  private configLoaded = false;

  constructor() {
    this.installGlobalAuthFailureHook();
    void this.refreshConfigFromBackend();
  }

  get activeProvider(): MapProviderType {
    return this.activeProviderSubject.value;
  }

  get currentConfig(): MapConfigSnapshot {
    return this.configSubject.value;
  }

  get isGoogleReady(): boolean {
    return (
      this.activeProvider === 'google' &&
      typeof window !== 'undefined' &&
      !!window.google?.maps
    );
  }

  private installGlobalAuthFailureHook(): void {
    if (typeof window === 'undefined') return;
    const prevHook = window.gm_authFailure;
    window.gm_authFailure = () => {
      try {
        prevHook?.();
      } catch {
        // ignore
      }
      this.triggerFailover('Google Maps authentication / quota failure (gm_authFailure)');
    };
  }

  async refreshConfigFromBackend(): Promise<MapConfigSnapshot> {
    if (!this.tokenStorage.get('access_token')) {
      return this.configSubject.value;
    }

    try {
      const res: any = await firstValueFrom(
        this.http.get(`${environment.apiUrl}/config/maps`).pipe(catchError(() => of(null)))
      );
      const data = res?.data ?? res;
      if (data && typeof data.preferGoogleMaps === 'boolean') {
        this.applyConfig({
          preferGoogleMaps: data.preferGoogleMaps,
          googleMapsApiKey: data.googleMapsApiKey || environment.googleMapsApiKey || ''
        });
      }
      this.configLoaded = true;
    } catch {
      // Keep environment defaults if backend config cannot be fetched
    }
    return this.configSubject.value;
  }

  applyConfig(config: MapConfigSnapshot): void {
    const key = (config.googleMapsApiKey || '').trim();
    const preferGoogle = config.preferGoogleMaps && key.length > 0;

    const keyChanged = key !== this.loadedKey;
    this.configSubject.next({ preferGoogleMaps: config.preferGoogleMaps, googleMapsApiKey: key });

    if (!preferGoogle) {
      this.activeProviderSubject.next('leaflet');
      this.fallbackReasonSubject.next(
        config.preferGoogleMaps ? 'No Google Maps API key configured' : 'Admin disabled Google Maps primary'
      );
      return;
    }

    if (keyChanged) {
      this.sdkLoadPromise = null;
    }

    if (this.activeProviderSubject.value !== 'google') {
      this.fallbackReasonSubject.next(null);
      this.activeProviderSubject.next('google');
    }
  }

  async ensureGoogleMapsLoaded(): Promise<boolean> {
    if (!this.configLoaded && this.tokenStorage.get('access_token')) {
      await this.refreshConfigFromBackend();
    }

    const cfg = this.configSubject.value;
    if (!cfg.preferGoogleMaps || !cfg.googleMapsApiKey) {
      this.triggerFailover('Google Maps disabled or API key missing');
      return false;
    }

    try {
      const deniedKey = sessionStorage.getItem('rs_google_legacy_denied');
      if (deniedKey && deniedKey === cfg.googleMapsApiKey.trim()) {
        this.triggerFailover('Google Maps legacy APIs not activated for this key — using OSRM & Leaflet');
        return false;
      }
    } catch { /* ignore */ }

    if (this.activeProviderSubject.value === 'leaflet') {
      return false;
    }

    if (typeof window !== 'undefined' && window.google?.maps?.places) {
      return true;
    }

    if (this.sdkLoadPromise && this.loadedKey === cfg.googleMapsApiKey) {
      return this.sdkLoadPromise;
    }

    this.loadedKey = cfg.googleMapsApiKey;
    this.sdkLoadPromise = this.loadGoogleMapsScript(cfg.googleMapsApiKey);
    return this.sdkLoadPromise;
  }

  private loadGoogleMapsScript(apiKey: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (typeof document === 'undefined' || typeof window === 'undefined') {
        this.triggerFailover('Browser DOM unavailable for Google Maps SDK');
        resolve(false);
        return;
      }

      if (window.google?.maps?.places) {
        resolve(true);
        return;
      }

      const existing = document.getElementById('rs-google-maps-sdk') as HTMLScriptElement | null;
      if (existing) {
        existing.remove();
      }

      let settled = false;
      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.triggerFailover('Google Maps SDK load timeout (>4000ms)');
        resolve(false);
      }, 4000);

      const script = document.createElement('script');
      script.id = 'rs-google-maps-sdk';
      script.async = true;
      script.defer = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
        apiKey
      )}&libraries=places,geometry&v=weekly`;

      script.onload = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (window.google?.maps && this.activeProviderSubject.value === 'google') {
          resolve(true);
        } else {
          this.triggerFailover('Google Maps SDK loaded without valid maps namespace');
          resolve(false);
        }
      };

      script.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        this.triggerFailover('Google Maps SDK network/script load error');
        resolve(false);
      };

      document.head.appendChild(script);
    });
  }

  isFailoverStatus(statusOrError: unknown): boolean {
    if (!statusOrError) return false;
    const raw =
      typeof statusOrError === 'string'
        ? statusOrError
        : (statusOrError as any)?.status ||
          (statusOrError as any)?.code ||
          (statusOrError as any)?.message ||
          String(statusOrError);

    const upper = String(raw).toUpperCase();
    for (const token of FAILOVER_TRIGGER_STATUSES) {
      if (upper.includes(token)) {
        return true;
      }
    }
    return false;
  }

  handleGoogleError(statusOrError: unknown, context = 'Google Maps API'): boolean {
    if (this.isFailoverStatus(statusOrError)) {
      const raw = String(statusOrError).toUpperCase();
      if (raw.includes('REQUEST_DENIED')) {
        try {
          const k = (this.configSubject.value.googleMapsApiKey || '').trim();
          if (k) sessionStorage.setItem('rs_google_legacy_denied', k);
        } catch { /* ignore */ }
      }
      this.triggerFailover(`${context}: ${String(statusOrError)}`);
      return true;
    }
    return false;
  }

  triggerFailover(reason: string): void {
    if (this.activeProviderSubject.value === 'leaflet') {
      return;
    }
    console.warn(
      'Google Maps demo limit/error reached — seamlessly switched to Leaflet fallback',
      { reason }
    );
    this.fallbackReasonSubject.next(reason);
    this.activeProviderSubject.next('leaflet');
  }

  async testAndResetToGoogleMaps(overrideKey?: string): Promise<{ success: boolean; reason?: string }> {
    const key = (overrideKey ?? this.configSubject.value.googleMapsApiKey ?? '').trim();
    if (!key) {
      this.triggerFailover('No Google Maps API key provided');
      return { success: false, reason: 'No Google Maps API key provided' };
    }

    this.sdkLoadPromise = null;
    this.loadedKey = null;
    try { sessionStorage.removeItem('rs_google_legacy_denied'); } catch { /* ignore */ }
    this.fallbackReasonSubject.next(null);
    this.configSubject.next({ preferGoogleMaps: true, googleMapsApiKey: key });
    this.activeProviderSubject.next('google');

    const loaded = await this.ensureGoogleMapsLoaded();
    if (!loaded || this.activeProviderSubject.value !== 'google') {
      return {
        success: false,
        reason: this.fallbackReasonSubject.value || 'Google Maps failed to initialize'
      };
    }

    // Verify Geocoder / Places quota with a lightweight Twin-City geocode check
    try {
      const ok = await new Promise<boolean>((resolve) => {
        const geocoder = new window.google.maps.Geocoder();
        const timer = window.setTimeout(() => resolve(false), 4000);
        geocoder.geocode({ location: { lat: 33.6844, lng: 73.0479 } }, (_res: any, status: string) => {
          window.clearTimeout(timer);
          if (status === 'OK' || status === 'ZERO_RESULTS') {
            resolve(true);
          } else {
            this.handleGoogleError(status, 'Test Geocoder');
            resolve(false);
          }
        });
      });
      if (!ok) {
        return {
          success: false,
          reason: this.fallbackReasonSubject.value || 'Google Maps API key quota/auth check failed'
        };
      }
      return { success: true };
    } catch (err) {
      this.triggerFailover(`Test Geocoder exception: ${String(err)}`);
      return { success: false, reason: String(err) };
    }
  }
}
