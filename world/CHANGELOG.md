# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

### Added
- In chess, draughts and backgammon the engram states its own level for each game, from Beginner to Master. The World keeps it with the game, repeats it to the engram on every turn, and shows it in the pane. With none stated, its level from the last game of that kind carries over.
- The board games are rebuilt: drag and drop with the legal squares lit, a smooth glide, and the engram's moves played out step by step, with dama captures hop by hop and backgammon die by die. The last move stays marked and a plain sentence says what the engram played. A move list lets you step back through the game with the arrow keys and return to live. The result and New game sit at the top when a game ends. Chess and draughts take draw offers both ways, a backgammon move is finished with Done or a click on the dice, and the engram gets a turn at once when a game ends.
- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.

### Changed
- Picking a game no longer creates one. The board is set up and the game starts with the first move or throw, by you or by the engram when it opens. Closing the pane or going back before that leaves no game behind, and nothing reopens later. Games that were left without a single move no longer count in the score.
- The panel menu's long "Introduction, guide and FAQ" item is now simply "About", matching BlackShard.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
