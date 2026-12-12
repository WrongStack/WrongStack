/**
 * Sky, sun and night. The sun follows the viewer's local clock by default (or stays fixed at
 * noon / midnight); at night the street lamps, desk lamps and stars come on.
 */

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export type CampusTimeMode = 'auto' | 'day' | 'dusk' | 'night';

/** Sun elevation in degrees for a fractional local hour: −70 at midnight, +70 at noon. */
export function sunElevation(hour: number): number {
  return Math.sin(((hour - 6) / 12) * Math.PI) * 70;
}

/** How dark it is, 0 (full day) … 1 (night), from the sun's elevation. */
export function nightFactor(elevation: number): number {
  return THREE.MathUtils.clamp((4 - elevation) / 12, 0, 1);
}

export function modeHour(mode: CampusTimeMode, date: Date): number {
  if (mode === 'day') return 13.5;
  // The sun sits on the horizon: warm light, long shadows and the lamps just coming on.
  if (mode === 'dusk') return 18;
  if (mode === 'night') return 0.5;
  return date.getHours() + date.getMinutes() / 60;
}

export interface SkyRig {
  sky: Sky;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  stars: THREE.Points;
  /** Applies a time of day; returns the night factor for lamps and windows. */
  apply(hour: number): number;
}

export function createSkyRig(scene: THREE.Scene, halfExtent: number): SkyRig {
  const sky = new Sky();
  sky.scale.setScalar(4500);
  const uniforms = sky.material.uniforms;
  (uniforms.turbidity as THREE.IUniform<number>).value = 6;
  (uniforms.rayleigh as THREE.IUniform<number>).value = 1.6;
  (uniforms.mieCoefficient as THREE.IUniform<number>).value = 0.005;
  (uniforms.mieDirectionalG as THREE.IUniform<number>).value = 0.82;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight('#dfefff', '#676059', 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff3e0', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  const cam = sun.shadow.camera;
  cam.left = -halfExtent;
  cam.right = halfExtent;
  cam.top = halfExtent;
  cam.bottom = -halfExtent;
  cam.near = 1;
  cam.far = 400;
  scene.add(sun);
  scene.add(sun.target);

  const starCount = 900;
  const positions = new Float32Array(starCount * 3);
  let seed = 9;
  const rand = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  for (let i = 0; i < starCount; i += 1) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(rand() * 0.95);
    positions[i * 3] = Math.sin(phi) * Math.cos(theta) * 1500;
    positions[i * 3 + 1] = Math.cos(phi) * 1500;
    positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * 1500;
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)),
    new THREE.PointsMaterial({
      color: '#ffffff',
      size: 2.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  stars.frustumCulled = false;
  scene.add(stars);

  // The moon rises opposite the sun, with a cool halo the bloom pass can bloom.
  const moon = new THREE.Group();
  const moonDiscMaterial = new THREE.MeshBasicMaterial({
    color: '#f2eee0',
    transparent: true,
    opacity: 0,
    fog: false,
  });
  const moonDisc = new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), moonDiscMaterial);
  const moonHaloMaterial = new THREE.MeshBasicMaterial({
    color: '#9fb8e8',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const moonHalo = new THREE.Mesh(new THREE.SphereGeometry(54, 24, 16), moonHaloMaterial);
  moon.add(moonDisc, moonHalo);
  scene.add(moon);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  const apply = (hour: number) => {
    const elevation = sunElevation(hour);
    const azimuth = ((hour - 6) / 12) * 180 - 90;
    sunDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - Math.max(elevation, -8)),
      THREE.MathUtils.degToRad(azimuth),
    );
    (uniforms.sunPosition as THREE.IUniform<THREE.Vector3>).value.copy(sunDir);
    const night = nightFactor(elevation);
    // Keep the shadow-casting light above the horizon; at night it is the moon.
    const lightDir = sunDir.clone();
    // Keep a low western key through sunset, then cross to moonlight at twilight.
    lightDir.y = Math.max(0.32, lightDir.y);
    lightDir
      .lerp(moonDir.set(-sunDir.x, 0.85, -sunDir.z), THREE.MathUtils.smoothstep(night, 0.4, 1))
      .normalize();
    sun.position.copy(lightDir).multiplyScalar(160);
    sun.color
      .set('#ff9f60')
      .lerp(new THREE.Color('#fff1db'), THREE.MathUtils.smoothstep(elevation, 0, 22))
      .lerp(new THREE.Color('#91baff'), THREE.MathUtils.smoothstep(night, 0.4, 1));
    sun.intensity = THREE.MathUtils.lerp(3.45, 0.88, night);
    hemi.intensity = THREE.MathUtils.lerp(1.28, 0.74, night);
    hemi.color.set('#dfefff').lerp(new THREE.Color('#7f9bec'), night);
    hemi.groundColor.set('#756354').lerp(new THREE.Color('#414787'), night);
    (stars.material as THREE.PointsMaterial).opacity = Math.max(0, night - 0.3) * 1.2;
    // The moon sits opposite the sun, high enough to clear the skyline once it is dark.
    moonDir.set(-sunDir.x, Math.max(0.3, -sunDir.y), -sunDir.z).normalize();
    moon.position.copy(moonDir).multiplyScalar(1250);
    const moonGlow = Math.max(0, night - 0.22) * 1.3;
    moonDiscMaterial.opacity = Math.min(1, moonGlow);
    moonHaloMaterial.opacity = Math.min(0.14, moonGlow * 0.16);
    moon.visible = moonGlow > 0.01;
    return night;
  };

  return { sky, sun, hemi, stars, apply };
}
