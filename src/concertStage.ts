import {
  type ConductorState,
  SECTION_ORDER,
  type SectionId,
  type SectionState,
} from './types';

interface FloatingNote {
  x: number;
  y: number;
  vy: number;
  vx: number;
  glyph: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

const SECTION_POS: Record<SectionId, { x: number; y: number }> = {
  strings: { x: 0.17, y: 0.62 },
  woodwinds: { x: 0.39, y: 0.54 },
  percussion: { x: 0.61, y: 0.54 },
  brass: { x: 0.83, y: 0.62 },
};

const NOTE_GLYPHS = ['♪', '♫', '♬', '𝄞'];

export class ConcertStageRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly notes: FloatingNote[] = [];
  private time = 0;
  private noteSpawnAccum = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  public resize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxPixels = 1920 * 1080;
    const pixels = w * h * rawDpr * rawDpr;
    const dpr = pixels <= maxPixels ? rawDpr : Math.max(0.5, rawDpr * Math.sqrt(maxPixels / pixels));
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  public render(
    dt: number,
    conductor: ConductorState,
    sections: Record<SectionId, SectionState>,
    bpm: number,
    chordName: string,
    isPlaying: boolean
  ): void {
    this.time += dt;
    const ctx = this.ctx;
    const w = window.innerWidth;
    const h = window.innerHeight;

    // 1. Royal Velvet & Golden Concert Hall Backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 30, w * 0.5, h * 0.55, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#2a1219');
    bg.addColorStop(0.5, '#14090e');
    bg.addColorStop(1, '#070408');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Majestic Golden Pipe Organ Pipes behind the orchestra (pulse gently with symphony energy!)
    const avgPulse =
      (sections.strings.pulse +
        sections.woodwinds.pulse +
        sections.percussion.pulse +
        sections.brass.pulse) *
      0.25;
    this.drawOrganPipes(ctx, w, h, avgPulse);

    // 3. Curved Polished Wooden Symphony Stage Platform
    this.drawStageTiers(ctx, w, h);

    // 4. Sweeping Live Concert Spotlight tracking your Gaze / Head Direction!
    this.drawGazeSpotlight(ctx, w, h, conductor);

    // 5. Four Orchestra Sections (musicians, pulsing halos, live VOL / PITCH / TONE meters)
    for (const id of SECTION_ORDER) {
      const sec = sections[id];
      const pos = SECTION_POS[id];
      const isFocused = conductor.focus === 'tutti' || conductor.focus === id;
      this.drawSectionCluster(ctx, w, h, pos.x * w, pos.y * h, sec, isFocused, bpm, isPlaying);

      // Spawn rising musical notes proportional to volume & pulse!
      if (isPlaying && sec.volume > 0.14 && sec.pulse > 0.45) {
        this.noteSpawnAccum += dt * (2.5 + sec.volume * 6);
        if (this.noteSpawnAccum >= 1) {
          this.noteSpawnAccum -= 1;
          this.notes.push({
            x: pos.x * w + (Math.random() - 0.5) * 90,
            y: pos.y * h - 30,
            vx: (Math.random() - 0.5) * 28,
            vy: -(48 + sec.pitch * 68),
            glyph: NOTE_GLYPHS[Math.floor(Math.random() * NOTE_GLYPHS.length)],
            color: sec.color,
            size: 18 + sec.volume * 16,
            life: 0,
            maxLife: 1.4 + Math.random() * 0.6,
          });
        }
      }
    }

    // 6. Floating Musical Notes
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      n.life += dt;
      if (n.life >= n.maxLife) {
        this.notes.splice(i, 1);
        continue;
      }
      n.x += (n.vx + Math.sin(this.time * 4 + i) * 14) * dt;
      n.y += n.vy * dt;
      const alpha = Math.sin((n.life / n.maxLife) * Math.PI);
      ctx.save();
      ctx.globalAlpha = alpha * 0.88;
      ctx.font = `900 ${Math.round(n.size)}px "Segoe UI", serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = n.color;
      ctx.shadowColor = n.color;
      ctx.shadowBlur = 10;
      ctx.fillText(n.glyph, n.x, n.y);
      ctx.restore();
    }

    // 7. Live Chord & Gaze Compass Ribbon across upper stage
    this.drawGazeCompass(ctx, w, h, conductor, chordName, bpm, isPlaying);

    // 8. Conductor's Glowing Baton Trail (Right Hand) & Expression Aura (Left Hand)
    this.drawConductorHands(ctx, w, h, conductor);
  }

  private drawOrganPipes(ctx: CanvasRenderingContext2D, w: number, h: number, pulse: number): void {
    const pipeCount = 29;
    const spanW = Math.min(w * 0.72, 860);
    const startX = w / 2 - spanW / 2;
    const baseY = h * 0.44;

    ctx.save();
    for (let i = 0; i < pipeCount; i++) {
      const t = i / (pipeCount - 1);
      const distCenter = Math.abs(t - 0.5) * 2;
      const pipeH = (0.14 + (1 - distCenter * 0.68) * 0.17 + Math.sin(i * 1.4) * 0.025) * h;
      const px = startX + t * spanW;
      const pw = Math.max(5, spanW / (pipeCount * 1.65));

      const grad = ctx.createLinearGradient(px, baseY - pipeH, px + pw, baseY);
      grad.addColorStop(0, `rgba(250, 204, 21, ${(0.22 + pulse * 0.16).toFixed(2)})`);
      grad.addColorStop(0.5, 'rgba(180, 120, 40, 0.25)');
      grad.addColorStop(1, 'rgba(90, 48, 16, 0.12)');
      ctx.fillStyle = grad;
      ctx.fillRect(px - pw / 2, baseY - pipeH, pw, pipeH);
    }
    ctx.restore();
  }

  private drawStageTiers(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    // Semicircular tiered wooden concert floor
    const cx = w * 0.5;
    const cy = h * 0.98;
    const radii = [
      { rx: w * 0.54, ry: h * 0.54, col: '#2d160c', stroke: 'rgba(212,162,76,0.3)' },
      { rx: w * 0.41, ry: h * 0.39, col: '#3b1d10', stroke: 'rgba(212,162,76,0.38)' },
      { rx: w * 0.25, ry: h * 0.22, col: '#4a2514', stroke: 'rgba(250,204,21,0.45)' },
    ];
    for (const r of radii) {
      ctx.fillStyle = r.col;
      ctx.strokeStyle = r.stroke;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r.rx, r.ry, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Conductor's wooden podium foreground rail at bottom-center
    ctx.fillStyle = '#1b0d07';
    ctx.strokeStyle = '#d4a24c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, h + 18, 130, 42, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawGazeSpotlight(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    conductor: ConductorState
  ): void {
    const focus = conductor.focus;
    const isTutti = focus === 'tutti';
    const targetX = focus === 'tutti' ? w * 0.5 : SECTION_POS[focus].x * w;
    const targetY = focus === 'tutti' ? h * 0.62 : SECTION_POS[focus].y * h;
    const beamSpread = isTutti ? w * 0.44 : Math.min(220, w * 0.16);

    ctx.save();
    const grad = ctx.createLinearGradient(w * 0.5, 0, targetX, targetY + 120);
    grad.addColorStop(0, isTutti ? 'rgba(253, 224, 71, 0.22)' : 'rgba(253, 224, 71, 0.3)');
    grad.addColorStop(0.7, isTutti ? 'rgba(250, 204, 21, 0.08)' : 'rgba(250, 204, 21, 0.12)');
    grad.addColorStop(1, 'rgba(250, 204, 21, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 30, 0);
    ctx.lineTo(w * 0.5 + 30, 0);
    ctx.lineTo(targetX + beamSpread, targetY + 130);
    ctx.lineTo(targetX - beamSpread, targetY + 130);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawSectionCluster(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    cx: number,
    cy: number,
    sec: SectionState,
    focused: boolean,
    bpm: number,
    isPlaying: boolean
  ): void {
    const scale = Math.min(1, w / 1100);
    const cardW = Math.max(120, 172 * scale);

    ctx.save();
    ctx.translate(cx, cy);

    // Pulsing floor aura under the orchestra section
    const auraR = (68 + sec.volume * 34 + sec.pulse * 18) * scale;
    const aura = ctx.createRadialGradient(0, 6, 8, 0, 6, auraR);
    aura.addColorStop(0, `${sec.color}${focused ? '66' : '28'}`);
    aura.addColorStop(1, `${sec.color}00`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 6, auraR, auraR * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated musician ensemble silhouettes (5 musicians per section swaying to the beat!)
    const beatPhase = (this.time * bpm) / 60;
    const seats = [
      { ox: -44, oy: -12 },
      { ox: 0, oy: -20 },
      { ox: 44, oy: -12 },
      { ox: -26, oy: 10 },
      { ox: 26, oy: 10 },
    ];

    for (let i = 0; i < seats.length; i++) {
      const s = seats[i];
      const sway = isPlaying ? Math.sin(beatPhase * Math.PI + i * 0.7) * (2 + sec.volume * 6) : 0;
      const mx = s.ox * scale;
      const my = s.oy * scale;

      ctx.fillStyle = focused ? '#1e161a' : '#120d10';
      ctx.strokeStyle = focused ? sec.color : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = focused ? 2 : 1.2;

      // Head & shoulders
      ctx.beginPath();
      ctx.arc(mx + sway * 0.4, my - 16 * scale, 8 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(mx - 11 * scale, my - 7 * scale, 22 * scale, 20 * scale, 6);
      ctx.fill();
      ctx.stroke();

      // Animated violin bow / instrument accent!
      if (sec.id === 'strings' && isPlaying) {
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2;
        const bow = Math.sin(beatPhase * Math.PI * 1.5 + i) * 14 * scale;
        ctx.beginPath();
        ctx.moveTo(mx - 10 * scale + bow, my - 2 * scale);
        ctx.lineTo(mx + 14 * scale + bow, my - 10 * scale);
        ctx.stroke();
      } else if (sec.id === 'percussion' && i === 1) {
        // Golden Timpani kettledrum
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.ellipse(mx, my + 8 * scale, 18 * scale, 10 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();
      } else if (sec.id === 'brass') {
        // Gleaming brass bell
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(mx + 10 * scale, my - 8 * scale + sway * 0.3, (4 + sec.pulse * 3) * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating Section Meter Card beneath the musicians
    const boxY = 38 * scale;
    const boxH = 74;
    ctx.fillStyle = focused ? 'rgba(28, 14, 18, 0.92)' : 'rgba(15, 9, 12, 0.72)';
    ctx.strokeStyle = focused ? sec.color : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = focused ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.roundRect(-cardW / 2, boxY, cardW, boxH, 11);
    ctx.fill();
    ctx.stroke();

    // Title & Live Note
    ctx.font = '900 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = focused ? '#ffffff' : '#cbd5e1';
    ctx.fillText(`${sec.icon} ${sec.name}`, -cardW / 2 + 9, boxY + 18);

    ctx.textAlign = 'right';
    ctx.fillStyle = sec.color;
    ctx.fillText(isPlaying ? sec.lastNote : '—', cardW / 2 - 9, boxY + 18);

    // 3 Crisp Micro Bars: VOL (Dynamics), PITCH, TONE
    const bars: Array<[string, number, string]> = [
      ['VOL', sec.volume, sec.color],
      ['PIT', sec.pitch, '#38bdf8'],
      ['TON', sec.tone, '#fde047'],
    ];
    bars.forEach(([lbl, val, col], idx) => {
      const by = boxY + 29 + idx * 14;
      ctx.font = '800 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(lbl, -cardW / 2 + 9, by + 7);

      const bx = -cardW / 2 + 34;
      const bw = cardW - 44;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(bx, by, bw, 7);
      ctx.fillStyle = col;
      ctx.fillRect(bx, by, bw * Math.max(0.03, Math.min(1, val)), 7);
    });

    ctx.restore();
  }

  private drawGazeCompass(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    conductor: ConductorState,
    chordName: string,
    bpm: number,
    isPlaying: boolean
  ): void {
    const barW = Math.min(540, w - 36);
    const cx = w / 2;
    const y = 92;

    ctx.save();
    ctx.fillStyle = 'rgba(18, 9, 14, 0.82)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - barW / 2, y - 22, barW, 50, 14);
    ctx.fill();
    ctx.stroke();

    const zones: Array<{ id: string; label: string; xFrac: number }> = [
      { id: 'strings', label: '🎻 STRINGS', xFrac: 0.1 },
      { id: 'woodwinds', label: '🪈 WINDS', xFrac: 0.3 },
      { id: 'tutti', label: '🎼 ALL (TUTTI)', xFrac: 0.5 },
      { id: 'percussion', label: '🥁 PERC', xFrac: 0.7 },
      { id: 'brass', label: '🎺 BRASS', xFrac: 0.9 },
    ];

    ctx.font = '800 10.5px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    for (const z of zones) {
      const zx = cx - barW / 2 + z.xFrac * barW;
      const active = conductor.focus === z.id;
      ctx.fillStyle = active ? '#facc15' : '#94a3b8';
      ctx.fillText(z.label, zx, y - 4);
    }

    // Live Gaze Needle Track
    const trackL = cx - barW / 2 + 22;
    const trackW = barW - 44;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(trackL, y + 8, trackW, 5);

    const needleX = trackL + ((conductor.gazeX + 1) * 0.5) * trackW;
    ctx.fillStyle = '#facc15';
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(needleX, y + 10.5, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Live Musical Readout pill directly below compass
    ctx.font = '900 12px "Segoe UI", sans-serif';
    ctx.fillStyle = '#fde68a';
    const focusName =
      conductor.focus === 'tutti'
        ? 'FULL ORCHESTRA (TUTTI)'
        : `${conductor.focus.toUpperCase()} SOLO FOCUS`;
    ctx.fillText(
      isPlaying
        ? `FOCUS: ${focusName}   •   CHORD: ${chordName}   •   ${bpm} BPM`
        : 'CLICK "BEGIN SYMPHONY" TO WAKE THE ORCHESTRA',
      cx,
      y + 44
    );

    ctx.restore();
  }

  private drawConductorHands(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    conductor: ConductorState
  ): void {
    // 1. Glowing Conductor's Baton Ribbon Trail (Right Hand)
    const trail = conductor.batonTrail;
    if (trail.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const frac = i / (trail.length - 1);
        ctx.strokeStyle = '#fde047';
        ctx.globalAlpha = frac * 0.85;
        ctx.lineWidth = 2 + frac * 10;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x * w, trail[i - 1].y * h);
        ctx.lineTo(trail[i].x * w, trail[i].y * h);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (conductor.batonPos.visible) {
      const bx = conductor.batonPos.x * w;
      const by = conductor.batonPos.y * h;
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(bx, by, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = '800 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.fillText('🪄 BATON (PITCH)', bx, by - 14);
      ctx.restore();
    }

    // 2. Left Hand Expression Aura (Dynamics & Tone)
    if (conductor.exprPos.visible) {
      const ex = conductor.exprPos.x * w;
      const ey = conductor.exprPos.y * h;
      const r = 14 + conductor.exprHeight * 22;
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ex, ey, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = '800 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText('✋ DYNAMICS / TONE', ex, ey - r - 8);
      ctx.restore();
    }
  }
}
