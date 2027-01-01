import * as THREE from 'three';
import type { FaceId } from '../rubix/types';

export interface StudTextureSet {
  map: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Compact 64x64 baked 2016 Roblox stud tile (1 texture fetch per pixel, L1-cache friendly).
 */
export function createStudTextures(
  baseHex: string,
  repeatX: number,
  repeatY: number,
): StudTextureSet {
  const size = 64;
  const cx = size * 0.5;
  const cy = size * 0.5;

  const outerR = size * 0.305;
  const innerR = size * 0.268;
  const topBevelR = size * 0.238;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const baseColor = new THREE.Color(baseHex);
  const baseR = Math.round(baseColor.r * 255);
  const baseG = Math.round(baseColor.g * 255);
  const baseB = Math.round(baseColor.b * 255);

  const imgData = ctx.createImageData(size, size);
  const lx = -0.58;
  const ly = -0.81;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);

      let shade = 1.0;
      if (r < topBevelR) {
        shade = 1.05;
      } else if (r < innerR) {
        const ndx = dx / (r + 1e-4);
        const ndy = dy / (r + 1e-4);
        shade = 1.06 + (ndx * lx + ndy * ly) * 0.16;
      } else if (r < outerR) {
        const t = (r - innerR) / (outerR - innerR);
        const ndx = dx / (r + 1e-4);
        const ndy = dy / (r + 1e-4);
        shade = 0.94 + (ndx * lx + ndy * ly) * 0.22 - t * 0.16;
      } else if (r < outerR + size * 0.065) {
        const t = (r - outerR) / (size * 0.065);
        shade = 0.8 + t * 0.2;
      }

      const edgeDist = Math.min(x, size - 1 - x, y, size - 1 - y);
      if (edgeDist < 1) {
        shade *= 0.9;
      }

      const p = (y * size + x) * 4;
      imgData.data[p] = Math.max(0, Math.min(255, Math.round(baseR * shade)));
      imgData.data[p + 1] = Math.max(0, Math.min(255, Math.round(baseG * shade)));
      imgData.data[p + 2] = Math.max(0, Math.min(255, Math.round(baseB * shade)));
      imgData.data[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.minFilter = THREE.LinearMipmapNearestFilter;
  map.anisotropy = 1;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  return {
    map,
    dispose: () => {
      map.dispose();
    },
  };
}

/**
 * Compact 64x64 classic 2016 inlet underside texture for the bottom of the baseplate slab.
 */
export function createInletTexture(
  baseHex: string,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const c = new THREE.Color(baseHex);
  const dark = c.clone().multiplyScalar(0.76).getStyle();
  const mid = c.clone().multiplyScalar(0.88).getStyle();

  ctx.strokeStyle = dark;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.fillStyle = mid;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.anisotropy = 1;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp 256x256 classic Roblox/Rubix face decal texture.
 */
export function createNoobFaceTexture(faceId: FaceId = 'smile'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#111111';
  ctx.strokeStyle = '#111111';

  const eyeY = size * 0.39;
  const eyeOffsetX = size * 0.165;

  if (faceId === 'grin') {
    ctx.beginPath();
    ctx.ellipse(size * 0.5 - eyeOffsetX, eyeY - 4, size * 0.048, size * 0.072, 0, 0, Math.PI * 2);
    ctx.ellipse(size * 0.5 + eyeOffsetX, eyeY - 4, size * 0.048, size * 0.072, 0, 0, Math.PI * 2);
    ctx.fill();

    // Open white teeth grin
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.53, size * 0.21, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = size * 0.036;
    ctx.strokeStyle = '#111111';
    ctx.stroke();
  } else if (faceId === 'chill') {
    // Relaxed eyebrows + ovals
    ctx.lineWidth = size * 0.032;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.25, size * 0.31);
    ctx.lineTo(size * 0.41, size * 0.33);
    ctx.moveTo(size * 0.59, size * 0.33);
    ctx.lineTo(size * 0.75, size * 0.31);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(size * 0.5 - eyeOffsetX, eyeY + 8, size * 0.048, size * 0.056, 0, 0, Math.PI * 2);
    ctx.ellipse(size * 0.5 + eyeOffsetX, eyeY + 8, size * 0.048, size * 0.056, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sideways smirk
    ctx.lineWidth = size * 0.044;
    ctx.beginPath();
    ctx.moveTo(size * 0.34, size * 0.65);
    ctx.quadraticCurveTo(size * 0.52, size * 0.68, size * 0.68, size * 0.57);
    ctx.stroke();
  } else if (faceId === 'determined') {
    // Angled brows
    ctx.lineWidth = size * 0.036;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * 0.24, size * 0.29);
    ctx.lineTo(size * 0.42, size * 0.35);
    ctx.moveTo(size * 0.76, size * 0.29);
    ctx.lineTo(size * 0.58, size * 0.35);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(size * 0.5 - eyeOffsetX, eyeY + 10, size * 0.044, size * 0.06, 0, 0, Math.PI * 2);
    ctx.ellipse(size * 0.5 + eyeOffsetX, eyeY + 10, size * 0.044, size * 0.06, 0, 0, Math.PI * 2);
    ctx.fill();

    // Confident slight grin
    ctx.lineWidth = size * 0.046;
    ctx.beginPath();
    ctx.moveTo(size * 0.33, size * 0.64);
    ctx.quadraticCurveTo(size * 0.5, size * 0.71, size * 0.67, size * 0.62);
    ctx.stroke();
  } else {
    // Classic Smile
    ctx.beginPath();
    ctx.ellipse(size * 0.5 - eyeOffsetX, eyeY, size * 0.048, size * 0.072, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(size * 0.5 + eyeOffsetX, eyeY, size * 0.048, size * 0.072, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = size * 0.052;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.45, size * 0.245, Math.PI * 0.21, Math.PI * 0.79);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 1;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Compact 256x256 classic 2016 Roblox SpawnLocation sunburst decal.
 */
export function createSpawnDecalTexture(): THREE.CanvasTexture {
  const size = 256;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(cx, cy);

  const spikes = 8;
  const drawStar = (outerMajor: number, outerMinor: number, innerR: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const isTip = i % 2 === 0;
      const isMajor = isTip && (i / 2) % 2 === 0;
      const rad = isTip ? (isMajor ? outerMajor : outerMinor) : innerR;
      const x = Math.cos(angle) * rad;
      const y = Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  };

  drawStar(size * 0.44, size * 0.34, size * 0.21, 'rgba(65, 65, 68, 0.35)');
  drawStar(size * 0.415, size * 0.315, size * 0.195, 'rgba(244, 245, 248, 0.92)');

  ctx.strokeStyle = 'rgba(244, 245, 248, 0.92)';
  ctx.lineWidth = size * 0.036;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.21, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.165, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(244, 245, 248, 0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.105, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.anisotropy = 1;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Compact 64x64 bright classic 2016 sun disc with soft warm halo.
 */
export function createSunDiscTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const glow = ctx.createRadialGradient(c, c, 4, c, c, c);
  glow.addColorStop(0.0, 'rgba(255, 255, 245, 1.0)');
  glow.addColorStop(0.28, 'rgba(255, 250, 224, 0.96)');
  glow.addColorStop(0.45, 'rgba(255, 242, 196, 0.42)');
  glow.addColorStop(1.0, 'rgba(255, 238, 185, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 1;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
