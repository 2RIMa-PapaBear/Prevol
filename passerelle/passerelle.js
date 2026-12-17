import { proposerDemenagement } from '../js/demenagement-ui.js';

proposerDemenagement(/^en\b/i.test(navigator.language || '') ? 'en' : 'fr', { passerelle: true });
