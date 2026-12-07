import type {
  FrameSettings,
  GenerationSettings,
  ImageProcessingSettings,
  PreviewSettings,
  ProjectData,
  ProjectStatus,
  ThreadConfig,
} from './types';

export const CURRENT_SCHEMA_VERSION = 1;

export function createDefaultImageSettings(): ImageProcessingSettings {
  return {
    zoom: 1,
    panX: 0,
    panY: 0,
    rotationDeg: 0,
    flipH: false,
    flipV: false,
    brightness: 0,
    contrast: 15,
    sharpness: 15,
    gamma: 1.0,
    thresholdEnabled: false,
    threshold: 128,
    invert: false,
    backgroundWhitening: 10,
    backgroundRemoval: false,
    backgroundRemovalSensitivity: 28,
  };
}

export function createDefaultFrameSettings(): FrameSettings {
  return {
    unit: 'in',
    sizeMode: 'radius',
    nailCircleRadiusMm: 355.6, // 14 inches -> 711.2 mm diameter
    frameWidthMm: 18,
    frameThicknessMm: 8,
    nailCount: 240,
    frameType: 'typeA',

    // Type A defaults
    nailDiameterMm: 1.5,
    holeDiameterMm: 1.7,
    holeDepthMm: 5,
    holeClearanceMm: 0.2,
    throughHole: false,
    nailHeightAboveFrameMm: 10,

    // Type B defaults
    postDiameterMm: 3.0,
    postHeightMm: 10.0,
    postHeadDiameterMm: 4.5,
    postHeadHeightMm: 1.5,
    rootFilletMm: 1.0,
    postShape: 'round',

    // Bed & Segmentation defaults (220x220 bed, 5mm margin -> 210x210 usable)
    bedXMm: 220,
    bedYMm: 220,
    safetyMarginMm: 5,
    jointType: 'dovetail',
    jointClearanceMm: 0.2,
    engraveNumbers: true,

    // Reinforcement & material
    mountingHolesEnabled: true,
    mountingHoleDiameterMm: 4.0,
    mountingHolesPerSegment: 2,
    includeReinforcementClip: true,
    materialDensityGPerCm3: 1.24,
    infillRatio: 0.25,
  };
}

export function createDefaultGenerationSettings(): GenerationSettings {
  return {
    nailCount: 240,
    targetLines: 3000,
    threadColor: '#111827',
    backgroundColor: '#ffffff',
    threadDiameterMm: 0.35,
    lineOpacity: 0.22,
    minNailDistance: 12,
    maxEdgeRepetition: 2,
    startingNail: 1,
    contrastWeight: 1.15,
    edgeDetailWeight: 0.25,
    resolution: 500,
  };
}

export function createDefaultPreviewSettings(): PreviewSettings {
  return {
    activeLines: 3000,
    mode: 'simulation',
    zoom: 1,
  };
}

export function createDefaultThreadConfig(): ThreadConfig {
  return {
    wrapPerNailMm: 0, // 0 = auto-compute from nail/post diameter
    knotAllowanceMm: 300,
    wastePercent: 12,
    spoolLengthMeters: 100,
  };
}

export function generateProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createNewProject(name = 'Untitled Ring Art'): ProjectData {
  const now = new Date().toISOString();
  return {
    id: generateProjectId(),
    name,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    status: 'Draft',
    originalImageDataUrl: null,
    processedImageDataUrl: null,
    thumbnailDataUrl: null,
    imageSettings: createDefaultImageSettings(),
    frameSettings: createDefaultFrameSettings(),
    generationSettings: createDefaultGenerationSettings(),
    previewSettings: createDefaultPreviewSettings(),
    threadConfig: createDefaultThreadConfig(),
    stringSequence: [],
    generationStale: false,
    currentBuildStep: 0,
    completedSteps: 0,
    spoolChanges: [],
  };
}

export function deriveProjectStatus(project: ProjectData): ProjectStatus {
  const activeLines = Math.min(
    project.previewSettings.activeLines,
    Math.max(0, project.stringSequence.length - 1)
  );
  if (activeLines === 0) {
    return 'Draft';
  }
  if (project.completedSteps >= activeLines && activeLines > 0) {
    return 'Completed';
  }
  if (project.completedSteps > 0 || project.currentBuildStep > 0) {
    return 'In Progress';
  }
  return project.status === 'Ready to Print' ? 'Ready to Print' : 'Generated';
}

export function getActiveSequence(project: ProjectData): number[] {
  if (project.stringSequence.length < 2) return [];
  const maxLines = project.stringSequence.length - 1;
  const activeLines = Math.max(1, Math.min(project.previewSettings.activeLines, maxLines));
  return project.stringSequence.slice(0, activeLines + 1);
}

export function validateProjectImport(raw: unknown): { project?: ProjectData; error?: string } {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Invalid project JSON: expected an object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !obj.frameSettings || !obj.generationSettings) {
    return { error: 'Invalid project JSON: missing required project fields.' };
  }
  const base = createNewProject(obj.name);
  const merged: ProjectData = {
    ...base,
    ...(obj as Partial<ProjectData>),
    id: typeof obj.id === 'string' && obj.id ? obj.id : generateProjectId(),
    imageSettings: {
      ...base.imageSettings,
      ...((obj.imageSettings as Partial<ImageProcessingSettings>) || {}),
    },
    frameSettings: {
      ...base.frameSettings,
      ...((obj.frameSettings as Partial<FrameSettings>) || {}),
    },
    generationSettings: {
      ...base.generationSettings,
      ...((obj.generationSettings as Partial<GenerationSettings>) || {}),
    },
    previewSettings: {
      ...base.previewSettings,
      ...((obj.previewSettings as Partial<PreviewSettings>) || {}),
    },
    threadConfig: {
      ...base.threadConfig,
      ...((obj.threadConfig as Partial<ThreadConfig>) || {}),
    },
    stringSequence: Array.isArray(obj.stringSequence) ? (obj.stringSequence as number[]) : [],
    spoolChanges: Array.isArray(obj.spoolChanges) ? (obj.spoolChanges as ProjectData['spoolChanges']) : [],
  };
  merged.status = deriveProjectStatus(merged);
  return { project: merged };
}
