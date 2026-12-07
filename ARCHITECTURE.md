# Architecture — Ring String Art Studio

## 1. Design Principles

1. **Single Source of Truth for Geometry (`src/core/nails.ts`)**:
   All modules consume the exact same nail coordinate generator and unit conversion utilities (all internal geometry in millimeters):
   - `theta = 2 * Math.PI * i / N` (where `i = 0..N-1`, display label `i + 1`)
   - `x = R * Math.sin(theta)`
   - `y = -R * Math.cos(theta)`
   - `12 o'clock` is Nail 1 (`i = 0`, `x = 0`, `y = -R`), advancing clockwise.
2. **Pure Browser Execution**:
   Image processing, greedy line optimization (Web Worker), solid CAD modeling (Manifold WASM), 3D visualization (Three.js), PDF/SVG/CSV/ZIP generation, and persistence (IndexedDB) all run locally in the browser with no backend required.
3. **Strict Decoupling & Invalidation Rules**:
   - Modifying `nailCount`, nail positions, image processing, or generation settings marks any existing `stringSequence` as stale (requiring regeneration or branching), while modifying printer bed size, joint type, or connector parameters triggers re-segmentation of the 3D frame without invalidating the generated `stringSequence`.

## 2. Directory Structure

```text
src/
├── core/
│   ├── types.ts            # Unified Project Schema, FrameConfig, Segment, Validation types
│   ├── units.ts            # mm / cm / in conversions, radius <-> diameter helpers
│   ├── nails.ts            # Unified Nail Coordinate System, spacing, clock position, warnings
│   ├── thread.ts           # Physical thread length formula L = 2R*sin(π*d/N), wrap & waste allowance
│   ├── validation.ts       # Parameter validation & explicit error reporting
│   └── project.ts          # Project factory, invalidation logic, JSON backup/restore
├── engine/
│   ├── imageProcessor.ts   # Canvas-based circular crop, transforms, tone/edge/bg filters -> target matrix
│   ├── stringSolver.ts     # Core greedy residual optimizer, precomputed paths, scoring
│   ├── stringWorker.ts     # Web Worker host supporting start/pause/resume/cancel/continue
│   └── stringRenderer.ts   # Exact sequence-based 2D Canvas renderer & comparison/residual views
├── cad/
│   ├── manifoldClient.ts   # Lazy singleton Manifold WASM loader (browser + Node/Vitest)
│   ├── segmentation.ts     # Automatic arc segmentation, OBB rotation optimization, bed fit check
│   ├── frameBuilder.ts     # Solid CAD builders: Type A, Type B, Plain/Dovetail joints, Connectors, Tests
│   ├── stlExporter.ts      # Binary STL serialization + mesh integrity validator
│   └── threePreview.ts     # Three.js scene utilities (meshes, exploded view, bed plate, nail labels)
├── export/
│   ├── csvExport.ts        # Step-by-step CSV & plain-text sequence generators
│   ├── svgExport.ts        # Vector nail layout & segment boundary SVG
│   ├── pdfGuide.ts         # Printable multi-page PDF Assembly Guide (jsPDF)
│   └── zipBundle.ts        # Complete Project ZIP packager (JSZip)
├── storage/
│   └── projectDb.ts        # IndexedDB repository via idb + project status & build progress
├── components/
│   ├── layout/             # Top navigation, responsive 3-column workspace shell
│   ├── projects/           # New Project wizard & My Projects gallery
│   ├── image-editor/       # Upload dropzone + real-time circular image editor
│   ├── generator/          # String Art controls, live worker progress, comparison preview & slider
│   ├── frame-designer/     # Ring size, Type A/B params, bed settings, Three.js 3D viewport & inspector
│   ├── build-mode/         # Fullscreen guided winding UI, voice synthesis, keyboard shortcuts, spool log
│   └── export-center/      # Individual STL downloads, validation report, complete ZIP bundle
└── __tests__/              # Automated Vitest suite (geometry, solver, CAD/STL, DB/workflow, acceptance)
```

## 3. Core Data Flow

1. **Image Pipeline**: Source Image -> HEIC/Raster Decode -> Transform (Zoom/Pan/Rotate/Flip) -> Filters (Brightness/Contrast/Gamma/Sharpness/Threshold/Invert/Background Whitening/Removal) -> Circular Mask -> Grayscale Target Darkness Matrix (`Float32Array`).
2. **String Art Pipeline**: Target Matrix + Unified Nail Coordinates -> Precomputed Line Pixel Indices (`Int32Array`) -> Greedy Residual Solver in Web Worker -> Continuous Nail Index Sequence `[1, ...]` -> Sequence Renderer & Thread Length Calculator.
3. **3D Frame & STL Pipeline**: Physical Ring Parameters + Unified Nail Coordinates + Bed Settings -> Arc Segmentation (`Segment A..K`) with OBB Bed-Fit Optimization -> Manifold WASM Solid CSG (Ring Arc + Engraved Labels + Type A Holes / Type B Flared Posts + Dovetail/Plain Joints + Mounting Holes) -> Mesh Validator -> Binary STL + Three.js Geometry.
4. **Build & Export Pipeline**: Locked Sequence Prefix + Segments + Thread Specs -> Build Mode (IndexedDB auto-save) + Export Center (STL, SVG, CSV, PDF, Project JSON, Complete ZIP).
