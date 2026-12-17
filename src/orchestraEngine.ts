import {
  type ConductorState,
  type FocusTarget,
  type PieceDef,
  type PieceId,
  SECTION_ORDER,
  type SectionId,
  type SectionState,
} from './types';

export const PIECES: Record<PieceId, PieceDef> = {
  cinema: {
    id: 'cinema',
    name: 'EPIC CINEMA',
    subtitle: 'Heroic D Minor Symphonic Progression',
    keyLabel: 'D Minor',
    baseBpm: 92,
    // D natural minor across 3 octaves (D3..D6)
    scale: [
      50, 52, 53, 55, 57, 58, 60,
      62, 64, 65, 67, 69, 70, 72,
      74, 76, 77, 79, 81, 82, 84, 86,
    ],
    chords: [
      { name: 'Dm', bass: 38, notes: [50, 57, 62, 65, 69] },
      { name: 'B♭', bass: 46, notes: [46, 53, 58, 62, 65] },
      { name: 'F', bass: 41, notes: [48, 53, 57, 60, 65] },
      { name: 'C', bass: 48, notes: [48, 55, 60, 64, 67] },
      { name: 'Gm', bass: 43, notes: [43, 50, 55, 58, 62] },
      { name: 'A7', bass: 45, notes: [45, 52, 57, 61, 67] },
    ],
  },
  pastoral: {
    id: 'pastoral',
    name: 'SUNRISE PASTORAL',
    subtitle: 'Warm Ghibli / Debussy G Major Suite',
    keyLabel: 'G Major',
    baseBpm: 84,
    scale: [
      55, 57, 59, 60, 62, 64, 66,
      67, 69, 71, 72, 74, 76, 78,
      79, 81, 83, 84, 86, 88, 90, 91,
    ],
    chords: [
      { name: 'Gmaj7', bass: 43, notes: [55, 59, 62, 66, 71] },
      { name: 'Em9', bass: 40, notes: [52, 55, 59, 62, 66] },
      { name: 'Cmaj7', bass: 48, notes: [48, 55, 59, 64, 67] },
      { name: 'D6', bass: 50, notes: [50, 57, 62, 66, 69] },
      { name: 'Bm7', bass: 47, notes: [47, 54, 57, 62, 66] },
      { name: 'Am9', bass: 45, notes: [45, 52, 55, 59, 64] },
    ],
  },
  nocturne: {
    id: 'nocturne',
    name: 'MIDNIGHT NOCTURNE',
    subtitle: 'Dramatic E Minor Romantic Waltz',
    keyLabel: 'E Minor',
    baseBpm: 96,
    scale: [
      52, 54, 55, 57, 59, 60, 62,
      64, 66, 67, 69, 71, 72, 74,
      76, 78, 79, 81, 83, 84, 86, 88,
    ],
    chords: [
      { name: 'Em', bass: 40, notes: [52, 59, 64, 67, 71] },
      { name: 'C', bass: 48, notes: [48, 55, 60, 64, 67] },
      { name: 'Am7', bass: 45, notes: [45, 52, 57, 60, 67] },
      { name: 'B7', bass: 47, notes: [47, 54, 57, 63, 66] },
    ],
  },
};

const NOTE_NAMES = ['C', 'C#', 'D', 'E♭', 'E', 'F', 'F#', 'G', 'A♭', 'A', 'B♭', 'B'];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToName(midi: number): string {
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${oct}`;
}

interface SectionBus {
  gain: GainNode;
  filter: BiquadFilterNode;
}

export class OrchestraEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buses = new Map<SectionId, SectionBus>();

  private running = false;
  private muted = false;
  private pieceId: PieceId = 'cinema';

  private currentBpm = 92;
  private beatAccum = 0;
  private stepCount = 0; // eighth-note steps!
  private chordIndex = 0;

  private readonly sections: Record<SectionId, SectionState> = {
    strings: {
      id: 'strings',
      name: 'STRINGS',
      shortName: 'Violins & Cellos',
      icon: '🎻',
      color: '#f59e0b',
      volume: 0.72,
      pitch: 0.58,
      tone: 0.58,
      pulse: 0,
      lastNote: 'D4',
    },
    woodwinds: {
      id: 'woodwinds',
      name: 'WOODWINDS',
      shortName: 'Flutes & Clarinets',
      icon: '🪈',
      color: '#38bdf8',
      volume: 0.45,
      pitch: 0.68,
      tone: 0.62,
      pulse: 0,
      lastNote: 'A4',
    },
    percussion: {
      id: 'percussion',
      name: 'PERCUSSION',
      shortName: 'Timpani & Cymbals',
      icon: '🥁',
      color: '#fb7185',
      volume: 0.52,
      pitch: 0.45,
      tone: 0.55,
      pulse: 0,
      lastNote: 'D2',
    },
    brass: {
      id: 'brass',
      name: 'BRASS',
      shortName: 'Horns & Trumpets',
      icon: '🎺',
      color: '#facc15',
      volume: 0.42,
      pitch: 0.42,
      tone: 0.52,
      pulse: 0,
      lastNote: 'A3',
    },
  };

  public isRunning(): boolean {
    return this.running;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getPiece(): PieceDef {
    return PIECES[this.pieceId];
  }

  public getCurrentChordName(): string {
    const piece = PIECES[this.pieceId];
    return piece.chords[this.chordIndex % piece.chords.length].name;
  }

  public getBpm(): number {
    return Math.round(this.currentBpm);
  }

  public getSections(): Record<SectionId, SectionState> {
    return this.sections;
  }

  public setPiece(id: PieceId): void {
    this.pieceId = id;
    this.chordIndex = 0;
    this.stepCount = 0;
    this.currentBpm = PIECES[id].baseBpm;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0001 : 0.85, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  public resetMix(): void {
    this.sections.strings.volume = 0.72;
    this.sections.strings.pitch = 0.58;
    this.sections.strings.tone = 0.58;
    this.sections.woodwinds.volume = 0.48;
    this.sections.woodwinds.pitch = 0.68;
    this.sections.woodwinds.tone = 0.62;
    this.sections.percussion.volume = 0.52;
    this.sections.percussion.pitch = 0.45;
    this.sections.percussion.tone = 0.55;
    this.sections.brass.volume = 0.45;
    this.sections.brass.pitch = 0.42;
    this.sections.brass.tone = 0.52;
  }

  public async start(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master compressor + Golden Concert Hall Convolution Reverb!
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 3.5;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0.0001 : 0.85;
      this.masterGain = master;

      const reverb = ctx.createConvolver();
      reverb.buffer = this.createConcertHallIR(ctx, 2.5);

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.44;
      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.76;

      comp.connect(dryGain);
      comp.connect(reverb);
      reverb.connect(wetGain);
      dryGain.connect(master);
      wetGain.connect(master);
      master.connect(ctx.destination);

      // Dedicated filter + gain bus for each of the 4 orchestra sections
      for (const id of SECTION_ORDER) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 2600;
        filter.Q.value = id === 'brass' ? 1.8 : 0.9;

        const gain = ctx.createGain();
        gain.gain.value = this.sections[id].volume;

        filter.connect(gain);
        gain.connect(comp);
        this.buses.set(id, { gain, filter });
      }
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.running = true;
    // Trigger opening downbeat chord immediately for instant musical gratification!
    this.triggerStep(false);
  }

  public stop(): void {
    this.running = false;
  }

  /**
   * Procedurally craft a warm 2.5-second stereo symphony hall reverb impulse response.
   */
  private createConcertHallIR(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.4) * (1 - Math.exp(-i / (rate * 0.015)));
        const white = Math.random() * 2 - 1;
        // Progressive high-frequency air absorption
        lp = lp * 0.78 + white * 0.22;
        data[i] = lp * env * 0.65;
      }
    }
    return buf;
  }

  /**
   * Apply real-time conductor hand gestures to ONLY the currently focused section (or all 4 on Tutti!),
   * while advancing the symphonic sequencer smoothly!
   */
  public update(dt: number, conductor: ConductorState): void {
    // Decay visual section pulse meters
    for (const id of SECTION_ORDER) {
      this.sections[id].pulse = Math.max(0, this.sections[id].pulse - dt * 2.4);
    }

    const targets: SectionId[] =
      conductor.focus === 'tutti' ? SECTION_ORDER : [conductor.focus];

    // Smoothly sculpt ONLY the focused section(s) when hands or mouse are actively conducting!
    const activeInput = conductor.handsDetected || conductor.batonPos.visible;
    if (activeInput) {
      const rate = 1 - Math.exp(-4.2 * dt);
      for (const id of targets) {
        const sec = this.sections[id];
        sec.volume += (clamp(conductor.exprHeight, 0.04, 1) - sec.volume) * rate;
        sec.pitch += (clamp(conductor.batonHeight, 0, 1) - sec.pitch) * rate;
        sec.tone += (clamp(conductor.toneOpenness, 0.1, 1) - sec.tone) * rate;
      }
    }

    // Update Web Audio section buses smoothly
    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const id of SECTION_ORDER) {
        const bus = this.buses.get(id);
        if (!bus) continue;
        const sec = this.sections[id];
        // Slight expressive spotlight lift (+12%) for the section you're looking right at!
        const focusLift = conductor.focus === id ? 1.14 : 1.0;
        const vol = Math.pow(sec.volume, 1.35) * 0.68 * focusLift;
        bus.gain.gain.setTargetAtTime(vol, now, 0.08);

        // Tone brightness sweeps lush lowpass cutoff (480 Hz dark velvet -> 6800 Hz shimmering bright!)
        const minHz = id === 'percussion' ? 800 : 480;
        const maxHz = id === 'woodwinds' ? 7400 : 6200;
        const cutoff = minHz * Math.pow(maxHz / minHz, sec.tone);
        bus.filter.frequency.setTargetAtTime(cutoff, now, 0.08);
      }
    }

    if (!this.running) return;

    // Right hand baton energy smoothly guides concert tempo around the piece's base BPM!
    const baseBpm = PIECES[this.pieceId].baseBpm;
    const targetBpm = baseBpm * (0.72 + conductor.batonEnergy * 0.65);
    this.currentBpm += (targetBpm - this.currentBpm) * (1 - Math.exp(-2.2 * dt));

    // Beat accent from a crisp downward baton gesture!
    if (conductor.beatAccent) {
      this.triggerBeatAccent(conductor.focus);
    }

    // Step through eighth notes smoothly
    const eighthSec = 60 / (this.currentBpm * 2);
    this.beatAccum += dt;
    if (this.beatAccum >= eighthSec) {
      this.beatAccum -= eighthSec;
      this.triggerStep(false);
    }
  }

  private triggerBeatAccent(focus: FocusTarget): void {
    if (!this.ctx || !this.running) return;
    const piece = PIECES[this.pieceId];
    const chord = piece.chords[this.chordIndex % piece.chords.length];
    const targets: SectionId[] = focus === 'tutti' ? SECTION_ORDER : [focus];

    if (targets.includes('percussion') && this.sections.percussion.volume > 0.12) {
      this.playTimpani(chord.bass, 0.95);
      if (this.sections.percussion.tone > 0.55) this.playCymbalSwell(0.55);
      this.sections.percussion.pulse = 1;
    }
    if (targets.includes('brass') && this.sections.brass.volume > 0.14) {
      const note = this.pickNoteForRegister(chord.notes, this.sections.brass.pitch, 0);
      this.playBrassHorn(note, 0.95, 0.85);
      this.sections.brass.pulse = 1;
      this.sections.brass.lastNote = midiToName(note);
    }
    if (targets.includes('strings') && this.sections.strings.volume > 0.14) {
      const note = this.pickNoteForRegister(piece.scale, this.sections.strings.pitch, 12);
      this.playStringVoice(note, 1.1, 0.72);
      this.sections.strings.pulse = 1;
      this.sections.strings.lastNote = midiToName(note);
    }
  }

  private triggerStep(isAccent: boolean): void {
    if (!this.ctx) return;
    const piece = PIECES[this.pieceId];
    const barStep = this.stepCount % 8; // 8 eighth-notes per 4/4 measure

    if (barStep === 0 && this.stepCount > 0) {
      this.chordIndex = (this.chordIndex + 1) % piece.chords.length;
    }

    const chord = piece.chords[this.chordIndex % piece.chords.length];
    const eighthSec = 60 / (this.currentBpm * 2);

    // 1. 🎻 STRINGS: Lush sustained chord pad on beat 1 + soaring expressive melody on beats 1, 2.5, 3, 4!
    const str = this.sections.strings;
    if (str.volume > 0.08) {
      if (barStep === 0) {
        // Warm 3-note lush string ensemble chord bed
        const shift = str.pitch < 0.35 ? -12 : 0;
        this.playStringVoice(chord.notes[0] + shift, eighthSec * 7.6, 0.34);
        this.playStringVoice(chord.notes[2] + shift, eighthSec * 7.6, 0.32);
        this.playStringVoice(chord.notes[4] + shift, eighthSec * 7.6, 0.28);
        str.pulse = Math.max(str.pulse, 0.85);
      }
      if (barStep === 0 || barStep === 3 || barStep === 4 || barStep === 6) {
        // Singing violin melody driven directly by strings.pitch register!
        const phraseOffset = [0, 1, 2, 1, 3, 2, 1, 0][barStep];
        const baseIdx = Math.round(str.pitch * (piece.scale.length - 5));
        const midi = piece.scale[clamp(baseIdx + phraseOffset, 0, piece.scale.length - 1)];
        this.playStringVoice(midi, eighthSec * 2.8, 0.42);
        str.lastNote = midiToName(midi);
        str.pulse = Math.max(str.pulse, 0.72);
      }
    }

    // 2. 🪈 WOODWINDS: Dancing lyrical flutes & clarinets on flowing eighth-note arpeggios!
    const ww = this.sections.woodwinds;
    if (ww.volume > 0.08) {
      if (barStep === 0 || barStep === 2 || barStep === 4 || barStep === 5 || barStep === 7) {
        const arpStep = [0, 2, 4, 3, 2, 4, 5, 3][barStep];
        const baseIdx = Math.round((0.25 + ww.pitch * 0.75) * (piece.scale.length - 6));
        const midi = piece.scale[clamp(baseIdx + arpStep, 0, piece.scale.length - 1)];
        this.playWoodwind(midi, eighthSec * 2.1, 0.36);
        ww.lastNote = midiToName(midi);
        ww.pulse = Math.max(ww.pulse, 0.75);
      }
    }

    // 3. 🥁 PERCUSSION: Concert Timpani pulse & orchestral cymbals!
    const perc = this.sections.percussion;
    if (perc.volume > 0.08) {
      if (barStep === 0) {
        this.playTimpani(chord.bass, 0.78);
        perc.lastNote = midiToName(chord.bass);
        perc.pulse = 1.0;
        if (perc.volume > 0.74 && this.chordIndex % 2 === 0) {
          this.playCymbalSwell(0.45);
        }
      } else if (barStep === 4) {
        // Fifth interval timpani answer!
        this.playTimpani(chord.bass + 7, 0.56);
        perc.lastNote = midiToName(chord.bass + 7);
        perc.pulse = 0.72;
      } else if (barStep === 6 && perc.pitch > 0.5) {
        // Driving timpani pickup roll when percussion pitch/energy is raised!
        this.playTimpani(chord.bass + 7, 0.38);
        perc.pulse = 0.5;
      } else if (barStep === 7 && perc.pitch > 0.65) {
        this.playTimpani(chord.bass, 0.45);
        perc.pulse = 0.55;
      }
    }

    // 4. 🎺 BRASS: Heroic French horns & trumpets swelling on strong beats!
    const br = this.sections.brass;
    if (br.volume > 0.08 && (barStep === 0 || (barStep === 4 && (br.volume > 0.5 || isAccent)))) {
      const rootNote = this.pickNoteForRegister(chord.notes, br.pitch, 0);
      const fifthNote = rootNote + 7;
      this.playBrassHorn(rootNote, eighthSec * 4.2, 0.44);
      if (br.tone > 0.48) {
        this.playBrassHorn(fifthNote, eighthSec * 3.8, 0.28);
      }
      br.lastNote = midiToName(rootNote);
      br.pulse = Math.max(br.pulse, 0.92);
    }

    this.stepCount++;
  }

  private pickNoteForRegister(notes: number[], reg: number, octaveShift: number): number {
    const idx = Math.min(notes.length - 1, Math.max(0, Math.floor(reg * notes.length)));
    const boost = reg > 0.78 ? 12 : reg < 0.22 ? -12 : 0;
    return notes[idx] + boost + octaveShift;
  }

  private playStringVoice(midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.buses.get('strings');
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(vel * 0.24, now + Math.min(0.28, dur * 0.35));
    voiceGain.gain.setTargetAtTime(0.0001, now + dur * 0.72, dur * 0.22);

    // Rich 2-oscillator detuned string ensemble + subtle vibrato
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 5.3;
    vibGain.gain.value = freq * 0.0055;
    vib.connect(vibGain);

    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      vibGain.connect(osc.frequency);
      osc.connect(voiceGain);
      osc.start(now);
      osc.stop(now + dur + 0.45);
    }
    vib.start(now);
    vib.stop(now + dur + 0.45);
    voiceGain.connect(bus.filter);
  }

  private playWoodwind(midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.buses.get('woodwinds');
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vel * 0.32, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Pure flute/clarinet harmonic blend
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.value = freq;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2;
    const overGain = ctx.createGain();
    overGain.gain.value = 0.22;

    osc1.connect(g);
    osc2.connect(overGain);
    overGain.connect(g);
    g.connect(bus.filter);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.05);
    osc2.stop(now + dur + 0.05);
  }

  private playBrassHorn(midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.buses.get('brass');
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    // Brass flare filter envelope ("bwaaahm!")
    const flare = ctx.createBiquadFilter();
    flare.type = 'lowpass';
    flare.Q.value = 2.1;
    flare.frequency.setValueAtTime(freq * 1.4, now);
    flare.frequency.exponentialRampToValueAtTime(
      Math.min(5400, freq * (3.2 + this.sections.brass.tone * 4.2)),
      now + 0.22
    );
    flare.frequency.exponentialRampToValueAtTime(freq * 1.8, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vel * 0.28, now + 0.14);
    g.gain.setTargetAtTime(0.0001, now + dur * 0.7, dur * 0.2);

    for (const detune of [-5, 5]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(flare);
      osc.start(now);
      osc.stop(now + dur + 0.35);
    }

    flare.connect(g);
    g.connect(bus.filter);
  }

  private playTimpani(midi: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.buses.get('percussion');
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    const freq = midiToFreq(midi);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.24, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.075);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(freq * 1.5, now);
    body.frequency.exponentialRampToValueAtTime(freq, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vel * 0.52, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    const bodyG = ctx.createGain();
    bodyG.gain.value = 0.25;

    osc.connect(g);
    body.connect(bodyG);
    bodyG.connect(g);
    g.connect(bus.filter);

    osc.start(now);
    body.start(now);
    osc.stop(now + 0.75);
    body.stop(now + 0.75);
  }

  private playCymbalSwell(vel: number): void {
    const ctx = this.ctx;
    const bus = this.buses.get('percussion');
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    const dur = 1.2;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.42));
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4200;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vel * 0.22, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(hp);
    hp.connect(g);
    g.connect(bus.filter);
    src.start(now);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
