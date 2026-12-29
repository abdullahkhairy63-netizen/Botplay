# MONSTER WORLD — 3D client prototype

## Current implementation
The first 3D scene is an additive client prototype in `client/scene3d.js`, loaded from the existing Mini App. The feature tab is registered in `client/features.js`; the existing 2D game screens remain available.

The scene currently builds its geometry procedurally with Babylon.js: floating rock island, sand shoreline, grass top, water plane, palm trees, stones, a nest, and a stylized starter dragon. The dragon has simple idle bobbing and wing motion. ArcRotateCamera supports touch orbit and pinch/wheel zoom.

## Runtime and constraints
- Babylon.js is loaded lazily from the official CDN only when the 3D tab is opened.
- No game API or database schema changes are required for this prototype.
- No production assets (GLB), offline engine bundle, persistent asset cache, or island interaction is included yet.
- If the CDN is unavailable, the tab displays a readable error instead of affecting other game tabs.
- The scene is disposed when leaving the 3D tab to release GPU resources.

## Verification still required
1. Browser syntax and scene smoke tests in CI.
2. Telegram Android WebView rendering, touch camera, orientation and resize.
3. Performance/memory testing on low-end Android hardware.
4. Replace procedural meshes with optimized GLB models and progressive caching.
5. Add island interaction/editor after the visual foundation is stable.

Do not merge to `main`, alter production D1, or deploy production as part of this prototype.
