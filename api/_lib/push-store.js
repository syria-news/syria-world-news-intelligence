const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function redisCommand(...command) {
  if (!REDIS_URL || !REDIS_TOKEN) throw new Error('Push storage is not configured');
  const response = await fetch(REDIS_URL.replace(/\/$/, ''), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  if (!response.ok) throw new Error('Push storage request failed: ' + response.status);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error);
  return payload.result;
}

module.exports = { redisCommand };