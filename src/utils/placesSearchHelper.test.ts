import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlacesQuotaError,
  normalizePlaceSearchQuery,
  resolvePlaceLabel,
} from './placesSearchHelper';

test('normalizePlaceSearchQuery trims whitespace and requires at least 2 characters', () => {
  assert.equal(normalizePlaceSearchQuery(''), '');
  assert.equal(normalizePlaceSearchQuery('   a  '), '');
  assert.equal(normalizePlaceSearchQuery('  Monas   Jakarta '), 'Monas Jakarta');
});

test('isPlacesQuotaError detects quota exhaustion without false positives on generic errors', () => {
  assert.equal(isPlacesQuotaError(new Error('RESOURCE_EXHAUSTED: daily limit')), true);
  assert.equal(isPlacesQuotaError({ status: 'OVER_QUERY_LIMIT' }), true);
  assert.equal(isPlacesQuotaError('HTTP 429 Too Many Requests'), true);
  assert.equal(isPlacesQuotaError(new Error('ZERO_RESULTS')), false);
  assert.equal(isPlacesQuotaError(new Error('Network offline')), false);
  assert.equal(isPlacesQuotaError(null), false);
});

test('resolvePlaceLabel selects displayName, then fallback, then first address segment', () => {
  assert.equal(
    resolvePlaceLabel('Monumen Nasional', 'Gambir, Jakarta Pusat', 'Monas'),
    'Monumen Nasional'
  );
  assert.equal(
    resolvePlaceLabel('', 'Jl. Sudirman No. 1, Jakarta', 'Gedung Proyek A'),
    'Gedung Proyek A'
  );
  assert.equal(
    resolvePlaceLabel(null, 'Kawasan Industri Jababeka, Cikarang', ''),
    'Kawasan Industri Jababeka'
  );
  assert.equal(resolvePlaceLabel('', '', ''), 'Lokasi Terpilih');
});
