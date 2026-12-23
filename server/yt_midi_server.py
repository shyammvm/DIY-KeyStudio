#!/usr/bin/env python3
"""
Local-only YouTube & Audio Piano-to-MIDI transcription server + CLI for DIY Key Studio.
Transcribes audio to MIDI using ByteDance's piano_transcription_inference (preferred
for solo piano), Transkun v2, or Spotify's basic-pitch as fallback, with automatic
beat-grid alignment and rhythmic quantization.
"""

from __future__ import annotations

import base64
import contextlib
import glob
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PORT = int(os.environ.get("YT_MIDI_PORT", "8787"))
YOUTUBE_HOST_RE = re.compile(r"(^|\.)(youtube\.com|youtu\.be)$", re.IGNORECASE)

_TRANSKUN_MODEL = None
_PIANO_TRANSCRIBER = None
_LOG_LOCK = threading.Lock()
_TRANSCRIBE_LOGS: list[str] = []
_TRANSCRIBE_BUSY = False


def reset_logs() -> None:
    with _LOG_LOCK:
        _TRANSCRIBE_LOGS.clear()


def append_log(message: str) -> None:
    msg = str(message).strip()
    if not msg:
        return
    with _LOG_LOCK:
        _TRANSCRIBE_LOGS.append(msg)
        if len(_TRANSCRIBE_LOGS) > 200:
            del _TRANSCRIBE_LOGS[: len(_TRANSCRIBE_LOGS) - 200]


class _LogTee(io.TextIOBase):
    """Forwards stdout lines to both the original stream and the live log buffer."""

    def __init__(self, orig_stream: io.TextIOBase) -> None:
        self._orig = orig_stream
        self._buf = ""

    def write(self, s: str) -> int:
        self._orig.write(s)
        self._buf += s
        while "\n" in self._buf or "\r" in self._buf:
            sep_idx = min(
                [i for i in (self._buf.find("\n"), self._buf.find("\r")) if i != -1]
            )
            line = self._buf[:sep_idx].strip()
            self._buf = self._buf[sep_idx + 1 :]
            if line:
                append_log(line)
        return len(s)

    def flush(self) -> None:
        self._orig.flush()


def find_executable(name: str) -> str | None:
    """Find an executable on PATH or inside the same bin dir as sys.executable."""
    found = shutil.which(name)
    if found:
        return found
    candidate = os.path.join(os.path.dirname(sys.executable), name)
    if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
        return candidate
    return None


def has_transkun() -> bool:
    try:
        import transkun  # noqa: F401
        return True
    except Exception:
        return False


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


def get_transkun_model():
    global _TRANSKUN_MODEL
    if _TRANSKUN_MODEL is not None:
        return _TRANSKUN_MODEL

    import importlib.resources
    import moduleconf
    import torch

    pkg_files = importlib.resources.files("transkun")
    weight_path = str(pkg_files.joinpath("pretrained/2.0.pt"))
    conf_path = str(pkg_files.joinpath("pretrained/2.0.conf"))

    conf_manager = moduleconf.parseFromFile(conf_path)
    TransKun = conf_manager["Model"].module.TransKun
    conf = conf_manager["Model"].config

    checkpoint = torch.load(weight_path, map_location="cpu", weights_only=False)
    model = TransKun(conf=conf).to("cpu")
    state_dict = checkpoint.get("best_state_dict") or checkpoint["state_dict"]
    model.load_state_dict(state_dict, strict=False)
    model.eval()

    _TRANSKUN_MODEL = model
    return _TRANSKUN_MODEL


def transcribe_with_transkun(audio_path: str, out_midi_path: str) -> None:
    import soxr
    import torch
    from transkun.Data import writeMidi
    from transkun.transcribe import readAudio

    model = get_transkun_model()
    fs, audio = readAudio(audio_path)
    if fs != model.fs:
        audio = soxr.resample(audio, fs, model.fs)

    with torch.no_grad():
        x = torch.from_numpy(audio).to("cpu")
        notes_est = model.transcribe(x, discardSecondHalf=False)

    output_midi = writeMidi(notes_est)
    output_midi.write(out_midi_path)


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


def analyze_beat_grid(wav_path: str) -> tuple[int, list[float]]:
    """Estimate song BPM and beat timestamps (in seconds) with librosa."""
    try:
        import librosa
        import numpy as np

        y, sr = librosa.load(wav_path, sr=22050, mono=True)
        onset_env = librosa.onset.onset_strength(y=y, sr=sr)
        tempo, beat_frames = librosa.beat.beat_track(
            onset_envelope=onset_env,
            sr=sr,
            trim=False,
        )
        beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()

        bpm_val = float(np.atleast_1d(tempo)[0])
        if bpm_val <= 0 or np.isnan(bpm_val):
            bpm_val = 90.0

        # Normalize tempo into a comfortable piano range and keep beat_times in sync.
        while bpm_val < 55.0:
            bpm_val *= 2.0
            if len(beat_times) >= 2:
                subdivided: list[float] = []
                for idx in range(len(beat_times) - 1):
                    t0, t1 = beat_times[idx], beat_times[idx + 1]
                    subdivided.append(t0)
                    subdivided.append(0.5 * (t0 + t1))
                subdivided.append(beat_times[-1])
                beat_times = subdivided

        while bpm_val > 165.0:
            bpm_val /= 2.0
            if len(beat_times) >= 4:
                beat_times = beat_times[::2]

        if len(beat_times) >= 4:
            diffs = np.diff(beat_times)
            valid_diffs = diffs[(diffs > 0.2) & (diffs < 2.0)]
            if len(valid_diffs) > 0:
                median_beat = float(np.median(valid_diffs))
                if median_beat > 0:
                    bpm_val = 60.0 / median_beat

        bpm = max(45, min(180, int(round(bpm_val))))
        return bpm, beat_times
    except Exception:
        return 90, []


def detect_bpm(wav_path: str) -> int:
    """Estimate song BPM with librosa, falling back to 90 BPM."""
    bpm, _ = analyze_beat_grid(wav_path)
    return bpm


def _sec_to_beat(t_sec: float, beat_times: list[float], bpm: int) -> float:
    """Map a timestamp in seconds to a musical beat position using beat_times."""
    beat_period = 60.0 / float(max(45, bpm))
    if len(beat_times) < 4:
        return t_sec / beat_period

    if t_sec <= beat_times[0]:
        return (t_sec - beat_times[0]) / beat_period
    if t_sec >= beat_times[-1]:
        return float(len(beat_times) - 1) + (t_sec - beat_times[-1]) / beat_period

    # Binary search for the enclosing beat interval
    lo, hi = 0, len(beat_times) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if beat_times[mid] <= t_sec:
            lo = mid
        else:
            hi = mid

    t0, t1 = beat_times[lo], beat_times[hi]
    span = max(1e-6, t1 - t0)
    return float(lo) + (t_sec - t0) / span


def clean_and_retempo_midi(
    midi_path: str,
    bpm: int,
    beat_times: list[float] | None = None,
) -> bytes:
    """
    Re-encode transcribed MIDI at the detected BPM with beat-grid alignment and
    rhythmic quantization, removing sustain-pedal stretching (CC64), pitch bends,
    quiet ghost notes, and ultra-short duplicate re-triggers so falling notes &
    sheet music stay crisp and in-rhythm.
    """
    import mido

    mid = mido.MidiFile(midi_path)
    ppq = mid.ticks_per_beat or 480
    new_tempo = mido.bpm2tempo(bpm)

    # Extract notes in real-world seconds, honoring tempo events and CC64 sustain pedal.
    notes_sec: list[tuple[float, float, int, int]] = []  # (start_sec, end_sec, pitch, velocity)
    max_sustain_sec = 4.5
    for track in mid.tracks:
        cur_tempo = 500000  # default 120 BPM
        cur_sec = 0.0
        pedal_down = False
        active: dict[int, tuple[float, int]] = {}
        sustained: dict[int, tuple[float, int]] = {}
        for msg in track:
            if msg.time > 0:
                cur_sec += mido.tick2second(msg.time, ppq, cur_tempo)
            if msg.type == "set_tempo":
                cur_tempo = msg.tempo
            elif msg.type == "control_change" and msg.control == 64:
                next_down = msg.value >= 64
                if pedal_down and not next_down:
                    for pitch, (st_sec, vel) in sustained.items():
                        notes_sec.append((st_sec, min(cur_sec, st_sec + max_sustain_sec), pitch, vel))
                    sustained.clear()
                pedal_down = next_down
            elif msg.type == "note_on" and msg.velocity > 0:
                if msg.note in sustained:
                    st_sec, vel = sustained.pop(msg.note)
                    notes_sec.append((st_sec, min(cur_sec, st_sec + max_sustain_sec), msg.note, vel))
                if msg.note in active:
                    st_sec, vel = active.pop(msg.note)
                    notes_sec.append((st_sec, cur_sec, msg.note, vel))
                active[msg.note] = (cur_sec, msg.velocity)
            elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
                if msg.note in active:
                    st_sec, vel = active.pop(msg.note)
                    if pedal_down:
                        sustained[msg.note] = (st_sec, vel)
                    else:
                        notes_sec.append((st_sec, cur_sec, msg.note, vel))
        for pitch, (st_sec, vel) in active.items():
            notes_sec.append((st_sec, cur_sec + 0.08, pitch, vel))
        for pitch, (st_sec, vel) in sustained.items():
            notes_sec.append((st_sec, min(cur_sec + 0.08, st_sec + max_sustain_sec), pitch, vel))

    # Filter out ghost notes, out-of-piano-range notes, and tiny artifacts (< 65 ms)
    valid_sec = [
        (st_sec, max(st_sec + 0.065, en_sec), pitch, vel)
        for (st_sec, en_sec, pitch, vel) in notes_sec
        if vel >= 36 and 21 <= pitch <= 108 and (en_sec - st_sec) >= 0.065
    ]

    if not valid_sec:
        out_mid = mido.MidiFile(ticks_per_beat=ppq)
        out_track = mido.MidiTrack()
        out_track.append(mido.MetaMessage("set_tempo", tempo=new_tempo, time=0))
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

    beats_list = beat_times or []
    notes_beat = [
        (
            _sec_to_beat(st_sec, beats_list, bpm),
            _sec_to_beat(en_sec, beats_list, bpm),
            pitch,
            vel,
        )
        for (st_sec, en_sec, pitch, vel) in valid_sec
    ]

    # Find optimal beat-grid phase offset (compensates for librosa beat-track onset lag)
    # and choose between 8th-note (2/beat), triplet (3/beat), and 16th-note (4/beat) grids.
    def _best_phase_and_err(div: int) -> tuple[float, float]:
        best_ph = 0.0
        best_err = float("inf")
        steps = 80
        half_span = 0.5 / float(div)
        for i in range(steps + 1):
            ph = -half_span + (2.0 * half_span) * (i / float(steps))
            total = 0.0
            for st_b, _, _, _ in notes_beat:
                shifted = st_b + ph
                total += abs(shifted * div - round(shifted * div)) / float(div)
            mean_e = total / float(len(notes_beat))
            if mean_e < best_err:
                best_err = mean_e
                best_ph = ph
        return best_ph, best_err

    ph_2, err_2 = _best_phase_and_err(2)
    ph_3, err_3 = _best_phase_and_err(3)
    ph_4, err_4 = _best_phase_and_err(4)

    if bpm >= 120 and err_2 <= err_4 * 1.35:
        grid_div, best_phase = 2, ph_2
    elif err_3 < err_4 * 0.85 and err_3 < err_2 * 0.85:
        grid_div, best_phase = 3, ph_3
    elif err_2 <= err_4 * 1.15:
        grid_div, best_phase = 2, ph_2
    else:
        grid_div, best_phase = 4, ph_4

    notes_beat = [(st + best_phase, en + best_phase, p, v) for st, en, p, v in notes_beat]

    # Align leading silence so the song starts promptly while keeping beat phase.
    min_beat = min(st_b for st_b, _, _, _ in notes_beat)
    if min_beat < 0.0:
        import math

        shift = float(math.ceil(-min_beat))
        notes_beat = [(st + shift, en + shift, p, v) for st, en, p, v in notes_beat]
    elif min_beat >= 4.0:
        import math

        trim_beats = float(math.floor(min_beat))
        notes_beat = [(st - trim_beats, en - trim_beats, p, v) for st, en, p, v in notes_beat]

    min_dur_beats = 1.0 / float(grid_div)

    quantized: list[tuple[int, int, int, int]] = []
    for st_b, en_b, pitch, vel in notes_beat:
        q_st_b = max(0.0, round(st_b * grid_div) / float(grid_div))
        raw_dur_b = max(min_dur_beats, en_b - st_b)
        q_dur_b = max(min_dur_beats, round(raw_dur_b * grid_div) / float(grid_div))
        st_tick = int(round(q_st_b * ppq))
        en_tick = max(st_tick + 1, int(round((q_st_b + q_dur_b) * ppq)))
        quantized.append((st_tick, en_tick, pitch, vel))

    quantized.sort(key=lambda x: (x[0], x[2]))
    ticks_per_sec = ppq * (1_000_000.0 / float(new_tempo))
    dedup_gap_ticks = max(
        1,
        int(round(ppq / float(grid_div))),
        int(round(0.115 * ticks_per_sec)),
    )

    # Deduplicate rapid same-pitch re-triggers (<= 1 grid step or ~115ms) and prevent overlap
    cleaned_by_pitch: dict[int, list[list[int]]] = {}
    for st, en, pitch, vel in quantized:
        bucket = cleaned_by_pitch.setdefault(pitch, [])
        if bucket and (st - bucket[-1][0]) <= dedup_gap_ticks:
            # Merge split/echo re-trigger into the previous note
            bucket[-1][1] = max(bucket[-1][1], en)
            bucket[-1][3] = max(bucket[-1][3], vel)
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


def transcribe_audio_to_midi(
    audio_path: str,
    save_raw_path: str | None = None,
    model_choice: str = "auto",
) -> tuple[bytes, dict]:
    """Transcribe a local audio file (wav/mp3/etc.) into cleaned, beat-quantized MIDI bytes."""
    if not os.path.isfile(audio_path):
        raise FileNotFoundError(f"Audio file not found: {audio_path}")

    use_piano_model = has_piano_transcription()
    use_transkun = has_transkun()
    use_basic_pitch = has_basic_pitch()

    if model_choice == "piano_transcription":
        if not use_piano_model:
            raise RuntimeError("piano_transcription_inference is not installed.")
        selected = "piano_transcription"
    elif model_choice == "transkun":
        if not use_transkun:
            raise RuntimeError("transkun is not installed.")
        selected = "transkun"
    elif model_choice == "basic_pitch":
        if not use_basic_pitch:
            raise RuntimeError("basic-pitch is not installed.")
        selected = "basic_pitch"
    else:
        if use_transkun:
            selected = "transkun"
        elif use_piano_model:
            selected = "piano_transcription"
        elif use_basic_pitch:
            selected = "basic_pitch"
        else:
            raise RuntimeError(
                "No transcription model installed. Run: pip install transkun"
            )

    append_log("Analyzing beat grid...")
    detected_bpm, beat_times = analyze_beat_grid(audio_path)
    append_log(f"Detected tempo: {detected_bpm} BPM ({len(beat_times)} beats)")

    with tempfile.TemporaryDirectory(prefix="diy-keystudio-audio-") as tmpdir:
        raw_midi_path = os.path.join(tmpdir, "transcribed.mid")

        if selected == "piano_transcription":
            import librosa
            from piano_transcription_inference import sample_rate

            append_log("Loading piano_transcription_inference model...")
            transcriber = get_piano_transcriber()
            audio, _ = librosa.load(audio_path, sr=sample_rate, mono=True)
            append_log("Transcribing audio to MIDI...")
            with contextlib.redirect_stdout(_LogTee(sys.stdout)):
                transcriber.transcribe(audio, raw_midi_path)
            model_name = "piano_transcription_inference"
        elif selected == "transkun":
            append_log("Loading Transkun v2 model...")
            with contextlib.redirect_stdout(_LogTee(sys.stdout)):
                transcribe_with_transkun(audio_path, raw_midi_path)
            model_name = "transkun_v2"
        else:
            from basic_pitch.inference import predict_and_save
            from basic_pitch import ICASSP_2022_MODEL_PATH

            append_log("Running basic-pitch...")
            midi_out_dir = os.path.join(tmpdir, "midi_out")
            os.makedirs(midi_out_dir, exist_ok=True)
            predict_and_save(
                [audio_path],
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
            model_name = "basic_pitch"

        if save_raw_path:
            shutil.copyfile(raw_midi_path, save_raw_path)

        append_log("Quantizing & cleaning MIDI...")
        midi_bytes = clean_and_retempo_midi(raw_midi_path, detected_bpm, beat_times=beat_times)
        append_log(f"Done ({len(midi_bytes)} bytes MIDI)")
        info = {
            "model": model_name,
            "bpm": detected_bpm,
            "beats": len(beat_times),
        }
        return midi_bytes, info


def transcribe_youtube_to_midi(url: str) -> tuple[str, bytes]:
    yt_dlp = find_executable("yt-dlp")
    if not yt_dlp:
        raise RuntimeError("yt-dlp is not installed. Run: pip install yt-dlp")

    with tempfile.TemporaryDirectory(prefix="diy-keystudio-yt-") as tmpdir:
        append_log("Fetching YouTube video title...")
        title_proc = subprocess.run(
            [yt_dlp, "--no-playlist", "--print", "%(title)s", url],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        title = (title_proc.stdout.strip().splitlines() or ["YouTube Piano Song"])[0]
        title = re.sub(r"\s+", " ", title).strip() or "YouTube Piano Song"
        append_log(f"Downloading audio: {title}")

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

        midi_bytes, _ = transcribe_audio_to_midi(wav_path)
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
        path = self.path.rstrip("/")
        if path == "/api/yt-midi/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "ytdlp": bool(find_executable("yt-dlp")),
                    "ffmpeg": bool(find_executable("ffmpeg")),
                    "basicPitch": has_transkun() or has_piano_transcription() or has_basic_pitch(),
                },
            )
            return
        if path == "/api/yt-midi/logs":
            with _LOG_LOCK:
                logs_copy = list(_TRANSCRIBE_LOGS)
                busy = _TRANSCRIBE_BUSY
            self._send_json(HTTPStatus.OK, {"logs": logs_copy, "busy": busy})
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

        global _TRANSCRIBE_BUSY
        reset_logs()
        _TRANSCRIBE_BUSY = True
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
            append_log(f"ERROR: {exc}")
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
        finally:
            _TRANSCRIBE_BUSY = False

    def log_message(self, format: str, *args: object) -> None:
        sys.stderr.write(f"[yt-midi] {format % args}\n")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="DIY Key Studio Audio-to-MIDI Server & CLI")
    parser.add_argument("--file", "-f", help="Path to a local audio file (.mp3, .wav, etc.) to transcribe")
    parser.add_argument("--out", "-o", help="Output .mid path (defaults to <input>.mid)")
    parser.add_argument("--save-raw", help="Optional path to also save the unquantized raw MIDI")
    parser.add_argument(
        "--model",
        choices=["auto", "piano_transcription", "transkun", "basic_pitch"],
        default="auto",
        help="Model backend to use (default: auto, prefers piano_transcription_inference)",
    )
    args = parser.parse_args()

    if args.file:
        in_path = os.path.abspath(args.file)
        out_path = os.path.abspath(args.out) if args.out else os.path.splitext(in_path)[0] + ".mid"
        raw_path = os.path.abspath(args.save_raw) if args.save_raw else None

        midi_bytes, info = transcribe_audio_to_midi(
            in_path,
            save_raw_path=raw_path,
            model_choice=args.model,
        )
        with open(out_path, "wb") as f:
            f.write(midi_bytes)

        print(
            f"Transcribed {in_path} -> {out_path} "
            f"(model={info['model']}, bpm={info['bpm']}, beats={info['beats']}, bytes={len(midi_bytes)})"
        )
    else:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), YtMidiHandler)
        print(f"DIY Key Studio YouTube-to-MIDI server listening on http://127.0.0.1:{PORT}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down.")
            server.server_close()
