import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateKioskGeofence,
  formatDistanceMeters,
  parseCoordinatesText,
  sanitizeGeofenceConfig,
} from './geofenceHelper';

const SITE = {
  lat: -6.2088,
  lng: 106.8456,
  radiusMeters: 100,
  locationName: 'Gerbang Utama Proyek A',
  strictEnforcement: true,
};

test('formatDistanceMeters formats meters and kilometers clearly', () => {
  assert.equal(formatDistanceMeters(0), '0 m');
  assert.equal(formatDistanceMeters(48.4), '48 m');
  assert.equal(formatDistanceMeters(999), '999 m');
  assert.equal(formatDistanceMeters(1000), '1,00 km');
  assert.equal(formatDistanceMeters(1450), '1,45 km');
});

test('evaluateKioskGeofence allows scanning when inside radius and blocks when outside', () => {
  const inside = evaluateKioskGeofence({
    currentCoords: { lat: -6.20885, lng: 106.84562, accuracyMeters: 12 },
    siteGeofence: SITE,
  });
  assert.equal(inside.status, 'allowed');
  assert.equal(inside.canScan, true);
  assert.ok(inside.distanceMeters !== null && inside.distanceMeters <= 100);

  // ~1.1 km away from site center
  const outside = evaluateKioskGeofence({
    currentCoords: { lat: -6.2188, lng: 106.8456, accuracyMeters: 15 },
    siteGeofence: SITE,
  });
  assert.equal(outside.status, 'outside');
  assert.equal(outside.canScan, false);
  assert.ok(outside.distanceMeters !== null && outside.distanceMeters > 1000);
  assert.ok(outside.headline.includes('Di Luar Area Scan'));
});

test('evaluateKioskGeofence blocks scanning when GPS is unavailable or still checking under strict mode', () => {
  const checking = evaluateKioskGeofence({
    currentCoords: null,
    siteGeofence: SITE,
    isChecking: true,
  });
  assert.equal(checking.status, 'checking');
  assert.equal(checking.canScan, false);

  const denied = evaluateKioskGeofence({
    currentCoords: null,
    siteGeofence: SITE,
    gpsError: 'Izin lokasi ditolak pengguna.',
  });
  assert.equal(denied.status, 'unavailable');
  assert.equal(denied.canScan, false);
  assert.ok(denied.detail.includes('ditolak'));
});

test('evaluateKioskGeofence permits scanning anywhere only when strictEnforcement is explicitly false', () => {
  const disabled = evaluateKioskGeofence({
    currentCoords: null,
    siteGeofence: { ...SITE, strictEnforcement: false },
  });
  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.canScan, true);
});

test('parseCoordinatesText extracts coordinates from plain lat/lng and Google Maps URLs', () => {
  assert.deepEqual(parseCoordinatesText('-6.2088, 106.8456'), {
    lat: -6.2088,
    lng: 106.8456,
  });
  assert.deepEqual(
    parseCoordinatesText('https://www.google.com/maps/place/Test/@-7.257472,112.752088,17z'),
    { lat: -7.257472, lng: 112.752088 }
  );
  assert.deepEqual(
    parseCoordinatesText('https://maps.google.com/?q=-6.914744,107.609810'),
    { lat: -6.914744, lng: 107.60981 }
  );
  assert.equal(parseCoordinatesText('99.5, 200.5'), null);
  assert.equal(parseCoordinatesText('bukan koordinat'), null);
});

test('sanitizeGeofenceConfig validates coordinates and enforces radius bounds', () => {
  const ok = sanitizeGeofenceConfig(
    { lat: -6.20881234, lng: 106.8456789, radiusMeters: 150.4, locationName: '  Pos Timur  ' },
    SITE
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.geofence.lat, -6.208812);
    assert.equal(ok.geofence.lng, 106.845679);
    assert.equal(ok.geofence.radiusMeters, 150);
    assert.equal(ok.geofence.locationName, 'Pos Timur');
    assert.equal(ok.geofence.strictEnforcement, true);
  }

  const tooSmall = sanitizeGeofenceConfig({ ...SITE, radiusMeters: 5 }, SITE);
  assert.equal(tooSmall.ok, false);

  const tooLarge = sanitizeGeofenceConfig({ ...SITE, radiusMeters: 9000 }, SITE);
  assert.equal(tooLarge.ok, false);

  const badLat = sanitizeGeofenceConfig({ ...SITE, lat: 120 }, SITE);
  assert.equal(badLat.ok, false);
});
