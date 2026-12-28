import { describe, expect, it } from 'vitest';
import { mentionedImages } from './image-mentions.ts';

describe('mentionedImages', () => {
	it('lists each number once, across every text', () => {
		expect(mentionedImages(['Match image 3. Keep the faces as in Image 1.', "image 3's lamp"])).toEqual([1, 3]);
	});

	it('reads lists of numbers', () => {
		expect(mentionedImages(['Use images 1 and 2, then images 4, 5, and 6.'])).toEqual([1, 2, 4, 5, 6]);
	});

	it('leaves out other numbers', () => {
		expect(mentionedImages(['Keep image 3 and 5 cups'])).toEqual([3]);
		expect(mentionedImages(['Two images, 3 cups, image #13, image 2026, imagine 4', ''])).toEqual([]);
	});
});
