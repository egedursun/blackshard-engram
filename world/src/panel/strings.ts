import type { Text } from "../protocol";

export type Lang = "tr" | "en";

export const STRINGS = {
  conversations: { tr: "Sohbetler", en: "Conversations" },
  search: { tr: "Başlıkta ve mesajlarda ara", en: "Search titles and messages" },
  newest: { tr: "En yeni", en: "Newest" },
  oldest: { tr: "En eski", en: "Oldest" },
  sortBy: { tr: "Sırala", en: "Sort" },
  newChat: { tr: "Yeni sohbet", en: "New conversation" },
  more: { tr: "Daha fazla", en: "Load more" },
  older: { tr: "Önceki mesajlar", en: "Earlier messages" },
  empty: { tr: "Henüz sohbet yok. Aşağıya yazarak başlayın.", en: "No conversations yet. Start by writing below." },
  noMatch: { tr: "Eşleşen sohbet yok.", en: "No conversation matches." },
  fresh: { tr: "Yeni sohbet", en: "New conversation" },
  freshHint: { tr: "İlk mesajınız sohbetin başlığı olur, sonra değiştirebilirsiniz.", en: "Your first message becomes the title; you can change it later." },
  selfStarted: { tr: "Kendiliğinden", en: "On its own" },
  rename: { tr: "Adını değiştir", en: "Rename" },
  save: { tr: "Kaydet", en: "Save" },
  cancel: { tr: "Vazgeç", en: "Cancel" },
  remove: { tr: "Sil", en: "Delete" },
  removeTitle: { tr: "Bu sohbet silinsin mi?", en: "Delete this conversation?" },
  removeBody: {
    tr: "Silme kalıcıdır ve geri alınamaz. BlackShard'daki hafızayı etkilemez.",
    en: "Deleting is permanent and can't be undone. It doesn't touch BlackShard's memory.",
  },
  placeholder: { tr: "Ajana yazın…", en: "Write to the agent…" },
  attach: { tr: "Dosya ekle", en: "Attach files" },
  removeFile: { tr: "Dosyayı çıkar", en: "Remove file" },
  send: { tr: "Gönder", en: "Send" },
  enqueue: { tr: "Sıraya ekle", en: "Add to queue" },
  sendNow: { tr: "Şimdi gönder", en: "Send now" },
  stop: { tr: "Durdur", en: "Stop" },
  stopping: { tr: "Durduruluyor…", en: "Stopping…" },
  answering: { tr: "Cevap yazılıyor", en: "Writing an answer" },
  answeringElsewhere: { tr: "Başka bir sohbette cevap yazılıyor", en: "Answering in another conversation" },
  next: { tr: "Sıradaki", en: "Next" },
  andMore: { tr: "ve {n} mesaj daha", en: "and {n} more" },
  queued: { tr: "Sırada", en: "Queued" },
  partial: { tr: "Yarım", en: "Partial" },
  silent: { tr: "Sessiz kaldı", en: "Stayed silent" },
  retry: { tr: "Yeniden dene", en: "Try again" },
  retryIn: { tr: "{n} sn sonra yeniden denenecek", en: "Trying again in {n} s" },
  approval: { tr: "BlackShard'da onay bekliyor", en: "Waiting for approval in BlackShard" },
  approvalHint: { tr: "Onay yalnızca BlackShard'da ya da telefonunda verilir.", en: "Approve it only in BlackShard or on its phone." },
  you: { tr: "Siz", en: "You" },
  agent: { tr: "Ajan", en: "Agent" },
  download: { tr: "İndir", en: "Download" },
  online: { tr: "BlackShard bağlı", en: "BlackShard connected" },
  offline: { tr: "BlackShard cevap vermiyor", en: "BlackShard isn't answering" },
  hooksUnknown: { tr: "Kancalar bekleniyor", en: "Waiting for hooks" },
  socketOpen: { tr: "Sunucuya bağlı", en: "Connected to the server" },
  socketConnecting: { tr: "Sunucuya bağlanıyor…", en: "Connecting to the server…" },
  socketClosed: { tr: "Sunucuyla bağlantı koptu, yeniden deneniyor", en: "Lost the server, trying again" },
  serverMissing: { tr: "Evren sunucusuna ulaşılamıyor.", en: "The world server can't be reached." },
  worldOpen: { tr: "Evren açık", en: "World open" },
  tooMany: { tr: "Bir mesajda en fazla {n} dosya olabilir.", en: "A message can carry at most {n} files." },
  tooLarge: { tr: "Dosyaların toplamı {n} MB'ı geçemez.", en: "The files can't add up to more than {n} MB." },
  uploadFailed: { tr: "Dosya yüklenemedi.", en: "The file could not be uploaded." },
  language: { tr: "English", en: "Türkçe" },
  languageLabel: { tr: "Dili değiştir", en: "Change language" },
  loginTitle: { tr: "Engram World'e girin", en: "Sign in to Engram World" },
  loginBody: {
    tr: "Bağlantıyı seçin ve BlackShard'da size verilen API anahtarını girin. Evrende kullanıcı adı ya da parola yoktur.",
    en: "Choose the connection and enter the API key BlackShard gave you. The world has no user names or passwords.",
  },
  connection: { tr: "Bağlantı", en: "Connection" },
  key: { tr: "BlackShard anahtarı", en: "BlackShard key" },
  signIn: { tr: "Gir", en: "Sign in" },
  signingIn: { tr: "Denetleniyor…", en: "Checking…" },
  noConnections: {
    tr: "Bu sunucuda bağlantı yok. Sunucuyu açan bilgisayarda bir bağlantı ekleyin.",
    en: "This server has no connections. Add one on the computer that runs the server.",
  },
  keyNote: {
    tr: "Anahtar yalnızca bu oturum için kullanılır, tarayıcıda saklanmaz.",
    en: "The key is used for this session only and is not kept in the browser.",
  },
  notifyApproval: { tr: "Onay bekliyor: {tool}", en: "Waiting for approval: {tool}" },
  notifyWrote: { tr: "Ajan yazdı", en: "The agent wrote" },
  close: { tr: "Kapat", en: "Close" },
  world: { tr: "Evren", en: "World" },
} as const;

export type Key = keyof typeof STRINGS;

export function detect(nav: { language?: string } | undefined): Lang {
  return nav?.language?.toLowerCase().startsWith("tr") ? "tr" : "en";
}

export function t(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  let s: string = STRINGS[key][lang];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export function say(lang: Lang, text: Text | null | undefined): string {
  if (!text) return "";
  return lang === "tr" ? text.tr : text.en;
}

export function when(lang: Lang, ms: number, now: number): string {
  const d = new Date(ms);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  if (sameDay) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString(locale, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}
