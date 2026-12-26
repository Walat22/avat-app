const http = require('http'), fs = require('fs');
const cache = new Map();

async function fetchJson(url, timeout = 9000) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'AVAT-Learning-App/1.0 (educational book search)' },
    signal: AbortSignal.timeout(timeout)
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function searchOpenLibrary(q) {
  const params = new URLSearchParams({
    q,
    limit: '8',
    fields: 'title,author_name,first_publish_year,key,ia,public_scan_b'
  });
  const data = await fetchJson(`https://openlibrary.org/search.json?${params}`);
  return (data.docs || []).slice(0, 8).map(book => {
    const title = [book.title, (book.author_name || []).slice(0, 2).join('، ')]
      .filter(Boolean).join(' | ');
    const url = book.public_scan_b && book.ia && book.ia.length
      ? `https://archive.org/details/${encodeURIComponent(book.ia[0])}`
      : `https://openlibrary.org${book.key || '/search'}`;
    return { title: title || 'کتاب در Open Library', url };
  });
}

function siteSearch(label, domain, q) {
  const query = `site:${domain} ${q}`;
  return {
    title: `${label} | جستجوی «${q}»`,
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`
  };
}

async function searchBooks(q) {
  const results = [];
  const attempts = await Promise.allSettled([searchOpenLibrary(q)]);

  for (const item of attempts) {
    if (item.status === 'fulfilled') results.push(...item.value);
  }

  results.push(
    siteSearch('طاقچه', 'taaghche.com', q),
    siteSearch('کتاب‌نامه رشد', 'samanketab.roshdmag.ir', q),
    siteSearch('شبکه رشد', 'roshd.ir', q),
    siteSearch('کتاب‌های درسی رسمی', 'chap.sch.ir', q)
  );

  const seen = new Set();
  return {
    results: results.filter(item => {
      if (!item.url || seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    }).slice(0, 12)
  };
}

async function api(type, q) {
  if (type === 'aparat') {
    const d = await fetchJson(
      'https://www.aparat.com/etc/api/videoBySearch/text/' +
      encodeURIComponent(q) + '/perpage/20',
      8000
    );
    if (!d.videobysearch) throw new Error('Aparat response invalid');
    return d;
  }

  if (type === 'book') return searchBooks(q);
  throw new Error('Unknown API type');
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');

  if (u.pathname !== '/api') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(__dirname + '/avat.html').pipe(res);
  }

  const q = (u.searchParams.get('q') || '').trim();
  const type = u.searchParams.get('type') || 'book';
  let code = 200, out;

  try {
    if (q.length < 3 || q.length > 100) throw new Error('Invalid query');

    const k = type + ':' + q;
    const hit = cache.get(k);

    if (hit && Date.now() - hit.at < 864e5) {
      out = hit.out;
    } else {
      out = await api(type, q);
      if (cache.size > 500) cache.clear();
      cache.set(k, { out, at: Date.now() });
    }
  } catch (err) {
    code = 502;
    out = { error: 'failed', results: [] };
  }

  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(out));
}).listen(process.env.PORT || 3000, '0.0.0.0');
