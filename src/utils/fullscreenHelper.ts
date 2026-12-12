export interface FullscreenDocumentLike {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
  documentElement?: FullscreenElementLike;
}

export interface FullscreenElementLike {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

export interface FullscreenActionResult {
  ok: boolean;
  isFullscreen: boolean;
  usedNativeApi: boolean;
  error?: string;
}

/**
 * Returns the currently active fullscreen element across standard and vendor-prefixed browsers.
 */
export function getFullscreenElement(
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): Element | null {
  if (!doc) return null;
  return (
    doc.fullscreenElement ??
    doc.webkitFullscreenElement ??
    doc.msFullscreenElement ??
    null
  );
}

/**
 * Checks whether the browser exposes any supported Fullscreen API request method.
 */
export function isFullscreenSupported(
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null,
  el?: FullscreenElementLike | null
): boolean {
  const target = el || doc?.documentElement;
  if (!target) return false;

  const hasRequestMethod = Boolean(
    typeof target.requestFullscreen === 'function' ||
      typeof target.webkitRequestFullscreen === 'function' ||
      typeof target.msRequestFullscreen === 'function'
  );

  if (!hasRequestMethod) return false;

  if (doc && doc.fullscreenEnabled === false && doc.webkitFullscreenEnabled !== true) {
    return false;
  }

  return true;
}

/**
 * Requests browser fullscreen on the given element (falling back to documentElement if needed).
 */
export async function enterFullscreen(
  el: FullscreenElementLike | null | undefined,
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): Promise<FullscreenActionResult> {
  const candidates: FullscreenElementLike[] = [];
  if (el) candidates.push(el);
  if (doc?.documentElement && doc.documentElement !== el) {
    candidates.push(doc.documentElement);
  }

  if (candidates.length === 0 || !isFullscreenSupported(doc, candidates[0])) {
    return {
      ok: false,
      isFullscreen: false,
      usedNativeApi: false,
      error:
        'Browser ini tidak mendukung Full Screen API bawaan. Layar diperluas dalam mode kios penuh.',
    };
  }

  let lastError: unknown = null;

  for (const target of candidates) {
    try {
      if (typeof target.requestFullscreen === 'function') {
        try {
          await target.requestFullscreen({ navigationUI: 'hide' });
        } catch (optErr) {
          // Some older tablet browsers throw TypeError on FullscreenOptions; retry without options
          if (optErr instanceof TypeError) {
            await target.requestFullscreen();
          } else {
            throw optErr;
          }
        }
        return { ok: true, isFullscreen: true, usedNativeApi: true };
      }
      if (typeof target.webkitRequestFullscreen === 'function') {
        await target.webkitRequestFullscreen();
        return { ok: true, isFullscreen: true, usedNativeApi: true };
      }
      if (typeof target.msRequestFullscreen === 'function') {
        await target.msRequestFullscreen();
        return { ok: true, isFullscreen: true, usedNativeApi: true };
      }
    } catch (err) {
      lastError = err;
    }
  }

  const errMsg = lastError instanceof Error ? lastError.message : '';
  return {
    ok: false,
    isFullscreen: Boolean(getFullscreenElement(doc)),
    usedNativeApi: false,
    error: errMsg
      ? `Mode Fullscreen native dibatasi browser (${errMsg}). Layar diperluas dalam mode kios penuh.`
      : 'Mode Fullscreen native tidak diizinkan oleh browser/iframe. Layar diperluas dalam mode kios penuh.',
  };
}

/**
 * Exits browser fullscreen if currently active.
 */
export async function exitFullscreen(
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): Promise<FullscreenActionResult> {
  if (!doc || !getFullscreenElement(doc)) {
    return { ok: true, isFullscreen: false, usedNativeApi: true };
  }

  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return { ok: true, isFullscreen: false, usedNativeApi: true };
    }
    if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
      return { ok: true, isFullscreen: false, usedNativeApi: true };
    }
    if (typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
      return { ok: true, isFullscreen: false, usedNativeApi: true };
    }
  } catch (err) {
    return {
      ok: false,
      isFullscreen: Boolean(getFullscreenElement(doc)),
      usedNativeApi: false,
      error:
        err instanceof Error
          ? `Gagal keluar dari mode layar penuh: ${err.message}`
          : 'Gagal keluar dari mode layar penuh.',
    };
  }

  return { ok: false, isFullscreen: Boolean(getFullscreenElement(doc)), usedNativeApi: false };
}

/**
 * Toggles fullscreen state cleanly for the target kiosk element.
 */
export async function toggleFullscreen(
  el: FullscreenElementLike | null | undefined,
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): Promise<FullscreenActionResult> {
  if (getFullscreenElement(doc)) {
    return exitFullscreen(doc);
  }
  return enterFullscreen(el, doc);
}
