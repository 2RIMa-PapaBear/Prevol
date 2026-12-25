import { traiterCompteur } from '../serveur/compteur.mjs';

export const onRequest = ({ request, env }) => traiterCompteur(request, env.SYNC);
