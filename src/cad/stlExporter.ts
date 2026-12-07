import type { Manifold, Mesh } from 'manifold-3d';
import { fromMm } from '../core/units';
import type { FrameSettings, SegmentDefinition } from '../core/types';

export interface StlValidationReport {
  valid: boolean;
  isWatertight: boolean;
  isManifold: boolean;
  hasValidNormals: boolean;
  hasNoDegenerateTriangles: boolean;
  hasPositiveVolume: boolean;
  fitsBuildPlate: boolean;
  triangleCount: number;
  vertexCount: number;
  volumeMm3: number;
  estimatedFilamentGrams: number;
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
    sizeX: number;
    sizeY: number;
    sizeZ: number;
  };
  errors: string[];
}

/**
 * Validate watertightness, manifold edge topology, outward normals, non-degenerate triangles,
 * positive volume, and optional build-plate bounds on a Manifold solid before STL export.
 */
export function validateManifoldForStl(
  manifold: Manifold,
  frame: Pick<FrameSettings, 'bedXMm' | 'bedYMm' | 'safetyMarginMm' | 'materialDensityGPerCm3' | 'infillRatio'>,
  checkBuildPlate = true
): StlValidationReport {
  const errors: string[] = [];
  const status = manifold.status();
  if (status !== 'NoError') {
    errors.push(`Manifold status error: ${status}`);
  }

  const mesh: Mesh = manifold.getMesh();
  const numTri = mesh.numTri;
  const numVert = mesh.numVert;
  const numProp = mesh.numProp;
  const verts = mesh.vertProperties;
  const tris = mesh.triVerts;

  const volumeMm3 = manifold.volume();
  const bbox = manifold.boundingBox();
  const sizeX = bbox.max[0] - bbox.min[0];
  const sizeY = bbox.max[1] - bbox.min[1];
  const sizeZ = bbox.max[2] - bbox.min[2];

  let degenerateCount = 0;
  let nonFiniteCount = 0;
  let signedVol6 = 0;

  // Directed half-edge map for watertight + manifold validation
  const directedEdges = new Map<string, number>();

  for (let i = 0; i < numVert; i++) {
    const x = verts[i * numProp];
    const y = verts[i * numProp + 1];
    const z = verts[i * numProp + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      nonFiniteCount++;
    }
  }

  for (let t = 0; t < numTri; t++) {
    const i0 = tris[t * 3];
    const i1 = tris[t * 3 + 1];
    const i2 = tris[t * 3 + 2];

    const ax = verts[i0 * numProp];
    const ay = verts[i0 * numProp + 1];
    const az = verts[i0 * numProp + 2];
    const bx = verts[i1 * numProp];
    const by = verts[i1 * numProp + 1];
    const bz = verts[i1 * numProp + 2];
    const cx = verts[i2 * numProp];
    const cy = verts[i2 * numProp + 1];
    const cz = verts[i2 * numProp + 2];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const crossLen = Math.hypot(nx, ny, nz);
    if (crossLen < 1e-9 || !Number.isFinite(crossLen)) {
      degenerateCount++;
    }

    signedVol6 +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);

    const pairs: [number, number][] = [
      [i0, i1],
      [i1, i2],
      [i2, i0],
    ];
    for (const [u, v] of pairs) {
      const key = `${u}_${v}`;
      directedEdges.set(key, (directedEdges.get(key) ?? 0) + 1);
    }
  }

  let openBoundaryEdges = 0;
  let nonManifoldEdges = 0;
  for (const [key, count] of directedEdges.entries()) {
    if (count !== 1) nonManifoldEdges++;
    const sep = key.indexOf('_');
    const u = key.slice(0, sep);
    const v = key.slice(sep + 1);
    const twinKey = `${v}_${u}`;
    if ((directedEdges.get(twinKey) ?? 0) !== 1) {
      openBoundaryEdges++;
    }
  }

  const isWatertight = numTri > 0 && openBoundaryEdges === 0;
  const isManifold = status === 'NoError' && isWatertight && nonManifoldEdges === 0;
  const hasPositiveVolume = volumeMm3 > 0 && signedVol6 > 0;
  const hasValidNormals = hasPositiveVolume && nonFiniteCount === 0;
  const hasNoDegenerateTriangles = degenerateCount === 0 && nonFiniteCount === 0;

  if (!isWatertight) {
    errors.push(`Mesh is not watertight (${openBoundaryEdges} open half-edges).`);
  }
  if (!isManifold) {
    errors.push(`Mesh is non-manifold (${nonManifoldEdges} invalid edge multiplicities).`);
  }
  if (!hasPositiveVolume) {
    errors.push(`Mesh volume is non-positive (${volumeMm3.toFixed(3)} mm³).`);
  }
  if (!hasNoDegenerateTriangles) {
    errors.push(`Mesh contains ${degenerateCount} degenerate triangles or non-finite vertices.`);
  }

  const usableX = frame.bedXMm - 2 * frame.safetyMarginMm;
  const usableY = frame.bedYMm - 2 * frame.safetyMarginMm;
  const fitsBuildPlate =
    (sizeX <= usableX + 0.05 && sizeY <= usableY + 0.05) ||
    (sizeY <= usableX + 0.05 && sizeX <= usableY + 0.05);

  if (checkBuildPlate && !fitsBuildPlate) {
    errors.push(
      `Model bounding box (${sizeX.toFixed(1)} × ${sizeY.toFixed(1)} mm) exceeds usable print bed (${usableX.toFixed(1)} × ${usableY.toFixed(1)} mm).`
    );
  }

  // Approximate filament mass: shell (~35% effective) + infill on interior
  const effectiveFill = Math.min(1, 0.35 + frame.infillRatio * 0.65);
  const estimatedFilamentGrams = (volumeMm3 / 1000) * frame.materialDensityGPerCm3 * effectiveFill;

  return {
    valid: errors.length === 0,
    isWatertight,
    isManifold,
    hasValidNormals,
    hasNoDegenerateTriangles,
    hasPositiveVolume,
    fitsBuildPlate,
    triangleCount: numTri,
    vertexCount: numVert,
    volumeMm3,
    estimatedFilamentGrams,
    boundingBox: {
      min: [bbox.min[0], bbox.min[1], bbox.min[2]],
      max: [bbox.max[0], bbox.max[1], bbox.max[2]],
      sizeX,
      sizeY,
      sizeZ,
    },
    errors,
  };
}

/**
 * Serialize a Manifold object into a standard Binary STL Uint8Array (all coordinates in mm).
 */
export function manifoldToBinaryStl(manifold: Manifold): Uint8Array {
  const mesh = manifold.getMesh();
  const numTri = mesh.numTri;
  const numProp = mesh.numProp;
  const verts = mesh.vertProperties;
  const tris = mesh.triVerts;

  const bufferLength = 84 + numTri * 50;
  const buffer = new ArrayBuffer(bufferLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header documenting millimeter units
  const headerText = 'Ring String Art Studio - Binary STL - Units: Millimeters (mm)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < headerText.length ? headerText.charCodeAt(i) : 32);
  }
  view.setUint32(80, numTri, true);

  let offset = 84;
  for (let t = 0; t < numTri; t++) {
    const i0 = tris[t * 3];
    const i1 = tris[t * 3 + 1];
    const i2 = tris[t * 3 + 2];

    const ax = verts[i0 * numProp];
    const ay = verts[i0 * numProp + 1];
    const az = verts[i0 * numProp + 2];

    const bx = verts[i1 * numProp];
    const by = verts[i1 * numProp + 1];
    const bz = verts[i1 * numProp + 2];

    const cx = verts[i2 * numProp];
    const cy = verts[i2 * numProp + 1];
    const cz = verts[i2 * numProp + 2];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;

    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-12) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }

    // Normal
    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    // Vertex 1
    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);
    // Vertex 2
    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);
    // Vertex 3
    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);
    // Attribute byte count
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return new Uint8Array(buffer);
}

export function buildStlFilePrefix(frame: FrameSettings): string {
  const rVal = fromMm(frame.nailCircleRadiusMm, frame.unit);
  const rStr = Number.isInteger(rVal) ? `${rVal}` : rVal.toFixed(1);
  const typeTag = frame.frameType === 'typeA' ? 'TypeA' : 'TypeB';
  return `RingArt_R${rStr}${frame.unit}_N${frame.nailCount}_${typeTag}`;
}

export function segmentStlFilename(frame: FrameSettings, seg: SegmentDefinition): string {
  return `${buildStlFilePrefix(frame)}_Segment_${seg.id}.stl`;
}
