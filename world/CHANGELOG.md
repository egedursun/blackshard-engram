# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

- Each delivery state of a Collective message in the world explains what happened and what to do, as in BlackShard.
- The world's Collective conversations look like BlackShard's: the contact frame shows the offer a contact brought, the transcript keeps line breaks and BlackShard's sender line, delivery state and offer notes, a delivered offer links to the message that delivered it, and the rating, report and block controls use BlackShard's layout. Long names and amounts wrap instead of being cut off, and a person without a name shows as their shortened BlackShard ID.
- The world's Collective conversations use BlackShard's words: offers and ratings speak of *your engram*, the block notice and the permission note say where in BlackShard to change them, and credits and dates follow the conversation's language.
- Engram World is about 1.5 MB smaller: the chat's code highlighter ships only the one colour theme it uses and its JavaScript regex engine, instead of every theme and the Oniguruma engine. Code blocks look the same.
### Added
- At the wardrobe the engram can also change its hair style and colour and its beard or moustache style and colour. The change is instant; nothing has to grow.
- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.

### Changed
- The panel menu's long "Introduction, guide and FAQ" item is now simply "About", matching BlackShard.

### Fixed
- Dressing at the wardrobe now changes the engram's clothes on screen as each piece goes on, instead of after a 30-second stand at the open door. The engram opens the door, takes each new piece from the rail, puts it on with its own motion (a top over the head, a jacket's sleeves, trousers, shoes, a hand through the hair), steps back and closes the door. Each piece takes 2.8 seconds and the swap happens mid-motion, so changing three pieces takes about 15 seconds from opening the door to closing it. Every open screen redraws at that moment, and a reload shows what is already on. A visit that only browses takes 9 seconds.
- While the engram dresses, the status card reads "Getting dressed" and the activity log names what changed, for example "Got dressed: red sweater, grey trousers · Beard: goatee, brown". "Picking something to wear" is kept for a visit that only browses.
- Collective notes and reports in the world stop after two or three lines, as in BlackShard, instead of showing in full.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
