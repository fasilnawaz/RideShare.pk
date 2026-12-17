import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
  AfterViewInit
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { MapProviderService, MapProviderType } from '../../../core/services/map-provider.service';
import { LatLngPoint, UnifiedGeoService } from '../../../core/services/unified-geo.service';
import { GeoPlaceSuggestion } from '../../../core/services/geo-location-search.service';

export type UnifiedMarkerType =
  | 'pickup'
  | 'dropoff'
  | 'stop'
  | 'car'
  | 'passenger'
  | 'sos'
  | 'driver'
  | 'default';

export interface UnifiedMapMarker {
  id?: string;
  lat: number;
  lng: number;
  type?: UnifiedMarkerType;
  label?: string;
  popupHtml?: string;
  heading?: number;
  stopNumber?: number;
}

export interface UnifiedMapPolyline {
  id?: string;
  points: LatLngPoint[];
  variant?: 'active' | 'alternative' | 'completed' | 'remaining';
  color?: string;
  weight?: number;
  dashed?: boolean;
  opacity?: number;
}

export interface UnifiedMapCircle {
  id?: string;
  center: LatLngPoint;
  radiusMeters: number;
  strokeColor?: string;
  fillColor?: string;
  fillOpacity?: number;
  animated?: boolean;
}

declare const L: any;

@Component({
  selector: 'app-unified-map',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './unified-map.component.html',
  styleUrls: ['./unified-map.component.scss']
})
export class UnifiedMapComponent implements OnInit, AfterViewInit, OnChanges, OnDestroy {
  private mapProvider = inject(MapProviderService);
  private unifiedGeo = inject(UnifiedGeoService);

  @ViewChild('mapHost', { static: true }) mapHost!: ElementRef<HTMLDivElement>;

  @Input() center: LatLngPoint = { lat: 33.6844, lng: 73.0479 };
  @Input() zoom = 12;
  @Input() height = '100%';
  @Input() markers: UnifiedMapMarker[] = [];
  @Input() polylines: UnifiedMapPolyline[] = [];
  @Input() circles: UnifiedMapCircle[] = [];
  @Input() autoFitBounds = false;
  @Input() showProviderBadge = true;
  @Input() showRecenterButton = false;
  @Input() enablePickDropSearch = false;
  @Input() pickupLabel = '';
  @Input() dropoffLabel = '';

  @Output() mapClick = new EventEmitter<LatLngPoint>();
  @Output() markerClick = new EventEmitter<UnifiedMapMarker>();
  @Output() recenterClick = new EventEmitter<void>();
  @Output() pickupSelected = new EventEmitter<GeoPlaceSuggestion>();
  @Output() dropoffSelected = new EventEmitter<GeoPlaceSuggestion>();

  activeProvider: MapProviderType = this.mapProvider.activeProvider;
  fallbackReason: string | null = null;

  pickupQuery = '';
  dropoffQuery = '';
  activeField: 'pickup' | 'dropoff' | null = null;
  pickSuggestions: GeoPlaceSuggestion[] = [];
  dropSuggestions: GeoPlaceSuggestion[] = [];
  private pickTimer: any = null;
  private dropTimer: any = null;

  private providerSub?: Subscription;
  private reasonSub?: Subscription;
  private resizeObserver?: ResizeObserver;
  private viewReady = false;
  private initializing = false;

  // Google Maps instances
  private gMap: any = null;
  private gMarkers: any[] = [];
  private gPolylines: any[] = [];
  private gCircles: any[] = [];
  private gInfoWindow: any = null;

  // Leaflet instances
  private lMap: any = null;
  private lLayerGroup: any = null;

  ngOnInit(): void {
    this.providerSub = this.mapProvider.activeProvider$.subscribe((provider) => {
      const changed = this.activeProvider !== provider;
      this.activeProvider = provider;
      if (this.viewReady && changed) {
        void this.initializeActiveEngine();
      }
    });

    this.reasonSub = this.mapProvider.fallbackReason$.subscribe((reason) => {
      this.fallbackReason = reason;
    });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.setupResizeObserver();
    void this.initializeActiveEngine();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['pickupLabel'] && this.pickupLabel !== undefined) {
      this.pickupQuery = this.pickupLabel || '';
    }
    if (changes['dropoffLabel'] && this.dropoffLabel !== undefined) {
      this.dropoffQuery = this.dropoffLabel || '';
    }
    if (!this.viewReady) return;
    if (changes['markers'] || changes['polylines'] || changes['circles']) {
      this.renderOverlays();
      if (this.autoFitBounds) {
        this.fitBounds();
      }
    }
    if (changes['center'] && !changes['center'].firstChange && this.center) {
      this.panTo(this.center.lat, this.center.lng);
    }
    if (changes['zoom'] && !changes['zoom'].firstChange) {
      if (this.activeProvider === 'google' && this.gMap) {
        this.gMap.setZoom(this.zoom);
      } else if (this.lMap) {
        this.lMap.setZoom(this.zoom);
      }
    }
  }

  ngOnDestroy(): void {
    this.providerSub?.unsubscribe();
    this.reasonSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.teardownMaps();
  }

  private setupResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined' || !this.mapHost?.nativeElement) return;
    this.resizeObserver = new ResizeObserver(() => {
      this.invalidateSize();
    });
    this.resizeObserver.observe(this.mapHost.nativeElement);
  }

  invalidateSize(): void {
    if (this.activeProvider === 'google' && this.gMap && window.google?.maps?.event) {
      window.google.maps.event.trigger(this.gMap, 'resize');
    } else if (this.lMap) {
      this.lMap.invalidateSize();
    }
  }

  private teardownMaps(): void {
    this.clearGoogleOverlays();
    if (this.gMap && window.google?.maps?.event) {
      window.google.maps.event.clearInstanceListeners(this.gMap);
    }
    this.gMap = null;
    this.gInfoWindow = null;

    if (this.lMap) {
      this.lMap.remove();
    }
    this.lMap = null;
    this.lLayerGroup = null;

    if (this.mapHost?.nativeElement) {
      this.mapHost.nativeElement.innerHTML = '';
    }
  }

  private async initializeActiveEngine(): Promise<void> {
    if (this.initializing || !this.mapHost?.nativeElement) return;
    this.initializing = true;

    try {
      this.teardownMaps();

      if (this.activeProvider === 'google') {
        const loaded = await this.mapProvider.ensureGoogleMapsLoaded();
        if (loaded && this.mapProvider.activeProvider === 'google' && window.google?.maps) {
          this.initGoogleMap();
          this.renderOverlays();
          if (this.autoFitBounds) this.fitBounds();
          return;
        }
      }

      this.initLeafletMap();
      this.renderOverlays();
      if (this.autoFitBounds) this.fitBounds();
    } catch (err) {
      this.mapProvider.triggerFailover(`Map initialization error: ${String(err)}`);
      this.initLeafletMap();
      this.renderOverlays();
    } finally {
      this.initializing = false;
    }
  }

  private initGoogleMap(): void {
    const g = window.google.maps;
    this.gMap = new g.Map(this.mapHost.nativeElement, {
      center: this.center || { lat: 33.6844, lng: 73.0479 },
      zoom: this.zoom || 12,
      disableDefaultUI: true,
      zoomControl: true,
      gestureHandling: 'greedy',
      styles: [
        { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }
      ]
    });
    this.gInfoWindow = new g.InfoWindow();

    this.gMap.addListener('click', (e: any) => {
      if (e?.latLng) {
        this.mapClick.emit({ lat: e.latLng.lat(), lng: e.latLng.lng() });
      }
    });
  }

  private initLeafletMap(): void {
    if (typeof L === 'undefined') return;
    this.lMap = L.map(this.mapHost.nativeElement, {
      center: [this.center?.lat ?? 33.6844, this.center?.lng ?? 73.0479],
      zoom: this.zoom || 12,
      zoomControl: true
    });

    L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      attribution: '&copy; Google Maps',
      maxZoom: 20
    }).addTo(this.lMap);

    this.lLayerGroup = L.layerGroup().addTo(this.lMap);

    this.lMap.on('click', (e: any) => {
      if (e?.latlng) {
        this.mapClick.emit({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    window.setTimeout(() => this.lMap?.invalidateSize(), 120);
  }

  private clearGoogleOverlays(): void {
    this.gMarkers.forEach((m) => m.setMap(null));
    this.gPolylines.forEach((p) => p.setMap(null));
    this.gCircles.forEach((c) => c.setMap(null));
    this.gMarkers = [];
    this.gPolylines = [];
    this.gCircles = [];
  }

  private renderOverlays(): void {
    if (this.activeProvider === 'google' && this.gMap) {
      this.renderGoogleOverlays();
    } else if (this.lMap && this.lLayerGroup) {
      this.renderLeafletOverlays();
    }
  }

  private renderGoogleOverlays(): void {
    const g = window.google.maps;
    this.clearGoogleOverlays();

    for (const c of this.circles || []) {
      const circle = new g.Circle({
        map: this.gMap,
        center: c.center,
        radius: c.radiusMeters,
        strokeColor: c.strokeColor || '#12b76a',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        fillColor: c.fillColor || '#12b76a',
        fillOpacity: c.fillOpacity ?? 0.12
      });
      this.gCircles.push(circle);
    }

    for (const poly of this.polylines || []) {
      if (!poly.points?.length) continue;
      const style = this.resolvePolylineStyle(poly);
      const lineOptions: any = {
        map: this.gMap,
        path: poly.points,
        strokeColor: style.color,
        strokeWeight: style.weight,
        strokeOpacity: style.dashed ? 0 : style.opacity
      };
      if (style.dashed) {
        lineOptions.icons = [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: style.opacity, scale: 3 },
            offset: '0',
            repeat: '14px'
          }
        ];
      }
      const gPoly = new g.Polyline(lineOptions);
      this.gPolylines.push(gPoly);
    }

    for (const mk of this.markers || []) {
      if (!Number.isFinite(mk.lat) || !Number.isFinite(mk.lng)) continue;
      const marker = new g.Marker({
        map: this.gMap,
        position: { lat: mk.lat, lng: mk.lng },
        title: mk.label || '',
        icon: this.buildGoogleMarkerIcon(mk, g)
      });

      marker.addListener('click', () => {
        this.markerClick.emit(mk);
        if (mk.popupHtml || mk.label) {
          this.gInfoWindow?.setContent(mk.popupHtml || `<div style="font-size:13px;font-weight:600">${mk.label}</div>`);
          this.gInfoWindow?.open(this.gMap, marker);
        }
      });

      this.gMarkers.push(marker);
    }
  }

  private renderLeafletOverlays(): void {
    if (typeof L === 'undefined' || !this.lLayerGroup) return;
    this.lLayerGroup.clearLayers();

    for (const c of this.circles || []) {
      L.circle([c.center.lat, c.center.lng], {
        radius: c.radiusMeters,
        color: c.strokeColor || '#12b76a',
        weight: 2,
        fillColor: c.fillColor || '#12b76a',
        fillOpacity: c.fillOpacity ?? 0.12
      }).addTo(this.lLayerGroup);
    }

    for (const poly of this.polylines || []) {
      if (!poly.points?.length) continue;
      const style = this.resolvePolylineStyle(poly);
      L.polyline(
        poly.points.map((p) => [p.lat, p.lng]),
        {
          color: style.color,
          weight: style.weight,
          opacity: style.opacity,
          dashArray: style.dashed ? '8 8' : undefined
        }
      ).addTo(this.lLayerGroup);
    }

    for (const mk of this.markers || []) {
      if (!Number.isFinite(mk.lat) || !Number.isFinite(mk.lng)) continue;
      const icon = this.buildLeafletMarkerIcon(mk);
      const lMk = L.marker([mk.lat, mk.lng], icon ? { icon } : undefined);
      if (mk.popupHtml || mk.label) {
        lMk.bindPopup(mk.popupHtml || mk.label);
      }
      lMk.on('click', () => this.markerClick.emit(mk));
      lMk.addTo(this.lLayerGroup);
    }
  }

  private resolvePolylineStyle(poly: UnifiedMapPolyline): {
    color: string;
    weight: number;
    dashed: boolean;
    opacity: number;
  } {
    switch (poly.variant) {
      case 'alternative':
        return {
          color: poly.color || '#64748b',
          weight: poly.weight || 4,
          dashed: poly.dashed ?? true,
          opacity: poly.opacity ?? 0.7
        };
      case 'completed':
        return {
          color: poly.color || '#067647',
          weight: poly.weight || 5,
          dashed: poly.dashed ?? false,
          opacity: poly.opacity ?? 0.9
        };
      case 'remaining':
        return {
          color: poly.color || '#12b76a',
          weight: poly.weight || 5,
          dashed: poly.dashed ?? true,
          opacity: poly.opacity ?? 0.85
        };
      case 'active':
      default:
        return {
          color: poly.color || '#12b76a',
          weight: poly.weight || 5,
          dashed: poly.dashed ?? false,
          opacity: poly.opacity ?? 0.95
        };
    }
  }

  private buildGoogleMarkerIcon(mk: UnifiedMapMarker, g: any): any {
    if (mk.type === 'car' || mk.type === 'driver') {
      const rotation = mk.heading ?? 0;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g transform="rotate(${rotation} 16 16)"><rect x="9" y="4" width="14" height="24" rx="5" fill="#12b76a" stroke="#ffffff" stroke-width="2"/><rect x="11" y="9" width="10" height="6" rx="2" fill="#0f172a"/></g></svg>`;
      return {
        url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
        scaledSize: new g.Size(32, 32),
        anchor: new g.Point(16, 16)
      };
    }

    if (mk.type === 'sos') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="rgba(239,68,68,0.28)"/><circle cx="16" cy="16" r="8" fill="#ef4444" stroke="#ffffff" stroke-width="2.5"/></svg>`;
      return {
        url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
        scaledSize: new g.Size(32, 32),
        anchor: new g.Point(16, 16)
      };
    }

    if (mk.type === 'stop') {
      const num = mk.stopNumber ?? 1;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" fill="#0f172a" stroke="#ffffff" stroke-width="2"/><text x="14" y="18" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="12" font-weight="700">${num}</text></svg>`;
      return {
        url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
        scaledSize: new g.Size(28, 28),
        anchor: new g.Point(14, 14)
      };
    }

    const colorMap: Record<string, string> = {
      pickup: '#12b76a',
      dropoff: '#ef4444',
      passenger: '#2563eb',
      default: '#0f172a'
    };
    const fill = colorMap[mk.type || 'default'] || '#0f172a';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="34" viewBox="0 0 26 34"><path d="M13 0C5.8 0 0 5.8 0 13c0 9.8 13 21 13 21s13-11.2 13-21C26 5.8 20.2 0 13 0z" fill="${fill}" stroke="#ffffff" stroke-width="2"/><circle cx="13" cy="13" r="4.5" fill="#ffffff"/></svg>`;
    return {
      url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
      scaledSize: new g.Size(26, 34),
      anchor: new g.Point(13, 34)
    };
  }

  private buildLeafletMarkerIcon(mk: UnifiedMapMarker): any {
    if (typeof L === 'undefined') return undefined;

    if (mk.type === 'sos') {
      return L.divIcon({
        className: 'rs-leaflet-sos-beacon',
        html: '<div class="rs-leaflet-sos-core"></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
    }

    if (mk.type === 'car' || mk.type === 'driver') {
      const rotation = mk.heading ?? 0;
      return L.divIcon({
        className: 'rs-leaflet-car-icon',
        html: `<div style="transform: rotate(${rotation}deg); width: 28px; height: 28px; display:flex; align-items:center; justify-content:center;"><svg width="28" height="28" viewBox="0 0 32 32"><rect x="9" y="4" width="14" height="24" rx="5" fill="#12b76a" stroke="#ffffff" stroke-width="2"/><rect x="11" y="9" width="10" height="6" rx="2" fill="#0f172a"/></svg></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
    }

    if (mk.type === 'stop') {
      const num = mk.stopNumber ?? 1;
      return L.divIcon({
        className: 'rs-leaflet-stop-icon',
        html: `<div style="width:24px;height:24px;border-radius:50%;background:#0f172a;color:#fff;border:2px solid #fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;">${num}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
    }

    const colorMap: Record<string, string> = {
      pickup: '#12b76a',
      dropoff: '#ef4444',
      passenger: '#2563eb',
      default: '#0f172a'
    };
    const fill = colorMap[mk.type || 'default'] || '#0f172a';
    return L.divIcon({
      className: 'rs-leaflet-pin-icon',
      html: `<svg width="24" height="32" viewBox="0 0 26 34"><path d="M13 0C5.8 0 0 5.8 0 13c0 9.8 13 21 13 21s13-11.2 13-21C26 5.8 20.2 0 13 0z" fill="${fill}" stroke="#ffffff" stroke-width="2"/><circle cx="13" cy="13" r="4.5" fill="#ffffff"/></svg>`,
      iconSize: [24, 32],
      iconAnchor: [12, 32]
    });
  }

  fitBounds(customPoints?: LatLngPoint[], paddingPx = 48): void {
    const pts: LatLngPoint[] = customPoints?.length
      ? customPoints
      : [
          ...(this.markers || []).map((m) => ({ lat: m.lat, lng: m.lng })),
          ...(this.polylines || []).flatMap((p) => p.points || [])
        ];

    const valid = pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (!valid.length) return;

    if (this.activeProvider === 'google' && this.gMap && window.google?.maps) {
      const bounds = new window.google.maps.LatLngBounds();
      valid.forEach((p) => bounds.extend(p));
      this.gMap.fitBounds(bounds, paddingPx);
    } else if (this.lMap && typeof L !== 'undefined') {
      const bounds = L.latLngBounds(valid.map((p) => [p.lat, p.lng]));
      this.lMap.fitBounds(bounds, { padding: [paddingPx, paddingPx] });
    }
  }

  panTo(lat: number, lng: number, zoom?: number): void {
    if (this.activeProvider === 'google' && this.gMap) {
      this.gMap.panTo({ lat, lng });
      if (zoom != null) this.gMap.setZoom(zoom);
    } else if (this.lMap) {
      this.lMap.panTo([lat, lng]);
      if (zoom != null) this.lMap.setZoom(zoom);
    }
  }

  recenter(): void {
    if (this.markers?.length || this.polylines?.length) {
      this.fitBounds();
    } else if (this.center) {
      this.panTo(this.center.lat, this.center.lng, this.zoom);
    }
  }

  handleRecenterClick(): void {
    this.recenter();
    this.recenterClick.emit();
  }

  onPickInput(value: string): void {
    this.pickupQuery = value;
    this.activeField = 'pickup';
    if (this.pickTimer) clearTimeout(this.pickTimer);
    if (!value || value.trim().length < 2) {
      this.pickSuggestions = [];
      return;
    }
    this.pickTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(value).subscribe((list) => {
        this.pickSuggestions = list || [];
      });
    }, 250);
  }

  onDropInput(value: string): void {
    this.dropoffQuery = value;
    this.activeField = 'dropoff';
    if (this.dropTimer) clearTimeout(this.dropTimer);
    if (!value || value.trim().length < 2) {
      this.dropSuggestions = [];
      return;
    }
    this.dropTimer = setTimeout(() => {
      this.unifiedGeo.searchPlaces(value).subscribe((list) => {
        this.dropSuggestions = list || [];
      });
    }, 250);
  }

  choosePickup(item: GeoPlaceSuggestion): void {
    this.pickupQuery = item.address || item.name;
    this.pickSuggestions = [];
    this.activeField = null;
    this.panTo(item.lat, item.lng, 14);
    this.pickupSelected.emit(item);
  }

  chooseDropoff(item: GeoPlaceSuggestion): void {
    this.dropoffQuery = item.address || item.name;
    this.dropSuggestions = [];
    this.activeField = null;
    this.panTo(item.lat, item.lng, 14);
    this.dropoffSelected.emit(item);
  }

  clearPick(): void {
    this.pickupQuery = '';
    this.pickSuggestions = [];
  }

  clearDrop(): void {
    this.dropoffQuery = '';
    this.dropSuggestions = [];
  }
}
