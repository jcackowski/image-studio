// Keeps static/whats-new.json, the What's new notes the update banner shows. No model calls: the whats-new skill
// drafts the wording, this script does the rest.
// Usage:
//   node scripts/whats-new.mjs status            JSON: commits not on origin/main, user-facing files they change,
//                                                and whether the notes changed
//   node scripts/whats-new.mjs add "Line" ...    adds a release with these lines (1 to 5) and keeps the newest 5
//   node scripts/whats-new.mjs hook              Claude Code PreToolUse hook: reads the tool call on stdin and asks
//                                                before a push to main that changes user-facing files but not the notes
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MAX_NOTES, addRelease, noteProblem, whatsNewProblems } from '../src/lib/whats-new.ts';

export const NOTES_PATH = 'static/whats-new.json';
const BASE = 'origin/main';

/** Files whose change can alter what people using the app see: app code and static files, not tests or the notes. */
export function isUserFacing(path) {
	if (path === NOTES_PATH) return false;
	if (!path.startsWith('src/') && !path.startsWith('static/')) return false;
	return !/\.(spec|test)\.[cm]?[jt]s$/.test(path);
}

/** Whether a shell command pushes to the remote's main branch, given the branch checked out. */
export function pushesMain(command, branch) {
	for (const part of command.split(/&&|\|\||[;|\n]/)) {
		const words = part.trim().split(/\s+/).map((w) => w.replace(/^['"]|['"]$/g, ''));
		const git = words.indexOf('git');
		if (git === -1) continue;
		// Options between git and its subcommand, e.g. `git -C path push`.
		let i = git + 1;
		while (i < words.length && words[i].startsWith('-')) i += words[i] === '-C' || words[i] === '-c' ? 2 : 1;
		if (words[i] !== 'push') continue;
		const positional = words.slice(i + 1).filter((w) => !w.startsWith('-'));
		const refspecs = positional.slice(1);
		if (refspecs.length === 0) {
			if (branch === 'main') return true;
			continue;
		}
		for (const spec of refspecs) {
			const target = (spec.includes(':') ? spec.split(':')[1] : spec).replace(/^\+/, '').replace(/^refs\/heads\//, '');
			const source = spec.includes(':') ? spec.split(':')[0] : spec;
			if (target === 'main' || (source === 'HEAD' && !spec.includes(':') && branch === 'main')) return true;
		}
	}
	return false;
}

/** The hook's answer: ask before the push, or nothing (null) to let it run. */
export function hookDecision(status) {
	if (status.notesChanged || status.userFacing.length === 0) return null;
	return {
		hookSpecificOutput: {
			hookEventName: 'PreToolUse',
			permissionDecision: 'ask',
			permissionDecisionReason: `This push to main changes ${status.userFacing.length} user-facing file(s) but not ${NOTES_PATH}. Approve to push without What's new notes, or deny so Claude drafts them first.`,
			additionalContext: `The push to main changes user-facing files but not ${NOTES_PATH}. Unless the user approves the push as internal, run the whats-new skill to draft the notes before pushing.`
		}
	};
}

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

function status() {
	const range = `${BASE}..HEAD`;
	const log = git('log', '--format=%H%x1f%s%x1f%b%x1e', range);
	const commits = log
		.split('\x1e')
		.map((c) => c.trim())
		.filter(Boolean)
		.map((c) => {
			const [hash, subject, body] = c.split('\x1f');
			return { hash: hash.slice(0, 7), subject, body: body?.trim() ?? '' };
		});
	const files = git('diff', '--name-only', BASE, 'HEAD').split('\n').filter(Boolean);
	return { base: BASE, branch: git('rev-parse', '--abbrev-ref', 'HEAD'), commits, userFacing: files.filter(isUserFacing), notesChanged: files.includes(NOTES_PATH) };
}

function add(notes) {
	const problems = [];
	if (notes.length === 0 || notes.length > MAX_NOTES) problems.push(`give 1 to ${MAX_NOTES} lines, not ${notes.length}`);
	notes.forEach((n, i) => {
		const p = noteProblem(n);
		if (p) problems.push(`line ${i + 1} ${p}`);
	});
	const path = `${root}/${NOTES_PATH}`;
	const current = JSON.parse(readFileSync(path, 'utf8'));
	problems.push(...whatsNewProblems(current).map((p) => `${NOTES_PATH} ${p}`));
	if (problems.length) {
		console.error(`Not added: ${problems.join('; ')}.`);
		process.exit(1);
	}
	const next = addRelease(current, notes, new Date());
	writeFileSync(path, JSON.stringify(next, null, '\t') + '\n');
	console.log(`Added release ${next.releases[0].id} with ${notes.length} line(s); ${next.releases.length} release(s) kept.`);
}

async function hook() {
	// Any failure lets the command run: this check must never get in the way of a push.
	try {
		let input = '';
		for await (const chunk of process.stdin) input += chunk;
		const command = JSON.parse(input)?.tool_input?.command;
		if (typeof command !== 'string' || !/\bgit\b[^\n]*\bpush\b/.test(command)) return;
		if (!pushesMain(command, git('rev-parse', '--abbrev-ref', 'HEAD'))) return;
		const decision = hookDecision(status());
		if (decision) console.log(JSON.stringify(decision));
	} catch {
		// Nothing printed: the push goes ahead as normal.
	}
}

if (import.meta.main) {
	const [cmd, ...args] = process.argv.slice(2);
	if (cmd === 'status') console.log(JSON.stringify(status(), null, '\t'));
	else if (cmd === 'add') add(args);
	else if (cmd === 'hook') await hook();
	else {
		console.error('Usage: node scripts/whats-new.mjs status | add "Line" ... | hook');
		process.exit(1);
	}
}
