// api/resolve.js - Multi-Bypass v3 (GET bypass.vip + relay + resolución recursiva)

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const { url } = req.query;

  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'URL inválida. Debe empezar con http:// o https://' });
  }

  const logs = [];
  const log = (m) => {
    logs.push(m);
    console.log(m);
  };

  const fetchTimeout = (target, options = {}, ms = 15000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(target, { ...options, signal: controller.signal })
      .finally(() => clearTimeout(timer));
  };

  // Intenta resolver redirecciones HTTP / meta-refresh / JS redirect de una URL
  async function followOnce(targetUrl) {
    try {
      const r = await fetchTimeout(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
        }
      });

      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get('location');
        if (loc) {
          const next = new URL(loc, targetUrl).href;
          if (next !== targetUrl) return { next, reason: `HTTP ${r.status}` };
        }
      }

      const ct = r.headers.get('content-type') || '';
      if (r.status === 200 && ct.includes('text/html')) {
        const html = await r.text();

        const meta = html.match(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"'>\s]+)/i);
        if (meta && meta[1]) {
          const next = new URL(meta[1], targetUrl).href;
          if (next !== targetUrl) return { next, reason: 'meta-refresh' };
        }

        const jsLoc = html.match(/(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i)
                   || html.match(/location\.replace\(\s*["']([^"']+)["']\s*\)/i);
        if (jsLoc && jsLoc[1]) {
          const next = new URL(jsLoc[1], targetUrl).href;
          if (next !== targetUrl) return { next, reason: 'js-redirect' };
        }
      }
    } catch (e) {
      log(`   followOnce error (${targetUrl}): ${e.message}`);
    }
    return null;
  }

  // Resuelve una URL siguiendo hasta 3 saltos
  async function resolveChain(startUrl, maxHops = 3) {
    let current = startUrl;
    for (let i = 0; i < maxHops; i++) {
      const step = await followOnce(current);
      if (!step) break;
      log(`   ↪ Salto ${i + 1} (${step.reason}): ${step.next}`);
      current = step.next;
    }
    return current;
  }

  // Llama a una API externa con relay si falla directo
  async function fetchApi(targetUrl, options = {}) {
    const proxies = [
      null, // directo
      (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
      (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`
    ];

    let lastErr = null;
    for (const p of proxies) {
      const finalUrl = p ? p(targetUrl) : targetUrl;
      try {
        const r = await fetchTimeout(finalUrl, options, 18000);
        const text = await r.text();
        if (r.ok) {
          return { ok: true, text, via: p ? 'relay' : 'direct' };
        }
        lastErr = new Error(`HTTP ${r.status}`);
      } catch (e) {
        lastErr = e;
      }
    }
    return { ok: false, error: lastErr ? lastErr.message : 'unknown' };
  }

  try {
    // ============================================================
    // 1) BYPASS.VIP (GET /bypass?url=...)
    // ============================================================
    log('▶ Estrategia 1: bypass.vip (GET /bypass)');
    const bvUrl = `https://api.bypass.vip/bypass?url=${encodeURIComponent(url)}`;
    const bvRes = await fetchApi(bvUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept': 'application/json'
      }
    });

    if (bvRes.ok) {
      log(`   Respuesta cruda bypass.vip: ${bvRes.text.slice(0, 300)}`);
      try {
        const data = JSON.parse(bvRes.text);
        const candidate = data.result || data.destination || data.finalUrl || data.url;
        if (candidate && candidate !== url) {
          log(`✅ bypass.vip devolvió: ${candidate}`);
          const resolved = await resolveChain(candidate, 3);
          return res.status(200).json({
            finalUrl: resolved,
            apiCandidate: candidate,
            bypassed: true,
            method: 'bypass.vip (' + bvRes.via + ')',
            logs
          });
        } else {
          log(`⚠️ bypass.vip respondió sin result válido: status=${data.status} message=${data.message || 'n/a'}`);
        }
      } catch (e) {
        log(`❌ bypass.vip no devolvió JSON: ${e.message}`);
      }
    } else {
      log(`❌ bypass.vip falló: ${bvRes.error}`);
    }

    // ============================================================
    // 2) OTRAS APIs (bypass.city, bypass.tools, etc.)
    // ============================================================
    const otherApis = [
      { name: 'bypass.city', url: `https://api.bypass.city/bypass?url=${encodeURIComponent(url)}` },
      { name: 'bypass.tools', url: `https://api.bypass.tools/bypass?url=${encodeURIComponent(url)}` },
      { name: 'bypass.workers.dev', url: `https://api.bypass.workers.dev/?url=${encodeURIComponent(url)}` }
    ];

    for (const api of otherApis) {
      log(`▶ Estrategia 2: ${api.name}`);
      const r = await fetchApi(api.url, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' }
      });
      if (!r.ok) {
        log(`   ❌ ${api.name} falló: ${r.error}`);
        continue;
      }
      log(`   Respuesta cruda: ${r.text.slice(0, 200)}`);
      try {
        const data = JSON.parse(r.text);
        const candidate = data.result || data.destination || data.finalUrl || data.url;
        if (candidate && candidate !== url) {
          log(`✅ ${api.name} devolvió: ${candidate}`);
          const resolved = await resolveChain(candidate, 3);
          return res.status(200).json({
            finalUrl: resolved,
            apiCandidate: candidate,
            bypassed: true,
            method: api.name + ' (' + r.via + ')',
            logs
          });
        }
      } catch (e) {
        log(`   ❌ ${api.name} respuesta no JSON`);
      }
    }

    // ============================================================
    // 3) FALLBACK: Redirección HTTP directa / HTML
    // ============================================================
    log('▶ Estrategia 3: Resolución HTTP directa');
    const directResolved = await resolveChain(url, 4);
    if (directResolved && directResolved !== url) {
      log(`✅ Resuelto por redirección directa: ${directResolved}`);
      return res.status(200).json({
        finalUrl: directResolved,
        bypassed: true,
        method: 'http-direct',
        logs
      });
    }

    // ============================================================
    // 4) FALLBACK FINAL
    // ============================================================
    log('⚠️ Ninguna estrategia pudo saltar el acortador.');
    return res.status(200).json({
      finalUrl: url,
      bypassed: false,
      logs
    });

  } catch (error) {
    log(`❌ Error crítico: ${error.message}`);
    return res.status(500).json({ error: 'Error interno', logs });
  }
}
