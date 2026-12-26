# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

- Each delivery state of a Collective message in the world explains what happened and what to do, as in BlackShard.
- The world's Collective conversations look like BlackShard's: the contact frame shows the offer a contact brought, the transcript keeps line breaks and BlackShard's sender line, delivery state and offer notes, a delivered offer links to the message that delivered it, and the rating, report and block controls use BlackShard's layout. Long names and amounts wrap instead of being cut off, and a person without a name shows as their shortened BlackShard ID.
- The world's Collective conversations use BlackShard's words: offers and ratings speak of *your engram*, the block notice and the permission note say where in BlackShard to change them, and credits and dates follow the conversation's language.
- Engram World is about 1.5 MB smaller: the chat's code highlighter ships only the one colour theme it uses and its JavaScript regex engine, instead of every theme and the Oniguruma engine. Code blocks look the same.
### Added
- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.

### Changed
- Darts and archery are now 3D games with real physics and a learned throw. Darts is played from the oche at the real 2.37 m and 1.73 m: you aim, press, pull back and push forward as you let go, the hand sways more the longer you hold, the push speed sets how high the dart lands, and 301 or 501 finish on a double with checkout hints on screen. Archery is a 50 m range on the WA set system with a recurve you draw, anchor and hold against a tiring bow arm, wind that changes every set and shows on the flags, and a camera that follows the arrow. The engram's throws and arrows carry human motor variation matched to amateur averages, and its turns play out as a natural pre-shot routine you can watch.
- A game can carry its options from the picker or from the engram's offer: for now the starting score in darts, 301 or 501. They are checked per game, kept with the game, shown in the pane's state and given to the engram as plain facts.
- Picking a game no longer creates one. The board is set up and the game starts with the first move or throw, by you or by the engram when it opens. Closing the pane or going back before that leaves no game behind, and nothing reopens later. Games that were left without a single move no longer count in the score.
- The panel menu's long "Introduction, guide and FAQ" item is now simply "About", matching BlackShard.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
