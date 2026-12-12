#!/usr/bin/env python3
"""
Local-only YouTube Piano-to-MIDI transcription server for DIY Key Studio.
Downloads audio from a YouTube URL with yt-dlp and transcribes it to MIDI
using ByteDance's piano_transcription_inference (preferred for solo piano)
or Spotify's basic-pitch as fallback, with automatic BPM detection.
"""

from __future__ import annotations

import base64
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PORT = int(os.environ.get("YT_MIDI_PORT", "8787"))
YOUTUBE_HOST_RE = re.compile(r"(^|\.)(youtube\.com|youtu\.be)$", re.IGNORECASE)

_PIANO_TRANSCRIBER = None


def find_executable(name: str) -> str | None:
    """Find an executable on PATH or inside the same bin dir as sys.executable."""
    found = shutil.which(name)
    if found:
        return found
    candidate = os.path.join(os.path.dirname(sys.executable), name)
    if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
        return candidate
    return None


def has_piano_transcription() -> bool:
    try:
        import piano_transcription_inference  # noqa: F401
        return True
    except Exception:
        return False


def has_basic_pitch() -> bool:
    if find_executable("basic-pitch"):
        return True
    try:
        import basic_pitch  # noqa: F401
        return True
    except Exception:
        return False


def is_valid_youtube_url(raw_url: str) -> bool:
    try:
        parsed = urlparse(raw_url.strip())
    except Exception:
        return False
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    host = parsed.hostname or ""
    return bool(YOUTUBE_HOST_RE.search(host))


def get_piano_transcriber():
    global _PIANO_TRANSCRIBER
    if _PIANO_TRANSCRIBER is not None:
        return _PIANO_TRANSCRIBER

    import torch
    from piano_transcription_inference import PianoTranscription

    # PyTorch 2.6+ defaults weights_only=True, which can fail on older checkpoints.
    orig_load = torch.load

    def _compat_load(*args, **kwargs):
        kwargs.setdefault("weights_only", False)
        return orig_load(*args, **kwargs)

    torch.load = _compat_load
    try:
        _PIANO_TRANSCRIBER = PianoTranscription(device="cpu")
    finally:
        torch.load = orig_load

    return _PIANO_TRANSCRIBER


def detect_bpm(wav_path: str) -> int:
    """Estimate song BPM with librosa, falling back to 90 BPM."""
    try:
        import librosa
        import numpy as np

        y, sr = librosa.load(wav_path, sr=22050, mono=True, duration=90.0)
        tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
        bpm_val = float(np.atleast_1d(tempo)[0])
        if bpm_val <= 0 or np.isnan(bpm_val):
            return 90
        while bpm_val < 55:
            bpm_val *= 2
        while bpm_val > 165:
            bpm_val /= 2
        return max(45, min(180, int(round(bpm_val))))
    except Exception:
        return 90


def clean_and_retempo_midi(midi_path: str, bpm: int) -> bytes:
    """
    Re-encode transcribed MIDI at the detected BPM while preserving real-world timing,
    removing sustain-pedal stretching (CC64), pitch bends, quiet ghost notes,
    and ultra-short duplicate re-triggers so falling notes & sheet music stay crisp.
    """
    import mido

    mid = mido.MidiFile(midi_path)
    ppq = mid.ticks_per_beat or 480
    old_tempo = 500000  # default 120 BPM
    for track in mid.tracks:
        for msg in track:
            if msg.type == "set_tempo":
                old_tempo = msg.tempo
                break

    new_tempo = mido.bpm2tempo(bpm)
    tempo_scale = old_tempo / float(new_tempo)
    ticks_per_sec = ppq * (1_000_000.0 / float(new_tempo))
    min_dur_ticks = max(1, int(round(0.075 * ticks_per_sec)))   # 75 ms minimum note length
    dedup_gap_ticks = max(1, int(round(0.085 * ticks_per_sec))) # 85 ms same-pitch echo window

    notes: list[tuple[int, int, int, int]] = []  # (start_tick, end_tick, pitch, velocity)
    for track in mid.tracks:
        abs_tick = 0
        active: dict[int, tuple[int, int]] = {}
        for msg in track:
            abs_tick += int(round(msg.time * tempo_scale))
            if msg.type == "note_on" and msg.velocity > 0:
                if msg.note in active:
                    st, vel = active.pop(msg.note)
                    notes.append((st, abs_tick, msg.note, vel))
                active[msg.note] = (abs_tick, msg.velocity)
            elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
                if msg.note in active:
                    st, vel = active.pop(msg.note)
                    notes.append((st, abs_tick, msg.note, vel))
        for pitch, (st, vel) in active.items():
            notes.append((st, abs_tick + min_dur_ticks, pitch, vel))

    # Filter out ghost notes, out-of-piano-range notes, and tiny artifacts
    filtered = [
        (st, max(st + min_dur_ticks, en), pitch, vel)
        for (st, en, pitch, vel) in notes
        if vel >= 36 and 21 <= pitch <= 108 and (en - st) >= min_dur_ticks
    ]
    filtered.sort(key=lambda x: (x[0], x[2]))

    # Deduplicate rapid same-pitch re-triggers and prevent same-pitch overlap
    cleaned_by_pitch: dict[int, list[list[int]]] = {}
    for st, en, pitch, vel in filtered:
        bucket = cleaned_by_pitch.setdefault(pitch, [])
        if bucket and (st - bucket[-1][0]) < dedup_gap_ticks:
            # Keep whichever has higher velocity / longer duration
            if vel > bucket[-1][3]:
                bucket[-1] = [st, max(en, bucket[-1][1]), pitch, vel]
            else:
                bucket[-1][1] = max(bucket[-1][1], en)
            continue
        if bucket and bucket[-1][1] > st:
            bucket[-1][1] = max(bucket[-1][0] + 1, st - 1)
        bucket.append([st, en, pitch, vel])

    events: list[tuple[int, int, int, int]] = []  # (tick, kind_order, pitch, velocity)
    for bucket in cleaned_by_pitch.values():
        for st, en, pitch, vel in bucket:
            events.append((st, 1, pitch, vel))
            events.append((en, 0, pitch, 0))  # note_off before note_on at same tick

    events.sort(key=lambda x: (x[0], x[1], x[2]))

    out_mid = mido.MidiFile(ticks_per_beat=ppq)
    out_track = mido.MidiTrack()
    out_track.append(mido.MetaMessage("set_tempo", tempo=new_tempo, time=0))

    prev_tick = 0
    for tick, kind_order, pitch, vel in events:
        delta = max(0, tick - prev_tick)
        prev_tick = tick
        if kind_order == 1:
            out_track.append(mido.Message("note_on", note=pitch, velocity=vel, time=delta))
        else:
            out_track.append(mido.Message("note_off", note=pitch, velocity=0, time=delta))

    out_mid.tracks.append(out_track)

    with tempfile.NamedTemporaryFile(suffix=".mid", delete=False) as tmp_out:
        tmp_out_path = tmp_out.name
    try:
        out_mid.save(tmp_out_path)
        with open(tmp_out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(tmp_out_path):
            os.remove(tmp_out_path)


def transcribe_youtube_to_midi(url: str) -> tuple[str, bytes]:
    yt_dlp = find_executable("yt-dlp")
    if not yt_dlp:
        raise RuntimeError("yt-dlp is not installed. Run: pip install yt-dlp")

    use_piano_model = has_piano_transcription()
    if not use_piano_model and not has_basic_pitch():
        raise RuntimeError(
            "No transcription model installed. Run: pip install piano-transcription-inference"
        )

    with tempfile.TemporaryDirectory(prefix="diy-keystudio-yt-") as tmpdir:
        title_proc = subprocess.run(
            [yt_dlp, "--no-playlist", "--print", "%(title)s", url],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        title = (title_proc.stdout.strip().splitlines() or ["YouTube Piano Song"])[0]
        title = re.sub(r"\s+", " ", title).strip() or "YouTube Piano Song"

        audio_template = os.path.join(tmpdir, "audio.%(ext)s")
        dl_proc = subprocess.run(
            [
                yt_dlp,
                "--no-playlist",
                "-x",
                "--audio-format",
                "wav",
                "-o",
                audio_template,
                url,
            ],
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if dl_proc.returncode != 0:
            err = dl_proc.stderr.strip() or dl_proc.stdout.strip() or "yt-dlp failed"
            raise RuntimeError(f"Failed to download YouTube audio: {err}")

        wav_files = glob.glob(os.path.join(tmpdir, "*.wav"))
        if not wav_files:
            raise RuntimeError("No WAV audio file produced by yt-dlp (ensure ffmpeg is installed).")
        wav_path = wav_files[0]

        detected_bpm = detect_bpm(wav_path)
        raw_midi_path = os.path.join(tmpdir, "transcribed.mid")

        if use_piano_model:
            import librosa
            from piano_transcription_inference import sample_rate

            transcriber = get_piano_transcriber()
            audio, _ = librosa.load(wav_path, sr=sample_rate, mono=True)
            transcriber.transcribe(audio, raw_midi_path)
        else:
            from basic_pitch.inference import predict_and_save
            from basic_pitch import ICASSP_2022_MODEL_PATH

            midi_out_dir = os.path.join(tmpdir, "midi_out")
            os.makedirs(midi_out_dir, exist_ok=True)
            predict_and_save(
                [wav_path],
                midi_out_dir,
                save_midi=True,
                sonify_midi=False,
                save_model_outputs=False,
                save_notes=False,
                model_or_model_path=ICASSP_2022_MODEL_PATH,
                onset_threshold=0.6,
                frame_threshold=0.45,
                minimum_note_length=120.0,
                minimum_frequency=27.5,
                maximum_frequency=4186.0,
                midi_tempo=float(detected_bpm),
            )
            midi_files = glob.glob(os.path.join(midi_out_dir, "*.mid"))
            if not midi_files:
                raise RuntimeError("basic-pitch completed but produced no .mid file.")
            raw_midi_path = midi_files[0]

        midi_bytes = clean_and_retempo_midi(raw_midi_path, detected_bpm)
        return title, midi_bytes


class YtMidiHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send_json(HTTPStatus.NO_CONTENT, {})

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") == "/api/yt-midi/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "ytdlp": bool(find_executable("yt-dlp")),
                    "ffmpeg": bool(find_executable("ffmpeg")),
                    "basicPitch": has_piano_transcription() or has_basic_pitch(),
                },
            )
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/api/yt-midi/transcribe":
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(content_len)
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON request body."})
            return

        url = str(data.get("url", "")).strip()
        if not is_valid_youtube_url(url):
            self._send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "Please enter a valid youtube.com or youtu.be URL."},
            )
            return

        try:
            title, midi_bytes = transcribe_youtube_to_midi(url)
            self._send_json(
                HTTPStatus.OK,
                {
                    "title": title,
                    "midiBase64": base64.b64encode(midi_bytes).decode("ascii"),
                },
            )
        except Exception as exc:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

    def log_message(self, format: str, *args: object) -> None:
        sys.stderr.write(f"[yt-midi] {format % args}\n")


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), YtMidiHandler)
    print(f"DIY Key Studio YouTube-to-MIDI server listening on http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.server_close()
