import { randomBytes } from 'node:crypto';
import { agendaTool } from './google-calendar.js';

const string = { type: 'STRING' };
const functionTool = (name, description, properties) => ({
  name, description, behavior: 'BLOCKING',
  parameters: { type: 'OBJECT', properties, required: Object.keys(properties) },
});
export const calendarTools = [
  agendaTool,
  functionTool('creer_rendez_vous', 'Crée un rendez-vous après vérification du créneau. Demande à Jean-Philippe la durée si elle manque.', {
    title: string, ...agendaTool.parameters.properties,
  }),
  functionTool('preparer_suppression', 'Prépare la suppression d’un rendez-vous identifié par la référence renvoyée par consulter_agenda.', { reference: string }),
];

export function createCalendarCall(client) {
  const known = new Map();
  let pending, busy = false;
  const failure = error => ({ ok: false, error });

  function stage(action, event, conflicts = [], observed = []) {
    pending = { action, event, observed, expires: Date.now() + 45_000 };
    const { title, start, end, allDay } = event;
    return { ok: true, confirmationRequired: true, action, event: { title, start, end, allDay }, conflicts };
  }

  async function checkCreation(event, confirmedConflicts = null) {
    const result = await client.listEvents(event);
    if (!result.ok) return result;
    if (result.truncated) return failure('Trop de résultats pour vérifier ce créneau.');
    const existing = result.events;
    const same = existing.some(other => other.title.trim().toLocaleLowerCase('fr') === event.title.toLocaleLowerCase('fr')
      && Date.parse(other.start) === Date.parse(event.start) && Date.parse(other.end) === Date.parse(event.end));
    if (same) return failure('Un rendez-vous identique existe déjà.');
    const busyEvents = existing.filter(other => other.busy);
    const conflicts = busyEvents.map(({ title, start, end }) => ({ title, start, end }));
    const observed = busyEvents.map(({ id, etag, title, start, end }) => JSON.stringify([id, etag, title, start, end]));
    if (confirmedConflicts && observed.some(value => !confirmedConflicts.includes(value))) {
      return failure('Le créneau a changé depuis la demande. Vérifie l’agenda avant de recommencer.');
    }
    if (conflicts.length && !confirmedConflicts) return stage('create', event, conflicts, observed);
    return client.createEvent(event);
  }

  async function handle(name, args) {
    if (busy) return failure('Une action est déjà en cours.');
    if (name === agendaTool.name) {
      const result = await client.listEvents(args);
      if (!result.ok) return result;
      return { ...result, events: result.events.map(({ id, etag, busy: _busy, ...event }) => {
        const reference = randomBytes(8).toString('hex');
        if (id && etag) {
          if (known.size >= 300) known.delete(known.keys().next().value);
          known.set(reference, { id, etag, ...event });
          return { ...event, reference };
        }
        return event;
      }) };
    }
    if (pending && pending.expires > Date.now()) return failure('Une action attend déjà une réponse au clavier (1 pour confirmer, 2 pour annuler).');
    pending = undefined;
    if (name === 'preparer_suppression') {
      const event = known.get(args.reference);
      return event ? stage('delete', event) : failure('Consulte d’abord l’agenda pour identifier précisément le rendez-vous.');
    }
    if (name !== 'creer_rendez_vous') return failure('Outil indisponible.');
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    if (!title || title.length > 180) return failure('Indique un titre de rendez-vous.');
    busy = true;
    try { return await checkCreation({ id: randomBytes(16).toString('hex'), title, start: args.start, end: args.end }); }
    finally { busy = false; }
  }

  async function keypad(digit) {
    if (!pending || busy || (digit !== '1' && digit !== '2')) return null;
    const action = pending;
    pending = undefined;
    if (action.expires <= Date.now()) return failure('Confirmation expirée. Redemande l’opération.');
    if (digit === '2') return { ok: true, cancelled: true };
    busy = true;
    try {
      const result = action.action === 'delete'
        ? await client.deleteEvent(action.event)
        : await checkCreation(action.event, action.observed);
      if (result.ok && action.action === 'delete') {
        for (const [reference, event] of known) if (event.id === action.event.id) known.delete(reference);
      }
      return { ...result, action: action.action };
    } finally { busy = false; }
  }

  return { handle, keypad };
}
