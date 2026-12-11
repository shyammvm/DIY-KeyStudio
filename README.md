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

### 2. Add songs to `src/data/lessons.ts`
Built-in lessons and songs live in the `LESSONS` array inside `src/data/lessons.ts`. Add a new object at the end of `LESSONS` using the `songSeq` helper:

```ts
  {
    id: 'my-custom-song',
    level: 'Beginner', // 'Beginner' | 'Intermediate' | 'Expert'
    category: 'Repertoire',
    module: '13. My Custom Songs',
    title: 'My Song Title',
    subtitle: 'Short description shown in the sidebar',
    hand: 'both', // 'right' | 'left' | 'both'
    timeSignature: [4, 4],
    defaultBpm: 90,
    minBpm: 50,
    maxBpm: 140,
    focusRange: [48, 76], // MIDI note range for Zoomed Keys (C3=48, C4=60, C5=72)
    tip: 'Practice tip shown at the bottom of the screen.',
    events: songSeq(
      'my-custom-song',
      // Syntax: NoteName:DurationInBeats | R:Duration for rests | + for chords
      'C3+E4:1 G4:1 C5:2 | G2+D4:1 B4:1 G4:2 | C3+E4:0.5 G4:0.5 C5:1 R:2'
    ),
  },
```

- Single note length defaults to `1` beat (quarter note) if you omit `:duration`.
- Use `0.5` for eighth notes, `2` for half notes, `4` for whole notes, `R:1` for rests.
- Combine notes into chords with `+` (for example `C3+G3+E4+C5:2`).
- If you want per-step finger numbers or hints, use `seq(...)` instead of `songSeq(...)` (see existing examples in `src/data/lessons.ts`).

### 3. Build check & publish
```bash
npm run build
git add src/data/lessons.ts
git commit -m "Add new songs"
git push
```

If you enable GitHub Pages in your repo (**Settings -> Pages -> Source: GitHub Actions**), `.github/workflows/deploy.yml` rebuilds and updates your live site automatically on every push to `main`.

