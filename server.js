const http = require('http'), fs = require('fs'), dns = require('dns').promises;
const KEY = process.env.TAVILY_KEY || '', cache = new Map();
const norm = s => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ');
const priv = ip => /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::|f[cd]|fe80)/i.test(ip);
async function page(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || priv((await dns.lookup(u.hostname)).address)) return '';
    const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    let t = ''; const d = new TextDecoder();
    if (r.ok) for await (const c of r.body) { t += d.decode(c, { stream: true }); if (t.length > 1500000) break; }
    return t;
  } catch { return ''; }
}
async function api(type, q) {
  if (type === 'quiz') {
    const m = process.env.GEMINI_MODEL || 'gemini-flash-latest';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_KEY || '' },
      body: JSON.stringify({ contents: [{ parts: [{ text: `۵ سوال چهارگزینه‌ای فارسی برای «${q}» بساز. فقط JSON: [{"q":"","o":["","","",""],"a":0}] که a شماره گزینه درست از صفر است.` }] }], generationConfig: { responseMimeType: 'application/json' } }), signal: AbortSignal.timeout(40000) });
    const d = await r.json(); if (!d.candidates) throw new Error(process.env.GEMINI_KEY ? (d.error?.message || 'no result') : 'GEMINI_KEY is not set');
    return { items: JSON.parse(d.candidates[0].content.parts[0].text) };
  }
  if (type === 'youtube') {
    const r = await fetch('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=strict&maxResults=15&q=' + encodeURIComponent(q) + '&key=' + process.env.YT_KEY);
    const d = await r.json(); if (!d.items) throw new Error(process.env.YT_KEY ? (d.error?.message || 'no result') : 'YT_KEY is not set'); return d;
  }
  if (type === 'aparat') {
    const r = await fetch('https://www.aparat.com/etc/api/videoBySearch/text/' + encodeURIComponent(q) + '/perpage/20', { signal: AbortSignal.timeout(8000) });
    const d = await r.json(); if (!d.videobysearch) throw 0; return d;
  }
  const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify({ query: `دانلود کتاب ${q} pdf`, max_results: 10 }) });
  const d = await r.json(); if (!d.results) throw 0;
  const words = norm(q).split(/\s+/).filter(w => w.length > 1);
  const checked = await Promise.all(d.results.map(async x => {
    const h = await page(x.url), t = norm(h.replace(/<[^>]*>/g, ' '));
    return /href=["'][^"']+\.pdf/i.test(h) && words.every(w => t.includes(w)) ? { title: x.title.replace(/<[^>]*>/g, ''), url: x.url } : null;
  }));
  return { results: checked.filter(Boolean).slice(0, 5) };
}
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/api') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(__dirname + '/avat.html').pipe(res);
  }
  if (u.searchParams.get('type') === 'dev') {
    const ok = process.env.DEV_PASS && req.headers['x-pass'] === encodeURIComponent(process.env.DEV_PASS);
    res.writeHead(ok ? 200 : 403); return res.end();
  }
  const q = (u.searchParams.get('q') || '').trim(), type = u.searchParams.get('type') || 'book';
  let code = 200, out;
  try {
    if (q.length < 3 || q.length > 100) throw 0;
    const k = type + q, hit = cache.get(k);
    if (hit && Date.now() - hit.at < 864e5) out = hit.out;
    else { out = await api(type, q); if (cache.size > 500) cache.clear(); cache.set(k, { out, at: Date.now() }); }
  } catch (e) { code = 502; out = { error: 'failed', reason: e?.message }; }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(out));
}).listen(process.env.PORT || 3000, '0.0.0.0');
