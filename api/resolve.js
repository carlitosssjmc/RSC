export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const { url } = req.query;

  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'URL inválida. Debe empezar con http:// o https://' });
  }

  try {
    // 1. Intento con bypass.vip (soporta LootLabs, Linkvertise, Work.ink...)
    const bypassRes = await fetch('https://api.bypass.vip/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ url }),
    });

    const data = await bypassRes.json();

    // La API devuelve success + destination si lo logra
    if (data && data.success && data.destination) {
      return res.status(200).json({ finalUrl: data.destination, bypassed: true });
    }

    // 2. Si falla, intentar redirección HTTP normal (bit.ly, tinyurl, etc.)
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location) {
        const finalUrl = new URL(location, url).href;
        return res.status(200).json({ finalUrl, bypassed: true });
      }
    }

    return res.status(200).json({ finalUrl: url, bypassed: false });
  } catch (error) {
    return res.status(500).json({ error: 'No se pudo resolver la URL: ' + error.message });
  }
}
