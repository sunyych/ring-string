# Ring String Art Studio

A browser-native, end-to-end web application for designing continuous circular String Art from any photograph, generating modular 3D-printable circular frames (with automatic printer-bed segmentation and validated STL export), and guiding physical thread winding step by step.

## Features

- **Image Upload & Editor**: Supports JPG, PNG, WebP, and HEIC via drag-and-drop, file picker, or clipboard paste; real-time circular crop, pan, zoom, rotation, flip, brightness, contrast, sharpness, gamma, B&W threshold, invert, background whitening, and radial/chroma background removal.
- **Unified Nail Coordinate System**: Exact 12-o'clock clockwise indexing (`theta = 2π·i/N`, `x = R·sin(theta)`, `y = -R·cos(theta)`) shared across image cropping, string art solver, 2D preview, Three.js 3D frame, STL export, SVG layout, PDF guide, and Build Mode.
- **Background Web Worker String Art Solver**: Greedy residual optimization using precomputed Bresenham/anti-aliased line pixel paths and Typed Arrays. Supports Pause, Resume, Cancel, Regenerate, Continue Adding Lines, and interactive Line Count Slider.
- **3D Frame Designer & Automatic Bed Segmentation**:
  - **Type A — Nail Insert Frame**: Customizable nail diameter, hole diameter, depth, clearance, blind/through holes, engraved global nail numbers, and calibration tolerance test piece.
  - **Type B — Integrated Printed Posts**: Customizable post diameter, height, flared top head for thread retention, root fillet, post profile, and post strength test piece.
  - **Automatic Arc Segmentation**: Splits large rings into arc modules whose full 2D oriented bounding boxes (including joints, base, posts, and connectors) fit within the configured build plate minus safety margins (default 220×220 mm, 5 mm margin -> 210×210 mm usable).
  - **Modular Joints & Reinforcement**: Plain glue joint, Dovetail joint (with configurable FDM clearance, default 0.2 mm), and Separate Reinforcement Connector clips, plus optional backing/mounting screw holes and tension deformation warnings.
- **Validated STL & Complete Project ZIP Export**: Watertight Manifold WASM (`manifold-3d`) solid modeling, mesh validation (watertight, manifold, outward normals, non-degenerate triangles, positive volume, build-plate bounds, mm units), individual segments, full ring, connectors, test pieces, PDF Assembly Guide, SVG Nail Layout, CSV sequence, and Project JSON.
- **Guided Build Mode**: Fullscreen tablet/mobile/desktop winding guide with current/target nail highlighting, segment & clock position readout, keyboard shortcuts (`Space`, `Right`, `Left`, `F`), Web Speech Synthesis voice readout, thread length tracking, spool switch notes, and automatic IndexedDB persistence.

## Running Locally

```bash
pnpm install
pnpm dev
```

Run tests:

```bash
pnpm test
```

Build for production:

```bash
pnpm build
```
