// api/resolve.js - Motor Multi-Estrategia para Vercel Serverless
// Autor: Asistente IA (2026)

const crypto = require('crypto');

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const { url } = req.query;

  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'URL inválida. Debe empezar con http:// o https://' });
  }

  // Registro de intentos para depuración
  const logs = [];
  const log = (msg) => { logs.push(msg); console.log(msg); };

  try {
    // ============================================================
    // ESTRATEGIA 1: APIs de Bypass Especializadas
    // ============================================================
    const apiEndpoints = [
      { name: 'bypass.vip', endpoint: 'https://api.bypass.vip/', method: 'POST', bodyType: 'form' },
      { name: 'bypass.tools', endpoint: 'https://api.bypass.tools/', method: 'POST', bodyType: 'json' },
      { name: 'bypass-links', endpoint: 'https://bypass-links.com/api/resolve', method: 'POST', bodyType: 'json' }
    ];

    for (const api of apiEndpoints) {
      try {
        log(`Intentando API: ${api.name}`);
        let fetchOptions = { method: api.method, headers: {} };

        if (api.bodyType === 'form') {
          fetchOptions.headers['Content-Type'] = 'application/x-www-form-urlencoded';
          fetchOptions.body = new URLSearchParams({ url });
        } else {
          fetchOptions.headers['Content-Type'] = 'application/json';
          fetchOptions.body = JSON.stringify({ url });
        }

        const apiRes = await fetch(api.endpoint, fetchOptions);
        const data = await apiRes.json();

        // Normalizar respuesta (diferentes APIs usan diferentes campos)
        const finalUrl = data.destination || data.result || data.finalUrl || data.url;
        if (finalUrl && finalUrl !== url) {
          log(`✅ Resuelto por ${api.name}: ${finalUrl}`);
          return res.status(200).json({ finalUrl, bypassed: true, method: api.name, logs });
        }
      } catch (e) {
        log(`❌ Error en ${api.name}: ${e.message}`);
      }
    }

    // ============================================================
    // ESTRATEGIA 2: Redirección HTTP Directa (3xx)
    // ============================================================
    log('Intentando redirección HTTP directa...');
    const httpRes = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      },
    });

    if (httpRes.status >= 300 && httpRes.status < 400) {
      const location = httpRes.headers.get('location');
      if (location) {
        const finalUrl = new URL(location, url).href;
        log(`✅ Redirección HTTP encontrada: ${finalUrl}`);
        return res.status(200).json({ finalUrl, bypassed: true, method: 'http-redirect', logs });
      }
    }

    // ============================================================
    // ESTRATEGIA 3: Motor de Salto de Páginas Intermedias
    // ============================================================
    if (httpRes.status === 200) {
      const html = await httpRes.text();
      log('Analizando HTML en busca de meta-refresh o JS...');

      // Buscar meta refresh
      const metaRefreshMatch = html.match(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"'>]+)/i);
      if (metaRefreshMatch && metaRefreshMatch[1]) {
        const finalUrl = new URL(metaRefreshMatch[1], url).href;
        log(`✅ Meta-refresh detectado: ${finalUrl}`);
        return res.status(200).json({ finalUrl, bypassed: true, method: 'meta-refresh', logs });
      }

      // Buscar window.location / location.href
      const jsRedirectMatch = html.match(/(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i);
      if (jsRedirectMatch && jsRedirectMatch[1]) {
        const finalUrl = new URL(jsRedirectMatch[1], url).href;
        log(`✅ Redirección JS detectada: ${finalUrl}`);
        return res.status(200).json({ finalUrl, bypassed: true, method: 'js-redirect', logs });
      }

      // ============================================================
      // ESTRATEGIA 4: Decodificación LootLabs (Fallback)
      // ============================================================
      // Si la URL parece de LootLabs y tiene el parámetro "data", intentamos decodificarlo.
      // Nota: La decodificación real requiere la clave AES-256 que LootLabs genera por usuario/API.
      // Este es un intento de "fuerza bruta" limitado o un placeholder para la lógica avanzada.
      if (url.includes('lootlabs') || url.includes('loot-link')) {
        log('Detectada URL de LootLabs. Intentando análisis del parámetro data...');
        try {
          const urlObj = new URL(url);
          const dataParam = urlObj.searchParams.get('data');
          if (dataParam) {
            // Intentar decodificar Base64 (LootLabs a veces usa ofuscación simple además del cifrado)
            const base64Decoded = Buffer.from(dataParam, 'base64').toString('utf-8');
            // Buscar una URL dentro del texto decodificado
            const urlMatch = base64Decoded.match(/https?:\/\/[^\s"']+/);
            if (urlMatch) {
              log(`✅ URL extraída de data (Base64): ${urlMatch[0]}`);
              return res.status(200).json({ finalUrl: urlMatch[0], bypassed: true, method: 'lootlabs-decode', logs });
            }
          }
        } catch (e) {
          log(`❌ Error en decodificación LootLabs: ${e.message}`);
        }
      }
    }

    // ============================================================
    // FALLBACK FINAL: Devolver la URL original
    // ============================================================
    log('⚠️ No se pudo resolver el enlace con ningún método.');
    return res.status(200).json({ finalUrl: url, bypassed: false, logs });

  } catch (error) {
    log(`❌ Error crítico: ${error.message}`);
    return res.status(500).json({ error: 'Error interno del servidor', logs });
  }
}
