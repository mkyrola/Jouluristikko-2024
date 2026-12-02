// Start `netlify dev` from this folder (usable from another folder's launcher).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
spawn('npx', ['-y', 'netlify-cli@latest', 'dev', '--offline', '--port', '8888', '--no-open'], {
  cwd: root, stdio: 'inherit', shell: true,
}).on('exit', (code) => process.exit(code ?? 0));
