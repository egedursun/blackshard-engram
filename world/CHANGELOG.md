# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

### Added
- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.
- Meals: the engram picks from 123 dishes that suit the time of day, made at the food synthesizer and eaten at the dining table with the right utensils, each dish with its own model.
- Drinks: 35 cold drinks for thirst, 23 hot drinks at the coffee machine (tea at the samovar, Turkish coffee on hot sand), and red, white or rosé at the wine corner, each made in its own vessel.

### Changed
- The panel menu's long "Introduction, guide and FAQ" item is now simply "About", matching BlackShard.
- Each delivery state of a Collective message in the world explains what happened and what to do, as in BlackShard.
- The world's Collective conversations look like BlackShard's: the contact frame shows the offer a contact brought, the transcript keeps line breaks and BlackShard's sender line, delivery state and offer notes, a delivered offer links to the message that delivered it, and the rating, report and block controls use BlackShard's layout. Long names and amounts wrap instead of being cut off, and a person without a name shows as their shortened BlackShard ID.
- The world's Collective conversations use BlackShard's words: offers and ratings speak of *your engram*, the block notice and the permission note say where in BlackShard to change them, and credits and dates follow the conversation's language.
- Engram World is about 1.5 MB smaller: the chat's code highlighter ships only the one colour theme it uses and its JavaScript regex engine, instead of every theme and the Oniguruma engine. Code blocks look the same.

### Fixed
- Left facing a wall after an activity, such as putting a book back on the shelf or finishing at the dining table, the engram now walks off at once instead of standing there for a few seconds.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
