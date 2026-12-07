# Ring String Art Studio

Turn any portrait or photo into a **continuous circular String Art artwork**, automatically generate **modular 3D-printable circular frame STL files** sized to your printer bed, and wind the physical thread step by step with an interactive guide.

---

## 🌐 Try Online Now — No Setup Required

You do **not** need to install or deploy anything yourself. Open the live web app directly in any desktop, tablet, or mobile browser:

### 👉 **[Launch Ring String Art Studio (GitHub Pages)](https://sunyych.github.io/ring-string/)**

> **100% Client-Side & Private**: Image processing, Web Worker string optimization, Manifold WASM 3D CAD modeling, Three.js preview, PDF/ZIP export, and IndexedDB project saving all run locally inside your browser. Your photos never leave your device.

---

## ✨ Generated Result Showcase

Real portrait String Art output generated with **Ring String Art Studio** (240 nails, continuous single-thread greedy optimization):

<p align="center">
  <img src="docs/images/example-portrait-result.jpg" alt="Finished Ring String Art Portrait Result" width="460" />
</p>

---

## 📖 Step-by-Step Guide: From Photo to Physical Wall Hanging

### Step 1 — Create Project & Configure Physical Ring Size
Open **[Ring String Art Studio](https://sunyych.github.io/ring-string/)** and set your desired physical ring size (`Inches`, `Millimeters`, or `Centimeters`, choosing **Radius** or **Diameter**), frame style (**Type A** metal nail holes or **Type B** integrated 3D-printed posts), nail count (e.g., `240`), and your 3D printer build plate size (default `220 × 220 mm` with `5 mm` safety margin). Upload any photo (`JPG`, `PNG`, `WebP`, `HEIC`) or try the built-in sample portrait.

![Step 1 — New Project Setup](docs/images/step1-new-project.png)

---

### Step 2 — Circular Crop & Tone Tuning (`Image Editor`)
Drag to pan, zoom, rotate, flip, and adjust **Brightness, Contrast, Gamma, Sharpness, B&W Threshold, Background Whitening, or Background Removal**. Pixels outside the dashed circular nail boundary are automatically excluded so threads focus cleanly on your subject.

![Step 2 — Image Editor](docs/images/step2-image-editor.png)

---

### Step 3 — Generate Continuous String Path & Estimate Thread Length (`String Art Generator`)
Click **Generate String Art** to run greedy residual optimization in a background Web Worker while keeping the UI responsive.
- Preview modes: **String Art**, **Processed**, **Original**, **Side-by-Side**, **Overlay**, and **Residual** error heatmap.
- Use the **Locked Build Lines** slider at the bottom to inspect `500` → `3,000+` lines and lock your preferred prefix.
- View the **Thread Length Estimate** (pre-generation estimate and exact calculated length after generation), including straight chords, nail wraps, knot & waste buffer (default `12%`), and estimated spool count.

![Step 3 — String Art Generator](docs/images/step3-string-generator.png)

---

### Step 4 — Design & Segment the 3D-Printable Frame (`3D Frame Designer`)
Switch to **3D Frame Designer** to inspect your ring in real-time Three.js 3D (**Assembled**, **Exploded**, or **Bed Layout**):
- **Automatic Printer Bed Segmentation**: Large rings (e.g., 14-inch radius / 711.2 mm diameter) are automatically split cleanly *between* nails into oriented arc modules (`Segment A`, `Segment B`, …) whose full bounding boxes fit within your usable build plate (`210 × 210 mm`).
- **Type A (Nail Insert Frame)** or **Type B (Integrated Printed Posts)** with flared FDM-printable retaining heads, global engraved nail numbers, dovetail/plain/connector joints, and optional backing-board mounting holes.

![Step 4 — 3D Frame Designer](docs/images/step4-frame-designer.png)

---

### Step 5 — Print Calibration Tests, Frame Modules & Export (`Export Center`)
Open **Export Center** to download individual validated millimeter STL files or a **Complete Project ZIP** containing:
- Modular segment STLs (auto-rotated and resting flat at `Z = 0`, verified watertight & manifold)
- **Calibration Test STLs** (Type A 5-hole nail tolerance test bar / Type B 3-post pull-strength test bar) — print this first to verify your printer's fit before printing the full ring
- **Reinforcement Connector Clip STL**
- **Assembly Guide PDF**, **Nail Layout SVG**, **Winding Sequence CSV/TXT**, **Preview PNG**, and **Project JSON**

![Step 5 — Export Center](docs/images/step5-export-center.png)

---

### Step 6 — Print, Assemble & Wind Your Ring String Art Hanging (`Build Mode`)
1. **Print & Assemble the Frame**: Print the calibration bar first, then print `Segment A` through `Segment H` (PLA+ or PETG, 4+ perimeters, 25–35% infill). Glue the dovetail joints and attach reinforcement clips underneath. For large rings (`≥ 500 mm`), fasten the ring onto a rigid backing board using the mounting holes so cumulative thread tension cannot warp the frame.
2. **Insert Nails (Type A)**: Press or tap metal nails into the numbered holes; keep height consistent.
3. **Wind Step by Step (`Build Mode`)**: Place your tablet, phone, or laptop beside the frame and open **Build Mode**.
   - **Green Nail** = Current start nail · **Orange Nail** = Target nail · **Blue Line** = Active thread path.
   - Displays exact **Segment ID**, **Global Nail Number**, and **Clock Position** (e.g., `~9:36`).
   - Supports **Space / →** (Next), **←** (Prev), **F** (Fullscreen), optional **Web Speech Voice Prompts**, **Spool Switch Logging**, and automatic **IndexedDB** progress saving across browser reloads.
4. **Hang & Display**: Tie off cleanly on the final nail, attach a sawtooth hanger or wall wire on the back, and your custom Ring String Art wall hanging is ready!

![Step 6 — Guided Build Mode](docs/images/step6-build-mode.png)

---

## 📚 Additional Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, Unified Nail Coordinate System, and module layout
- [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) — Phased implementation plan

---

## 💻 Local Development (Optional for Developers)

```bash
pnpm install
pnpm dev
```

Run automated tests and production build:

```bash
pnpm test
pnpm build
```
