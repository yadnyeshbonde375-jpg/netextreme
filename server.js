const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const HOST_PIN = process.env.HOST_PIN || '1234';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const HOST_TOKEN_SECRET = process.env.HOST_TOKEN_SECRET || HOST_PIN;
const PUBLIC_DIR = path.join(__dirname, 'public');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('WARNING: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured.');
}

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

// Stateless host tokens work across Vercel serverless invocations.
function issueToken() {
  const payload = {
    exp: Date.now() + 12 * 60 * 60 * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', HOST_TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function isAuthed(req) {
  const auth = req.headers['authorization'] || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [encoded, suppliedSig] = parts;
  try {
    const expectedSig = crypto.createHmac('sha256', HOST_TOKEN_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(suppliedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return Number(payload.exp) > Date.now();
  } catch {
    return false;
  }
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

async function supabaseRequest(endpoint, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables.');
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    ...options,
    headers: supabaseHeaders(options.headers || {})
  });

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }

  if (!response.ok) {
    const message = data?.message || data?.hint || data?.details || data?.error || text || `Supabase request failed (${response.status})`;
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }
  return data;
}

function mapTeam(r) {
  const r1 = Number(r.r1_score) || 0;
  const r2 = Number(r.r2_score) || 0;
  const r3 = Number(r.r3_score) || 0;
  return {
    id: r.id,
    name: r.name,
    members: r.members || '',
    r1,
    r2,
    r3,
    r1_checks: r.r1_checks || {},
    r2_checks: r.r2_checks || {},
    r3_checks: r.r3_checks || {},
    total: r1 + r2 + r3
  };
}

async function getSnapshot() {
  const rows = await supabaseRequest(
    'teams?select=id,name,members,r1_score,r2_score,r3_score,r1_checks,r2_checks,r3_checks,created_at&order=created_at.asc'
  );
  const teams = (rows || []).map(mapTeam).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.name.localeCompare(b.name);
  });
  return { teams, rubric: RUBRIC, updatedAt: new Date().toISOString() };
}

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => {
      data += c;
      if (data.length > 1024 * 1024) reject(new Error('Request body too large'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

function serveStatic(req, res, urlPath) {
  const safePath = path.normalize(urlPath === '/' ? '/index.html' : urlPath);
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    // Current state. The frontend polls this every 2 seconds.
    if (p === '/api/teams' && req.method === 'GET') {
      return sendJSON(res, 200, await getSnapshot());
    }

    // Host login.
    if (p === '/api/auth/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.pin === HOST_PIN) {
        return sendJSON(res, 200, { token: issueToken() });
      }
      return sendJSON(res, 401, { error: 'Incorrect PIN' });
    }

    // Add team.
    if (p === '/api/teams' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      const members = String(body.members || '').trim();
      if (!name) return sendJSON(res, 400, { error: 'Team name required' });

      const all = await supabaseRequest('teams?select=id,name');
      const exists = (all || []).some(t => String(t.name).toLowerCase() === name.toLowerCase());
      if (exists) return sendJSON(res, 409, { error: 'Team name already exists' });

      const id = 't' + crypto.randomBytes(6).toString('hex');
      await supabaseRequest('teams', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ id, name, members })
      });
      return sendJSON(res, 201, { id });
    }

    // Delete team.
    const teamMatch = p.match(/^\/api\/teams\/([^/]+)$/);
    if (teamMatch && req.method === 'DELETE') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      await supabaseRequest(`teams?id=eq.${encodeURIComponent(teamMatch[1])}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
      });
      return sendJSON(res, 200, { ok: true });
    }

    // Update participants.
    const membersMatch = p.match(/^\/api\/teams\/([^/]+)\/members$/);
    if (membersMatch && req.method === 'PUT') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const body = await readBody(req);
      await supabaseRequest(`teams?id=eq.${encodeURIComponent(membersMatch[1])}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ members: String(body.members || '').trim() })
      });
      return sendJSON(res, 200, { ok: true });
    }

    // Update round checklist -> server computes the score.
    const roundMatch = p.match(/^\/api\/teams\/([^/]+)\/round\/(r1|r2|r3)$/);
    if (roundMatch && req.method === 'PUT') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });
      const [, id, round] = roundMatch;
      const body = await readBody(req);
      const checks = body.checks && typeof body.checks === 'object' ? body.checks : {};
      const score = computeScore(round, checks);

      await supabaseRequest(`teams?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          [`${round}_score`]: score,
          [`${round}_checks`]: checks
        })
      });
      return sendJSON(res, 200, { score });
    }

    // Reset all scores.
    if (p === '/api/reset' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Unauthorized' });

      await supabaseRequest('teams?id=not.is.null', {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          r1_score: 0,
          r2_score: 0,
          r3_score: 0,
          r1_checks: {},
          r2_checks: {},
          r3_checks: {}
        })
      });
      return sendJSON(res, 200, { ok: true });
    }

    if (p.startsWith('/api/')) {
      return sendJSON(res, 404, { error: 'Not found' });
    }

    return serveStatic(req, res, p);
  } catch (err) {
    console.error(err);
    return sendJSON(res, err.status === 401 ? 401 : 500, {
      error: err.message || 'Server error'
    });
  }
});

server.listen(PORT, () => {
  console.log(`NetXtreme leaderboard running at http://localhost:${PORT}`);
  console.log('Database: Supabase PostgreSQL');
});
