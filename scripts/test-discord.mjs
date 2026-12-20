import fs from 'node:fs';
import { composeAnnonce, envoie } from './annonce-discord.mjs';
const a = composeAnnonce('1.768', JSON.parse(fs.readFileSync(new URL('./test-sujets.json', import.meta.url), 'utf8')));
a.thread_name = `[Test] ${a.thread_name}`;
if (process.argv.includes('--dry-run')) console.log(a.thread_name + '\n' + a.content);
else { await envoie(process.env.DISCORD_WEBHOOK_URL, a); console.log('Envoyé'); }
