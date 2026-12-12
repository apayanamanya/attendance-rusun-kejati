import test from 'node:test';
import assert from 'node:assert/strict';
import {
  waitForImagesLoaded,
  waitForPrintLayoutReady,
  triggerPrintAfterRender,
  PrintImageLike,
  PrintContainerLike,
  PrintDocumentLike,
  PrintWindowLike,
} from './printHelper';

function createFakeImage(initialComplete: boolean, opts?: { decodeDelayMs?: number }): {
  img: PrintImageLike;
  emit: (event: 'load' | 'error') => void;
} {
  const listeners: Record<string, Array<() => void>> = {};
  const img: PrintImageLike = {
    complete: initialComplete,
    naturalWidth: initialComplete ? 120 : 0,
    decode: opts?.decodeDelayMs
      ? () => new Promise((resolve) => setTimeout(resolve, opts.decodeDelayMs))
      : () => Promise.resolve(),
    addEventListener: (type, listener) => {
      listeners[type] = listeners[type] || [];
      listeners[type].push(listener);
    },
    removeEventListener: (type, listener) => {
      listeners[type] = (listeners[type] || []).filter((fn) => fn !== listener);
    },
  };

  return {
    img,
    emit: (event) => {
      img.complete = true;
      if (event === 'load') img.naturalWidth = 120;
      const list = [...(listeners[event] || [])];
      list.forEach((fn) => fn());
    },
  };
}

function createFakeContainer(images: PrintImageLike[]): PrintContainerLike {
  return {
    querySelectorAll: () => images,
  };
}

test('waitForImagesLoaded waits for pending images to load and decode', async () => {
  const events: string[] = [];
  const loaded = createFakeImage(true);
  const pending = createFakeImage(false, { decodeDelayMs: 15 });
  const container = createFakeContainer([loaded.img, pending.img]);

  const waitPromise = waitForImagesLoaded(container, 500).then(() => {
    events.push('images-ready');
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, []);

  pending.emit('load');
  await waitPromise;
  assert.deepEqual(events, ['images-ready']);
});

test('waitForImagesLoaded resolves cleanly on image error or timeout without hanging', async () => {
  const broken = createFakeImage(false);
  const stalled = createFakeImage(false);
  const container = createFakeContainer([broken.img, stalled.img]);

  setTimeout(() => broken.emit('error'), 10);
  await waitForImagesLoaded(container, 45);
  assert.equal(broken.img.complete, true);
});

test('waitForPrintLayoutReady waits for images, fonts, and two animation frames in order', async () => {
  const sequence: string[] = [];
  const pendingImg = createFakeImage(false);
  const container = createFakeContainer([pendingImg.img]);

  let resolveFonts!: () => void;
  const fontsReady = new Promise<void>((resolve) => {
    resolveFonts = () => {
      sequence.push('fonts-ready');
      resolve();
    };
  });

  const doc: PrintDocumentLike = {
    title: 'Initial',
    fonts: { ready: fontsReady },
  };

  let rafCount = 0;
  const win: Pick<PrintWindowLike, 'requestAnimationFrame'> = {
    requestAnimationFrame: (cb) => {
      rafCount += 1;
      const current = rafCount;
      setTimeout(() => {
        sequence.push(`raf-${current}`);
        cb(current * 16);
      }, 5);
      return current;
    },
  };

  const readyPromise = waitForPrintLayoutReady(container, {
    doc,
    win,
    imageTimeoutMs: 500,
    fontTimeoutMs: 500,
    frameCount: 2,
  });

  setTimeout(() => {
    sequence.push('img-load');
    pendingImg.emit('load');
  }, 10);
  setTimeout(() => resolveFonts(), 20);

  await readyPromise;
  assert.deepEqual(sequence, ['img-load', 'fonts-ready', 'raf-1', 'raf-2']);
});

test('triggerPrintAfterRender renders in background, prints with clean title, and cleans up once on afterprint', async () => {
  const timeline: string[] = [];
  const attrs = new Map<string, string>();
  const afterPrintListeners: Array<() => void> = [];

  const pendingImg = createFakeImage(false);
  const container = createFakeContainer([pendingImg.img]);

  const doc: PrintDocumentLike = {
    title: 'Dashboard Presensi',
    documentElement: {
      setAttribute: (k, v) => {
        attrs.set(k, v);
        timeline.push(`attr:set:${k}=${v}`);
      },
      removeAttribute: (k) => {
        attrs.delete(k);
        timeline.push(`attr:remove:${k}`);
      },
    },
    fonts: { ready: Promise.resolve() },
  };

  let afterPrintCount = 0;
  const win: PrintWindowLike = {
    requestAnimationFrame: (cb) => {
      setTimeout(() => cb(16), 5);
      return 1;
    },
    addEventListener: (type, listener) => {
      if (type === 'afterprint') afterPrintListeners.push(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'afterprint') {
        const idx = afterPrintListeners.indexOf(listener);
        if (idx >= 0) afterPrintListeners.splice(idx, 1);
      }
    },
    print: () => {
      assert.equal(doc.title, 'Ringkasan_Presensi_Harian_2026-11-24');
      assert.equal(attrs.get('data-dashboard-printing'), 'true');
      timeline.push('window.print');
    },
  };

  setTimeout(() => {
    timeline.push('img-loaded');
    pendingImg.emit('load');
  }, 15);

  const result = await triggerPrintAfterRender({
    container,
    documentTitle: 'Ringkasan_Presensi_Harian_2026-11-24',
    doc,
    win,
    afterPrintFallbackMs: 60,
    onBeforePrint: () => timeline.push('before-print'),
    onAfterPrint: () => {
      afterPrintCount += 1;
      timeline.push('after-print');
    },
  });

  assert.equal(result.triggered, true);
  assert.equal(result.aborted, false);
  assert.equal(afterPrintListeners.length, 1);

  // Simulate browser firing afterprint
  afterPrintListeners[0]();
  assert.equal(doc.title, 'Dashboard Presensi');
  assert.equal(attrs.has('data-dashboard-printing'), false);

  // Wait past fallback timeout to verify cleanup is strictly idempotent
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(afterPrintCount, 1);
  assert.deepEqual(timeline, [
    'img-loaded',
    'attr:set:data-dashboard-printing=true',
    'before-print',
    'window.print',
    'attr:remove:data-dashboard-printing',
    'after-print',
  ]);
});

test('triggerPrintAfterRender falls back to cleanup if afterprint never fires', async () => {
  let cleanedUp = false;
  const attrs = new Map<string, string>();
  const doc: PrintDocumentLike = {
    title: 'Original Title',
    documentElement: {
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
    },
  };

  const win: PrintWindowLike = {
    requestAnimationFrame: (cb) => {
      setTimeout(() => cb(16), 2);
      return 1;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    print: () => {},
  };

  const result = await triggerPrintAfterRender({
    container: createFakeContainer([]),
    documentTitle: 'Temp Print Title',
    doc,
    win,
    afterPrintFallbackMs: 30,
    onAfterPrint: () => {
      cleanedUp = true;
    },
  });

  assert.equal(result.triggered, true);
  await new Promise((resolve) => setTimeout(resolve, 55));
  assert.equal(cleanedUp, true);
  assert.equal(doc.title, 'Original Title');
  assert.equal(attrs.has('data-dashboard-printing'), false);
});

test('triggerPrintAfterRender aborts cleanly without invoking window.print when cancelled mid-render', async () => {
  const pendingImg = createFakeImage(false);
  const controller = new AbortController();
  let printCalled = false;

  const win: PrintWindowLike = {
    requestAnimationFrame: (cb) => {
      setTimeout(() => cb(16), 5);
      return 1;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    print: () => {
      printCalled = true;
    },
  };

  const promise = triggerPrintAfterRender({
    container: createFakeContainer([pendingImg.img]),
    documentTitle: 'Cancelled',
    doc: { title: 'Original' },
    win,
    signal: controller.signal,
    imageTimeoutMs: 100,
  });

  setTimeout(() => {
    controller.abort();
    pendingImg.emit('load');
  }, 15);

  const result = await promise;
  assert.equal(result.aborted, true);
  assert.equal(result.triggered, false);
  assert.equal(printCalled, false);
});
