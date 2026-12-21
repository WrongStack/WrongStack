---
name: threejs-3d
description: "Three.js (r188 minimum) and React Three Fiber: new projects, updates, WebGPURenderer, TSL, glTF, disposal and draw calls. Use when building or debugging a 3D scene, porting GLSL ShaderMaterial to TSL, loading or compressing models, fixing GPU memory leaks or low frame rates, or upgrading three across releases. Not for 2D canvas art (use algorithmic-art) or DOM UI animation (use motion-design)."
version: 1.5.1
required-capabilities: [filesystem.read, filesystem.write]
required-tools: []
optional-capabilities: [verification.run, web.research]
trigger: "Use when a request touches three, @react-three/fiber, drei, .glb or .gltf assets, WGSL or GLSL shaders, or WebGPU rendering in the browser."
metadata:
  routing-group: media
paths: ["*.{glsl,wgsl,vert,frag}"]
---

# Three.js and Browser 3D

## Selection card
- Task: Build, port and optimize interactive Three.js / R3F scenes, shaders and 3D assets.
- Start: Read package.json for three, @types/three, @react-three/fiber and drei; grep for `three/webgpu` vs `three` imports, ShaderMaterial and EffectComposer usage; list the target browsers and devices.
- Finish: the scene renders on the target backend and its fallback, renderer.info numbers are recorded before and after the change, mount/unmount cycles return memory to baseline, and checks below pass.
- Version gate: When selecting or changing technology versions, verify registry or upstream releases with tech-stack. Reject new targets below the documented minimum and updates below either the minimum or the installed version. Verify resolutions or stop.

## Overview

Browser 3D is a GPU budget problem with a resource-ownership problem attached: count draw calls, texture memory and shader compiles, and dispose exactly what you created.

Target checked on npm 2026-12-21: Three.js 0.188.0 (r188). React Three Fiber 9.8.2 and Drei 10.7.9 accept this runtime with React/react-dom 19.3.1 in their peer ranges.
At this check, @types/three 0.187.0 still targets r187. Recheck declarations separately before installing. Until they catch up, verify new and removed APIs against the tagged source as well as running the project typecheck.

## Required runtime check before implementation

Stable `three` 0.188.0 (r188) is the minimum, not a suggestion. Load tech-stack and verify the release on npm. Model memory, templates, old pins and lagging @types/three declarations cannot lower this minimum.

- **New project:** Before scaffolding, check the exact target with the tech-stack helper `check-versions.mjs --new three TARGET`. Pin that version in the manifest or CDN/import map, including add-ons. Reject templates that would install an older runtime.
- **Existing project:** Read the manifest, lockfile, dependency tree and any CDN URLs first. Check `check-versions.mjs --update three PREVIOUS TARGET` using the prior resolved runtime. Never downgrade a newer installation. Treat older versions only as migration inputs: upgrade with authorization before scene work, or stop and report the required migration.
- **Both:** After installation, append every exact resolved version to the same command. Check the lockfile, installed tree and browser `THREE.REVISION` against the target. For CDN-only projects verify the loaded URLs and revision. If verification fails or peers block the target, stop; do not generate code for an older runtime or claim completion.

## Rules

1. Choose the renderer deliberately. WebGPURenderer (`three/webgpu`) falls back to WebGL2, but it does not run GLSL `ShaderMaterial`, `RawShaderMaterial`, `onBeforeCompile` or classic `EffectComposer` passes; port them to TSL node materials and the node `RenderPipeline` (named `PostProcessing` before r183). Never mix the two stacks.
2. Initialize before the first frame: `await renderer.init()`, or drive rendering with `renderer.setAnimationLoop`. Test the fallback path with `forceWebGL: true` on targets without WebGPU.
3. Measure draw calls with `renderer.info.render.calls` on WebGLRenderer and `renderer.info.render.drawCalls` on WebGPURenderer, including its WebGL2 fallback. On WebGPURenderer, `render.calls` counts cumulative render invocations, not draws. Include shadow and post-processing passes in the frame budget.
4. Dispose what you own. Removing an object from the scene frees nothing on the GPU: call `dispose()` on geometries, materials, textures and render targets, and `close()` on ImageBitmaps. R3F disposes JSX-created objects on unmount, but not `<primitive object>` or cached `useGLTF` scenes, which may be shared.
5. Ship GPU-ready assets: KTX2/Basis textures stay compressed in VRAM while PNG and JPEG expand to full RGBA; Meshopt or Draco for geometry. Configure KTX2Loader with a transcoder path and `detectSupport(renderer)`, plus the Draco or Meshopt decoder.
6. Manage color: color textures get `colorSpace = SRGBColorSpace`, data maps (normal, roughness, metalness, AO) keep `NoColorSpace`. GLTFLoader sets these; hand-loaded textures need them explicitly. Pick tone mapping (ACES, AgX, Neutral) and exposure once, deliberately.
7. Keep the frame loop allocation-free and out of React state: mutate refs, reuse scratch vectors, scale motion by delta; use `frameloop="demand"` with `invalidate()` for scenes that are mostly still.
8. Precompile before reveal (`renderer.compileAsync(scene, camera)`) to avoid first-interaction shader stalls; ship a loading state and a non-3D fallback.

## First moves by situation

| Request or symptom | First moves |
|---|---|
| New scene | Decide WebGPU vs WebGL from browser targets and needed features; lit test scene, controls, stats overlay; baseline numbers on the weakest device |
| Port GLSL to WebGPU | Rewrite as a TSL `Fn` on a node material (`colorNode`, `positionNode`); parameters as `uniform()` nodes updated through `.value` |
| Low frame rate | Read `renderer.info`; check shadows, DPR, transparent overdraw, post-processing passes; decide CPU-bound vs GPU-bound in a performance trace |
| Memory grows across navigations | Compare `renderer.info.memory` before and after mount cycles; look for render targets, loader textures, listeners and observers left behind |
| Model slow or huge | `npx @gltf-transform/cli inspect model.glb`; resize textures, KTX2 compress, Meshopt geometry, prune unused nodes |
| Black screen on WebGPU | Missing `init()`, a GLSL material on the node renderer, TSL errors in the console; retry with `forceWebGL` |
| Too dark or washed out after upgrade | Check color spaces and tone mapping, then isolate fill lights, probes and AO using the r188 checks below |
| R3F with WebGPU | Pass an async `gl` factory that constructs and initializes WebGPURenderer, after checking the R3F v9 docs for the supported pattern |
| Upgrade across releases | Read each migration entry up to the target release; check add-on imports and compare fixed-camera screenshots |
| Slow picking | three-mesh-bvh accelerated raycast, layers, simplified collider meshes |

## r187 → r188 migration

- **Lighting:** Compare the same camera and exposure before retuning. `AmbientLight` and `HemisphereLight` now add specular reflections on `MeshStandardMaterial` and `MeshPhysicalMaterial`. Reduce fill intensity if it competes with the environment. Multi-bounce AO weakens occlusion on bright surfaces and metals; adjust screen-space AO or rebake the map, keeping `aoMapIntensity` in `[0, 1]`.
- **Probes:** Deprecated `LightProbe` no longer lights the scene. Set `scene.environment` for global lighting. For baked local irradiance, use a `LightProbeGrid` (`LightProbeGridWebGL` with WebGLRenderer) and check its bounds: even a 1×1×1 grid only lights surfaces inside it.
- **WebGL effects:** Replace removed `GammaCorrectionShader` with a final `OutputPass` in EffectComposer or use `WebGLRenderer.setEffects()` for built-in effects. Apply output conversion once. Replace `TAARenderPass` with `SSAARenderPass` and recheck cost and image quality.
- **Removed add-ons:** Check imports for `SSRPass`, `GTAOPass`, `SAOPass`, `SSAOPass`, `Water2` and `Refractor`. The WebGPU alternatives `SSRNode`, `GTAONode` and `SSAONode` belong in `RenderPipeline`, not EffectComposer. Confirm a renderer switch before porting.
- **Shaders:** Import TSL helpers from `three/tsl` and node materials from `three/webgpu`. Replace `builtinGIContext()` with `builtinIndirectDiffuseContext()` and integrate `SSRNode` via `builtinIndirectSpecularContext()`. In custom GLSL chunks, environment irradiance now feeds `irradiance` instead of `iblIrradiance`; `RE_IndirectSpecular()` lost its `irradiance` parameter.
- **Geometry and transforms:** Check `Float16Array` support before using `Float16BufferAttribute`. Instead of changing the deprecated `Object3D.DEFAULT_MATRIX_AUTO_UPDATE` and `Object3D.DEFAULT_MATRIX_WORLD_AUTO_UPDATE`, disable `matrixAutoUpdate` or `matrixWorldAutoUpdate` only on objects whose matrices you maintain.

## Patterns and pitfalls

- **Transparency sorting** — sorted per object, not per triangle, so overlapping transparent meshes flicker; prefer cutouts (`alphaTest: 0.5` or `alphaHash: true`), `depthWrite: false`, or explicit `renderOrder`.
- **Depth precision** — z-fighting comes from a tiny `near`; keep near as large as the scene allows before reaching for logarithmic depth.
- **Pixel ratio** — fragment cost scales with pixels; cap DPR at 2 (`dpr={[1, 2]}` in R3F) and lower it adaptively under load.
- **Shadows** — each light's map is a full scene render; tighten the shadow camera frustum, keep map sizes modest, and set `shadowMap.autoUpdate = false` with `needsUpdate` for static scenes.
- **Texture memory math** — 4096x4096 RGBA is about 64 MB, about 85 MB with mipmaps; ten of those exhaust a mobile GPU.
- **Instancing** — set `instanceMatrix.needsUpdate = true` after edits and call `computeBoundingSphere()` after moving instances, or culling hides them; BatchedMesh merges different geometries sharing a material.
- **Resize** — update `camera.aspect`, call `updateProjectionMatrix()` and `renderer.setSize(w, h, false)` from a ResizeObserver on the container (R3F does this for you).
- **Context and device loss** — handle `webglcontextlost` (prevent default to allow restore) and WebGPU `device.lost`; mobile Safari drops contexts under memory pressure.
- **Draco vs Meshopt** — Draco yields the smallest geometry but decodes slower in WASM; Meshopt decodes fast, compresses further with gzip or brotli and handles animation data.
- **Shared glTF caches** — `useGLTF` returns cached objects; `scene.clone()` shares geometry and materials, and skinned meshes need `SkeletonUtils.clone`. Never dispose shared resources from one consumer.
- **TSL node churn** — building new nodes every frame triggers recompiles; build the graph once and update uniforms.
- **Canvas accessibility** — the canvas is invisible to assistive tech; mirror essential information and controls in the DOM and stop auto-rotation and camera drift under reduced motion.

## Workflow

1. Pass the required runtime check, then inspect renderer imports, target browsers and the asset pipeline.
2. Build a minimal scene and record baseline draw calls, triangles, memory and frame time on the weakest target.
3. Inspect and optimize assets; wire KTX2, Draco or Meshopt loaders with local decoder paths.
4. Implement with clear ownership: whoever creates a GPU resource disposes it; the frame loop stays allocation-free.
5. Exercise resize, DPR change, background tab, ten mount/unmount cycles, load failure, context loss and the WebGL fallback.
6. Report before and after numbers, the backend tested, and what was not tested on real hardware.

## Proof

- Project checks: run the repo’s typecheck, build and tests. Confirm add-on imports resolve and exercise changed APIs in a browser even if older declarations accept them.
- Assets: `npx @gltf-transform/cli inspect model.glb`, then `npx @gltf-transform/cli optimize in.glb out.glb --texture-compress ktx2 --compress meshopt` (confirm flags with `--help` for the installed version).
- Runtime numbers: log the renderer-specific draw count and `renderer.info.render.triangles` for comparable frames. After ten mount/unmount cycles, compare `renderer.info.memory.geometries` and `renderer.info.memory.textures` against the warmed-up baseline.
- Frame time: Chrome Performance panel with GPU track, or stats-gl / r3f-perf overlays on the target device.
- Visual: `npx playwright screenshot --wait-for-timeout 3000 http://localhost:5173 scene.png`; headless CI often lacks WebGPU and needs software GL flags, so test the WebGL fallback there and WebGPU on real hardware.

## Stop and ask

- Switching between WebGL and WebGPU renderers, or between vanilla three and R3F.
- An upgrade that crosses many r-releases or changes peer React versions.
- Model, texture or HDRI licensing is unclear.
- No target device or frame budget is defined for a performance claim.

## Before returning

- [ ] Declared and resolved runtimes match the verified target, at least r188, with no downgrade
- [ ] Runtime and declaration versions checked separately; any type gaps documented and R3F/Drei peer ranges verified
- [ ] Renderer stack consistent: no GLSL materials or EffectComposer on WebGPURenderer
- [ ] Draw calls, triangles and memory recorded before and after the change
- [ ] Ten mount/unmount cycles return renderer.info.memory to baseline; shared caches untouched
- [ ] Texture color spaces and tone mapping set deliberately
- [ ] Frame loop free of allocations and React state updates
- [ ] DPR capped; loading, error and non-3D fallbacks present; reduced motion respected

## Sources

[WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html),
[R3F performance pitfalls](https://r3f.docs.pmnd.rs/advanced/pitfalls),
[r188 release](https://github.com/mrdoob/three.js/releases/tag/r188),
[three.js migration guide: 187 → 188](https://github.com/mrdoob/three.js/wiki/Migration-Guide#187--188),
[glTF Transform](https://gltf-transform.dev/).

## Skills in scope

- react-modern — React 19 Suspense boundaries, ref lifecycle cleanup and state outside the canvas.
- motion-design — DOM overlay transitions and scroll progress coordinated with camera states.
- web-performance — glTF/KTX2 payload sizing, shader compile stalls and frame pacing.
- accessibility — reduced-motion camera behavior and DOM equivalents for 3D interactions.
- algorithmic-art — seeded 2D generative pieces that do not need a 3D scene graph.
