# Development Plan — Ring String Art Studio

## Phase 1 — Core String Art Engine & Project Foundation
- Set up React + TypeScript + Vite + Tailwind CSS + Vitest.
- Implement unified unit system (`mm`, `cm`, `in`, explicit Radius vs. Diameter) and Unified Nail Coordinate System (`12 o'clock`, clockwise, 1-indexed).
- Implement parameter validation and unified Project Schema with smart staleness tracking.
- Implement Image Upload (JPG, PNG, WebP, HEIC, drag-and-drop, file picker, clipboard paste) and real-time Circular Image Editor.
- Implement Web Worker Greedy String Art Solver with precomputed line paths, Typed Arrays, Pause/Resume/Cancel/Continue, Line Count Slider, and exact sequence-based comparison previews.

## Phase 2 — 3D Printable Frame & STL Engine
- Implement Automatic 3D Printer Bed Segmentation (default 220×220 mm bed, 5 mm safety margin -> 210×210 mm usable) with OBB rotation optimization, non-splitting nail constraints, and global nail numbering (`Segment A — Nails 001–030`).
- Implement Manifold WASM (`manifold-3d`) solid modeling for:
  - Type A: Nail Insert Frame (blind/through holes, configurable clearance, engraved nail numbers, tolerance test piece).
  - Type B: Integrated Printed Posts (FDM-friendly flared retaining head, root fillet, post profile, strength test piece).
  - Modular joints: Plain glue joint, Dovetail joint (configurable FDM gap, default 0.2 mm), Separate Reinforcement Connector clips, and optional mounting/reinforcement holes.
- Implement Binary STL exporter and mesh integrity validator (watertight, manifold, normals, non-degenerate, volume > 0, bed bounds).
- Build Three.js 3D Frame Designer with Top/Bottom/Side/Perspective/Exploded/Assembled/Individual Segment views, build plate visualization, nail numbers, dimension overlays, and segment inspector.

## Phase 3 — Guided Build Mode & Persistence
- Implement IndexedDB persistence (`idb`) for projects, generated sequences, build progress, and spool switch records.
- Build fullscreen-capable Guided Build Mode with green/orange/blue visual highlighting, clock position, segment badge, keyboard shortcuts (`Space`, `ArrowRight`, `ArrowLeft`, `F`), Web Speech Synthesis voice prompts, and real-time thread usage metrics.

## Phase 4 — Export Center, Project Gallery & Acceptance Verification
- Implement CSV & TXT sequence exports, SVG Nail Layout, printable multi-page PDF Assembly Guide (`jsPDF`), and one-click Complete Project ZIP (`JSZip`).
- Build My Projects gallery with thumbnail, progress, status badges, duplicate/rename/delete/import/export.
- Execute full Vitest suite including the 14-inch radius (711.2 mm diameter, 240 nails, 3,000 lines, 220×220 mm bed, Type A & Type B) end-to-end acceptance tests.
