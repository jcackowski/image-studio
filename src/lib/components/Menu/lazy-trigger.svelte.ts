import { tick, type Component } from 'svelte';
import type { ContextMenu, DropdownMenu } from 'bits-ui';

/** The bits-ui pieces a menu's items are built from, handed to the snippet that draws them once they have loaded. */
export type MenuParts = typeof DropdownMenu;
export type ContextMenuParts = typeof ContextMenu;

/** Attributes and handlers to spread on the element that opens a menu. */
export type TriggerProps = Record<PropertyKey, unknown>;

/** What a panel (the lazily loaded half of a menu) gives back: bits-ui's props for the trigger, now and as they change. */
export type GiveProps = (props: TriggerProps) => void;

export const MENU_FAILED = "Couldn't load the menu. Check the connection, then reload the page and try again.";

/**
 * The element that opens a menu whose code (bits-ui and the menu itself) isn't downloaded until it is about to be
 * used: when the pointer reaches the element, when focus does, or at the latest when it is pressed. Until then the
 * element only has the handlers below. Once loaded, bits-ui's own trigger props replace them on the same element, so
 * opening, keys, focus and ARIA are all bits-ui's. A press made before that is kept and sent again, so the first one
 * opens the menu however slow the download was.
 */
export class LazyTrigger<P extends Component<never>> {
	/** The menu's panel, to draw once it has loaded. */
	Panel = $state.raw<P | null>(null);
	#given = $state.raw<TriggerProps | null>(null);
	/** The press to send again once bits-ui's handlers are on the element. */
	#held: { target: EventTarget; event: Event } | null = null;
	#load: () => Promise<{ default: P }>;
	#failed: () => void;
	#fallback: TriggerProps;

	/**
	 * `handlers` gives the element's handlers until the menu has loaded; they pass a press that should open it to
	 * `hold`. `failed` is told when a press couldn't open the menu because it didn't load.
	 */
	constructor(load: () => Promise<{ default: P }>, failed: () => void, handlers: (trigger: LazyTrigger<P>) => TriggerProps) {
		this.#load = load;
		this.#failed = failed;
		this.#fallback = { onpointerenter: this.warm, onfocusin: this.warm, ...handlers(this) };
	}

	/** What to spread on the element. */
	get props(): TriggerProps {
		return this.#given ?? this.#fallback;
	}

	/** Loads the menu, without opening it. A failure is tried again at the next chance. */
	warm = () => {
		if (this.Panel) return;
		this.#load().then(
			(m) => (this.Panel = m.default),
			() => {
				if (this.#held) this.#failed();
				this.#held = null;
			}
		);
	};

	/** Keeps a press, or `as` in its place, to send again once the menu has loaded, and loads it. */
	hold(e: Event, as: Event = new (e.constructor as new (type: string, init: Event) => Event)(e.type, e)) {
		if (e.target) this.#held = { target: e.target, event: as };
		this.warm();
	}

	/** Lets go of a kept press of this type: it ended before the menu had loaded. */
	drop(type: string) {
		if (this.#held?.event.type === type) this.#held = null;
	}

	/** Takes bits-ui's props from the panel, then sends a kept press once they are on the element. */
	give: GiveProps = (props) => {
		this.#given = props;
		if (!this.#held) return;
		const { target, event } = this.#held;
		this.#held = null;
		void tick().then(() => target.dispatchEvent(event));
	};
}
