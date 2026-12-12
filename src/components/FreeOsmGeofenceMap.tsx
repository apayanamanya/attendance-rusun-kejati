import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { formatDistanceMeters } from '../utils/geofenceHelper';
import {
  SelectedPlaceSummary,
  normalizePlaceSearchQuery,
} from '../utils/placesSearchHelper';

export interface FreeOsmGeofenceMapProps {
  lat: number;
  lng: number;
  radiusMeters: number;
  strictEnforcement: boolean;
  locationName?: string;
  recenterSignal?: number;
  readOnly?: boolean;
  currentUserPosition?: { lat: number; lng: number } | null;
  isLocatingGps?: boolean;
  onRequestCurrentGps?: () => void;
  onChangePosition?: (lat: number, lng: number, meta?: SelectedPlaceSummary) => void;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
}

function createOfficialPinIcon(strictEnforcement: boolean): L.DivIcon {
  const fill = strictEnforcement ? '#4f46e5' : '#64748b';
  const stroke = strictEnforcement ? '#312e81' : '#334155';
  return L.divIcon({
    className: 'geofence-official-pin-icon',
    html: `<div style="width:32px;height:40px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.35));">
      <svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40" fill="none">
        <path d="M16 1C8.268 1 2 7.268 2 15c0 9.65 11.474 21.842 13.072 23.49a1.29 1.29 0 0 0 1.856 0C18.526 36.842 30 24.65 30 15 30 7.268 23.732 1 16 1Z" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
        <circle cx="16" cy="15" r="5.5" fill="#ffffff"/>
      </svg>
    </div>`,
    iconSize: [32, 40],
    iconAnchor: [16, 39],
    popupAnchor: [0, -36],
  });
}

function createUserGpsIcon(): L.DivIcon {
  return L.divIcon({
    className: 'geofence-user-gps-icon',
    html: `<div style="width:20px;height:20px;display:flex;align-items:center;justify-content:center;">
      <div style="width:16px;height:16px;border-radius:9999px;background:#0ea5e9;border:2.5px solid #ffffff;box-shadow:0 0 0 5px rgba(14,165,233,0.32),0 2px 6px rgba(15,23,42,0.35);"></div>
    </div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

export const FreeOsmGeofenceMap: React.FC<FreeOsmGeofenceMapProps> = ({
  lat,
  lng,
  radiusMeters,
  strictEnforcement,
  locationName,
  recenterSignal = 0,
  readOnly = false,
  currentUserPosition = null,
  isLocatingGps = false,
  onRequestCurrentGps,
  onChangePosition,
}) => {
  const [mapStyle, setMapStyle] = useState<'roadmap' | 'satellite'>('roadmap');
  const [localRecenterCount, setLocalRecenterCount] = useState(0);

  // Free OpenStreetMap Nominatim place search (edit mode)
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const roadmapLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteGroupRef = useRef<L.LayerGroup | null>(null);
  const centerMarkerRef = useRef<L.Marker | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  const onChangePositionRef = useRef(onChangePosition);
  onChangePositionRef.current = onChangePosition;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const safeLat = Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : -5.147665;
  const safeLng = Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : 119.432732;
  const safeRadius = Number.isFinite(radiusMeters) && radiusMeters >= 10 ? radiusMeters : 100;

  // Close search dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (ev: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(ev.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [safeLat, safeLng],
      zoom: 17,
      zoomControl: true,
      attributionControl: true,
    });

    const roadmapLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    });

    const satelliteBase = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: '&copy; Esri World Imagery',
      }
    );
    const satelliteLabels = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
      }
    );
    const satelliteGroup = L.layerGroup([satelliteBase, satelliteLabels]);

    roadmapLayer.addTo(map);
    roadmapLayerRef.current = roadmapLayer;
    satelliteGroupRef.current = satelliteGroup;

    const circle = L.circle([safeLat, safeLng], {
      radius: safeRadius,
      color: strictEnforcement ? '#4f46e5' : '#64748b',
      weight: 2,
      opacity: 0.9,
      fillColor: strictEnforcement ? '#6366f1' : '#94a3b8',
      fillOpacity: strictEnforcement ? 0.2 : 0.12,
      interactive: false,
    }).addTo(map);
    circleRef.current = circle;

    const centerMarker = L.marker([safeLat, safeLng], {
      draggable: !readOnlyRef.current,
      icon: createOfficialPinIcon(strictEnforcement),
      title: locationName || 'Titik Pusat Scan QR',
    }).addTo(map);

    centerMarker.on('dragend', () => {
      if (readOnlyRef.current || !onChangePositionRef.current) return;
      const pos = centerMarker.getLatLng();
      onChangePositionRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
    });
    centerMarkerRef.current = centerMarker;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (readOnlyRef.current || !onChangePositionRef.current) return;
      onChangePositionRef.current(Number(ev.latlng.lat.toFixed(6)), Number(ev.latlng.lng.toFixed(6)));
    });

    mapRef.current = map;

    // Fit nicely to circle bounds after modal layout settles
    const fitInitial = () => {
      if (!mapRef.current || !circleRef.current) return;
      mapRef.current.invalidateSize();
      try {
        const bounds = circleRef.current.getBounds();
        if (bounds.isValid()) {
          mapRef.current.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
        }
      } catch {
        mapRef.current.setView([safeLat, safeLng], 17);
      }
    };

    const timer = window.setTimeout(fitInitial, 140);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            mapRef.current?.invalidateSize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      window.clearTimeout(timer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      roadmapLayerRef.current = null;
      satelliteGroupRef.current = null;
      centerMarkerRef.current = null;
      userMarkerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  // Switch between OpenStreetMap Peta & Esri Satelit
  useEffect(() => {
    const map = mapRef.current;
    const roadmap = roadmapLayerRef.current;
    const satellite = satelliteGroupRef.current;
    if (!map || !roadmap || !satellite) return;

    if (mapStyle === 'satellite') {
      if (map.hasLayer(roadmap)) map.removeLayer(roadmap);
      if (!map.hasLayer(satellite)) satellite.addTo(map);
    } else {
      if (map.hasLayer(satellite)) map.removeLayer(satellite);
      if (!map.hasLayer(roadmap)) roadmap.addTo(map);
    }
  }, [mapStyle]);

  // Sync pin position, radius circle, enforcement style, and editability
  useEffect(() => {
    const marker = centerMarkerRef.current;
    const circle = circleRef.current;
    if (marker) {
      marker.setLatLng([safeLat, safeLng]);
      marker.setIcon(createOfficialPinIcon(strictEnforcement));
      if (marker.dragging) {
        if (readOnly) marker.dragging.disable();
        else marker.dragging.enable();
      }
    }
    if (circle) {
      circle.setLatLng([safeLat, safeLng]);
      circle.setRadius(safeRadius);
      circle.setStyle({
        color: strictEnforcement ? '#4f46e5' : '#64748b',
        fillColor: strictEnforcement ? '#6366f1' : '#94a3b8',
        fillOpacity: strictEnforcement ? 0.2 : 0.12,
      });
    }
  }, [safeLat, safeLng, safeRadius, strictEnforcement, readOnly]);

  // Sync blue GPS dot for current user position
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (
      currentUserPosition &&
      Number.isFinite(currentUserPosition.lat) &&
      Number.isFinite(currentUserPosition.lng)
    ) {
      if (!userMarkerRef.current) {
        userMarkerRef.current = L.marker(
          [currentUserPosition.lat, currentUserPosition.lng],
          {
            icon: createUserGpsIcon(),
            interactive: false,
            zIndexOffset: 500,
            title: 'Posisi GPS Perangkat Anda Saat Ini',
          }
        ).addTo(map);
      } else {
        userMarkerRef.current.setLatLng([currentUserPosition.lat, currentUserPosition.lng]);
      }
    } else if (userMarkerRef.current) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }
  }, [currentUserPosition]);

  // Recenter smoothly when triggered
  const combinedRecenter = recenterSignal + localRecenterCount;
  const lastRecenterRef = useRef(combinedRecenter);
  useEffect(() => {
    if (combinedRecenter === lastRecenterRef.current) return;
    lastRecenterRef.current = combinedRecenter;

    const map = mapRef.current;
    const circle = circleRef.current;
    if (!map) return;

    map.invalidateSize();
    if (circle) {
      try {
        const bounds = circle.getBounds();
        if (
          currentUserPosition &&
          Number.isFinite(currentUserPosition.lat) &&
          Number.isFinite(currentUserPosition.lng)
        ) {
          bounds.extend([currentUserPosition.lat, currentUserPosition.lng]);
        }
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
          return;
        }
      } catch {
        // Fallback below
      }
    }
    map.setView([safeLat, safeLng], 17);
  }, [combinedRecenter, safeLat, safeLng, currentUserPosition]);

  const runPlaceSearch = useCallback(async (rawInput: string, autoPickFirst = false) => {
    const normalized = normalizePlaceSearchQuery(rawInput);
    if (!normalized) {
      setSearchNotice('Ketik minimal 2 huruf nama tempat, gedung, atau alamat proyek.');
      return;
    }

    setIsSearching(true);
    setSearchNotice(null);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=id&limit=5&q=${encodeURIComponent(
        normalized
      )}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = (await res.json()) as NominatimResult[];
      setResults(Array.isArray(data) ? data : []);

      if (!Array.isArray(data) || data.length === 0) {
        setIsDropdownOpen(false);
        setSearchNotice('Lokasi tidak ditemukan. Coba nama jalan, gedung, atau kota lain.');
        return;
      }

      if (autoPickFirst) {
        const first = data[0];
        const nextLat = Number(parseFloat(first.lat).toFixed(6));
        const nextLng = Number(parseFloat(first.lon).toFixed(6));
        const label = first.name || first.display_name.split(',')[0] || normalized;
        setQuery(label);
        setIsDropdownOpen(false);
        onChangePositionRef.current?.(nextLat, nextLng, {
          lat: nextLat,
          lng: nextLng,
          placeName: label,
          formattedAddress: first.display_name,
        });
        setLocalRecenterCount((c) => c + 1);
      } else {
        setIsDropdownOpen(true);
      }
    } catch {
      setSearchNotice('Pencarian alamat sedang sibuk. Anda tetap bisa klik langsung di peta atau pakai GPS.');
    } finally {
      setIsSearching(false);
    }
  }, []);

  const handleSelectResult = useCallback((item: NominatimResult) => {
    const nextLat = Number(parseFloat(item.lat).toFixed(6));
    const nextLng = Number(parseFloat(item.lon).toFixed(6));
    const label = item.name || item.display_name.split(',')[0] || 'Lokasi Proyek';
    setQuery(label);
    setResults([]);
    setIsDropdownOpen(false);
    setSearchNotice(null);
    onChangePositionRef.current?.(nextLat, nextLng, {
      lat: nextLat,
      lng: nextLng,
      placeName: label,
      formattedAddress: item.display_name,
    });
    setLocalRecenterCount((c) => c + 1);
  }, []);

  return (
    <div
      data-testid="geofence-map-picker"
      className="rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
    >
      {/* Place Search Bar (Edit mode only — 100% Free OpenStreetMap Nominatim) */}
      {!readOnly && (
        <div
          ref={searchContainerRef}
          className="relative p-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700"
        >
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => {
                  if (results.length > 0) setIsDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void runPlaceSearch(query, results.length === 0);
                  } else if (e.key === 'Escape') {
                    setIsDropdownOpen(false);
                  }
                }}
                aria-label="Cari nama lokasi di peta"
                placeholder="Cari nama tempat, proyek, jalan, atau kota..."
                className="w-full pl-8 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                    setSearchNotice(null);
                    setIsDropdownOpen(false);
                  }}
                  aria-label="Hapus teks pencarian lokasi"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void runPlaceSearch(query, false)}
              disabled={isSearching}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer shrink-0"
            >
              {isSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>Cari</span>
            </button>
          </div>

          {isDropdownOpen && results.length > 0 && (
            <ul
              role="listbox"
              aria-label="Hasil pencarian lokasi"
              className="absolute left-2.5 right-2.5 top-[calc(100%-4px)] z-[1200] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto"
            >
              {results.map((item) => {
                const primary = item.name || item.display_name.split(',')[0] || 'Lokasi';
                return (
                  <li key={item.place_id}>
                    <button
                      type="button"
                      onClick={() => handleSelectResult(item)}
                      className="w-full px-3 py-2.5 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition flex items-start gap-2 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {primary}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.display_name}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {searchNotice && (
            <div className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300 font-medium">
              {searchNotice}
            </div>
          )}
        </div>
      )}

      {/* Map Controls Header */}
      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>
            {readOnly
              ? 'Zona Lokasi Scan QR & Posisi GPS Perangkat Anda'
              : 'Klik peta, geser pin ungu, cari tempat, atau pakai GPS Anda'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnly && onRequestCurrentGps && (
            <button
              type="button"
              onClick={onRequestCurrentGps}
              disabled={isLocatingGps}
              aria-label="Tandai titik baru di lokasi GPS saya berada"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold shadow-xs transition cursor-pointer"
            >
              {isLocatingGps ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Navigation className="w-3 h-3" />
              )}
              <span>{isLocatingGps ? 'Mencari GPS...' : 'Tandai GPS Saya'}</span>
            </button>
          )}

          <div
            role="group"
            aria-label="Pilih tampilan peta"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
          >
            <button
              type="button"
              onClick={() => setMapStyle('roadmap')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                mapStyle === 'roadmap'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Peta
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                mapStyle === 'satellite'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Satelit</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setLocalRecenterCount((c) => c + 1)}
            aria-label="Pusatkan peta ke pin lokasi scan"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
          >
            <Crosshair className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
            <span>Pusatkan</span>
          </button>
        </div>
      </div>

      {/* Explicit-height Leaflet Canvas Container */}
      <div className="relative isolate z-0 w-full h-[280px] sm:h-[320px] bg-slate-100 dark:bg-slate-950">
        <div ref={mapContainerRef} className="w-full h-full" />
      </div>

      {/* Footer readout */}
      <div className="px-3 py-1.5 bg-indigo-50/70 dark:bg-indigo-950/50 border-t border-indigo-100 dark:border-indigo-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-mono font-semibold text-indigo-800 dark:text-indigo-200">
          Pin: {safeLat.toFixed(6)}, {safeLng.toFixed(6)}
        </span>
        <span className="font-bold text-slate-700 dark:text-slate-300">
          Lingkaran Radius: {formatDistanceMeters(safeRadius)}{' '}
          <span className="font-normal text-slate-500 dark:text-slate-400">
            ({strictEnforcement ? 'Zona Scan Aktif' : 'Kunci Nonaktif'})
          </span>
        </span>
      </div>
    </div>
  );
};
