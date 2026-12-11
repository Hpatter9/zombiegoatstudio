#!/usr/bin/env node
// A stand-in for Claude Code in tests: answers the commands the app uses and records each call in FAKE_CLAUDE_LOG.
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const input = args.includes('-p') ? readFileSync(0, 'utf8') : null;
if (process.env.FAKE_CLAUDE_LOG)
  appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, cwd: process.cwd(), input, apiKey: process.env.ANTHROPIC_API_KEY ?? null }) + '\n');
const mode = process.env.FAKE_CLAUDE_MODE ?? 'ok';
if (args[0] === '--version') console.log('2.1.400 (Claude Code)');
else if (args[0] === 'auth' && args[1] === 'status') {
  const method = mode === 'apikey' ? 'api_key' : mode === 'loggedout' ? 'none' : 'claude.ai';
  console.log(JSON.stringify({ loggedIn: method !== 'none', authMethod: method, email: 'h@example.com', subscriptionType: 'max' }));
  process.exit(method === 'none' ? 1 : 0);
} else if (args[0] === '--cloud') {
  if (mode === 'notpushed') {
    console.error('Error: Branch wip is not on GitHub');
    process.exit(1);
  }
  console.log('Created cloud session session_01AbCdEf123');
  console.log('View it at https://claude.ai/code/session_01AbCdEf123');
} else if (args.includes('-p') && args.includes('--cloud')) {
  const id = args[args.indexOf('--cloud') + 1];
  if (mode === 'archived') console.log(JSON.stringify({ ok: false, session_id: id, error: 'session is archived' }));
  else console.log(JSON.stringify({ ok: true, session_id: id, url: `https://claude.ai/code/${id}` }));
} else {
  console.error('Error: unexpected ' + args.join(' '));
  process.exit(2);
}
