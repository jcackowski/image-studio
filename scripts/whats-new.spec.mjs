import { describe, expect, it } from 'vitest';
import { hookDecision, isUserFacing, pushesMain } from './whats-new.mjs';

describe('isUserFacing', () => {
	it('counts app code and static files', () => {
		expect(isUserFacing('src/lib/components/Studio/Studio.svelte')).toBe(true);
		expect(isUserFacing('src/lib/data/api.ts')).toBe(true);
		expect(isUserFacing('static/manifest.webmanifest')).toBe(true);
	});

	it('leaves out tests, the notes file, docs, scripts and tooling', () => {
		expect(isUserFacing('src/lib/whats-new.spec.ts')).toBe(false);
		expect(isUserFacing('src/lib/x.test.js')).toBe(false);
		expect(isUserFacing('static/whats-new.json')).toBe(false);
		expect(isUserFacing('docs/GUIDE.md')).toBe(false);
		expect(isUserFacing('scripts/contrast.mjs')).toBe(false);
		expect(isUserFacing('.claude/settings.json')).toBe(false);
		expect(isUserFacing('vite.config.ts')).toBe(false);
	});
});

describe('pushesMain', () => {
	it('counts a bare push only from main', () => {
		expect(pushesMain('git push', 'main')).toBe(true);
		expect(pushesMain('git push', 'whats-new')).toBe(false);
		expect(pushesMain('git push -u origin', 'main')).toBe(true);
	});

	it('counts an explicit main refspec from any branch', () => {
		expect(pushesMain('git push origin main', 'whats-new')).toBe(true);
		expect(pushesMain('git push origin whats-new:main', 'whats-new')).toBe(true);
		expect(pushesMain('git push origin +HEAD:refs/heads/main', 'x')).toBe(true);
		expect(pushesMain('git push origin HEAD', 'main')).toBe(true);
	});

	it('ignores pushes of other branches', () => {
		expect(pushesMain('git push -u origin whats-new', 'whats-new')).toBe(false);
		expect(pushesMain('git push origin HEAD', 'whats-new')).toBe(false);
		expect(pushesMain('git push origin main:backup', 'main')).toBe(false);
	});

	it('finds the push inside a longer command', () => {
		expect(pushesMain('cd /g/repo && git -C . push origin main', 'x')).toBe(true);
		expect(pushesMain('git status; git push', 'main')).toBe(true);
	});

	it('ignores commands that are not pushes', () => {
		expect(pushesMain('git status', 'main')).toBe(false);
		expect(pushesMain('git log --grep push', 'main')).toBe(false);
		expect(pushesMain('npm run build', 'main')).toBe(false);
	});
});

describe('hookDecision', () => {
	it('asks when user-facing files changed and the notes did not', () => {
		const out = hookDecision({ userFacing: ['src/a.ts'], notesChanged: false });
		expect(out.hookSpecificOutput.hookEventName).toBe('PreToolUse');
		expect(out.hookSpecificOutput.permissionDecision).toBe('ask');
		expect(out.hookSpecificOutput.permissionDecisionReason).toContain('static/whats-new.json');
		expect(out.hookSpecificOutput.additionalContext).toContain('whats-new skill');
	});

	it('lets the push run when the notes changed or nothing user-facing did', () => {
		expect(hookDecision({ userFacing: ['src/a.ts'], notesChanged: true })).toBeNull();
		expect(hookDecision({ userFacing: [], notesChanged: false })).toBeNull();
	});
});
