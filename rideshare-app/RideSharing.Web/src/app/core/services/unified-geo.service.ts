import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, of, switchMap, catchError, map } from 'rxjs';
import { GeoLocationSearchService, GeoPlaceSuggestion } from './geo-location-search.service';
import { MapProviderService } from './map-provider.service';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface UnifiedRouteOption {
  index: number;
  summary: string;
  viaLabel: string;
  distanceKm: number;
  durationMinutes: number;
  etaText: string;
  path: LatLngPoint[];
  provider: 'google' | 'osrm' | 'fallback';
}

@Injectable({ providedIn: 'root' })
export class UnifiedGeoService {
  private http = inject(HttpClient);
  private mapProvider = inject(MapProviderService);
  private legacyGeoSearch = inject(GeoLocationSearchService);

  private etaCache = new Map<string, { etaText: string; durationMinutes: number; distanceKm: number; ts: number }>();

  /**
   * Priority Place Search (1+ character incremental):
   * 1. Google Places Autocomplete + PlacesService.getDetails / Geocoder
   *    (country: 'pk', soft locationBias around Rawalpindi/Islamabad 30km)
   * 2. Automatic fallback to Local Pakistan Index + Nominatim (countrycodes=pk)
   */
  searchPlaces(query: string): Observable<GeoPlaceSuggestion[]> {
    const q = (query || '').trim();
    if (q.length < 1) {
      return of([]);
    }

    if (this.mapProvider.activeProvider !== 'google') {
      return this.searchFallback(q);
    }

    return from(this.searchGooglePlaces(q)).pipe(
      switchMap((results) => {
        if (results && results.length > 0) {
          return of(results);
        }
        return this.searchFallback(q);
      }),
      catchError((err) => {
        this.mapProvider.triggerFailover(`Places search error: ${String(err)}`);
        return this.searchFallback(q);
      })
    );
  }

  private searchFallback(query: string): Observable<GeoPlaceSuggestion[]> {
    return this.legacyGeoSearch.search(query).pipe(
      catchError(() => of([]))
    );
  }

  private async searchGooglePlaces(query: string): Promise<GeoPlaceSuggestion[]> {
    if (this.mapProvider.activeProvider !== 'google') {
      return [];
    }
    const loaded = await this.mapProvider.ensureGoogleMapsLoaded();
    if (!loaded || this.mapProvider.activeProvider !== 'google' || !window.google?.maps?.places) {
      return [];
    }

    return new Promise<GeoPlaceSuggestion[]>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.mapProvider.triggerFailover('Google Places Autocomplete timeout (>4000ms)');
        resolve([]);
      }, 4000);

      try {
        const g = window.google.maps;
        const service = new g.places.AutocompleteService();
        const softBiasCenter = new g.LatLng(33.6007, 73.0679);
        const locationBias = new g.Circle({ center: softBiasCenter, radius: 30000 });
        const placesService = new g.places.PlacesService(document.createElement('div'));
        const geocoder = new g.Geocoder();

        service.getPlacePredictions(
          {
            input: query,
            componentRestrictions: { country: 'pk' },
            locationBias
          },
          async (predictions: any[] | null, status: string) => {
            if (settled) return;

            if (status === 'ZERO_RESULTS') {
              settled = true;
              window.clearTimeout(timer);
              resolve([]);
              return;
            }

            if (status !== 'OK' || !predictions?.length) {
              settled = true;
              window.clearTimeout(timer);
              if (this.mapProvider.isFailoverStatus(status)) {
                this.mapProvider.triggerFailover(`Google Places Autocomplete status: ${status}`);
              }
              resolve([]);
              return;
            }

            const top = predictions.slice(0, 6);
            const resolved = await Promise.all(
              top.map(
                (pred) =>
                  new Promise<GeoPlaceSuggestion | null>((resItem) => {
                    const main = pred.structured_formatting?.main_text || pred.description;
                    const secondary = pred.structured_formatting?.secondary_text || 'Pakistan';

                    placesService.getDetails(
                      { placeId: pred.place_id, fields: ['geometry', 'name', 'formatted_address'] },
                      (place: any, detailStatus: string) => {
                        if (detailStatus === 'OK' && place?.geometry?.location) {
                          const loc = place.geometry.location;
                          resItem({
                            name: place.name || main,
                            area: secondary,
                            address: place.formatted_address || pred.description,
                            lat: typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat),
                            lng: typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng)
                          });
                          return;
                        }

                        // Fallback to Geocoder for coordinates
                        geocoder.geocode({ placeId: pred.place_id }, (geoRes: any[], geoStatus: string) => {
                          if (geoStatus === 'OK' && geoRes?.[0]?.geometry?.location) {
                            const loc = geoRes[0].geometry.location;
                            resItem({
                              name: main,
                              area: secondary,
                              address: geoRes[0].formatted_address || pred.description,
                              lat: typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat),
                              lng: typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng)
                            });
                            return;
                          }
                          if (this.mapProvider.isFailoverStatus(geoStatus)) {
                            this.mapProvider.triggerFailover(`Google Geocoder status: ${geoStatus}`);
                          }
                          resItem(null);
                        });
                      }
                    );
                  })
              )
            );

            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              resolve(resolved.filter((x): x is GeoPlaceSuggestion => x !== null));
            }
          }
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.mapProvider.triggerFailover(`Google Places exception: ${String(err)}`);
          resolve([]);
        }
      }
    });
  }

  /**
   * Reverse Geocode:
   * 1. Google Maps Geocoder
   * 2. Automatic fallback to Nominatim reverse geocode
   */
  reverseGeocode(lat: number, lng: number): Observable<string> {
    if (this.mapProvider.activeProvider !== 'google') {
      return this.reverseGeocodeNominatim(lat, lng);
    }

    return from(this.reverseGeocodeGoogle(lat, lng)).pipe(
      switchMap((addr) => (addr ? of(addr) : this.reverseGeocodeNominatim(lat, lng))),
      catchError(() => this.reverseGeocodeNominatim(lat, lng))
    );
  }

  private async reverseGeocodeGoogle(lat: number, lng: number): Promise<string | null> {
    if (this.mapProvider.activeProvider !== 'google') {
      return null;
    }
    const loaded = await this.mapProvider.ensureGoogleMapsLoaded();
    if (!loaded || this.mapProvider.activeProvider !== 'google' || !window.google?.maps?.Geocoder) {
      return null;
    }

    return new Promise<string | null>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.mapProvider.triggerFailover('Google Reverse Geocode timeout (>4000ms)');
        resolve(null);
      }, 4000);

      try {
        const geocoder = new window.google.maps.Geocoder();
        geocoder.geocode({ location: { lat, lng } }, (results: any[], status: string) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (status === 'OK' && results?.[0]?.formatted_address) {
            resolve(results[0].formatted_address);
          } else {
            this.mapProvider.handleGoogleError(status, 'Reverse Geocode');
            resolve(null);
          }
        });
      } catch (err) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.mapProvider.triggerFailover(`Reverse Geocode exception: ${String(err)}`);
          resolve(null);
        }
      }
    });
  }

  private reverseGeocodeNominatim(lat: number, lng: number): Observable<string> {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    return this.http.get<any>(url).pipe(
      map((res) => {
        if (res?.display_name) {
          const parts = String(res.display_name).split(',').map((s: string) => s.trim());
          return parts.slice(0, 3).join(', ');
        }
        return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      }),
      catchError(() => of(`${lat.toFixed(4)}, ${lng.toFixed(4)}`))
    );
  }

  private isValidCoord(p: LatLngPoint | null | undefined): p is LatLngPoint {
    return !!p &&
      Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
      p.lat >= -90 && p.lat <= 90 &&
      p.lng >= -180 && p.lng <= 180 &&
      !(p.lat === 0 && p.lng === 0);
  }

  /**
   * Priority Routing & Alternatives:
   * 1. Google Maps DirectionsService (provideRouteAlternatives: true, DRIVING)
   * 2. Automatic fallback to OSRM road routing (returns [] on failure — never a straight line)
   */
  getRoutes(
    origin: LatLngPoint,
    destination: LatLngPoint,
    waypoints: LatLngPoint[] = []
  ): Observable<UnifiedRouteOption[]> {
    if (!this.isValidCoord(origin) || !this.isValidCoord(destination)) {
      console.warn('[UnifiedGeoService] Invalid origin/destination coordinates for routing', { origin, destination });
      return of([]);
    }
    const cleanWaypoints = (waypoints || []).filter((w) => this.isValidCoord(w));

    if (this.mapProvider.activeProvider !== 'google') {
      return this.getOsrmRoutes(origin, destination, cleanWaypoints);
    }

    return from(this.getGoogleDirections(origin, destination, cleanWaypoints)).pipe(
      switchMap((routes) => {
        if (routes && routes.length > 0) {
          return of(routes);
        }
        return this.getOsrmRoutes(origin, destination, cleanWaypoints);
      }),
      catchError((err) => {
        this.mapProvider.triggerFailover(`Directions error: ${String(err)}`);
        return this.getOsrmRoutes(origin, destination, cleanWaypoints);
      })
    );
  }

  private async getGoogleDirections(
    origin: LatLngPoint,
    destination: LatLngPoint,
    waypoints: LatLngPoint[]
  ): Promise<UnifiedRouteOption[]> {
    if (this.mapProvider.activeProvider !== 'google') {
      return [];
    }
    const loaded = await this.mapProvider.ensureGoogleMapsLoaded();
    if (!loaded || this.mapProvider.activeProvider !== 'google' || !window.google?.maps?.DirectionsService) {
      return [];
    }

    return new Promise<UnifiedRouteOption[]>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.mapProvider.triggerFailover('Google DirectionsService timeout (>4000ms)');
        resolve([]);
      }, 4000);

      try {
        const g = window.google.maps;
        const service = new g.DirectionsService();
        service.route(
          {
            origin: { lat: origin.lat, lng: origin.lng },
            destination: { lat: destination.lat, lng: destination.lng },
            waypoints: waypoints.map((wp) => ({
              location: { lat: wp.lat, lng: wp.lng },
              stopover: true
            })),
            travelMode: g.TravelMode.DRIVING,
            provideRouteAlternatives: waypoints.length === 0
          },
          (result: any, status: string) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);

            if (status !== 'OK' || !result?.routes?.length) {
              this.mapProvider.handleGoogleError(status, 'DirectionsService');
              resolve([]);
              return;
            }

            const mapped: UnifiedRouteOption[] = result.routes.map((route: any, idx: number) => {
              const legs = route.legs || [];
              const totalMeters = legs.reduce((acc: number, leg: any) => acc + (leg.distance?.value || 0), 0);
              const totalSeconds = legs.reduce((acc: number, leg: any) => acc + (leg.duration?.value || 0), 0);
              const distanceKm = Math.round((totalMeters / 1000) * 10) / 10;
              const durationMinutes = Math.max(2, Math.round(totalSeconds / 60));
              const summaryText = (route.summary || '').trim() || `Route ${idx + 1}`;
              const viaLabel = summaryText.toLowerCase().startsWith('via ')
                ? summaryText
                : `Via ${summaryText}`;

              const stepPoints: LatLngPoint[] = [];
              for (const leg of legs) {
                for (const step of leg.steps || []) {
                  const encoded = step.polyline?.points;
                  if (encoded && g.geometry?.encoding?.decodePath) {
                    const decoded = g.geometry.encoding.decodePath(encoded);
                    for (const pt of decoded) {
                      stepPoints.push({
                        lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
                        lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng)
                      });
                    }
                  } else if (Array.isArray(step.path)) {
                    for (const pt of step.path) {
                      stepPoints.push({
                        lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
                        lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng)
                      });
                    }
                  }
                }
              }

              const path: LatLngPoint[] =
                stepPoints.length >= 2
                  ? stepPoints
                  : (route.overview_path || []).map((pt: any) => ({
                      lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
                      lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng)
                    }));

              return {
                index: idx,
                summary: summaryText,
                viaLabel,
                distanceKm,
                durationMinutes,
                etaText: `${durationMinutes} min`,
                path: path.length >= 2 ? path : [origin, ...waypoints, destination],
                provider: 'google'
              };
            });

            resolve(mapped);
          }
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.mapProvider.triggerFailover(`DirectionsService exception: ${String(err)}`);
          resolve([]);
        }
      }
    });
  }

  private getOsrmRoutes(
    origin: LatLngPoint,
    destination: LatLngPoint,
    waypoints: LatLngPoint[]
  ): Observable<UnifiedRouteOption[]> {
    const pts = [origin, ...waypoints, destination];
    const coordsStr = pts.map((p) => `${p.lng},${p.lat}`).join(';');
    const alternatives = waypoints.length === 0 ? 'true' : 'false';
    const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&alternatives=${alternatives}`;

    return this.http.get<any>(url).pipe(
      map((res) => {
        if (!res?.routes?.length) {
          console.warn('[UnifiedGeoService] OSRM returned no routes for', pts);
          return [];
        }
        return res.routes
          .map((r: any, idx: number) => {
            const distanceKm = Math.round(((r.distance || 0) / 1000) * 10) / 10;
            const durationMinutes = Math.max(1, Math.round((r.duration || 0) / 60));
            const coords: LatLngPoint[] = (r.geometry?.coordinates || []).map((c: [number, number]) => ({
              lat: c[1],
              lng: c[0]
            }));
            if (coords.length < 2) return null;
            const legName = (r.legs?.[0]?.summary || '').trim();
            const summary = legName || (idx === 0 ? 'Primary Corridor' : `Alternative Route ${idx + 1}`);
            const viaLabel = summary.toLowerCase().startsWith('via ') ? summary : `Via ${summary}`;
            return {
              index: idx,
              summary,
              viaLabel,
              distanceKm,
              durationMinutes,
              etaText: `${durationMinutes} min`,
              path: coords,
              provider: 'osrm' as const
            };
          })
          .filter((x: UnifiedRouteOption | null): x is UnifiedRouteOption => x !== null);
      }),
      catchError((err) => {
        console.warn('[UnifiedGeoService] OSRM routing request failed:', err);
        return of([]);
      })
    );
  }

  private buildStraightLineFallback(
    origin: LatLngPoint,
    destination: LatLngPoint,
    waypoints: LatLngPoint[]
  ): UnifiedRouteOption {
    const rawPts = [origin, ...waypoints, destination];
    const pts = this.densifyPath(rawPts, 150, 25);
    let distanceKm = 0;
    for (let i = 0; i < rawPts.length - 1; i++) {
      distanceKm += this.haversineKm(rawPts[i].lat, rawPts[i].lng, rawPts[i + 1].lat, rawPts[i + 1].lng);
    }
    distanceKm = Math.round(distanceKm * 10) / 10;
    const durationMinutes = Math.max(3, Math.round((distanceKm / 30) * 60));
    return {
      index: 0,
      summary: 'Direct Corridor',
      viaLabel: 'Via Direct Corridor',
      distanceKm,
      durationMinutes,
      etaText: `${durationMinutes} min`,
      path: pts,
      provider: 'fallback'
    };
  }

  /** Ensure a polyline has dense intermediate points (~150m apart, minimum 25 points). */
  densifyPath(points: LatLngPoint[], stepMeters = 150, minPoints = 25): LatLngPoint[] {
    if (!points || points.length === 0) return [];
    if (points.length === 1) return [...points];

    const out: LatLngPoint[] = [];
    let totalKm = 0;
    for (let i = 0; i < points.length - 1; i++) {
      totalKm += this.haversineKm(points[i].lat, points[i].lng, points[i + 1].lat, points[i + 1].lng);
    }

    const effectiveStepKm = Math.min(stepMeters / 1000, totalKm > 0 ? totalKm / Math.max(1, minPoints - 1) : 0.15);

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segKm = this.haversineKm(a.lat, a.lng, b.lat, b.lng);
      const steps = Math.max(1, Math.ceil(segKm / Math.max(0.02, effectiveStepKm)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        out.push({
          lat: Number((a.lat + (b.lat - a.lat) * t).toFixed(6)),
          lng: Number((a.lng + (b.lng - a.lng) * t).toFixed(6))
        });
      }
    }
    const last = points[points.length - 1];
    out.push({ lat: Number(last.lat.toFixed(6)), lng: Number(last.lng.toFixed(6)) });
    return out;
  }

  getQuickEta(
    originLat: number,
    originLng: number,
    destLat: number,
    destLng: number
  ): Observable<{ etaText: string; durationMinutes: number; distanceKm: number }> {
    const key = `${originLat.toFixed(3)},${originLng.toFixed(3)}->${destLat.toFixed(3)},${destLng.toFixed(3)}`;
    const now = Date.now();
    const cached = this.etaCache.get(key);
    if (cached && now - cached.ts < 60_000) {
      return of({
        etaText: cached.etaText,
        durationMinutes: cached.durationMinutes,
        distanceKm: cached.distanceKm
      });
    }

    return this.getRoutes({ lat: originLat, lng: originLng }, { lat: destLat, lng: destLng }).pipe(
      map((routes) => {
        const best = routes[0];
        const result = {
          etaText: best.etaText,
          durationMinutes: best.durationMinutes,
          distanceKm: best.distanceKm
        };
        this.etaCache.set(key, { ...result, ts: Date.now() });
        return result;
      })
    );
  }

  haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}
