import { computeNailSpacingMetrics } from './nails';
import type { FrameSettings, GenerationSettings, ValidationIssue } from './types';

export function validateFrameSettings(frame: FrameSettings): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!Number.isFinite(frame.nailCircleRadiusMm) || frame.nailCircleRadiusMm < 40) {
    issues.push({
      severity: 'error',
      code: 'INVALID_RADIUS',
      field: 'nailCircleRadiusMm',
      message: 'Nail circle radius must be at least 40 mm (80 mm diameter).',
    });
  } else if (frame.nailCircleRadiusMm > 1500) {
    issues.push({
      severity: 'error',
      code: 'RADIUS_TOO_LARGE',
      field: 'nailCircleRadiusMm',
      message: 'Nail circle radius cannot exceed 1500 mm (3000 mm diameter).',
    });
  }

  if (!Number.isFinite(frame.frameWidthMm) || frame.frameWidthMm < 6) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FRAME_WIDTH',
      field: 'frameWidthMm',
      message: 'Frame width must be at least 6 mm for structural integrity and joints.',
    });
  } else if (frame.frameWidthMm >= frame.nailCircleRadiusMm * 1.5) {
    issues.push({
      severity: 'error',
      code: 'FRAME_WIDTH_EXCEEDS_RADIUS',
      field: 'frameWidthMm',
      message: 'Frame width is too large relative to the nail circle radius (inner radius would collapse).',
    });
  }

  if (!Number.isFinite(frame.frameThicknessMm) || frame.frameThicknessMm < 3) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FRAME_THICKNESS',
      field: 'frameThicknessMm',
      message: 'Frame thickness must be at least 3 mm.',
    });
  }

  if (!Number.isInteger(frame.nailCount) || frame.nailCount < 12 || frame.nailCount > 720) {
    issues.push({
      severity: 'error',
      code: 'INVALID_NAIL_COUNT',
      field: 'nailCount',
      message: 'Nail count must be an integer between 12 and 720.',
    });
  }

  if (frame.frameType === 'typeA') {
    if (frame.nailDiameterMm <= 0 || frame.holeDiameterMm <= 0) {
      issues.push({
        severity: 'error',
        code: 'INVALID_HOLE_DIAMETER',
        field: 'holeDiameterMm',
        message: 'Nail and hole diameters must be positive.',
      });
    }
    if (frame.holeDiameterMm >= frame.frameWidthMm - 3) {
      issues.push({
        severity: 'error',
        code: 'HOLE_TOO_WIDE_FOR_FRAME',
        field: 'holeDiameterMm',
        message: 'Hole diameter leaves less than 1.5 mm wall on each side of the frame.',
      });
    }
    if (!frame.throughHole && (frame.holeDepthMm <= 0 || frame.holeDepthMm >= frame.frameThicknessMm - 0.8)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_HOLE_DEPTH',
        field: 'holeDepthMm',
        message: 'Blind hole depth must be positive and leave at least 0.8 mm bottom floor thickness.',
      });
    }
  } else {
    if (frame.postDiameterMm < 1.2) {
      issues.push({
        severity: 'error',
        code: 'POST_TOO_THIN',
        field: 'postDiameterMm',
        message: 'Printed post diameter should be at least 1.2 mm for FDM printing.',
      });
    }
    if (frame.postHeightMm < 3) {
      issues.push({
        severity: 'error',
        code: 'POST_TOO_SHORT',
        field: 'postHeightMm',
        message: 'Printed post height must be at least 3 mm.',
      });
    }
    if (frame.postHeadDiameterMm < frame.postDiameterMm) {
      issues.push({
        severity: 'error',
        code: 'POST_HEAD_SMALLER_THAN_SHAFT',
        field: 'postHeadDiameterMm',
        message: 'Post head diameter must be >= post shaft diameter to retain thread.',
      });
    }
    if (frame.postDiameterMm >= frame.frameWidthMm - 3) {
      issues.push({
        severity: 'error',
        code: 'POST_TOO_WIDE_FOR_FRAME',
        field: 'postDiameterMm',
        message: 'Post diameter leaves insufficient radial rim width on the frame.',
      });
    }
  }

  const usableX = frame.bedXMm - 2 * frame.safetyMarginMm;
  const usableY = frame.bedYMm - 2 * frame.safetyMarginMm;
  if (frame.bedXMm < 60 || frame.bedYMm < 60 || usableX < 40 || usableY < 40) {
    issues.push({
      severity: 'error',
      code: 'INVALID_BUILD_PLATE',
      field: 'bedXMm',
      message: 'Usable build plate (bed size minus 2 × safety margin) must be at least 40 × 40 mm.',
    });
  }

  if (frame.jointClearanceMm < 0 || frame.jointClearanceMm > 1.0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_JOINT_CLEARANCE',
      field: 'jointClearanceMm',
      message: 'Joint clearance must be between 0 and 1.0 mm.',
    });
  }

  if (frame.mountingHolesEnabled && frame.mountingHoleDiameterMm >= frame.frameWidthMm - 4) {
    issues.push({
      severity: 'error',
      code: 'MOUNTING_HOLE_TOO_LARGE',
      field: 'mountingHoleDiameterMm',
      message: 'Mounting hole diameter is too wide for the current frame width.',
    });
  }

  // Structural & printability warnings
  const spacing = computeNailSpacingMetrics(frame);
  if (spacing.netClearanceMm < 0.8) {
    issues.push({
      severity: 'error',
      code: 'NAILS_OVERLAPPING',
      field: 'nailCount',
      message: `Adjacent pins/holes collide or have < 0.8 mm wall (${spacing.netClearanceMm.toFixed(2)} mm clearance).`,
    });
  } else if (spacing.tooDenseWarning) {
    issues.push({
      severity: 'warning',
      code: 'NAILS_DENSE',
      field: 'nailCount',
      message: spacing.tooDenseWarning,
    });
  }

  if (spacing.labelSpaceWarning) {
    issues.push({
      severity: 'warning',
      code: 'LABEL_SPACE_TIGHT',
      field: 'engraveNumbers',
      message: spacing.labelSpaceWarning,
    });
  }

  if (frame.nailCircleRadiusMm >= 250 && frame.frameThicknessMm < 10) {
    issues.push({
      severity: 'warning',
      code: 'LARGE_RING_TENSION_WARNING',
      field: 'frameThicknessMm',
      message:
        'Large ring (>= 500 mm diameter): cumulative tension from thousands of thread wraps can warp unsupported 3D-printed arcs. Enable backing mounting holes or reinforcement clips and mount to a rigid board.',
    });
  }

  if (frame.frameType === 'typeB') {
    issues.push({
      severity: 'warning',
      code: 'POST_STRENGTH_NOTE',
      field: 'frameType',
      message:
        'Printed Type B posts rely on FDM layer adhesion; print the Post Strength Calibration Test piece and physically test tension before committing a full ring.',
    });
  }

  return issues;
}

export function validateGenerationSettings(gen: GenerationSettings): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!Number.isInteger(gen.targetLines) || gen.targetLines < 10 || gen.targetLines > 20000) {
    issues.push({
      severity: 'error',
      code: 'INVALID_LINE_COUNT',
      field: 'targetLines',
      message: 'Target line count must be between 10 and 20,000.',
    });
  }
  if (gen.startingNail < 1 || gen.startingNail > gen.nailCount) {
    issues.push({
      severity: 'error',
      code: 'INVALID_STARTING_NAIL',
      field: 'startingNail',
      message: `Starting nail must be between 1 and ${gen.nailCount}.`,
    });
  }
  if (gen.minNailDistance < 1 || gen.minNailDistance >= Math.floor(gen.nailCount / 2)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_MIN_DISTANCE',
      field: 'minNailDistance',
      message: 'Minimum nail distance must be between 1 and N/2 - 1.',
    });
  }
  if (gen.lineOpacity <= 0 || gen.lineOpacity > 1) {
    issues.push({
      severity: 'error',
      code: 'INVALID_OPACITY',
      field: 'lineOpacity',
      message: 'Line opacity must be > 0 and <= 1.',
    });
  }
  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}
