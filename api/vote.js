// 👍 투표 API (Vercel 서버리스 함수)
// Vercel Storage에서 Upstash Redis를 프로젝트에 연결하면 아래 환경 변수가 자동으로 들어가요.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const P = 'bmd:';

async function redis(cmds) {
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map(x => x.result);
}

const okVoter = v => typeof v === 'string' && /^[a-z0-9]{16,40}$/.test(v);
const okKey = k => typeof k === 'string' && k.startsWith('r|') && k.length <= 120;

async function state(voter) {
  const [keys, mine] = await redis([['SMEMBERS', P + 'vkeys'], ['SMEMBERS', P + 'voter:' + voter]]);
  const counts = {};
  if (keys && keys.length) {
    const n = await redis(keys.map(k => ['SCARD', P + 'v:' + k]));
    keys.forEach((k, i) => { if (n[i] > 0) counts[k] = n[i]; });
  }
  return { counts, mine: mine || [] };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'storage_not_connected' });
  try {
    if (req.method === 'GET') {
      const voter = String(req.query.voter || '');
      if (!okVoter(voter)) return res.status(400).json({ error: 'bad_voter' });
      return res.status(200).json(await state(voter));
    }
    if (req.method === 'POST') {
      let b = req.body || {};
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      const { key, voter, up } = b;
      if (!okVoter(voter) || !okKey(key)) return res.status(400).json({ error: 'bad_request' });
      await redis(up
        ? [['SADD', P + 'v:' + key, voter], ['SADD', P + 'voter:' + voter, key], ['SADD', P + 'vkeys', key]]
        : [['SREM', P + 'v:' + key, voter], ['SREM', P + 'voter:' + voter, key]]);
      return res.status(200).json(await state(voter));
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'server_error' });
  }
};
