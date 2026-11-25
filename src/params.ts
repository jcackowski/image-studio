import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	/** A session id: s_ and 12 hex characters. Any other value isn't a session address. */
	session: (param) => (/^s_[a-f0-9]{12}$/.test(param) ? param : undefined),
	/** A recipe id: rc_ and 12 hex characters. Any other value isn't a recipe address. */
	recipe: (param) => (/^rc_[a-f0-9]{12}$/.test(param) ? param : undefined)
});
