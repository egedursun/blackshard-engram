import type { GameMove, GamePane, GameStart, Text } from "../../protocol";

export class GameError extends Error {
  status: number;
  text: Text | null;
  constructor(status: number, text: Text | null) {
    super(text?.en ?? `HTTP ${status}`);
    this.status = status;
    this.text = text;
  }
}

async function failed(r: Response): Promise<GameError> {
  let text: Text | null = null;
  try {
    const body = (await r.json()) as { error?: Partial<Text> | null };
    const e = body.error;
    if (e && typeof e.tr === "string" && typeof e.en === "string" && typeof e.code === "string") text = { code: e.code as Text["code"], tr: e.tr, en: e.en };
  } catch {
    text = null;
  }
  return new GameError(r.status, text);
}

async function call(path: string, body?: unknown): Promise<GamePane> {
  const init: RequestInit = { credentials: "same-origin" };
  if (body !== undefined) {
    init.method = "POST";
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const r = await fetch(path, init);
  if (!r.ok) throw await failed(r);
  return (await r.json()) as GamePane;
}

export type GameVerb = "roll" | "undo" | "confirm" | "ask" | "pause" | "resume" | "resign" | "draw" | "draw-accept" | "draw-decline";

export type GameApi = {
  pane(): Promise<GamePane>;
  start(asked: GameStart): Promise<GamePane>;
  move(asked: GameMove): Promise<GamePane>;
  act(verb: GameVerb): Promise<GamePane>;
  answer(id: number, accept: boolean, conversation: number | null): Promise<GamePane>;
  discard(id: number): Promise<GamePane>;
};

export const gameApi: GameApi = {
  pane: () => call("/api/game"),
  start: (asked) => call("/api/game", asked),
  move: (asked) => call("/api/game/move", asked),
  act: (verb) => call(`/api/game/${verb}`, {}),
  discard: (id) => call("/api/game/discard", { game_id: id }),
  answer: (id, accept, conversation) => call(`/api/game/offers/${id}/${accept ? "accept" : "decline"}`, { conversation_id: conversation }),
};
