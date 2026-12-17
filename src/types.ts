export type SectionId = 'strings' | 'woodwinds' | 'percussion' | 'brass';
export type FocusTarget = SectionId | 'tutti';
export type PieceId = 'cinema' | 'pastoral' | 'nocturne';

export interface SectionState {
  id: SectionId;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  /** 0..1 persistent section dynamics (volume) */
  volume: number;
  /** 0..1 persistent pitch register (0 = low bass/cello, 1 = high soaring melody) */
  pitch: number;
  /** 0..1 persistent tone brightness (0 = dark mellow velvet, 1 = bright sparkling brilliance) */
  tone: number;
  /** 0..1 live note pulse intensity for stage animation */
  pulse: number;
  /** Current last played note name (e.g. "D4", "A5") */
  lastNote: string;
}

export interface BatonPoint {
  x: number; // 0..1 screen coords
  y: number;
  t: number;
}

export interface ConductorState {
  cameraActive: boolean;
  faceDetected: boolean;
  handsDetected: boolean;
  /** Continuous mirrored gaze/head yaw: -1 (far left) .. 0 (center) .. +1 (far right) */
  gazeX: number;
  /** Active focused section (or 'tutti' for full orchestra) */
  focus: FocusTarget;
  /** Right hand (Baton): 0 (low) .. 1 (high) -> Pitch Register */
  batonHeight: number;
  /** Right hand screen position for glowing baton trail */
  batonPos: { x: number; y: number; visible: boolean };
  /** Right hand conducting sweep energy 0..1 -> drives Tempo */
  batonEnergy: number;
  /** True on frames with a sharp conducting beat accent */
  beatAccent: boolean;
  batonTrail: BatonPoint[];
  /** Left hand (Expression): 0 (low hush) .. 1 (high fortissimo) -> Dynamics */
  exprHeight: number;
  /** Left hand horizontal openness 0..1 -> Tone Brightness */
  toneOpenness: number;
  exprPos: { x: number; y: number; visible: boolean };
  /** Preview dots for PiP */
  facePreview: { noseX: number; noseY: number; yaw: number } | null;
  statusText: string;
  error: string | null;
}

export interface PieceDef {
  id: PieceId;
  name: string;
  subtitle: string;
  keyLabel: string;
  baseBpm: number;
  /** MIDI scale notes across octaves for melodic phrases */
  scale: number[];
  /** Chord progression: array of MIDI root + intervals */
  chords: Array<{ name: string; notes: number[]; bass: number }>;
}

export const SECTION_ORDER: SectionId[] = ['strings', 'woodwinds', 'percussion', 'brass'];
