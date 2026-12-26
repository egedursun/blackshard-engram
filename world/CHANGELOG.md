# Engram World changelog

Each release of the Engram World desktop app has a section here; the release workflow copies it into the GitHub release and the in-app update notes.

## [Unreleased]

- Darts, pool, bowling and archery with the engram from the game pane: World keeps the score and the engram picks its own shots. Darts and pool are played at the game room's dartboard and pool table, where the engram throws and strikes its own shots.
- A message to the engram no longer stops what it is doing: a pastime or need it started keeps going while it answers, and its queue stays as it was. Only sleep and a nap wake for a job, and the World's own idle pastimes still give way. A tool that needs the body cuts a long activity, and everything else that was queued then goes on in order; only `stop: true` empties the queue.
- A need activity that has started counts as done even if it is cut: eating, drinking, a shower, brushing and the toilet meet their need in full, and sleep and exercise give the gain of their whole planned time. One cut on the way there still gives nothing.
- A game-room duel ends only if its own robot leaves; the helpers the engram starts take other robots.
- The engram knows its robots: every note says how many robot bays the house has, how many robots are idle and on a job and where, that the helpers it starts with `agent_run` are these robots, and which robot is its opponent in a duel; `live` names that robot too.

## 0.0.1

- The first Engram World desktop app: the world server and this computer's screen in one window, a menu bar icon that keeps the server running, and updates from the World feed.
