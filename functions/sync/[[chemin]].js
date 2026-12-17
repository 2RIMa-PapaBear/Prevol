import { traiterSync, avecCors, reponsePreliminaire } from '../../serveur/sync.mjs';

export async function onRequest({ request, env }) {
    if (new URL(request.url).pathname !== '/sync/sync.php') return new Response('Not found', { status: 404 });
    if (request.method === 'OPTIONS') return reponsePreliminaire(request);
    return avecCors(request, await traiterSync(request, env.SYNC));
}
