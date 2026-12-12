/**
 * Screen-space polish for the campus: a restrained bloom that lets the night lamps, desk
 * screens, rack LEDs and café light bleed, composed through a half-float multisampled buffer
 * so emissive surfaces keep their HDR range until the final tone-map. Without it the forward
 * renderer clamps every highlight to the display range and the glow reads flat.
 *
 * Tone mapping is skipped while rendering into the composer's target, so OutputPass applies
 * the renderer's ACES curve and sRGB transfer exactly once.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** A whisper of glow by day, a warm halo once the lamps come on. */
const BLOOM_DAY = 0;
const BLOOM_NIGHT = 0.28;
/** Above sunlit surfaces by day; low enough after dark for lamps and screens to bleed. */
const THRESHOLD_DAY = 1.2;
const THRESHOLD_NIGHT = 0.7;
/** A slightly wider night halo so festoon bulbs and fireflies read as light, not dots. */
const RADIUS_DAY = 0.45;
const RADIUS_NIGHT = 0.62;
/** Multisampling lives in the composer's target now; two samples is the memory/quality middle. */
const SAMPLES = 2;
/** The composer runs slightly below the canvas ratio so the extra buffers stay modest. */
const MAX_PIXEL_RATIO = 1.5;

export interface PostProcessing {
  setSize(width: number, height: number): void;
  /** Blends the bloom from its day to its night look: 0 = full day, 1 = night. */
  setNight(night: number): void;
  render(): void;
  dispose(): void;
}

export function createPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): PostProcessing {
  const size = renderer.getSize(new THREE.Vector2());
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples: SAMPLES,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(Math.min(renderer.getPixelRatio(), MAX_PIXEL_RATIO));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_DAY, 0.45, THRESHOLD_DAY);
  bloom.enabled = false;
  composer.addPass(bloom);
  const output = new OutputPass();
  composer.addPass(output);

  return {
    setSize(width, height) {
      composer.setSize(width, height);
    },
    setNight(night) {
      bloom.enabled = hdr && night > 0.01;
      bloom.strength = THREE.MathUtils.lerp(BLOOM_DAY, BLOOM_NIGHT, night);
      bloom.threshold = THREE.MathUtils.lerp(THRESHOLD_DAY, THRESHOLD_NIGHT, night);
      bloom.radius = THREE.MathUtils.lerp(RADIUS_DAY, RADIUS_NIGHT, night);
    },
    render() {
      composer.render();
    },
    dispose() {
      bloom.dispose();
      output.dispose();
      composer.dispose();
    },
  };
}
