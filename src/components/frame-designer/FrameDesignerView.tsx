import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Layers,
  XCircle,
} from 'lucide-react';
import { getManifold } from '../../cad/manifoldClient';
import { buildSegmentManifold } from '../../cad/frameBuilder';
import { segmentRingForBuildPlate } from '../../cad/segmentation';
import {
  manifoldToBinaryStl,
  segmentStlFilename,
  validateManifoldForStl,
  type StlValidationReport,
} from '../../cad/stlExporter';
import { manifoldToThreeGeometry, SEGMENT_PALETTE } from '../../cad/threePreview';
import { computeFrameRadii, computeNailSpacingMetrics } from '../../core/nails';
import type {
  FrameSettings,
  FrameType,
  JointType,
  LengthUnit,
  PostShape,
  ProjectData,
  SizeMeasureMode,
} from '../../core/types';
import {
  formatLength,
  inputSizeToRadiusMm,
  radiusMmToDisplayValue,
  RECOMMENDED_NAIL_COUNTS,
  RECOMMENDED_RADIUS_INCHES,
  toMm,
} from '../../core/units';
import { validateFrameSettings } from '../../core/validation';
import { ThreadEstimateCard } from '../shared/ThreadEstimateCard';

interface FrameDesignerViewProps {
  project: ProjectData;
  onUpdateFrame: (patch: Partial<FrameSettings>) => void;
  onGoToExportCenter: () => void;
}

type CameraPreset = 'perspective' | 'top' | 'bottom' | 'side';
type AssemblyMode = 'assembled' | 'exploded' | 'bed-segment';

interface BuiltSegmentData {
  id: string;
  geometry: THREE.BufferGeometry;
  report: StlValidationReport;
}

function makeTextSprite(text: string, color = '#e2e8f0'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(10, 10, 140, 44);
  ctx.fillStyle = color;
  ctx.fillText(text, 80, 32);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(22, 9, 1);
  return sprite;
}

export function FrameDesignerView({
  project,
  onUpdateFrame,
  onGoToExportCenter,
}: FrameDesignerViewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const segmentMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const frameGroupRef = useRef<THREE.Group | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [assemblyMode, setAssemblyMode] = useState<AssemblyMode>('assembled');
  const [showNailNumbers, setShowNailNumbers] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showBuildPlate, setShowBuildPlate] = useState(true);
  const [selectedSegId, setSelectedSegId] = useState<string>('A');
  const [building3D, setBuilding3D] = useState(false);
  const [builtSegments, setBuiltSegments] = useState<BuiltSegmentData[]>([]);
  const [cadError, setCadError] = useState<string | null>(null);

  const frame = project.frameSettings;
  const radii = useMemo(() => computeFrameRadii(frame), [frame]);
  const spacing = useMemo(() => computeNailSpacingMetrics(frame), [frame]);
  const issues = useMemo(() => validateFrameSettings(frame), [frame]);
  const hasBlockingError = issues.some((i) => i.severity === 'error');
  const segmentation = useMemo(() => segmentRingForBuildPlate(frame), [frame]);

  const displaySize = radiusMmToDisplayValue(
    frame.nailCircleRadiusMm,
    frame.unit,
    frame.sizeMode
  );

  // Ensure selected segment ID stays valid
  useEffect(() => {
    if (segmentation.segments.length > 0) {
      if (!segmentation.segments.some((s) => s.id === selectedSegId)) {
        setSelectedSegId(segmentation.segments[0].id);
      }
    }
  }, [segmentation.segments, selectedSegId]);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d16');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      1,
      10000
    );
    camera.up.set(0, 0, 1);
    camera.position.set(0, -radii.outerDiameterMm * 1.1, radii.outerDiameterMm * 0.9);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.05);
    dir1.position.set(400, -400, 700);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dir2.position.set(-500, 400, -250);
    scene.add(dir2);

    const frameGroup = new THREE.Group();
    const overlayGroup = new THREE.Group();
    scene.add(frameGroup);
    scene.add(overlayGroup);
    frameGroupRef.current = frameGroup;
    overlayGroupRef.current = overlayGroup;

    // Click to select segment
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const meshes = Array.from(segmentMeshesRef.current.values());
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0 && hits[0].object.userData.segmentId) {
        setSelectedSegId(hits[0].object.userData.segmentId as string);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      if (!container) return;
      camera.aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Build Manifold WASM 3D geometries for all segments (debounced)
  useEffect(() => {
    let cancelled = false;
    if (hasBlockingError || segmentation.segments.length === 0) {
      setBuiltSegments([]);
      return;
    }

    setBuilding3D(true);
    setCadError(null);

    const timer = setTimeout(async () => {
      try {
        const wasm = await getManifold();
        const built: BuiltSegmentData[] = [];

        for (let i = 0; i < segmentation.segments.length; i++) {
          if (cancelled) return;
          const seg = segmentation.segments[i];
          const tr = segmentation.transforms[i];
          const placeOnBed = assemblyMode === 'bed-segment';
          // In single-segment bed view, only build the selected segment at high detail; otherwise build all
          if (placeOnBed && seg.id !== selectedSegId) continue;

          const solid = buildSegmentManifold(
            wasm,
            frame,
            seg,
            segmentation.nailsWithSegments,
            tr,
            placeOnBed
          );
          const report = validateManifoldForStl(solid, frame, placeOnBed);
          const geometry = manifoldToThreeGeometry(solid);
          solid.delete();
          built.push({ id: seg.id, geometry, report });
        }

        if (!cancelled) {
          setBuiltSegments((prev) => {
            for (const item of prev) item.geometry.dispose();
            return built;
          });
        } else {
          for (const item of built) item.geometry.dispose();
        }
      } catch (err) {
        if (!cancelled) {
          setCadError(err instanceof Error ? err.message : 'Failed to build 3D geometry.');
        }
      } finally {
        if (!cancelled) setBuilding3D(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [frame, segmentation, hasBlockingError, assemblyMode, selectedSegId]);

  // Populate Three.js scene meshes & overlays
  useEffect(() => {
    const frameGroup = frameGroupRef.current;
    const overlayGroup = overlayGroupRef.current;
    if (!frameGroup || !overlayGroup) return;

    // Clear previous meshes
    while (frameGroup.children.length > 0) {
      const child = frameGroup.children[0];
      frameGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        (child.material as THREE.Material).dispose();
      }
    }
    segmentMeshesRef.current.clear();

    while (overlayGroup.children.length > 0) {
      const child = overlayGroup.children[0];
      overlayGroup.remove(child);
    }

    // Add built segment meshes
    for (let i = 0; i < builtSegments.length; i++) {
      const item = builtSegments[i];
      const segIdx = segmentation.segments.findIndex((s) => s.id === item.id);
      const seg = segmentation.segments[segIdx];
      const colorHex = SEGMENT_PALETTE[(segIdx >= 0 ? segIdx : i) % SEGMENT_PALETTE.length];
      const isSelected = item.id === selectedSegId;

      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.42,
        metalness: 0.08,
        emissive: isSelected ? new THREE.Color('#0ea5e9') : new THREE.Color('#000000'),
        emissiveIntensity: isSelected ? 0.22 : 0,
      });

      const mesh = new THREE.Mesh(item.geometry, mat);
      mesh.userData.segmentId = item.id;

      if (assemblyMode === 'exploded' && seg) {
        const midAng = seg.startAngleRad + seg.arcAngleRad / 2;
        const explodeDist = Math.max(25, frame.nailCircleRadiusMm * 0.14);
        mesh.position.set(
          Math.sin(midAng) * explodeDist,
          Math.cos(midAng) * explodeDist,
          0
        );
      }

      frameGroup.add(mesh);
      segmentMeshesRef.current.set(item.id, mesh);
    }

    // Build Plate Overlay (centered at Z = -0.2)
    if (showBuildPlate) {
      const bedW = frame.bedXMm;
      const bedL = frame.bedYMm;
      const usableW = Math.max(10, bedW - 2 * frame.safetyMarginMm);
      const usableL = Math.max(10, bedL - 2 * frame.safetyMarginMm);

      const grid = new THREE.GridHelper(Math.max(bedW, bedL), Math.round(Math.max(bedW, bedL) / 10), 0x334155, 0x1e293b);
      grid.rotation.x = Math.PI / 2;
      grid.position.z = -0.3;
      overlayGroup.add(grid);

      const bedGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bedW, bedL, 0.4));
      const bedLine = new THREE.LineSegments(
        bedGeo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8 })
      );
      bedLine.position.z = -0.2;
      overlayGroup.add(bedLine);

      const safeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(usableW, usableL, 0.4));
      const safeLine = new THREE.LineSegments(
        safeGeo,
        new THREE.LineBasicMaterial({ color: 0x10b981 })
      );
      safeLine.position.z = -0.15;
      overlayGroup.add(safeLine);
    }

    // Nail Numbers Overlay (in Assembled / Exploded view)
    if (showNailNumbers && assemblyMode !== 'bed-segment') {
      const step = Math.max(1, Math.round(frame.nailCount / 24));
      const zTop =
        frame.frameType === 'typeB'
          ? frame.frameThicknessMm + frame.postHeightMm + 8
          : frame.frameThicknessMm + 10;

      for (const n of segmentation.nailsWithSegments) {
        if (n.number !== 1 && n.number % step !== 0) continue;
        const sp = makeTextSprite(`#${n.number}`, n.number === 1 ? '#fbbf24' : '#e2e8f0');
        sp.position.set(n.xMm * 1.07, n.cadYMm * 1.07, zTop);
        overlayGroup.add(sp);
      }
    }

    // Dimensions Overlay
    if (showDimensions && assemblyMode !== 'bed-segment') {
      const r = radii.outerRadiusMm + 18;
      const pts = [
        new THREE.Vector3(-radii.outerRadiusMm, -r, 0),
        new THREE.Vector3(radii.outerRadiusMm, -r, 0),
      ];
      const dimGeo = new THREE.BufferGeometry().setFromPoints(pts);
      overlayGroup.add(new THREE.Line(dimGeo, new THREE.LineBasicMaterial({ color: 0xf59e0b })));

      const label = makeTextSprite(`OD ${radii.outerDiameterMm.toFixed(0)}mm`, '#fbbf24');
      label.scale.set(52, 18, 1);
      label.position.set(0, -r - 12, 5);
      overlayGroup.add(label);
    }
  }, [
    builtSegments,
    selectedSegId,
    assemblyMode,
    showBuildPlate,
    showNailNumbers,
    showDimensions,
    frame,
    radii,
    segmentation,
  ]);

  // Camera Presets
  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const dist =
      assemblyMode === 'bed-segment'
        ? Math.max(frame.bedXMm, frame.bedYMm) * 1.35
        : radii.outerDiameterMm * 1.25;

    ctrl.target.set(0, 0, frame.frameThicknessMm / 2);
    switch (cameraPreset) {
      case 'top':
        cam.position.set(0, -0.01, dist);
        break;
      case 'bottom':
        cam.position.set(0, -0.01, -dist);
        break;
      case 'side':
        cam.position.set(0, -dist, frame.frameThicknessMm / 2 + 12);
        break;
      case 'perspective':
      default:
        cam.position.set(dist * 0.45, -dist * 0.72, dist * 0.65);
        break;
    }
    ctrl.update();
  }, [cameraPreset, assemblyMode, radii.outerDiameterMm, frame.bedXMm, frame.bedYMm, frame.frameThicknessMm]);

  const selectedSeg = segmentation.segments.find((s) => s.id === selectedSegId) ?? segmentation.segments[0];
  const selectedTransform = segmentation.transforms.find((t) => t.segmentId === selectedSeg?.id);
  const selectedBuilt = builtSegments.find((b) => b.id === selectedSeg?.id);

  const handleDownloadSelectedStl = async () => {
    if (!selectedSeg) return;
    const wasm = await getManifold();
    const solid = buildSegmentManifold(
      wasm,
      frame,
      selectedSeg,
      segmentation.nailsWithSegments,
      selectedTransform,
      true
    );
    const bytes = manifoldToBinaryStl(solid);
    solid.delete();
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = segmentStlFilename(frame, selectedSeg);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[320px_1fr_310px] overflow-hidden min-h-0">
      {/* Left: Frame & Printer Bed Configuration */}
      <aside className="bg-slate-900 border-r border-slate-800 overflow-y-auto p-4 space-y-4">
        {/* Ring Physical Dimensions */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
            Ring Size &amp; Units
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid grid-cols-2 bg-slate-950 border border-slate-800 rounded p-0.5">
              {(['radius', 'diameter'] as SizeMeasureMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onUpdateFrame({ sizeMode: m })}
                  className={`py-1 text-[11px] rounded capitalize cursor-pointer ${
                    frame.sizeMode === m ? 'bg-sky-600 text-white' : 'text-slate-400'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 bg-slate-950 border border-slate-800 rounded p-0.5">
              {(['in', 'mm', 'cm'] as LengthUnit[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onUpdateFrame({ unit: u })}
                  className={`py-1 text-[11px] rounded cursor-pointer ${
                    frame.unit === u ? 'bg-sky-600 text-white' : 'text-slate-400'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 items-center">
            <input
              type="number"
              step="0.1"
              value={Number(displaySize.toFixed(2))}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onUpdateFrame({
                    nailCircleRadiusMm: inputSizeToRadiusMm(v, frame.unit, frame.sizeMode),
                  });
                }
              }}
              className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
            />
            <span className="text-xs text-slate-400 w-16">
              {frame.sizeMode} ({frame.unit})
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {RECOMMENDED_RADIUS_INCHES.map((inches) => {
              const mm = toMm(inches, 'in');
              return (
                <button
                  key={inches}
                  type="button"
                  onClick={() => onUpdateFrame({ nailCircleRadiusMm: mm })}
                  className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                    Math.abs(frame.nailCircleRadiusMm - mm) < 0.5
                      ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  {inches}&quot;R
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label="Frame Width (mm)"
              value={frame.frameWidthMm}
              step={1}
              onChange={(v) => onUpdateFrame({ frameWidthMm: v })}
            />
            <NumberField
              label="Thickness (mm)"
              value={frame.frameThicknessMm}
              step={1}
              onChange={(v) => onUpdateFrame({ frameThicknessMm: v })}
            />
          </div>
        </section>

        {/* Nails & Frame Type */}
        <section className="border-t border-slate-800 pt-3 space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            Nail / Post Configuration
          </h2>

          <div className="grid grid-cols-2 gap-1.5">
            {(['typeA', 'typeB'] as FrameType[]).map((ft) => (
              <button
                key={ft}
                type="button"
                onClick={() => onUpdateFrame({ frameType: ft })}
                className={`py-1.5 px-2 rounded border text-xs font-medium cursor-pointer ${
                  frame.frameType === ft
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {ft === 'typeA' ? 'Type A: Nail Holes' : 'Type B: Printed Posts'}
              </button>
            ))}
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Nail / Post Count</span>
              <span>Suggested: {spacing.recommendedNailCount}</span>
            </div>
            <div className="flex flex-wrap gap-1 mb-1.5">
              {RECOMMENDED_NAIL_COUNTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdateFrame({ nailCount: c })}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                    frame.nailCount === c
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={12}
              max={720}
              value={frame.nailCount}
              onChange={(e) =>
                onUpdateFrame({ nailCount: Math.max(12, parseInt(e.target.value || '240', 10)) })
              }
              className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-white"
            />
          </div>

          {frame.frameType === 'typeA' ? (
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label="Nail Dia (mm)"
                value={frame.nailDiameterMm}
                step={0.1}
                onChange={(v) =>
                  onUpdateFrame({
                    nailDiameterMm: v,
                    holeDiameterMm: Number((v + frame.holeClearanceMm).toFixed(2)),
                  })
                }
              />
              <NumberField
                label="Hole Dia (mm)"
                value={frame.holeDiameterMm}
                step={0.05}
                onChange={(v) => onUpdateFrame({ holeDiameterMm: v })}
              />
              <NumberField
                label="Hole Depth (mm)"
                value={frame.holeDepthMm}
                step={0.5}
                onChange={(v) => onUpdateFrame({ holeDepthMm: v })}
              />
              <NumberField
                label="Clearance (mm)"
                value={frame.holeClearanceMm}
                step={0.05}
                onChange={(v) =>
                  onUpdateFrame({
                    holeClearanceMm: v,
                    holeDiameterMm: Number((frame.nailDiameterMm + v).toFixed(2)),
                  })
                }
              />
              <label className="col-span-2 flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
                <span>Through-Hole (instead of Blind Hole)</span>
                <input
                  type="checkbox"
                  checked={frame.throughHole}
                  onChange={(e) => onUpdateFrame({ throughHole: e.target.checked })}
                  className="accent-emerald-500"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label="Post Dia (mm)"
                value={frame.postDiameterMm}
                step={0.2}
                onChange={(v) => onUpdateFrame({ postDiameterMm: v })}
              />
              <NumberField
                label="Post Height (mm)"
                value={frame.postHeightMm}
                step={0.5}
                onChange={(v) => onUpdateFrame({ postHeightMm: v })}
              />
              <NumberField
                label="Head Dia (mm)"
                value={frame.postHeadDiameterMm}
                step={0.2}
                onChange={(v) => onUpdateFrame({ postHeadDiameterMm: v })}
              />
              <NumberField
                label="Head Height (mm)"
                value={frame.postHeadHeightMm}
                step={0.2}
                onChange={(v) => onUpdateFrame({ postHeadHeightMm: v })}
              />
              <NumberField
                label="Root Fillet (mm)"
                value={frame.rootFilletMm}
                step={0.2}
                onChange={(v) => onUpdateFrame({ rootFilletMm: v })}
              />
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Post Profile</label>
                <select
                  value={frame.postShape}
                  onChange={(e) => onUpdateFrame({ postShape: e.target.value as PostShape })}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="round">Round</option>
                  <option value="chamfered">Octagon</option>
                  <option value="hex">Hexagonal</option>
                </select>
              </div>
            </div>
          )}
        </section>

        {/* Printer Bed & Joints */}
        <section className="border-t border-slate-800 pt-3 space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Bed Segmentation &amp; Joints
          </h2>
          <div className="grid grid-cols-3 gap-2">
            <NumberField
              label="Bed X"
              value={frame.bedXMm}
              step={5}
              onChange={(v) => onUpdateFrame({ bedXMm: v })}
            />
            <NumberField
              label="Bed Y"
              value={frame.bedYMm}
              step={5}
              onChange={(v) => onUpdateFrame({ bedYMm: v })}
            />
            <NumberField
              label="Margin"
              value={frame.safetyMarginMm}
              step={1}
              onChange={(v) => onUpdateFrame({ safetyMarginMm: v })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Joint Style</label>
              <select
                value={frame.jointType}
                onChange={(e) => onUpdateFrame({ jointType: e.target.value as JointType })}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              >
                <option value="dovetail">Dovetail Joint</option>
                <option value="plain">Plain Glue Joint</option>
                <option value="connector">Separate Clip Joint</option>
              </select>
            </div>
            <NumberField
              label="Joint Gap (mm)"
              value={frame.jointClearanceMm}
              step={0.05}
              onChange={(v) => onUpdateFrame({ jointClearanceMm: v })}
            />
          </div>

          <div className="space-y-1.5 pt-1 text-xs text-slate-300">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Engrave Global Nail Numbers</span>
              <input
                type="checkbox"
                checked={frame.engraveNumbers}
                onChange={(e) => onUpdateFrame({ engraveNumbers: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Backing Board Mounting Holes</span>
              <input
                type="checkbox"
                checked={frame.mountingHolesEnabled}
                onChange={(e) => onUpdateFrame({ mountingHolesEnabled: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Include Reinforcement Clips</span>
              <input
                type="checkbox"
                checked={frame.includeReinforcementClip}
                onChange={(e) => onUpdateFrame({ includeReinforcementClip: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
          </div>
        </section>
      </aside>

      {/* Center: Three.js 3D Viewport */}
      <main className="relative flex flex-col bg-slate-950 overflow-hidden">
        <div className="border-b border-slate-800 bg-slate-900/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'perspective', label: '3D' },
              { id: 'top', label: 'Top' },
              { id: 'bottom', label: 'Bottom' },
              { id: 'side', label: 'Side' },
            ] as Array<{ id: CameraPreset; label: string }>).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setCameraPreset(p.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  cameraPreset === p.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}

            <div className="h-4 w-px bg-slate-700 mx-1" />

            {([
              { id: 'assembled', label: 'Assembled' },
              { id: 'exploded', label: 'Exploded' },
              { id: 'bed-segment', label: 'Bed Layout' },
            ] as Array<{ id: AssemblyMode; label: string }>).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAssemblyMode(m.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  assemblyMode === m.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-300">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showNailNumbers}
                onChange={(e) => setShowNailNumbers(e.target.checked)}
                className="accent-sky-500"
              />
              <span>Numbers</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showDimensions}
                onChange={(e) => setShowDimensions(e.target.checked)}
                className="accent-sky-500"
              />
              <span>Dims</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showBuildPlate}
                onChange={(e) => setShowBuildPlate(e.target.checked)}
                className="accent-sky-500"
              />
              <span>Bed</span>
            </label>
          </div>
        </div>

        <div ref={mountRef} className="flex-1 relative min-h-[300px]">
          {building3D && (
            <div className="absolute top-3 left-3 bg-slate-900/90 border border-sky-500/40 text-sky-300 text-xs px-3 py-1.5 rounded-lg z-10 flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 animate-pulse" />
              Building Manifold CAD solids…
            </div>
          )}
          {cadError && (
            <div className="absolute top-3 right-3 bg-rose-950/90 border border-rose-700 text-rose-200 text-xs px-3 py-2 rounded-lg z-10 max-w-sm">
              {cadError}
            </div>
          )}
        </div>

        {/* Segment Selector Strip */}
        {segmentation.segments.length > 0 && (
          <div className="border-t border-slate-800 bg-slate-900/90 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] text-slate-400 mr-1 shrink-0">
              Modules ({segmentation.segments.length}):
            </span>
            {segmentation.segments.map((seg, idx) => {
              const color = SEGMENT_PALETTE[idx % SEGMENT_PALETTE.length];
              const active = seg.id === selectedSegId;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setSelectedSegId(seg.id)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-slate-800 border-sky-400 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span>
                    {seg.id} ({seg.startNailNumber}-{seg.endNailNumber})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Right: Metrics, Validation & Segment Inspector */}
      <aside className="bg-slate-900 border-l border-slate-800 overflow-y-auto p-4 space-y-4">
        {/* Validation Alerts */}
        {issues.length > 0 && (
          <div className="space-y-1.5">
            {issues.map((issue) => (
              <div
                key={issue.code}
                className={`p-2.5 rounded-lg border text-[11px] flex gap-2 ${
                  issue.severity === 'error'
                    ? 'bg-rose-950/50 border-rose-700 text-rose-200'
                    : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
                }`}
              >
                {issue.severity === 'error' ? (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <span>{issue.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* Ring Geometry Summary */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs space-y-1.5">
          <h3 className="font-semibold text-slate-200">Ring Geometry Summary</h3>
          <Row label="Nail Circle Radius" value={`${formatLength(radii.nailCircleRadiusMm, frame.unit)} (${radii.nailCircleRadiusMm.toFixed(1)} mm)`} />
          <Row label="Nail Circle Dia" value={`${formatLength(radii.nailCircleDiameterMm, frame.unit)} (${radii.nailCircleDiameterMm.toFixed(1)} mm)`} />
          <Row label="Outer Diameter" value={`${radii.outerDiameterMm.toFixed(1)} mm`} />
          <Row label="Inner Diameter" value={`${radii.innerDiameterMm.toFixed(1)} mm`} />
          <Row label="Nail Pitch / Clear" value={`${spacing.chordSpacingMm.toFixed(1)} / ${spacing.netClearanceMm.toFixed(1)} mm`} />
          <Row label="Usable Print Bed" value={`${segmentation.usableBedXMm.toFixed(0)} × ${segmentation.usableBedYMm.toFixed(0)} mm`} />
          <Row label="Arc Segments" value={`${segmentation.segments.length} modules`} />
        </div>

        <ThreadEstimateCard project={project} compact />

        {/* Selected Segment Inspector */}
        {selectedSeg && selectedTransform && (
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sky-300">
                Segment {selectedSeg.id} Inspector
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  selectedTransform.fitsBuildPlate
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                    : 'bg-rose-950 text-rose-300 border border-rose-700'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {selectedTransform.fitsBuildPlate ? 'Fits Bed' : 'Oversized'}
              </span>
            </div>

            <Row label="Nail Range" value={`${selectedSeg.startNailNumber} – ${selectedSeg.endNailNumber}`} />
            <Row label="Posts / Holes" value={`${selectedSeg.nailCount}`} />
            <Row
              label="Bed Width × Length"
              value={`${selectedTransform.bedWidthMm.toFixed(1)} × ${selectedTransform.bedLengthMm.toFixed(1)} mm`}
            />
            <Row label="Height" value={`${selectedTransform.bedHeightMm.toFixed(1)} mm`} />
            {selectedBuilt && (
              <>
                <Row
                  label="Solid Volume"
                  value={`${(selectedBuilt.report.volumeMm3 / 1000).toFixed(2)} cm³`}
                />
                <Row
                  label="Est. Filament"
                  value={`~${selectedBuilt.report.estimatedFilamentGrams.toFixed(1)} g`}
                />
                <Row
                  label="Mesh Check"
                  value={selectedBuilt.report.valid ? 'Watertight Manifold' : 'Check Errors'}
                />
              </>
            )}
            <p className="text-[10px] text-slate-500">
              Filament weight is an estimate from solid volume &amp; infill assumption; verify exact mass in your slicer.
            </p>

            <button
              type="button"
              disabled={hasBlockingError}
              onClick={handleDownloadSelectedStl}
              className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              Download Segment {selectedSeg.id} STL
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onGoToExportCenter}
          className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <span>Open Export Center (All STLs &amp; ZIP)</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-slate-400">{label}</span>
      <span className="font-mono text-slate-200 text-right">{value}</span>
    </div>
  );
}

function NumberField({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <label className="block text-[11px] text-slate-400 mb-1">{label}</label>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => {
          const parsed = parseFloat(e.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
      />
    </div>
  );
}
