export interface CommutePlace {
  name: string;
  lat?: number;
  lng?: number;
  area?: string;
  category?: string;
}

/**
 * Popular quick-select chip labels (place names without hardcoded coordinates).
 * Coordinates are always fetched dynamically via geocoding search at runtime.
 */
export const POPULAR_COMMUTE_LABELS: string[] = [
  'Faizabad Interchange, Islamabad',
  'Saddar (Bank Road / Cantt), Rawalpindi',
  'Commercial Market, Satellite Town, Rawalpindi',
  'F-10 Markaz, Islamabad',
  'I-8 Markaz, Islamabad',
  'Bahria Town Phase 4, Rawalpindi',
  'Blue Area (Jinnah Avenue), Islamabad',
  'NUST, H-12 Campus, Islamabad',
  'FAST-NUCES, H-11 Campus, Islamabad',
  'COMSATS University Islamabad, Park Road',
  'Pak Secretariat, Constitution Avenue, Islamabad',
  'Giga Mall, DHA Phase 2, Islamabad'
];
