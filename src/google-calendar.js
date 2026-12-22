const tokenUrl = 'https://oauth2.googleapis.com/token';
const calendarUrl = 'https://www.googleapis.com/calendar/v3';
const maxRange = 31 * 86400_000;

export function calendarConfigured(env = process.env) {
  return ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN']
    .every(key => Boolean(env[key]?.trim()));
}

function parseTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const date = Date.parse(value.slice(0, 10));
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  if (Number(value.slice(11, 13)) > 23) return NaN;
  return Date.parse(value);
}

export function createCalendarClient({ env = process.env, fetcher = fetch } = {}) {
  const timeZone = env.ANNA_TIME_ZONE || 'Europe/Paris';
  let token, pending;
  async function accessToken() {
    if (token && token.expires > Date.now()) return token.value;
    pending ??= (async () => {
      const body = new URLSearchParams({
        grant_type: 'refresh_token', client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN,
      });
      const response = await fetcher(tokenUrl, { method: 'POST', body, signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error('Autorisation Google Agenda indisponible.');
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('Autorisation Google Agenda indisponible.');
      token = { value: data.access_token, expires: Date.now() + Math.max(0, Number(data.expires_in) - 60) * 1000 };
      return token.value;
    })().finally(() => { pending = undefined; });
    return pending;
  }
  async function request({ eventId, params = {}, ...options } = {}) {
    const url = new URL(`${calendarUrl}/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary')}/events${eventId ? '/' + encodeURIComponent(eventId) : ''}`);
    url.search = new URLSearchParams(params);
    async function send() {
      const access = await accessToken();
      const headers = { ...options.headers, Authorization: `Bearer ${access}` };
      return { access, response: await fetcher(url, { ...options, headers, signal: AbortSignal.timeout(6000) }) };
    }
    let result = await send();
    if (result.response.status === 401) {
      if (token?.value === result.access) token = undefined;
      result = await send();
    }
    return result.response;
  }
  async function listEvents({ start, end } = {}) {
    if (!calendarConfigured(env)) return { ok: false, error: 'Google Agenda doit être autorisé.' };
    const min = parseTimestamp(start), max = parseTimestamp(end);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || max - min > maxRange) {
      return { ok: false, error: 'Indique une période de 31 jours maximum, avec le fuseau horaire dans les deux dates.' };
    }
    try {
      const response = await request({ params: {
        timeMin: new Date(min).toISOString(), timeMax: new Date(max).toISOString(),
        timeZone, singleEvents: 'true', showDeleted: 'false', orderBy: 'startTime',
        maxResults: '50', fields: 'nextPageToken,items(id,etag,summary,start(date,dateTime),end(date,dateTime),status,endTimeUnspecified,transparency)',
      } });
      if (!response.ok) return { ok: false, error: 'Google Agenda est temporairement inaccessible ou l’accès doit être renouvelé.' };
      const data = await response.json();
      return {
        ok: true, timeZone, truncated: Boolean(data.nextPageToken),
        events: (data.items || []).filter(event => event.status !== 'cancelled').map(event => ({
          id: event.id, etag: event.etag, busy: event.transparency !== 'transparent',
          title: typeof event.summary === 'string' ? event.summary.slice(0, 180) : 'Rendez-vous sans titre',
          start: event.start?.dateTime ?? event.start?.date,
          end: event.endTimeUnspecified ? null : (event.end?.dateTime ?? event.end?.date),
          allDay: Boolean(event.start?.date),
          status: event.status ?? null,
        })),
      };
    } catch { return { ok: false, error: 'Impossible de consulter Google Agenda pour le moment.' }; }
  }
  async function createEvent({ id, title, start, end }) {
    try {
      const response = await request({ method: 'POST', params: { sendUpdates: 'none' },
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, summary: title, start: { dateTime: start, timeZone }, end: { dateTime: end, timeZone } }),
      });
      if (!response.ok) return { ok: false, error: 'Google Agenda n’a pas confirmé la création. Consulte l’agenda avant de réessayer.' };
      const event = await response.json();
      return { ok: true, title: event.summary, start: event.start?.dateTime, end: event.end?.dateTime };
    } catch { return { ok: false, error: 'Création non confirmée. Consulte l’agenda avant de réessayer.' }; }
  }
  async function deleteEvent({ id, etag }) {
    try {
      const response = await request({ eventId: id, method: 'DELETE', headers: { 'If-Match': etag }, params: { sendUpdates: 'none' } });
      if (response.status === 412) return { ok: false, error: 'Le rendez-vous a changé. Relis l’agenda et demande une nouvelle confirmation.' };
      return response.ok ? { ok: true } : { ok: false, error: 'Google Agenda n’a pas confirmé la suppression. Consulte l’agenda avant de réessayer.' };
    } catch { return { ok: false, error: 'Suppression non confirmée. Consulte l’agenda avant de réessayer.' }; }
  }
  return { listEvents, createEvent, deleteEvent };
}

export function createCalendarReader(options) {
  return createCalendarClient(options).listEvents;
}

export const agendaTool = {
  name: 'consulter_agenda', behavior: 'BLOCKING',
  description: 'Consulte les événements réels de Jean-Philippe sur une période de 31 jours maximum.',
  parameters: {
    type: 'OBJECT', required: ['start', 'end'],
    properties: {
      start: { type: 'STRING', description: 'Début RFC3339 avec décalage UTC, par exemple 2027-02-02T00:00:00+01:00.' },
      end: { type: 'STRING', description: 'Fin exclue RFC3339 avec décalage UTC.' },
    },
  },
};
