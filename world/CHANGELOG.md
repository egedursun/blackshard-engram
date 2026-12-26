# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

- Each delivery state of a Collective message in the world explains what happened and what to do, as in BlackShard.
- The world's Collective conversations look like BlackShard's: the contact frame shows the offer a contact brought, the transcript keeps line breaks and BlackShard's sender line, delivery state and offer notes, a delivered offer links to the message that delivered it, and the rating, report and block controls use BlackShard's layout. Long names and amounts wrap instead of being cut off, and a person without a name shows as their shortened BlackShard ID.
- The world's Collective conversations use BlackShard's words: offers and ratings speak of *your engram*, the block notice and the permission note say where in BlackShard to change them, and credits and dates follow the conversation's language.
- Engram World is about 1.5 MB smaller: the chat's code highlighter ships only the one colour theme it uses and its JavaScript regex engine, instead of every theme and the Oniguruma engine. Code blocks look the same.
### Added
- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.

### Fixed
- Each chat has its own "Who are you?" name, as each chat in BlackShard does. A new chat starts with nobody named; the name you type is kept for that chat and locked against the engram, and a name the engram learns when someone introduces themselves stays in the chat where it was said, shown under the title and in the chat list with who set it. A name no longer follows you into the next chat, and a running board game names whom it was started with. The world-wide name saved before moves to your latest chat. Needs a BlackShard with `blackshard.speaker` support.

### Changed
- The screen calls your clone the engram everywhere, matching the rest of World, instead of "agent" in some places: the "Who are you?" hint, approvals and notifications, the library, tasks, activity, settings, Collective cards and the FAQ.
- The panel menu's long "Introduction, guide and FAQ" item is now simply "About", matching BlackShard.

### Fixed
- Collective notes and reports in the world stop after two or three lines, as in BlackShard, instead of showing in full.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
