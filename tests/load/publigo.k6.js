import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'https://publigo.jhoncode.online').replace(/\/+$/, '');
const PROFILE = (__ENV.PROFILE || 'load').toLowerCase();

const healthDuration = new Trend('publigo_health_ms', true);
const catalogDuration = new Trend('publigo_catalog_ms', true);
const searchDuration = new Trend('publigo_search_ms', true);
const detailDuration = new Trend('publigo_detail_ms', true);

const DISTRICTS = [
  'Huamanga',
  'San Juan Bautista',
  'Carmen Alto',
  'Jesús Nazareno',
  'Andrés Avelino Cáceres',
];

const QUERIES = ['cuarto', 'banners', 'feria', 'mozo', 'laptop', 'menu'];

const STAGE_PROFILES = {
  // Prueba rápida de humo (15s, 3 VUs)
  smoke: [
    { duration: '5s', target: 3 },
    { duration: '10s', target: 3 },
  ],
  // Carga normal realista (60s, pico de 25 VUs)
  load: [
    { duration: '15s', target: 10 },
    { duration: '25s', target: 25 },
    { duration: '10s', target: 25 },
    { duration: '10s', target: 0 },
  ],
  // Estrés moderado (90s, pico de 50 VUs)
  stress: [
    { duration: '20s', target: 20 },
    { duration: '30s', target: 50 },
    { duration: '25s', target: 50 },
    { duration: '15s', target: 0 },
  ],
};

export const options = {
  stages: STAGE_PROFILES[PROFILE] || STAGE_PROFILES.load,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<600', 'p(99)<1200'],
    checks: ['rate>0.99'],
    publigo_catalog_ms: ['p(95)<500'],
    publigo_detail_ms: ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function randomItem(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export default function () {
  const headers = { Accept: 'application/json' };

  group('01 - Salud y proveedores', () => {
    const resHealth = http.get(`${BASE_URL}/api/health`, { headers, tags: { endpoint: 'health' } });
    healthDuration.add(resHealth.timings.duration);
    check(resHealth, {
      'health 200': (r) => r.status === 200,
      'health status ok': (r) => r.json('status') === 'ok',
    });

    const resProviders = http.get(`${BASE_URL}/api/auth/providers`, {
      headers,
      tags: { endpoint: 'providers' },
    });
    check(resProviders, {
      'providers 200': (r) => r.status === 200,
      'google provider object': (r) => r.json('google') !== undefined,
    });
  });

  let sampleAdId = null;

  group('02 - Catálogo principal', () => {
    const resCatalog = http.get(`${BASE_URL}/api/listings?limit=20`, {
      headers,
      tags: { endpoint: 'catalog' },
    });
    catalogDuration.add(resCatalog.timings.duration);

    const ok = check(resCatalog, {
      'catalog 200': (r) => r.status === 200,
      'catalog tiene items': (r) => Array.isArray(r.json('items')),
    });

    if (ok) {
      const items = resCatalog.json('items');
      if (items && items.length > 0) {
        sampleAdId = randomItem(items).id;
      }
    }
  });

  group('03 - Filtro por distrito y búsqueda', () => {
    const district = encodeURIComponent(randomItem(DISTRICTS));
    const q = encodeURIComponent(randomItem(QUERIES));

    const resFilter = http.get(`${BASE_URL}/api/listings?type=need&district=${district}&limit=12`, {
      headers,
      tags: { endpoint: 'filter' },
    });
    check(resFilter, {
      'filtro avisos 200': (r) => r.status === 200,
    });

    const resSearch = http.get(`${BASE_URL}/api/listings?q=${q}&limit=12`, {
      headers,
      tags: { endpoint: 'search' },
    });
    searchDuration.add(resSearch.timings.duration);
    check(resSearch, {
      'búsqueda 200': (r) => r.status === 200,
    });
  });

  if (sampleAdId) {
    group('04 - Detalle de publicación', () => {
      const resDetail = http.get(`${BASE_URL}/api/listings/${sampleAdId}`, {
        headers,
        tags: { endpoint: 'detail' },
      });
      detailDuration.add(resDetail.timings.duration);
      check(resDetail, {
        'detalle 200': (r) => r.status === 200,
        'detalle coincide id': (r) => r.json('ad.id') === sampleAdId,
      });
    });
  }

  sleep(1);
}
