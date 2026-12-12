/**
 * Procedural textures drawn on 2D canvases: grass, paving, wood, a code editor for monitors,
 * and text signs. Nothing is fetched — the desktop CSP refuses remote and blob assets, and the
 * campus has to work offline.
 */

import * as THREE from 'three';
import type { WorkstationDisplay } from '../campus-workstation';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('2D canvas unavailable');
  return [element, context];
}

/** Deterministic noise so the lawn looks the same on every visit. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 10_000) / 10_000;
  };
}

function finish(texture: THREE.CanvasTexture, repeat?: number): THREE.CanvasTexture {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat, repeat);
  }
  texture.needsUpdate = true;
  return texture;
}

export function shadeTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(64, 64);
  const shade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  shade.addColorStop(0, 'rgba(5,15,28,0.54)');
  shade.addColorStop(0.55, 'rgba(5,15,28,0.23)');
  shade.addColorStop(1, 'rgba(5,15,28,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 64, 64);
  return finish(new THREE.CanvasTexture(element));
}

export function grassTexture(repeat: number): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 256);
  const rand = seeded(7);
  ctx.fillStyle = '#579261';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i += 1) {
    const shade = 70 + Math.floor(rand() * 60);
    ctx.fillStyle = `rgba(${shade - 14}, ${shade + 42}, ${shade - 8}, ${0.15 + rand() * 0.16})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 2 + rand() * 4);
  }
  for (let i = 0; i < 26; i += 1) {
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(63, 72, 44, ${0.025 + rand() * 0.035})`
        : `rgba(127, 125, 86, ${0.025 + rand() * 0.035})`;
    ctx.beginPath();
    ctx.arc(rand() * 256, rand() * 256, 10 + rand() * 30, 0, Math.PI * 2);
    ctx.fill();
  }
  return finish(new THREE.CanvasTexture(element), repeat);
}

export function pavingTexture(repeat: number): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 256);
  const rand = seeded(11);
  ctx.fillStyle = '#b9b2a6';
  ctx.fillRect(0, 0, 256, 256);
  const size = 64;
  for (let y = 0; y < 256; y += size / 2) {
    const offset = (y / (size / 2)) % 2 === 0 ? 0 : size / 2;
    for (let x = -size; x < 256; x += size) {
      const tone = 168 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgb(${tone}, ${tone - 6}, ${tone - 16})`;
      ctx.fillRect(x + offset + 1, y + 1, size - 2, size / 2 - 2);
    }
  }
  for (let i = 0; i < 1600; i += 1) {
    ctx.fillStyle = `rgba(60, 55, 50, ${rand() * 0.12})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1, 1);
  }
  return finish(new THREE.CanvasTexture(element), repeat);
}

/**
 * A tileable ripple normal map for the pond and fountain. Each wave uses whole-number
 * frequencies over the canvas, so the texture repeats without a seam; slopes are encoded as a
 * tangent-space normal and left linear, unlike the colour maps.
 */
export function waterNormalTexture(repeat: number): THREE.CanvasTexture {
  const size = 128;
  const [element, ctx] = canvas(size, size);
  const image = ctx.createImageData(size, size);
  const waves = [
    { kx: 2, ky: 1, amp: 0.55, phase: 0 },
    { kx: -1, ky: 3, amp: 0.4, phase: 1.7 },
    { kx: 3, ky: -2, amp: 0.3, phase: 4.1 },
    { kx: -4, ky: -1, amp: 0.22, phase: 2.6 },
  ];
  const tau = Math.PI * 2;
  const slope = 0.055;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let gx = 0;
      let gy = 0;
      for (const wave of waves) {
        const angle = tau * (wave.kx * (x / size) + wave.ky * (y / size)) + wave.phase;
        const cosine = Math.cos(angle) * wave.amp * tau;
        gx += cosine * wave.kx;
        gy += cosine * wave.ky;
      }
      const nx = -gx * slope;
      const ny = -gy * slope;
      const length = Math.hypot(nx, ny, 1);
      const offset = (y * size + x) * 4;
      image.data[offset] = Math.round(((nx / length) * 0.5 + 0.5) * 255);
      image.data[offset + 1] = Math.round(((ny / length) * 0.5 + 0.5) * 255);
      image.data[offset + 2] = Math.round(((1 / length) * 0.5 + 0.5) * 255);
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(element);
  // Normal maps hold directions, not colour: keep them in linear space.
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function woodTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(128, 128);
  const rand = seeded(23);
  ctx.fillStyle = '#9a6b43';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    ctx.fillStyle = `rgba(70, 40, 20, ${0.05 + rand() * 0.18})`;
    ctx.fillRect(0, y + Math.sin(y * 0.3) * 1.5, 128, 1);
  }
  return finish(new THREE.CanvasTexture(element), 1);
}

export function carpetTexture(hue: number): THREE.CanvasTexture {
  const [element, ctx] = canvas(128, 128);
  const rand = seeded(31 + hue);
  ctx.fillStyle = `hsl(${hue}, 14%, 34%)`;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = `hsla(${hue}, 18%, ${24 + rand() * 22}%, 0.5)`;
    ctx.fillRect(rand() * 128, rand() * 128, 1, 1);
  }
  return finish(new THREE.CanvasTexture(element), 3);
}

/** Small variations between masonry courses keep the exterior legible up close. */
export function masonryTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 256);
  const rand = seeded(29);
  ctx.fillStyle = '#b7ac9a';
  ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row += 1) {
    for (let x = -64; x < 256; x += 64) {
      const tone = 153 + Math.floor(rand() * 20);
      ctx.fillStyle = `rgb(${tone + 19}, ${tone + 4}, ${tone - 11})`;
      ctx.fillRect(x + (row % 2) * 32 + 1, row * 32 + 1, 62, 30);
    }
  }
  for (let i = 0; i < 3400; i += 1) {
    ctx.fillStyle = `rgba(65, 53, 42, ${rand() * 0.13})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1, 1);
  }
  return finish(new THREE.CanvasTexture(element), 3);
}

/** Small, offline representations of the windows on a workstation. */
export function workstationTexture(display: WorkstationDisplay): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 160);
  const rand = seeded(97);
  ctx.fillStyle = display === 'reading' ? '#d5d9d5' : '#171d22';
  ctx.fillRect(0, 0, 256, 160);

  ctx.fillStyle = display === 'reading' ? '#a4ada8' : '#35404a';
  ctx.fillRect(0, 0, 256, 18);
  ctx.fillStyle = display === 'reading' ? '#657573' : '#84939d';
  for (const x of [10, 21, 32]) ctx.fillRect(x, 7, 5, 5);

  if (display === 'editing' || display === 'reading') {
    ctx.fillStyle = display === 'reading' ? '#b9c3bd' : '#222a32';
    ctx.fillRect(0, 18, 45, 142);
    ctx.fillStyle = display === 'reading' ? '#8a9995' : '#576975';
    for (let y = 31; y < 150; y += 14) ctx.fillRect(9, y, 10 + rand() * 22, 3);
    if (display === 'reading') {
      ctx.fillStyle = '#5c6e6c';
      ctx.fillRect(60, 33, 99, 7);
      for (let y = 53; y < 150; y += 10) ctx.fillRect(60, y, 65 + rand() * 110, 3);
    } else {
      const colors = ['#96bacd', '#a7bc93', '#c19eaa', '#d1b198', '#9dacae'] as const;
      ctx.fillStyle = '#33444e';
      ctx.fillRect(45, 92, 211, 10);
      for (let y = 30; y < 150; y += 10) {
        let x = 57 + Math.floor(rand() * 4) * 10;
        for (let token = 0; token < 5 && x < 218; token += 1) {
          const width = 9 + Math.floor(rand() * 25);
          ctx.fillStyle = colors[token] ?? colors[0];
          ctx.fillRect(x, y, width, 4);
          x += width + 6;
        }
      }
    }
  } else if (display === 'terminal') {
    ctx.fillStyle = '#89ab92';
    for (let y = 32; y < 124; y += 11) {
      ctx.fillRect(14, y, 6, 4);
      ctx.fillRect(28, y, 42 + rand() * 157, 3);
    }
    ctx.fillRect(14, 131, 7, 8);
  } else {
    // A compact message panel, with the warning treatment confined to the window.
    ctx.fillStyle = '#283139';
    ctx.fillRect(32, 46, 192, 68);
    ctx.fillStyle = display === 'warning' ? '#c29a6d' : '#81939e';
    ctx.fillRect(44, 58, 68, 6);
    ctx.fillStyle = '#7d8b8e';
    ctx.fillRect(44, 77, 146, 3);
    ctx.fillRect(44, 87, 107, 3);
    if (display === 'warning') {
      ctx.fillStyle = '#c29a6d';
      ctx.fillRect(32, 46, 3, 68);
    }
  }
  return finish(new THREE.CanvasTexture(element));
}

/** A team whiteboard: a sprint grid with sticky notes and marker scribbles. */
export function whiteboardTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(512, 192);
  const rand = seeded(71);
  ctx.fillStyle = '#f7f7f4';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#9aa4b2';
  ctx.lineWidth = 2;
  for (const x of [128, 256, 384]) {
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x, 180);
    ctx.stroke();
  }
  const notes = ['#ffe066', '#ffa8a8', '#a5d8ff', '#b2f2bb', '#ffd8a8'];
  for (let column = 0; column < 4; column += 1) {
    ctx.fillStyle = '#495057';
    ctx.fillRect(column * 128 + 18, 16, 50 + rand() * 30, 6);
    const count = 2 + Math.floor(rand() * 3);
    for (let n = 0; n < count; n += 1) {
      const x = column * 128 + 12 + (n % 2) * 56 + rand() * 6;
      const y = 34 + Math.floor(n / 2) * 52 + rand() * 6;
      ctx.fillStyle = notes[Math.floor(rand() * notes.length)] ?? '#ffe066';
      ctx.fillRect(x, y, 48, 44);
      ctx.fillStyle = 'rgba(40, 40, 40, 0.55)';
      for (let line = 0; line < 3; line += 1)
        ctx.fillRect(x + 6, y + 10 + line * 10, 20 + rand() * 18, 2);
    }
  }
  ctx.strokeStyle = '#1c7ed6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(300, 160);
  ctx.bezierCurveTo(330, 120, 360, 175, 400, 140);
  ctx.stroke();
  return finish(new THREE.CanvasTexture(element));
}

/** Blinking rack LEDs: a column of small lights on a dark faceplate. */
export function rackFaceTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(64, 256);
  const rand = seeded(53);
  ctx.fillStyle = '#15181d';
  ctx.fillRect(0, 0, 64, 256);
  for (let y = 4; y < 256; y += 16) {
    ctx.fillStyle = '#23272e';
    ctx.fillRect(4, y, 56, 12);
    for (let x = 8; x < 56; x += 7) {
      const on = rand() > 0.35;
      ctx.fillStyle = on ? (rand() > 0.8 ? '#ffb347' : '#3dff8f') : '#1f3a2a';
      ctx.fillRect(x, y + 4, 3, 3);
    }
  }
  return finish(new THREE.CanvasTexture(element));
}

export interface SignTexture {
  texture: THREE.CanvasTexture;
  aspect: number;
  draw(title: string, subtitle?: string, accent?: string): void;
}

/** A sign board whose text can be redrawn in place (unread counts, office names). */
export function signTexture(width = 512, height = 128): SignTexture {
  const [element, ctx] = canvas(width, height);
  const texture = finish(new THREE.CanvasTexture(element));
  const draw = (title: string, subtitle?: string, accent = '#e5484d') => {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#1b1f24';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 12, height);
    ctx.fillStyle = '#f5f5f4';
    ctx.font = `600 ${Math.round(height * 0.34)}px "IBM Plex Sans", "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(clip(ctx, title, width - 44), 30, subtitle ? height * 0.36 : height / 2);
    if (subtitle) {
      ctx.fillStyle = '#a8a29e';
      ctx.font = `400 ${Math.round(height * 0.2)}px "IBM Plex Mono", Consolas, monospace`;
      ctx.fillText(clip(ctx, subtitle, width - 44), 30, height * 0.72);
    }
    texture.needsUpdate = true;
  };
  return { texture, aspect: width / height, draw };
}

function clip(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}
