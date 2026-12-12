/**
 * Utilities for rendering a PDF-friendly layout in the background and
 * automatically triggering the browser print dialog only after DOM layout,
 * images, fonts, and paint frames have fully settled.
 */

export interface PrintImageLike {
  complete: boolean;
  naturalWidth?: number;
  decode?: () => Promise<void>;
  addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface PrintContainerLike {
  querySelectorAll: (selector: string) => Iterable<PrintImageLike> | ArrayLike<PrintImageLike>;
}

export interface PrintDocumentLike {
  title: string;
  documentElement?: {
    setAttribute: (name: string, value: string) => void;
    removeAttribute: (name: string) => void;
  };
  fonts?: {
    ready: Promise<unknown>;
  };
}

export interface PrintWindowLike {
  print: () => void;
  requestAnimationFrame?: (callback: (time: number) => void) => number;
  addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface WaitForPrintLayoutOptions {
  doc?: PrintDocumentLike;
  win?: Pick<PrintWindowLike, 'requestAnimationFrame'>;
  imageTimeoutMs?: number;
  fontTimeoutMs?: number;
  frameCount?: number;
}

export interface TriggerPrintAfterRenderOptions extends WaitForPrintLayoutOptions {
  container: PrintContainerLike | null;
  documentTitle?: string;
  rootAttribute?: string;
  win?: PrintWindowLike;
  afterPrintFallbackMs?: number;
  signal?: AbortSignal;
  onBeforePrint?: () => void;
  onAfterPrint?: () => void;
}

export interface TriggerPrintResult {
  triggered: boolean;
  aborted: boolean;
  error?: unknown;
}

function waitWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<void> {
  if (timeoutMs <= 0) return promise.then(() => undefined, () => undefined);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, timeoutMs);

    promise.then(
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      }
    );
  });
}

/**
 * Waits until all <img> elements inside `container` have finished loading and decoding
 * (or errored / timed out), preventing blank logos or avatars in the print preview.
 */
export async function waitForImagesLoaded(
  container: PrintContainerLike | null,
  timeoutMs = 2000
): Promise<void> {
  if (!container) return;

  const images = Array.from(container.querySelectorAll('img'));
  if (images.length === 0) return;

  const imagePromises = images.map((img) => {
    if (img.complete) {
      if ((img.naturalWidth ?? 1) > 0 && typeof img.decode === 'function') {
        return waitWithTimeout(img.decode(), timeoutMs);
      }
      return Promise.resolve();
    }

    const loadPromise = new Promise<void>((resolve) => {
      const done = () => {
        img.removeEventListener?.('load', done);
        img.removeEventListener?.('error', done);
        if (typeof img.decode === 'function' && (img.naturalWidth ?? 1) > 0) {
          img.decode().then(() => resolve(), () => resolve());
        } else {
          resolve();
        }
      };

      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });

    return waitWithTimeout(loadPromise, timeoutMs);
  });

  await Promise.all(imagePromises);
}

/**
 * Waits for web fonts to finish loading (bounded by a safe timeout).
 */
export async function waitForFontsReady(
  doc?: PrintDocumentLike,
  timeoutMs = 800
): Promise<void> {
  if (!doc?.fonts?.ready) return;
  await waitWithTimeout(doc.fonts.ready, timeoutMs);
}

/**
 * Waits for `frameCount` animation frames so the browser completes style recalculation,
 * layout, and paint of the background PDF-friendly markup before opening the print dialog.
 */
export async function waitForAnimationFrames(
  win?: Pick<PrintWindowLike, 'requestAnimationFrame'>,
  frameCount = 2
): Promise<void> {
  const count = Math.max(1, frameCount);
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => {
      if (win && typeof win.requestAnimationFrame === 'function') {
        win.requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  }
}

/**
 * Waits for the background PDF-friendly print layout to fully render:
 * images loaded/decoded + fonts ready + consecutive browser paint frames.
 */
export async function waitForPrintLayoutReady(
  container: PrintContainerLike | null,
  options: WaitForPrintLayoutOptions = {}
): Promise<void> {
  const doc = options.doc ?? (typeof document !== 'undefined' ? (document as unknown as PrintDocumentLike) : undefined);
  const win = options.win ?? (typeof window !== 'undefined' ? (window as unknown as PrintWindowLike) : undefined);

  await Promise.all([
    waitForImagesLoaded(container, options.imageTimeoutMs ?? 2000),
    waitForFontsReady(doc, options.fontTimeoutMs ?? 800),
  ]);

  await waitForAnimationFrames(win, options.frameCount ?? 2);
}

/**
 * Orchestrates waiting for the background PDF-friendly layout to finish rendering,
 * activates the print-root attribute & clean PDF title, invokes `window.print()`,
 * and guarantees cleanup on `afterprint` (or fallback timer if `afterprint` is skipped).
 */
export async function triggerPrintAfterRender(
  options: TriggerPrintAfterRenderOptions
): Promise<TriggerPrintResult> {
  const win = options.win ?? (typeof window !== 'undefined' ? (window as unknown as PrintWindowLike) : undefined);
  const doc = options.doc ?? (typeof document !== 'undefined' ? (document as unknown as PrintDocumentLike) : undefined);
  const rootAttribute = options.rootAttribute ?? 'data-dashboard-printing';
  const afterPrintFallbackMs = options.afterPrintFallbackMs ?? 1200;

  await waitForPrintLayoutReady(options.container, {
    doc,
    win,
    imageTimeoutMs: options.imageTimeoutMs,
    fontTimeoutMs: options.fontTimeoutMs,
    frameCount: options.frameCount,
  });

  if (options.signal?.aborted) {
    return { triggered: false, aborted: true };
  }

  if (!win || typeof win.print !== 'function') {
    options.onAfterPrint?.();
    return {
      triggered: false,
      aborted: false,
      error: new Error('Dialog cetak browser tidak tersedia di perangkat ini.'),
    };
  }

  const previousTitle = doc?.title ?? '';
  if (doc && options.documentTitle) {
    doc.title = options.documentTitle;
  }
  doc?.documentElement?.setAttribute(rootAttribute, 'true');

  let cleanedUp = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  const finalize = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    win.removeEventListener('afterprint', finalize);
    doc?.documentElement?.removeAttribute(rootAttribute);
    if (doc && options.documentTitle) {
      doc.title = previousTitle;
    }
    options.onAfterPrint?.();
  };

  if (options.signal) {
    options.signal.addEventListener('abort', finalize, { once: true });
  }

  win.addEventListener('afterprint', finalize, { once: true });
  options.onBeforePrint?.();

  try {
    win.print();
    fallbackTimer = setTimeout(finalize, afterPrintFallbackMs);
    return { triggered: true, aborted: false };
  } catch (error) {
    finalize();
    return { triggered: false, aborted: false, error };
  }
}
