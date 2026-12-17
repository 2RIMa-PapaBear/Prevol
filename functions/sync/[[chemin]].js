import { traiterSync } from '../../serveur/sync.mjs';

export async function onRequest({ request, env }) {
    if (new URL(request.url).pathname !== '/sync/sync.php') return new Response('Not found', { status: 404 });
    return traiterSync(request, env.SYNC);
}
