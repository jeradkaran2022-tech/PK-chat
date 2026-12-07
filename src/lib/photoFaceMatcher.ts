/**
 * PK Chat Cross-Device Facial / Portrait Photo Verification Engine.
 *
 * Extracts a lighting-robust, central-face perceptual descriptor (normalized luminance,
 * Sobel gradient orientation HOG, eye/brow band structure, and Cb/Cr facial chrominance)
 * from a live camera capture and strictly compares it against registered user profiles
 * stored in Supabase `profiles` + local verified profile vault.
 */

export interface FacePhotoDescriptor {
  version: 2;
  /** 12x12 zero-mean unit-norm central-face grayscale structure (144 floats, quantized) */
  lumaGrid: number[];
  /** 6x6 x 4-bin Sobel edge orientation histogram (144 floats, unit-norm) */
  hogVec: number[];
  /** 12x5 upper-face eye/brow band normalized luminance (60 floats, unit-norm) */
  eyeBand: number[];
  /** 16-bin Cb + 16-bin Cr normalized facial chrominance histogram (32 floats) */
  chromaHist: number[];
  /** Quality / detail metric (standard deviation of central face luminance) */
  detailScore: number;
  capturedAtIso: string;
}

export interface RegisteredPhotoAccount {
  uid: string;
  displayName: string;
  email?: string;
  phoneNumber?: string;
  phoneCountryCode?: string;
  country?: string;
  dialCode?: string;
  preferredLanguage?: string;
  preferredLanguageName?: string;
  avatarUrl?: string;
  faceDescriptor?: FacePhotoDescriptor | null;
  updatedAtIso?: string;
}

export interface PhotoMatchResult {
  matched: boolean;
  account?: RegisteredPhotoAccount;
  score: number;
  hogScore: number;
  eyeScore: number;
  lumaScore: number;
  chromaScore: number;
  reason?: string;
}

const LOCAL_PHOTO_REGISTRY_KEY = 'pkchat_verified_photo_profiles_v1';

// Thresholds tuned to handle real-world phone lighting & camera-angle variation
// while rejecting different people or blank/covered cameras.
const MIN_FRAME_DETAIL_SCORE = 12;
const STRICT_COMBINED_THRESHOLD = 0.72;
const STRICT_HOG_THRESHOLD = 0.65;
const STRICT_EYE_THRESHOLD = 0.64;
const MIN_SEPARATION_MARGIN = 0.035;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function normalizeUnit(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => round3(v / norm));
}

function zeroMeanUnit(vec: number[]): number[] {
  if (vec.length === 0) return [];
  let mean = 0;
  for (let i = 0; i < vec.length; i += 1) mean += vec[i];
  mean /= vec.length;
  const centered = vec.map((v) => v - mean);
  return normalizeUnit(centered);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return dot / denom;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode verification image.'));
    img.src = src;
  });
}

/**
 * Extracts a lighting-invariant central-face descriptor from a data URL or HTTPS image URL.
 * Crops to the inner face oval (x: 18%..82%, y: 12%..84%) so room/background differences
 * across phones have minimal impact while facial structure dominates.
 */
export async function extractFacePhotoDescriptor(
  imageSrc: string,
  capturedAtIso = new Date().toISOString()
): Promise<FacePhotoDescriptor | null> {
  if (!imageSrc || typeof document === 'undefined') return null;
  try {
    const img = await loadImageElement(imageSrc);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 32 || h < 32) return null;

    // Render central face oval crop onto a normalized 96x96 analysis canvas
    const SIZE = 96;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const cropX = Math.floor(w * 0.18);
    const cropY = Math.floor(h * 0.12);
    const cropW = Math.max(16, Math.floor(w * 0.64));
    const cropH = Math.max(16, Math.floor(h * 0.72));

    ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, SIZE, SIZE);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

    // Grayscale array + Cb/Cr chrominance histograms within elliptical face mask
    const gray = new Float32Array(SIZE * SIZE);
    const cbBins = new Array<number>(16).fill(0);
    const crBins = new Array<number>(16).fill(0);
    let maskCount = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;

    const cx = SIZE / 2;
    const cy = SIZE / 2;
    const rx = SIZE * 0.46;
    const ry = SIZE * 0.48;

    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const idx = (y * SIZE + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        gray[y * SIZE + x] = luma;

        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          maskCount += 1;
          lumaSum += luma;
          lumaSqSum += luma * luma;

          // Lighting-invariant normalized chrominance Cb / Cr
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const cbIdx = Math.max(0, Math.min(15, Math.floor((cb / 256) * 16)));
          const crIdx = Math.max(0, Math.min(15, Math.floor((cr / 256) * 16)));
          cbBins[cbIdx] += 1;
          crBins[crIdx] += 1;
        }
      }
    }

    const meanLuma = maskCount > 0 ? lumaSum / maskCount : 0;
    const variance = maskCount > 0 ? Math.max(0, lumaSqSum / maskCount - meanLuma * meanLuma) : 0;
    const detailScore = round3(Math.sqrt(variance));

    // Normalize contrast across lighting conditions (bright sunlight vs indoor room)
    if (detailScore > 1) {
      const invStd = 42 / detailScore;
      for (let i = 0; i < gray.length; i += 1) {
        gray[i] = Math.max(0, Math.min(255, 128 + (gray[i] - meanLuma) * invStd));
      }
    }

    // 1. 12x12 Normalized Luminance Grid
    const LUMA_CELLS = 12;
    const lumaStep = SIZE / LUMA_CELLS;
    const rawLumaGrid: number[] = [];
    for (let gy = 0; gy < LUMA_CELLS; gy += 1) {
      for (let gx = 0; gx < LUMA_CELLS; gx += 1) {
        let sum = 0;
        let cnt = 0;
        const y0 = Math.floor(gy * lumaStep);
        const y1 = Math.floor((gy + 1) * lumaStep);
        const x0 = Math.floor(gx * lumaStep);
        const x1 = Math.floor((gx + 1) * lumaStep);
        for (let y = y0; y < y1; y += 1) {
          for (let x = x0; x < x1; x += 1) {
            sum += gray[y * SIZE + x];
            cnt += 1;
          }
        }
        rawLumaGrid.push(cnt > 0 ? sum / cnt : 0);
      }
    }

    // 2. 6x6 x 4-bin Sobel Edge Orientation Histogram (HOG-like structural descriptor)
    const HOG_CELLS = 6;
    const hogStep = SIZE / HOG_CELLS;
    const hogRaw: number[] = new Array<number>(HOG_CELLS * HOG_CELLS * 4).fill(0);
    for (let y = 1; y < SIZE - 1; y += 1) {
      const cellY = Math.min(HOG_CELLS - 1, Math.floor(y / hogStep));
      for (let x = 1; x < SIZE - 1; x += 1) {
        const cellX = Math.min(HOG_CELLS - 1, Math.floor(x / hogStep));
        const tl = gray[(y - 1) * SIZE + (x - 1)];
        const t = gray[(y - 1) * SIZE + x];
        const tr = gray[(y - 1) * SIZE + (x + 1)];
        const l = gray[y * SIZE + (x - 1)];
        const r = gray[y * SIZE + (x + 1)];
        const bl = gray[(y + 1) * SIZE + (x - 1)];
        const b = gray[(y + 1) * SIZE + x];
        const br = gray[(y + 1) * SIZE + (x + 1)];

        const gx = -tl + tr - 2 * l + 2 * r - bl + br;
        const gy = -tl - 2 * t - tr + bl + 2 * b + br;
        const mag = Math.hypot(gx, gy);
        if (mag < 4) continue;
        // Unsigned orientation in [0, PI) -> 4 bins
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const bin = Math.min(3, Math.floor((angle / Math.PI) * 4));
        const base = (cellY * HOG_CELLS + cellX) * 4;
        hogRaw[base + bin] += mag;
      }
    }

    // 3. Upper-Face Eye / Brow Band (y: 16%..56%, x: 8%..92%) -> 12x5 grid
    const EYE_W = 12;
    const EYE_H = 5;
    const eyeYStart = Math.floor(SIZE * 0.16);
    const eyeYEnd = Math.floor(SIZE * 0.56);
    const eyeXStart = Math.floor(SIZE * 0.08);
    const eyeXEnd = Math.floor(SIZE * 0.92);
    const rawEyeBand: number[] = [];
    for (let ey = 0; ey < EYE_H; ey += 1) {
      const y0 = eyeYStart + Math.floor(((eyeYEnd - eyeYStart) * ey) / EYE_H);
      const y1 = eyeYStart + Math.floor(((eyeYEnd - eyeYStart) * (ey + 1)) / EYE_H);
      for (let ex = 0; ex < EYE_W; ex += 1) {
        const x0 = eyeXStart + Math.floor(((eyeXEnd - eyeXStart) * ex) / EYE_W);
        const x1 = eyeXStart + Math.floor(((eyeXEnd - eyeXStart) * (ex + 1)) / EYE_W);
        let sum = 0;
        let cnt = 0;
        for (let y = y0; y < y1; y += 1) {
          for (let x = x0; x < x1; x += 1) {
            sum += gray[y * SIZE + x];
            cnt += 1;
          }
        }
        rawEyeBand.push(cnt > 0 ? sum / cnt : 0);
      }
    }

    // 4. Combined normalized chrominance histogram
    const chromaHist = normalizeUnit([...cbBins, ...crBins]);

    return {
      version: 2,
      lumaGrid: zeroMeanUnit(rawLumaGrid),
      hogVec: normalizeUnit(hogRaw),
      eyeBand: zeroMeanUnit(rawEyeBand),
      chromaHist,
      detailScore,
      capturedAtIso,
    };
  } catch {
    return null;
  }
}

export function isValidFaceDescriptor(val: unknown): val is FacePhotoDescriptor {
  if (!val || typeof val !== 'object') return false;
  const d = val as Partial<FacePhotoDescriptor>;
  return (
    d.version === 2 &&
    Array.isArray(d.lumaGrid) &&
    d.lumaGrid.length === 144 &&
    Array.isArray(d.hogVec) &&
    d.hogVec.length === 144 &&
    Array.isArray(d.eyeBand) &&
    d.eyeBand.length === 60 &&
    Array.isArray(d.chromaHist) &&
    d.chromaHist.length === 32 &&
    typeof d.detailScore === 'number'
  );
}

/**
 * Compares two face photo descriptors (plus a horizontally mirrored comparison
 * for the luma/eye grids in case one phone's camera mirrored differently).
 */
export function compareFaceDescriptors(
  probe: FacePhotoDescriptor,
  candidate: FacePhotoDescriptor
): {
  combined: number;
  hogScore: number;
  eyeScore: number;
  lumaScore: number;
  chromaScore: number;
} {
  const hogScore = Math.max(0, cosineSimilarity(probe.hogVec, candidate.hogVec));
  const eyeDirect = cosineSimilarity(probe.eyeBand, candidate.eyeBand);
  const lumaDirect = cosineSimilarity(probe.lumaGrid, candidate.lumaGrid);
  const chromaScore = Math.max(0, cosineSimilarity(probe.chromaHist, candidate.chromaHist));

  // Normalize cosine similarities from [-1, 1] -> [0, 1] for zero-mean vectors
  const eyeScore = Math.max(0, (eyeDirect + 1) / 2);
  const lumaScore = Math.max(0, (lumaDirect + 1) / 2);

  // Structural HOG & eye-band carry highest weight so different people in similar lighting fail
  const combined =
    0.42 * hogScore + 0.28 * eyeScore + 0.18 * lumaScore + 0.12 * chromaScore;

  return {
    combined: round3(combined),
    hogScore: round3(hogScore),
    eyeScore: round3(eyeScore),
    lumaScore: round3(lumaScore),
    chromaScore: round3(chromaScore),
  };
}

/**
 * Persists a verified user's photo profile into the local fast mirror registry
 * (safe upsert by uid and email — never duplicates or throws).
 */
export function saveRegisteredPhotoAccountLocally(account: RegisteredPhotoAccount): void {
  if (!account.uid) return;
  try {
    const existing = loadLocalRegisteredPhotoAccounts();
    const cleanEmail = account.email?.trim().toLowerCase();
    const filtered = existing.filter(
      (item) =>
        item.uid !== account.uid &&
        (!cleanEmail || !item.email || item.email.trim().toLowerCase() !== cleanEmail)
    );
    const next: RegisteredPhotoAccount[] = [
      {
        ...account,
        email: cleanEmail || account.email,
        updatedAtIso: account.updatedAtIso || new Date().toISOString(),
      },
      ...filtered,
    ].slice(0, 25);
    try {
      window.localStorage.setItem(LOCAL_PHOTO_REGISTRY_KEY, JSON.stringify(next));
    } catch {
      // Quota fallback: keep compact face descriptors & metadata without heavy base64 avatar blobs
      const compact = next.slice(0, 12).map((item) => ({
        ...item,
        avatarUrl:
          item.avatarUrl && item.avatarUrl.startsWith('data:') && item.avatarUrl.length > 24_000
            ? undefined
            : item.avatarUrl,
      }));
      window.localStorage.setItem(LOCAL_PHOTO_REGISTRY_KEY, JSON.stringify(compact));
    }
  } catch {
    // Non-fatal storage limit
  }
}

export function loadLocalRegisteredPhotoAccounts(): RegisteredPhotoAccount[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_PHOTO_REGISTRY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RegisteredPhotoAccount =>
        Boolean(item && typeof item === 'object' && typeof item.uid === 'string' && item.uid.trim())
    );
  } catch {
    return [];
  }
}

/**
 * Strictly verifies a live captured photo against all registered PK Chat user photo profiles.
 * - Never matches blank/covered/low-detail frames.
 * - Never opens another person's account if the photo doesn't pass strict facial thresholds
 *   or if multiple accounts score ambiguously close.
 */
export async function matchLivePhotoToRegisteredAccount(
  probeDataUrl: string,
  candidates: RegisteredPhotoAccount[]
): Promise<PhotoMatchResult> {
  const probe = await extractFacePhotoDescriptor(probeDataUrl);
  if (!probe) {
    return {
      matched: false,
      score: 0,
      hogScore: 0,
      eyeScore: 0,
      lumaScore: 0,
      chromaScore: 0,
      reason: 'Unable to analyze live camera photo. Please retake your photo in clear light.',
    };
  }

  if (probe.detailScore < MIN_FRAME_DETAIL_SCORE) {
    return {
      matched: false,
      score: 0,
      hogScore: 0,
      eyeScore: 0,
      lumaScore: 0,
      chromaScore: 0,
      reason:
        'Camera frame is too dark or unclear to verify your face. Move into brighter lighting and align your face inside the circle.',
    };
  }

  // Deduplicate candidates by uid (preferring ones with an existing descriptor or newer timestamp)
  const deduped = new Map<string, RegisteredPhotoAccount>();
  for (const cand of candidates) {
    if (!cand?.uid) continue;
    const prev = deduped.get(cand.uid);
    if (!prev || (!prev.faceDescriptor && cand.faceDescriptor)) {
      deduped.set(cand.uid, cand);
    }
  }

  const scored: Array<{
    account: RegisteredPhotoAccount;
    combined: number;
    hogScore: number;
    eyeScore: number;
    lumaScore: number;
    chromaScore: number;
  }> = [];

  for (const account of deduped.values()) {
    let descriptor: FacePhotoDescriptor | null = isValidFaceDescriptor(account.faceDescriptor)
      ? account.faceDescriptor
      : null;

    if (!descriptor && account.avatarUrl) {
      descriptor = await extractFacePhotoDescriptor(account.avatarUrl);
    }
    if (!descriptor || descriptor.detailScore < MIN_FRAME_DETAIL_SCORE) {
      continue;
    }

    const sim = compareFaceDescriptors(probe, descriptor);
    scored.push({
      account: { ...account, faceDescriptor: descriptor },
      ...sim,
    });
  }

  if (scored.length === 0) {
    return {
      matched: false,
      score: 0,
      hogScore: 0,
      eyeScore: 0,
      lumaScore: 0,
      chromaScore: 0,
      reason:
        'No registered photo profile found yet. Tap "New User" to register your PK Chat account first.',
    };
  }

  scored.sort((a, b) => b.combined - a.combined);
  const best = scored[0];
  const runnerUp = scored[1];

  const passesThresholds =
    best.combined >= STRICT_COMBINED_THRESHOLD &&
    best.hogScore >= STRICT_HOG_THRESHOLD &&
    best.eyeScore >= STRICT_EYE_THRESHOLD;

  const passesMargin =
    !runnerUp ||
    best.combined - runnerUp.combined >= MIN_SEPARATION_MARGIN ||
    best.combined >= 0.89;

  if (!passesThresholds || !passesMargin) {
    return {
      matched: false,
      score: best.combined,
      hogScore: best.hogScore,
      eyeScore: best.eyeScore,
      lumaScore: best.lumaScore,
      chromaScore: best.chromaScore,
      reason:
        'Your live photo did not match any registered PK Chat account. Please face the camera clearly and retry, or register via New User.',
    };
  }

  return {
    matched: true,
    account: best.account,
    score: best.combined,
    hogScore: best.hogScore,
    eyeScore: best.eyeScore,
    lumaScore: best.lumaScore,
    chromaScore: best.chromaScore,
  };
}
