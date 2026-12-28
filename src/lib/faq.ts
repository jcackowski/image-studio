import { SETTINGS_LABEL } from '#lib/labels.ts';

/**
 * The Help view's questions and answers, grouped by topic. Each answer is a list of paragraphs; `**words**` marks
 * the name of something on screen. Keep them in step with docs/guide.md.
 */
export interface FaqItem {
	q: string;
	a: string[];
}

export interface FaqGroup {
	title: string;
	items: FaqItem[];
}

export const FAQ: FaqGroup[] = [
	{
		title: 'Getting started',
		items: [
			{
				q: 'What do I need to start?',
				a: [
					'A recent browser and an OpenRouter account with credits. In Chrome or Edge on a computer your library is a folder you pick; in Firefox (111 or later) and Safari (26 or later, including iPhone and iPad) it is kept in the browser.',
					'The app itself is free. OpenRouter charges your account for each image you make.'
				]
			},
			{
				q: 'How do I connect OpenRouter?',
				a: [
					'On the first screen, choose a spending cap for the key and choose **Connect OpenRouter**. Sign in or create an account on OpenRouter, approve the new key (you can change its cap and 90-day expiry there), and you are sent back.',
					'Already have a key? Open **Use my own API key** and paste it.'
				]
			},
			{
				q: 'Which folder should I pick?',
				a: [
					'An empty folder starts a new library. The folder of a library you already have opens it. When the browser asks to let the page edit files in that folder, allow it.',
					'Everything the app makes is saved in that folder, and nowhere else.',
					'In Firefox and Safari there is no folder to pick: the library is kept in the browser, and clearing the site’s data deletes it, so back it up.'
				]
			},
			{
				q: 'Why does it ask for folder access again?',
				a: ['The browser asks again after it has been restarted, and sometimes on a later visit. Choose **Open library** and allow it. Your files are untouched.']
			},
			{
				q: 'Can I install it as an app?',
				a: ['Yes, in Chrome: use the install icon at the right of the address bar. It opens in its own window and starts without a network; it only needs one to make images.']
			}
		]
	},
	{
		title: 'Making images',
		items: [
			{
				q: 'How do I make my first image?',
				a: [
					'In the Library, choose **New session**. Describe the image in the message box and choose **Send** (or press Ctrl+Enter).',
					'Each message after that says what to change in the current image. Every version is kept.'
				]
			},
			{
				q: 'Can I edit a picture I already have?',
				a: [
					'Yes. In a new session, drop the image on the empty image area or choose **Start from an image…**. It becomes image #1, free, and you can mark changes on it straight away.'
				]
			},
			{
				q: 'How do I go back to an earlier version?',
				a: [
					'Find it in **Outputs** under the image and choose **Work on this**. Your next message changes that image instead.',
					'**New shot** in the message box starts afresh: the next message makes a new image without using the current one.'
				]
			},
			{
				q: 'How do I change just one part of an image?',
				a: [
					'Draw around it on the current image (or choose **Mark changes**), say what to change there, then **Done** and **Send**. You can mark up to five areas. Only those areas change; the rest of the image stays exactly as it is.',
					'Notes work best when they also say what to keep, for example "make the sign read NOODLES, same sign". If an edit misses, **Try again** (the circular arrows beside its image in the chat) puts the same areas and notes back to change and send again.'
				]
			},
			{
				q: 'How do I try the same prompt with a different image model?',
				a: [
					'Choose **Try again** (the circular arrows) on the message in the chat. Its text, references and shape go back in the message box, and nothing is sent. Choose **Change model** under the text, pick a model, then **Send**.',
					'**Undo** beside it puts back what you had before.'
				]
			},
			{
				q: 'Can I type a change to the whole image?',
				a: [
					'Yes, one message at a time: open **Advanced** and choose **Whole image**. The model redraws the whole picture, and each redraw loses a little quality (a darker, softer picture with colour shifts), and by the third in a row the damage shows. The box says how many times the image has been redrawn.',
					'Marked changes leave the rest of the picture exactly as it is, so they are what the box offers after the first image. For a change that needs the whole picture (light, time of day, overall style), type it; or start a **New shot**.'
				]
			},
			{
				q: 'How do I use my own pictures as references?',
				a: [
					'Add them to the **References** board: click the **Add, paste or drop images** box to pick files, or drop or paste images onto it.',
					'Each reference has a **Send with messages** toggle and a **Role** (subject, style, composition or image to edit).'
				]
			},
			{
				q: 'What does Clean up do?',
				a: ['**Clean up** reads your message, or all your marked changes together, with the images. If something is unclear or pulls two ways, it asks a few questions first. Then it rewrites your words so the image model understands them better. You can edit the result or choose **Undo cleanup**. It never sends an image on its own.',
					'The first time, it asks which model to use: a paid one (about 3–6¢ each time), a slower one that costs under 1¢ a reply, or a free one. You can change that in **Settings**.']
			},
			{
				q: 'Why can’t I send my long text?',
				a: ['Text of 1,500 characters or more, like a story or character notes, goes through **Plan image** first. It asks which moment to show and a few questions about it, then writes a prompt you can send.']
			}
		]
	},
	{
		title: 'Recipes and workspaces',
		items: [
			{
				q: 'How do I keep a character or style the same across sessions?',
				a: [
					'Make a recipe: lines describing what must stay the same, the reference images that show it, and the settings to start with. Choose **Save as recipe** in a session, or **New recipe** under **Recipes**.',
					'Start a session from it with **New session from recipe…** (the arrow beside **New session** in the Library), or add it to a session with **Apply recipe…** in the message box.'
				]
			},
			{
				q: 'What are workspaces for?',
				a: ['Keeping projects apart. Each workspace has its own Library and Trash. Choose **New workspace…** in the sidebar to add one; **Default** is always there for one-off images.']
			},
			{
				q: 'Can I move a session to another workspace?',
				a: ['Yes. Open it and choose **Move** in its heading, or **Move to workspace…** in its title menu on a phone, then pick a workspace or make a new one. To move several, tick them in the Library (on a phone, choose **Select sessions** in the workspace title’s menu first) and choose **Move to…**. You can also right-click a session there and choose **Move to…**. A session’s images and chat go with it, and its new images then follow the rules of the workspace it is in.']
			}
		]
	},
	{
		title: 'Costs',
		items: [
			{
				q: 'How much does an image cost?',
				a: [
					'It depends on the model and size. **Advanced**, under the text box, shows an estimate before you send, and each image shows what it actually cost.',
					'Plan image and naming references use free models by default. Clean up uses a paid model, about 3–6¢ each time, unless you choose the cheaper one or the free ones.'
				]
			},
			{
				q: 'Where do I see what I’ve spent?',
				a: [
					'**Usage** in the sidebar shows today, this week, this month and overall, broken down by model, with a filter for each workspace.',
					`To add credits, use the link in **${SETTINGS_LABEL}**, which goes to OpenRouter.`
				]
			}
		]
	},
	{
		title: 'Your files',
		items: [
			{
				q: 'Where are my images saved?',
				a: ['In your library folder, under outputs, by month. Each image has a record beside it with its prompt, model, settings and cost. You can browse, back up or move the folder like any other.']
			},
			{
				q: 'How do I back up my library?',
				a: [
					`**Back up library** in **${SETTINGS_LABEL}** saves the whole library as one zip file, to download or, where the browser offers it, to share (for example to Files on an iPhone). **Restore from backup…** there, or on the first screen, loads one.`,
					'When the library is kept in the browser, a backup is its only copy anywhere else. The app reminds you once a week has passed or 20 images have been made since the last one.'
				]
			},
			{
				q: 'I deleted something by mistake. Can I get it back?',
				a: [
					'Yes, until the trash is emptied. **Trash** in the sidebar holds the current workspace’s deleted sessions and images; **All trash** holds every workspace’s, and deleted recipes.',
					'**Delete forever** and **Empty trash** remove files for good. Spending records are always kept.'
				]
			},
			{
				q: 'How do I move my library to another computer?',
				a: [
					`Copy the library folder over, then open it there: choose it at setup, or use **Choose a different folder** in **${SETTINGS_LABEL}**.`,
					`Or back it up (**Back up library** in **${SETTINGS_LABEL}**) and restore the zip on the other computer or browser with **Restore from backup…**, on the first screen or in **${SETTINGS_LABEL}**.`,
					'You need to connect OpenRouter on the new computer too.'
				]
			},
			{
				q: 'Is my OpenRouter key safe on a shared computer?',
				a: [
					`The key is kept in this browser and only sent to OpenRouter. On a shared computer, untick **Remember on this device** in **${SETTINGS_LABEL}**, and the key is forgotten when the page is closed.`,
					'**Remove key** removes it from this browser. The key itself works until it expires, unless you delete it on OpenRouter.'
				]
			},
			{
				q: 'Why does it say the app is open somewhere else?',
				a: ['It works in one tab or window at a time. Choose **Use it here** to move it to this one.']
			}
		]
	}
];

/** An answer's paragraph split into plain and emphasised runs, from its `**words**` marks. */
export function emphasis(text: string): { text: string; strong: boolean }[] {
	return text
		.split('**')
		.map((part, i) => ({ text: part, strong: i % 2 === 1 }))
		.filter((run) => run.text !== '');
}
