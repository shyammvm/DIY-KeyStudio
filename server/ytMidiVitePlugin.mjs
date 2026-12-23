import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function sanitizeFilename(title) {
  const cleaned = String(title || 'Imported Song')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || 'Imported Song';
}

export function ytMidiDevServerPlugin() {
  let child = null;

  const getPythonBin = () => {
    const venvPy = path.resolve(process.cwd(), '.venv-yt/bin/python3');
    return fs.existsSync(venvPy) ? venvPy : 'python3';
  };

  const ensureStarted = () => {
    if (child && child.exitCode === null && !child.killed) {
      return true;
    }
    const scriptPath = path.resolve(process.cwd(), 'server/yt_midi_server.py');
    if (!fs.existsSync(scriptPath)) {
      return false;
    }
    const pythonBin = getPythonBin();
    child = spawn(pythonBin, [scriptPath], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr?.on('data', (chunk) => {
      const msg = chunk.toString().trim();
      if (msg) console.log(msg);
    });
    child.on('exit', () => {
      child = null;
    });
    return true;
  };

  const stopChild = () => {
    if (child && child.exitCode === null && !child.killed) {
      child.kill('SIGTERM');
    }
    child = null;
  };

  return {
    name: 'yt-midi-dev-server',
    apply: 'serve',
    configureServer(server) {
      ensureStarted();

      server.middlewares.use('/api/yt-midi/start', (req, res, next) => {
        if (req.method !== 'POST') return next();
        const started = ensureStarted();
        sendJson(res, started ? 200 : 500, { started });
      });

      server.middlewares.use('/api/yt-midi/restart', (req, res, next) => {
        if (req.method !== 'POST') return next();
        stopChild();
        setTimeout(() => {
          const started = ensureStarted();
          sendJson(res, started ? 200 : 500, { restarted: started });
        }, 250);
      });

      server.middlewares.use('/api/songs/open-folder', (req, res, next) => {
        if (req.method !== 'POST') return next();
        const songsDir = path.resolve(process.cwd(), 'src/songs');
        fs.mkdirSync(songsDir, { recursive: true });
        const cmd =
          process.platform === 'darwin'
            ? 'open'
            : process.platform === 'win32'
              ? 'explorer'
              : 'xdg-open';
        const opener = spawn(cmd, [songsDir], { detached: true, stdio: 'ignore' });
        opener.unref();
        sendJson(res, 200, { ok: true, path: songsDir });
      });

      server.middlewares.use('/api/songs/save', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const body = await readJsonBody(req);
          const midiBase64 = String(body.midiBase64 || '');
          if (!midiBase64) {
            return sendJson(res, 400, { error: 'Missing midiBase64' });
          }
          const songsDir = path.resolve(process.cwd(), 'src/songs');
          fs.mkdirSync(songsDir, { recursive: true });

          const base = sanitizeFilename(body.title);
          let fileName = `${base}.mid`;
          let targetPath = path.join(songsDir, fileName);
          let counter = 2;
          while (fs.existsSync(targetPath)) {
            fileName = `${base} (${counter}).mid`;
            targetPath = path.join(songsDir, fileName);
            counter += 1;
          }

          fs.writeFileSync(targetPath, Buffer.from(midiBase64, 'base64'));
          sendJson(res, 200, { ok: true, fileName, relPath: fileName });
        } catch (err) {
          sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to save song' });
        }
      });

      server.middlewares.use('/api/songs/delete', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const body = await readJsonBody(req);
          const relPath = String(body.relPath || '').trim();
          if (!relPath) {
            return sendJson(res, 400, { error: 'Missing relPath' });
          }
          const songsDir = path.resolve(process.cwd(), 'src/songs');
          const resolved = path.resolve(songsDir, relPath);
          if (!resolved.startsWith(songsDir + path.sep)) {
            return sendJson(res, 403, { error: 'Invalid path' });
          }
          if (fs.existsSync(resolved) && /\.(mid|midi)$/i.test(resolved)) {
            fs.unlinkSync(resolved);
          }
          sendJson(res, 200, { ok: true });
        } catch (err) {
          sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to delete song' });
        }
      });

      server.httpServer?.once('close', stopChild);
      process.once('exit', stopChild);
    },
  };
}
