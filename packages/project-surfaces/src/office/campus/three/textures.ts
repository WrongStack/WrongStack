/**
 * Procedural textures drawn on 2D canvases: grass, paving, wood, a code editor for monitors,
 * and text signs. Nothing is fetched — the desktop CSP refuses remote and blob assets, and the
 * campus has to work offline.
 */

import * as THREE from 'three';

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

export function grassTexture(repeat: number): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 256);
  const rand = seeded(7);
  ctx.fillStyle = '#5f7f45';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i += 1) {
    const shade = 70 + Math.floor(rand() * 60);
    ctx.fillStyle = `rgba(${shade - 12}, ${shade + 34}, ${Math.floor(shade / 2.2)}, ${0.22 + rand() * 0.3})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 2 + rand() * 4);
  }
  for (let i = 0; i < 26; i += 1) {
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(40, 62, 25, ${0.06 + rand() * 0.08})`
        : `rgba(128, 132, 70, ${0.05 + rand() * 0.06})`;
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

/** A dark editor full of plausible code lines; monitors tint it by status. */
export function codeScreenTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(256, 160);
  const rand = seeded(97);
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#161b22';
  ctx.fillRect(0, 0, 34, 160);
  const colors = ['#ff7b72', '#79c0ff', '#d2a8ff', '#a5d6ff', '#7ee787', '#e6edf3', '#ffa657'];
  for (let line = 0; line < 15; line += 1) {
    const y = 8 + line * 10;
    ctx.fillStyle = '#484f58';
    ctx.fillRect(8, y, 16, 4);
    let x = 42 + Math.floor(rand() * 4) * 10;
    const tokens = 2 + Math.floor(rand() * 5);
    for (let t = 0; t < tokens && x < 240; t += 1) {
      const width = 8 + Math.floor(rand() * 34);
      ctx.fillStyle = colors[Math.floor(rand() * colors.length)] ?? '#e6edf3';
      ctx.fillRect(x, y, width, 4);
      x += width + 6;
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
