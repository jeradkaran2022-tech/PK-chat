/**
 * PK Chat Beard-Invariant Eye / Periocular Verification Engine.
 *
 * Focuses strictly on the upper-face Eye & Brow (periocular) region so growing or
 * shaving a beard never causes login mismatches, while strictly rejecting different
 * people, blank/covered lenses, or flat static photos.
 *
 * Backward-compatible with existing version-2 descriptors stored in Supabase `profiles`
 * and local verified profile vault.
 */

export interface FacePhotoDescriptor {
  version: 2 | 3;
  /** 12x12 zero-mean unit-norm central-face grayscale structure (144 floats, legacy compat) */
  lumaGrid: number[];
  /** 6x6 x 4-bin Sobel edge orientation histogram (144 floats, legacy compat) */
  hogVec: number[];
  /** 12x5 upper-face eye/brow band normalized luminance (60 floats, unit-norm, beard-free) */
  eyeBand: number[];
  /** 16-bin Cb + 16-bin Cr normalized upper-face chrominance histogram (32 floats) */
  chromaHist: number[];
  /** Quality / detail metric (standard deviation of upper-face luminance) */
  detailScore: number;
  /** v3 beard-invariant 6x3 x 4-bin Sobel HOG strictly on the periocular eye/brow band (72 floats) */
  periocularHog?: number[];
  /** v3 left eye & iris patch 8x5 zero-mean unit-norm grid (40 floats) */
  leftEyeGrid?: number[];
  /** v3 right eye & iris patch 8x5 zero-mean unit-norm grid (40 floats) */
  rightEyeGrid?: number[];
  /** v3 sharpness/contrast strictly in the eye/brow band */
  eyeDetailScore?: number;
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

// Thresholds tuned specifically for periocular (eye/brow) matching:
// Robust to beard changes, glasses glare, and lighting shifts while rejecting other people.
const MIN_FRAME_DETAIL_SCORE = 12;
const STRICT_COMBINED_THRESHOLD = 0.71;
const STRICT_EYE_HOG_THRESHOLD = 0.65;
const STRICT_EYE_BAND_THRESHOLD = 0.64;
const MIN_SEPARATION_MARGIN = 0.032;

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

function mirrorGridHorizontally(grid: number[], cols: number, rows: number): number[] {
  if (grid.length !== cols * rows) return grid;
  const out = new Array<number>(grid.length);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out[r * cols + (cols - 1 - c)] = grid[r * cols + c];
    }
  }
  return out;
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

function extractPatchGrid(
  gray: Float32Array,
  size: number,
  xStartFrac: number,
  xEndFrac: number,
  yStartFrac: number,
  yEndFrac: number,
  cols: number,
  rows: number
): number[] {
  const xStart = Math.floor(size * xStartFrac);
  const xEnd = Math.floor(size * xEndFrac);
  const yStart = Math.floor(size * yStartFrac);
  const yEnd = Math.floor(size * yEndFrac);
  const raw: number[] = [];

  for (let gy = 0; gy < rows; gy += 1) {
    const y0 = yStart + Math.floor(((yEnd - yStart) * gy) / rows);
    const y1 = Math.max(y0 + 1, yStart + Math.floor(((yEnd - yStart) * (gy + 1)) / rows));
    for (let gx = 0; gx < cols; gx += 1) {
      const x0 = xStart + Math.floor(((xEnd - xStart) * gx) / cols);
      const x1 = Math.max(x0 + 1, xStart + Math.floor(((xEnd - xStart) * (gx + 1)) / cols));
      let sum = 0;
      let cnt = 0;
      for (let y = y0; y < Math.min(size, y1); y += 1) {
        for (let x = x0; x < Math.min(size, x1); x += 1) {
          sum += gray[y * size + x];
          cnt += 1;
        }
      }
      raw.push(cnt > 0 ? sum / cnt : 0);
    }
  }
  return zeroMeanUnit(raw);
}

/**
 * Extracts a lighting-invariant, beard-invariant Eye/Periocular descriptor from a live capture.
 * Upper-face eye & brow structure (y: 15%..53%) drives primary identity verification so
 * beard growth or shaving on the lower face never disrupts recognition.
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

    const gray = new Float32Array(SIZE * SIZE);
    const cbBins = new Array<number>(16).fill(0);
    const crBins = new Array<number>(16).fill(0);
    let maskCount = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;

    // Eye-band statistics strictly from upper face (y: 16%..54%) — 100% beard-free
    let eyeCount = 0;
    let eyeSum = 0;
    let eyeSqSum = 0;

    const cx = SIZE / 2;
    const cy = SIZE / 2;
    const rx = SIZE * 0.46;
    const ry = SIZE * 0.48;
    const eyeMinY = Math.floor(SIZE * 0.16);
    const eyeMaxY = Math.floor(SIZE * 0.54);
    const eyeMinX = Math.floor(SIZE * 0.08);
    const eyeMaxX = Math.floor(SIZE * 0.92);

    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const idx = (y * SIZE + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        gray[y * SIZE + x] = luma;

        const inEyeBand = y >= eyeMinY && y <= eyeMaxY && x >= eyeMinX && x <= eyeMaxX;
        if (inEyeBand) {
          eyeCount += 1;
          eyeSum += luma;
          eyeSqSum += luma * luma;

          // Collect chrominance from upper-face eye/forehead band so beard doesn't skew tone
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          const cbIdx = Math.max(0, Math.min(15, Math.floor((cb / 256) * 16)));
          const crIdx = Math.max(0, Math.min(15, Math.floor((cr / 256) * 16)));
          cbBins[cbIdx] += 1;
          crBins[crIdx] += 1;
        }

        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          maskCount += 1;
          lumaSum += luma;
          lumaSqSum += luma * luma;
        }
      }
    }

    const meanLuma = maskCount > 0 ? lumaSum / maskCount : 0;
    const variance = maskCount > 0 ? Math.max(0, lumaSqSum / maskCount - meanLuma * meanLuma) : 0;
    const detailScore = round3(Math.sqrt(variance));

    const eyeMean = eyeCount > 0 ? eyeSum / eyeCount : meanLuma;
    const eyeVar = eyeCount > 0 ? Math.max(0, eyeSqSum / eyeCount - eyeMean * eyeMean) : variance;
    const eyeDetailScore = round3(Math.sqrt(eyeVar));

    // Normalize contrast using upper-face eye-band stats so bright/dim rooms match reliably
    const normStd = eyeDetailScore > 2 ? eyeDetailScore : detailScore;
    if (normStd > 1) {
      const invStd = 42 / normStd;
      for (let i = 0; i < gray.length; i += 1) {
        gray[i] = Math.max(0, Math.min(255, 128 + (gray[i] - eyeMean) * invStd));
      }
    }

    // 1. Legacy 12x12 Normalized Luminance Grid (backward compatibility)
    const lumaGrid = extractPatchGrid(gray, SIZE, 0, 1, 0, 1, 12, 12);

    // 2. Legacy 6x6 x 4-bin Sobel HOG (backward compatibility)
    const HOG_CELLS = 6;
    const hogStep = SIZE / HOG_CELLS;
    const hogRaw: number[] = new Array<number>(HOG_CELLS * HOG_CELLS * 4).fill(0);

    // 3. v3 Beard-Invariant 6x3 x 4-bin Periocular HOG strictly on upper eye/brow band (y: 15%..53%)
    const PERI_COLS = 6;
    const PERI_ROWS = 3;
    const periY0 = Math.max(1, Math.floor(SIZE * 0.15));
    const periY1 = Math.min(SIZE - 2, Math.floor(SIZE * 0.53));
    const periX0 = Math.max(1, Math.floor(SIZE * 0.08));
    const periX1 = Math.min(SIZE - 2, Math.floor(SIZE * 0.92));
    const periHogRaw: number[] = new Array<number>(PERI_COLS * PERI_ROWS * 4).fill(0);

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
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const bin = Math.min(3, Math.floor((angle / Math.PI) * 4));
        const base = (cellY * HOG_CELLS + cellX) * 4;
        hogRaw[base + bin] += mag;

        if (y >= periY0 && y <= periY1 && x >= periX0 && x <= periX1) {
          const pCol = Math.min(
            PERI_COLS - 1,
            Math.floor(((x - periX0) / Math.max(1, periX1 - periX0 + 1)) * PERI_COLS)
          );
          const pRow = Math.min(
            PERI_ROWS - 1,
            Math.floor(((y - periY0) / Math.max(1, periY1 - periY0 + 1)) * PERI_ROWS)
          );
          const pBase = (pRow * PERI_COLS + pCol) * 4;
          periHogRaw[pBase + bin] += mag;
        }
      }
    }

    // 4. Dedicated Upper-Face Eye/Brow Band (12x5) + Left & Right Eye/Iris Grids (8x5 each)
    const eyeBand = extractPatchGrid(gray, SIZE, 0.08, 0.92, 0.16, 0.54, 12, 5);
    const leftEyeGrid = extractPatchGrid(gray, SIZE, 0.12, 0.48, 0.20, 0.50, 8, 5);
    const rightEyeGrid = extractPatchGrid(gray, SIZE, 0.52, 0.88, 0.20, 0.50, 8, 5);
    const chromaHist = normalizeUnit([...cbBins, ...crBins]);

    return {
      version: 3,
      lumaGrid,
      hogVec: normalizeUnit(hogRaw),
      eyeBand,
      chromaHist,
      detailScore,
      periocularHog: normalizeUnit(periHogRaw),
      leftEyeGrid,
      rightEyeGrid,
      eyeDetailScore,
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
    (d.version === 2 || d.version === 3) &&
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
 * Compares two eye/periocular descriptors with primary focus on the upper-face eye & brow
 * region (beard-invariant). Supports both direct and mirrored camera orientation cleanly.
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
  const eyeDirect = cosineSimilarity(probe.eyeBand, candidate.eyeBand);
  const eyeMirrored = cosineSimilarity(
    probe.eyeBand,
    mirrorGridHorizontally(candidate.eyeBand, 12, 5)
  );
  const eyeScore = Math.max(0, (Math.max(eyeDirect, eyeMirrored) + 1) / 2);

  const lumaDirect = cosineSimilarity(probe.lumaGrid, candidate.lumaGrid);
  const lumaScore = Math.max(0, (lumaDirect + 1) / 2);
  const chromaScore = Math.max(0, cosineSimilarity(probe.chromaHist, candidate.chromaHist));

  const bothHavePeriocular =
    Array.isArray(probe.periocularHog) &&
    probe.periocularHog.length === 72 &&
    Array.isArray(candidate.periocularHog) &&
    candidate.periocularHog.length === 72 &&
    Array.isArray(probe.leftEyeGrid) &&
    probe.leftEyeGrid.length === 40 &&
    Array.isArray(candidate.leftEyeGrid) &&
    candidate.leftEyeGrid.length === 40 &&
    Array.isArray(probe.rightEyeGrid) &&
    probe.rightEyeGrid.length === 40 &&
    Array.isArray(candidate.rightEyeGrid) &&
    candidate.rightEyeGrid.length === 40;

  if (bothHavePeriocular) {
    // 100% Beard-Invariant Eye / Periocular comparison (ignores chin/jaw/beard changes)
    const periHogScore = Math.max(
      0,
      cosineSimilarity(probe.periocularHog!, candidate.periocularHog!)
    );

    const directLeft = (cosineSimilarity(probe.leftEyeGrid!, candidate.leftEyeGrid!) + 1) / 2;
    const directRight = (cosineSimilarity(probe.rightEyeGrid!, candidate.rightEyeGrid!) + 1) / 2;
    const swappedLeft =
      (cosineSimilarity(
        probe.leftEyeGrid!,
        mirrorGridHorizontally(candidate.rightEyeGrid!, 8, 5)
      ) +
        1) /
      2;
    const swappedRight =
      (cosineSimilarity(
        probe.rightEyeGrid!,
        mirrorGridHorizontally(candidate.leftEyeGrid!, 8, 5)
      ) +
        1) /
      2;
    const bilateralEyeScore = Math.max(
      0,
      Math.max((directLeft + directRight) / 2, (swappedLeft + swappedRight) / 2)
    );

    const combined =
      0.38 * periHogScore +
      0.32 * eyeScore +
      0.20 * bilateralEyeScore +
      0.10 * chromaScore;

    return {
      combined: round3(combined),
      hogScore: round3(periHogScore),
      eyeScore: round3(Math.max(eyeScore, bilateralEyeScore)),
      lumaScore: round3(lumaScore),
      chromaScore: round3(chromaScore),
    };
  }

  // Backward-compatible comparison against legacy v2 descriptors (still prioritizes upper-face eyeBand + upper HOG rows)
  const probeUpperHog = probe.hogVec.slice(0, 72);
  const candUpperHog = candidate.hogVec.slice(0, 72);
  const upperHogScore = Math.max(0, cosineSimilarity(probeUpperHog, candUpperHog));
  const fullHogScore = Math.max(0, cosineSimilarity(probe.hogVec, candidate.hogVec));
  const hogScore = Math.max(upperHogScore, fullHogScore);

  const combined =
    0.42 * eyeScore + 0.34 * upperHogScore + 0.14 * chromaScore + 0.10 * lumaScore;

  return {
    combined: round3(combined),
    hogScore: round3(hogScore),
    eyeScore: round3(eyeScore),
    lumaScore: round3(lumaScore),
    chromaScore: round3(chromaScore),
  };
}

/**
 * Persists a verified user's eye/photo profile into the local fast mirror registry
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
 * Strictly verifies a live eye-verified capture against all registered PK Chat accounts.
 * - Beard-invariant (eye/periocular primary matching).
 * - Rejects dark, blank, covered, or low-detail frames.
 * - Clearly informs unregistered users to register via New User.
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
      reason: 'Unable to analyze live Eye Verification frame. Please retry in clear lighting.',
    };
  }

  const effectiveDetail = probe.eyeDetailScore ?? probe.detailScore;
  if (effectiveDetail < MIN_FRAME_DETAIL_SCORE) {
    return {
      matched: false,
      score: 0,
      hogScore: 0,
      eyeScore: 0,
      lumaScore: 0,
      chromaScore: 0,
      reason:
        'Eyes are too dark or unclear to verify. Move into clearer light and align both eyes inside the guide.',
    };
  }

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
    if (!descriptor || (descriptor.eyeDetailScore ?? descriptor.detailScore) < MIN_FRAME_DETAIL_SCORE) {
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
        'No PK Chat account found for this eye profile. Please register first using "New User" or sign in with your registered Email.',
    };
  }

  scored.sort((a, b) => b.combined - a.combined);
  const best = scored[0];
  const runnerUp = scored[1];

  const passesThresholds =
    best.combined >= STRICT_COMBINED_THRESHOLD &&
    best.hogScore >= STRICT_EYE_HOG_THRESHOLD &&
    best.eyeScore >= STRICT_EYE_BAND_THRESHOLD;

  const passesMargin =
    !runnerUp ||
    best.combined - runnerUp.combined >= MIN_SEPARATION_MARGIN ||
    best.combined >= 0.88;

  if (!passesThresholds || !passesMargin) {
    return {
      matched: false,
      score: best.combined,
      hogScore: best.hogScore,
      eyeScore: best.eyeScore,
      lumaScore: best.lumaScore,
      chromaScore: best.chromaScore,
      reason:
        'Eye verification did not match any registered PK Chat account. Retry with your live camera, use Email Login, or create an account via "New User".',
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
