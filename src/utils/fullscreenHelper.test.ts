import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFullscreenElement,
  isFullscreenSupported,
  enterFullscreen,
  exitFullscreen,
  toggleFullscreen,
  FullscreenDocumentLike,
  FullscreenElementLike,
} from './fullscreenHelper';

test('getFullscreenElement resolves standard, webkit, and null states', () => {
  const fakeEl = {} as Element;
  assert.equal(getFullscreenElement({ fullscreenElement: fakeEl }), fakeEl);
  assert.equal(getFullscreenElement({ webkitFullscreenElement: fakeEl }), fakeEl);
  assert.equal(getFullscreenElement({ msFullscreenElement: fakeEl }), fakeEl);
  assert.equal(getFullscreenElement({}), null);
  assert.equal(getFullscreenElement(null), null);
});

test('isFullscreenSupported detects standard, webkit, disabled, and unsupported environments', () => {
  assert.equal(
    isFullscreenSupported({ fullscreenEnabled: true }, { requestFullscreen: async () => {} }),
    true
  );
  assert.equal(
    isFullscreenSupported({ webkitFullscreenEnabled: true }, { webkitRequestFullscreen: () => {} }),
    true
  );
  assert.equal(
    isFullscreenSupported({ fullscreenEnabled: false }, { requestFullscreen: async () => {} }),
    false
  );
  assert.equal(isFullscreenSupported({}, {}), false);
});

test('toggleFullscreen enters and exits standard Fullscreen API cleanly', async () => {
  let activeEl: Element | null = null;
  let receivedOptions: FullscreenOptions | undefined;

  const el: FullscreenElementLike = {
    requestFullscreen: async (opts) => {
      receivedOptions = opts;
      activeEl = el as unknown as Element;
    },
  };

  const doc: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    get fullscreenElement() {
      return activeEl;
    },
    exitFullscreen: async () => {
      activeEl = null;
    },
  };

  const enterRes = await toggleFullscreen(el, doc);
  assert.equal(enterRes.ok, true);
  assert.equal(enterRes.isFullscreen, true);
  assert.equal(enterRes.usedNativeApi, true);
  assert.deepEqual(receivedOptions, { navigationUI: 'hide' });
  assert.equal(getFullscreenElement(doc), el as unknown as Element);

  const exitRes = await toggleFullscreen(el, doc);
  assert.equal(exitRes.ok, true);
  assert.equal(exitRes.isFullscreen, false);
  assert.equal(exitRes.usedNativeApi, true);
  assert.equal(getFullscreenElement(doc), null);
});

test('enterFullscreen retries without options when tablet browser rejects FullscreenOptions with TypeError', async () => {
  let callCount = 0;
  const el: FullscreenElementLike = {
    requestFullscreen: async (opts) => {
      callCount += 1;
      if (opts !== undefined) {
        throw new TypeError('Invalid options');
      }
    },
  };
  const doc: FullscreenDocumentLike = { fullscreenEnabled: true };

  const res = await enterFullscreen(el, doc);
  assert.equal(res.ok, true);
  assert.equal(res.usedNativeApi, true);
  assert.equal(callCount, 2);
});

test('enterFullscreen and exitFullscreen support WebKit-prefixed Safari/iPadOS browsers', async () => {
  let webkitActive: Element | null = null;
  const el: FullscreenElementLike = {
    webkitRequestFullscreen: () => {
      webkitActive = el as unknown as Element;
    },
  };
  const doc: FullscreenDocumentLike = {
    webkitFullscreenEnabled: true,
    get webkitFullscreenElement() {
      return webkitActive;
    },
    webkitExitFullscreen: () => {
      webkitActive = null;
    },
  };

  const enterRes = await enterFullscreen(el, doc);
  assert.equal(enterRes.ok, true);
  assert.equal(enterRes.isFullscreen, true);
  assert.equal(getFullscreenElement(doc), el as unknown as Element);

  const exitRes = await exitFullscreen(doc);
  assert.equal(exitRes.ok, true);
  assert.equal(exitRes.isFullscreen, false);
  assert.equal(getFullscreenElement(doc), null);
});

test('enterFullscreen handles permission denial gracefully without throwing', async () => {
  const el: FullscreenElementLike = {
    requestFullscreen: async () => {
      throw new Error('Permissions check failed');
    },
  };
  const doc: FullscreenDocumentLike = { fullscreenEnabled: true };

  const res = await enterFullscreen(el, doc);
  assert.equal(res.ok, false);
  assert.equal(res.usedNativeApi, false);
  assert.ok(res.error?.includes('Permissions check failed'));
});
