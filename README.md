# MAESTRO! 🎼🎻🎺

An interactive webcam symphony orchestra conductor powered by local **MediaPipe Face + Pose Tracking** and a lush real-time **Web Audio Symphonic Synthesizer**.

**Play Live:** https://mycresta.github.io/maestro/

## How to Conduct
- **👀 Look / Turn Your Head to Focus Any Section:**
  - Look **Far Left** → **🎻 Strings** (Violins & Cellos)
  - Look **Mid-Left** → **🪈 Woodwinds** (Flutes & Clarinets)
  - Look **Center** → **🎼 Full Orchestra (Tutti)**
  - Look **Mid-Right** → **🥁 Percussion & Timpani**
  - Look **Far Right** → **🎺 Brass** (French Horns & Trumpets)
- **🪄 Right Hand (Baton):** Height controls **Pitch Register** (low cellos → soaring violins), and conducting motion drives **Tempo & Beat Accents**.
- **✋ Left Hand (Expression):** Height swells **Volume / Dynamics (`ppp → fff`)** for the section you're looking at, while arm openness sweeps **Tone Brightness** (mellow velvet → radiant concert brilliance).
- **Zero Backend / 100% In-Browser:** Runs Web Audio synthesis with a procedurally generated concert-hall convolution reverb and local MediaPipe WASM models.

## Local Development
```bash
npm install
npm run dev
```
