export const CMC_URL = 'https://pro-api.coinmarketcap.com/public-api/v3/fear-and-greed/latest';

const MAX_INDEX_AGE_MS = 48 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

function utcTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  const canonical = value.includes('.') ? value : value.slice(0, -1) + '.000Z';
  return Number.isFinite(time) && new Date(time).toISOString() === canonical ? time : NaN;
}

export function parseObservation(payload, receivedAt) {
  const {data, status} = payload ?? {};
  const value = data?.value;
  const indexTime = utcTime(data?.update_time);
  const apiTime = utcTime(status?.timestamp);
  if ((status?.error_code !== '0' && status?.error_code !== 0) ||
      !Number.isInteger(value) || value < 0 || value > 100 ||
      !Number.isFinite(receivedAt) || !Number.isFinite(indexTime) || !Number.isFinite(apiTime) ||
      indexTime > apiTime || apiTime > receivedAt + MAX_CLOCK_SKEW_MS ||
      receivedAt - indexTime > MAX_INDEX_AGE_MS) return null;
  return {value, indexTime, apiTime, receivedAt};
}

const messages = {
  disabled: 'Private Anzeige ausgeschaltet.',
  ready: 'Bereit für einen manuellen Abruf.',
  loading: 'CoinMarketCap wird abgerufen.',
  success: 'CoinMarketCap-Index geladen.',
  'rate-limited': 'CoinMarketCap begrenzt die Abrufe (HTTP 429).',
  offline: 'Offline. CoinMarketCap ist nicht erreichbar.',
  unavailable: 'CoinMarketCap-Index nicht verfügbar.',
  invalid: 'CoinMarketCap meldet ungültige oder veraltete Daten.'
};

const dates = {
  indexTime: '#cmc-index-time',
  apiTime: '#cmc-api-time',
  receivedAt: '#cmc-received-at'
};

const formatTime = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC'
});

// An isolated fixture requires an injected transport. Shipping code never imports it.
export function mountPrivateSentiment(root, {request, clock = Date.now, online = () => navigator.onLine}) {
  const consent = root.querySelector('#cmc-consent');
  const refresh = root.querySelector('#cmc-refresh');
  const status = root.querySelector('#cmc-status');
  const result = root.querySelector('#cmc-result');
  const value = root.querySelector('#cmc-value');
  const timeNodes = Object.entries(dates).map(([field, selector]) => [field, root.querySelector(selector)]);
  let activeRequest = null;

  function render(state, observation) {
    refresh.disabled = !consent.checked || state === 'loading';
    result.hidden = !observation;
    value.textContent = observation ? String(observation.value) : '';
    for (const [field, node] of timeNodes) {
      if (observation) {
        node.dateTime = new Date(observation[field]).toISOString();
        node.textContent = formatTime.format(observation[field]) + ' UTC';
      } else {
        node.removeAttribute('datetime');
        node.textContent = '';
      }
    }
    status.textContent = messages[state];
  }

  function reset() {
    activeRequest?.abort();
    activeRequest = null;
    render(consent.checked ? 'ready' : 'disabled');
  }

  consent.checked = false;
  consent.addEventListener('change', reset);
  root.ownerDocument.defaultView.addEventListener('pagehide', () => {
    consent.checked = false;
    reset();
  });
  refresh.addEventListener('click', async () => {
    if (!consent.checked || activeRequest) return;
    if (!online()) {
      render('offline');
      return;
    }
    const controller = new AbortController();
    activeRequest = controller;
    render('loading');
    const isCurrent = () => activeRequest === controller && consent.checked;
    const deadline = setTimeout(() => {
      if (isCurrent()) {
        activeRequest = null;
        render(online() ? 'unavailable' : 'offline');
      }
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      const response = await request(CMC_URL, {
        method: 'GET', headers: {Accept: 'application/json'}, mode: 'cors',
        credentials: 'omit', cache: 'no-store', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: controller.signal
      });
      if (!isCurrent()) return;
      if (response.status === 429) {
        render('rate-limited');
      } else if (!response.ok) {
        render('unavailable');
      } else {
        const observation = parseObservation(await response.json(), clock());
        if (isCurrent()) render(observation ? 'success' : 'invalid', observation);
      }
    } catch {
      if (isCurrent()) render(online() ? 'unavailable' : 'offline');
    } finally {
      clearTimeout(deadline);
      if (activeRequest === controller) activeRequest = null;
    }
  });
  render('disabled');
}
