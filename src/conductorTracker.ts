import {
  FaceLandmarker,
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { type BatonPoint, type ConductorState, type FocusTarget } from './types';
import { PlayerLock, visible } from './playerLock';

export class ConductorTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private poseLandmarker: PoseLandmarker | null = null;
  private readonly player = new PlayerLock();
  private readonly face = new PlayerLock();
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private loading = false;
  private lastVideoTime = -1;
  private hasNewVideoFrame = false;
  private vfcHandle: number | null = null;
  private slowFaceGpuFrames = 0;
  private slowPoseGpuFrames = 0;
  private lastTs = 0;
  private frameParity = 0;
  private lastPoseMs = 0;
  private lastFaceMs = 0;
  private faceErrors = 0;
  private poseErrors = 0;
  private faceDelegate: 'GPU' | 'CPU' = 'GPU';
  private poseDelegate: 'GPU' | 'CPU' = 'GPU';

  // Gaze calibration baseline
  private gazeOffset = 0;
  private smoothGaze = 0;
  private currentFocus: FocusTarget = 'tutti';
  private manualFocusLock: FocusTarget | null = null;

  // Conductor hands smoothed state
  private smoothBatonH = 0.55;
  private smoothBatonX = 0.65;
  private smoothBatonY = 0.5;
  private prevBatonX = 0.65;
  private prevBatonY = 0.5;
  private smoothEnergy = 0.35;
  private lastAccentMs = 0;
  private batonTrail: BatonPoint[] = [];

  private smoothExprH = 0.6;
  private smoothTone = 0.55;
  private smoothExprX = 0.35;
  private smoothExprY = 0.5;

  // Mouse fallback controls when camera is off
  private mouseActive = false;
  private mouseX = 0.5;
  private mouseY = 0.45;
  private mouseDragging = false;
  private prevMousePos = { x: 0.5, y: 0.45 };

  private state: ConductorState = {
    cameraActive: false,
    faceDetected: false,
    handsDetected: false,
    gazeX: 0,
    focus: 'tutti',
    batonHeight: 0.55,
    batonPos: { x: 0.65, y: 0.5, visible: false },
    batonEnergy: 0.35,
    beatAccent: false,
    batonTrail: [],
    exprHeight: 0.6,
    toneOpenness: 0.55,
    exprPos: { x: 0.35, y: 0.5, visible: false },
    facePreview: null,
    statusText: 'Enable webcam to conduct with gaze & hands — or move mouse across sections!',
    error: null,
  };

  public getState(): ConductorState {
    return this.state;
  }

  public setManualFocus(focus: FocusTarget | null): void {
    this.manualFocusLock = focus;
    if (focus) {
      this.currentFocus = focus;
      this.state.focus = focus;
    }
  }

  public recenterGaze(): void {
    // Capture current raw gaze bias as new neutral center
    this.gazeOffset = clamp(this.gazeOffset + this.smoothGaze * 0.48, -0.45, 0.45);
    this.smoothGaze = 0;
  }

  public onMouseMove(nx: number, ny: number): void {
    this.mouseActive = true;
    this.mouseX = clamp(nx, 0, 1);
    this.mouseY = clamp(ny, 0, 1);
  }

  public onMouseDown(nx: number, ny: number): void {
    this.mouseDragging = true;
    this.mouseX = clamp(nx, 0, 1);
    this.mouseY = clamp(ny, 0, 1);
    this.prevMousePos = { x: this.mouseX, y: this.mouseY };
  }

  public onMouseUp(): void {
    this.mouseDragging = false;
  }

  private async loadFaceModel(forceCpu = false): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const vision = await FilesetResolver.forVisionTasks(`${base}wasm`);
    if (this.faceLandmarker) {
      try {
        this.faceLandmarker.close();
      } catch {
        // ignore
      }
      this.faceLandmarker = null;
    }
    const build = async (delegate: 'GPU' | 'CPU') => {
      this.faceDelegate = delegate;
      return FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${base}models/face_landmarker.task`,
          delegate,
        },
        runningMode: 'VIDEO',
        numFaces: 2,
        minFaceDetectionConfidence: 0.35,
        minFacePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    };
    const isFirefox = /firefox/i.test(navigator.userAgent);
    if (forceCpu || isFirefox) {
      this.faceLandmarker = await build('CPU');
    } else {
      try {
        this.faceLandmarker = await build('GPU');
      } catch {
        this.faceLandmarker = await build('CPU');
      }
    }
    this.faceErrors = 0;
    this.slowFaceGpuFrames = 0;
  }

  private async loadPoseModel(forceCpu = false): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const vision = await FilesetResolver.forVisionTasks(`${base}wasm`);
    if (this.poseLandmarker) {
      try {
        this.poseLandmarker.close();
      } catch {
        // ignore
      }
      this.poseLandmarker = null;
    }
    const build = async (delegate: 'GPU' | 'CPU') => {
      this.poseDelegate = delegate;
      return PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${base}models/pose_landmarker_lite.task`,
          delegate,
        },
        runningMode: 'VIDEO',
        numPoses: 2,
        minPoseDetectionConfidence: 0.32,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    };
    const isFirefox = /firefox/i.test(navigator.userAgent);
    if (forceCpu || isFirefox) {
      this.poseLandmarker = await build('CPU');
    } else {
      try {
        this.poseLandmarker = await build('GPU');
      } catch {
        this.poseLandmarker = await build('CPU');
      }
    }
    this.poseErrors = 0;
    this.slowPoseGpuFrames = 0;
  }

  public async startWebcam(videoEl: HTMLVideoElement): Promise<boolean> {
    if (this.loading) return false;
    this.loading = true;
    this.videoEl = videoEl;
    this.state.error = null;
    this.state.statusText = 'Requesting webcam & loading Face + Pose AI...';

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam API unavailable in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 540 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      });

      this.stream = stream;
      videoEl.srcObject = stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      await videoEl.play();

      // Keep the preview and normalized overlay in the same camera coordinates.
      videoEl.parentElement!.style.aspectRatio = `${videoEl.videoWidth} / ${videoEl.videoHeight}`;
      this.startVideoFramePump(videoEl);
      this.state.cameraActive = true;

      await this.loadFaceModel();
      await this.loadPoseModel();
      this.gazeOffset = 0;
      this.manualFocusLock = null;
      this.state.statusText = 'Maestro live! Look left/right at sections & conduct with both hands!';
      return true;
    } catch (err) {
      this.stopWebcam();
      const msg = err instanceof Error ? err.message : String(err);
      this.state.error = msg;
      this.state.statusText = `Camera unavailable: ${msg}`;
      return false;
    } finally {
      this.loading = false;
    }
  }

  private startVideoFramePump(videoEl: HTMLVideoElement): void {
    this.stopVideoFramePump();
    this.player.reset();
    this.face.reset();
    this.lastVideoTime = -1;
    this.lastPoseMs = this.lastFaceMs = 0;
    this.hasNewVideoFrame = false;
    const vAny = videoEl as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (typeof vAny.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        this.hasNewVideoFrame = true;
        if (this.videoEl === videoEl && this.stream) {
          this.vfcHandle = vAny.requestVideoFrameCallback!(onFrame);
        }
      };
      this.vfcHandle = vAny.requestVideoFrameCallback(onFrame);
    }
  }

  private stopVideoFramePump(): void {
    if (this.vfcHandle !== null && this.videoEl) {
      const vAny = this.videoEl as HTMLVideoElement & {
        cancelVideoFrameCallback?: (handle: number) => void;
      };
      if (typeof vAny.cancelVideoFrameCallback === 'function') {
        try {
          vAny.cancelVideoFrameCallback(this.vfcHandle);
        } catch {
          // ignore
        }
      }
    }
    this.vfcHandle = null;
    this.hasNewVideoFrame = false;
  }

  public stopWebcam(): void {
    this.stopVideoFramePump();
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.videoEl) this.videoEl.srcObject = null;
    this.state.cameraActive = false;
    this.state.faceDetected = false;
    this.state.handsDetected = false;
    this.state.facePreview = null;
    this.state.batonPos.visible = false;
    this.state.exprPos.visible = false;
    this.state.statusText = 'Camera off — move mouse across sections & drag up/down to conduct!';
  }

  public update(dt: number, nowMs: number): ConductorState {
    const nowSec = nowMs / 1000;
    this.state.beatAccent = false;

    while (this.batonTrail.length > 0 && nowSec - this.batonTrail[0].t > 0.35) {
      this.batonTrail.shift();
    }

    if (
      !this.state.cameraActive ||
      !this.videoEl ||
      this.videoEl.readyState < 2 ||
      this.videoEl.videoWidth <= 0 ||
      this.videoEl.videoHeight <= 0
    ) {
      this.updateMouseFallback(dt, nowSec, nowMs);
      this.state.batonTrail = this.batonTrail;
      return this.state;
    }

    if (nowMs - this.lastPoseMs > 250) this.clearHands();
    if (nowMs - this.lastFaceMs > 250) {
      this.state.faceDetected = false;
      this.state.facePreview = null;
    }
    const vTime = this.videoEl.currentTime;
    const usesVfc = this.vfcHandle !== null;
    const shouldInfer = usesVfc
      ? this.hasNewVideoFrame
      : vTime !== this.lastVideoTime;

    if (shouldInfer) {
      this.hasNewVideoFrame = false;
      this.lastVideoTime = vTime;
      const ts = Math.max(this.lastTs + 1, Math.floor(nowMs));
      this.lastTs = ts;

      // Alternate face and pose work, timing each model separately.
      this.frameParity = (this.frameParity + 1) % 2;

      if (this.frameParity === 0 && this.faceLandmarker) {
        try {
          const t0 = performance.now();
          const fRes = this.faceLandmarker.detectForVideo(this.videoEl, ts);
          const faceMs = performance.now() - t0;
          this.faceErrors = 0;
          if (this.faceDelegate === 'GPU') {
            if (faceMs > 140) {
              this.slowFaceGpuFrames += 1;
              if (this.slowFaceGpuFrames >= 25) {
                this.slowFaceGpuFrames = 0;
                void this.loadFaceModel(true);
              }
            } else {
              this.slowFaceGpuFrames = 0;
            }
          }
          const face = this.face.select(fRes.faceLandmarks, nowMs, 'face');
          if (face) {
            const faceDt = Math.min(0.15, (nowMs - this.lastFaceMs) / 1000);
            this.lastFaceMs = nowMs;
            this.processFaceGaze(face, faceDt);
          } else {
            this.state.faceDetected = false;
            this.state.facePreview = null;
          }
        } catch (err) {
          this.faceErrors += 1;
          console.warn('Maestro Face error:', err);
          if (this.faceErrors >= 3 && this.faceDelegate === 'GPU') {
            void this.loadFaceModel(true);
          }
        }
      } else if (this.poseLandmarker) {
        try {
          const t0 = performance.now();
          const pRes = this.poseLandmarker.detectForVideo(this.videoEl, ts);
          const poseMs = performance.now() - t0;
          this.poseErrors = 0;
          if (this.poseDelegate === 'GPU') {
            if (poseMs > 140) {
              this.slowPoseGpuFrames += 1;
              if (this.slowPoseGpuFrames >= 25) {
                this.slowPoseGpuFrames = 0;
                void this.loadPoseModel(true);
              }
            } else {
              this.slowPoseGpuFrames = 0;
            }
          }
          const pose = this.player.select(pRes.landmarks, nowMs, 'pose');
          if (pose) {
            const poseDt = Math.min(0.15, (nowMs - this.lastPoseMs) / 1000);
            this.lastPoseMs = nowMs;
            this.processConductorArms(pose, poseDt, nowMs, nowSec);
          } else {
            this.clearHands();
          }
        } catch (err) {
          this.poseErrors += 1;
          console.warn('Maestro Pose error:', err);
          if (this.poseErrors >= 3 && this.poseDelegate === 'GPU') {
            void this.loadPoseModel(true);
          }
        }
      }
    }

    // Gentle baton energy decay when holding a serene fermata
    this.smoothEnergy = Math.max(0.12, this.smoothEnergy - dt * 0.24);

    this.state.gazeX = this.smoothGaze;
    this.state.focus = this.manualFocusLock ?? this.currentFocus;
    this.state.batonHeight = this.smoothBatonH;
    this.state.batonEnergy = this.smoothEnergy;
    this.state.batonPos = { x: this.smoothBatonX, y: this.smoothBatonY, visible: this.state.batonPos.visible };
    this.state.exprHeight = this.smoothExprH;
    this.state.toneOpenness = this.smoothTone;
    this.state.exprPos = { x: this.smoothExprX, y: this.smoothExprY, visible: this.state.exprPos.visible };
    this.state.batonTrail = this.batonTrail;
    return this.state;
  }

  private updateMouseFallback(dt: number, nowSec: number, nowMs: number): void {
    const targetGaze = this.mouseActive ? clamp((this.mouseX - 0.5) * 2.1, -1, 1) : 0;
    const blend = 1 - Math.exp(-8 * dt);
    this.smoothGaze += (targetGaze - this.smoothGaze) * blend;
    this.updateFocusZone(this.smoothGaze);

    if (this.mouseDragging) {
      const h = clamp(1 - (this.mouseY - 0.14) / 0.72, 0, 1);
      this.smoothBatonH += (h - this.smoothBatonH) * blend;
      this.smoothExprH += (h - this.smoothExprH) * blend;
      this.smoothTone += (clamp(Math.abs(this.mouseX - 0.5) * 2.2, 0.2, 1) - this.smoothTone) * blend;

      const step = Math.hypot(this.mouseX - this.prevMousePos.x, this.mouseY - this.prevMousePos.y);
      const vel = step / Math.max(dt, 0.008);
      this.smoothEnergy = clamp(this.smoothEnergy + (clamp(vel * 0.65, 0.18, 1) - this.smoothEnergy) * 0.25, 0.15, 1);

      if (vel > 1.35 && nowMs - this.lastAccentMs > 320) {
        this.lastAccentMs = nowMs;
        this.state.beatAccent = true;
      }

      this.batonTrail.push({ x: this.mouseX, y: this.mouseY, t: nowSec });
      if (this.batonTrail.length > 22) this.batonTrail.shift();
      this.prevMousePos = { x: this.mouseX, y: this.mouseY };
    } else {
      this.smoothEnergy = Math.max(0.28, this.smoothEnergy - dt * 0.3);
    }

    this.state.gazeX = this.smoothGaze;
    this.state.focus = this.manualFocusLock ?? this.currentFocus;
    this.state.batonHeight = this.smoothBatonH;
    this.state.batonEnergy = this.smoothEnergy;
    this.state.batonPos = { x: this.mouseX, y: this.mouseY, visible: this.mouseDragging };
    this.state.exprHeight = this.smoothExprH;
    this.state.toneOpenness = this.smoothTone;
    this.state.exprPos = { x: this.mouseX, y: this.mouseY, visible: false };
  }

  private processFaceGaze(lms: NormalizedLandmark[], dt: number): void {
    const nose = lms[1];
    const leftEdge = lms[234];
    const rightEdge = lms[454];
    if (!nose || !leftEdge || !rightEdge) return;

    const noseMx = 1 - nose.x;
    const edgeAMx = 1 - leftEdge.x;
    const edgeBMx = 1 - rightEdge.x;
    const midX = (edgeAMx + edgeBMx) * 0.5;
    const halfFace = Math.max(0.025, Math.abs(edgeBMx - edgeAMx) * 0.5);

    // Head yaw ratio: -1 looking left (Strings), 0 straight ahead (Tutti), +1 looking right (Brass)
    let rawYaw = (noseMx - midX) / halfFace;

    // Subtle iris gaze boost if iris landmarks (#468, #473) are present!
    const lIris = lms[468];
    const lOuter = lms[33];
    const lInner = lms[133];
    if (lIris && lOuter && lInner) {
      const eyeW = Math.max(0.008, Math.abs(lInner.x - lOuter.x));
      const eyeMid = (1 - lOuter.x + (1 - lInner.x)) * 0.5;
      const irisShift = ((1 - lIris.x) - eyeMid) / (eyeW * 0.5);
      if (Number.isFinite(irisShift)) {
        rawYaw += clamp(irisShift, -0.5, 0.5) * 0.35;
      }
    }

    const calibrated = clamp((rawYaw - this.gazeOffset) * 2.1, -1, 1);
    if (!Number.isFinite(calibrated)) return;

    const alpha = 1 - Math.exp(-7.5 * Math.max(dt, 0.016));
    this.smoothGaze += (calibrated - this.smoothGaze) * alpha;
    this.state.faceDetected = true;
    this.state.facePreview = { noseX: noseMx, noseY: nose.y, yaw: this.smoothGaze };

    this.updateFocusZone(this.smoothGaze);
  }

  private updateFocusZone(gaze: number): void {
    // 5 smooth conducting zones with hysteresis so spotlight never flickers on borders
    const h = 0.045;
    let next: FocusTarget = this.currentFocus;

    if (gaze < -0.52 - (this.currentFocus === 'strings' ? -h : h)) {
      next = 'strings';
    } else if (gaze < -0.20 - (this.currentFocus === 'woodwinds' ? -h : h)) {
      next = 'woodwinds';
    } else if (gaze <= 0.20 + (this.currentFocus === 'tutti' ? h : -h)) {
      next = 'tutti';
    } else if (gaze <= 0.52 + (this.currentFocus === 'percussion' ? h : -h)) {
      next = 'percussion';
    } else {
      next = 'brass';
    }

    this.currentFocus = next;
  }

  private clearHands(): void {
    this.state.handsDetected = false;
    this.state.batonPos.visible = false;
    this.state.exprPos.visible = false;
  }

  private processConductorArms(
    lms: NormalizedLandmark[],
    dt: number,
    nowMs: number,
    nowSec: number
  ): void {
    const lSh = lms[11];
    const rSh = lms[12];
    const lWr = lms[15];
    const rWr = lms[16];
    const lIdx = lms[19];
    const rIdx = lms[20];
    if (!lSh || !rSh || !lWr || !rWr) return;

    const shoulderY = (lSh.y + rSh.y) * 0.5;
    const shoulderW = Math.max(0.1, Math.abs(rSh.x - lSh.x));
    const centerX = 1 - (lSh.x + rSh.x) * 0.5;

    // Normalize hand heights relative to shoulder level & body scale (works sitting OR standing!)
    const lowRefY = shoulderY + shoulderW * 1.15; // down at waist
    const highRefY = shoulderY - shoulderW * 0.95; // raised high overhead
    const spanY = Math.max(0.16, lowRefY - highRefY);

    const hadBaton = this.state.batonPos.visible;
    this.state.batonPos.visible = visible(rWr);
    this.state.exprPos.visible = visible(lWr);
    this.state.handsDetected = this.state.batonPos.visible || this.state.exprPos.visible;

    const alpha = 1 - Math.exp(-10 * Math.max(dt, 0.016));

    // RIGHT HAND (Baton): Pitch Register (height) + Tempo/Beat Impulse (motion energy)
    if (this.state.batonPos.visible) {
      const tipX = visible(rIdx) ? rIdx.x : rWr.x;
      const tipY = visible(rIdx) ? rIdx.y : rWr.y;
      const bx = clamp(1 - tipX, 0.02, 0.98);
      const by = clamp(tipY, 0.04, 0.96);
      const bHeight = clamp((lowRefY - tipY) / spanY, 0, 1);

      if (!hadBaton) {
        this.smoothBatonX = bx;
        this.smoothBatonY = by;
        this.batonTrail = [];
      }
      this.prevBatonX = this.smoothBatonX;
      this.prevBatonY = this.smoothBatonY;
      this.smoothBatonX += (bx - this.smoothBatonX) * alpha;
      this.smoothBatonY += (by - this.smoothBatonY) * alpha;
      this.smoothBatonH += (bHeight - this.smoothBatonH) * (1 - Math.exp(-6.5 * Math.max(dt, 0.016)));

      const dx = this.smoothBatonX - this.prevBatonX;
      const dy = this.smoothBatonY - this.prevBatonY;
      const speed = Math.hypot(dx, dy) / Math.max(dt, 0.016);

      // Conducting sweep drives tempo energy smoothly
      const energyTarget = clamp(speed * 0.55, 0.14, 1.0);
      this.smoothEnergy += (energyTarget - this.smoothEnergy) * 0.22;

      // Brisk downward or diagonal baton beat triggers a symphonic beat accent!
      if (dy > 0.035 && speed > 1.05 && nowMs - this.lastAccentMs > 340) {
        this.lastAccentMs = nowMs;
        this.state.beatAccent = true;
      }

      this.batonTrail.push({ x: this.smoothBatonX, y: this.smoothBatonY, t: nowSec });
      if (this.batonTrail.length > 24) this.batonTrail.shift();
    }

    // LEFT HAND (Expression): Dynamics / Volume (height) + Tone Brightness (horizontal openness!)
    if (this.state.exprPos.visible) {
      const tipX = visible(lIdx) ? lIdx.x : lWr.x;
      const tipY = visible(lIdx) ? lIdx.y : lWr.y;
      const ex = clamp(1 - tipX, 0.02, 0.98);
      const ey = clamp(tipY, 0.04, 0.96);
      const eHeight = clamp((lowRefY - tipY) / spanY, 0, 1);
      // Opening left arm outward from torso center increases harmonic brightness / tone!
      const spread = clamp(Math.abs(ex - centerX) / (shoulderW * 1.45), 0.12, 1.0);

      this.smoothExprX += (ex - this.smoothExprX) * alpha;
      this.smoothExprY += (ey - this.smoothExprY) * alpha;
      this.smoothExprH += (eHeight - this.smoothExprH) * (1 - Math.exp(-6.5 * Math.max(dt, 0.016)));
      this.smoothTone += (spread - this.smoothTone) * (1 - Math.exp(-5.5 * Math.max(dt, 0.016)));
    }
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
