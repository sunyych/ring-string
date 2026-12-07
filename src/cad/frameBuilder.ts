import type { Manifold, ManifoldToplevel, SimplePolygon, Vec2 } from 'manifold-3d';
import { computeFrameRadii } from '../core/nails';
import type {
  FrameSettings,
  NailCoordinate,
  SegmentDefinition,
  SegmentTransform,
} from '../core/types';
import { getJointDimensions } from './segmentation';
import { textToPolygons } from './vectorFont';

function ensureCCW(poly: SimplePolygon): SimplePolygon {
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    area2 += x1 * y2 - x2 * y1;
  }
  return area2 >= 0 ? poly : [...poly].reverse();
}

function buildArcPolygon(
  innerR: number,
  outerR: number,
  startAng: number,
  endAng: number,
  arcSubdivisions: number
): SimplePolygon {
  const pts: Vec2[] = [];
  const span = endAng - startAng;
  for (let i = 0; i <= arcSubdivisions; i++) {
    const t = startAng + (span * i) / arcSubdivisions;
    pts.push([outerR * Math.sin(t), outerR * Math.cos(t)]);
  }
  for (let i = arcSubdivisions; i >= 0; i--) {
    const t = startAng + (span * i) / arcSubdivisions;
    pts.push([innerR * Math.sin(t), innerR * Math.cos(t)]);
  }
  return ensureCCW(pts);
}

function buildDovetailTrapezoid(
  centerRadius: number,
  seamAngle: number,
  protrusionStart: number,
  protrusionEnd: number,
  halfWidthStart: number,
  halfWidthEnd: number
): SimplePolygon {
  const ux = Math.sin(seamAngle);
  const uy = Math.cos(seamAngle);
  // Clockwise tangent direction
  const tx = Math.cos(seamAngle);
  const ty = -Math.sin(seamAngle);

  const pt = (rOff: number, tOff: number): Vec2 => [
    (centerRadius + rOff) * ux + tOff * tx,
    (centerRadius + rOff) * uy + tOff * ty,
  ];

  return ensureCCW([
    pt(-halfWidthStart, protrusionStart),
    pt(-halfWidthEnd, protrusionEnd),
    pt(halfWidthEnd, protrusionEnd),
    pt(halfWidthStart, protrusionStart),
  ]);
}

function createTypeBPost(
  wasm: ManifoldToplevel,
  frame: FrameSettings
): Manifold {
  const rShaft = frame.postDiameterMm / 2;
  const rHead = Math.max(rShaft, frame.postHeadDiameterMm / 2);
  const fillet = Math.min(frame.rootFilletMm, frame.postHeightMm * 0.35);
  const rBase = Math.min(frame.frameWidthMm * 0.45, rShaft + fillet);

  const rampH = Math.max(0.4, rHead - rShaft); // 45-deg printable overhang
  const headH = Math.max(0.6, frame.postHeadHeightMm);
  const totalH = frame.postHeightMm;
  const headStartZ = Math.max(fillet + 0.6, totalH - headH - rampH);
  const headFullZ = Math.min(totalH - 0.3, headStartZ + rampH);

  // Embed 0.25 mm below Z=0 for guaranteed watertight overlap with base top
  const profile: SimplePolygon = [
    [0, -0.25],
    [rBase, -0.25],
    [rBase, 0.05],
    [rShaft, fillet],
    [rShaft, headStartZ],
    [rHead, headFullZ],
    [rHead, totalH - 0.25],
    [Math.max(0.4, rHead * 0.72), totalH],
    [0, totalH],
  ];

  const segs = frame.postShape === 'hex' ? 6 : frame.postShape === 'chamfered' ? 8 : 20;
  const cs = new wasm.CrossSection(profile);
  const post = cs.revolve(segs);
  cs.delete();
  return post;
}

/**
 * Build a solid watertight Manifold for a single ring segment (or full ring when arcAngle ~ 2*PI).
 */
export function buildSegmentManifold(
  wasm: ManifoldToplevel,
  frame: FrameSettings,
  segment: SegmentDefinition,
  allNails: NailCoordinate[],
  transform?: SegmentTransform,
  placeOnBed = false
): Manifold {
  const { innerRadiusMm, outerRadiusMm } = computeFrameRadii(frame);
  const isFullRing = segment.arcAngleRad >= Math.PI * 1.999;
  const arcSteps = Math.max(24, Math.ceil((segment.arcAngleRad / (Math.PI * 2)) * 288));

  let solid2D: ReturnType<ManifoldToplevel['CrossSection']['ofPolygons']>;

  if (isFullRing) {
    const outer = wasm.CrossSection.circle(outerRadiusMm, 288);
    const inner = wasm.CrossSection.circle(innerRadiusMm, 288);
    solid2D = outer.subtract(inner);
    outer.delete();
    inner.delete();
  } else {
    const clearance = frame.jointClearanceMm;
    const plainSetbackAngle =
      frame.jointType !== 'dovetail'
        ? (clearance * 0.5) / frame.nailCircleRadiusMm
        : 0;
    const arcPoly = buildArcPolygon(
      innerRadiusMm,
      outerRadiusMm,
      segment.startAngleRad + plainSetbackAngle,
      segment.endAngleRad - plainSetbackAngle,
      arcSteps
    );
    solid2D = new wasm.CrossSection(arcPoly);

    if (frame.jointType === 'dovetail') {
      const { dovetailLengthMm, neckWidthMm, headWidthMm } = getJointDimensions(frame);
      const halfClr = clearance / 2;

      // Male tenon at endAngleRad (slightly smaller by halfClr per wall)
      const tenonPoly = buildDovetailTrapezoid(
        frame.nailCircleRadiusMm,
        segment.endAngleRad,
        -0.6,
        dovetailLengthMm - halfClr,
        Math.max(0.8, neckWidthMm / 2 - halfClr),
        Math.max(1.0, headWidthMm / 2 - halfClr)
      );
      const tenonCS = new wasm.CrossSection(tenonPoly);
      const withTenon = solid2D.add(tenonCS);
      solid2D.delete();
      tenonCS.delete();
      solid2D = withTenon;

      // Female mortise at startAngleRad (slightly larger by halfClr per wall)
      const mortisePoly = buildDovetailTrapezoid(
        frame.nailCircleRadiusMm,
        segment.startAngleRad,
        -0.6,
        dovetailLengthMm + halfClr * 1.2,
        neckWidthMm / 2 + halfClr,
        headWidthMm / 2 + halfClr
      );
      const mortiseCS = new wasm.CrossSection(mortisePoly);
      const withMortise = solid2D.subtract(mortiseCS);
      solid2D.delete();
      mortiseCS.delete();
      solid2D = withMortise;
    }
  }

  let base = solid2D.extrude(frame.frameThicknessMm);
  solid2D.delete();

  const nailMap = new Map<number, NailCoordinate>();
  for (const n of allNails) nailMap.set(n.number, n);

  const segmentNails: NailCoordinate[] = [];
  for (const num of segment.nailNumbers) {
    const n = nailMap.get(num);
    if (n) segmentNails.push(n);
  }

  const subtractions: Manifold[] = [];
  const additions: Manifold[] = [];

  // Type A holes or Type B posts
  if (frame.frameType === 'typeA') {
    const holeR = frame.holeDiameterMm / 2;
    const holeH = frame.throughHole
      ? frame.frameThicknessMm + 1.0
      : frame.holeDepthMm + 0.4;
    const holeZ = frame.throughHole ? -0.5 : frame.frameThicknessMm - frame.holeDepthMm;
    const protoHole = wasm.Manifold.cylinder(holeH, holeR, holeR, 20, false);

    for (const nail of segmentNails) {
      subtractions.push(protoHole.translate([nail.xMm, nail.cadYMm, holeZ]));
    }
    protoHole.delete();
  } else {
    const protoPost = createTypeBPost(wasm, frame);
    for (const nail of segmentNails) {
      additions.push(
        protoPost.translate([nail.xMm, nail.cadYMm, frame.frameThicknessMm])
      );
    }
    protoPost.delete();
  }

  // Optional mounting / backing-board screw holes (placed midway between nails, away from joints)
  if (frame.mountingHolesEnabled && frame.mountingHolesPerSegment > 0 && segmentNails.length >= 4) {
    const mHoleR = frame.mountingHoleDiameterMm / 2;
    const mProto = wasm.Manifold.cylinder(frame.frameThicknessMm + 1.0, mHoleR, mHoleR, 20, false);
    const count = Math.min(frame.mountingHolesPerSegment, Math.max(1, Math.floor(segmentNails.length / 3)));

    for (let m = 0; m < count; m++) {
      const frac = (m + 1) / (count + 1);
      const idx = Math.max(1, Math.min(segmentNails.length - 2, Math.floor(frac * (segmentNails.length - 1))));
      const a = segmentNails[idx];
      const b = segmentNails[idx + 1];
      let ang = (a.thetaRad + b.thetaRad) / 2;
      if (Math.abs(a.thetaRad - b.thetaRad) > Math.PI) {
        ang += Math.PI;
      }
      const mx = frame.nailCircleRadiusMm * Math.sin(ang);
      const my = frame.nailCircleRadiusMm * Math.cos(ang);
      subtractions.push(mProto.translate([mx, my, -0.5]));
    }
    mProto.delete();
  }

  // Engraved nail numbers & segment ID on the top surface
  if (frame.engraveNumbers && segmentNails.length > 0) {
    const engraveDepth = 0.65;
    const engraveZ = frame.frameThicknessMm - engraveDepth;
    const pinHalf =
      frame.frameType === 'typeA'
        ? frame.holeDiameterMm / 2
        : frame.postHeadDiameterMm / 2;
    const radialRimAvail = frame.frameWidthMm / 2 - pinHalf;

    if (radialRimAvail >= 2.2) {
      const pitchMm = (2 * Math.PI * frame.nailCircleRadiusMm) / frame.nailCount;
      const textHeight = Math.max(1.5, Math.min(2.6, radialRimAvail * 0.48, pitchMm * 0.34));
      const labelR = innerRadiusMm + radialRimAvail * 0.48;
      // Number every nail if pitch allows; otherwise every 5th nail to avoid crowded overlaps
      const stepLabel = pitchMm >= 6.2 ? 1 : 5;
      const allLabelPolys: SimplePolygon[] = [];

      for (let i = 0; i < segmentNails.length; i++) {
        const nail = segmentNails[i];
        if (stepLabel > 1 && nail.number % stepLabel !== 0 && nail.number !== 1) continue;
        const lx = labelR * Math.sin(nail.thetaRad);
        const ly = labelR * Math.cos(nail.thetaRad);
        // Orient text along tangent so it reads upright when viewing that arc from inside
        const rot = -nail.thetaRad;
        const polys = textToPolygons(String(nail.number), textHeight, lx, ly, rot);
        for (const p of polys) allLabelPolys.push(p);
      }

      // Segment label & direction arrow on the outer rim at midpoint of segment
      if (!isFullRing) {
        const midAng = segment.startAngleRad + segment.arcAngleRad / 2;
        const outerLabelR = outerRadiusMm - radialRimAvail * 0.48;
        const sx = outerLabelR * Math.sin(midAng);
        const sy = outerLabelR * Math.cos(midAng);
        const segText = `${segment.id} ${segment.startNailNumber}-${segment.endNailNumber}>`;
        const segPolys = textToPolygons(
          segText,
          Math.min(2.4, radialRimAvail * 0.46),
          sx,
          sy,
          -midAng
        );
        for (const p of segPolys) allLabelPolys.push(p);
      }

      if (allLabelPolys.length > 0) {
        const textCS = new wasm.CrossSection(allLabelPolys, 'Positive');
        const textSol = textCS.extrude(engraveDepth + 0.3);
        textCS.delete();
        subtractions.push(textSol.translate([0, 0, engraveZ]));
        textSol.delete();
      }
    }
  }

  // Apply additions (Type B posts)
  if (additions.length > 0) {
    const merged = wasm.Manifold.union([base, ...additions]);
    base.delete();
    for (const a of additions) a.delete();
    base = merged;
  }

  // Apply subtractions (Type A holes, mounting holes, engraved text)
  if (subtractions.length > 0) {
    const cut = wasm.Manifold.difference([base, ...subtractions]);
    base.delete();
    for (const s of subtractions) s.delete();
    base = cut;
  }

  // Optionally transform onto print bed (rotated optimally, centered at XY=0, bottom at Z=0)
  if (placeOnBed && transform) {
    const deg = (transform.rotationZRad * 180) / Math.PI;
    const rotated = base.rotate([0, 0, deg]);
    base.delete();
    const bbox = rotated.boundingBox();
    const shiftX = -(bbox.min[0] + bbox.max[0]) / 2;
    const shiftY = -(bbox.min[1] + bbox.max[1]) / 2;
    const shiftZ = -bbox.min[2];
    const placed = rotated.translate([shiftX, shiftY, shiftZ]);
    rotated.delete();
    base = placed;
  }

  return base;
}

/**
 * Build the complete undivided ring (useful for full preview or single-bed small rings).
 */
export function buildFullRingManifold(
  wasm: ManifoldToplevel,
  frame: FrameSettings,
  allNails: NailCoordinate[]
): Manifold {
  const fullSeg: SegmentDefinition = {
    id: 'FULL',
    label: 'Full Ring',
    index: 0,
    startAngleRad: 0,
    endAngleRad: Math.PI * 2,
    arcAngleRad: Math.PI * 2,
    startNailNumber: 1,
    endNailNumber: allNails.length,
    nailNumbers: allNails.map((n) => n.number),
    nailCount: allNails.length,
  };
  return buildSegmentManifold(wasm, frame, fullSeg, allNails, undefined, false);
}

/**
 * Separate Reinforcement Connector Clip:
 * A contoured splice plate with alignment/screw holes designed to bridge across
 * the underside of a segment joint for extra rigidity under high thread tension.
 */
export function buildConnectorClipManifold(
  wasm: ManifoldToplevel,
  frame: FrameSettings
): Manifold {
  const len = Math.max(26, frame.frameWidthMm * 1.8);
  const width = Math.max(10, frame.frameWidthMm * 0.85);
  const thick = 3.2;
  const holeR = Math.max(1.6, frame.mountingHoleDiameterMm / 2);

  const plate = wasm.Manifold.cube([len, width, thick], false).translate([
    -len / 2,
    -width / 2,
    0,
  ]);
  const hole1 = wasm.Manifold.cylinder(thick + 1, holeR, holeR, 20, false).translate([
    -len * 0.28,
    0,
    -0.5,
  ]);
  const hole2 = wasm.Manifold.cylinder(thick + 1, holeR, holeR, 20, false).translate([
    len * 0.28,
    0,
    -0.5,
  ]);

  const polys = textToPolygons('CLIP', 2.4, 0, 0, 0);
  let res: Manifold;
  if (polys.length > 0) {
    const cs = new wasm.CrossSection(polys, 'Positive');
    const txt = cs.extrude(0.8).translate([0, 0, thick - 0.55]);
    cs.delete();
    res = wasm.Manifold.difference([plate, hole1, hole2, txt]);
    txt.delete();
  } else {
    res = wasm.Manifold.difference([plate, hole1, hole2]);
  }
  plate.delete();
  hole1.delete();
  hole2.delete();
  return res;
}

/**
 * Calibration test bar for Type A metal nail press-fit tolerances.
 * Tests 5 hole sizes around the configured `holeDiameterMm`.
 */
export function buildNailToleranceTestManifold(
  wasm: ManifoldToplevel,
  frame: FrameSettings
): Manifold {
  const deltas = [-0.1, 0, 0.1, 0.2, 0.3];
  const spacing = Math.max(10, frame.holeDiameterMm + 7.5);
  const barLen = deltas.length * spacing + 8;
  const barW = Math.max(18, frame.frameWidthMm);
  const thick = frame.frameThicknessMm;

  const bar = wasm.Manifold.cube([barLen, barW, thick], false).translate([
    -barLen / 2,
    -barW / 2,
    0,
  ]);
  const cuts: Manifold[] = [];

  for (let i = 0; i < deltas.length; i++) {
    const d = Math.max(0.8, frame.holeDiameterMm + deltas[i]);
    const x = -((deltas.length - 1) * spacing) / 2 + i * spacing;
    const hH = frame.throughHole ? thick + 1 : frame.holeDepthMm + 0.4;
    const hZ = frame.throughHole ? -0.5 : thick - frame.holeDepthMm;
    cuts.push(
      wasm.Manifold.cylinder(hH, d / 2, d / 2, 24, false).translate([x, 2.2, hZ])
    );

    const labelPolys = textToPolygons(d.toFixed(1), 2.3, x, -barW * 0.26, 0);
    if (labelPolys.length > 0) {
      const cs = new wasm.CrossSection(labelPolys, 'Positive');
      const txt = cs.extrude(0.9).translate([0, 0, thick - 0.65]);
      cs.delete();
      cuts.push(txt);
    }
  }

  const out = wasm.Manifold.difference([bar, ...cuts]);
  bar.delete();
  for (const c of cuts) c.delete();
  return out;
}

/**
 * Calibration test bar for Type B integrated printed posts to verify physical
 * FDM layer adhesion and string-tension strength.
 */
export function buildPostStrengthTestManifold(
  wasm: ManifoldToplevel,
  frame: FrameSettings
): Manifold {
  const spacing = 14;
  const barLen = 3 * spacing + 10;
  const barW = Math.max(18, frame.frameWidthMm);
  const thick = frame.frameThicknessMm;

  const bar = wasm.Manifold.cube([barLen, barW, thick], false).translate([
    -barLen / 2,
    -barW / 2,
    0,
  ]);
  const protoPost = createTypeBPost(wasm, frame);
  const posts: Manifold[] = [];
  for (let i = 0; i < 3; i++) {
    const x = -spacing + i * spacing;
    posts.push(protoPost.translate([x, 0, thick]));
  }
  protoPost.delete();

  const joined = wasm.Manifold.union([bar, ...posts]);
  bar.delete();
  for (const p of posts) p.delete();

  const labelPolys = textToPolygons('POST TEST', 2.2, 0, -barW * 0.34, 0);
  if (labelPolys.length > 0) {
    const cs = new wasm.CrossSection(labelPolys, 'Positive');
    const txt = cs.extrude(0.9).translate([0, 0, thick - 0.65]);
    cs.delete();
    const res = wasm.Manifold.difference([joined, txt]);
    joined.delete();
    txt.delete();
    return res;
  }
  return joined;
}
