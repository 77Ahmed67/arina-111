import { TEAMS, type DetectionMode, type HsvColor, type PlayerState } from '../shared/types';

export interface LockResult {
  enemyId: string | null;
  enemyName: string | null;
  enemyTeamColor: string | null;
  confidence: number; // 0..1
  headshot: boolean;
  matchedHex: string | null;
}

const sampleCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const proofCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

export function rgbToHsv(r: number, g: number, b: number): HsvColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return {
    h: Math.round(h),
    s: Number(s.toFixed(2)),
    v: Number(v.toFixed(2)),
    hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
  };
}

/**
 * Computes perceptual similarity (0 = exact match, 1 = unrelated).
 * Handles room lighting differences cleanly while keeping hue distinct.
 */
export function hsvMatchScore(pixel: HsvColor, target: HsvColor): number {
  const targetIsNeutral = target.s < 0.2;
  if (targetIsNeutral) {
    // Black, white, or gray shirt matching relies primarily on brightness + low saturation
    const satDiff = Math.abs(pixel.s - target.s);
    const valDiff = Math.abs(pixel.v - target.v);
    if (satDiff > 0.28 || valDiff > 0.22) return 0;
    return Math.max(0, 1 - (satDiff * 1.4 + valDiff * 2.2));
  }

  // Colored shirt / team color matching
  if (pixel.s < 0.2 || pixel.v < 0.14) return 0;
  let dh = Math.abs(pixel.h - target.h);
  if (dh > 180) dh = 360 - dh;
  if (dh > 38) return 0;

  const ds = Math.abs(pixel.s - target.s);
  const dv = Math.abs(pixel.v - target.v);
  const dist = (dh / 38) * 0.65 + Math.min(1, ds / 0.65) * 0.2 + Math.min(1, dv / 0.7) * 0.15;
  return Math.max(0, 1 - dist);
}

/**
 * Samples the average HSV color right inside the center box of the live camera feed.
 */
export function sampleCenterColor(video: HTMLVideoElement): HsvColor | null {
  if (!sampleCanvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const w = 96;
  const h = 96;
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // Center square crop from video
  const srcSize = Math.min(video.videoWidth, video.videoHeight) * 0.24;
  const sx = (video.videoWidth - srcSize) / 2;
  const sy = (video.videoHeight - srcSize) / 2;
  ctx.drawImage(video, sx, sy, srcSize, srcSize, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 16) {
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
    count += 1;
  }
  if (count === 0) return null;
  return rgbToHsv(sumR / count, sumG / count, sumB / count);
}

/**
 * Scans the crosshair region on the live camera feed to detect if an opposing player's
 * shirt color / team color is lined up under the reticle.
 */
export function analyzeCrosshairFrame(
  video: HTMLVideoElement,
  enemies: PlayerState[],
  detectionMode: DetectionMode,
  zoomScale = 1,
): LockResult {
  const empty: LockResult = {
    enemyId: null,
    enemyName: null,
    enemyTeamColor: null,
    confidence: 0,
    headshot: false,
    matchedHex: null,
  };

  if (enemies.length === 0 || !sampleCanvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return empty;
  }

  // In "free" mode (no shirt color requirement), lock softly on the nearest living enemy when player shoots
  if (detectionMode === 'free') {
    const primary = enemies[0];
    return {
      enemyId: primary.id,
      enemyName: primary.name,
      enemyTeamColor: TEAMS[primary.team].color,
      confidence: 1,
      headshot: false,
      matchedHex: primary.shirtColor?.hex ?? TEAMS[primary.team].color,
    };
  }

  const w = 64;
  const h = 64;
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return empty;

  const baseCrop = Math.min(video.videoWidth, video.videoHeight) * 0.28;
  const srcSize = Math.max(40, baseCrop / Math.max(1, zoomScale));
  const sx = (video.videoWidth - srcSize) / 2;
  const sy = (video.videoHeight - srcSize) / 2;
  ctx.drawImage(video, sx, sy, srcSize, srcSize, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);

  let bestEnemy: PlayerState | null = null;
  let bestConfidence = 0;
  let bestHeadshot = false;
  let bestHex = '';

  for (const enemy of enemies) {
    const targetColor = enemy.shirtColor ?? TEAMS[enemy.team].defaultHsv;
    let centerHits = 0;
    let centerTotal = 0;
    let lowerHits = 0;
    let lowerTotal = 0;

    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const idx = (y * w + x) * 4;
        const hsv = rgbToHsv(data[idx], data[idx + 1], data[idx + 2]);
        const score = hsvMatchScore(hsv, targetColor);
        const dx = x - w / 2;
        const dy = y - h / 2;
        const distSq = dx * dx + dy * dy;

        if (distSq <= 16 * 16) {
          centerTotal += 1;
          if (score > 0.35) centerHits += score;
        }
        // If shirt color is concentrated just below the crosshair, crosshair is aimed at the head!
        if (y >= h * 0.56 && Math.abs(dx) <= 18) {
          lowerTotal += 1;
          if (score > 0.35) lowerHits += score;
        }
      }
    }

    const centerRatio = centerTotal > 0 ? centerHits / centerTotal : 0;
    const lowerRatio = lowerTotal > 0 ? lowerHits / lowerTotal : 0;
    const isHead = centerRatio < 0.16 && lowerRatio >= 0.22;
    const conf = Math.max(centerRatio, lowerRatio * 0.9);

    if (conf >= 0.14 && conf > bestConfidence) {
      bestConfidence = Math.min(1, conf * 2.4);
      bestEnemy = enemy;
      bestHeadshot = isHead;
      bestHex = targetColor.hex;
    }
  }

  if (!bestEnemy) return empty;
  return {
    enemyId: bestEnemy.id,
    enemyName: bestEnemy.name,
    enemyTeamColor: TEAMS[bestEnemy.team].color,
    confidence: bestConfidence,
    headshot: bestHeadshot,
    matchedHex: bestHex,
  };
}

/**
 * Captures a tiny JPEG proof thumbnail from the live camera crosshair to send to the hit player.
 */
export function captureProofThumbnail(video: HTMLVideoElement, zoomScale = 1): string | null {
  if (!proofCanvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const size = 160;
  proofCanvas.width = size;
  proofCanvas.height = size;
  const ctx = proofCanvas.getContext('2d');
  if (!ctx) return null;

  const baseCrop = Math.min(video.videoWidth, video.videoHeight) * 0.58;
  const srcSize = Math.max(60, baseCrop / Math.max(1, zoomScale));
  const sx = (video.videoWidth - srcSize) / 2;
  const sy = (video.videoHeight - srcSize) / 2;
  ctx.drawImage(video, sx, sy, srcSize, srcSize, 0, 0, size, size);

  // Draw crisp red crosshair reticle onto proof image
  ctx.strokeStyle = 'rgba(239,68,68,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 14, size / 2);
  ctx.lineTo(size / 2 + 14, size / 2);
  ctx.moveTo(size / 2, size / 2 - 14);
  ctx.lineTo(size / 2, size / 2 + 14);
  ctx.stroke();

  try {
    const url = proofCanvas.toDataURL('image/jpeg', 0.55);
    return url.length <= 45000 ? url : null;
  } catch {
    return null;
  }
}
