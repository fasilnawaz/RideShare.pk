import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of, catchError, map } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface GeoPlaceSuggestion {
  name: string;
  area: string;
  address: string;
  lat: number;
  lng: number;
}

const LOCAL_PAKISTAN_PLACES: GeoPlaceSuggestion[] = [
  { name: 'Khana Pul / Kahnapur', area: 'Islamabad Expressway, Rawalpindi', address: 'Khana Pul, Islamabad Expressway, Rawalpindi', lat: 33.6285, lng: 73.1128 },
  { name: 'Kuri Road', area: 'Kuri Road / Chak Shahzad, Islamabad', address: 'Kuri Road, Islamabad', lat: 33.6427, lng: 73.1039 },
  { name: 'Liaquat Bagh', area: 'Murree Road, Rawalpindi', address: 'Liaquat Bagh, Rawalpindi', lat: 33.6063, lng: 73.0628 },
  { name: 'Waris Khan', area: 'Murree Road, Rawalpindi', address: 'Waris Khan, Rawalpindi', lat: 33.6215, lng: 73.0715 },
  { name: 'Chandni Chowk', area: 'Murree Road, Rawalpindi', address: 'Chandni Chowk, Rawalpindi', lat: 33.6318, lng: 73.0752 },
  { name: '6th Road', area: 'Murree Road / Satellite Town, Rawalpindi', address: '6th Road, Rawalpindi', lat: 33.6451, lng: 73.0804 },
  { name: 'Rehmanabad', area: 'Murree Road, Rawalpindi', address: 'Rehmanabad, Rawalpindi', lat: 33.6384, lng: 73.0778 },
  { name: 'Shamsabad', area: 'Murree Road, Rawalpindi', address: 'Shamsabad, Rawalpindi', lat: 33.6548, lng: 73.0836 },
  { name: 'Faizabad Interchange', area: 'Murree Road / Expressway, Islamabad', address: 'Faizabad Interchange, Islamabad', lat: 33.6626, lng: 73.0858 },
  { name: 'Committee Chowk', area: 'Murree Road, Rawalpindi', address: 'Committee Chowk, Rawalpindi', lat: 33.6134, lng: 73.0672 },
  { name: 'Saddar Rawalpindi', area: 'Cantt / Bank Road, Rawalpindi', address: 'Saddar, Rawalpindi', lat: 33.5977, lng: 73.0515 },
  { name: 'Taramri Chowk', area: 'Lehtrar Road / Park Road, Islamabad', address: 'Taramri Chowk, Islamabad', lat: 33.6494, lng: 73.1538 },
  { name: 'Barakahu', area: 'Murree Road, Islamabad', address: 'Barakahu, Islamabad', lat: 33.7436, lng: 73.1920 },
  { name: 'I-8 Markaz', area: 'Sector I-8, Islamabad', address: 'I-8 Markaz, Islamabad', lat: 33.6685, lng: 73.0748 },
  { name: 'F-10 Markaz', area: 'Sector F-10, Islamabad', address: 'F-10 Markaz, Islamabad', lat: 33.6934, lng: 73.0135 },
  { name: 'F-8 Markaz', area: 'Sector F-8, Islamabad', address: 'F-8 Markaz, Islamabad', lat: 33.7118, lng: 73.0384 },
  { name: 'G-11 Markaz', area: 'Sector G-11, Islamabad', address: 'G-11 Markaz, Islamabad', lat: 33.6688, lng: 72.9992 },
  { name: 'Blue Area', area: 'Jinnah Avenue, Islamabad', address: 'Blue Area, Islamabad', lat: 33.7077, lng: 73.0501 },
  { name: 'Zero Point', area: 'Srinagar Highway, Islamabad', address: 'Zero Point Interchange, Islamabad', lat: 33.6938, lng: 73.0651 },
  { name: 'Ali Pur', area: 'Lehtrar Road, Islamabad', address: 'Ali Pur Farash, Islamabad', lat: 33.6352, lng: 73.1765 },
  { name: 'Park Road', area: 'Chak Shahzad, Islamabad', address: 'Park Road, Islamabad', lat: 33.6656, lng: 73.1322 },
  { name: 'COMSATS University', area: 'Park Road, Chak Shahzad, Islamabad', address: 'COMSATS University, Park Road, Islamabad', lat: 33.6518, lng: 73.1566 },
  { name: 'Chaklala Scheme III', area: 'Chaklala Cantt, Rawalpindi', address: 'Chaklala Scheme III, Rawalpindi', lat: 33.5835, lng: 73.0952 },
  { name: 'Bahria Town Phase 1-8', area: 'GT Road, Rawalpindi', address: 'Bahria Town, Rawalpindi', lat: 33.5225, lng: 73.1055 },
  { name: 'Commercial Market', area: 'Satellite Town, Rawalpindi', address: 'Commercial Market, Satellite Town, Rawalpindi', lat: 33.6425, lng: 73.0719 },
  { name: 'NUST H-12', area: 'Sector H-12, Islamabad', address: 'NUST H-12 Campus, Islamabad', lat: 33.6420, lng: 72.9901 },
  { name: 'Lahore', area: 'Punjab, Pakistan', address: 'Lahore, Punjab, Pakistan', lat: 31.5204, lng: 74.3587 },
  { name: 'Karachi', area: 'Sindh, Pakistan', address: 'Karachi, Sindh, Pakistan', lat: 24.8607, lng: 67.0011 },
  { name: 'Peshawar', area: 'Khyber Pakhtunkhwa, Pakistan', address: 'Peshawar, Pakistan', lat: 34.0151, lng: 71.5249 },
  { name: 'Multan', area: 'Punjab, Pakistan', address: 'Multan, Punjab, Pakistan', lat: 30.1575, lng: 71.5249 },
  { name: 'Faisalabad', area: 'Punjab, Pakistan', address: 'Faisalabad, Punjab, Pakistan', lat: 31.4504, lng: 73.1350 }
];

@Injectable({ providedIn: 'root' })
export class GeoLocationSearchService {
  private http = inject(HttpClient);

  search(query: string): Observable<GeoPlaceSuggestion[]> {
    const q = (query || '').trim();
    if (q.length < 1) {
      return of([]);
    }

    const lower = q.toLowerCase();
    const localMatches = LOCAL_PAKISTAN_PLACES.filter(
      p =>
        p.name.toLowerCase().includes(lower) ||
        p.area.toLowerCase().includes(lower) ||
        p.address.toLowerCase().includes(lower)
    ).slice(0, 6);

    const nominatimUrl =
      `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=pk&q=${encodeURIComponent(q)}`;
    const backendUrl = `${environment.apiUrl}/locations/search?q=${encodeURIComponent(q)}`;

    const backend$ = this.http.get<any>(backendUrl).pipe(
      map(res => {
        const rows = res?.data ?? res ?? [];
        return (Array.isArray(rows) ? rows : [])
          .map((r: any) => ({
            name: String(r.description || '').split(',')[0].trim() || q,
            area: 'Driver / Saved Location',
            address: String(r.description || '').trim(),
            lat: Number(r.latitude),
            lng: Number(r.longitude)
          }))
          .filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.lat !== 0 && r.lng !== 0);
      }),
      catchError(() => of([] as GeoPlaceSuggestion[]))
    );

    const nominatim$ = this.http.get<any[]>(nominatimUrl).pipe(
      map(rows => {
        return (Array.isArray(rows) ? rows : [])
          .map(r => {
            const lat = parseFloat(r.lat);
            const lng = parseFloat(r.lon);
            const full = String(r.display_name || '').split(',').map((s: string) => s.trim());
            const name = full[0] || q;
            const area = full.slice(1, 3).join(', ') || 'Pakistan';
            return {
              name,
              area,
              address: full.slice(0, 3).join(', '),
              lat,
              lng
            };
          })
          .filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng));
      }),
      catchError(() => of([] as GeoPlaceSuggestion[]))
    );

    return forkJoin([backend$, nominatim$]).pipe(
      map(([backendRows, remote]) => {
        const merged = [...backendRows, ...localMatches];
        const deduped: GeoPlaceSuggestion[] = [];
        for (const item of [...merged, ...remote]) {
          const exists = deduped.some(m => m.name.toLowerCase() === item.name.toLowerCase());
          if (!exists && deduped.length < 10) {
            deduped.push(item);
          }
        }
        return deduped;
      }),
      catchError(() => of(localMatches))
    );
  }
}
