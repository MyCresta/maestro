import { ConcertStageRenderer } from './concertStage';
import { ConductorTracker } from './conductorTracker';
import { OrchestraEngine } from './orchestraEngine';
import { type FocusTarget, type PieceId } from './types';

class MaestroApp {
  private readonly stageCanvas = document.getElementById('stage-canvas') as HTMLCanvasElement;
  private readonly stage: ConcertStageRenderer;
  private readonly tracker = new ConductorTracker();
  private readonly orchestra = new OrchestraEngine();

  private readonly videoEl = document.getElementById('webcam-video') as HTMLVideoElement;
  private readonly sensorCanvas = document.getElementById('sensor-canvas') as HTMLCanvasElement;
  private readonly sensorCtx = this.sensorCanvas.getContext('2d')!;
  private readonly pipPlaceholder = document.getElementById('pip-placeholder')!;
  private readonly pipDot = document.getElementById('pip-dot')!;
  private readonly pipStatus = document.getElementById('pip-status')!;
  private readonly focusBadge = document.getElementById('focus-badge')!;

  private readonly btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
  private readonly btnCam = document.getElementById('btn-cam') as HTMLButtonElement;
  private readonly btnRecenter = document.getElementById('btn-recenter') as HTMLButtonElement;
  private readonly btnMute = document.getElementById('btn-mute') as HTMLButtonElement;

  private lastFrameMs = performance.now();

  constructor() {
    this.stage = new ConcertStageRenderer(this.stageCanvas);
    this.bindUI();
    requestAnimationFrame(this.loop);
  }

  private bindUI(): void {
    this.btnPlay.addEventListener('click', async () => {
      if (this.orchestra.isRunning()) {
        this.orchestra.stop();
        this.btnPlay.textContent = '▶ Begin Symphony';
        this.btnPlay.classList.remove('playing');
      } else {
        await this.orchestra.start();
        this.btnPlay.textContent = '⏹ Pause Symphony';
        this.btnPlay.classList.add('playing');
      }
    });

    this.btnCam.addEventListener('click', async () => {
      if (this.tracker.getState().cameraActive) {
        this.tracker.stopWebcam();
        this.btnCam.textContent = '📷 Camera: Off';
        this.btnCam.classList.remove('hw-on');
        this.btnCam.classList.add('primary');
        this.btnRecenter.classList.add('hidden');
        this.pipPlaceholder.classList.remove('hidden');
        return;
      }

      this.btnCam.disabled = true;
      this.btnCam.textContent = 'Loading Gaze + Pose AI...';
      const ok = await this.tracker.startWebcam(this.videoEl);
      this.btnCam.disabled = false;

      if (ok) {
        this.btnCam.textContent = '🟢 Camera: ON (Turn Off)';
        this.btnCam.classList.remove('primary');
        this.btnCam.classList.add('hw-on');
        this.btnRecenter.classList.remove('hidden');
        this.pipPlaceholder.classList.add('hidden');
        // Auto-start the symphony when the conductor turns on the camera!
        if (!this.orchestra.isRunning()) {
          await this.orchestra.start();
          this.btnPlay.textContent = '⏹ Pause Symphony';
          this.btnPlay.classList.add('playing');
        }
      } else {
        this.btnCam.textContent = '📷 Retry Camera';
      }
    });

    this.btnRecenter.addEventListener('click', () => {
      this.tracker.recenterGaze();
    });

    document.getElementById('btn-reset-mix')!.addEventListener('click', () => {
      this.orchestra.resetMix();
    });

    this.btnMute.addEventListener('click', () => {
      const muted = this.orchestra.toggleMute();
      this.btnMute.textContent = muted ? '🔇' : '🔊';
    });

    // Musical piece switcher
    document.querySelectorAll<HTMLButtonElement>('#piece-toggle .piece-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const piece = btn.dataset.piece as PieceId;
        this.orchestra.setPiece(piece);
        document.querySelectorAll('#piece-toggle .piece-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Section focus lock buttons (Auto Gaze or manual pin)
    document.querySelectorAll<HTMLButtonElement>('#focus-dock .focus-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.focus!;
        this.tracker.setManualFocus(val === 'auto' ? null : (val as FocusTarget));
        document.querySelectorAll('#focus-dock .focus-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Mouse / Touch conducting directly on concert stage
    const toNorm = (e: PointerEvent) => ({
      x: e.clientX / Math.max(1, window.innerWidth),
      y: e.clientY / Math.max(1, window.innerHeight),
    });

    this.stageCanvas.addEventListener('pointerdown', (e) => {
      const p = toNorm(e);
      this.tracker.onMouseDown(p.x, p.y);
      if (!this.orchestra.isRunning()) {
        void this.orchestra.start().then(() => {
          this.btnPlay.textContent = '⏹ Pause Symphony';
          this.btnPlay.classList.add('playing');
        });
      }
    });
    window.addEventListener('pointermove', (e) => {
      const p = toNorm(e);
      this.tracker.onMouseMove(p.x, p.y);
    });
    window.addEventListener('pointerup', () => {
      this.tracker.onMouseUp();
    });

    // Keys 1-5 quick section focus, 0 = Auto Gaze, Space = Play/Pause
    window.addEventListener('keydown', (e) => {
      const map: Record<string, FocusTarget | null> = {
        '0': null,
        '1': 'strings',
        '2': 'woodwinds',
        '3': 'tutti',
        '4': 'percussion',
        '5': 'brass',
      };
      if (e.key in map) {
        const target = map[e.key];
        this.tracker.setManualFocus(target);
        document.querySelectorAll<HTMLButtonElement>('#focus-dock .focus-chip').forEach((b) => {
          b.classList.toggle('active', b.dataset.focus === (target ?? 'auto'));
        });
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        this.btnPlay.click();
      }
    });
  }

  private drawSensorPiP(): void {
    const st = this.tracker.getState();
    const w = this.sensorCanvas.width;
    const h = this.sensorCanvas.height;
    this.sensorCtx.clearRect(0, 0, w, h);

    this.pipDot.classList.toggle('live', st.faceDetected || st.handsDetected);
    this.pipStatus.textContent = st.statusText;
    this.focusBadge.textContent = st.focus === 'tutti' ? 'ALL (TUTTI)' : st.focus.toUpperCase();

    // Draw face nose dot + directional gaze arrow in PiP!
    if (st.facePreview) {
      const fx = st.facePreview.noseX * w;
      const fy = st.facePreview.noseY * h;
      const arrowLen = st.facePreview.yaw * 55;

      this.sensorCtx.strokeStyle = '#facc15';
      this.sensorCtx.lineWidth = 3;
      this.sensorCtx.beginPath();
      this.sensorCtx.moveTo(fx, fy);
      this.sensorCtx.lineTo(fx + arrowLen, fy);
      this.sensorCtx.stroke();

      this.sensorCtx.fillStyle = '#facc15';
      this.sensorCtx.beginPath();
      this.sensorCtx.arc(fx, fy, 5, 0, Math.PI * 2);
      this.sensorCtx.fill();
    }

    // Draw Baton (Right) & Expression (Left) hand dots in PiP
    if (st.batonPos.visible) {
      this.sensorCtx.fillStyle = '#fde047';
      this.sensorCtx.beginPath();
      this.sensorCtx.arc(st.batonPos.x * w, st.batonPos.y * h, 6, 0, Math.PI * 2);
      this.sensorCtx.fill();
    }
    if (st.exprPos.visible) {
      this.sensorCtx.fillStyle = '#38bdf8';
      this.sensorCtx.beginPath();
      this.sensorCtx.arc(st.exprPos.x * w, st.exprPos.y * h, 6, 0, Math.PI * 2);
      this.sensorCtx.fill();
    }
  }

  private loop = (nowMs: number): void => {
    requestAnimationFrame(this.loop);

    try {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;

      const conductor = this.tracker.update(dt, nowMs);
      this.orchestra.update(dt, conductor);

      this.stage.render(
        dt,
        conductor,
        this.orchestra.getSections(),
        this.orchestra.getBpm(),
        this.orchestra.getCurrentChordName(),
        this.orchestra.isRunning()
      );
      this.drawSensorPiP();
    } catch (err) {
      console.error('Maestro frame recovered:', err);
    }
  };
}

new MaestroApp();
