import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  APILoadingStatus,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { FreeOsmGeofenceMap } from './FreeOsmGeofenceMap';
import { formatDistanceMeters } from '../utils/geofenceHelper';
import {
  SelectedPlaceSummary,
  isPlacesQuotaError,
  normalizePlaceSearchQuery,
  resolvePlaceLabel,
} from '../utils/placesSearchHelper';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

export interface GeofenceMapPickerProps {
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

interface GeofenceCircleOverlayProps {
  center: google.maps.LatLngLiteral;
  radiusMeters: number;
  strictEnforcement: boolean;
  recenterSignal: number;
}

/**
 * Renders a native google.maps.Circle synced with the geofence center and radius,
 * and fits/recenters the map smoothly when explicitly requested (GPS capture, search selection, or recenter button).
 */
const GeofenceCircleOverlay: React.FC<GeofenceCircleOverlayProps> = ({
  center,
  radiusMeters,
  strictEnforcement,
  recenterSignal,
}) => {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);
  const lastRecenterRef = useRef<number>(recenterSignal);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Circle) return;

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center,
        radius: radiusMeters,
        clickable: false,
        editable: false,
        draggable: false,
        strokeColor: strictEnforcement ? '#4f46e5' : '#64748b',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: strictEnforcement ? '#6366f1' : '#94a3b8',
        fillOpacity: strictEnforcement ? 0.2 : 0.12,
      });
    }

    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, [map]);

  useEffect(() => {
    const circle = circleRef.current;
    if (!circle) return;
    circle.setCenter(center);
    circle.setRadius(Math.max(10, radiusMeters));
    circle.setOptions({
      strokeColor: strictEnforcement ? '#4f46e5' : '#64748b',
      fillColor: strictEnforcement ? '#6366f1' : '#94a3b8',
      fillOpacity: strictEnforcement ? 0.2 : 0.12,
    });
  }, [center.lat, center.lng, radiusMeters, strictEnforcement]);

  // Fit bounds smoothly when user triggers GPS capture, selects a searched place, or clicks "Pusatkan"
  useEffect(() => {
    if (!map || !circleRef.current) return;
    if (recenterSignal === lastRecenterRef.current) return;
    lastRecenterRef.current = recenterSignal;

    circleRef.current.setCenter(center);
    circleRef.current.setRadius(Math.max(10, radiusMeters));
    const bounds = circleRef.current.getBounds();
    if (bounds) {
      map.fitBounds(bounds, 48);
      google.maps.event.addListenerOnce(map, 'idle', () => {
        const currentZoom = map.getZoom();
        if (typeof currentZoom === 'number' && currentZoom > 18) {
          map.setZoom(18);
        }
      });
    } else {
      map.panTo(center);
    }
  }, [map, recenterSignal, center.lat, center.lng, radiusMeters]);

  return null;
};

interface PlaceSearchBarProps {
  onSelectPlace: (summary: SelectedPlaceSummary) => void;
}

/**
 * Modern Places API (New) location search using AutocompleteSuggestion + AutocompleteSessionToken + Place.fetchFields.
 */
const GeofencePlaceSearchBar: React.FC<PlaceSearchBarProps> = ({ onSelectPlace }) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isResolvingPlace, setIsResolvingPlace] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRequestIdRef = useRef(0);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setSuggestions([]);
    setIsDropdownOpen(false);
  }, []);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Fetch debounced Places Autocomplete (New) suggestions
  useEffect(() => {
    const normalized = normalizePlaceSearchQuery(query);
    if (!normalized) {
      setSuggestions([]);
      setIsDropdownOpen(false);
      setSearchNotice(null);
      return;
    }

    if (!placesLib) return;

    const timer = window.setTimeout(async () => {
      const requestId = ++activeRequestIdRef.current;
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;

      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsSearching(true);
      setSearchNotice(null);

      try {
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: normalized,
          sessionToken: sessionTokenRef.current,
          language: 'id',
          region: 'id',
        });

        if (requestId !== activeRequestIdRef.current) return;
        const nextSuggestions = res.suggestions || [];
        setSuggestions(nextSuggestions);
        setIsDropdownOpen(true);
        if (nextSuggestions.length === 0) {
          setSearchNotice('Lokasi tidak ditemukan. Coba nama jalan, gedung, atau kota lain.');
        }
      } catch (err) {
        if (requestId !== activeRequestIdRef.current) return;
        setSuggestions([]);
        if (isPlacesQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setSearchNotice('Kuota pencarian Google Maps tercapai. Anda tetap bisa klik peta atau pakai GPS.');
        } else {
          setSearchNotice('Pencarian nama lokasi gagal dimuat. Coba lagi atau klik langsung di peta.');
        }
      } finally {
        if (requestId === activeRequestIdRef.current) {
          setIsSearching(false);
        }
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [query, placesLib]);

  const selectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const prediction = suggestion.placePrediction;
      if (!prediction) return;

      setIsResolvingPlace(true);
      setSearchNotice(null);
      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });

        const loc = place.location;
        if (!loc) {
          setSearchNotice('Koordinat lokasi tidak tersedia untuk hasil ini. Pilih saran lain.');
          return;
        }

        const lat = Number(loc.lat().toFixed(6));
        const lng = Number(loc.lng().toFixed(6));
        const placeName = resolvePlaceLabel(
          place.displayName,
          place.formattedAddress,
          prediction.mainText?.text || prediction.text?.text
        );

        setQuery(placeName);
        resetSession();
        onSelectPlace({
          lat,
          lng,
          placeName,
          formattedAddress: place.formattedAddress || undefined,
        });
      } catch (err) {
        if (isPlacesQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setSearchNotice('Kuota Google Maps tercapai. Anda tetap bisa klik langsung di peta.');
        } else {
          setSearchNotice('Gagal mengambil koordinat tempat tersebut. Silakan pilih saran lain.');
        }
      } finally {
        setIsResolvingPlace(false);
      }
    },
    [onSelectPlace, resetSession]
  );

  const handleManualSearchSubmit = async () => {
    const normalized = normalizePlaceSearchQuery(query);
    if (!normalized) {
      setSearchNotice('Ketik minimal 2 huruf nama tempat, gedung, atau alamat proyek.');
      return;
    }

    if (suggestions.length > 0) {
      await selectSuggestion(suggestions[0]);
      return;
    }

    if (!placesLib) {
      setSearchNotice('Layanan pencarian peta sedang dimuat, tunggu sebentar lalu coba lagi.');
      return;
    }

    const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new AutocompleteSessionToken();
    }

    setIsSearching(true);
    setSearchNotice(null);
    try {
      const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: normalized,
        sessionToken: sessionTokenRef.current,
        language: 'id',
        region: 'id',
      });
      const list = res.suggestions || [];
      setSuggestions(list);
      if (list.length > 0) {
        await selectSuggestion(list[0]);
      } else {
        setSearchNotice('Lokasi tidak ditemukan. Coba nama jalan, kawasan, atau kota lain.');
      }
    } catch (err) {
      if (isPlacesQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setSearchNotice('Kuota pencarian Google Maps tercapai. Anda tetap bisa klik peta atau pakai GPS.');
      } else {
        setSearchNotice('Gagal mencari lokasi. Pastikan koneksi internet aktif lalu coba lagi.');
      }
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div ref={containerRef} className="relative p-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => {
              if (suggestions.length > 0) setIsDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleManualSearchSubmit();
              } else if (e.key === 'Escape') {
                setIsDropdownOpen(false);
              }
            }}
            aria-label="Cari nama lokasi di Google Maps"
            placeholder="Cari nama tempat, proyek, jalan, atau kota (tanpa salin koordinat)..."
            className="w-full pl-8 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearchNotice(null);
                resetSession();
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
          onClick={() => void handleManualSearchSubmit()}
          disabled={isSearching || isResolvingPlace}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer shrink-0"
        >
          {isSearching || isResolvingPlace ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Search className="w-3.5 h-3.5" />
          )}
          <span>Cari</span>
        </button>
      </div>

      {/* Live Autocomplete Suggestions Dropdown */}
      {isDropdownOpen && suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label="Saran lokasi Google Maps"
          className="absolute left-2.5 right-2.5 top-[calc(100%-4px)] z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto"
        >
          {suggestions.map((suggestion, idx) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            const mainText = pred.mainText?.text || pred.text?.text || 'Lokasi';
            const secondaryText = pred.secondaryText?.text || '';
            return (
              <li key={pred.placeId || idx}>
                <button
                  type="button"
                  onClick={() => void selectSuggestion(suggestion)}
                  className="w-full px-3 py-2.5 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition flex items-start gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {mainText}
                    </div>
                    {secondaryText && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {secondaryText}
                      </div>
                    )}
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
  );
};

interface MapLoadStatusBannerProps {
  onStatusChange?: (failed: boolean) => void;
}

const MapLoadStatusGuard: React.FC<MapLoadStatusBannerProps> = ({ onStatusChange }) => {
  const status = useApiLoadingStatus();

  useEffect(() => {
    const failed =
      status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;
    onStatusChange?.(failed);
  }, [status, onStatusChange]);

  if (status === APILoadingStatus.LOADING || status === APILoadingStatus.NOT_LOADED) {
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/80 dark:bg-slate-900/80 backdrop-blur-[1px] pointer-events-none">
        <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-200 shadow-xs">
          Memuat peta Google Maps...
        </div>
      </div>
    );
  }

  return null;
};

export const GeofenceMapPicker: React.FC<GeofenceMapPickerProps> = ({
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
  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [localRecenterCount, setLocalRecenterCount] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const safeLat = Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : -6.2088;
  const safeLng = Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : 106.8456;
  const safeRadius = Number.isFinite(radiusMeters) && radiusMeters >= 10 ? radiusMeters : 100;
  const center = { lat: safeLat, lng: safeLng };

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      if (readOnly || !onChangePosition) return;
      const clicked = ev.detail?.latLng;
      if (!clicked) return;
      const nextLat = Number(clicked.lat.toFixed(6));
      const nextLng = Number(clicked.lng.toFixed(6));
      onChangePosition(nextLat, nextLng);
    },
    [readOnly, onChangePosition]
  );

  const handleMarkerDragEnd = useCallback(
    (ev: google.maps.MapMouseEvent) => {
      if (readOnly || !onChangePosition) return;
      const dropped = ev.latLng;
      if (!dropped) return;
      const nextLat = Number(dropped.lat().toFixed(6));
      const nextLng = Number(dropped.lng().toFixed(6));
      onChangePosition(nextLat, nextLng);
    },
    [readOnly, onChangePosition]
  );

  const handlePlaceSelected = useCallback(
    (summary: SelectedPlaceSummary) => {
      if (readOnly || !onChangePosition) return;
      onChangePosition(summary.lat, summary.lng, summary);
      setLocalRecenterCount((c) => c + 1);
    },
    [readOnly, onChangePosition]
  );

  const combinedRecenterSignal = recenterSignal + localRecenterCount;

  if (!MAPS_API_KEY || loadFailed) {
    return (
      <FreeOsmGeofenceMap
        lat={safeLat}
        lng={safeLng}
        radiusMeters={safeRadius}
        strictEnforcement={strictEnforcement}
        locationName={locationName}
        recenterSignal={combinedRecenterSignal}
        readOnly={readOnly}
        currentUserPosition={currentUserPosition}
        isLocatingGps={isLocatingGps}
        onRequestCurrentGps={onRequestCurrentGps}
        onChangePosition={onChangePosition}
      />
    );
  }

  return (
    <div
      data-testid="geofence-map-picker"
      className="rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
    >
      <APIProvider
        apiKey={MAPS_API_KEY}
        libraries={['marker', 'places']}
        language="id"
        region="ID"
      >
        {/* Built-in Place Name Search Bar (Edit mode only — Places API New) */}
        {!readOnly && <GeofencePlaceSearchBar onSelectPlace={handlePlaceSelected} />}

        {/* Map Controls Header */}
        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>
              {readOnly
                ? 'Zona Lokasi Scan QR & Posisi GPS Perangkat Anda'
                : 'Klik peta, geser pin, cari nama tempat, atau pakai GPS Anda'}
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
              aria-label="Pilih tampilan peta Google Maps"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
            >
              <button
                type="button"
                onClick={() => setMapTypeId('roadmap')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  mapTypeId === 'roadmap'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Peta
              </button>
              <button
                type="button"
                onClick={() => setMapTypeId('hybrid')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  mapTypeId === 'hybrid'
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

        {/* Explicit-height Google Map Canvas Container (prevents 0x0 collapse) */}
        <div className="relative w-full h-[280px] sm:h-[320px] bg-slate-100 dark:bg-slate-950">
          <MapLoadStatusGuard onStatusChange={setLoadFailed} />
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
            defaultCenter={center}
            defaultZoom={16}
            mapTypeId={mapTypeId}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            clickableIcons={false}
            onClick={readOnly ? undefined : handleMapClick}
            className="w-full h-full"
          >
            <AdvancedMarker
              position={center}
              draggable={!readOnly}
              onDragEnd={readOnly ? undefined : handleMarkerDragEnd}
              title={locationName || 'Titik Pusat Scan QR'}
            >
              <Pin
                background={strictEnforcement ? '#4f46e5' : '#64748b'}
                borderColor={strictEnforcement ? '#312e81' : '#334155'}
                glyphColor="#ffffff"
                scale={1.15}
              />
            </AdvancedMarker>

            {currentUserPosition && (
              <AdvancedMarker
                position={currentUserPosition}
                title="Posisi GPS Perangkat Anda Saat Ini"
              >
                <div
                  aria-label="Posisi GPS perangkat saat ini"
                  className="w-4 h-4 rounded-full bg-sky-500 border-2 border-white shadow-md ring-4 ring-sky-400/35"
                />
              </AdvancedMarker>
            )}

            <GeofenceCircleOverlay
              center={center}
              radiusMeters={safeRadius}
              strictEnforcement={strictEnforcement}
              recenterSignal={combinedRecenterSignal}
            />
          </GoogleMap>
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
      </APIProvider>
    </div>
  );
};
