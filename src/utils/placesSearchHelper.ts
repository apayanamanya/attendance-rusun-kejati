/**
 * Pure helper utilities for Google Maps Places API (New) location search & quota classification.
 */

export interface SelectedPlaceSummary {
  lat: number;
  lng: number;
  placeName?: string;
  formattedAddress?: string;
}

/**
 * Normalizes a user's search query before sending to Places Autocomplete.
 * Requires at least 2 non-whitespace characters to avoid unnecessary API calls.
 */
export function normalizePlaceSearchQuery(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  return trimmed.length >= 2 ? trimmed : '';
}

/**
 * Detects whether a Places API error represents a quota/rate-limit exhaustion
 * (used for Tier 2 Demo Key quota defense without false-positiving on empty results).
 */
export function isPlacesQuotaError(err: unknown): boolean {
  if (!err) return false;
  const text =
    typeof err === 'string'
      ? err
      : err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object'
      ? JSON.stringify(err)
      : String(err);

  const upper = text.toUpperCase();
  return (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    upper.includes('QUOTAEXCEEDED') ||
    upper.includes('QUOTA') ||
    upper.includes('429')
  );
}

/**
 * Produces a concise human-readable site label from a selected Google Place.
 */
export function resolvePlaceLabel(
  displayName?: string | null,
  formattedAddress?: string | null,
  fallbackText?: string | null
): string {
  const primary = (displayName || '').trim();
  if (primary) return primary;
  const fallback = (fallbackText || '').trim();
  if (fallback) return fallback;
  const addr = (formattedAddress || '').trim();
  if (addr) return addr.split(',')[0].trim();
  return 'Lokasi Terpilih';
}
