// npm run agent:restart: stops the agent server that has the port, also one in the background that no Ctrl+C
// reaches, and starts it on the code as it is now. It stops nothing that isn't this project's agent server,
// and nothing while an agent is at work (--force: then too).
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TWINGEN_AGENT_PORT ?? 5175);
const run = (command, args) => { try { return execFileSync(command, args, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const holder = () => run('lsof', ['-nP', `-iTCP:${PORT}`, '-sTCP:LISTEN', '-t']).split('\n').filter(Boolean)[0] ?? null;
const stop = (text) => { console.error(text); process.exit(1); };

const pid = holder();
if (pid) {
  const command = run('ps', ['-o', 'command=', '-p', pid]);
  const folder = run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']).split('\n').find((line) => line.startsWith('n'))?.slice(1);
  if (!command.includes('agent/server/server.mjs') || folder !== REPO) stop(`Port ${PORT} belongs to another program (${pid}: ${command}). Nothing was stopped.`);
  if (!process.argv.includes('--force')) {
    const answer = await fetch(`http://127.0.0.1:${PORT}/agent-api/builds`, { signal: AbortSignal.timeout(5000) }).then((response) => response.json()).catch(() => null);
    const busy = answer?.builds?.find((build) => build.busy || [build.buildStatus, build.reviewStatus].includes('running'));
    if (!answer) stop('The agent server doesn\'t answer, so it can\'t be told whether an agent is at work. To stop it anyway: npm run agent:restart -- --force');
    if (busy) stop(`An agent is at work on "${busy.title}". Wait for it, or stop it anyway: npm run agent:restart -- --force`);
  }
  process.kill(Number(pid), 'SIGTERM');
  for (let tries = 0; holder() === pid; tries += 1) {
    if (tries > 50) stop(`The old agent server (${pid}) doesn't stop.`);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  console.log(`Stopped the old agent server (${pid}).`);
}
const child = spawn('npm', ['run', 'agent'], { cwd: REPO, stdio: 'inherit' });
['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => child.kill(signal)));
child.on('exit', (code) => process.exit(code ?? 0));
