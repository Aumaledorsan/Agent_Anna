// Point de contrôle public sans secrets ni données utilisateur.
export function healthResponse() {
  return Response.json({ service: 'anna', status: 'ok', phase: 1 }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export default {
  fetch(request) {
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }
    return healthResponse();
  },
};
