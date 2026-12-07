export type LengthUnit = 'mm' | 'cm' | 'in';
export type SizeMeasureMode = 'radius' | 'diameter';
export type FrameType = 'typeA' | 'typeB';
export type PostShape = 'round' | 'chamfered' | 'hex';
export type JointType = 'plain' | 'dovetail' | 'connector';
export type ProjectStatus = 'Draft' | 'Generated' | 'Ready to Print' | 'In Progress' | 'Completed';

export type NavTab =
  | 'new-project'
  | 'my-projects'
  | 'image-editor'
  | 'generator'
  | 'frame-designer'
  | 'build-mode'
  | 'export-center';

export interface ImageProcessingSettings {
  zoom: number;          // 0.25 .. 4.0
  panX: number;          // -1 .. 1 normalized to circle radius
  panY: number;          // -1 .. 1 normalized to circle radius
  rotationDeg: number;   // -180 .. 180
  flipH: boolean;
  flipV: boolean;
  brightness: number;    // -100 .. 100
  contrast: number;      // -100 .. 100
  sharpness: number;     // 0 .. 100
  gamma: number;         // 0.2 .. 3.0
  thresholdEnabled: boolean;
  threshold: number;     // 0 .. 255
  invert: boolean;
  backgroundWhitening: number; // 0 .. 100
  backgroundRemoval: boolean;
  backgroundRemovalSensitivity: number; // 0 .. 100
}

export interface FrameSettings {
  // Ring size (internal canonical value is always nailCircleRadiusMm)
  unit: LengthUnit;
  sizeMode: SizeMeasureMode;
  nailCircleRadiusMm: number; // Default: 355.6 mm (14 inches)

  // Frame cross-section
  frameWidthMm: number;       // Default: 18 mm
  frameThicknessMm: number;   // Default: 8 mm
  nailCount: number;          // Default: 240

  // Frame type
  frameType: FrameType;       // 'typeA' | 'typeB'

  // Type A: Nail Insert Frame
  nailDiameterMm: number;     // Default: 1.5 mm
  holeDiameterMm: number;     // Default: 1.7 mm
  holeDepthMm: number;        // Default: 5 mm
  holeClearanceMm: number;    // Default: 0.2 mm
  throughHole: boolean;       // Default: false (blind hole)
  nailHeightAboveFrameMm: number; // Default: 10 mm

  // Type B: Integrated Printed Posts
  postDiameterMm: number;     // Default: 3.0 mm
  postHeightMm: number;       // Default: 10.0 mm
  postHeadDiameterMm: number; // Default: 4.5 mm
  postHeadHeightMm: number;   // Default: 1.5 mm
  rootFilletMm: number;       // Default: 1.0 mm
  postShape: PostShape;       // Default: 'round'

  // Bed & Segmentation
  bedXMm: number;             // Default: 220 mm
  bedYMm: number;             // Default: 220 mm
  safetyMarginMm: number;     // Default: 5 mm (usable: 210 x 210 mm)
  jointType: JointType;       // Default: 'dovetail'
  jointClearanceMm: number;   // Default: 0.2 mm
  engraveNumbers: boolean;    // Default: true

  // Reinforcement & Mounting
  mountingHolesEnabled: boolean; // Default: true
  mountingHoleDiameterMm: number; // Default: 4.0 mm
  mountingHolesPerSegment: number; // Default: 2
  includeReinforcementClip: boolean; // Default: true
  materialDensityGPerCm3: number; // PLA ~1.24 g/cm^3
  infillRatio: number;        // 0.15 .. 1.0 (e.g. 0.25)
}

export interface GenerationSettings {
  nailCount: number;          // Must stay synchronized with FrameSettings.nailCount
  targetLines: number;        // Default: 3000
  threadColor: string;        // Default: '#111827'
  backgroundColor: string;    // Default: '#ffffff'
  threadDiameterMm: number;   // Default: 0.35 mm
  lineOpacity: number;        // 0.05 .. 1.0, Default: 0.22
  minNailDistance: number;    // Minimum index gap around ring, Default: 12
  maxEdgeRepetition: number;  // Max times same undirected nail pair can repeat, Default: 2
  startingNail: number;       // 1-indexed nail (1..N), Default: 1
  contrastWeight: number;     // 0.5 .. 2.0, Default: 1.15
  edgeDetailWeight: number;   // 0.0 .. 1.0, Default: 0.25
  resolution: number;         // Working matrix size in px, Default: 500
}

export interface PreviewSettings {
  activeLines: number;        // Prefix length locked for build & export
  mode: 'simulation' | 'original' | 'processed' | 'side-by-side' | 'overlay' | 'residual';
  zoom: number;
}

export interface NailCoordinate {
  index: number;      // 0 .. N-1
  number: number;     // 1 .. N (global number, 1 at 12 o'clock, clockwise)
  thetaRad: number;   // 2 * PI * index / N
  xMm: number;        // R * sin(theta)
  yMm: number;        // -R * cos(theta) (Canvas Y-down convention from spec)
  cadYMm: number;     // R * cos(theta) (Right-handed 3D CAD Y-up convention)
  clockLabel: string; // e.g. "12:00", "9:36"
  segmentId?: string; // e.g. "A", "B"
}

export interface SegmentDefinition {
  id: string;                 // "A", "B", ...
  label: string;              // "Segment A"
  index: number;              // 0, 1, ...
  startAngleRad: number;      // Start boundary angle (between nails)
  endAngleRad: number;        // End boundary angle (between nails)
  arcAngleRad: number;        // Angular span
  startNailNumber: number;    // 1-indexed first nail in this segment
  endNailNumber: number;      // 1-indexed last nail in this segment
  nailNumbers: number[];      // Global nail numbers inside this segment
  nailCount: number;
}

export interface SegmentTransform {
  segmentId: string;
  rotationZRad: number;       // Optimal rotation on print bed
  translateXMm: number;       // Shift to place centered in usable bed with Z=0 bottom
  translateYMm: number;
  translateZMm: number;
  bedWidthMm: number;         // Bounding box X on print bed
  bedLengthMm: number;        // Bounding box Y on print bed
  bedHeightMm: number;        // Bounding box Z height
  fitsBuildPlate: boolean;
}

export interface ThreadConfig {
  wrapPerNailMm: number;      // Extra thread consumed per nail wrap
  knotAllowanceMm: number;    // Start + end tie-off allowance
  wastePercent: number;       // Default 12% (10-15% recommended)
  spoolLengthMeters: number;  // Default 100 m
}

export interface SpoolChangeRecord {
  id: string;
  stepIndex: number;          // 1-based step number where spool was changed
  note: string;
  createdAt: string;
}

export interface ThreadLengthSummary {
  straightLengthMm: number;
  wrapLengthMm: number;
  knotAllowanceMm: number;
  subtotalMm: number;
  wasteBufferMm: number;
  totalWithBufferMm: number;
  totalMeters: number;
  totalFeet: number;
  recommendedSpoolMeters: number;
  estimatedSpools: number;
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  field: string;
  message: string;
}

export interface ProjectData {
  id: string;
  name: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;

  // Image assets (Data URLs for reliable persistence in IndexedDB & JSON export)
  originalImageDataUrl: string | null;
  processedImageDataUrl: string | null;
  thumbnailDataUrl: string | null;

  imageSettings: ImageProcessingSettings;
  frameSettings: FrameSettings;
  generationSettings: GenerationSettings;
  previewSettings: PreviewSettings;
  threadConfig: ThreadConfig;

  // Computed/generated outputs
  stringSequence: number[];     // Continuous 1-indexed nail numbers [1, 87, 193, ...]
  generationStale: boolean;
  generationMetrics?: {
    rmse: number;
    mae: number;
    elapsedMs: number;
    generatedAt: string;
  };

  // Build Mode state
  currentBuildStep: number;     // 0 .. activeLineCount - 1
  completedSteps: number;       // Number of completed lines
  spoolChanges: SpoolChangeRecord[];
}
