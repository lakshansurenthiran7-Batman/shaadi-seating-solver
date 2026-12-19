// Copies the static website into dist/ and adds the backend's amplify_outputs.json so the page can reach the API.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });
if (existsSync('amplify_outputs.json')) cpSync('amplify_outputs.json', 'dist/amplify_outputs.json');
else console.warn('amplify_outputs.json not found: the live AWS demo will be switched off');
console.log('Built dist/');
