# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.

### Fixed

- The engram no longer walks through walls and furniture on the first command after the app starts: idle moves are planned in a few milliseconds instead of up to a second, a walk never starts before the screen hears of it, and a screen that has the engram somewhere else routes it around walls to the new path instead of cutting straight across.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
