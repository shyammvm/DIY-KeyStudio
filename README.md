# DIY Key Studio

A browser-based MIDI piano tutor built for practicing scales, chords, left/right hand independence, and real pieces with standard sheet music and falling notes. Everything runs locally in your browser with no accounts, servers, or saved data.

> **Note:** This app was vibe coded for personal piano practice — expect rough edges here and there, especially with complex or unusual `.mid` files.

## Using It Online

1. Open the hosted page on a **desktop, laptop, iPad, or tablet** (`640px+` screen width; mobile phones are blocked) using a Web MIDI-supported browser:
   - **Desktop / Android Tablet:** Chrome, Edge, Opera, or Brave.
   - **iPad:** Safari on iPadOS does not support Web MIDI, so use the **WebMIDI Browser** app from the App Store with a USB-C/Lightning adapter or Bluetooth MIDI.
2. Plug in your MIDI keyboard (any USB-MIDI or Bluetooth MIDI keyboard works, including Casio, Yamaha, Roland, Korg, Akai, etc.) and click **Connect MIDI** in the top-right corner.
   - No keyboard plugged in? You can still click keys on screen or play with QWERTY (`A–L` for white keys `C4–D5`, `W E T Y U O P` for sharps).
3. Pick a session from the left sidebar or switch to **Theory, Chords & Scales** in the top bar.
4. Choose a practice mode:
   - **Step-by-Step (Wait):** Pauses on every note/chord until you play the right key(s), or press **Auto-Play** to preview.
   - **Metronome Flow:** Plays against a steady click track and scores early/perfect/late timing.
   - **Smart Tempo Correction:** Automatically adjusts BPM up or down based on whether you rush, drag, or miss notes.
   - **Listen & Watch:** Plays through the piece automatically (can route sound straight back to your keyboard speakers via **Sound: MIDI Out** or use the browser synth).
   - **Free Play & Chords:** Jam freely with live Grand Staff notation and real-time chord detection.
   - **Infinite Practice:** Endless sight-reading & flow generated on the fly across **Beginner**, **Intermediate**, and **Expert** levels (Right, Left, or Both Hands, in either Wait or Beat Flow pace).
5. Drag the **Sheet / Fall / Keys** vertical sliders (or the horizontal bars between them) to resize the layout, and toggle **Sheet + Fall**, **Sheet Only**, or **Fall Only** anytime.

### Loading Your Own MIDI Files Temporarily
Click **+ Add / Import Song (.mid or Notes)** in the sidebar to drop in any `.mid` / `.midi` file or paste note text (`C4 D4 E4:2`). Because the app is stateless by design, imported files stay loaded only until you refresh the tab.

---

## Cloning & Adding Music Permanently

If you want your own copy where extra songs are built into the library permanently (and published to your own GitHub Pages URL):

### 1. Clone and run locally
```bash
git clone https://github.com/<your-username>/<repo-name>.git
cd <repo-name>
npm install
npm run dev
```

### 2. Drop `.mid` / `.midi` files into `src/songs/`
Copy any `.mid` or `.midi` file into `src/songs/` (subfolders like `src/songs/Classical/Fur Elise.mid` work too). They are automatically discovered and bundled into the library — no `.ts` editing required!

*(Optional: if you prefer authoring songs by hand in code, you can still add `songSeq(...)` entries to `src/data/lessons.ts`.)*

### 3. Build check & publish
```bash
npm run build
git add src/songs
git commit -m "Add new songs"
git push
```

If you enable GitHub Pages in your repo (**Settings -> Pages -> Source: GitHub Actions**), `.github/workflows/deploy.yml` rebuilds and updates your live site automatically on every push to `main`.

---

## YouTube Piano to MIDI (Local Only)

When running DIY Key Studio locally, you can paste a **solo piano** YouTube URL inside **Add or Import a Song -> YouTube -> MIDI** to transcribe its notes into a playable lesson. This feature is local-only (not available on the hosted GitHub Pages site) because it uses `yt-dlp` and Spotify's `basic-pitch` ML model on your machine.

### 1. Prerequisites
- **Node.js** & **npm**
- **Python 3.10 or 3.11** (required for prebuilt `basic-pitch` wheels)
- **ffmpeg** (`brew install ffmpeg` on macOS)

### 2. Clone & install dependencies
```bash
git clone https://github.com/shyammvm/DIY-KeyStudio.git
cd DIY-KeyStudio
npm install

# One-time Python setup for YouTube audio -> MIDI transcription
python3.11 -m venv .venv-yt
source .venv-yt/bin/activate
pip install yt-dlp piano-transcription-inference torch
```

### 3. Run the app
```bash
npm run dev
```
`npm run dev` automatically starts the local YouTube-to-MIDI helper server in the background (or you can run `npm run yt-server` separately if needed).

Open the local URL shown by Vite (e.g., `http://localhost:5173`), click **+ Add / Import Song**, open the **YouTube -> MIDI** tab, paste a solo piano YouTube URL, and click **Get Notes**.

> **Tip:** Solo piano videos (live piano covers or Synthesia-style piano videos) transcribe much more cleanly than full-band tracks with vocals and drums.

