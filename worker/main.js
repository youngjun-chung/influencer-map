const SNAPSHOT = __SNAPSHOT_JSON__;
const HTML = __HTML_JSON__;
const CSS = __CSS_JSON__;
const APP = __APP_JSON__;

const SHEET_CSV = 'https://docs.google.com/spreadsheets/d/1D_03f8j1U21FRCpFgJbQkB7FyZrievAlFmNCp0t8La0/export?format=csv&gid=499210690';
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1D_03f8j1U21FRCpFgJbQkB7FyZrievAlFmNCp0t8La0';
let cache = { at: 0, value: null };
let routeGate = Promise.resolve();
let lastRouteRequestAt = 0;

function parseCSV(csv) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const text = String(csv || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell); cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some(value => value !== '')) rows.push(row);
  return rows;
}

function clean(value) { return String(value == null ? '' : value).trim(); }
function identity(value, address = false) {
  let normalized = clean(value).normalize('NFKC');
  if (address) normalized = normalized.replace(/^서울특별시(?=\s*\S+구)/, '서울');
  return normalized.replace(/\s+/g, '').toLocaleLowerCase('ko');
}
function externalUrl(value) {
  const raw = clean(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}
function number(value) {
  const valueText = clean(value).replace(/,/g, '');
  const n = Number(valueText);
  return valueText && Number.isFinite(n) ? n : null;
}
function reviewId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'youtu.be') return parsed.pathname.slice(1);
    if (parsed.hostname.endsWith('youtube.com')) return parsed.searchParams.get('v') || '';
  } catch {}
  return '';
}
function directMapLink(provider, url) {
  if (!url) return false;
  if (provider === 'naver') return /map\.naver\.com\/p\/entry\/place\/|naver\.me\//.test(url);
  if (provider === 'kakao') return /map\.kakao\.com\/link\/map\//.test(url);
  return /google\.com\/maps\/place\/|maps\.app\.goo\.gl\//.test(url);
}
function titleLooksLikeHeader(row) {
  const first = clean(row[0]);
  return first === '매장명' || first === '식당명' || first === '가게명' || first === 'restaurant';
}
function normalizeRows(input) {
  const rows = Array.isArray(input) ? input : [];
  const grouped = new Map();
  let mentionCount = 0;
  for (const rawRow of rows) {
    if (!Array.isArray(rawRow) || titleLooksLikeHeader(rawRow)) continue;
    const r = rawRow.map(clean);
    const name = r[0] || '';
    const address = r[4] || '';
    const lat = number(r[13]);
    const lng = number(r[14]);
    if (!name || !address || lat == null || lng == null || lat < 37.42 || lat > 37.59 || lng < 126.9 || lng > 127.18) continue;
    const key = identity(name) + '|' + identity(address, true);
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: key, name, address, lat, lng,
        category: r[11] || '음식점',
        hashtags: r[12] || '',
        maps: {
          naver: externalUrl(r[17]) || externalUrl(r[5]),
          kakao: externalUrl(r[18]) || externalUrl(r[7]),
          google: externalUrl(r[19]) || externalUrl(r[9]),
        },
        ratings: { naver: number(r[6]), kakao: number(r[8]), google: number(r[10]) },
        mentions: [],
      });
    }
    const place = grouped.get(key);
    for (const mapName of ['naver', 'kakao', 'google']) {
      const mapColumn = { naver: 5, kakao: 7, google: 9 }[mapName];
      const rawColumn = { naver: 17, kakao: 18, google: 19 }[mapName];
      const ratingColumn = { naver: 6, kakao: 8, google: 10 }[mapName];
      const nextUrl = externalUrl(r[rawColumn]) || externalUrl(r[mapColumn]);
      const nextRating = number(r[ratingColumn]);
      if (place.ratings[mapName] == null && nextRating != null) {
        place.ratings[mapName] = nextRating;
        if (nextUrl) place.maps[mapName] = nextUrl;
      } else if (nextUrl && (!place.maps[mapName] ||
                 (!directMapLink(mapName, place.maps[mapName]) && directMapLink(mapName, nextUrl)))) {
        place.maps[mapName] = nextUrl;
      }
    }
    const videoUrl = externalUrl(r[16]) || externalUrl(r[1]);
    if (videoUrl && !place.mentions.some(item => item.url === videoUrl && item.creator === r[2])) {
      place.mentions.push({
        url: videoUrl,
        videoId: reviewId(videoUrl),
        title: r[15] || name + '이 언급된 영상',
        creator: r[2] || '유튜브 채널',
        subscribers: number(r[3]),
      });
      mentionCount += 1;
    }
  }
  const places = [...grouped.values()].filter(place => place.mentions.length > 0);
  places.sort((a, b) => b.mentions.length - a.mentions.length || a.name.localeCompare(b.name, 'ko'));
  return { places, mentionCount };
}

async function loadPlaces(force = false) {
  if (!force && cache.value && Date.now() - cache.at < (cache.value.source === 'sheet' ? 300000 : 60000)) return cache.value;
  const backup = normalizeRows(SNAPSHOT.rows);
  let response = {
    ...backup,
    source: 'snapshot',
    sheetUrl: SHEET_URL,
    updatedAt: new Date().toISOString(),
    note: '공개 시트 연결 전 저장된 데이터를 표시합니다.',
  };
  try {
    const result = await fetch(SHEET_CSV, {
      headers: { accept: 'text/csv,text/plain' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) throw new Error('Sheet HTTP ' + result.status);
    const csv = await result.text();
    if (/^\s*<!doctype html|^\s*<html/i.test(csv)) throw new Error('Sheet response is HTML');
    const parsed = normalizeRows(parseCSV(csv));
    if (parsed.places.length === 0) throw new Error('Sheet has no map-ready rows');
    response = { ...parsed, source: 'sheet', sheetUrl: SHEET_URL, updatedAt: new Date().toISOString(), note: '' };
  } catch {}
  cache = { at: Date.now(), value: response };
  return response;
}

function queryCoordinate(value, min, max) {
  if (value == null || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) && result >= min && result <= max ? result : null;
}

function distanceBetweenMeters(aLat, aLng, bLat, bLng) {
  const toRad = Math.PI / 180;
  const dLat = (bLat - aLat) * toRad;
  const dLng = (bLng - aLng) * toRad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(x)));
}

async function routedFetch(url) {
  let release;
  const previous = routeGate;
  routeGate = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    const remaining = 1000 - (Date.now() - lastRouteRequestAt);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    lastRouteRequestAt = Date.now();
    return await fetch(url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'InfluencerMap/1.0 (+https://influencer-map.junner9.workers.dev)',
      },
      signal: AbortSignal.timeout(10000),
    });
  } finally {
    release();
  }
}

async function routeResponse(url) {
  const fromLat = queryCoordinate(url.searchParams.get('fromLat'), -90, 90);
  const fromLng = queryCoordinate(url.searchParams.get('fromLng'), -180, 180);
  const toLat = queryCoordinate(url.searchParams.get('toLat'), 37.42, 37.59);
  const toLng = queryCoordinate(url.searchParams.get('toLng'), 126.9, 127.18);
  const mode = url.searchParams.get('mode');
  if ([fromLat, fromLng, toLat, toLng].some(value => value == null) || !['walking', 'driving'].includes(mode)) {
    return textResponse(JSON.stringify({ error: 'invalid_route_request' }), 'application/json; charset=utf-8', 400);
  }
  const { places } = await loadPlaces();
  if (!places.some(place => distanceBetweenMeters(place.lat, place.lng, toLat, toLng) < 35)) {
    return textResponse(JSON.stringify({ error: 'destination_not_in_database' }), 'application/json; charset=utf-8', 404);
  }
  if (distanceBetweenMeters(fromLat, fromLng, toLat, toLng) > 80000) {
    return textResponse(JSON.stringify({ error: 'route_preview_too_far' }), 'application/json; charset=utf-8', 422);
  }
  const segment = `${fromLng.toFixed(6)},${fromLat.toFixed(6)};${toLng.toFixed(6)},${toLat.toFixed(6)}`;
  const server = mode === 'walking' ? 'routed-foot' : 'routed-car';
  const routeUrl = `https://routing.openstreetmap.de/${server}/route/v1/driving/${segment}?overview=simplified&geometries=geojson&steps=false`;
  try {
    const result = await routedFetch(routeUrl);
    if (!result.ok) throw new Error('routing status');
    const payload = await result.json();
    const route = payload?.routes?.[0];
    const coordinates = route?.geometry?.coordinates;
    if (payload.code !== 'Ok' || !Array.isArray(coordinates) || coordinates.length < 2 || coordinates.length > 5000 ||
        !coordinates.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) ||
        !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
      throw new Error('invalid route');
    }
    return textResponse(JSON.stringify({
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      coordinates,
      mode,
      provider: 'FOSSGIS OSRM / OpenStreetMap',
    }), 'application/json; charset=utf-8');
  } catch {
    return textResponse(JSON.stringify({ error: 'route_unavailable' }), 'application/json; charset=utf-8', 502);
  }
}

function textResponse(body, type, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': type, 'cache-control': /json|html|javascript|css/.test(type) ? 'no-store' : 'public, max-age=3600' },
  });
}

const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192"><rect width="192" height="192" rx="42" fill="#ffd43b"/><path d="M96 34c-31 0-55 23-55 55 0 38 55 83 55 83s55-45 55-83c0-32-24-55-55-55z" fill="#202126"/><circle cx="96" cy="89" r="22" fill="#ffd43b"/></svg>';
const manifest = JSON.stringify({ name: '언급된 맛집 | 서울', short_name: '언급된 맛집', lang: 'ko', start_url: '/', scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffd43b', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }] });

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === '/') return textResponse(HTML, 'text/html; charset=utf-8');
    if (path === '/app.css') return textResponse(CSS, 'text/css; charset=utf-8');
    if (path === '/app.js') return textResponse(APP, 'text/javascript; charset=utf-8');
    if (path === '/icon.svg') return textResponse(icon, 'image/svg+xml');
    if (path === '/manifest.webmanifest') return textResponse(manifest, 'application/manifest+json; charset=utf-8');
    if (path === '/health') return textResponse(JSON.stringify({ ok: true, snapshotRows: SNAPSHOT.rows.length }), 'application/json; charset=utf-8');
    if (path === '/api/places') return textResponse(JSON.stringify(await loadPlaces(url.searchParams.get('refresh') === '1')), 'application/json; charset=utf-8');
    if (path === '/api/route') return routeResponse(url);
    return textResponse('찾을 수 없습니다.', 'text/plain; charset=utf-8', 404);
  },
};
