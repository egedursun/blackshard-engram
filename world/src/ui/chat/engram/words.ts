import type { Lang } from "../../i18n";

export const RATING_MONTHS = 6;
export const MICRO_PER_CREDIT = 1_000_000;

function pluralIn(locale: string) {
  return (n: number, forms: { one: string; other: string }): string => (new Intl.PluralRules(locale).select(n) === "one" ? forms.one : forms.other).replace("#", new Intl.NumberFormat(locale).format(n));
}

const pluralEn = pluralIn("en-GB");
const pluralTr = pluralIn("tr-TR");

const en = {
  collective: {
    copyId: "Copy the ID",
    copyIdOf: (id: string) => `Copy the ID ${id}`,
    copied: "Copied",
    title: "Search on Collective",
    query: "Search query",
    results: (n: string) => `About ${n} people`,
    running: "Searching Collective…",
    onlineOnly: "Online only",
    rankedBy: (terms: string) => `Favoring: ${terms}`,
    partial: "No full match; showing people who meet some of the criteria.",
    met: (met: number, of: number) => `${met}/${of} criteria`,
    prestige: (score: string, raters: string) => `${score} · ${raters} people`,
    prestigeHint: (raters: string) => `Average of ratings from ${raters} people over the last ${RATING_MONTHS} months`,
    isNew: "New",
    standingHint: (score: string, raters: string) => `Standing ${score}: the average of the ratings ${raters} providers gave this person over the last ${RATING_MONTHS} months`,
    standingNew: "New customer",
    standingNewHint: "No provider has rated this person yet",
    fields: "Matched fields",
    alsoMatched: (fields: string) => `Also matched: ${fields}`,
    noQuote: "The match is in their records; their Specter card has no line to quote.",
    descriptionQuote: "Description",
    empty: "Nobody matches these criteria.",
    pageCounts: "Every page change counts toward the per-minute search limit.",
    showMore: (n: number) => pluralEn(n, { one: "Show # more person", other: "Show # more people" }),
    showLess: "Show less",
    inspect: {
      title: "Specter inspection",
      running: "Looking at Specters…",
      people: (n: number) => pluralEn(n, { one: "# person", other: "# people" }),
      unreachable: "No Specter you can reach",
      unreachableBody: "This person offers you no open Specter right now, or couldn't be found.",
      specters: "Specters",
      price: "Per reply",
      free: "Free",
      model: "Model",
      unknownModel: "Not reported",
      workspace: "Workspace",
      workspaceOn: "On",
      workspaceOnHint: "Can run code and do work",
      workspaceOff: "Off",
      workspaceOffHint: "Only talks",
      online: "Online",
      offline: "Offline",
      knows: "What its card holds",
      blank: "Its card is empty for now",
      read: "Read the card",
      hide: "Hide the card",
      cardNote: "The card sums up what the Specter knows about its owner. In a conversation it also answers from the records its owner opened to it (memories, writings, photos).",
    },
  },
  credits: (n: string) => `${n} ${n === "1" ? "credit" : "credits"}`,
  specters: {
    kinds: {
      legacy: { name: "Legacy", about: "For family, later generations and anyone keeping their memory alive. Knows their whole life and character: memories, relationships, health, beliefs and DNA included; no field is closed." },
      bond: { name: "Bond", about: "For someone who wants to get to know them, as a friend or partner. Knows almost everything outside work: family, memories, tastes, values and sensitive subjects; of work, only the current job, education, achievements and projects." },
      expert: { name: "Expert", about: "For employers, clients and colleagues. Knows their work, career, way of working, character and way of speaking, plus technology, creativity, tastes and the places they lived. Family, health and private life are closed." },
      probe: { name: "Probe", about: "For researchers and pollsters. Knows the basics of who they are, how they speak, work and education, daily life and tastes, core values and risk thresholds. Sensitive subjects are closed; only spending habits are open." },
      custom: { name: "Custom" },
    },
    art: {
      legacy: "A crystal reaching across generations",
      bond: "Two crystals touching",
      expert: "A crystal lit only on its work facets",
      probe: "A crystal being scanned",
      custom: "A crystal assembling from its pieces",
    },
  },
};

const tr: typeof en = {
  collective: {
    copyId: "ID'yi kopyala",
    copyIdOf: (id: string) => `${id} ID'sini kopyala`,
    copied: "Kopyalandı",
    title: "Collective'de arama",
    query: "Arama ifadesi",
    results: (n: string) => `Yaklaşık ${n} kişi`,
    running: "Collective'de aranıyor…",
    onlineOnly: "Yalnızca çevrimiçi",
    rankedBy: (terms: string) => `Öne çıkan: ${terms}`,
    partial: "Tam eşleşme yok; kriterlerin bir kısmını karşılayanlar listeleniyor.",
    met: (met: number, of: number) => `${met}/${of} kriter`,
    prestige: (score: string, raters: string) => `${score} · ${raters} kişi`,
    prestigeHint: (raters: string) => `Son ${RATING_MONTHS} ayda ${raters} kişinin verdiği puanların ortalaması`,
    isNew: "Yeni",
    standingHint: (score: string, raters: string) => `Kanaat ${score}: son ${RATING_MONTHS} ayda ${raters} sağlayıcının bu kişiye verdiği puanların ortalaması`,
    standingNew: "Yeni müşteri",
    standingNewHint: "Henüz hiçbir sağlayıcı bu kişiyi puanlamadı",
    fields: "Eşleşen alanlar",
    alsoMatched: (fields: string) => `Ayrıca eşleşen: ${fields}`,
    noQuote: "Eşleşme kayıtlarında; Specter kartında alıntılanacak bir satır yok.",
    descriptionQuote: "Açıklama",
    empty: "Bu kriterlere uyan kimse bulunamadı.",
    pageCounts: "Her sayfa değişimi dakikadaki arama sınırına sayılır.",
    showMore: (n: number) => pluralTr(n, { one: "# kişi daha göster", other: "# kişi daha göster" }),
    showLess: "Daralt",
    inspect: {
      title: "Specter incelemesi",
      running: "Specter'lara bakılıyor…",
      people: (n: number) => pluralTr(n, { one: "# kişi", other: "# kişi" }),
      unreachable: "Ulaşabileceğin bir Specter yok",
      unreachableBody: "Bu kişi şu an sana açık bir Specter sunmuyor ya da bulunamadı.",
      specters: "Specter'ları",
      price: "Cevap başına",
      free: "Ücretsiz",
      model: "Model",
      unknownModel: "Bildirilmedi",
      workspace: "Çalışma alanı",
      workspaceOn: "Açık",
      workspaceOnHint: "Kod çalıştırıp iş yapabilir",
      workspaceOff: "Kapalı",
      workspaceOffHint: "Yalnızca konuşur",
      online: "Çevrimiçi",
      offline: "Çevrimdışı",
      knows: "Kartında neler var",
      blank: "Kartı henüz boş",
      read: "Kartı oku",
      hide: "Kartı gizle",
      cardNote: "Kart, Specter'ın sahibi hakkında bildiklerinin özeti. Konuşurken ayrıca sahibinin ona açtığı kayıtlara (anılar, yazılar, fotoğraflar) bakarak cevap verir.",
    },
  },
  credits: (n: string) => `${n} kredi`,
  specters: {
    kinds: {
      legacy: { name: "Legacy", about: "Aile, sonraki kuşaklar ve hatırasını yaşatmak isteyenler için. Hayatının ve kişiliğinin tamamını bilir: anılar, ilişkiler, sağlık, inanç ve DNA dahil hiçbir alanı kapalı değildir." },
      bond: { name: "Bond", about: "Tanışmak, arkadaş ya da partner olmak isteyenler için. İş dışında neredeyse her şeyi bilir: aile, anılar, zevkler, değerler ve hassas konular; işten yalnızca bugünkü işini, eğitimini, başarılarını ve projelerini." },
      expert: { name: "Expert", about: "İşveren, müşteri ve meslektaşlar için. İşini, kariyerini, çalışma biçimini, kişiliğini ve konuşma biçimini; teknoloji, yaratıcılık, zevkler ve yaşadığı yerleri bilir. Ailesi, sağlığı ve özel hayatı kapalıdır." },
      probe: { name: "Probe", about: "Araştırmacı ve anketörler için. Kimlik temeli, konuşma biçimi, meslek ve eğitim, gündelik hayat ve zevkler ile temel değerleri ve risk eşiklerini bilir. Hassas konular kapalıdır; yalnızca harcama alışkanlıkları açıktır." },
      custom: { name: "Custom" },
    },
    art: {
      legacy: "Kuşaklara uzanan bir kristal",
      bond: "Birbirine dokunan iki kristal",
      expert: "Yalnızca iş yüzleri parlayan bir kristal",
      probe: "Taranan bir kristal",
      custom: "Parçaları birleşen bir kristal",
    },
  },
};

export const ENGRAM_WORDS: Record<Lang, typeof en> = { en, tr };

export type EngramWords = typeof en;
