import type { Lang } from "./strings";

export type InfoTab = "intro" | "guide" | "faq" | "keys" | "about";
export type FaqCategory = "general" | "setup" | "privacy" | "costs" | "house" | "people" | "app";
export type SetupCard = "connection" | "server" | "service" | "hooks" | "key" | "signIn";
export type HouseCard = "tools" | "robots" | "needs" | "leisure" | "wake" | "cryo";
export type JourneyStage = "connection" | "blackshard" | "signIn";
export type GuideTarget = "connections" | "setup" | "needs" | "life" | "look";
export type TipKey = "around" | "teleport" | "hidden" | "notify" | "sound" | "approve";

type Titled = { title: string; body: string };
type Section = { kicker: string; title: string; body?: string };
type Fact = { value: string; label: string };

export type PlanCopy = {
  label: string;
  idleTitle: string;
  idleBody: string;
  open: string;
  stats: Record<"rooms" | "venues" | "pastimes" | "needs", { label: string; caption: string }> & { items: { label: string; caption: string; split: string } };
  purposes: Record<"life" | "work" | "leisure" | "soon" | "street", { title: string; body: string }>;
  size: string;
  area: string;
  between: string;
  here: string;
  needs: string;
  pastimes: string;
  tools: string;
  more: string;
  moreOne: string;
  items: string;
  emptyTitle: string;
  emptyBody: string;
  scale: string;
  spaces: Record<"court" | "reserved", string>;
  station: { label: string; airlock: string; road: string; soon: string; open: string; role: { inVenue: string; outside: string; what: Partial<Record<"kafe" | "restoran" | "bar" | "park" | "plaj" | "galeri" | "galeri_salon" | "galeri_havuz" | "galeri_bahce" | "kamp", string>>; street: Record<"road" | "crossing" | "airlock", string> }; streets: { road: string; crossing: string; names: Record<string, string> }; venues: Record<"kafe" | "park" | "kamp" | "plaj" | "galeri", string>; sections: Record<"kafe" | "restoran" | "bar" | "galeri_salon" | "galeri_havuz" | "galeri_bahce", string> };
};

export type FaqItem = { category: FaqCategory; q: string; a: string; tags: string };

export type InfoCopy = {
  title: string;
  line: string;
  lead: string;
  tabsLabel: string;
  tabs: Record<InfoTab, string>;
  version: string;
  intro: {
    hero: { kicker: string; title: string; body: string };
    facts: Record<"rooms" | "needs" | "bays" | "pastimes", Fact>;
    flowSection: Section;
    flow: Record<"write" | "think" | "report" | "walk", Titled>;
    splitSection: Section;
    world: { title: string; points: string[] };
    blackshard: { title: string; points: string[] };
    principlesSection: Section;
    principles: Record<"local" | "own" | "mind", Titled>;
  };
  guide: {
    step: string;
    start: Section;
    journey: Record<JourneyStage, Titled>;
    goTo: Record<GuideTarget, string>;
    setupSection: Section;
    setup: Record<SetupCard, { title: string; body: string; steps: string[]; tip: string }>;
    houseSection: Section;
    house: Record<HouseCard, { title: string; body: string; points: string[] }>;
    roomsSection: Section;
    rooms: Record<string, string>;
    plan: PlanCopy;
    tipsSection: Section;
    tips: Record<TipKey, Titled>;
  };
  faq: {
    title: string;
    lead: string;
    placeholder: string;
    searchLabel: string;
    categoriesLabel: string;
    count: string;
    results: string;
    resultOne: string;
    noResults: string;
    emptyTitle: string;
    emptyBody: string;
    topMatch: string;
    notFoundTitle: string;
    notFoundBody: string;
    toGuide: string;
    categories: Record<FaqCategory | "all", string>;
    items: FaqItem[];
  };
  keys: {
    section: Section;
    world: string;
    gestures: Record<"drag" | "wheel" | "double", { label: string; key: string }>;
    quick: string;
  };
  about: {
    hero: { kicker: string; body: string };
    release: { kicker: string; early: string; body: string; runs: string; runsValue: string; licence: string; price: string; free: string; source: string; defaults: string; server: string; api: string };
    licence: { title: string; name: string; body: string; points: string[]; warranty: string; adapted: string; copyright: string; link: string; notice: string; thirdParty: string };
    stack: { title: string; body: string; rows: [string, string][] };
    developer: { title: string; role: string; website: string; contact: string; repository: string };
    notices: { title: string; body: string; ui: string; server: string; show: string; hide: string };
    music: { title: string; body: string; show: string; hide: string; loading: string; source: string; ambient: string; count: string; notes: string; noteCount: string };
    sfx: { title: string; body: string; show: string; hide: string; loading: string; source: string; count: string; groups: Record<"footsteps" | "water" | "machines" | "robots" | "ambience" | "life" | "music", string> };
  };
};

const TR_FAQ: FaqItem[] = [
  { category: "general", q: "Engram World nedir?", a: "Engram World, engramının evidir: BlackShard'ın yanında çalışan, engramını yaşarken ve çalışırken izlediğin, onunla konuştuğun ayrı bir uygulama. Engram bir araç kullanınca karakteri izometrik bir uzay istasyonunda o aracın eşyasına yürür, araç o an çalışır.", tags: "nedir ne işe yarar engram ev istasyon tanıtım" },
  { category: "general", q: "BlackShard ile ilişkisi ne?", a: "Evren engrama bir beden ve bir ev verir, aklı BlackShard'da kalır. Evren model çalıştırmaz, kişilik ya da asıl hafıza tutmaz, araç onaylarına karar vermez, robot ya da tetikleyici yürütmez; bunların hepsi BlackShard'dadır. Bekleyen bir onayı evrendeki kartından cevaplayabilirsin, kararı yine BlackShard verir ve kaydeder. Evren bedeni, eşyaları, ihtiyaçları, oyalanmaları, etkinlik kaydını, kendi sohbetlerini ve özetlerini, kendiliğinden uyanmayı ekler.", tags: "blackshard fark ilişki model hafıza kişilik onay robot tetikleyici" },
  { category: "general", q: "BlackShard kapalıyken çalışır mı?", a: "Hayır. Cevaplar BlackShard'ın API'sinden gelir. Evren BlackShard'a 10 saniyede bir yoklama yollar; 30 saniye cevap gelmezse o bağlantıdaki evrenler, ekran açık olsa da kapalı sayılır ve panelde nedeni yazar. “Ulaşılamıyor” yalnızca o adreste hiçbir şey cevap vermediğinde yazar. BlackShard açık ama bağlantının profilinde oturum kapalıysa giriş ekranı ve panel bunu söyler, BlackShard da o profilin altında “Engram World seni bekliyor” yazar; o profille giriş yapınca evren seni kendiliğinden içeri alır.", tags: "kapalı çevrimdışı bağlantı yok cevap vermiyor yoklama ulaşılamıyor oturum kapalı kilitli bekliyor" },
  { category: "setup", q: "“İş ve araç adımlarını bildir” anahtarı ne işe yarar?", a: "BlackShard her işin ve aracın adımlarını evrene bu izinle bildirir; karakterin yürümesi, aracın varınca çalışması ve evrenin engrama verdiği not buna bağlıdır. Kapalıyken sohbet, ihtiyaçlar, zorunlu etkinlikler ve oyalanmalar çalışır ama araçlar canlanmaz ve panelde kurulum uyarısı çıkar. Adres değişirse izin kendiliğinden kapanır, kartta yeniden aç.", tags: "kanca hook iş araç adımları bildir izin anahtar uyarı" },
  { category: "setup", q: "“Kime ait” alanını doldurmam gerekiyor mu?", a: "Kendin için gerekmez, boş kalabilir. Başka biri kendi anahtarıyla girecekse onu “Kime ait”ten seç: engram kiminle konuştuğunu bilir ve aynı kişiye sonradan verilen yeni anahtar da aynı evreni açar. Kimse seçilmezse evren o anahtara bağlı kalır.", tags: "kime ait kişi anahtar sahibi person başka biri" },
  { category: "setup", q: "“Sohbetleri sakla” neden kapalı kalmalı?", a: "Evren kendi sohbetlerini kendisi saklar. Açık olursa aynı sohbetler BlackShard'da ikinci kez saklanır.", tags: "sohbetleri sakla anahtar ayar iki kez" },
  { category: "setup", q: "Gizli başlığı kaybettim, ne yapmalıyım?", a: "Gizli kısım yalnızca bir kez gösterilir. Evren ayarları → Sunucu ve bağlantılar'da yenisini üret. Eskisi hemen geçersiz olur; yenisini BlackShard'daki Engram World kartının “Başlıklar” alanına gir.", tags: "gizli başlık secret kayıp yenile header" },
  { category: "privacy", q: "Evren neleri görür?", a: "Yalnızca BlackShard'ın kancayla bildirdiklerini: hangi işin başladığını, hangi aracın kullanıldığını, aracın girdisini ve sonucunu, işin ne zaman bittiğini; bir de evrende yaptığın sohbetleri. Engramın hafızasını kendi başına okumaz; karakteri giydirmek, yaşını bilmek ve doğru dilde konuşmak için yalnızca profilin temel bilgilerini (ad, cinsiyet, dil, doğum tarihi ve fotoğraf) okur. Doğum tarihi sunucudan hiç çıkmaz, ekrana yalnızca yaş gelir.", tags: "gizlilik görür okur veri hafıza profil araç sonucu" },
  { category: "privacy", q: "Kayıtlarım nerede tutulur?", a: "Bu bilgisayarda, evren sunucusunun kendi veritabanında; dosya yalnızca senin kullanıcına açık izinle oluşturulur. Araç sonuçları özel hafıza içerdiği için ne sonuçlar ne anahtarlar günlüğe yazılır. Kayıtlar yaşa göre kendiliğinden silinmez; sohbetleri ve etkinlik kaydını sen silebilirsin. Silmek BlackShard'daki hafızayı etkilemez.", tags: "kayıt veritabanı nerede silme günlük log yerel" },
  { category: "privacy", q: "Anahtarlarım güvende mi?", a: "API anahtarları, işletim sisteminin anahtar deposundaki bir anahtarla şifrelenerek saklanır; yerel derlemelerde ve anahtar deposu olmayan Linux'ta bu anahtar yalnızca senin okuyabildiğin bir dosyadadır. Masaüstü uygulaması senin anahtarını da aynı yerde tutar, tarayıcı yalnızca bu oturum boyunca. BlackShard profil parolası evrende hiç istenmez.", tags: "anahtar şifre güvenlik anahtarlık keychain parola" },
  { category: "privacy", q: "Bu bilgisayardan dışarı bir şey gider mi?", a: "Evren yalnızca BlackShard ile konuşur. Varsayılan olarak yalnızca 127.0.0.1 adresini dinler; başka bir adresi dinlemesi ayarla açılır ve TLS sertifikası ister.", tags: "dışarı internet ağ dinleme tls sertifika uzak" },
  { category: "costs", q: "Evren bir şeye mal olur mu?", a: "Evrenin kendisi ücretsizdir ve model çalıştırmaz. Her cevap, uyanma, özet ve robot raporu, BlackShard'ın API'sine orada seçtiğin motorla giden sıradan bir istektir; BlackShard'daki bir sohbet gibi o motorun token'ını ya da aboneliğini kullanır.", tags: "maliyet ücret para token abonelik fiyat" },
  { category: "costs", q: "Ben yazmadan neler token kullanır?", a: "Kendiliğinden uyanma (varsayılan 5 dakikada bir; yalnızca evren açıkken ve son 7 günde yazdıysan), sohbet özetleri (5 cevapta bir ya da 15 dakikalık sessizlikten sonra) ve robotlar bitince gelen raporlar. İhtiyaçlar, etkinlikler ve oyalanmalar hiç model kullanmaz.", tags: "token uyanma özet rapor kendiliğinden arka plan" },
  { category: "costs", q: "Daha az harcamak için ne yapabilirim?", a: "Uyanma aralığını uzat ya da uyanmayı kapat, özetleri daha seyrek yaptır; hepsi Ayarlar'da. Art arda 3 kez hata alan uyanma, yeniden denemeden önce 30 dakika bekler.", tags: "az harcama tasarruf uyanma kapat aralık özet" },
  { category: "house", q: "Engram neden hemen cevap vermek yerine yürüyor?", a: "Araç, karakter eşyaya varınca çalışır; bu yüzden yürüyüş cevaba eklenir: çoğu zaman birkaç saniye, evin bir ucundan öbürüne en fazla yaklaşık 30 saniye. Yürüme hızı varsayılan 2 m/sn'dir (0,5-4,8). Işınlanmada her eşya değişimi 1 saniye sürer; hiçbir ekran görünmüyorsa hiçbir şey beklemez.", tags: "yürüme neden yavaş bekleme ışınlanma hız" },
  { category: "house", q: "Robotlar nedir?", a: "Robotlar, BlackShard'ın agent_run ile başlattığı yardımcılardır. Robot odasındaki on yuvadan çıkarlar, fazlası alttaki depodan asansörle gelir. Engram bir ev işini de robota verebilir; o zaman bir robot yuvasından çıkıp işi yapar. Engramla aynı eşyaları ve sırayı kullanırlar, ihtiyaçları yoktur. Bitince raporları yeşil kapsülle engrama uçar; her rapor en fazla bir kez iletilir ve panelde “Robotlar raporladı” yazar.", tags: "robot yardımcı agent_run yuva kapsül rapor asansör" },
  { category: "house", q: "Bir ihtiyaç azalınca ne olur?", a: "Her ihtiyaç kendi süresinde 100'den 0'a iner; örneğin açlık 2, susuzluk 1 saatte. Engram sayıyı değil “Karnım acıktı” gibi bir cümleyi görür; sayılar yalnızca Ayarlar'da görünür. Bir ihtiyaç 10'un altına inince evren etkinliği kendisi başlatır, önce en düşüğü. Süreleri ve bu sınırı Ayarlar'dan değiştirebilirsin; 0 sınırı kapatır.", tags: "ihtiyaç açlık uyku azalır zorunlu sınır yemek" },
  { category: "house", q: "Ev işleri nasıl çalışır?", a: "Bulaşık ve masa silme her yemekten, yatak toplama her uykudan, çamaşır her duştan sonra gelir; katlama her yıkamadan, ütü her katlamadan sonra gelir, çöp de her iki atıştırma ya da yemekte bir torba dolar. Süpürme, toz alma ve yer silme günde iki kez, banyo ve cam silme günde bir kez sıraya girer. Yaşam destek odasında arıtıcı filtresi iki günde bir, tank ve pano kontrolü günde bir sıraya girer; bunları da diğer işler gibi engram kendisi yapar ya da robot emir konsolunda bir robota verir; bekleyen iş makinesinde bir lamba olarak görünür ve geciktikçe göstergesini biraz düşürür. İşler birikir. Yarıda kalan bir işte yapılan kısım saklanır: bir sonraki seferde yalnızca kalanı yapılır, iş bitene kadar da evdeki dağınıklık durur. İhtiyaç çubuğundaki sayaç bekleyen işleri sayar; üstüne gelince hangi işin ne zamandan beri beklediğini ve sırası yaklaşanları görürsün. Engram neyin beklediğini bilir, ne zaman yapacağına kendisi karar verir. Ev işleri hiçbir ihtiyacı karşılamaz.", tags: "ev işleri iş bulaşık masa yatak çamaşır katlama ütü çöp süpürme toz yer silme banyo cam sayaç" },
  { category: "house", q: "Yapılmayan işler evde görünür mü?", a: "Evet, üç kademede ağırlaşarak: evyenin yanında bulaşık birikir, yemek masasında kırıntı ve halka izleri çoğalır, yatak dağınık kalır, çöp kutusu taşar, kirli çamaşır sepetten taşar, ütü masasında çamaşır bekler, yerlerde ve raflarda kir ve toz toplanır, ayak izleri ve lekeler artar, camlar buğulanır, banyoda leke çıkar. İş yapılınca hepsi bir seferde temizlenir; engram ne gördüğünü bilir.", tags: "yapılmayan iş görünüm kademe bulaşık masa yatak çöp çamaşır ütü toz kir iz cam buğu leke banyo" },
  { category: "house", q: "Engram bir ev işini robota verebilir mi?", a: "Evet. Engram bir işi boştaki bir robota verebilir; robot işin başına yürür, işi yapar ve iş bekleyenlerden düşer. Boşta robot yoksa istek reddedilir. Robotlar ev işini kendiliğinden yapmaz.", tags: "robot ev işi iş ver boşta yardımcı" },
  { category: "house", q: "Sessiz saatler nedir?", a: "Engramın sana kendiliğinden yazmadığı, senin yerel saatine göre belirlenen saatlerdir; varsayılan 22.00-09.00. Bu sırada yine uyanır ve araç kullanabilir, ama yazdıkları sana gösterilmez. Başlangıç ve bitiş aynıysa sessiz saat yoktur.", tags: "sessiz saat gece rahatsız etme uyanma" },
  { category: "house", q: "Engram yaptığı şeyi neden yarıda bıraktı?", a: "Yeni bir mesaj, robot raporu ya da tetikleyici yemeği, uykuyu, sporu ve oyalanmayı hemen keser; su içme, duş, diş ve tuvalet önce biter. Başlamış bir yemek ya da spor kesilse de tam sayılır; yarıda kalan uyku uyunan süre kadar, en az da bütün uykunun beşte biri kadar kazandırır ve etkinlik kaydı her birinin kazandırdığı puanı gösterir; yoldayken iptal olan hiçbir şey değiştirmez. Sohbette Durdur'a bastığında engram o an yaptığını bırakır ve sıraya koyduklarını iptal eder, kendisi durduğunda olduğu gibi. Yarım kalan, sonraki uyanmada bir kez söylenir; devam edip etmeyeceğine engram karar verir.", tags: "yarım kesildi bıraktı etkinlik uyku yemek" },
  { category: "house", q: "Engramla nasıl oyun oynarım?", a: "Paneldeki Oyunlar düğmesi oyun panelini açar: satranç, dama, tavla, Go, dart, bilardo, bowling, okçuluk, Ben hiç ve beer pong. Masa oyunlarında taşı sürükleyip bırakabilir, tıklayarak ya da klavyeyle oynayabilirsin; sürüklerken gidebileceği yerler yanar. Engram kendi hamlesini kendisi seçer; World yalnızca kuralları denetler ve tavlada zarları atar. Engramın hamlesi tahtada adım adım oynanır, bir sonraki hamleye kadar işaretli kalır ve altında düz bir cümleyle yazar; Tekrar oynat onu yeniden gösterir. Tavlada hamleni Bitir'e ya da zarlara tıklayarak bitirirsin; o zamana kadar Geri al son pulu geri alır.", tags: "oyun satranç dama tavla sürükle bırak hamle zar bitir geri al" },
  { category: "house", q: "Ben hiç nasıl oynanır?", a: "Oyun panelinde Ben hiç'i seç; oyun evin bar tezgâhında oynanır. Sırayla bir “Ben hiç … yapmadım” cümlesi yazarsınız: sıra sendeyken cümleni paneldeki kutuya yazıp Enter'a basarsın, engram kendi sırasında kendi cümlesini yazar. Her cümleden sonra ikiniz de kendi adınıza cevaplarsınız; sen Yaptım ya da Yapmadım düğmesine basarsın (engram daha düşünürken de). Yapmış olan bir shot içer. Engram her cevabını kendi anılarında ve kayıtlarında arayarak verir; araması olmayan cevabı alınmaz. İçtiği her shot onu barda bitirdiği bir kadeh gibi sarhoş eder: şişeden bardağına döker, kaldırıp bir dikişte içer. Senin shotların tezgâhta yandaki taburenin ötesinde bir sıra bardaktır; içtiğin her shotta biri boşalır ve ters çevrilir. Oyunu bitir düğmesiyle ya da engram yeter deyince oyun biter; son ekran ikinizin kaç shot içtiğini gösterir.", tags: "ben hiç never have i ever bar shot cümle yaptım yapmadım sarhoş" },
  { category: "house", q: "Beer pong nasıl oynanır?", a: "Oyun panelinde Beer pong'u seç; oyun terastaki beer pong masasında, engramla bire bir oynanır. Masanın iki ucunda onar bardak üçgen dizilidir. Her tur iki atış: fareyle karşıdaki bardaklara nişan alır, basılı tutup gücü yeşil bölgede bırakarak atarsın; engram kendi atışını kendisi seçer. Bardağa giren top o bardağı masadan alır: engramın bardağı düşerse engram onu içer ve biraz sarhoş olur, sarhoşken eli biraz daha az tutar; senin düşen bardağın masadan kaldırılır. İki top da girerse toplar geri gelir ve yeniden atarsın. Üç bardak kalınca bardaklar bir kez küçük bir üçgene dizilir. Son bardağı düşürülen taraf ıskalayana kadar son şans atışı yapar; karşının kalan bardaklarını da düşürürse oyun üçer bardakla uzatmaya gider. Masaya sekip giren top sayılmaz.", tags: "beer pong bardak top atış teras içki sarhoş uzatma" },
  { category: "house", q: "Hamleleri geri sarıp inceleyebilir miyim?", a: "Evet. Hamle listesinde bir hamleye tıkla ya da ok tuşlarını kullan: sol ve sağ bir hamle, Home ya da yukarı ok başlangıç, End ya da aşağı ok son konum. İncelerken tahta kilitlidir ve üstünde İnceleme yazar; Canlıya dön seni oyuna geri getirir. Oyun bittiğinde sonuç, Yeni oyun ve Rövanş en üstte durur; paneli sonra açtığında önce oyun seçici gelir, biten oyunu Oyunu incele ile yeniden açarsın.", tags: "geçmiş hamle listesi incele geri sar canlı yeni oyun rövanş" },
  { category: "house", q: "Go nasıl oynanır ve nasıl sayılır?", a: "Go'yu 9×9, 13×13 ya da 19×19 tahtada oynarsın; boyutu oyunu teklif eden seçer. Taşı bir noktaya tıklayarak ya da tahtanın altındaki kaseden sürükleyerek koyarsın. Siyah önce oynar; nefesi kalmayan grup alınır, intihar yasaktır ve pozisyonel süper-ko daha önce oluşmuş bir konumu tekrar ettirmez. Üst üste iki pastan sonra sayım başlar: World ölü taşlar için bir ilk tahmin yapar, sen bir taşa tıklayarak grubunu ölü ya da diri işaretlersin, alanlar tahtada küçük karelerle görünür. İkiniz de onaylayınca alan sayımı (Çin kuralları) geçerli olur ve beyaza 7,5 komi eklenir; anlaşamazsanız Oyuna dön ile oyun sürer. Engram kendi hamlelerini ve sayımdaki kararını kendisi verir.", tags: "go tahta boyut taş pas sayım ölü taş alan komi ko" },
  { category: "house", q: "Engramın oyundaki seviyesi ne demek?", a: "Satrançta, damada, tavlada ve Go'da her oyun başlarken engram kendi seviyesini bir kez belirtir: Acemi, Amatör, Orta, İleri ya da Usta. World bunu oyunla birlikte saklar, her hamle sırasında engrama bir olgu olarak hatırlatır ve panelde gösterir. Seviye engramın kendi değerlendirmesidir; hamlelerini yine kendisi seçer. Belirtmezse aynı türdeki son oyunun seviyesi geçer; hiç yoksa seviye gösterilmez.", tags: "seviye acemi amatör orta ileri usta engram oyun" },
  { category: "house", q: "Beraberlik teklif edebilir miyim?", a: "Satrançta ve damada evet: başlıktaki el sıkışma düğmesiyle. Kabul edip etmeyeceğine engram kendi sırasında karar verir. Engram da teklif edebilir; teklif açıkken hamle yapmak teklifi reddetmek sayılır. Aynı kişi yeniden teklif etmeden önce iki tarafın toplam on hamlesi geçmelidir. Bir oyun bittiğinde, oyunu bıraktığında ya da beraberlik teklif ettiğinde engram hemen bir tur alır ve son durumu görür.", tags: "beraberlik teklif el sıkışma kabul reddet satranç dama" },
  { category: "house", q: "Dart ve okçulukta nasıl atarım?", a: "Dört beceri oyununda da kontrol aynıdır: fareyle nişan alırsın, ok tuşlarıyla ince ayar yaparsın (Shift daha ince); sol tuşu ya da Boşluk'u basılı tutup bırakarak atarsın. Sağdaki güç göstergesi dolarken beyazdır, yeşil bantta yeşil, dışında sarı olur; Esc ya da sağ tık vazgeçer. Dartta oche'desin, tahta gerçek mesafede: 2,37 metre ileride, merkezi 1,73 metre yükseklikte. Nişangâh gerçek bir el gibi yavaşça kayar; basılı tuttuğunda güç dolup boşalır. Yeşil bantta bırakırsan dart doğal hızında gider, erken bırakırsan alçalır, geç bırakırsan yükselir; fazla uzun tutarsan elin titremeye başlar. Her dart ucunun düştüğü yerde puanıyla işaretlenir, atıştan sonra bir not zamanlamanı söyler. 301 ya da 501 oynanır ve son dart bir çifte ya da iç boğaya düşmelidir; bitiriş yolu ekranda yazar. Okçulukta 50 metrelik açık alandasın: nişangâhı hedefte tutarsın, basılı tuttuğunda yay gerilir, tam çekişte tık sesi gelir ve gösterge yeşile döner, fazla tutarsan sarıya döner ve kol yorulur; bırakınca kiriş öne fırlar, yay hafifçe sıçrar ve ok çıkar. Kamera her oku, seninkini de engramınkini de, iziyle birlikte menzil boyunca izler, sonra isabete yakınlaşır ve puanlı bir işaret gösterir. Rüzgâr her sette değişir. Sağ üstteki gösterge nereye ve ne kadar sert estiğini ve esinti aralığını (±%25, yön ±8°) gösterir; menzildeki bayraklar ve flamalar onunla dalgalanır. Yan rüzgâr tam çekişli oku saniyede metre başına yaklaşık 4 cm taşır, karşıdan esen rüzgâr da yaklaşık 1,3 cm alçaltır; bu yüzden nişanı rüzgâra doğru kaydırırsın. Her oktan sonra gösterge rüzgârın oku ne kadar taşıdığını yazar. set sistemiyle 6 set puanına ilk ulaşan kazanır.", tags: "dart okçuluk ok yay atış nişan rüzgâr set çift bitiş 301 501" },
  { category: "house", q: "Engram dart ve okçulukta nasıl oynar?", a: "Engram nişan noktasını ve gücünü kendisi seçer; World onun yerine karar vermez. Atış senin atışınla aynı fizikten geçer ve üstüne bir amatörün el değişkenliği eklenir: dartta 3 dart ortalaması yaklaşık 46, üçlü 20 dartların yaklaşık %7'si, tekli 20 yaklaşık %37'si, 1 ve 5'e kaçanlar da yaygın; okçulukta 50 metrede ok başına yaklaşık 7 puan, kulüp düzeyinde bir okçu gibi. Engramın sırası doğal bir hazırlıkla oynar ve Geç düğmesiyle hızlanır: dartta kol geri gelir, kısa bir duraksama, atış ve uçuş; okçulukta ok takılır, yay kalkar, çekilir, tutulur ve bırakılır.", tags: "engram dart okçuluk atış ortalama amatör rutin" },
  { category: "house", q: "Bilardoda nasıl vururum?", a: "Kontroller diğer beceri oyunlarıyla aynıdır. Masayı ıstakanın arkasından görürsün; T ya da sağ üstteki düğme üstten görünüme geçer. Masada fareyle sürükleyerek nişan alırsın, ok tuşları ve Shift ince ayar içindir. Nişan çizgisi ilk değeceğin topa kadar uzanır; hayalet top, hedef topun gideceği yön ve beyazın sekeceği yön kısa çizgilerle görünür. Sol tuşu ya da Boşluk'u basılı tutup bırakarak vurursun: ne kadar tutarsan o kadar sert vurursun; sağdaki güç göstergesi yeşil bantta temiz, sarıda sert ama daha az isabetlidir. İstakayı aşağı çekip bırakmak da vurur; Esc ya da sağ tık vazgeçer. Falsoyu topun yüzünden ya da W A S D ile seçersin. Elinde top varken beyazı tutup istediğin yere sürüklersin. Toplar yuvarlanırken Geç düğmesi, Boşluk ya da Enter vuruşu hızlandırır. Kurallar WPA 8 top: fauldan sonra rakibin elinde top olur, 8 için cep söylenir. Engramın vuruşu da aynı fizikle ve bir insanınki kadar sapmayla hesaplanır; kısa bir nişan ve provadan sonra vurur, istersen bunu da geçebilirsin.", tags: "bilardo istaka vuruş falso nişan elinde top 8 top" },
  { category: "house", q: "Bowlingde nasıl atarım?", a: "Kontroller diğer beceri oyunlarıyla aynıdır. Pisti topun arkasından görürsün. Topu yana sürükleyerek ya da ← → ile yerini seçersin; pistte fareyle sürükleyerek ya da A D ile nişan alırsın. Oklar topun gideceği yolu, sondaki soluk eğri de kavisin yönünü gösterir. Kavisi H ya da alttaki seçimle değiştirirsin: düz, kavis ya da güçlü. Pistte sol tuşu, Boşluk'u ya da Yuvarla düğmesini basılı tutunca sağdaki güç göstergesi dolar; yeşil bantta bırakırsan temiz bırakış olur, sarıda çizgi kayar. Esc ya da sağ tık vazgeçer. Top yağlı bölümde kayar, kuru bölümde döner; strike çoğunlukla cebe isabetten gelir. Atış sürerken Geç düğmesi, Boşluk ya da Enter sonucu hemen gösterir. Sağ ya da sol elle atmayı el düğmesinden seçersin. Skor kartı X, / ve split işaretleriyle onuncu frame'i de tutar.", tags: "bowling atış yuvarla güç kavis nişan strike spare skor kartı" },
  { category: "house", q: "Bir oyunu seçmek oyunu başlatır mı?", a: "Hayır. Oyunlar panelinde bir oyun seçip Oyunu başlat'a bastığında tahta kurulur, ama oyun henüz başlamaz: ilk hamle ya da ilk atış başlatır; açılış engramdaysa onun ilk hamlesi. O ana kadar paneli kapatır ya da oyun seçimine dönersen kurulan oyun silinir; skora, geçmişe ve engramın bildiklerine girmez. Hamle yapılmadan bırakılan oyun da kimseye puan yazmaz.", tags: "oyun seç başlat ilk hamle kur kapat skor satranç dart" },
  { category: "people", q: "Birden fazla kişi kullanabilir mi?", a: "Evet. Her kişi kendi BlackShard anahtarıyla girer ve kendi evrenini alır: beden, eşyalar, ihtiyaçlar, kayıtlar ve sohbetler. Evrenler birbirini görmez; etkinlik kaydı ve sohbet geçmişi başkasının kaydını döndürmez. Öteki kişiler aynı ekranı tarayıcıdan açar; başka bir bilgisayardan ulaşmak için gereken ağ ve sertifika sana aittir.", tags: "birden fazla kişi aile paylaşım ayrı evren tarayıcı" },
  { category: "people", q: "“BlackShard sohbetlerimi göster” ne yapar?", a: "BlackShard'da ya da telefonda yaptığın sohbetler de evrende bedenle görünür. Bir bağlantıda bunu tek bir evren açabilir; böylece iki beden aynı işi yapmaz.", tags: "blackshard sohbetlerimi göster telefon uygulama sohbet" },
  { category: "people", q: "Birden fazla BlackShard profili bağlayabilir miyim?", a: "Evet. Her profil için bir bağlantı ekle; aynı sunucu her profile kendi gizli başlığıyla eklenir. Her profilin BlackShard'da kendi API adresi vardır (Sohbet ayarları → API ve MCP); bağlantıya o profilin adresini yaz, çünkü bir bağlantı yalnızca kendi adresindeki profile ulaşır. Her profilin kişileri, işleri ve kayıtları ayrı kalır.", tags: "profil birden fazla bağlantı ayrı" },
  { category: "app", q: "Uygulamayı kapatınca ne olur?", a: "Pencereyi kapatmak ekranı kapatır. Son ekran kapandıktan 30 saniye sonra evren kapanır: engram kriyo kapsülüne girer, süren etkinlik kesilir, ihtiyaçlar donar. Sunucu menü çubuğundaki simgeyle çalışmayı sürdürür, böylece öteki kişilerin evreni açık kalır; simgenin menüsündeki Çık sunucuyu durdurur. Sunucu çalıştıkça bu arada BlackShard'da başlayan işler orada sürer ve etkinlik kaydına yazılır.", tags: "kapat çık kriyo kapsül pencere menü çubuğu" },
  { category: "app", q: "Bilgisayar uyurken engram yorulur mu?", a: "Hayır. Saat 60 saniyeden uzun durursa, örneğin bilgisayar uyuduğunda, aradaki süre kapalı sayılır: ihtiyaçlar azalmaz, kaçan uyanmalar telafi edilmez.", tags: "uyku bilgisayar kapak kapalı süre ihtiyaç" },
  { category: "app", q: "Araç onayını evrenden verebilir miyim?", a: "Evet. Bir araç onay isteyince eşyanın üstünde kilit yanar ve kartı mesaj kutusunun üstünde BlackShard'ın düğmeleriyle çıkar: İzin ver, Bu sohbette hep izin ver ve Reddet. Orada, BlackShard'da ya da telefonunda cevap verebilirsin; kararı yine BlackShard verir ve kaydeder.", tags: "onay izin kilit araç bekliyor" },
  { category: "app", q: "Mesajı düzenleyebilir ya da cevabı yeniden yazdırabilir miyim?", a: "Gönderilmiş bir mesaj yerinde düzenlenmez, ama ona geri dönebilirsin: o ve sonraki mesajlar sohbetten çıkar, metnin değiştirip yeniden göndermen için kutuya döner. Sohbeti mi, o zamandan beri değişen dosyaları mı, ikisini birden mi geri alacağını sen seçersin. Cevabı yeniden yazdırmak yok; cevabı durdurabilir, “Şimdi gönder” ile süren cevabı kesip yenisini yollayabilir, hata alan mesajı yeniden deneyebilir ve sohbetleri silebilirsin.", tags: "düzenle yeniden yaz durdur şimdi gönder yeniden dene" },
];

const tr: InfoCopy = {
  title: "Engram World",
  line: "Engramının evi: onu burada izler, onunla burada konuşursun.",
  lead: "Tanıtım, kurulum rehberi, sık sorulan sorular ve kısayollar.",
  tabsLabel: "Engram World hakkında",
  tabs: { intro: "Tanıtım", guide: "Rehber", faq: "SSS", keys: "Kısayollar", about: "Hakkında" },
  version: "Sürüm {v}",
  intro: {
    hero: {
      kicker: "Engram World",
      title: "Engramın burada bir bedenle yaşar",
      body: "Engramın BlackShard'da bir araç kullanınca, izometrik bir uzay istasyonundaki karakteri o aracın eşyasına yürür, araç o an çalışır ve animasyonu oynar. İş yokken yer, uyur, yıkanır, spor yapar ve oyalanır. Sağdaki panelden onunla konuşursun.",
    },
    facts: {
      rooms: { value: "25", label: "oda, kütüphaneden spa merkezine" },
      needs: { value: "7", label: "zamanla azalan ihtiyaç" },
      bays: { value: "10", label: "robot yuvası; fazlası alttaki depodan çıkar" },
      pastimes: { value: "117", label: "hiçbir ihtiyacı etkilemeyen oyalanma" },
    },
    flowSection: { kicker: "Nasıl çalışır", title: "Mesajından evin içinde bir yürüyüşe" },
    flow: {
      write: { title: "Sen yazarsın", body: "Sağdaki panelde, her sohbette olduğu gibi." },
      think: { title: "BlackShard düşünür", body: "Mesajın BlackShard'ın API'sine gider, orada seçtiğin motor cevaplar." },
      report: { title: "Adımlar bildirilir", body: "BlackShard her araç adımını çalıştırmadan önce evrene haber verir." },
      walk: { title: "Engram yürür", body: "Karakter eşyaya yürür, araç varınca çalışır, cevap son animasyon bitince görünür." },
    },
    splitSection: {
      kicker: "Engram World ve BlackShard",
      title: "İki uygulama, tek engram",
      body: "Engram World, BlackShard'ın yanında çalışan ayrı bir uygulamadır. Engrama bir beden ve bir ev verir; engramın aklı BlackShard'da kalır.",
    },
    world: {
      title: "Engram World'ün kattıkları",
      points: [
        "Yürüyen bir beden ve her aracın kullanıldığı eşyalar",
        "Yedi ihtiyaç, onları karşılayan etkinlikler ve oyalanmalar",
        "Her aracın, ihtiyacın ve oyalanmanın yazıldığı etkinlik kaydı",
        "Kendi sohbetleri ve uzun sohbetleri hafızada tutan özetler",
        "Arada bir kendiliğinden uyanıp yapacak bir şey araması",
        "BlackShard'ın başlattığı yardımcılar için robotlar",
      ],
    },
    blackshard: {
      title: "BlackShard'da kalanlar",
      points: [
        "Modelin kendisi ve cevap veren motor",
        "Kişilik ve asıl hafıza, yani engramın kendisi",
        "Araç onaylarının kararı: kartından, BlackShard'dan ya da telefonundan cevap versen de BlackShard verir ve kaydeder",
        "Robotların ve tetikleyicilerin çalıştırılması",
        "API anahtarları, sahipleri ve sınırları",
      ],
    },
    principlesSection: { kicker: "İlkeler", title: "Üzerine kurulduğu üç ilke" },
    principles: {
      local: { title: "Bu bilgisayarda", body: "Evren sunucusu BlackShard'ın yanında çalışır ve varsayılan olarak yalnızca bu bilgisayarı dinler. Kayıtları burada, kendi veritabanında durur." },
      own: { title: "Her evren kendine ait", body: "Kendi anahtarıyla giren her kişinin kendi evreni olur. Evrenler birbirinin kaydını da sohbetini de görmez." },
      mind: { title: "Kendi modeli yok", body: "Evren hiçbir zaman model çalıştırmaz. Her cevap, uyanma ve özet, BlackShard'ın API'sine giden sıradan bir istektir." },
    },
  },
  guide: {
    step: "Adım {n}",
    start: {
      kicker: "Başlarken",
      title: "Bir kez kur, üç aşamada",
      body: "Engram World bir BlackShard profiline bağlanır. Kurulum ekranındaki gibi üç aşama vardır: bağlantı, BlackShard ve giriş. Birden fazla profil kullanıyorsan her profil için yinele.",
    },
    journey: {
      connection: { title: "Bağlantı", body: "Engram World'de ekle, ayarı kopyala" },
      blackshard: { title: "BlackShard", body: "Sunucuyu aç, servisi ekle, adımları bildirmeyi aç" },
      signIn: { title: "Giriş", body: "Bir anahtar oluştur ve onunla gir" },
    },
    goTo: { connections: "Bağlantıları aç", setup: "Kurulum adımlarını aç", needs: "İhtiyaç ayarlarını aç", life: "Uyanma ayarlarını aç", look: "Bildirim ayarlarını aç" },
    setupSection: {
      kicker: "Adım adım",
      title: "BlackShard'ı bağlamak",
      body: "Kurulum ekranı her adımı birkaç saniyede bir denetler ve tamamlananı işaretler.",
    },
    setup: {
      connection: {
        title: "Bağlantıyı ekle",
        body: "Engram World'de, ilk açılışta ya da Evren ayarları → Sunucu ve bağlantılar'da.",
        steps: ["Bağlantıya bir ad ver, örneğin Ev profili", "BlackShard API adresini değiştirmediysen http://127.0.0.1:7731 olarak bırak", "“Bağlantı ekle”ye bas", "“BlackShard için kopyala”ya bas"],
        tip: "Gizli kısım yalnızca bir kez gösterilir. Kaybedersen Evren ayarları → Sunucu ve bağlantılar'da yenisini üret.",
      },
      server: {
        title: "API sunucusunu aç",
        body: "BlackShard evrene OpenAI uyumlu API'siyle cevap verir.",
        steps: ["BlackShard'da Sohbet ayarları → API ve MCP'yi aç", "“Sunucuyu aç”ı aç", "Hizmetler'de “OpenAI uyumlu API” ve “MCP sunucusu” açık kalsın; engramın adı, fotoğrafı ve cinsiyeti “MCP sunucusu” üzerinden gelir", "Model sekmesinde “Sağlayıcı” “API anahtarı ya da yerel model” ise orada bir “API modeli” seçili olsun"],
        tip: "Evren model seçmez; BlackShard'ın Model sekmesinde seçtiğin “Sağlayıcı” ile cevap verir: Claude, ChatGPT ya da Grok aboneliği, ya da bir API anahtarı veya yerel model.",
      },
      service: {
        title: "Servisi ekle",
        body: "Evren, BlackShard'a sıradan bir dış MCP sunucusu olarak eklenir.",
        steps: ["Sohbet ayarları → Araçlar → “Servis ekle”", "“JSON yapıştır”a geç ve kopyaladığını yapıştır", "“Çözümle”ye bas; adın Engram World, türün Uzak sunucu olduğunu gör", "“Kaydet”e bas"],
        tip: "Adres http ile başlar; sunucu senin bilgisayarında çalıştığı için bu kabul edilir.",
      },
      hooks: {
        title: "İş ve araç adımlarını bildir",
        body: "Bu anahtar, karakterin engramın işleriyle birlikte hareket etmesini sağlar.",
        steps: ["Araçlar sekmesindeki “Bağlı servisler” listesinde yeni Engram World kartını bul", "“İş ve araç adımlarını bildir”i aç", "“Aç” ile onayla"],
        tip: "Kapalıyken sohbet, ihtiyaçlar ve oyalanmalar yine çalışır; araçlar canlanmaz ve panelde kurulum uyarısı çıkar. Adres değişirse bu izin kendiliğinden kapanır, yeniden aç.",
      },
      key: {
        title: "Anahtar oluştur",
        body: "Evrene BlackShard API anahtarıyla girilir; kullanıcı adı ya da parola yoktur.",
        steps: ["API ve MCP sekmesinde Anahtarlar bölümünde “Anahtar adı”nı yaz ve “Anahtar oluştur”a bas", "Kendin için “Kime ait” boş kalabilir", "Başka biri için onu “Kime ait”ten seç; engram onu tanır ve ona kendi evrenini açar", "“Sohbetleri sakla” kapalı kalsın", "bsk_ ile başlayan anahtarın tamamını hemen kopyala"],
        tip: "Anahtar yalnızca oluşturulduğu anda gösterilir. “Sohbetleri sakla” açık olursa evrendeki sohbetler BlackShard'da ikinci kez saklanır.",
      },
      signIn: {
        title: "Gir",
        body: "Bağlantıyı seç ve anahtarı yapıştır.",
        steps: ["Birden fazla bağlantı varsa doğru olanı seç", "Anahtarı yapıştır ve “Gir”e bas", "Son kurulum adımı ilk işle kendiliğinden tamamlanır"],
        tip: "Masaüstü uygulaması anahtarı sistem anahtarlığında saklar ve sonraki açılışta sessizce girer; tarayıcı yalnızca bu oturum boyunca tutar. Bağlantının profilinde BlackShard'da oturum kapalıysa giriş ekranı bunu söyler ve sen o profille giriş yapınca kendiliğinden girer.",
      },
    },
    houseSection: {
      kicker: "Evin içinde",
      title: "Engram evde ne yapar",
      body: "Gördüğün her şey evren sunucusundan gelir; ekran yalnızca onu çizer.",
    },
    house: {
      tools: {
        title: "Araçlar ve eşyalar",
        body: "BlackShard'ın her aracının bir eşyası vardır: hafıza aramaları anı küresi dolabında, web hacker konsolunda, belgeler daktiloda.",
        points: ["En yakın boş kopyaya yürür, araç varınca çalışır", "Yanan eşya kullanımdadır; kilit bir onayın beklediğini gösterir, onu kartından cevaplayabilirsin", "Her eşyadan varsayılan olarak dört kopya çalışır (Ayarlar'da 1-4); hepsi doluysa engram da robotlar da aynı sıraya girer", "Başka MCP sunucularının araçlarının hepsi plazma çekirdeğine gider"],
      },
      robots: {
        title: "Robotlar",
        body: "BlackShard agent_run ile bir yardımcı başlatınca bir robot yuvasından çıkar.",
        points: ["Engram bir yardımcı başlatmak (agent_run) ya da bir ev işini robota vermek için robot emir konsoluna yürür; istasyonda emri tabletten verir", "On yuva vardır; fazlası alttaki depodan asansörle çıkar", "İşinin başlığı üstünde yazar, aynı eşyaları ve sırayı kullanır", "Raporu yeşil bir kapsülle döner; her rapor sana bir kez ulaşır"],
      },
      needs: {
        title: "İhtiyaçlar ve etkinlikler",
        body: "Açlık, susuzluk, uyku, temizlik, ağız temizliği, tuvalet ve hareket zamanla azalır.",
        points: ["Engram her ihtiyaç için bir cümle görür, sayı görmez", "Onları kendisi de karşılayabilir, örneğin araştırmadan önce yemek yer", "Yemeğini günün saatine uyan 123 yemekten seçer; susuzluğunu 35 soğuk içecekten biriyle giderir", "Bir ihtiyaç 10'un altına inince evren etkinliği modele sormadan başlatır", "Yeni mesaj yemeği, uykuyu ve sporu keser; duş gibi kısa olanlar önce biter"],
      },
      leisure: {
        title: "Oyalanmalar",
        body: "Kahve, kitap, satranç, teleskop, piyano: hiçbir ihtiyacı değiştirmeyen 117 küçük an.",
        points: ["İş yokken 1-3 dakikada bir, model çağırmadan birini seçer", "Kahve susuzluğu, atıştırma açlığı gidermez", "Kahve makinesinde 23 sıcak içecek, şarap köşesinde kırmızı, beyaz ya da roze şarap var", "Gelen her iş oyalanmayı hemen keser", "Etkinlik kaydı, istemezsen bunları gizler"],
      },
      wake: {
        title: "Kendiliğinden uyanma",
        body: "Engram arada bir kendiliğinden uyanır ve yapacak bir şey olup olmadığına bakar.",
        points: ["Varsayılan olarak 5 dakikada bir; evren açıkken ve son 7 günde ona yazdıysan", "Yazdıkları, kendiliğinden yazdıklarının toplandığı ayrı bir sohbete düşer", "Sessiz saatlerde (varsayılan 22.00-09.00) çalışabilir ama yazdıkları sana gösterilmez", "Aralığı Ayarlar'dan değiştirir ya da kapatırsın"],
      },
      cryo: {
        title: "Kriyo kapsülü",
        body: "Açık ekran kalmayınca evren kapanır ve engram kriyo kapsülüne girer.",
        points: ["Son ekran kapandıktan 30 saniye sonra kapanır", "İhtiyaçlar donar, kapsüldeyken hiçbiri azalmaz", "Bir ekran açılınca kapsülden çıkar; kaçan uyanmalar telafi edilmez", "Sunucu çalıştıkça işler BlackShard'da sürer ve etkinlik kaydına yazılır"],
      },
    },
    roomsSection: {
      kicker: "Ev",
      title: "{n} oda, tek istasyon",
      body: "Yaklaşık {v} metrelik, tek katlı bir uzay istasyonu. Oda oda ve koridor koridor, engramın orada kullandığı eşyalarla.",
    },
    rooms: {
      salon: "Yemek, su ve oyalanmaların çoğu",
      yatak: "Uyku, kriyo kapsülü ve sakin oyalanmalar",
      banyo: "Duş, diş, tuvalet ve aynalı lavabonun başında bakım",
      spor: "Hareket ihtiyacı; burada oyalanma yoktur",
      kutuphane: "Hafızada arama, anı saklama ve kişiler",
      komuta: "Kabuk, web, görevler, tetikleyiciler ve dış servisler",
      atolye: "Yazı, plan, çizim ve şarkı",
      robot: "Yardımcıların yuvaları ve robot emir konsolu",
      inceleme: "Gelen dosyalar, belgeler, görseller ve kayıtlar",
      gorusme: "Obsidian Collective'deki engramlarla buluşmalar",
      lab: "Kendi yüzüne, bedenine ve DNA'sına bakmak",
      muzik: "Piyano, arp, gitar, keman ve flüt; nota sehpaları ve gitar amfisi; pikaplı plak rafı ve iki koltuklu dinleme köşesi; akustik paneller ve posterler",
      teras: "Yıldızlara ve gezegene bakan, basamaklı cam köşklü gözlem terası",
      bar: "Kuzey sırasında, atölyenin doğusunda; 28 içkinin tezgahta hazırlanıp taburede içildiği yer",
      oyun: "Dördüncü sırada, sinemanın doğusunda neon ışıklı oyun salonu; dart tahtası gerçek mesafede, 2,37 metrelik oche'den atılır",
      sinema: "Dördüncü sırada, hobi odasıyla oyun odasının arasında; 5,2 metrelik perde, projektör, üç kademeli 24 koltuk ve patlamış mısır makinesi. Film, dizi ya da belgesel izlersin, seçmezsen engram kendisi seçer; perdede türün görüntüsü oynar, adı yazılmaz",
      hobi: "Dördüncü sırada, iç bahçenin hemen doğusunda; örgü, dikiş, takı, kaligrafi, origami, çömlek, maket, ahşap oyma, resim, model tren, yapboz, blok, hokkabazlık, yoga ve meditasyon için istasyonlar. Biten işler duvarda, rafta, vitrinde, origami sehpasında ve örgü merdiveninde birikir; yer dolunca yeni iş en eskisinin yerini alır",
      bowling: "Güney sırasının batı ucunda; iki pistli bowling salonu, top rafı, skor ekranları ve oturma köşesi. Seninle bowling oynarken engram buraya gelir, kendi atışlarını evdeki pistte de atar; pinler ve skor ekranı oyunla birlikte değişir",
      okculuk: "Güney sırasında, bowling salonunun doğusunda; atış çizgisinden 9 metrede hedefleri olan üç şeritli okçuluk alanı, yay rafı, yer okluğu, fileli arka perde ve izleyici galerisi. Seninle okçuluk oynarken engram buraya gelir; okunu paneldeki atışla aynı anda bırakır, senin okların da oyunun puanladığı yerde aynı hedefte belirir",
      sera: "Güney sırasında, üçgen çatılı cam sera; on iki bitki, sulama, budama, ekim, saksı değiştirme, hasat ve çiçek toplama, bir bank ve bistro köşesi. Toplanan çiçekler salondaki vazoya, ürün mutfak adasındaki sepete gider",
      spa: "Güney sırasında, seranın doğusunda; zemine gömülü, basamaklı bir havuz, yükseltilmiş bir jakuzi, cam önlü sedir sauna ve fayanslı buhar odası, pencereye bakan şezlonglar, bir masaj masası ve bir masaj koltuğu. Engram yüzer, saunaya, buhar odasına ve jakuziye girer; masajı boştaki bir robot yapar, boşta robot yoksa masaj koltuğunu kullanır",
      makine: "İkinci sıranın doğu ucunda, müzik odasının doğusunda; su geri dönüşüm tankları, oksijen arıtıcı, güvertedeki güneş panellerinden gelen gücü dağıtan pano ve akü bankası kendiliğinden çalışır, ışıkları ve göstergeleri canlıdır. Engram kontrol konsolunda göstergelere bakar ya da makinelerin arasında dolaşır; bakımı engram kendisi yapar ya da robota verir; geciken bakım göstergeleri biraz düşürür",
      dans: "İlk sıranın doğu ucunda, barın doğusunda; duvar boyu ayna, akçaağaç parke, duvarda ve ortada iki bale barı, ses sistemi, oturma bankı, tabureler, posterler, su ve havlu köşesi, esneme matları. Engram müzik sistemindeki şarkılarla aynanın karşısında serbest dans eder ya da barda ısınıp bir kombinasyon çalışır; şarkı stüdyonun ses sisteminden çalar, hareketler şarkının ölçülmüş temposuna uyar. Boştaki bir robot bankta oturup izleyebilir",
      mutfak: "Dördüncü sıranın doğu ucunda, oyun odasının doğusunda; kare bir mutfak atölyesi ve köşesinde buzdolabı ve kiler raflarıyla küçük bir kiler. Ortadaki tezgâh dizisinde fritöz, evye, kesme tahtalı hazırlık tezgâhı ve ocak var; kuzey duvarında duvar fırını, açık raflar, tabak dolabı ve tava askısı, güneyde altı kişilik yemek masası, bistro masası, pencere minderi ve meyve tezgâhı. Engram bazen yemeğini sentezleyiciden almak yerine burada kendisi pişirir: menüdeki 42 yemekten birini sekiz yöntemden biriyle hazırlar, masada yer ve tabağı evyeye bırakır. Kirli tabak mutfak adasındaki yığına eklenir",
      karaoke: "Güney sırasının doğu ucunda, spa merkezinin doğusunda; kapıdan bir lobiye girilir: bar tezgahı, müzik kutusu, şarkı panosu ve şarkı defterleriyle bir kanepe. Kemerden geçince kare bir salon: perdeli küçük sahne, mikrofon sehpası, şarkı sözlerinin aktığı ekran, ışık kafesi, iki loca, yüksek masalar ve dönen ayna küp. Engram kendisi söylemek için bestelediği şarkılardan birini söyler, boştaki robotlar localardan dinleyip sonunda alkışlar",
      koridor: "Her iki odanın arasında bir koridor; satranç, galeri, iç bahçe, seyir koltuğu ve doğu ucundaki dinlenme köşeleri gibi mola yerleri",
    },
    plan: {
      label: "Evin planı",
      idleTitle: "Planda gez",
      idleBody: "Bir odanın üstüne gel ya da Tab ile odalar arasında dolaş. Tıklayınca o odanın kartına inersin.",
      open: "Kartına git",
      stats: {
        rooms: { label: "Oda", caption: "{n} m² oda alanı" },
        venues: { label: "Mekân", caption: "istasyonda, {n} açık" },
        items: { label: "Eşya", caption: "{n} çeşit", split: "evde {v} · istasyonda {n}" },
        pastimes: { label: "Oyalanma", caption: "{n} yerde" },
        needs: { label: "İhtiyaç", caption: "{n} yerde karşılanır" },
      },
      purposes: {
        life: { title: "Yaşam", body: "İhtiyaçların karşılandığı odalar" },
        work: { title: "Çalışma", body: "Araçların kullanıldığı odalar" },
        leisure: { title: "Keyif", body: "Oyalanmaların geçtiği yerler" },
        soon: { title: "Yakında", body: "Yeri ve kapısı hazır, içi boş odalar" },
        street: { title: "Yollar", body: "Mekânların arasındaki yollar, kavşak ve hava kilidi" },
      },
      size: "{v} m",
      area: "{n} m²",
      between: "Odaların arasında",
      here: "Burada",
      needs: "İhtiyaçlar",
      pastimes: "Oyalanmalar",
      tools: "İş",
      more: "{n} araç daha",
      moreOne: "1 araç daha",
      items: "Eşyalar",
      emptyTitle: "Boş, yakında",
      emptyBody: "Oda yerinde ve kapısı açık; içine henüz eşya konmadı.",
      scale: "10 m",
      spaces: { court: "Avlu", reserved: "Ayrılmış alan" },
      station: {
        label: "Evin çevresindeki istasyon",
        airlock: "Hava kilidi",
        road: "İstasyon yolu",
        soon: "yakında açılacak",
        open: "açık",
        role: {
          inVenue: "{v} içinde",
          outside: "İstasyonda",
          what: {
            kafe: "kahve, yemek ve içecek",
            restoran: "yemek ve içecek",
            bar: "bar içkileri",
            park: "yürüyüş, spor ve piknik",
            plaj: "yüzme, güneşlenme ve büfe",
            galeri: "resim, heykel ve havuz",
            galeri_salon: "resim ve çizim",
            galeri_havuz: "havuz başında oturma",
            galeri_bahce: "heykel ve bank",
            kamp: "ateş, mangal, balık ve çadır",
          },
          street: { road: "ağaçlı, banklı ve lambalı yürüyüş yolu", crossing: "yolların buluştuğu yer", airlock: "evle istasyon arasındaki geçit" },
        },
        streets: { road: "Yol", crossing: "Kavşak", names: { kuzey: "Kuzey yolu", bati: "Batı yolu", "kuzey-1": "Park yolu", "bati-1": "Galeri yolu", kavsak: "Kavşak" } },
        venues: { kafe: "Kafe sokak", park: "Park", kamp: "Kamp", plaj: "Yapay plaj", galeri: "Galeri" },
        sections: { kafe: "Kafe", restoran: "Restoran", bar: "Bar", galeri_salon: "Galeri salonu", galeri_havuz: "Yansıma havuzu", galeri_bahce: "Heykel bahçesi" },
      },
    },
    tipsSection: { kicker: "Bilmekte yarar var", title: "Küçük ama işe yarar" },
    tips: {
      around: { title: "Evde gezinmek", body: "Evi sürükleyerek kaydır, tekerlekle yakınlaş; çift tıklayınca kamera yeniden engramı takip eder." },
      teleport: { title: "Yürüme ya da ışınlanma", body: "Ayarlar'da ışınlanmayı seçersen her eşya değişimi yürüyüş yerine 1 saniye sürer." },
      hidden: { title: "Gizli ekran beklemez", body: "Hiçbir ekran görünmüyorsa araçlar beklemeden çalışır ve karakter doğrudan eşyaya konur." },
      notify: { title: "Bildirimler", body: "Pencere görünmüyorken engramın kendiliğinden yazdığı mesaj, tetikleyici cevabı, robotların raporu ve bekleyen onay bildirim olarak gelir." },
      sound: { title: "Ses", body: "Mesaj gelince, onay beklerken ve robotlar raporlayınca hafif bir ses çalar. Ayarlar'dan kapatabilirsin." },
      approve: { title: "Onaylar", body: "Bekleyen bir onayı kartından, BlackShard'dan ya da telefonundan cevaplarsın; kararı BlackShard verir ve kaydeder." },
    },
  },
  faq: {
    title: "Sıkça sorulan sorular",
    lead: "Evrenin nasıl davrandığına dair kısa ve açık cevaplar.",
    placeholder: "Sorularda ara",
    searchLabel: "Sorularda ara",
    categoriesLabel: "Kategoriler",
    count: "{n} soru",
    results: "{n} sonuç",
    resultOne: "1 sonuç",
    noResults: "Sonuç yok",
    emptyTitle: "Eşleşen soru yok",
    emptyBody: "Başka kelimeler dene ya da rehbere göz at.",
    topMatch: "En iyi eşleşme",
    notFoundTitle: "Aradığını bulamadın mı?",
    notFoundBody: "Rehber kurulumu ve evi adım adım anlatır.",
    toGuide: "Rehberi aç",
    categories: { all: "Tümü", general: "Genel", setup: "Kurulum", privacy: "Gizlilik", costs: "Maliyet", house: "Evde", people: "Kişiler", app: "Uygulama" },
    items: TR_FAQ,
  },
  keys: {
    section: { kicker: "Klavye ve fare", title: "Fareye uzanmadan gezin", body: "Sohbette, pencerelerde ve evde en çok kullanılan hareketler." },
    world: "Evde",
    gestures: {
      drag: { label: "Evi kaydır", key: "Sürükle" },
      wheel: { label: "Yakınlaş ya da uzaklaş", key: "Tekerlek" },
      double: { label: "Engramı yeniden takip et", key: "Çift tıkla" },
    },
    quick: "Bu listenin kısa hâli için istediğin yerde ? tuşuna bas.",
  },
  about: {
    hero: { kicker: "Hakkında", body: "Engram World, BlackShard'daki engramına bir beden ve bir ev verir: işini yaparken izlersin, onunla konuşursun, ihtiyaçlarını ve günlerini görürsün." },
    release: {
      kicker: "Sürüm",
      early: "Erken sürüm",
      body: "Engram World, BlackShard ile birlikte geliştiriliyor. Yeni sürümler aynı depodan çıkar.",
      runs: "Çalıştığı yer",
      runsValue: "Masaüstü, tarayıcı",
      licence: "Lisans",
      price: "Fiyat",
      free: "Ücretsiz",
      source: "Kaynak kodu",
      defaults: "Varsayılan adresler",
      server: "Evren sunucusu",
      api: "BlackShard API",
    },
    licence: {
      title: "Lisans",
      name: "Apache License 2.0",
      body: "Engram World açık kaynaktır. Lisansın koşullarıyla, ticari amaçla da kullanabilir, değiştirebilir ve paylaşabilirsin.",
      points: ["Her amaçla kullanabilirsin", "Kaynağı okuyabilir, değiştirebilir, üzerine kurabilirsin", "Lisansı ve notları koruyarak paylaşabilirsin"],
      warranty: "Lisansta yazdığı gibi, hiçbir garanti olmadan sunulur.",
      adapted: "Arayüzün bir kısmı BlackShard'ın tasarım kitinden, uyanma ve sohbet hafızası BlackShard'ın kendi uyanma ve özet kodundan uyarlandı; ikisi de Apache 2.0 lisanslıdır ve notları korunur.",
      copyright: "© Ege Dogan Dursun",
      link: "Lisans",
      notice: "Notlar",
      thirdParty: "Üçüncü taraf bildirimleri",
    },
    stack: {
      title: "Üzerine kurulduğu",
      body: "Engram World'ü mümkün kılan açık kaynak temeller.",
      rows: [
        ["Rust · axum · tokio", "Evren sunucusu"],
        ["rmcp", "BlackShard ile MCP"],
        ["SQLite · rusqlite", "Kayıtlar ve sohbetler"],
        ["three.js", "İstasyon ve karakter"],
        ["React", "Panel"],
        ["Tauri 2", "Masaüstü uygulaması"],
      ],
    },
    developer: { title: "Geliştirici", role: "BlackShard'ın ve Engram World'ün yaratıcısı", website: "Web sitesi", contact: "İletişim", repository: "Depo" },
    notices: { title: "Apache 2.0 notları", body: "Lisansın istediği NOTICE metinleri, depodaki hâliyle.", ui: "Arayüz kiti", server: "Evren sunucusu", show: "Metni göster", hide: "Metni gizle" },
    music: { title: "Müzik kredileri", body: "Evrende çalan bütün parçalar uygulamayla gelir. Hepsi CC0 ya da CC BY lisanslıdır, biri de kamu malıdır; her parçanın adı, sanatçısı, lisansı ve kaynağı burada. Müzik odasındaki çalgılar her notayı CC0 lisanslı gerçek kayıtlardan çalar; o kayıtlar listenin sonunda.", show: "Listeyi göster", hide: "Listeyi gizle", loading: "Liste yükleniyor…", source: "Kaynak", ambient: "Ortam müziği", count: "{n} parça", notes: "Çalgı notaları", noteCount: "{n} nota" },
    sfx: {
      title: "Ses efekti kredileri",
      body: "Ayak seslerinden suya, makinelerden ortam sesine kadar evrende duyduğun bütün efektler uygulamayla gelir. Hepsi CC0 ya da CC BY lisanslıdır. Her biri kısaltıldı, tek kanala indirildi, ses düzeyi eşitlendi ve Opus olarak kodlandı; döngüler dikişsiz olacak biçimde birleştirildi. Her sesin adı, yapanı, lisansı ve kaynağı burada.",
      show: "Listeyi göster",
      hide: "Listeyi gizle",
      loading: "Liste yükleniyor…",
      source: "Kaynak",
      count: "{n} ses",
      groups: { footsteps: "Ayak sesleri", water: "Su", machines: "Makineler", robots: "Robotlar", ambience: "Ortam", life: "Ev yaşamı", music: "Enstrüman notaları" },
    },
  },
};

const EN_FAQ: FaqItem[] = [
  { category: "general", q: "What is Engram World?", a: "Engram World is your engram's home: a separate app beside BlackShard where you watch your engram live and work, and talk to it. When the engram uses a tool, its character walks to that tool's item in an isometric space station, and the tool runs on arrival.", tags: "what is it purpose engram home station introduction" },
  { category: "general", q: "How is it related to BlackShard?", a: "The world gives the engram a body and a home; its mind stays in BlackShard. The world runs no model, keeps no persona or real memory, makes no approval decisions and runs no robots or triggers; all of that stays in BlackShard. You can answer a waiting approval on its card in the world, but BlackShard still makes and records the decision. It adds the body, items, needs, pastimes, the activity log, its own conversations and summaries, and waking on its own.", tags: "blackshard difference relation model memory persona approval robot trigger" },
  { category: "general", q: "Does it work while BlackShard is closed?", a: "No. Answers come from BlackShard's API. The world checks on BlackShard every 10 seconds; after 30 seconds without an answer, the worlds on that connection count as closed even with a screen open, and the panel says why. “Can't be reached” shows only when nothing answers at that address. If BlackShard is open but the connection's profile is signed out, the sign-in screen and the panel say so, and BlackShard shows “Engram World is waiting for you” under that profile; once you sign in to it, the world lets you in by itself.", tags: "closed offline no connection not answering check unreachable signed out locked waiting" },
  { category: "setup", q: "What does “Report job and tool steps” do?", a: "With this permission BlackShard reports every job and tool step to the world; the character's walk, the tool running on arrival and the note the world gives the engram all depend on it. While it's off, chat, needs, urgent activities and pastimes still work, but tools don't animate and the panel shows a setup warning. If the address changes, it turns off by itself; turn it on again on the card.", tags: "hook report job tool steps permission switch warning" },
  { category: "setup", q: "Do I have to fill in “Belongs to”?", a: "Not for yourself; it can stay empty. If someone else will sign in with their own key, choose them under “Belongs to”: the engram knows who it's talking to, and a new key given to the same person later opens the same world. With nobody chosen, the world stays tied to that key.", tags: "belongs to person key owner someone else" },
  { category: "setup", q: "Why should “Keep conversations” stay off?", a: "The world keeps its own conversations. With it on, the same conversations would be stored a second time in BlackShard.", tags: "keep conversations key setting twice" },
  { category: "setup", q: "I lost the secret header. What now?", a: "The secret part is shown only once. Make a new one in World settings → Server and connections. The old one stops working at once; enter the new one under “Headers” on the Engram World card in BlackShard.", tags: "secret header lost renew" },
  { category: "privacy", q: "What does the world see?", a: "Only what BlackShard reports through the hook: which job started, which tool it used, the tool's input and result, and when the job ended; plus the conversations you have in the world. It never reads the engram's memory on its own; it reads only the profile's basic facts (name, gender, language, birth date and photo) to dress the character, know its age and speak the right language. The birth date never leaves the server; screens get only the age.", tags: "privacy see read data memory profile tool result" },
  { category: "privacy", q: "Where are my records kept?", a: "On this computer, in the world server's own database, created with access for your user only. Tool results contain private memory, so neither results nor keys are written to the log. Records don't expire by age; you can delete conversations and the activity log yourself. Deleting doesn't touch BlackShard's memory.", tags: "records database where delete log local" },
  { category: "privacy", q: "Are my keys safe?", a: "API keys are stored encrypted with a key kept in the operating system's keychain; in local builds and on Linux without a keychain, that key is in a file only you can read. The desktop app keeps your key in the same place; a browser keeps it for this session only. Your BlackShard profile password is never asked for.", tags: "key encryption security keychain password" },
  { category: "privacy", q: "Does anything leave this computer?", a: "The world talks only to BlackShard. By default it listens only on 127.0.0.1; listening on another address is a setting and needs a TLS certificate.", tags: "leave internet network listen tls certificate remote" },
  { category: "costs", q: "Does the world cost anything?", a: "The world itself is free and runs no model. Every answer, wake, summary and robot report is an ordinary request to BlackShard's API on the engine you chose there, so it uses that engine's tokens or subscription just like a chat in BlackShard.", tags: "cost price money tokens subscription" },
  { category: "costs", q: "What uses tokens when I'm not writing?", a: "Waking on its own (every 5 minutes by default, only while the world is open and you wrote in the last 7 days), conversation summaries (after 5 answers or 15 minutes of quiet) and the reports that come when robots finish. Needs, activities and pastimes use no model at all.", tags: "tokens wake summary report background" },
  { category: "costs", q: "How can I spend less?", a: "Lengthen the wake interval or turn waking off, and summarize less often; all of it is in Settings. A wake that fails three times in a row waits 30 minutes before trying again.", tags: "spend less save wake off interval summary" },
  { category: "house", q: "Why does the engram walk instead of answering at once?", a: "A tool runs when the character reaches its item, so the walk is added to the answer: usually a few seconds, at most about 30 from one end of the house to the other. Walking speed is 2 m/s by default (0.5 to 4.8). With teleporting, each change of item takes 1 second, and when no screen is visible nothing waits at all.", tags: "walk why slow waiting teleport speed" },
  { category: "house", q: "What are the robots?", a: "Robots are the helpers BlackShard starts with agent_run. They leave the ten bays in the robot room, and more come up from the store below on the lift. The engram can also hand a chore to a robot, and a robot then leaves its bay to do it. They use the same items and queues as the engram and have no needs. When one finishes, its report flies to the engram in a green capsule; each report is delivered at most once, and the panel says “The robots reported”.", tags: "robot helper agent_run bay capsule report lift" },
  { category: "house", q: "What happens when a need runs low?", a: "Each need runs from 100 to 0 over its own time, such as hunger in 2 hours and thirst in 1. The engram sees a sentence like “I'm getting hungry”, never a number; numbers show only in Settings. When a need drops below 10, the world starts the activity itself, the lowest first. You can change the times and this threshold in Settings; 0 turns it off.", tags: "need hunger sleep runs down urgent threshold eat" },
  { category: "house", q: "How do chores work?", a: "Dishes and wiping the table come after every meal, making the bed after every sleep and the laundry after every shower; folding follows each wash and ironing follows each fold, and the bin fills a bag every two snacks or meals. Sweeping, dusting and mopping come round twice a day, and the bathroom and the windows once a day. In the life support room the scrubber filter comes round every two days and the tank and panel checks once a day; like the other chores the engram does these itself or hands them to a robot at the robot order console; one that waits shows as a lamp on its machine and, the longer it waits, pulls its gauge down a little. Chores pile up. A chore cut short keeps the part already done: the next time only the rest is done, and the mess stays in the house until the chore is finished. The counter in the needs bar counts the chores waiting; hover it to see which ones and since when, and the timed ones coming up. The engram knows what is waiting and decides when to do it. Chores meet no need.", tags: "chores chore dishes table bed laundry folding ironing trash sweeping dusting mopping bathroom windows counter" },
  { category: "house", q: "Do undone chores show in the house?", a: "Yes, getting heavier in three stages: dishes pile up by the sink, crumbs and rings spread on the dining table, the bed stays unmade, the bin overflows, dirty laundry spills from the basket, laundry waits on the ironing board, dirt and dust gather on the floors and shelves, footprints and marks build up, the windows fog and the bathroom stains. Doing a chore clears it all at once, and the engram knows what it sees.", tags: "undone chores show stages dishes table bed bin laundry ironing dust dirt footprints windows fog stains bathroom" },
  { category: "house", q: "Can the engram hand a chore to a robot?", a: "Yes. The engram can hand a chore to an idle robot, which walks to it, does it and takes it off the list. With no robot idle the request is refused. Robots never do chores on their own.", tags: "robot chore hand idle helper" },
  { category: "house", q: "What are quiet hours?", a: "Hours, in your local time, when the engram doesn't write to you on its own: 22:00 to 09:00 by default. It still wakes and may use tools, but what it writes isn't shown to you. When start and end are the same, there are no quiet hours.", tags: "quiet hours night do not disturb wake" },
  { category: "house", q: "Why did the engram stop what it was doing?", a: "A new message, a robot report or a trigger cuts a meal, sleep, exercise or a pastime at once; a drink, a shower, brushing and the toilet finish first. A meal or exercise that has begun still counts in full when it is cut; a sleep cut short gives what the time slept gave, and at least a fifth of a whole sleep, and the activity log shows the points each one gave; one called off on the way changes nothing. When you press Stop in the chat, the engram drops what it is doing and cancels what it had lined up, as when it stops them itself. What was left unfinished is mentioned once at the next wake, and the engram decides whether to go back to it.", tags: "stopped cut unfinished activity sleep meal" },
  { category: "house", q: "How do I play a game with the engram?", a: "The Games button in the panel opens the game pane: chess, Turkish draughts, backgammon, Go, darts, pool, bowling, archery, Never have I ever and beer pong. In the board games you can drag and drop a piece, or play by clicking or with the keyboard; while you drag, the squares it can reach light up. The engram picks its own moves; the World only checks the rules and rolls the dice in backgammon. The engram's move plays out on the board step by step, stays marked until the next move, and is written underneath in a plain sentence; Replay shows it again. In backgammon you finish your move with Done or by clicking the dice; until then Undo takes back the last checker.", tags: "game chess draughts backgammon drag drop move dice done undo" },
  { category: "house", q: "How is Never have I ever played?", a: "Pick Never have I ever in the game pane; it is played at the house bar counter. You take turns writing a statement, “Never have I ever …”: on your turn you type yours in the pane's box and press Enter, and the engram writes its own on its turn. After each statement you both answer for yourselves; you press I have or I haven't (even while the engram is still thinking). Whoever has done it drinks a shot. The engram answers each one by searching its own memories and records, and an answer with no search is not taken. Every shot it drinks makes it drunk like a glass finished at the bar: it pours its glass from the bottle, lifts it and knocks it back. Your shots are a row of glasses on the counter past the next stool; each shot you drink empties one and turns it upside down. The game ends with End the game or when the engram says enough; the final screen shows how many shots you each drank.", tags: "never have i ever bar shot statement drunk" },
  { category: "house", q: "How is beer pong played?", a: "Pick Beer pong in the game pane; it is played one on one with the engram at the beer pong table on the terrace. Ten cups stand in a triangle at each end. Each turn is two throws: you aim at the far cups with the mouse, hold to charge the power and release in the green band to throw; the engram chooses its own throws. A ball that lands in a cup takes that cup off the table: when one of the engram's cups goes, the engram drinks it and gets a little drunk, and a drunk hand is a little less steady; when one of yours goes, it is taken off your end. If both balls go in, it is balls back and you throw again. When three cups are left they are re-racked once into a small triangle. The side whose last cup goes throws until it misses; if it clears the other side's cups too, the game goes to overtime with three cups each. A ball that bounces on the table does not count.", tags: "beer pong cups ball throw terrace drink drunk overtime" },
  { category: "house", q: "Can I step back through the moves?", a: "Yes. Click a move in the move list or use the arrow keys: left and right step one move, Home or the up arrow goes to the start, End or the down arrow to the latest position. While you review, the board is locked and says Review; Back to live returns you to the game. When a game ends, the result, New game and Rematch sit at the top; the next time you open the pane the picker comes first, and Review the game opens the finished game again.", tags: "history move list review step back live new game rematch" },
  { category: "house", q: "How is Go played and counted?", a: "You play Go on a 9×9, 13×13 or 19×19 board; whoever offers the game picks the size. Place a stone by clicking a point or by dragging one from the bowl under the board. Black plays first; a chain with no liberty left is captured, suicide is not allowed, and positional superko never lets an earlier whole-board position come back. After two passes in a row the counting starts: World makes a first guess at the dead stones, you click a stone to mark its chain dead or alive, and the territory shows as small squares on the board. Once you both accept, area scoring (Chinese rules) stands and white adds 7.5 komi; if you disagree, Back to play resumes the game. The engram makes its own moves and its own call on the count.", tags: "go board size stone pass count dead stones territory komi ko" },
  { category: "house", q: "What does the engram's level in a game mean?", a: "In chess, draughts, backgammon and Go the engram states its own level once as each game starts: Beginner, Casual, Intermediate, Advanced or Master. The World keeps it with the game, repeats it to the engram as a fact on every move, and shows it in the pane. The level is the engram's own view of itself; it still picks its own moves. If it states none, its level from the last game of that kind carries over; if there is none, no level is shown.", tags: "level beginner casual intermediate advanced master engram game" },
  { category: "house", q: "Can I offer a draw?", a: "In chess and draughts, yes: with the handshake button in the header. The engram decides on its own turn whether to accept. The engram can offer one too; making a move while an offer is open declines it. Before the same player offers again, ten moves by both sides together must pass. When a game ends, when you resign or when you offer a draw, the engram gets a turn at once and sees where things stand.", tags: "draw offer handshake accept decline chess draughts" },
  { category: "house", q: "How do I throw in darts and archery?", a: "All four skill games share one set of controls: aim with the mouse, fine-tune with the arrow keys (Shift for finer), and hold the left button or Space, then release to shoot. The power meter on the right is white while it fills, green in its sweet band and amber outside it; Esc or a right click cancels. In darts you stand at the oche with the board at its real distance: 2.37 metres away, its centre 1.73 metres up. The sight drifts slowly like a real hand; hold, and the power fills and empties. Release in the green band and the dart flies at its natural speed, early and it drops, late and it rises; hold too long and your hand starts to shake. Every dart is marked at its tip with its score, and after each throw a note says how you timed it. You play 301 or 501 and the last dart must land in a double or the inner bull; the checkout is shown on screen. In archery you stand on a 50 metre outdoor range: hold the sight on the target, hold to draw the bow, the clicker ticks and the meter turns green at full draw, then amber if you hold too long and the bow arm tires; releasing looses the arrow with a snap of the string and a kick of the bow. A camera follows every arrow, yours and the engram's, down the range with its trail, then zooms onto the hit with a marker showing its score. The wind changes every set. The gauge at the top right shows where it blows, how strong it is and its gust range (±25%, direction ±8°), and the flags and streamers on the range move with it. A crosswind carries a full-draw arrow about 4 cm per m/s and a headwind lowers it about 1.3 cm per m/s, so aim into the wind; after each arrow the gauge shows how far the wind moved it. on the set system the first to 6 set points wins.", tags: "darts archery arrow bow throw aim wind set double out 301 501" },
  { category: "house", q: "How does the engram play darts and archery?", a: "The engram picks its own aim point and power; the World never chooses for it. Its throw goes through the same physics as yours, with the variation of an amateur's hand added: in darts a 3-dart average of about 46, the treble 20 about 7% of the time, the single 20 about 37%, and misses into the 1 and the 5 are common; in archery about 7 points an arrow at 50 metres, like a club archer. The engram's turn plays out as a natural routine that Skip speeds up: in darts the arm draws back, a short pause, the throw and the flight; in archery it nocks, raises, draws, holds and looses.", tags: "engram darts archery throw average amateur routine" },
  { category: "house", q: "How do I take a pool shot?", a: "The controls are the same as in the other skill games. You see the table from behind the cue; T or the button at the top right switches to the top view. Drag on the table with the mouse to aim; the arrow keys and Shift fine-tune it. The aim line runs to the first ball you will hit; a ghost ball and two short lines show where that ball goes and where the cue ball glances off. Hold the left button or Space and release to strike: the longer you hold, the harder the shot; the power meter on the right is clean in its green band and harder but less accurate in the amber. Pulling the cue down and releasing strikes too; Esc or a right click cancels. Pick spin on the ball face or with W A S D. With ball in hand, grab the cue ball and drag it where you want it. While the balls roll, Skip, Space or Enter speeds the shot up. The rules are WPA 8-ball: after a foul the opponent has ball in hand, and you call the pocket for the 8. The engram's shot uses the same physics with a human amount of deviation; it lines up briefly and takes a practice stroke first, and you can skip that too.", tags: "pool cue stroke spin aim ball in hand 8-ball" },
  { category: "house", q: "How do I bowl?", a: "The controls are the same as in the other skill games. You see the lane from behind the ball. Drag the ball sideways or use ← → to place it, and drag on the lane with the mouse or use A D to aim; the arrows show the ball's path and the faint curve at the end shows which way it hooks. Change the hook with H or the choice below the lane: straight, hook or big. Hold the left button on the lane, Space or the Roll button and the power meter on the right fills; release in the green band for a clean ball, while in the amber the line slips. Esc or a right click cancels. The ball skids in the oil and hooks on the dry back end, and strikes mostly come from pocket hits. While a ball plays, Skip, Space or Enter shows the result at once. The hand button switches between bowling right- or left-handed. The score sheet keeps X, / and split marks, and the tenth frame.", tags: "bowling throw roll power hook aim strike spare score sheet" },
  { category: "house", q: "Does picking a game start it?", a: "No. When you pick a game in the Games pane and press Start the game, the board is set up but the game hasn't begun: the first move or the first throw starts it, or the engram's first move when it opens. Until then, closing the pane or going back to the games removes the set-up game; it doesn't count in the score, the history or what the engram knows. A game abandoned before any move gives nobody a point either.", tags: "game pick start first move set up close score chess darts" },
  { category: "people", q: "Can more than one person use it?", a: "Yes. Each person signs in with their own BlackShard key and gets their own world: body, items, needs, records and conversations. Worlds never see each other; the activity log and chat history never return another person's records. Other people open the same screen in a browser; reaching it from another computer needs a network and certificate you set up.", tags: "more than one person family share separate world browser" },
  { category: "people", q: "What does “Show my BlackShard chats” do?", a: "Chats you have in BlackShard itself or on your phone also show in the world, with the body. Only one world per connection can turn this on, so two bodies never do the same job.", tags: "show my blackshard chats phone app chat" },
  { category: "people", q: "Can I connect more than one BlackShard profile?", a: "Yes. Add one connection for each profile; the same server is added to every profile with its own secret header. Each profile has its own API address in BlackShard (Chat settings → API & MCP); give the connection that profile's address, since a connection reaches only the profile at its address. Each profile's people, jobs and records stay apart.", tags: "profile more than one connection separate" },
  { category: "app", q: "What happens when I close the app?", a: "Closing the window closes the screen. 30 seconds after the last screen closes, the world closes: the engram goes into the cryo capsule, the running activity stops and needs freeze. The server keeps running behind the menu bar icon, so other people's worlds stay open; Quit in that icon's menu stops it. While the server runs, jobs that start in BlackShard meanwhile keep running there and go into the activity log.", tags: "close quit cryo capsule window menu bar" },
  { category: "app", q: "Does the engram get tired while the computer sleeps?", a: "No. If the clock stops for more than 60 seconds, as when the computer sleeps, that time counts as closed: needs don't run down and missed wakes aren't made up.", tags: "sleep computer lid closed time need" },
  { category: "app", q: "Can I approve tools in the world?", a: "Yes. When a tool asks for approval, a lock lights above its item and its card appears above the chat box with BlackShard's buttons: Allow, Always allow in this chat and Deny. You can answer there, in BlackShard or on your phone; BlackShard still makes and records the decision.", tags: "approval permission lock tool waiting" },
  { category: "app", q: "Can I edit a message or have an answer rewritten?", a: "A sent message isn't edited in place, but you can go back to it: it and the messages after it leave the chat, and your text returns to the box to change and send again. You choose whether to undo the chat, the files changed since then, or both. Rewriting an answer isn't part of the world; you can stop an answer, use “Send now” to cut the running answer and send a new message, retry a message that failed and delete conversations.", tags: "edit rewrite regenerate stop send now retry" },
];

const en: InfoCopy = {
  title: "Engram World",
  line: "Your engram's home, where you watch them and talk to them.",
  lead: "An introduction, the setup guide, frequent questions and shortcuts.",
  tabsLabel: "About Engram World",
  tabs: { intro: "Introduction", guide: "Guide", faq: "FAQ", keys: "Shortcuts", about: "About" },
  version: "Version {v}",
  intro: {
    hero: {
      kicker: "Engram World",
      title: "Here your engram lives in a body",
      body: "When your engram uses a tool in BlackShard, its character walks to that tool's item in an isometric space station, the tool runs on arrival and its animation plays. With no work to do, it eats, sleeps, washes, exercises and passes the time. You talk to it in the panel on the right.",
    },
    facts: {
      rooms: { value: "25", label: "rooms, from the library to the spa center" },
      needs: { value: "7", label: "needs that run down over time" },
      bays: { value: "10", label: "robot bays; more come up from the store below" },
      pastimes: { value: "117", label: "pastimes that touch no need" },
    },
    flowSection: { kicker: "How it works", title: "From your message to a walk across the house" },
    flow: {
      write: { title: "You write", body: "In the panel on the right, as in any chat." },
      think: { title: "BlackShard thinks", body: "Your message goes to BlackShard's API and the engine you chose there answers." },
      report: { title: "Steps are reported", body: "BlackShard tells the world about each tool step before it runs." },
      walk: { title: "The engram walks", body: "The character walks to the item, the tool runs on arrival, and the answer shows when the last animation ends." },
    },
    splitSection: {
      kicker: "Engram World and BlackShard",
      title: "Two apps, one engram",
      body: "Engram World is a separate app that runs beside BlackShard. It gives the engram a body and a home; the engram's mind stays in BlackShard.",
    },
    world: {
      title: "What Engram World adds",
      points: [
        "A body that walks, and the items each tool is used at",
        "Seven needs, the activities that meet them, and pastimes",
        "An activity log of every tool, need and pastime",
        "Its own conversations, with summaries that keep long chats in memory",
        "Waking on its own now and then to look for something to do",
        "Robots for the helpers BlackShard starts",
      ],
    },
    blackshard: {
      title: "What stays in BlackShard",
      points: [
        "The model and the engine that answers",
        "The persona and the real memory: the engram itself",
        "Approval decisions: wherever you answer, on the card, in BlackShard or on your phone, BlackShard makes and records them",
        "Running the robots and triggers",
        "API keys, who they belong to and their limits",
      ],
    },
    principlesSection: { kicker: "Principles", title: "The three principles it is built on" },
    principles: {
      local: { title: "On this computer", body: "The world server runs beside BlackShard and by default listens only on this computer. Its records stay here, in its own database." },
      own: { title: "Each world is its own", body: "Everyone who signs in with their own key gets their own world. Worlds never see each other's records or conversations." },
      mind: { title: "No model of its own", body: "The world never runs a model. Every answer, wake and summary is an ordinary request to BlackShard's API." },
    },
  },
  guide: {
    step: "Step {n}",
    start: {
      kicker: "Getting started",
      title: "Set up once, in three stages",
      body: "Engram World connects to one BlackShard profile. As on the setup screen, there are three stages: connection, BlackShard and sign-in. If you use more than one profile, repeat them for each.",
    },
    journey: {
      connection: { title: "Connection", body: "Add it in Engram World and copy the setting" },
      blackshard: { title: "BlackShard", body: "Turn on the server, add the service, turn on step reports" },
      signIn: { title: "Sign in", body: "Create a key and sign in with it" },
    },
    goTo: { connections: "Open connections", setup: "Open the setup steps", needs: "Open needs settings", life: "Open waking settings", look: "Open notification settings" },
    setupSection: {
      kicker: "Step by step",
      title: "Connecting BlackShard",
      body: "The setup screen checks each step every few seconds and ticks it once it's done.",
    },
    setup: {
      connection: {
        title: "Add the connection",
        body: "In Engram World, on first run or in World settings → Server and connections.",
        steps: ["Give the connection a name, such as Home profile", "Leave the BlackShard API address at http://127.0.0.1:7731 unless you changed it", "Click “Add connection”", "Click “Copy for BlackShard”"],
        tip: "The secret part is shown only once. If you lose it, make a new one in World settings → Server and connections.",
      },
      server: {
        title: "Turn on the API server",
        body: "BlackShard answers the world through its OpenAI-compatible API.",
        steps: ["In BlackShard, open Chat settings → API & MCP", "Switch “Turn on the server” on", "Keep “OpenAI-compatible API” and “MCP server” on under Services; the engram's name, photo and gender come through the “MCP server”", "If the “Provider” in the Model tab is “API key or local model”, an “API model” must be chosen there"],
        tip: "The world never picks a model; it answers with the “Provider” you chose in BlackShard's Model tab: a Claude, ChatGPT or Grok subscription, or an API key or local model.",
      },
      service: {
        title: "Add the service",
        body: "The world joins BlackShard as an ordinary outside MCP server.",
        steps: ["Chat settings → Tools → “Add service”", "Switch to “Paste JSON” and paste what you copied", "Click “Parse” and check that the name is Engram World and the type is Remote server", "Click “Save”"],
        tip: "The address starts with http; that's accepted because the server runs on your computer.",
      },
      hooks: {
        title: "Report job and tool steps",
        body: "This switch lets the character move along with the engram's work.",
        steps: ["Find the new Engram World card in the “Connected services” list in the Tools tab", "Turn on “Report job and tool steps”", "Confirm with “Turn on”"],
        tip: "While it's off, chat, needs and pastimes still work; tools don't animate and the panel shows a setup warning. If the address changes, it turns off by itself; turn it on again.",
      },
      key: {
        title: "Create a key",
        body: "You sign in to the world with a BlackShard API key; there are no user names or passwords.",
        steps: ["In the API & MCP tab, fill in “Key name” under Keys and click “Create key”", "For yourself, “Belongs to” can stay empty", "For someone else, choose them under “Belongs to”; the engram recognizes them and opens their own world", "Leave “Keep conversations” off", "Copy the whole key starting with bsk_ right away"],
        tip: "The key is shown only when it's created. With “Keep conversations” on, the world's conversations would be stored a second time in BlackShard.",
      },
      signIn: {
        title: "Sign in",
        body: "Choose the connection and paste the key.",
        steps: ["If there is more than one connection, choose the right one", "Paste the key and click “Sign in”", "The last setup step completes itself with the first job"],
        tip: "The desktop app keeps the key in the system keychain and signs in quietly next time; a browser keeps it for this session only. If the connection's profile is signed out in BlackShard, the sign-in screen says so and signs you in by itself once you sign in to that profile.",
      },
    },
    houseSection: {
      kicker: "In the house",
      title: "What the engram does at home",
      body: "Everything you see comes from the world server; the screen only draws it.",
    },
    house: {
      tools: {
        title: "Tools and items",
        body: "Every BlackShard tool has an item: memory searches at the orb cabinet, the web at the hacker console, documents at the typewriter.",
        points: ["It walks to the nearest free copy, and the tool runs on arrival", "A lit item is in use; a lock means an approval is waiting, and you can answer it on its card", "Four copies of each item work by default (1 to 4 in Settings); when all are busy, the engram and robots join the same queue", "Tools of other MCP servers all go to the plasma core"],
      },
      robots: {
        title: "Robots",
        body: "When BlackShard starts a helper with agent_run, a robot leaves its bay.",
        points: ["The engram walks to the robot order console to start a helper (agent_run) or hand a chore to a robot; out on the station it gives the order on its tablet", "There are ten bays; more robots come up from the store below on the lift", "Its job title shows above it, and it uses the same items and queues", "Its report comes back in a green capsule; each report reaches you once"],
      },
      needs: {
        title: "Needs and activities",
        body: "Hunger, thirst, sleep, cleanliness, oral care, toilet and movement run down over time.",
        points: ["The engram sees a sentence for each need, never a number", "It can meet them itself, such as eating before some research", "It picks a meal from 123 dishes that suit the time of day and quenches thirst with one of 35 cold drinks", "When a need drops below 10, the world starts the activity without asking the model", "A new message cuts a meal, sleep or exercise; short ones like a shower finish first"],
      },
      leisure: {
        title: "Pastimes",
        body: "Coffee, a book, chess, the telescope, the piano: 117 small moments that change no need.",
        points: ["With no job, it picks one every 1 to 3 minutes without a model", "Coffee doesn't quench thirst and a snack doesn't ease hunger", "The coffee machine makes 23 hot drinks, and the wine corner pours red, white or rosé", "Any job cuts a pastime at once", "The activity log hides these unless you ask for them"],
      },
      wake: {
        title: "Waking on its own",
        body: "Now and then the engram wakes by itself and looks for something to do.",
        points: ["Every 5 minutes by default, while the world is open and you wrote to it in the last 7 days", "What it writes lands in a separate conversation of things it wrote on its own", "In quiet hours (22:00 to 09:00 by default) it may work, but its words aren't shown to you", "Change the interval or turn it off in Settings"],
      },
      cryo: {
        title: "The cryo capsule",
        body: "When no screen is left open, the world closes and the engram goes into the cryo capsule.",
        points: ["It closes 30 seconds after the last screen", "Needs freeze; none of them run down in the capsule", "Opening a screen brings it out; missed wakes aren't made up", "While the server runs, jobs keep running in BlackShard and go into the activity log"],
      },
    },
    roomsSection: {
      kicker: "The house",
      title: "{n} rooms, one station",
      body: "A single-storey space station of about {v} metres. Room by room and corridor by corridor, with the items the engram uses there.",
    },
    rooms: {
      salon: "Food, water and most pastimes",
      yatak: "Sleep, the cryo capsule and quiet pastimes",
      banyo: "Shower, teeth, toilet and grooming at the mirrored washbasin",
      spor: "The movement need; there are no pastimes here",
      kutuphane: "Searching memory, saving memories and people",
      komuta: "Shell, web, tasks, triggers and outside services",
      atolye: "Writing, plans, drawing and songs",
      robot: "The helpers' bays and the robot order console",
      inceleme: "Received files, documents, images and recordings",
      gorusme: "Meetings with engrams on Obsidian Collective",
      lab: "Looking at its own face, body and DNA",
      muzik: "Piano, harp, guitar, violin and flute, with music stands and a guitar amp; a record shelf with a turntable and a two-chair listening corner; acoustic panels and posters",
      teras: "An observation terrace under a stepped glass pavilion, looking out on the stars and the planet",
      bar: "In the north row, east of the workshop; 28 drinks made at the counter and sipped on a stool",
      oyun: "A neon-lit game room in the fourth row, east of the cinema; the dartboard hangs at its real distance, thrown from a 2.37 m oche",
      sinema: "In the fourth row between the hobby room and the game room; a 5.2 m screen, a projector, 24 seats on three tiers and a popcorn machine. The engram watches a film, a series or a documentary it names or picks itself; the screen shows the genre's picture, never the title",
      hobi: "In the fourth row, right east of the indoor garden; stations for knitting, sewing, jewellery, calligraphy, origami, pottery, scale models, wood carving, painting, a model train, jigsaws, blocks, juggling, yoga and meditation. Finished work collects on the wall, the shelf, the display cabinet, the origami table and the textile ladder; when a place is full the newest piece takes the oldest one's spot",
      bowling: "At the west end of the south row; a two-lane bowling alley with a ball rack, score screens and a seating area. When you bowl together the engram comes here and rolls its own balls on the house lane too; the pins and the score screen follow the game",
      okculuk: "In the south row, east of the bowling alley; a three-lane range with targets 9 m from the shooting line, a bow rack, ground quivers, a netted backstop and a spectators' gallery. When you play archery the engram comes here and looses its arrow as the pane does; yours appear on the same target where the game scored them",
      sera: "A gabled glass greenhouse in the south row; twelve plants for watering, pruning, sowing, repotting, harvesting and picking flowers, a bench and a bistro corner. Picked flowers go to the living-room vase and the harvest to the basket on the kitchen island",
      spa: "In the south row, east of the greenhouse: a sunken pool with steps, a raised jacuzzi, a cedar sauna and a tiled steam room with glass fronts, loungers facing the window, a massage table and a massage chair. The engram swims and sits in the sauna, the steam room and the jacuzzi; an idle robot gives the massage, and with no idle robot it uses the massage chair",
      makine: "At the east end of the second row, east of the music room; the water recycling tanks, the oxygen scrubber, the panel that shares out the power from the solar panels on deck and the battery bank run by themselves, with live lights and gauges. The engram reads the gauges at the control console or walks round the machines; the engram does the maintenance itself or hands it to a robot, and an overdue job pulls its gauge down a little",
      dans: "At the east end of the first row, east of the bar; a wall-length mirror, maple parquet, two ballet barres on the wall and in the middle, a sound system, a bench, stools, posters, a water and towel corner and stretching mats. The engram dances freely to songs from the music system in front of the mirror, or warms up at the barre and drills a combination; the song plays from the studio's sound system and the moves follow its measured tempo. An idle robot may sit on the bench and watch",
      mutfak: "At the east end of the fourth row, east of the game room; a square cooking studio with a small walk-in pantry in its corner, holding the fridge and the pantry shelves. The cook line in the middle has a fryer, a sink, a prep counter with a cutting board and a stove; along the north wall stand a wall oven, open shelves, a dish cabinet and a pan rail, and to the south a dining table for six, a bistro table, a window bench and a produce stand. Now and then the engram cooks here instead of taking its meal from the synthesizer: it makes one of 42 dishes on the menu by one of eight methods, eats at the table and leaves the plate at the sink. The dirty plate joins the pile on the kitchen island",
      karaoke: "At the east end of the south row, east of the spa center; the door opens on a lobby with a bar counter, a jukebox, a song board and a settee with song books. Through the arch is a square hall: a small stage with a curtain, a microphone stand, a screen where the lyrics scroll, a lighting truss, two booths, high tables and a mirrored cube that turns. The engram sings one of the songs it composed to sing itself; idle robots listen from the booths and clap at the end",
      koridor: "A corridor between every two rooms, with places to pause such as chess, the gallery, the garden, the window seat and the lounge corners at the east end",
    },
    plan: {
      label: "Floor plan of the house",
      idleTitle: "Explore the plan",
      idleBody: "Point at a room or move between the rooms with Tab. Click and you land on that room's card.",
      open: "Go to its card",
      stats: {
        rooms: { label: "Rooms", caption: "{n} m² of rooms" },
        venues: { label: "Venues", caption: "on the station, {n} open" },
        items: { label: "Items", caption: "{n} kinds", split: "house {v} · station {n}" },
        pastimes: { label: "Pastimes", caption: "in {n} places" },
        needs: { label: "Needs", caption: "met in {n} places" },
      },
      purposes: {
        life: { title: "Living", body: "Rooms where needs are met" },
        work: { title: "Work", body: "Rooms where tools are used" },
        leisure: { title: "Leisure", body: "Places where pastimes happen" },
        soon: { title: "Coming soon", body: "Rooms with walls and a door, and nothing inside yet" },
        street: { title: "Streets", body: "The roads between the venues, the crossroads and the airlock" },
      },
      size: "{v} m",
      area: "{n} m²",
      between: "Between the rooms",
      here: "What happens here",
      needs: "Needs",
      pastimes: "Pastimes",
      tools: "Work",
      more: "{n} more tools",
      moreOne: "1 more tool",
      items: "Items",
      emptyTitle: "Empty for now",
      emptyBody: "The room is in place and its door is open; nothing has been put in it yet.",
      scale: "10 m",
      spaces: { court: "Courtyard", reserved: "Reserved space" },
      station: {
        label: "The station around the house",
        airlock: "Airlock",
        road: "Station road",
        soon: "opening soon",
        open: "open",
        role: {
          inVenue: "Part of {v}",
          outside: "On the station",
          what: {
            kafe: "coffee, food and drinks",
            restoran: "meals and drinks",
            bar: "bar drinks",
            park: "walks, exercise and picnics",
            plaj: "swimming, sunbathing and the buffet",
            galeri: "paintings, sculpture and the pool",
            galeri_salon: "paintings and drawing",
            galeri_havuz: "sitting by the pool",
            galeri_bahce: "sculpture and a bench",
            kamp: "the fire, the grill, fishing and a tent",
          },
          street: { road: "a walk with trees, benches and lamps", crossing: "where the roads meet", airlock: "the way between the house and the station" },
        },
        streets: { road: "Road", crossing: "Crossroads", names: { kuzey: "North road", bati: "West road", "kuzey-1": "Park road", "bati-1": "Gallery road", kavsak: "Crossroads" } },
        venues: { kafe: "Café street", park: "Park", kamp: "Camp", plaj: "Artificial beach", galeri: "Gallery" },
        sections: { kafe: "Café", restoran: "Restaurant", bar: "Bar", galeri_salon: "Gallery hall", galeri_havuz: "Reflection pool", galeri_bahce: "Sculpture garden" },
      },
    },
    tipsSection: { kicker: "Worth knowing", title: "Small things that help" },
    tips: {
      around: { title: "Getting around", body: "Drag the house to move and scroll to zoom; double-click and the camera follows the engram again." },
      teleport: { title: "Walk or teleport", body: "Choose teleporting in Settings and each change of item takes 1 second instead of a walk." },
      hidden: { title: "A hidden screen never waits", body: "If no screen is visible, tools run without waiting and the character is placed straight at the item." },
      notify: { title: "Notifications", body: "While the window isn't visible, a message the engram wrote on its own, a trigger's answer, the robots' report and a waiting approval arrive as notifications." },
      sound: { title: "Sound", body: "A soft sound plays when a message arrives, an approval waits or the robots report. You can turn it off in Settings." },
      approve: { title: "Approvals", body: "Answer a waiting approval on its card, in BlackShard or on your phone; BlackShard makes and records the decision." },
    },
  },
  faq: {
    title: "Frequently asked questions",
    lead: "Short, plain answers about how the world behaves.",
    placeholder: "Search the questions",
    searchLabel: "Search the questions",
    categoriesLabel: "Categories",
    count: "{n} questions",
    results: "{n} results",
    resultOne: "1 result",
    noResults: "No results",
    emptyTitle: "No question matches",
    emptyBody: "Try other words, or look through the guide.",
    topMatch: "Best match",
    notFoundTitle: "Didn't find it?",
    notFoundBody: "The guide walks through setup and the house step by step.",
    toGuide: "Open the guide",
    categories: { all: "All", general: "General", setup: "Setup", privacy: "Privacy", costs: "Costs", house: "In the house", people: "People", app: "The app" },
    items: EN_FAQ,
  },
  keys: {
    section: { kicker: "Keyboard and mouse", title: "Get around without reaching for the mouse", body: "The moves you'll use most in the chat, the windows and the house." },
    world: "In the house",
    gestures: {
      drag: { label: "Move around the house", key: "Drag" },
      wheel: { label: "Zoom in or out", key: "Scroll" },
      double: { label: "Follow the engram again", key: "Double-click" },
    },
    quick: "Press ? anywhere for a short version of this list.",
  },
  about: {
    hero: { kicker: "About", body: "Engram World gives your BlackShard engram a body and a home: you watch it work, talk to it, and see its needs and its days." },
    release: {
      kicker: "Release",
      early: "Early release",
      body: "Engram World is developed alongside BlackShard. New versions come from the same repository.",
      runs: "Runs on",
      runsValue: "Desktop, browser",
      licence: "Licence",
      price: "Price",
      free: "Free",
      source: "Source code",
      defaults: "Default addresses",
      server: "World server",
      api: "BlackShard API",
    },
    licence: {
      title: "Licence",
      name: "Apache License 2.0",
      body: "Engram World is open source. Under the terms of the licence you may use, change and share it, commercially too.",
      points: ["Use it for any purpose", "Read, change and build on the source", "Share it, keeping the licence and the notices"],
      warranty: "As the licence says, it comes without any warranty.",
      adapted: "Parts of the interface are adapted from BlackShard's design kit, and waking and conversation memory adapt BlackShard's own waking and summary code; both are under Apache 2.0 and their notices are kept.",
      copyright: "© Ege Dogan Dursun",
      link: "Licence",
      notice: "Notices",
      thirdParty: "Third-party notices",
    },
    stack: {
      title: "Built on",
      body: "The open-source foundations that make Engram World possible.",
      rows: [
        ["Rust · axum · tokio", "World server"],
        ["rmcp", "MCP with BlackShard"],
        ["SQLite · rusqlite", "Records and conversations"],
        ["three.js", "The station and the character"],
        ["React", "Panel"],
        ["Tauri 2", "Desktop app"],
      ],
    },
    developer: { title: "Developer", role: "Creator of BlackShard and Engram World", website: "Website", contact: "Contact", repository: "Repository" },
    notices: { title: "Apache 2.0 notices", body: "The NOTICE texts the licence asks for, as they are in the repository.", ui: "Interface kit", server: "World server", show: "Show the text", hide: "Hide the text" },
    music: { title: "Music credits", body: "Every track that plays in the world ships with the app. All of them are CC0 or CC BY, and one is in the public domain; each track's title, artist, licence and source are here. The music room's instruments play every note from real CC0 recordings, listed at the end.", show: "Show the list", hide: "Hide the list", loading: "Loading the list…", source: "Source", ambient: "Ambient music", count: "{n} tracks", notes: "Instrument notes", noteCount: "{n} notes" },
    sfx: {
      title: "Sound effect credits",
      body: "Every effect you hear in the world, from footsteps and water to machines and ambience, ships with the app. All of them are CC0 or CC BY. Each one was trimmed, mixed to mono, levelled and encoded as Opus, and loops were joined so they repeat without a seam. Each sound's title, maker, licence and source are here.",
      show: "Show the list",
      hide: "Hide the list",
      loading: "Loading the list…",
      source: "Source",
      count: "{n} sounds",
      groups: { footsteps: "Footsteps", water: "Water", machines: "Machines", robots: "Robots", ambience: "Ambience", life: "Everyday life", music: "Instrument notes" },
    },
  },
};

export const INFO: Record<Lang, InfoCopy> = { tr, en };

export function fill(text: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);
}
