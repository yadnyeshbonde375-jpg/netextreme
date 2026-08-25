const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const HOST_PIN = process.env.HOST_PIN || '1234';
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'leaderboard.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    members TEXT DEFAULT '',
    r1_score INTEGER DEFAULT 0,
    r2_score INTEGER DEFAULT 0,
    r3_score INTEGER DEFAULT 0,
    r1_checks TEXT DEFAULT '{}',
    r2_checks TEXT DEFAULT '{}',
    r3_checks TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

// ---- Judging rubric (edit points/criteria here — server is the source of truth) ----
const RUBRIC = {
  r1: {
    label: 'Round 1 · Mystery Makes History',
    items: [
      { key: 'correct',   text: 'Identified the correct answer',        points: 15 },
      { key: 'reasoning', text: 'Explained reasoning clearly',          points: 10 },
      { key: 'time',      text: 'Answered within time limit',           points: 5 }
    ]
  },
  r2: {
    label: 'Round 2 · Packets Make Progress',
    items: [
      { key: 'config',       text: 'Configuration completed correctly',       points: 20 },
      { key: 'connectivity', text: 'Full connectivity, no errors',            points: 10 },
      { key: 'time',         text: 'Completed within time limit',             points: 5 },
      { key: 'practice',     text: 'Followed documentation best practice',    points: 5 }
    ]
  },
  r3: {
    label: 'Round 3 · Pitch to Prosper',
    items: [
      { key: 'clarity',   text: 'Clear, well-structured presentation', points: 10 },
      { key: 'accuracy',  text: 'Technically accurate content',        points: 10 },
      { key: 'qa',        text: 'Handled Q&A well',                    points: 10 },
      { key: 'teamwork',  text: 'Strong team collaboration',           points: 5 }
    ]
  }
};

function computeScore(round, checks) {
  const rubric = RUBRIC[round];
  if (!rubric) return 0;
  let sum = 0;
  for (const item of rubric.items) {
    if (checks && checks[item.key]) sum += item.points;
  }
  return sum;
}

// ---- Simple host-auth tokens (in-memory; good enough for a single-event tool) ----
const tokens = new Set();
function issueToken() {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.add(t);
  return t;
}
function isAuthed(req) {
  const auth = req.headers['authorization'] || '';
  const token = auth.replace('Bearer ', '').trim();
  return tokens.has(token);
}

// ---- Live push (Server-Sent Events) so every open screen updates instantly ----
const sseClients = new Set();
function broadcast() {
  const payload = `data: ${JSON.stringify(getSnapshot())}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch (e) { sseClients.delete(res); }
  }
}

function getSnapshot() {
  const rows = db.prepare('SELECT * FROM teams').all();
  const teams = rows.map(r => ({
    id: r.id,
    name: r.name,
    members: r.members,
    r1: r.r1_score, r2: r.r2_score, r3: r.r3_score,
    r1_checks: JSON.parse(r.r1_checks || '{}'),
    r2_checks: JSON.parse(r.r2_checks || '{}'),
    r3_checks: JSON.parse(r.r3_checks || '{}'),
    total: r.r1_score + r.r2_score + r.r3_score
  })).sort((a, b) => b.total - a.total);
  return { teams, rubric: RUBRIC, updatedAt: new Date().toISOString() };
}

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => (data += c));
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml'
};

function serveStatic(req, res, urlPath) {
  const safePath = path.normalize(urlPath === '/' ? '/index.html' : urlPath);
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    // --- Live stream ---
    if (p === '/api/stream' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      });
      res.write(`data: ${JSON.stringify(getSnapshot())}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // --- Read current state (used on first page load / fallback) ---
    if (p === '/api/teams' && req.method === 'GET') {
      return sendJSON(res, 200, getSnapshot());
    }

    // --- Host login ---
    if (p === '/api/auth/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.pin === HOST_PIN) {
        return sendJSON(res, 200, { token: issueToken() });
      }
      return sendJSON(res, 401, { error: 'Incorrect PIN' });
    }

    // --- Add team ---
    if (p === '/api/teams' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const body = await readBody(req);
      const name = (body.name || '').trim();
      const members = (body.members || '').trim();
      if (!name) return sendJSON(res, 400, { error: 'Team name required' });
      const exists = db.prepare('SELECT id FROM teams WHERE lower(name) = lower(?)').get(name);
      if (exists) return sendJSON(res, 409, { error: 'Team name already exists' });
      const id = 't' + crypto.randomBytes(6).toString('hex');
      db.prepare('INSERT INTO teams (id, name, members) VALUES (?, ?, ?)').run(id, name, members);
      broadcast();
      return sendJSON(res, 201, { id });
    }

    // --- Delete team ---
    const teamMatch = p.match(/^\/api\/teams\/([^/]+)$/);
    if (teamMatch && req.method === 'DELETE') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      db.prepare('DELETE FROM teams WHERE id = ?').run(teamMatch[1]);
      broadcast();
      return sendJSON(res, 200, { ok: true });
    }

    // --- Update participants ---
    const membersMatch = p.match(/^\/api\/teams\/([^/]+)\/members$/);
    if (membersMatch && req.method === 'PUT') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const body = await readBody(req);
      db.prepare('UPDATE teams SET members = ? WHERE id = ?').run((body.members || '').trim(), membersMatch[1]);
      broadcast();
      return sendJSON(res, 200, { ok: true });
    }

    // --- Update round checklist -> server computes the score ---
    const roundMatch = p.match(/^\/api\/teams\/([^/]+)\/round\/(r1|r2|r3)$/);
    if (roundMatch && req.method === 'PUT') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const [, id, round] = roundMatch;
      const body = await readBody(req);
      const checks = body.checks || {};
      const score = computeScore(round, checks);
      db.prepare(`UPDATE teams SET ${round}_score = ?, ${round}_checks = ? WHERE id = ?`)
        .run(score, JSON.stringify(checks), id);
      broadcast();
      return sendJSON(res, 200, { score });
    }

    // --- Reset all scores ---
    if (p === '/api/reset' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      db.exec(`UPDATE teams SET r1_score=0, r2_score=0, r3_score=0, r1_checks='{}', r2_checks='{}', r3_checks='{}'`);
      broadcast();
      return sendJSON(res, 200, { ok: true });
    }

    if (p.startsWith('/api/')) {
      return sendJSON(res, 404, { error: 'Not found' });
    }

    return serveStatic(req, res, p);
  } catch (err) {
    console.error(err);
    return sendJSON(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => {
  console.log(`NetXtreme leaderboard running at http://localhost:${PORT}`);
  console.log(`Host PIN: ${HOST_PIN}  (override with HOST_PIN env var)`);
});
