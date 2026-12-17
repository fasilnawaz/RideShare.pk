export const SERVICE_AREA_BOUNDS = {
  minLat: 33.4200,
  maxLat: 33.7900,
  minLng: 72.7500,
  maxLng: 73.3800
};

export const OUT_OF_AREA_MESSAGE =
  'Rides are currently only available in Islamabad & Rawalpindi.';

const OUT_OF_REGION_CITIES = [
  'lahore', 'karachi', 'peshawar', 'multan', 'faisalabad',
  'sialkot', 'gujranwala', 'quetta', 'murree', 'hyderabad',
  'abbottabad', 'bahawalpur', 'sargodha', 'sukkur', 'mardan', 'muzaffarabad'
];

export class ServiceAreaValidator {
  static readonly OUT_OF_AREA_MESSAGE = OUT_OF_AREA_MESSAGE;

  static isWithinPindiIslamabad(lat?: number | null, lng?: number | null, addressText?: string | null): boolean {
    if (addressText && addressText.trim()) {
      const lower = addressText.toLowerCase();
      if (OUT_OF_REGION_CITIES.some(city => lower.includes(city))) {
        return false;
      }
    }

    if (lat != null && lng != null && (lat !== 0 || lng !== 0)) {
      return (
        lat >= SERVICE_AREA_BOUNDS.minLat &&
        lat <= SERVICE_AREA_BOUNDS.maxLat &&
        lng >= SERVICE_AREA_BOUNDS.minLng &&
        lng <= SERVICE_AREA_BOUNDS.maxLng
      );
    }

    return true;
  }
}
