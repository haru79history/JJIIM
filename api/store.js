// Vercel 서버 함수: 팀 공유 데이터를 Upstash Redis(해시)에 저장/조회합니다.
const { Redis } = require('@upstash/redis');

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = URL_ && TOKEN ? new Redis({ url: URL_, token: TOKEN, automaticDeserialization: false }) : null;

const PATH_RE = /^(unavail|votes|places|drinks|history|meta)\/[A-Za-z0-9_.:@+~-]{1,100}$/;
const ROOM_RE = /^[A-Za-z0-9_-]{8,64}$/;

module.exports = async (req, res) => {
  try {
    const body = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) : {};
    const room = String((req.method === 'GET' ? req.query.room : body.room) || '');
    if (!ROOM_RE.test(room) || (process.env.ROOM_ID && process.env.ROOM_ID !== room)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    if (!redis) return res.status(500).json({ error: 'redis-not-connected' });
    const key = 'jjiim:' + room;

    if (req.method === 'GET') {
      const data = (await redis.hgetall(key)) || {};
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ data });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

    const { op, path, data } = body;
    if (!PATH_RE.test(String(path))) return res.status(400).json({ error: 'bad-path' });
    if (op === 'delete') {
      await redis.hdel(key, path);
    } else if (op === 'set' || op === 'merge') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'bad-data' });
      let next = data;
      if (op === 'merge') {
        const cur = await redis.hget(key, path);
        next = { ...(cur ? JSON.parse(cur) : {}), ...data };
      }
      const str = JSON.stringify(next);
      if (str.length > 400000) return res.status(413).json({ error: 'too-large' });
      await redis.hset(key, { [path]: str });
    } else {
      return res.status(400).json({ error: 'bad-op' });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'server', detail: String((e && e.message) || e).replace(/[^\w .:-]/g, '').slice(0, 80) });
  }
};
