import type { ChatMessage, ChatSession, InRoom, OfferView, RoomPersonInput, RoomView, TalkMessage, TalkPerson } from "@/lib/api";

export const NOT_ROOMS = Symbol("not rooms");

const params = new URLSearchParams(window.location.search);
const en = params.get("lang") === "en";
const L = (tr: string, english: string) => (en ? english : tr);

export const PARITY_TEXT = L(
  "**Sıra önemli:** Can haklı ama önce güvenilir bir test takımı lazım.\n\n- Önce Zeynep'in dediği test takımı\n- Sonra PGO için profil toplama\n- En son `-Rpass` raporlarıyla döngüler\n\n```sh\nclang -O2 -Rpass=loop-vectorize dongu.c\n```",
  "**Order matters:** Can is right, but first we need a reliable test suite.\n\n- First the test suite Zeynep describes\n- Then collecting profiles for PGO\n- Last, the loops with `-Rpass` reports\n\n```sh\nclang -O2 -Rpass=loop-vectorize loop.c\n```",
);
export const PARITY_USAGE = { inputTokens: 2140, outputTokens: 380, turns: 1, durationMs: 6400 };
export const PARITY_ATTACHMENTS = [
  { id: "f0".repeat(16), kind: "video" as const, name: "Deniz Kaya.mp4", chars: null, truncated: false, path: "http://localhost:1420/preview/none.mp4" },
  { id: "f1".repeat(16), kind: "audio" as const, name: "Deniz Kaya.wav", chars: null, truncated: false, path: "http://localhost:1420/preview/none.wav" },
  { id: "f2".repeat(16), kind: "image" as const, name: "Vektörleşme şeması.png", chars: null, truncated: false, path: "http://localhost:1420/about/engram.svg" },
  { id: "f3".repeat(16), kind: "document" as const, name: "Döngü notları.md", chars: 1800, truncated: false, path: "" },
];

const DENIZ = "00".repeat(16);
const CAN = "03".repeat(16);
const ELIF = "0e".repeat(16);
const KEREM = "09".repeat(16);
const SELIN = "0f".repeat(16);
const MERT = "0c".repeat(16);
const ME = "aa".repeat(16);

export const roomSession = "rm".repeat(16);
export const roomInSession = "ri".repeat(16);
export const roomAgentSession = "ra".repeat(16);
const ROOM = "r0".repeat(16);
const AGENT_ROOM = "rb".repeat(16);
const OFFER = "r9".repeat(16);

type Spec = { id: string; kind: string; name: string | null; price: number; workspace: boolean; prestige: { score: number; raters: number } | null; online: boolean };
const SPECTERS: Record<string, { name: string; specters: Spec[] }> = {
  [DENIZ]: { name: "Deniz Kaya", specters: [{ id: "expert", kind: "expert", name: null, price: 2, workspace: true, prestige: { score: 4.8, raters: 214 }, online: !params.has("away") }] },
  [CAN]: { name: "Can Öztürk", specters: [{ id: "expert", kind: "expert", name: null, price: params.get("refusal") === "price" ? 2 : 1.5, workspace: false, prestige: { score: 4.4, raters: 61 }, online: true }, { id: "bond", kind: "bond", name: null, price: 0, workspace: false, prestige: null, online: true }] },
  [ELIF]: { name: "Zeynep Çelik", specters: [{ id: "expert", kind: "expert", name: null, price: 3, workspace: true, prestige: { score: 4.9, raters: 38 }, online: false }] },
  [KEREM]: { name: "Kerem Polat", specters: [{ id: "bond", kind: "bond", name: null, price: 0, workspace: false, prestige: null, online: true }] },
};

const EXTRA: [string, string, string | null][] = [
  ["17".repeat(16), "Mert Aydın", L("Derleyici optimizasyonu danışmanı", "Compiler optimisation adviser")],
  ["28".repeat(16), "Ayşe Demir", null],
  ["39".repeat(16), "Emre Şahin", L("Gömülü sistemler ve gerçek zamanlı yazılım uzmanı", "Embedded and real-time software specialist")],
  ["4a".repeat(16), "Burak Yıldız", null],
  ["5b".repeat(16), "Ece Aksoy", L("Test otomasyonu", "Test automation")],
  ["61".repeat(16), "Tolga Erdem", null],
];
for (const [id, name, custom] of EXTRA) SPECTERS[id] = { name, specters: [{ id: custom ? "custom-a" : "expert", kind: custom ? "custom" : "expert", name: custom, price: 1, workspace: false, prestige: { score: 4.1, raters: 12 }, online: true }] };
const roomPeople = Math.min(9, Math.max(3, Number(params.get("roomPeople") ?? 3) || 3));
const extraIds = EXTRA.slice(0, roomPeople - 3).map(([id]) => id);

const micro = (credits: number) => Math.round(credits * 1_000_000);

function msg(id: string, sessionId: string, seq: number, role: "user" | "assistant", content: ChatMessage["content"], at: number): ChatMessage {
  return { id: id.repeat(16).slice(0, 32), sessionId, seq, role, content, status: "done", error: null, model: role === "assistant" && !content.origin ? "claude-haiku-5-5" : null, usage: null, audioFile: null, specter: null, createdAt: at, updatedAt: at };
}

function tracked(id: string, peer: string, session: string, chat: string, price: number, state: TalkMessage["state"], at: number, over: Partial<TalkMessage> = {}): TalkMessage {
  return { id: id.repeat(16).slice(0, 32), direction: "out", peer, conversation: `c${peer.slice(1, 2)}`.repeat(16), sessionId: session, chatMessage: chat.repeat(16).slice(0, 32), specters: ["expert"], priceMicro: micro(price), heldMicro: micro(price) + 1_000_001, chargedMicro: state === "answered" ? micro(price) + 2 : null, state, reason: null, createdAt: at, updatedAt: at, rating: null, ratingState: null, ratingBy: null, ratingUntil: at + 180 * 86_400_000, ...over };
}

type State = { view: RoomView; agent: RoomView; inRoom: InRoom; offers: OfferView[] };
let state: State | null = null;

export function seedRooms(sessions: ChatSession[], messages: Record<string, ChatMessage[]>, offers: OfferView[], people: TalkPerson[], now: number, offerOf: (over: Partial<OfferView> & { id: string; conversation: string; direction: "in" | "out"; peer: string; peerName: string; sessionId: string }) => OfferView) {
  for (const [peer, p] of Object.entries(SPECTERS)) if (!people.some((x) => x.peer === peer)) people.push({ peer, name: p.name, photo: null, saved: true, blocked: false, updatedAt: now - 3_600_000 });
  if (!people.some((x) => x.peer === SELIN)) people.push({ peer: SELIN, name: "Selin Arslan", photo: null, saved: false, blocked: false, updatedAt: now });
  const delivered = params.get("roomOffer") === "delivered";
  const refusal = params.get("refusal") ?? "blocked";
  const h = 3_600_000;
  const m = 60_000;
  const to3 = [DENIZ, CAN, ELIF];
  sessions.push({ id: roomSession, title: L("Oda · Deniz Kaya, Can Öztürk, Zeynep Çelik", "Room · Deniz Kaya, Can Öztürk, Zeynep Çelik"), createdAt: now - 4 * h, updatedAt: now - 5 * m, messageCount: 8, preview: L("Test altyapısı için teklifim ekte.", "My offer for the test setup is attached."), speaker: null, speakerSource: null, proactive: false, connection: false, unread: true, thread: null, peer: null, room: { id: ROOM, side: "out", people: [...to3, ...extraIds] } });
  const reply = (id: string, peer: string, seq: number, text: string, at: number, extra: Partial<ChatMessage["content"]> = {}) => msg(id, roomSession, seq, "assistant", { blocks: [{ type: "text", text }], origin: { kind: "collective_reply", peer, name: SPECTERS[peer].name, conversation: `c${peer.slice(1, 2)}`.repeat(16), message: extra.origin && "message" in extra.origin ? extra.origin.message : "", room: ROOM }, ...extra }, at);
  const flow: ChatMessage[] = [
    msg("q1", roomSession, 1, "user", { text: L("Küçük bir derleyici ekibi kuruyorum. İlk çeyrekte neye öncelik verirdiniz?", "I'm building a small compiler team. What would you prioritise in the first quarter?"), attachments: [], room: { id: ROOM, to: to3 } }, now - 4 * h),
    { ...reply("a1", DENIZ, 2, L("Önce ölçüm: her gece çalışan bir performans takımı ve gerilemeyi yakalayan bir eşik. Ölçmediğin şeyi hızlandıramazsın.", "Measurement first: a nightly performance suite and a threshold that catches regressions. You can't speed up what you don't measure."), now - 3.8 * h), content: { blocks: [{ type: "text", text: L("Önce ölçüm: her gece çalışan bir performans takımı ve gerilemeyi yakalayan bir eşik. Ölçmediğin şeyi hızlandıramazsın.", "Measurement first: a nightly performance suite and a threshold that catches regressions. You can't speed up what you don't measure.") }], origin: { kind: "collective_reply", peer: DENIZ, name: "Deniz Kaya", conversation: "c0".repeat(16), message: "t1".repeat(16).slice(0, 32), room: ROOM } } },
    { ...reply("a2", CAN, 3, "", now - 3.7 * h), content: { blocks: [{ type: "text", text: L("Profil yönlendirmeli optimizasyon. Gerçek iş yüklerinden profil toplamadan yapılan her iyileştirme tahmindir.", "Profile-guided optimisation. Any improvement made without profiles from real workloads is a guess.") }], origin: { kind: "collective_reply", peer: CAN, name: "Can Öztürk", conversation: "c3".repeat(16), message: "t2".repeat(16).slice(0, 32), room: ROOM } } },
    { ...reply("a3", ELIF, 4, "", now - 3.2 * h), content: { blocks: [{ type: "text", text: L("Benim önceliğim test altyapısı olurdu: fuzzing ve farklı derleyicilerle karşılaştırmalı test. Hız ikinci çeyreğin işi.", "Mine would be the test setup: fuzzing and differential testing against other compilers. Speed is second-quarter work.") }], origin: { kind: "collective_reply", peer: ELIF, name: "Zeynep Çelik", conversation: "ce".repeat(16), message: "t3".repeat(16).slice(0, 32), room: ROOM } } },
    msg("q2", roomSession, 5, "user", { text: L("Deniz, Can'ın önerisine ne dersin? Zeynep, test altyapısı için bir teklif verebilir misin?", "Deniz, what do you think of Can's suggestion? Zeynep, could you make an offer for the test setup?"), attachments: [], room: { id: ROOM, to: [DENIZ, ELIF] } }, now - 2 * h),
    { ...reply("a4", DENIZ, 6, "", now - 1.9 * h), usage: PARITY_USAGE, content: { blocks: [{ type: "text", text: PARITY_TEXT }], attachments: PARITY_ATTACHMENTS, origin: { kind: "collective_reply", peer: DENIZ, name: "Deniz Kaya", conversation: "c0".repeat(16), message: "t4".repeat(16).slice(0, 32), room: ROOM } } },
    { ...reply("a5", ELIF, 7, "", now - 1.2 * h), content: { offer: OFFER, blocks: [{ type: "text", text: L("Test altyapısı için teklifim ekte: fuzzing, karşılaştırmalı test ve gece çalışan bir CI.", "My offer for the test setup is attached: fuzzing, differential testing and a nightly CI.") }], origin: { kind: "collective_reply", peer: ELIF, name: "Zeynep Çelik", conversation: "ce".repeat(16), message: "t5".repeat(16).slice(0, 32), room: ROOM } } },
    msg("q3", roomSession, 8, "user", { text: refusal === "price" ? L("Can, bütçe kısıtlıysa PGO'dan önce neyi yapardın?", "Can, if the budget is tight, what would you do before PGO?") : L("Kerem'i de odaya alıp ona sormak istiyorum.", "I'd like to bring Kerem into the room and ask him too."), attachments: [], room: { id: ROOM, to: refusal === "price" ? [CAN] : to3, refused: refusal === "price" ? [{ peer: CAN, name: "Can Öztürk", reason: "price_changed", text: L("Can Öztürk: fiyat değişti", "Can Öztürk: the price changed"), why: L("Fiyatı değişti, şimdi 2 kredi", "Their price changed, now 2 credits"), priceMicro: micro(2), needMicro: null }, { peer: KEREM, name: "Kerem Polat", reason: "rooms_unsupported", text: L("Kerem Polat: uygulaması odaları desteklemiyor", "Kerem Polat: their app doesn't support rooms"), why: L("Uygulaması güncel değil; odaları desteklemiyor", "Their app is out of date and doesn't support rooms"), priceMicro: null, needMicro: null }] : [{ peer: null, name: null, reason: "blocked", text: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), why: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), priceMicro: null, needMicro: null }] } }, now - 40 * m),
    msg("q4", roomSession, 9, "user", { text: L("Zeynep, teklifini kabul ettim. Deniz, ölçüm için hangi iş yüklerini önerirsin?", "Zeynep, I accepted your offer. Deniz, which workloads would you suggest for measuring?"), attachments: [], room: { id: ROOM, to: [DENIZ, ELIF] } }, now - 20 * m),
    ...(delivered
      ? [{ ...reply("a6", ELIF, 10, "", now - 5 * m), content: { delivers: OFFER, attachments: [{ id: "rf".repeat(16), kind: "package" as const, name: "test-altyapisi.zip", chars: null, truncated: false, path: "" }, { id: "rg".repeat(16), kind: "document" as const, name: L("Kurulum notları.md", "Setup notes.md"), chars: 3200, truncated: false, path: "" }], blocks: [{ type: "text" as const, text: L("Test altyapısı hazır: fuzzing hedefleri, karşılaştırmalı test betiği ve CI tanımı ekte.", "The test setup is ready: fuzzing targets, a differential test script and the CI definition are attached.") }], origin: { kind: "collective_reply" as const, peer: ELIF, name: "Zeynep Çelik", conversation: "ce".repeat(16), message: "t7".repeat(16).slice(0, 32), room: ROOM } } }]
      : []),
  ];
  messages[roomSession] = flow;
  const tm: TalkMessage[] = [
    tracked("t1", DENIZ, roomSession, "q1", 2, "answered", now - 4 * h, { rating: 5, ratingState: "sent", ratingBy: "owner" }),
    tracked("t2", CAN, roomSession, "q1", 1.5, "answered", now - 4 * h),
    tracked("t3", ELIF, roomSession, "q1", 3, "answered", now - 4 * h),
    tracked("t4", DENIZ, roomSession, "q2", 2, "answered", now - 2 * h),
    tracked("t5", ELIF, roomSession, "q2", 3, "answered", now - 2 * h),
    tracked("t6", DENIZ, roomSession, "q4", 2, params.has("away") ? "queued" : "processing", now - 20 * m, params.has("away") ? { reason: "away" } : {}),
    tracked("t7", ELIF, roomSession, "q4", 3, delivered ? "answered" : "queued", now - 20 * m),
  ];
  const people3 = [DENIZ, CAN, ELIF, ...extraIds].map((peer, i) => ({ peer, name: SPECTERS[peer].name, photo: null, conversation: `c${peer.slice(1, 2)}`.repeat(16), specters: [SPECTERS[peer].specters[0].id], names: [SPECTERS[peer].specters[0].name ?? "Expert"], priceMicro: micro(SPECTERS[peer].specters[0].price === 2 && peer === CAN ? 1.5 : SPECTERS[peer].specters[0].price), removed: false, joinedAt: now - 4 * h + i }));
  const roomOffer = offerOf({ id: OFFER, conversation: "ce".repeat(16), direction: "out", peer: ELIF, peerName: "Zeynep Çelik", sessionId: roomSession, priceMicro: micro(90), deliveryHours: 48, state: delivered ? "delivered" : "accepted", createdAt: now - 1.2 * h });
  offers.push(roomOffer);
  const view: RoomView = { room: { id: ROOM, sessionId: roomSession, kind: "h2a", createdAt: now - 4 * h, updatedAt: now - 5 * m }, people: people3, messages: tm, said: [] };

  sessions.push({ id: roomInSession, title: "Selin Arslan", createdAt: now - 6 * h, updatedAt: now - 30 * m, messageCount: 4, preview: L("Bütçe kısıtlıysa hangisinden vazgeçersiniz?", "If the budget is tight, which would you drop?"), speaker: SELIN, speakerSource: "user", proactive: false, connection: false, unread: false, thread: "in", peer: SELIN, room: { id: "rq".repeat(16), side: "in", caller: SELIN, people: [ME, DENIZ, MERT] } });
  const roomPeople = [{ id: ME, name: L("Sen", "You"), specters: ["Expert"] }, { id: DENIZ, name: "Deniz Kaya", specters: ["Expert"] }, { id: MERT, name: "Mert Yıldız", specters: ["Expert", "Probe"] }];
  const incoming = (id: string, seq: number, text: string, said: NonNullable<Extract<NonNullable<ChatMessage["content"]["origin"]>, { kind: "collective" }>["room"]>["said"], to: string[], at: number) =>
    msg(id, roomInSession, seq, "user", { text, attachments: [], origin: { kind: "collective", from: SELIN, name: "Selin Arslan", message: id.repeat(16).slice(0, 32), specters: ["expert"], room: { id: "rq".repeat(16), me: ME, people: roomPeople, to, said } } }, at);
  messages[roomInSession] = [
    incoming("s1", 1, L("Yeni bir ürün için veri altyapısı kuruyoruz. Akış mı, toplu iş mi?", "We're building the data platform for a new product. Streaming or batch?"), [], [ME, DENIZ, MERT], now - 6 * h),
    msg("s2", roomInSession, 2, "assistant", { blocks: [{ type: "text", text: L("Ürün henüz yeniyse toplu işle başlardım: daha ucuz, hata ayıklaması kolay. Gerçek zamanlı ihtiyaç doğunca akışa geçersin.", "If the product is still new I'd start with batch: cheaper and easier to debug. Move to streaming when a real-time need shows up.") }] }, now - 5.8 * h),
    incoming(
      "s3",
      3,
      L("Peki bütçe kısıtlıysa hangisinden vazgeçersiniz?", "And if the budget is tight, which would you drop?"),
      [
        { from: DENIZ, name: "Deniz Kaya", to: [], text: L("**Küçük keşif: akışla başlamak**\n\nBen akışla başlardım:\n\n- sonradan geçmek pahalı\n- şema baştan akışa hazır olur\n\n```sql\nCREATE STREAM olaylar;\n```", "**Small find: start with streaming**\n\nI'd start with streaming:\n\n- switching later costs more\n- the schema is ready for it from day one\n\n```sql\nCREATE STREAM events;\n```"), files: [], delivered: false, at: now - 5.7 * h },
        { from: MERT, name: "Mert Yıldız", to: [], text: L("Toplu iş. Kullanıcı sayısı belli olmadan akış altyapısı israf.", "Batch. Streaming infrastructure is waste before you know your user numbers."), files: [], delivered: false, at: now - 5.5 * h },
        { from: SELIN, name: "Selin Arslan", to: [MERT], text: L("Mert, maliyet farkı kabaca ne kadar?", "Mert, roughly how big is the cost difference?"), files: [], delivered: false, at: now - 2 * h },
        { from: MERT, name: "Mert Yıldız", to: [], text: L("İlk yıl için yaklaşık üç kat.", "About three times for the first year."), files: [], delivered: false, at: now - 1.8 * h },
      ],
      [ME, DENIZ, MERT],
      now - 40 * m,
    ),
    msg("s4", roomInSession, 4, "assistant", { blocks: [{ type: "text", text: L("Deniz'e katılmıyorum: Mert'in verdiği üç kat fark, erken bir ürün için geçiş maliyetinden büyük. Toplu işle başla, şemanı akışa hazır tut.", "I disagree with Deniz: the threefold difference Mert gave is bigger than the switching cost for an early product. Start with batch and keep your schema ready for streaming.") }] }, now - 30 * m),
  ];
  const inRoom: InRoom = { room: "rq".repeat(16), caller: SELIN, sessionId: roomInSession, people: roomPeople, updatedAt: now - 40 * m };

  sessions.push({ id: roomAgentSession, title: L("Derleyici paneli", "Compiler panel"), createdAt: now - 3 * h, updatedAt: now - 50 * m, messageCount: 6, preview: L("Üç cevap da geldi…", "All three replies are in…"), speaker: null, speakerSource: null, proactive: false, connection: false, unread: false, thread: null, peer: null });
  const openResult = { chat_id: roomAgentSession, room_id: AGENT_ROOM, people: to3.map((id) => ({ id, name: SPECTERS[id].name })) };
  const askResult = { chat_id: roomAgentSession, room_id: AGENT_ROOM, to: to3, held_credits: 9.5, messages: { [DENIZ]: "u1".repeat(16), [CAN]: "u2".repeat(16), [ELIF]: "u3".repeat(16) } };
  const agentReply = (id: string, seq: number, peer: string, text: string, at: number) => msg(id, roomAgentSession, seq, "user", { text, attachments: [], origin: { kind: "collective_reply", peer, name: SPECTERS[peer].name, conversation: `k${peer.slice(1, 2)}`.repeat(16), message: `u${to3.indexOf(peer) + 1}`.repeat(16), specters: ["expert"], room: AGENT_ROOM } }, at);
  messages[roomAgentSession] = [
    msg("g1", roomAgentSession, 1, "user", { text: L("Deniz, Can ve Zeynep'le bir oda kur; üçüne de ilk çeyrek önceliklerini sor.", "Set up a room with Deniz, Can and Zeynep and ask all three about first-quarter priorities."), attachments: [] }, now - 3 * h),
    msg("g2", roomAgentSession, 2, "assistant", { blocks: [
      { type: "tool", id: "ro1", name: "engram_room_open", input: { add: to3.map((id) => ({ id, specters: ["expert"], price: SPECTERS[id].specters[0].price })) }, status: "done", result: JSON.stringify(openResult) },
      { type: "tool", id: "ro2", name: "engram_room_ask", input: { room_id: AGENT_ROOM, to: "all", message: L("Küçük bir derleyici ekibi kuruyoruz. İlk çeyrekte neye öncelik verirdiniz?", "We're building a small compiler team. What would you prioritise in the first quarter?") }, status: "done", result: JSON.stringify(askResult) },
      { type: "text", text: L("Odayı kurdum ve üçüne de sordum. Her biri diğerlerinin cevabını görmeden cevap verecek; geldikçe yazacağım.", "I set up the room and asked all three. Each answers without seeing the others' answers; I'll write as they come in.") },
    ] }, now - 3 * h + 20_000),
    agentReply("g3", 3, DENIZ, L("**Önce ölçüm:**\n\n- her gece çalışan bir performans takımı\n- gerilemeyi yakalayan bir eşik", "**Measurement first:**\n\n- a nightly performance suite\n- a threshold that catches regressions"), now - 2.8 * h),
    msg("g4", roomAgentSession, 4, "assistant", { blocks: [{ type: "text", text: L("Deniz ölçümle başlamayı öneriyor. Diğer iki cevabı bekliyorum.", "Deniz suggests starting with measurement. Waiting for the other two.") }] }, now - 2.8 * h + 10_000),
    agentReply("g5", 5, CAN, L("Profil yönlendirmeli optimizasyon.", "Profile-guided optimisation."), now - 2.6 * h),
    agentReply("g6", 6, ELIF, L("Test altyapısı: fuzzing ve karşılaştırmalı test.", "A test setup: fuzzing and differential testing."), now - 2.2 * h),
    msg("g7", roomAgentSession, 7, "assistant", { blocks: [{ type: "text", text: L("Üç cevap da geldi: Deniz ölçüm, Can profil yönlendirmeli optimizasyon, Zeynep test altyapısı diyor. İstersen birbirlerinin cevaplarını görerek tartışmaları için ikinci bir tur açabilirim.", "All three replies are in: Deniz says measurement, Can profile-guided optimisation, Zeynep a test setup. I can open a second round so they discuss each other's answers.") }] }, now - 2.2 * h + 10_000),
  ];
  const agentMessages: TalkMessage[] = to3.map((peer, i) => ({ ...tracked(`u${i + 1}`, peer, roomAgentSession, "g2", SPECTERS[peer].specters[0].price, "answered", now - 3 * h), chatMessage: null, conversation: `k${peer.slice(1, 2)}`.repeat(16) }));
  const agent: RoomView = { room: { id: AGENT_ROOM, sessionId: roomAgentSession, kind: "a2a", createdAt: now - 3 * h, updatedAt: now - 2.2 * h }, people: people3.map((p) => ({ ...p, conversation: `k${p.peer.slice(1, 2)}`.repeat(16) })), messages: agentMessages, said: [] };
  state = { view, agent, inRoom, offers };
}

function inspected(ids: string[]) {
  return { people: ids.map((id) => ({ id, found: Boolean(SPECTERS[id]), name: SPECTERS[id]?.name ?? null, photo: null, specters: (SPECTERS[id]?.specters ?? []).map((s) => ({ id: s.id, kind: s.kind, name: s.name, description: null, card: "", price_micro: micro(s.price), model: "claude-opus-5-5", workspace: s.workspace, prestige: s.prestige, online: s.online })) })) };
}

export function roomsPreview(cmd: string, args: Record<string, unknown> | undefined, sessions: ChatSession[], messages: Record<string, ChatMessage[]>): unknown {
  if (!state) return NOT_ROOMS;
  const s = state;
  switch (cmd) {
    case "collective_inspect": {
      const ids = (args?.ids as string[] | undefined) ?? [];
      return ids.length > 0 && ids.every((id) => SPECTERS[id] && id !== DENIZ) ? inspected(ids) : ids.length > 1 && ids.every((id) => SPECTERS[id]) ? inspected(ids) : NOT_ROOMS;
    }
    case "collective_room":
      return args?.sessionId === roomSession ? s.view : (sessions.find((x) => x.id === args?.sessionId && x.room?.side === "out") ? { ...s.view, room: { ...s.view.room, sessionId: String(args?.sessionId) }, messages: [] } : null);
    case "collective_rooms_in":
      return args?.sessionId === roomAgentSession ? [s.agent] : args?.sessionId === roomSession ? [s.view] : [];
    case "collective_gelen_room":
      return args?.sessionId === roomInSession ? s.inRoom : null;
    case "collective_room_check":
      return ((args?.people as string[] | undefined) ?? []).includes("0b".repeat(16)) ? [{ peer: null, name: null, reason: "blocked", text: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), why: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), priceMicro: null, needMicro: null }] : [];
    case "collective_session_working":
      return args?.sessionId === roomSession && params.get("roomOffer") !== "delivered" ? [{ peer: ELIF, name: "Zeynep Çelik", offer: OFFER }] : [];
    case "collective_room_change": {
      const add = (args?.add as RoomPersonInput[] | undefined) ?? [];
      const remove = (args?.remove as string[] | undefined) ?? [];
      if (add.some((a) => a.peer === "0b".repeat(16))) return { view: s.view, refused: [{ peer: null, name: null, reason: "blocked", text: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), why: L("Bu kişiler aynı odada olamaz", "These people can't be in the same room"), priceMicro: null, needMicro: null }] };
      const people = s.view.people.map((p) => (remove.includes(p.peer) ? { ...p, removed: true } : p));
      for (const a of add) {
        const known = people.find((p) => p.peer === a.peer);
        if (known) Object.assign(known, { specters: a.specters, names: a.names, priceMicro: a.priceMicro, removed: false });
        else people.push({ peer: a.peer, name: SPECTERS[a.peer]?.name ?? a.peer.slice(0, 12), photo: null, conversation: `c${a.peer.slice(1, 2)}`.repeat(16), specters: a.specters, names: a.names, priceMicro: a.priceMicro, removed: false, joinedAt: Date.now() });
      }
      s.view = { ...s.view, people };
      const session = sessions.find((x) => x.id === roomSession);
      if (session?.room) session.room = { ...session.room, people: people.filter((p) => !p.removed).map((p) => p.peer) };
      return { view: s.view, refused: [] };
    }
    case "collective_room_create": {
      const people = (args?.people as RoomPersonInput[] | undefined) ?? [];
      const id = Math.random().toString(16).slice(2).padEnd(32, "2").slice(0, 32);
      const names = people.map((p) => SPECTERS[p.peer]?.name ?? p.peer.slice(0, 12));
      sessions.push({ id, title: L(`Oda · ${names.join(", ")}`, `Room · ${names.join(", ")}`), createdAt: Date.now(), updatedAt: Date.now(), messageCount: 0, preview: null, speaker: null, speakerSource: null, proactive: false, connection: false, unread: false, thread: null, peer: null, room: { id, side: "out", people: people.map((p) => p.peer) } });
      messages[id] = [];
      return { view: { room: { id, sessionId: id, kind: "h2a", createdAt: Date.now(), updatedAt: Date.now() }, people: people.map((p) => ({ peer: p.peer, name: SPECTERS[p.peer]?.name ?? "", photo: null, conversation: "cz".repeat(16), specters: p.specters, names: p.names, priceMicro: p.priceMicro, removed: false, joinedAt: Date.now() })), messages: [], said: [] }, refused: [] };
    }
    case "collective_room_send": {
      const list = messages[roomSession] ?? [];
      const to = (args?.to as string[] | undefined) ?? [];
      const user = msg(Math.random().toString(16).slice(2, 4), roomSession, list.length + 1, "user", { text: String(args?.text ?? ""), attachments: [], room: { id: ROOM, to } }, Date.now());
      messages[roomSession] = [...list, user];
      const sent = to.map((peer, i) => ({ ...tracked(`n${i}`, peer, roomSession, user.id.slice(0, 2), (s.view.people.find((p) => p.peer === peer)?.priceMicro ?? 0) / 1_000_000, "queued", Date.now()), chatMessage: user.id }));
      s.view = { ...s.view, messages: [...s.view.messages, ...sent] };
      return { message: user, sent, refused: [] };
    }
    default:
      return NOT_ROOMS;
  }
}
