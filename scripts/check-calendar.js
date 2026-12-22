import { createCalendarReader } from '../src/google-calendar.js';

const [, , start, end] = process.argv;
const calendar = createCalendarReader();
const result = await calendar({ start, end });
if (!result.ok) {
  console.error(result.error);
  process.exitCode = 1;
} else {
  console.log(`Accès Google Agenda vérifié. Événements dans la période : ${result.events.length}${result.truncated ? '+' : ''}.`);
}
