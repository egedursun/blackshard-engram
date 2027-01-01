import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import type { Gpu } from "../src/scene/prime";
import { DETAIL_MIN } from "../src/ui/master-detail";
import { Control, NOTIFY_SHIM, Recorder, clipped, copies, feed, info, itemsShown, lastSeq, near, of, placed, played, setHidden, shown, softwareGl, stands, type Info, type Log } from "./world";


test.describe.configure({ mode: "serial" });

let world: Info;
let control: Control;
let context: BrowserContext;
let page: Page;
let worldId = 0;
const recorder = new Recorder();
const marks: Record<string, number> = {};
let loaded: Gpu | null = null;

function gpuOf(p: Page): Promise<Gpu | null> {
  return p.evaluate(() => window.__world?.gpu ?? null);
}

function agentRows(p: Page) {
  return p.locator('li[data-role="agent"]');
}

async function send(p: Page, text: string, now = false): Promise<void> {
  const box = p.locator("[data-composer] textarea");
  await box.fill(text);
  await p.locator(now ? '[data-action="send-now"]' : '[data-action="send"]').click();
}

// A message that reaches a hidden screen with no gesture on it: a real hidden or minimized window takes no pointer or
// key events, and the screen rightly counts a pointer or key on it as the window coming to the front
// (live/visibility.ts), so a clicked send would show the world again.
async function sendUnseen(p: Page, text: string): Promise<void> {
  await p.locator("[data-composer] textarea").fill(text);
  await p.locator('[data-action="send"]').evaluate((b: HTMLButtonElement) => b.click());
}

async function answered(p: Page, text: string): Promise<void> {
  await expect(agentRows(p).filter({ hasText: text }).last()).toHaveAttribute("data-status", "done");
}

async function held(job: string): Promise<Log[]> {
  return (await control.logs()).filter((l) => l.event === "held" && l.job === job);
}

async function chatJob(after: number): Promise<{ id: string; status: string; ended_at: number | null }> {
  let rows: { id: string; status: string; ended_at: number | null }[] = [];
  await expect
    .poll(async () => {
      rows = await control.sql(`SELECT id, status, ended_at FROM jobs WHERE kind = 'chat' AND started_at >= ${after} ORDER BY started_at`);
      return rows.length;
    })
    .toBeGreaterThan(0);
  return rows[0];
}

// A software rasterizer (SwiftShader, World CI's GL) draws about a frame a second, too few to show a short move such as
// a shrug; there the 3D checks read the moves the screen placed on the actor's timeline (`placed`), and on hardware GL
// the moves it drew.
let software = false;

// The drink move or the named drink's own move (`drink.water`). The scenario names water: without a beverage the World
// picks one at random (body/life.rs random_variant), and the status line names it ("Portakallı gazoz içiyor").
const drinking = (move: string | null | undefined): boolean => move === "drink" || !!move?.startsWith("drink.");

async function openScreen(): Promise<Page> {
  const p = await context.newPage();
  await p.goto(`${world.world}/?probe=1&quality=low`);
  software = await softwareGl(p);
  recorder.start(p);
  return p;
}

test.beforeAll(async ({ browser }) => {
  world = info();
  control = new Control(world.control);
  context = await browser.newContext();
  await context.addInitScript(NOTIFY_SHIM);
});

test.afterAll(async () => {
  recorder.stop();
  await context?.close();
});

test("logs in with a BlackShard key and opens the world", async () => {
  page = await openScreen();
  await expect(page.locator("form[data-login]")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator("[data-login-connection], #login-connection option")).toHaveText(["E2E"]);
  await page.locator("#login-key").fill(world.key);
  await page.locator("form[data-login] button[type=submit]").click();
  await expect(page.locator("[data-composer] textarea")).toBeVisible();
  await expect(page.locator("[data-panel-header] [data-status]")).toContainText("E2E");
  await expect.poll(async () => (await feed(page)).some((e) => e.event.type === "snapshot")).toBe(true);
  const snapshot = of(await feed(page), "snapshot")[0].event;
  expect(snapshot.world.open).toBe(true);
  expect(snapshot.connection.hooks).toBe("linked");
  worldId = snapshot.world.world_id;
  // From the start, so its life never takes it out before the home-item steps (atHome).
  await control.indoors(worldId);
  const now = await control.world(worldId);
  expect(now.open).toBe(true);
  expect(now.screens).toBe(1);
  expect(now.visible).toBe(1);
  const keys = await control.sql<{ n: number }>(`SELECT count(*) AS n FROM world_keys WHERE world_id = ${worldId}`);
  expect(keys[0].n).toBe(1);
});

test("the screen links and draws every shader program while it loads, before anything plays", async () => {
  await expect.poll(async () => (await gpuOf(page))?.primed ?? false, { timeout: software ? 360_000 : 180_000 }).toBe(true);
  loaded = await gpuOf(page);
  expect(loaded!.programs).toBeGreaterThan(0);
  expect(loaded!.cold).toBe(0);
});

// The home-item steps (the obsidian table, the orb cabinet and the hacker station) need the engram in the house:
// outside, every station tool is used on the tablet where it stands. Its life may have taken it out by then, so it is
// kept at home from here (an outing under way ends at its next pick, which walks it home).
async function atHome(): Promise<void> {
  await control.indoors(worldId);
  await expect.poll(async () => (await control.world(worldId)).outside, { timeout: 300_000 }).toBe(false);
}

test("the obsidian table raises the room silhouettes in the live view, even for a room the server reports empty", async () => {
  await atHome();
  const since = await lastSeq(page);
  await control.turn({ answer: "Oda hazır.", tools: [{ name: "engram_room_open", input: { query: "oda" }, result: "{}" }], holds: [{ tool: 0, gate: "room-open" }] });
  await send(page, "Bir oda aç");
  await expect.poll(async () => of(await feed(page), "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "engram_room_open" && a.event.item?.startsWith("obsidian_table")), { timeout: 90_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__world?.actors?.agent?.phase === "loop" && window.__world?.actors?.agent?.move === "engram_room_open"), { timeout: 90_000 }).toBe(true);
  // The silhouettes are counted on a drawn frame, and a software GL draws one every few seconds (none fell in the
  // three seconds this watched on a 4-CPU Linux container), so there it watches longer for the same count.
  await expect
    .poll(() => page.evaluate(() => window.__world?.fx?.["fx.figure"] ?? 0), { message: "visible room silhouettes on the table", intervals: [100], timeout: software ? 90_000 : 3_000 })
    .toBeGreaterThanOrEqual(3);
  await control.release("room-open");
  await answered(page, "Oda hazır.");
});

test("a chat with two tools on different items: one approved after arrival, one denied, plus a world-denied write", async () => {
  await atHome();
  marks.chat = Date.now();
  const since = await lastSeq(page);
  await control.turn({
    answer: "Hafızada buldum, işte çizim.",
    image: "çizim",
    tools: [
      { name: "SearchIndexTool", input: { query: "deniz" }, result: '{"hits":3}' },
      { name: "web_search", input: { query: "istasyon" }, result: '{"results":[]}' },
      { name: "reach_out", input: { message: "selam" } },
    ],
    approvals: [
      { tool: 0, state: "allowed", gate: "allow-search" },
      { tool: 1, state: "denied", gate: "deny-web" },
    ],
  });
  await page.locator("[data-picker]").setInputFiles({ name: "not.txt", mimeType: "text/plain", buffer: Buffer.from("istasyon notu") });
  await expect(page.locator("[data-composer] [data-chip-name]")).toHaveText("not.txt");
  await expect(page.locator('[data-action="send"]')).toBeEnabled();
  await send(page, "Hafızada Deniz'i ara");
  const person = page.locator('li[data-role="person"]').filter({ hasText: "Hafızada Deniz'i ara" });
  await expect(person).toBeVisible();
  await expect(person.locator("[data-sent]")).toContainText("not.txt");

  await expect(page.locator("[data-approval] [data-approval-title]")).toContainText("şu aracı kullanmak istiyor: Hafızada arama");
  await expect(page.locator("[data-approval] [data-approval-detail]")).toHaveText("deniz");
  await expect(page.locator("[data-status-card] [data-doing]")).toHaveText("1 işlem iznini bekliyor");
  let all = await feed(page);
  const orb = stands("orb_cabinet");
  const walk = of(all, "actor_move", since).find((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], orb));
  expect(walk, "the agent walks to an orb cabinet copy").toBeTruthy();
  const arrived = walk!.event.start + walk!.event.duration_ms;
  const waiting = of(all, "approval", since).find((a) => a.event.tool === "SearchIndexTool" && a.event.state === "waiting");
  expect(waiting!.server_time).toBeGreaterThanOrEqual(arrived - 50);
  const locked = of(all, "item_state", since).find((s) => s.event.kind === "orb_cabinet" && s.event.copies.some((c) => c.lock && c.owner === "agent"));
  expect(locked, "the orb cabinet copy lights its lock").toBeTruthy();
  expect(locked!.event.copies.find((c) => c.lock)!.lit).toBe(true);
  const hooked = await control.calls();
  const searchCall = hooked.calls.find((c) => c.tool === "hook_tool_start" && c.payload.tool?.name === "SearchIndexTool")!.payload.tool!.call_id;
  const search = hooked.answers.find((a) => a.call_id === searchCall);
  expect(search?.answer.decision).toBe("run");
  expect(search!.at).toBeGreaterThanOrEqual(arrived - 50);
  expect(of(all, "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "SearchIndexTool" && a.event.item?.startsWith("orb_cabinet"))).toBe(true);
  expect(of(all, "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "approval")).toBe(true);

  await control.release("allow-search");
  await expect(page.locator("[data-approval] [data-approval-title]")).toContainText("bir web adresine erişmek istiyor");
  await expect(page.locator("[data-approval] [data-approval-detail]")).toHaveText("istasyon");
  all = await feed(page);
  const station = stands("hacker_station");
  expect(of(all, "actor_move", since).some((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], station))).toBe(true);
  expect(of(all, "item_state", since).some((s) => s.event.kind === "hacker_station" && s.event.copies.some((c) => c.lock))).toBe(true);
  expect(of(all, "item_state", since).some((s) => s.event.kind === "orb_cabinet" && s.event.copies.every((c) => !c.lock))).toBe(true);

  await control.release("deny-web");
  await answered(page, "Hafızada buldum, işte çizim.");
  await expect(page.locator("[data-approval]")).toHaveCount(0);
  const answer = agentRows(page).filter({ hasText: "Hafızada buldum" }).last();
  const image = answer.locator('img[data-file="image"]');
  await expect(image).toBeVisible();
  expect(await image.getAttribute("src")).toMatch(/^\/api\/files\//);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);

  all = await feed(page);
  expect(of(all, "approval", since).map((a) => `${a.event.tool}:${a.event.state}`)).toEqual(["SearchIndexTool:waiting", "SearchIndexTool:allowed", "web_search:waiting", "web_search:denied"]);
  expect(of(all, "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "denied")).toBe(true);
  expect(of(all, "item_state", since).filter((s) => s.event.kind === "hacker_station").pop()!.event.copies.every((c) => !c.lock)).toBe(true);

  const job = await chatJob(marks.chat);
  expect(job.status).toBe("done");
  const rows = await control.sql<{ name: string; status: string; item: string | null }>(`SELECT name, status, item FROM activity_log WHERE job_id = '${job.id}' ORDER BY id`);
  // The person's deny leaves a "declined" row, a World rule's deny a "denied" one (activity.rs STATUSES).
  expect(rows.map((r) => `${r.name}:${r.status}`)).toEqual(["SearchIndexTool:done", "web_search:declined", "reach_out:denied"]);
  expect(rows[0].item).toMatch(/^orb_cabinet/);
  expect(rows[1].item).toMatch(/^hacker_station/);
  const decisions = (await control.calls()).calls.filter((c) => c.tool === "hook_tool_start" && c.payload.job.id && c.payload.tool);
  const reach = decisions.find((c) => c.payload.tool!.name === "reach_out");
  expect(reach?.answer.decision).toBe("deny");
  expect(reach?.answer.reason).toBeTruthy();
  const holds = await held(job.id);
  expect(holds.find((h) => h.tool === "SearchIndexTool")!.ms!).toBeGreaterThan(200);
  const messages = await control.sql<{ role: string; status: string }>(`SELECT role, status FROM messages WHERE job_id = '${job.id}' OR id IN (SELECT message_id FROM attachments WHERE name = 'not.txt')`);
  expect(messages.map((m) => `${m.role}:${m.status}`).sort()).toEqual(["agent:done", "person:done"]);
  const sent = (await control.calls()).chats.filter((c) => c.body.metadata?.world_kind === "chat");
  expect(JSON.stringify(sent[sent.length - 1].body)).toContain("not.txt");
  marks.chatEnd = Date.now();
  marks.chatSeq = since;
  marks.chatLast = await lastSeq(page);
});

test("the agent turns to the camera and talks while the answer is written, even right after a shrug", async () => {
  const all = (await feed(page)).filter((e) => e.seq > marks.chatSeq && e.seq <= marks.chatLast);
  expect(of(all, "animation_start").some((a) => a.event.actor === "agent" && a.event.animation === "talk")).toBe(true);
});

test("the 3D agent walks to the orb cabinet copy, then to the hacker station, playing the tool animations", async () => {
  const seen = software ? await placed(page, "agent", marks.chat, marks.chatEnd) : recorder.between(marks.chat, marks.chatEnd).flatMap((s) => played(s, "agent"));
  const at = (kind: string) => seen.findIndex((a) => near(a, stands(kind), 0.3));
  expect(at("orb_cabinet")).toBeGreaterThanOrEqual(0);
  expect(at("hacker_station")).toBeGreaterThan(at("orb_cabinet"));
  const anims = seen.map((a) => a.animation);
  expect(anims).toContain("walk");
  expect(anims).toContain("SearchIndexTool");
  if (software) {
    // The shrug lasts a fraction of a second, and the approval wait is short when the answer comes at once. A software
    // GL's main thread can take a move in only after it has ended (seen with the approval wait on a loaded 4-CPU Linux
    // container), and the catch-up rule (#601) never places a move that began and ended unseen; there the check is that
    // it was told.
    const told = of((await feed(page)).filter((e) => e.seq > marks.chatSeq && e.seq <= marks.chatLast), "animation_start").filter((a) => a.event.actor === "agent");
    for (const move of ["approval", "denied"]) expect(anims.includes(move) || told.some((a) => a.event.animation === move), move).toBe(true);
  } else {
    expect(anims).toContain("approval");
    expect(anims).toContain("denied");
  }
  expect(anims).toContain("talk");
});

test("the 3D item copies light up, show the lock while approval waits, and go dark after", async () => {
  const samples = recorder.between(marks.chat, marks.chatEnd);
  const orb = copies("orb_cabinet");
  // A software GL draws a frame every few seconds and the check reads the page less often still, so a frame that showed
  // a lock could be replaced before it was read (seen on CI); there the states every frame showed are read instead.
  const states = async (id: string) => (software ? await itemsShown(page, id, marks.chat, marks.chatEnd) : samples.flatMap((s) => shown(s, id)));
  const lit = await Promise.all(orb.map(states));
  const station = await Promise.all(copies("hacker_station").map(states));
  expect(lit.some((list) => list.some((x) => x.lit && x.lock))).toBe(true);
  expect(station.some((list) => list.some((x) => x.lock))).toBe(true);
  const last = samples[samples.length - 1].scene!;
  expect(orb.every((id) => !last.items[id]?.lock)).toBe(true);
});

test("the agent's answer shows BlackShard's tool trace with each tool's outcome, and the attachment as a file card", async () => {
  const answer = agentRows(page).filter({ hasText: "Hafızada buldum" }).last();
  const trace = answer.locator("[data-tool-trace]");
  await expect(trace).toContainText("3 adım");
  // BlackShard's trace (55c2a1632) opens from its header; the person's deny is "declined", World's rule "denied".
  await trace.locator("button[aria-expanded]").first().click();
  await expect(trace.locator('[data-tool="SearchIndexTool"]')).toHaveAttribute("data-tool-status", "done");
  await expect(trace.locator('[data-tool="web_search"]')).toHaveAttribute("data-tool-status", "declined");
  await expect(trace.locator('[data-tool="reach_out"]')).toHaveAttribute("data-tool-status", "denied");
  await expect(trace).not.toContainText("SearchIndexTool");
  // The sent file is BlackShard's file card (40dff1c43): its download button saves the attachment's own address.
  const sent = page.locator('li[data-role="person"]').filter({ hasText: "Hafızada Deniz'i ara" }).locator("[data-sent]");
  const [download] = await Promise.all([page.waitForEvent("download"), sent.getByRole("button", { name: /not\.txt/ }).click()]);
  expect(new URL(download.url()).pathname).toMatch(/^\/api\/attachments\/\d+$/);
  expect(download.suggestedFilename()).toBe("not.txt");
  const file = await page.request.get(download.url());
  expect(file.ok()).toBe(true);
  expect(await file.text()).toBe("istasyon notu");
});

test("a life activity through live: the agent drinks and thirst fills", async () => {
  marks.life = Date.now();
  const since = await lastSeq(page);
  const before = (await control.world(worldId)).needs[1];
  expect(before).toBeLessThan(100);
  await control.turn({ answer: "Su içmeye gidiyorum.", tools: [{ name: "chat_history", input: { view: "conversations" } }, { name: "live", input: { activities: [{ type: "drink", beverage: "water" }] } }] });
  await send(page, "Biraz su iç");
  await answered(page, "Su içmeye gidiyorum.");
  const history = (await control.calls()).world_tools.filter((w) => w.tool === "chat_history").pop()!;
  expect(history.result.total).toBe(1);
  const live = (await control.calls()).world_tools.filter((w) => w.tool === "live").pop()!;
  const first = (live.result.activities as { affects: string; type?: string }[])[0];
  expect(first.affects).toBe("thirst");
  expect(live.result.needs).toBeTruthy();
  await expect(page.locator("[data-status-card] [data-doing]")).toHaveText("Su içiyor", { timeout: 60_000 });
  await expect
    .poll(async () => (await control.sql<{ status: string }>(`SELECT status FROM life_activities WHERE type = 'drink' AND world_id = ${worldId}`)).map((r) => r.status), { timeout: 60_000 })
    .toEqual(["done"]);
  expect((await control.world(worldId)).needs[1]).toBeGreaterThan(99.5);
  const drinkStates = async () => of(await feed(page), "activity_state", since).filter((a) => a.event.activity === "drink").map((a) => a.event.status);
  await expect.poll(async () => (await drinkStates()).pop()).toBe("done");
  expect(await drinkStates()).toContain("running");
  const all = await feed(page);
  expect(of(all, "animation_start", since).some((a) => a.event.actor === "agent" && drinking(a.event.animation) && a.event.item?.startsWith("synthesizer_food"))).toBe(true);
  expect(of(all, "needs", since).length).toBeGreaterThan(0);
  const logged = await control.sql<{ kind: string; status: string }>(`SELECT kind, status FROM activity_log WHERE world_id = ${worldId} AND name = 'drink'`);
  expect(logged).toEqual([{ kind: "life", status: "done" }]);
  await page.locator('[data-action="activity"]').click();
  // The record names where it happened ("Mutfakta su içti", the place register).
  await expect(page.locator("[data-activity] [data-record]").filter({ hasText: /su içti/i }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-activity]")).toHaveCount(0);
  marks.lifeEnd = Date.now();
  marks.lifeSeq = since;
  marks.lifeLast = await lastSeq(page);
});

test("the activity window clips no text at 1040 and 1440: narrow shows one pane with a way back", async () => {
  const before = page.viewportSize()!;
  await page.locator('[data-action="activity"]').click();
  const win = page.locator("[data-activity]");
  await expect(win.locator("[data-record]").first()).toBeVisible();
  for (const [width, height, one] of [[1040, 800, "list"], [1440, 900, "both"]] as const) {
    await page.setViewportSize({ width, height });
    await expect(win.locator("[data-master-detail]")).toHaveAttribute("data-master-detail", one);
    expect(await clipped(page, "[data-activity]"), `${width} list`).toEqual([]);
    await win.locator("[data-record]").first().click();
    await expect(win.locator("[data-detail]")).toBeVisible();
    expect(await clipped(page, "[data-activity]"), `${width} record`).toEqual([]);
    expect((await win.locator("[data-master-detail-pane]").boundingBox())!.width).toBeGreaterThanOrEqual(DETAIL_MIN);
    if (one === "list") {
      await win.locator("[data-master-back]").click();
      await expect(win.locator("[data-master-detail]")).toHaveAttribute("data-master-detail", "list");
    }
    await win.getByRole("searchbox").fill("eşleşmeyecek-bir-arama");
    await expect(win.locator("[data-list-empty]")).toBeVisible();
    expect(await clipped(page, "[data-activity]"), `${width} no match`).toEqual([]);
    await win.getByRole("searchbox").fill("");
    await expect(win.locator("[data-record]").first()).toBeVisible();
  }
  await page.setViewportSize(before);
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
});

test("chat_history from a world chat plays the phone's reach_out_list move in place", async () => {
  const all = (await feed(page)).filter((e) => e.seq > marks.lifeSeq && e.seq <= marks.lifeLast);
  expect(of(all, "animation_start").some((a) => a.event.actor === "agent" && a.event.animation === "reach_out_list" && a.event.item === null)).toBe(true);
});

test("the server setup API refuses a browser that has no admin token", async () => {
  const setup = await page.request.get(`${world.world}/api/setup`);
  expect([401, 403]).toContain(setup.status());
});

test("the 3D agent walks to the food synthesizer and plays the drink loop", async () => {
  const seen = software ? await placed(page, "agent", marks.life, marks.lifeEnd) : recorder.between(marks.life, marks.lifeEnd).flatMap((s) => (s.scene?.actors.agent ? [s.scene.actors.agent] : []));
  expect(seen.some((a) => near(a, stands("synthesizer_food"), 0.3) && drinking(a.animation))).toBe(true);
});

test("a robot started with agent_run leaves its dock, works, returns and reports back", async () => {
  marks.robot = Date.now();
  const since = await lastSeq(page);
  await control.turn({
    answer: "Robotu yolladım.",
    run: { run_id: "run-e2e", robots: [{ title: "Kaynak robotu", tools: [{ name: "web_search", input: { query: "kaynak" }, result: "{}" }], report: "Üç kaynak buldum.", hold: "robot-home" }] },
  });
  await control.turn({ answer: "Robot raporu geldi: üç kaynak." });
  await send(page, "Bir robot yolla");
  await answered(page, "Robotu yolladım.");
  let all = await feed(page);
  const robotStation = stands("robot_station");
  expect(of(all, "actor_move", since).some((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], robotStation))).toBe(true);
  expect(of(all, "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "agent_run")).toBe(true);
  await expect.poll(async () => of(await feed(page), "robot_state", since).some((r) => r.event.light === "on_duty")).toBe(true);
  all = await feed(page);
  const out = of(all, "robot_state", since).find((r) => r.event.light === "on_duty")!;
  const dock = out.event.dock;
  expect(out.event.moves.map((m) => m.kind)).toContain("exit");
  const robot = out.event.moves.find((m) => m.kind === "exit")!.actor!;
  expect(robot).toBeTruthy();
  await expect.poll(async () => of(await feed(page), "animation_start", since).some((a) => a.event.actor === robot && a.event.animation === "web_search")).toBe(true);
  const helper = await control.sql<{ id: string; status: string; title: string }>(`SELECT id, status, title FROM jobs WHERE kind = 'helper' AND world_id = ${worldId}`);
  expect(helper).toEqual([{ id: helper[0].id, status: "running", title: "Kaynak robotu" }]);
  await expect(page.locator("[data-status-card]")).toContainText(/1 robot çalışıyor|1 robottan rapor bekliyor/);

  await control.release("robot-home");
  await expect.poll(async () => of(await feed(page), "robot_state", since).some((r) => r.event.dock === dock && r.event.light === "docked" && r.event.moves.some((m) => m.kind === "settle"))).toBe(true);
  all = await feed(page);
  expect(of(all, "capsule", since).some((c) => c.event.color === "green" && c.event.from === robot && c.event.to === "agent")).toBe(true);
  await answered(page, "Robot raporu geldi: üç kaynak.");
  await expect(page.locator("[data-status-card] [data-robots-chip]")).toHaveCount(0);
  await expect(page.locator("[data-robots]")).toBeVisible();
  const report = await control.sql<{ delivered_at: number | null; read_at: number | null }>(`SELECT delivered_at, read_at FROM robot_reports WHERE run_id = 'run-e2e'`);
  expect(report).toHaveLength(1);
  expect(report[0].delivered_at).not.toBeNull();
  expect((await control.sql<{ status: string }>(`SELECT status FROM jobs WHERE kind = 'helper' AND world_id = ${worldId}`))[0].status).toBe("done");
  const asked = (await control.calls()).chats.filter((c) => c.body.metadata?.world_kind === "robot_report");
  expect(asked).toHaveLength(1);
  marks.robotEnd = Date.now();
  marks.dock = Number(dock.replace(/\D/g, "")) || 0;
});

test("the 3D robot leaves its dock through the wide door and returns to the same dock, capsules fly", async () => {
  const samples = recorder.between(marks.robot, marks.robotEnd);
  const robots = new Set(samples.flatMap((s) => Object.keys(s.scene?.actors ?? {}).filter((a) => a !== "agent")));
  expect(robots.size).toBe(1);
  const [robot] = [...robots];
  const docked = samples.filter((s) => Object.values(s.scene?.docks ?? {}).some((d) => d.robots.includes(robot)));
  expect(docked.length).toBeGreaterThan(0);
  expect(samples.some((s) => s.scene?.docks && Object.values(s.scene.docks).some((d) => d.light === "on_duty"))).toBe(true);
  const report = (c: { color: string; from: string; to: string }) => c.color === "green" && c.from === robot && c.to === "agent";
  if (software) {
    // A software GL can take the report's short capsule flight in only after it has landed, between two frames; there
    // the check is that the screen was told it.
    expect(samples.some((s) => s.scene?.capsules.some(report)) || of(await feed(page), "capsule").some((c) => report(c.event))).toBe(true);
  } else {
    expect(samples.some((s) => s.scene?.capsules.some(report))).toBe(true);
  }
  // The robot ends docked: the window stays open until the scene has drawn it there (a slow GL draws the dock after the
  // job's end is told).
  await expect.poll(() => Object.values(recorder.between(marks.robot).at(-1)?.scene?.docks ?? {}).some((d) => d.robots.includes(robot) && d.light === "docked")).toBe(true);
});

test("watching tv through live: the agent takes the remote, the screen plays the chosen channel and links no new shader program", async () => {
  const since = await lastSeq(page);
  await control.turn({ answer: "Televizyon açıyorum.", tools: [{ name: "live", input: { activities: [{ type: "tv", channel: "belgesel" }] } }] });
  await send(page, "Biraz televizyon izle");
  await answered(page, "Televizyon açıyorum.");
  const live = (await control.calls()).world_tools.filter((w) => w.tool === "live").pop()!;
  expect((live.result.activities as { affects: string }[])[0].affects).toBe("none");
  await expect.poll(async () => of(await feed(page), "animation_start", since).find((a) => a.event.actor === "agent" && a.event.animation === "tv")?.event.tv?.channel, { timeout: 90_000 }).toBe("belgesel");
  await expect.poll(() => page.evaluate(() => (window.__world?.tv?.on ?? false) && (window.__world?.tv?.paints ?? 0) > 0), { timeout: 90_000 }).toBe(true);
  expect(await page.evaluate(() => window.__world?.tv?.channel)).toBe("belgesel");
  const now = await gpuOf(page);
  expect({ programs: now!.programs, cold: now!.cold }).toEqual({ programs: loaded!.programs, cold: 0 });
  await expect
    .poll(async () => (await control.sql<{ status: string }>(`SELECT status FROM life_activities WHERE type = 'tv' AND world_id = ${worldId}`)).map((r) => r.status), { timeout: 240_000 })
    .toEqual(["done"]);
  await expect.poll(() => page.evaluate(() => window.__world?.tv?.on ?? true), { timeout: 30_000 }).toBe(false);
});

test("no shader program is compiled or first drawn after load while the agent works, drinks and phones and the robots fly", async () => {
  const now = await gpuOf(page);
  expect(now!.primed).toBe(true);
  expect({ programs: now!.programs, cold: now!.cold }).toEqual({ programs: loaded!.programs, cold: 0 });
});

test("stop keeps the text so far as a partial answer", async () => {
  marks.stop = Date.now();
  await control.turn({ answer: "Birinci yarım. İkinci yarım.", pause: "stop-pause" });
  await send(page, "Uzun anlat");
  const row = agentRows(page).filter({ hasText: "Birinci" }).last();
  await expect(row).toHaveAttribute("data-status", "streaming");
  await page.locator('[data-action="stop"]').click();
  await expect(row).toHaveAttribute("data-status", "partial");
  await expect(row).not.toContainText("İkinci");
  const job = await chatJob(marks.stop);
  await expect.poll(async () => (await control.sql<{ status: string }>(`SELECT status FROM jobs WHERE id = '${job.id}'`))[0].status).not.toBe("running");
  const stored = await control.sql<{ status: string; text: string }>(`SELECT status, text FROM messages WHERE job_id = '${job.id}' AND role = 'agent'`);
  expect(stored[0].status).toBe("partial");
  expect(stored[0].text).toContain("Birinci");
  await expect(page.locator('[data-action="stop"]')).toHaveCount(0);
});

test("send-now while walking closes the old job within 5 s and the old tool never runs", async () => {
  const slow = await page.request.patch(`${world.world}/api/settings`, { data: { walk_speed: 0.5 } });
  expect(slow.ok()).toBe(true);
  marks.now = Date.now();
  const since = await lastSeq(page);
  await control.turn({ answer: "eski cevap", tools: [{ name: "dna_overview", input: {} }] });
  await control.turn({ answer: "Yeni mesaja hemen cevap." });
  await send(page, "DNA'ma bak");
  const dna = stands("dna_helix");
  await expect
    .poll(async () => of(await feed(page), "actor_move", since).some((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], dna)))
    .toBe(true);
  const move = of(await feed(page), "actor_move", since).find((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], dna))!;
  expect(move.event.start + move.event.duration_ms).toBeGreaterThan(Date.now() + 1000);
  const old = await chatJob(marks.now);
  await send(page, "Vazgeç, şunu yap", true);
  await answered(page, "Yeni mesaja hemen cevap.");
  const closed = await control.sql<{ status: string; ended_at: number }>(`SELECT status, ended_at FROM jobs WHERE id = '${old.id}'`);
  expect(closed[0].status).not.toBe("running");
  const asked = (await control.sql<{ created_at: number; text: string }>(`SELECT created_at, text FROM messages WHERE role = 'person' ORDER BY id`)).filter((m) => m.text === "Vazgeç, şunu yap");
  expect(closed[0].ended_at - asked[0].created_at).toBeLessThan(5000);
  const tool = await control.sql<{ status: string }>(`SELECT status FROM activity_log WHERE job_id = '${old.id}' AND name = 'dna_overview'`);
  expect(tool[0].status).not.toBe("done");
  const calls = await control.calls();
  const start = calls.calls.find((c) => c.tool === "hook_tool_start" && c.payload.job.id && c.payload.tool?.name === "dna_overview")!;
  expect(start.answer.decision).toBe("deny");
  expect(calls.calls.some((c) => c.tool === "hook_tool_end" && c.payload.tool?.name === "dna_overview")).toBe(false);
  expect(calls.gone.length).toBeGreaterThanOrEqual(2);
  const back = await page.request.patch(`${world.world}/api/settings`, { data: { walk_speed: 2 } });
  expect(back.ok()).toBe(true);
});

test("a hidden screen holds no tool: the agent is placed at the items and an approval raises a system notification", async () => {
  marks.hidden = Date.now();
  await setHidden(page, true);
  await expect.poll(async () => (await control.world(worldId)).visible).toBe(0);
  expect((await control.world(worldId)).screens).toBe(1);
  const since = await lastSeq(page);
  const names = ["SearchIndexTool", "draw", "compose", "web_search", "doc_read", "task_list", "find_people", "dna_traits", "image_view", "listen_audio"];
  await control.turn({
    answer: "Hepsini gizlice yaptım.",
    tools: names.map((name) => ({ name, input: {} })),
    approvals: [{ tool: names.length - 1, state: "allowed", gate: "hidden-approval" }],
  });
  await sendUnseen(page, "Arka planda çalış");
  await expect.poll(async () => page.evaluate(() => ((window as unknown as { __notes: { body: string }[] }).__notes ?? []).map((n) => n.body).join("|"))).toContain("Ses dinleme");
  expect((await control.world(worldId)).visible, "the world stays hidden while the job runs").toBe(0);
  await control.release("hidden-approval");
  await answered(page, "Hepsini gizlice yaptım.");
  const job = await chatJob(marks.hidden);
  const holds = await held(job.id);
  expect(holds).toHaveLength(names.length);
  expect(holds.reduce((a, h) => a + (h.ms ?? 0), 0)).toBeLessThan(1000);
  const all = await feed(page);
  const walked = of(all, "actor_move", since).filter((m) => m.event.actor === "agent" && !m.event.teleport && m.event.duration_ms > 0);
  expect(walked).toHaveLength(0);
  expect(of(all, "actor_teleport", since).filter((t) => t.event.actor === "agent").length + of(all, "actor_move", since).filter((m) => m.event.teleport).length).toBeGreaterThan(0);
  await setHidden(page, false);
  await expect.poll(async () => (await control.world(worldId)).visible).toBe(1);
});

test("BlackShard going silent closes the world on the open screen and the agent walks into cryo", async () => {
  marks.drop = Date.now();
  const since = await lastSeq(page);
  await control.silence(true);
  await expect.poll(async () => of(await feed(page), "world_state", since).some((w) => !w.event.open && w.event.reason !== null), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("[data-warning]")).toBeVisible();
  const cryo = stands("cryo_pod");
  await expect.poll(async () => { const all = await feed(page); return of(all, "actor_move", since).some((m) => m.event.actor === "agent" && near(m.event.path[m.event.path.length - 1], cryo, 0.6)) || of(all, "actor_teleport", since).some((t) => near(t.event.at, cryo, 0.6)); }).toBe(true);
  await expect.poll(async () => of(await feed(page), "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "cryo_in")).toBe(true);
  expect((await control.world(worldId)).open).toBe(false);
  const freeze = of(await feed(page), "animation_start", since).find((a) => a.event.actor === "agent" && a.event.animation === "cryo_in")!;
  await expect.poll(async () => near((await control.world(worldId)).agent, cryo, 0.6), { timeout: 60_000 }).toBe(true);
  await expect.poll(() => Date.now(), { timeout: 60_000 }).toBeGreaterThan(freeze.event.start + freeze.event.first_cycle_ms);
  await control.silence(false);
  await expect.poll(async () => of(await feed(page), "world_state", since).some((w) => w.event.open), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("[data-warning]")).toHaveCount(0);
  await expect.poll(async () => of(await feed(page), "animation_start", since).some((a) => a.event.actor === "agent" && a.event.animation === "cryo_out")).toBe(true);
  marks.dropEnd = Date.now();
});

test("the 3D scene shows the closed world and the agent in the cryo pod while BlackShard is away", async () => {
  const samples = recorder.between(marks.drop, marks.dropEnd);
  expect(samples.some((s) => s.scene?.closed === true && played(s, "agent").some((a) => near(a, stands("cryo_pod"), 0.6) && a.animation === "cryo_in"))).toBe(true);
  // The world opens again once BlackShard is back: read once the scene has drawn it open (a slow GL draws it after the
  // reopening is told), as #311 proposed.
  await expect.poll(() => recorder.between(marks.drop).at(-1)?.scene?.closed).toBe(false);
});

test("closing every screen closes the world into cryo with needs frozen, and reopening wakes it", async () => {
  const before = await control.world(worldId);
  expect(before.open).toBe(true);
  recorder.stop();
  await page.close();
  await expect.poll(async () => (await control.world(worldId)).screens).toBe(0);
  await expect.poll(async () => (await control.world(worldId)).open, { timeout: 15_000 }).toBe(false);
  const closed = await control.world(worldId);
  expect(closed.needs_open).toBe(false);
  expect(near(closed.agent, stands("cryo_pod"), 0.6)).toBe(true);
  expect(await control.sql(`SELECT id FROM jobs WHERE world_id = ${worldId} AND status = 'running' AND kind != 'helper'`)).toEqual([]);
  await new Promise((r) => setTimeout(r, 3000));
  const later = await control.world(worldId);
  expect(later.needs).toEqual(closed.needs);
  const stored = await control.sql<{ need: string; value: number }>(`SELECT need, value FROM needs WHERE world_id = ${worldId} ORDER BY need`);
  expect(stored).toHaveLength(7);

  marks.reopen = Date.now();
  // The needs run again from the moment the world wakes, and a screen on a software GL can take minutes to show its
  // composer, so they are read as the world opens: polled from before the screen loads (a CI runner read them a
  // minute after the wake, 0.23 on).
  const woke = (async () => {
    for (const end = Date.now() + 240_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
      const now = await control.world(worldId);
      if (now.open) return now;
    }
    throw new Error("the world did not open again within four minutes");
  })();
  woke.catch(() => {});
  page = await openScreen();
  await expect(page.locator("[data-composer] textarea")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator("form[data-login]")).toHaveCount(0);
  await expect.poll(async () => of(await feed(page), "snapshot").length).toBeGreaterThan(0);
  await expect.poll(async () => (await control.world(worldId)).open).toBe(true);
  const reopened = await woke;
  reopened.needs.forEach((v, i) => expect(Math.abs(v - closed.needs[i])).toBeLessThan(0.2));
  const all = await feed(page);
  const snap = of(all, "snapshot")[0].event;
  const agent = snap.actors.find((a) => a.actor === "agent")!;
  expect(near(agent.at, stands("cryo_pod"), 0.6)).toBe(true);
  await expect.poll(async () => of(await feed(page), "animation_start").some((a) => a.event.actor === "agent" && a.event.animation === "cryo_out")).toBe(true);
  await expect(page.locator('li[data-role="agent"]').first()).toBeVisible();
  marks.reopenEnd = Date.now();
});

test("the reopened 3D world starts with the agent stepping out of the cryo pod", async () => {
  const samples = recorder.between(marks.reopen);
  const first = samples.find((s) => s.scene?.actors.agent);
  expect(near(first?.scene?.actors.agent, stands("cryo_pod"), 0.6)).toBe(true);
  const moves = software ? await placed(page, "agent", marks.reopen) : samples.flatMap((s) => played(s, "agent"));
  if (software) {
    // A software GL can take minutes to load the screen, and the step out of the pod can end before it does; the
    // catch-up rule (#601) never places a move that began and ended unseen, so there the check is that it was told.
    const told = of(await feed(page), "animation_start").some((a) => a.event.actor === "agent" && a.event.animation === "cryo_out");
    expect(moves.some((a) => a.animation === "cryo_out") || told).toBe(true);
  } else {
    expect(moves.some((a) => a.animation === "cryo_out")).toBe(true);
  }
  expect(samples.every((s) => s.scene?.closed === false)).toBe(true);
});
