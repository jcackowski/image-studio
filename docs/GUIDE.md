# AI Image Studio: guide

How to set up and use the app, and where it keeps your files. `README.md` has the quick start; `docs/OVERVIEW.md` explains the main ideas.

## Setting up

1. Open the app in a recent browser: Chrome or Edge, Firefox 111 or later, or Safari 26 or later (iOS and iPadOS 26 on an iPhone or iPad). Older browsers show a notice naming these.
2. Choose a spending cap for the key ($5, $10 or $20) and choose **Connect OpenRouter**. OpenRouter asks you to sign in or create an account, then to approve a new key with that cap and a 90-day expiry (you can change either there), and sends you back. The app itself is free; OpenRouter charges your account per image. Add credits on OpenRouter; **Settings** links there once you are connected. To use a key you already have instead, open **Use my own API key** and paste it.
3. **Library:**
   - **Chrome and Edge** (any browser with a folder picker): **Choose folder**, an empty folder for a new library or the folder of one you already have.
   - **Firefox and Safari** (no folder picker): there is no folder to choose. The library is kept in the browser's own storage for this site, and clearing the site's data deletes it, so back it up (see Backing up). The step says whether the browser has agreed not to clear it when the device runs low on space.
   - **Restore from backup…** starts from a backup zip instead: into browser storage (replacing any library already there, after asking), or into the chosen folder when it is empty.
4. **Open library**. With a picked folder, the browser asks to let the page edit files in it; allow it. With browser storage, the app asks the browser to keep the library (Firefox asks you; Chrome and Safari decide on their own).

### Settings

The gear at the bottom of the sidebar opens **Settings**. Each section applies on its own; there is no Save button.

- **OpenRouter:** how much of the key's limit is left and when it expires, with a link to add credits. **Remove key** deletes it from this browser; the key itself works until it expires unless you delete it on OpenRouter. Until you connect again (**Connect OpenRouter**, or paste a key under **Use my own API key** and choose **Use this key**), nothing can be sent to OpenRouter. **Remember on this device** applies at once: untick it on a shared computer, and the key is forgotten when the page is closed or reloaded.
- **Library folder** (picked folder): the folder the library is in. **Choose a different folder** opens the library in another folder, or starts a new one in an empty folder, once the browser is allowed to edit it. **Library** (browser storage): says the library is kept in this browser, and whether the browser has agreed not to clear it when space runs low.
- **Backup:** **Back up library** and **Restore from backup…**, with when the last backup was made (see Backing up).
- **Paid fallback for Clean up and Plan image:** the **Fallback model** (any paid model that reads images; GPT-6 Luna by default, and again if your choice leaves OpenRouter's list, with a note saying so), and what happens when a free model takes more than 20 seconds or every free model fails: **Ask me** (the default; offers the backup, usually a fraction of a cent a call), **Switch to the paid model** on its own, or **Keep waiting** (you are still offered the backup if they all fail). The offer's **Don't ask again** sets it too. Both are saved in this browser.
- **Theme:** **System** (follows your computer), **Light** or **Dark**.

The key and folder can't be changed while an image is being made or planned. The free-model choice and the theme are remembered in this browser.

The browser remembers the key and the folder. If it asks for folder access again on a later visit, choose **Open library** and allow it. A library in browser storage opens straight away when the key is remembered. Files you change in the folder yourself (in Explorer, say) show up once you switch back to the app's window. The key is kept in this browser's storage (IndexedDB) and is only sent to `openrouter.ai`. Clearing the site's data forgets the key and the folder, not the files in a picked folder: pick the same folder and connect again. A library in browser storage is deleted with the site's data; restore it from a backup.

**Help:** the **?** beside the gear opens common questions about using the app, by topic; choose a question to show its answer.

**What's new:** the megaphone beside the **?** lists the new features in the last five releases of the version you are running, under the date of each (releases on the same day share one date).

### Installing

**Install as an app** (optional, tested in Chrome): use the install icon at the right of the address bar. It opens in its own window and starts without a network; it only needs one for OpenRouter calls. Like a browser tab, it asks for folder access again after the browser is restarted.

### Backing up

**Back up library** in **Settings** saves the whole library as one zip file named `image-studio-backup-<yyyymmdd-hhmmss>.zip`, holding every file at the same path as in the library (see Where files go) except `cache/`, which is rebuilt as needed. Progress shows files and size so far; **Cancel** stops it and saves nothing. Changes to the library wait until it is done. Where the browser can hand files to other apps (Chrome on Windows, phones), the finished zip offers **Share…** (Save to Files on an iPhone, for example) and **Download**; elsewhere it downloads at once, with **Download again**. **Done** clears it. **Last backup** says when a backup was last downloaded or shared in this browser. The zip is built in the browser's storage, not in memory, so a large library still backs up on a phone.

**Restore from backup…** (in **Settings**, or on the first screen) loads a backup zip. Before writing anything it checks that the file is a zip of a library, that no path in it would land outside the library, and, for browser storage, that it fits in the space the browser allows this site.

- **Browser storage:** it asks first, since it replaces the current library (**Back up first** makes a backup instead). The backup is written next to the current library, which is replaced only once every file is in; a failed or cancelled restore leaves it as it was.
- **Picked folder:** in **Settings**, choose the zip, then **Choose empty folder**; a folder with files in it is refused. A cancelled restore leaves the files written so far in that folder.

Afterwards the app opens the restored library. Files from another version of the app are handled as when a library opens (see Where files go).

**Reminder** (browser storage only): a banner across the top appears once the library has changed since the last backup and either a week has passed or 20 images have been made, saying how many images aren't backed up and when the last backup was. **Back up now** makes the backup (then **Share…** or **Download**, and **Done**); **Later** hides it for another week or 20 images. It doesn't appear for an empty library, straight after a restore, or for a picked folder.

### Tabs

It works in one tab or window at a time. Opening it a second time offers **Use it here**, which moves it from the other one.

**Updates:** an open tab or app window keeps running the version it started with. When a newer one is published, a banner across the top says so; **Refresh** loads it. When the newer version lists what it adds, the banner also has **What's new**, which opens the new features in each release since the one you're running, newest first, by date (the last five releases are kept; an older tab is told earlier changes aren't listed). It never reloads by itself, and while an image is being generated or planned it suggests waiting for that to finish. Dismissing it hides it until the page is next loaded.

## Workspaces

Workspaces keep projects apart. Each workspace has its own Library of sessions and Trash. The **Workspaces** section of the sidebar lists them, each with its first letter on a tile; click one to make it current (its Library opens), **New workspace…** to add one, and **Details** and **Delete** at the right of the Library heading to edit or delete the current one. Heading buttons show their names when the view is wide enough, and only their icons when it is narrow. On a phone the Library has a bar of its own instead: **≡** for the menu and the workspace's name (tap it for **Workspace details** and **Delete workspace**), with the description on one line under it. **Default** is always there for one-off images. The app remembers the last workspace you used in this browser.

**Workspace details:** **Details** opens the current workspace's name, description and rules, Default's included. **Save** writes all three; **Cancel** leaves them as they were.

- **Name** (up to 60 characters, different from every other workspace's, including those in the trash): renaming changes only the workspace's file; its results stay where they are.
- **Description** (up to 2,000 characters): what the workspace is for and what kinds of images go in it. Clean up and Plan image are told it; the image model isn't. It shows under the Library heading, shortened to three lines (one on a phone).
- **Rules** (up to 20, each up to 300 characters): **Add a rule** adds one, Enter in a rule starts the next, and × removes one; empty ones are left out. Every image request in the workspace is sent with them, after the Keep block and before the reference lines, as "Rules for every image in this workspace:" and one line per rule. Clean up and Plan image are told them too, so they don't contradict or repeat them. A change applies to the next message in every session of the workspace; images already made keep the prompt they were sent with, rules included.

**Deleting a workspace:** the trash button at the right of the Library heading, then **Delete workspace** to confirm. The workspace and its results go to the trash together; **Restore workspace** in All trash brings them back, and **Delete forever** removes them for good. Default can't be deleted.

## The Library

The workspace's sessions, most recently changed first, as a grid or a list, each with its current image, title, number of images and total cost. Click one to open it; **New session** starts one, and **New session from recipe…** starts one from a recipe you pick (see Recipes).

## Working in a session

The image you're viewing (the current image unless you pick another) is large in the centre, the **Refinement history** under it, then the **References** board, and the chat in the right rail. On a phone the session has a bar of its own instead of the app's: **←** back to the Library, and the session's title (tap it for **Rename**, **Save as recipe** and **Delete session**); the menu is reached from the Library. The current image fills the screen above the message box, which stays at the bottom, collapsed to one line until you tap it, with a bar of **History**, **References** and **Chat** under it (each with its count); each opens a sheet over the image that ×, Escape or a tap outside it closes. While the message box is open the page above it is dimmed, and a tap there (or Escape) collapses it without opening anything underneath. **Work on this** in the History or Chat sheet closes it, and so does tapping an image there to view it. The image's buttons sit in a bar under it (see below); while the message box is open the bar makes way, so the image has more room. Refinement history, References and the message box each have a chevron at the top right that hides them (the message box to leave more room for the messages); on a wide screen each choice is remembered in this browser. A hidden message box shows as one line that looks like its text box: click or tap it anywhere to open the box with the cursor in the text box. Everything is saved in the library folder: the messages, references, pins and settings.

- **Chat:** type a message and **Send** (or Ctrl+Enter). The first message makes a new image from its text and any references you tick. After that, each message is sent with the image it works on as an instruction for what to change; earlier messages and prompts are not sent. Each sent message shows the references and pins it used, and its image with the cost and a **Work on this** button; click the image to view it large. One-line markers between messages show where you started a new shot (**New shot**), went back to another image (**Back to #N**), or which message first used a recipe or a newer version of it (**Applied Ink wash v1 to #4**, or **in a new shot**). A recipe marker appears only once a message is sent with it, and a change undone before the next message leaves no marker.
- **Working on** (the message box's heading row): what the next message works on, with its thumbnail and number, and whether it is edited in place, redrawn or changed only in marked areas (**marked edits**), or **New image**; the arrow at the end hides the rest of the box, leaving this row. Clicking the image opens the list of the session's images to work on another, grouped by shot once there is more than one, the current shot first. **New shot** (**New** where the box is narrow) starts afresh: the next message makes a new image without attaching the current one, and nothing is kept from an image (recipe parts stay). Its image starts a new shot; later messages refine within it.
- **Mark changes** (in the bar with the current image): change only parts of the image and leave the rest as it is. It fills the window (the whole screen on a phone) with the image as large as it fits: draw around each area to change, or tap it for a circle; each gets the next number and colour (1 red, 2 blue, 3 green, 4 orange, 5 purple), up to 5, and a box to say what to change there, with where it is ("top left"). Drag an area's number on the image to move the area (or focus the number and use the arrow keys, Shift for bigger steps); Escape during a drag puts it back. **Redraw** on an area replaces its outline with the next one you draw or tap, keeping its note and number. Zoom in to mark small details: pinch with two fingers (which also moves the image), Ctrl+scroll, or **Zoom in** and **Zoom out** under the image; one finger or the mouse always draws. To move around a zoomed image, scroll, hold Space and drag, or drag with the middle mouse button. On a wide screen every area's note is listed beside the image; on a phone the numbers under the image choose which area's note shows. **Undo last area** and each area's × remove areas (the rest renumber); **Done** closes it, and the button then reads **Edit marks (N)**. While areas are marked, the message box shows **Marked changes on #N** with **Edit marks** and **Clear** in place of recipes, references and Keep, which aren't sent and come back as they were once the marks are cleared; its text box takes an optional note for all the areas. Send needs a note for every area and an image model that takes two images. It sends the image to edit, a copy with the outlines and numbers drawn on, and the notes word for word (Clean up and Plan image aren't offered). Notes work best when they also say what to keep ("make the sign read NOODLES, same sign"). The marks are cleared once an image is made and when you work on another image; a failed send keeps them. In the chat the message shows its numbered notes and **With the marked copy**; the full prompt is in the image's record.
- **Plan image** (before the first image): for a long story or character notes, from the menu beside **Clean up**. It reads the text, asks which moment to show, then a few questions about that moment, broad to specific (who is in it, pose, setting, framing, light, style, shape), each with options taken from the story, the model's pick marked "(suggested)", **Other…** and **Let AI decide**. **Back** steps back, **Skip the rest** keeps the model's picks, and **Stop planning** leaves your text as it was. It then writes a prompt into the box, sets the shape in **Models and image size**, names the session, and keeps the plan in the session file. **Undo plan** brings your text back. Text you typed or pasted of 1,500 characters or more can't be sent or cleaned up as it is: **Plan image** takes the place of Clean up and Send waits until it has written a prompt. A prompt that Plan or Clean up wrote can be sent at any length.
- **Clean up** (optional): rewrites the message in the text box with a vision model, free by default, for you to check, edit or **Undo cleanup**; it never sends. After the first image it writes an instruction for what to change in the current image, and describes the pinned parts so they're kept closely. The first cleanup names the session. Pick the model in **Models and image size**; a paid one's cost is logged in Usage. The ⓘ beside **Ctrl+Enter sends** says which model Clean up and Plan image will use, and whether it is free.
- **What the message uses** (one line above the text box): a chip each for the session's recipes ("1 recipe"), the board's references ("2 of 3 references", after small thumbnails of the first three sent) and Keep ("Keep: Subject, Pose +1", or "Keep: nothing"). Recipes and Keep open their group under the line, one at a time, and on phones as a sheet along the bottom; both are closed when you open a session and after a message is sent. The references chip (→) takes you to the References board, opening it if it is hidden; on phones it isn't in the line, since the bar's **References** shows the same thumbnails and count. A group with nothing in it is left out, except Keep once there is an image to work on; with no recipe in the session the line starts with **Apply recipe…** instead (once the library has recipes), where the recipes chip appears once one is applied. Kept parts are light blue, so Send is the only solid blue button.
- **Recipes:** one pill per recipe in the session with its name and version and × to remove it, then **Apply recipe…** (once the library has recipes). See Recipes below.
- **Which references are sent:** each board reference has a **Send with messages** toggle on its tile, and each recipe's references are listed with one in the Recipes group. One that is switched off stays where it is and is left out of every message until you switch it back on. The image worked on is always Image 1, and the rest follow in order of their role, then board order. References past the model's limit are left out, last first.
- **Keep:** a chip for each part of the image (subject, pose, composition, camera, setting, lighting, colour, style, text); kept parts stay as they are and everything else follows your message. Without recipes it reads **Keep from #N** and each chip is a pin for the image you work on; subject is pinned to start. Keeping composition, camera and setting from the image together edits it in place; otherwise a new picture is drawn. A part that a recipe in use also covers shows where it is kept from ("Style: Ink wash") and opens a menu of its sources: the recipe, **This image #N**, or **Off**. Subject can be kept from several recipes at once (one per character), but not from the image and a recipe together. Before the first image only recipe sources are offered.
- **Models and image size** (the row under the text box, with the model, size and estimated cost): opens a panel above the row (a sheet on phones) with the image model, Clean up model, Plan image model (before the first image), aspect, resolution (a refinement keeps the working image's unless you choose), the estimated cost, and anything the model will adjust or leave out. ×, Escape or a click outside closes it.

### Refinement history

Every image in the session, newest first, numbered, with "from #N" when it was made from an earlier one. Once the session has more than one shot, images are grouped under **Shot 1**, **Shot 2**…, numbered by when each shot started, with the shot being worked on first. An image made from another joins its shot; an image made after **New shot** starts a new one. The image the next message works on has a blue edge and its button reads **Working on**; after each message, its new image becomes the current one. Each image has these buttons:

- **Work on this:** makes that image the one the next message works on. On the current image it reads **Working on**.
- **Use as reference in…** (→): puts it on a references board: **This session**, another session, or a **New session**. Dragging the image onto the **Add, paste or drop images** box puts it on this session's board too.
- **Delete** (×): moves it to the Trash, after asking. If it was the current image, the next message works on the latest image left.

Click an image in the history or the chat to view it large in place of the current image; its history card gets a dark edge and **Viewing**. Viewing an image doesn't change what the next message works on: the bar with the large image reads **Working on** (with the blue edge on the image) only on the current image; on any other it has a **Work on this** button that makes it the current image, as the one on its card does. A new image, or working on another, shows the current image again. The **‹** and **›** buttons, or the ← and → keys once you've clicked the large image or chosen an image to view, step through every image in the history's order (left is newer, right is older, on into the next shot), stopping at the first and last; the line under the image says which one it is ("2 of 4"). **Open in new tab** shows it full size in a new tab, and **Download** saves it. On a wide screen the buttons are in a bar above the image (as icons while it is narrow, Mark changes with the number of marked areas, and with their labels once it is wide enough), and ‹ and › follow the position ("2 of 4") at the end of the line under it. On a phone, an image you're only viewing has **Work on this** on its top left corner; once pressed the button goes, and the current image shows a blue check there instead. The bar under the image holds **⋯** (a menu with **Open in new tab**, **Download**, **Zoom in** and **Zoom out**) and, on the current image, **Mark changes** (with the number of marked areas on its corner), then the image's number, its position, and ‹ and › at the end. **Zoom** the large image by pinching it, double-tapping or double-clicking it (to 2×, and again back to fit), Ctrl+scrolling over it (a trackpad pinch), or with **Zoom in** and **Zoom out** (in the bar on a wide screen, in **⋯** on a phone), up to 4×; once zoomed in, drag or scroll it to move around (on a wide screen, scrolling past its edge, or over it at fit, scrolls the page). Another image starts at fit.

### References

Only images you add: click the **Add, paste or drop images** box to pick files, drop files or history images on it, paste, or **Use as reference in…** → **This session** from the history. They stay in the order you added them; **×** removes one. New images are never added on their own.

Each reference has a label: the file's name, or for a history image `Image #N`. A pasted image starts as `pasted-image`, and a free vision model then names it after what it shows (for example `red-fox-sketch`). If that fails, the label stays `pasted-image`. The pencil on a tile renames it, in kebab case, for this session only; a rename made while the model is still naming it is kept. Prompts name each reference by its label next to its number, e.g. `Image 2 (red-fox-sketch) is a reference.`, and the prompt saved with each image keeps those lines. A history image's `Image #N` appears there as `result-N`.

Each tile has a **Send with messages** toggle in its row of buttons (green when on, and a sent tile has a green edge; switched off, the tile reads **Not sent**), the number the reference will have in the next message (**Image 2**), or **Not sent: over the limit** when it is past the model's limit, and a **Role** menu: **Any**, **Subject**, **Style**, **Composition** or **Image to edit**. The role is sent with the reference (`Image 2 (forest-sketch) is the style reference.`) and decides its place in the order.

### Naming, saving as a recipe, deleting and leaving a session

The session is named by its first cleanup, or after its first message; **Rename** by its heading renames it, **Save as recipe** saves it as a new recipe (see Recipes), and **Delete** deletes it (it asks first): the session and all its images go to the Trash together, and the Library opens. You can leave a session while it's generating: the image lands in that session, and a dot on the workspace's tile shows it's still working.

If an image is paid for but can't be saved to the folder, it stays on screen with **Try saving again** and **Download** until you save, download or discard it.

## Recipes

A recipe is a reusable starting point: what must stay the same in every image (a character, a style, a place), the reference images that show it, and the settings to start with. Recipes belong to no workspace; **Recipes** in the sidebar lists them by name, each with a cover (its first reference, else the newest image made with it), summary and version. **New recipe** asks for a name (up to 60 characters, different from every other recipe's, including those in the trash) and opens the new recipe.

**Editing a recipe** (**Edit** on its card, or its name): each part has its title and what it does on the left and its fields on the right (stacked on narrow screens), grouped into what is sent with every message, what a session starts with, and history.

- **Name and summary:** the summary is one line on what it makes.
- **Always:** one line per aspect, such as *Subject: a red-haired woman in her thirties, scar over her left brow, green wool coat*. **Add a line** adds the next aspect; each row's menu changes its aspect and × removes it. Every line needs a description.
- **References:** add with the **Add, paste or drop images** box, by pasting anywhere in the editor, or with **Pick from this workspace…** (an image from a session's history). Each has a label (the pencil renames it), a **Role**, a short **Note** on what to take from it, **Move up** and **Move down** (the order they are sent in), and × to remove it.
- **Notes:** anything else for the model, sent after the Always lines.
- **Starter message:** put in the message box when a session starts from the recipe.
- **Defaults:** the image model, aspect and resolution a session starts with (empty keeps the session's own), and the parts to keep from the image once there is one.
- **Examples:** images made with the recipe, and the session it was saved from, if any.
- **Versions:** the saved version and earlier ones, newest first. **Restore** makes an earlier one current again as a new version.

Nothing is written until **Save** (or Ctrl+S). The bar at the top says **Unsaved changes** until then, with **Discard changes**; leaving the editor with unsaved changes asks first. Each save that changes what the recipe holds is a new version; a new name or summary alone keeps the version.

**Starting a session from a recipe:** **New session from this** on its card or in the editor, or **New session from recipe…** in the Library. The session starts in the current workspace, named after the recipe, with a copy of it: the parts its Always lines cover are kept from it, its references are sent after the image being worked on and before the board's, its defaults are used, and its starter message is in the box. Editing the recipe later doesn't change sessions already using it.

**Saving a session as a recipe:** **Save as recipe** by the session's heading (once the session is saved) opens **Save as recipe**. It asks for a name (the session's title to start with) and an optional summary, then:

- **Always:** lines for the parts the session keeps from a recipe are filled in with that recipe's line. Each part kept from the image gets an empty line; **Draft from #N** has a free vision model look at the image being worked on and write the empty lines, for you to edit (nothing is paid; the call is listed in Usage as Recipe drafting). Text you write while it drafts is kept. If drafting fails, **Try again** or write the lines yourself. Lines can be added, removed or given another aspect as in the editor. Without an image to work on there is nothing to draft from, so you write them.
- **References:** the image being worked on (ticked) is saved as the recipe's subject reference, labelled with the recipe's name, followed by the board's references and the session's recipe references, ticked as they are for the next message.
- **Also saved:** the image model, aspect and resolution, and the parts kept from the image, as the recipe's defaults.

**Save recipe** writes the new recipe; the session itself is unchanged. The message that confirms it has a link to open the recipe, and stays until you close it. The recipe's editor says which session it was saved from, with a link while you are in that session's workspace.

**Applying a recipe to a session:** **Apply recipe…** in the message box. Pick a recipe; once the session has an image to work on, also pick how:

- **New shot with this recipe:** the next message makes a new image with the recipe, without the current image attached.
- **Restyle #N:** the next message changes the current image; the ticked aspects (all of the recipe's, to start) switch to the recipe, even those kept from the image, and the rest stay as they are.

**What changes** lists the parts whose source switches, any references added, and whether a new shot starts, before you **Apply**. Nothing is sent. Applying a recipe already in the session replaces its copy with the recipe's current version.

**Newer versions:** when the recipe has been saved since the session copied it, its pill offers **Use vN**, which replaces the session's copy; the chat marks the change with the next message.

**Several recipes in a session:** apply more with **Apply recipe…**. Subject can come from several recipes, one per character; for any other part, its menu picks which recipe it comes from. When a recipe keeps the subject and another source keeps colour or style, the prompt tells the image model that the subject's own colours (hair, eyes, skin, clothes) come first, so a style doesn't recolour a character.

**In the session**, a recipe is in use until you remove it: × on its pill takes the recipe and its references out of the session, and sets the parts it kept to off (nothing is restored; keep any of them from the image with one click). The recipe itself is unchanged.

**Deleting a recipe:** the trash button by its name in the editor, after asking. It goes to **All trash**, where **Restore recipe** brings it back and **Delete forever** removes its file (its reference images stay, and sessions keep their copy).

## Trash and All trash

- **Trash:** the current workspace's deleted sessions, then images deleted on their own, most recently deleted first. **Restore session** brings a session back with all its images (including any deleted from it earlier); **Restore** puts one image back in its session; **Delete forever** removes the files from the folder; **Empty trash**, in a row above, removes everything. Each asks first.
- **All trash:** deleted sessions and results from every workspace, each labelled with its workspace, and deleted recipes. **Restore** puts them back in their own workspace. **Empty trash** permanently deletes every deleted session, result, recipe and workspace, after a warning that lists what will go.
- **Unreadable files** (at the top of All trash, when there are any): session, recipe and workspace files the app can't read, each with the problem it found. The message that says a file couldn't be read links here. **Move to broken/** moves the file into a dated folder under `broken/` in your library folder, keeping its path there: a session takes its images with it, a workspace its whole folder (its sessions too) and every result in it. Nothing is deleted, so a file can be looked at or put back by hand.

## Usage and costs

**Usage** shows what you've spent today, this week, this month and overall; daily and time-of-day charts; spend by model (each with what it was used for: images, prompt cleanup, image planning, reference naming or recipe drafting) and by series; and OpenRouter's own figures for your key. The **Workspace** filter shows one workspace's spend.

Paid generations show an estimate in **Models and image size** before you send (per-image price, or the average of your past images for token-priced models like Nano Banana) and the actual cost afterwards.

## Where files go

Everything is in the folder you picked, or, in browsers without a folder picker, in a folder in the browser's own storage for this site, with the same layout (a backup zip holds it at these paths). Image records, session, workspace and recipe files, and usage lines carry a format number for their kind. When a newer version of the app changes what a kind holds, opening the library converts older files to the new format, copies each original into `backup/<time>/`, and says how many it updated in a message that stays until you close it. A file that can't be converted without losing what it holds, one from a newer version of the app, or a damaged one isn't read (see Unreadable files under Trash). The exception is an empty Default workspace file (left by a save that was cut short): the library can't open without it, so it is made again, with its name, description and rules back to their defaults, and a message says so. A reference image left empty is saved again the next time that image is added.

| Path | Contents |
|---|---|
| `outputs/<yyyy-mm>/` | Generated images as `<title>-<yyyymmdd-hhmmss>.<ext>`, each with a `.json` record of the same name (prompt, model, settings, references, kept aspects, recipes, cost, tokens, the image it was made from, its shot, workspace and session) |
| `refs/` | Reference images, and, for each message with marked changes, a copy of its image with the areas outlined, stored once each under their SHA-256 hash |
| `source/` | Only in libraries from earlier versions, which listed artwork from it. The app no longer reads or changes it; keep or delete it |
| `workspaces/<id>/workspace.json` | One small file per workspace: its name, when it was made, its description and rules, and when it went to the trash. Default's is made when a folder is first opened |
| `workspaces/<id>/sessions/<session id>.json` | One file per session: its title, the image the next message works on, references board (with each reference's role), settings, what is kept and where from, chat messages with what each was sent with, and the plan its first prompt came from |
| `broken/<time>/` | Unreadable files moved out of the way from All trash, each at its own path inside |
| `backup/<time>/` | The originals of files converted to a newer format when the library was opened, each at its own path inside. Safe to delete once you're happy with the converted library |
| `recipes/<id>.json` | One file per recipe: its name, summary, Always lines, notes, references (label, role and note; the images are in `refs/`), starter message, defaults, earlier versions, and when it went to the trash |
| `usage/usage.jsonl` | One line per OpenRouter call, kept even when images are deleted; the Usage view reads it |
| `cache/` | Saved cleanup drafts and reference names, so the same input doesn't call the model twice, and Library thumbnails (`cache/thumbs/`). Safe to delete; it's rebuilt as needed |
