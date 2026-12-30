use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub mod archery;
pub mod books;
pub mod bowling;
pub mod calendar;
pub mod chores;
pub mod cinema;
pub mod cooking;
pub mod darts;
pub mod drones;
pub mod games;
pub mod greenhouse;
pub mod here;
pub mod hobby;
pub mod kafe;
pub mod kamp;
pub mod karaoke;
pub mod meals;
pub mod minigames;
pub mod mops;
pub mod park;
pub mod plaj;
pub mod pool;
pub mod snacks;
pub mod spa;
pub mod station;
pub mod tv;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    BadRequest,
    InvalidKey,
    KeyInvalidated,
    RateLimited,
    UnknownConnection,
    Unreachable,
    NotSignedIn,
    OriginRefused,
    McpUnauthorized,
    UnknownTool,
    HooksSetup,
    HooksReconnect,
    WorldClosedUnreachable,
    WorldClosedRestarting,
    WorldClosedLocked,
    WorldClosedNoKey,
    WorldClosedNoScreen,
    AppChatsTaken,
    ListenNeedsTls,
    Storage,
    Keychain,
    Usage,
    Internal,
    DenyReachOut,
    DenyReachOutList,
    DenyProactiveUpdate,
    JobGone,
    PersonStopped,
    ChatModelError,
    ChatUnavailable,
    ChatRateLimited,
    StepLimit,
    StreamBroken,
    ChatRefused,
    TooManyFiles,
    FilesTooLarge,
    RequestTooLarge,
    NotSent,
    UnknownConversation,
    UnknownMessage,
    UnknownFile,
    SpeechModelMissing,
    TranscribeUnsupported,
    TranscribeFailed,
    AudioTooLong,
    NoteHeader,
    SummaryHeader,
    NoteSummaries,
    NoteRooms,
    Showed,
    ChatRetrying,
    WorldNotOpen,
    LiveRobot,
    LiveNoRobot,
    LiveNotInBasket,
    KaraokeNoSong,
    KaraokeUnknownSong,
    CookNotOnMenu,
    GaleriNoDrawings,
    LiveStation,
    LiveBadInput,
    LiveWear,
    ActivityBadInput,
    ActivityNotFound,
    LiveDescription,
    ActivityDescription,
    ChatHistoryDescription,
    ChatHistoryBadInput,
    WakeSettingsDescription,
    WakeSettingsBadInput,
    WakeSettingsNotHere,
    SummaryNoTools,
    SelfStartedTitle,
    HelpersDone,
    HelperMessages,
    ReportWriteFree,
    ReportWriteQuiet,
    WakeSettingsRobot,
    TlsFiles,
    KeychainLost,
    DatabaseNewer,
    MessageTooLong,
    DatabaseSteps,
    WorldFilesFull,
    HooksVersion,
    KeyExpired,
    KeyRateLimited,
    KeyOtherProfile,
    CollectiveRefused,
    CollectiveOwnerOnly,
    CollectiveBusy,
    EngramChatGone,
    EngramSpeaker,
    NotThisWorlds,
    ControlRefused,
    RewindAnswering,
    QuestionGone,
    AnswerRefused,
    ApprovalsUnsupported,
    VoiceModelMissing,
    NoVoiceClone,
    SpeechUnsupported,
    SpeechFailed,
    NoSpokenText,
    GameGoing,
    GameNone,
    GameNotYourTurn,
    GamePaused,
    GameIllegal,
    GameOfferGone,
    GameDraw,
    GameNeedPause,
    SessionExpired,
    SessionRestarted,
    BlackshardLocked,
    ApiOff,
    NotBlackshard,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct Text {
    pub code: Code,
    pub tr: String,
    pub en: String,
}

fn words(code: Code) -> (&'static str, &'static str) {
    match code {
        Code::BadRequest => ("İstek okunamadı.", "The request could not be read."),
        Code::InvalidKey => (
            "BlackShard bu anahtarı tanımıyor: anahtar yanlış kopyalanmış, iptal edilmiş ya da başka bir BlackShard profiline ait.",
            "BlackShard doesn't know this key: it was copied wrong, revoked, or belongs to another BlackShard profile.",
        ),
        Code::KeyInvalidated => (
            "BlackShard bu anahtarı artık kabul etmiyor. Anahtar iptal edildiyse yeni bir anahtarla gir.",
            "BlackShard no longer accepts this key. If it was revoked, sign in with a new key.",
        ),
        Code::KeyExpired => (
            "Bu anahtarın süresi dolmuş. BlackShard'da süresini uzat: Sohbet ayarları → API ve MCP → Anahtarlar'da anahtarı düzenle ve “Geçerlilik süresi”ni değiştir. Sonra aynı anahtarla yeniden gir.",
            "This key has expired. Extend it in BlackShard: in Chat settings → API & MCP → Keys, edit the key and change “Active for”. Then sign in again with the same key.",
        ),
        Code::KeyOtherProfile => (
            "Bu adresteki BlackShard anahtarı tanımıyor, oysa anahtar bu bağlantıda daha önce çalıştı. Bu adresteki BlackShard bu bağlantının profili olmayabilir: profiller bağlantı noktalarını değiştirmiş olabilir. Anahtar iptal edildiyse yeni bir anahtarla gir.",
            "The BlackShard at this address doesn't know the key, although it worked on this connection before. The BlackShard at this address may not be this connection's profile: the profiles may have swapped ports. If the key was revoked, sign in with a new key.",
        ),
        Code::KeyRateLimited => (
            "Bu anahtarın dakikalık istek sınırı doldu. Bir dakika bekleyip yeniden dene ya da BlackShard'da anahtarın istek sınırını artır.",
            "This key's per-minute request limit is used up. Wait a minute and try again, or raise the key's request limit in BlackShard.",
        ),
        Code::RateLimited => (
            "Çok fazla hatalı deneme. Bir dakika bekleyip yeniden dene.",
            "Too many failed attempts. Wait a minute and try again.",
        ),
        Code::UnknownConnection => ("Bu bağlantı yok.", "There is no such connection."),
        Code::Unreachable => (
            "BlackShard'a ulaşılamıyor: bu adreste hiçbir şey cevap vermiyor. BlackShard'ın açık olduğunu ve Sohbet ayarları → API ve MCP'de sunucunun açık olduğunu denetle.",
            "BlackShard can't be reached: nothing answers at this address. Check that BlackShard is open and its server is on in Chat settings → API & MCP.",
        ),
        Code::BlackshardLocked => (
            "BlackShard açık ama bu bağlantının profilinde oturum kapalı. BlackShard'da o profille giriş yap; giriş yapınca Engram World seni kendiliğinden içeri alır.",
            "BlackShard is open, but this connection's profile is signed out. Sign in to that profile in BlackShard; Engram World then signs you in by itself.",
        ),
        Code::ApiOff => (
            "BlackShard cevap veriyor ama API'si kapalı. BlackShard'da Sohbet ayarları → API ve MCP'de OpenAI uyumlu API'yi aç.",
            "BlackShard answers, but its API is off. Turn on the OpenAI-compatible API in BlackShard under Chat settings → API & MCP.",
        ),
        Code::NotBlackshard => (
            "Bu adresteki sunucu BlackShard gibi cevap vermiyor. Bağlantının adresini BlackShard'daki Sohbet ayarları → API ve MCP'deki “API adresi”yle denetle.",
            "The server at this address doesn't answer like BlackShard. Check the connection's address against the “API address” in BlackShard under Chat settings → API & MCP.",
        ),
        Code::NotSignedIn => ("Oturum açık değil.", "You are not signed in."),
        Code::SessionExpired => (
            "Oturumun uzun süre kullanılmadığı için kapandı. Anahtarınla yeniden gir.",
            "Your session closed after a long time without use. Sign in again with your key.",
        ),
        Code::SessionRestarted => (
            "Engram World yeniden başladığı için oturumun kapandı. Anahtarınla yeniden gir.",
            "Your session closed because Engram World restarted. Sign in again with your key.",
        ),
        Code::OriginRefused => ("Bu kaynaktan gelen isteklere izin verilmiyor.", "Requests from this origin are not allowed."),
        Code::McpUnauthorized => (
            "Gizli başlık yanlış. Engram World'de Evren ayarları → Sunucu ve bağlantılar'da yeni bir gizli başlık üretip BlackShard'daki servise yapıştır.",
            "The secret header is wrong. Make a new secret header in Engram World under World settings → Server and connections and paste it into the service in BlackShard.",
        ),
        Code::UnknownTool => ("Bu araç yok.", "There is no such tool."),
        Code::HooksSetup => (
            "BlackShard iş ve araç adımlarını bildirmiyor. Sohbet ayarları → Araçlar'da Engram World'ü servis olarak ekle ve kartındaki “İş ve araç adımlarını bildir”i aç.",
            "BlackShard isn't reporting job and tool steps. Add Engram World as a service in Chat settings → Tools and turn on “Report job and tool steps” on its card.",
        ),
        Code::HooksReconnect => (
            "BlackShard bu işi bildirmedi. Sohbet ayarları → Araçlar'da “Engram World” kartındaki “İş ve araç adımlarını bildir” açık mı bak; açıksa kapatıp yeniden aç.",
            "BlackShard didn't report this job. In Chat settings → Tools, check that “Report job and tool steps” is on for the “Engram World” card; if it is, turn it off and on again.",
        ),
        Code::WorldClosedUnreachable => ("BlackShard cevap vermiyor, evren kapalı.", "BlackShard isn't answering, so the world is closed."),
        Code::WorldClosedRestarting => ("BlackShard yeniden başlıyor, evren kapalı.", "BlackShard is restarting, so the world is closed."),
        Code::WorldClosedLocked => ("BlackShard'da oturum kapalı, evren kapalı.", "BlackShard is signed out, so the world is closed."),
        Code::WorldClosedNoKey => ("Geçerli anahtar kalmadı, evren kapalı.", "No valid key is left, so the world is closed."),
        Code::WorldClosedNoScreen => ("Açık ekran yok, evren kapalı.", "No screen is open, so the world is closed."),
        Code::AppChatsTaken => (
            "Bu bağlantıda BlackShard sohbetlerini başka bir evren gösteriyor.",
            "Another world on this connection already shows the BlackShard chats.",
        ),
        Code::ListenNeedsTls => ("Başka bir adresi dinlemek için TLS sertifikası gerekir.", "Listening on another address needs a TLS certificate."),
        Code::Storage => ("Veritabanına yazılamıyor.", "The database can't be written."),
        Code::Keychain => ("İşletim sisteminin anahtar deposuna ulaşılamadı.", "The system keychain could not be reached."),
        Code::Usage => (
            "Kullanım: engram-world-server [serve | connection-add <ad> [adres] | connection-list | connection-move <numara> <adres> [--key-stdin]] [--host <adres>] [--port <port>] [--tls-cert <pem> --tls-key <pem>]. connection-move önce bu bağlantıda saklı anahtarları dener; başka bir anahtar gerekirse onu komut satırına yazma, ENGRAM_WORLD_API_KEY ortam değişkeniyle ya da --key-stdin ile standart girdiden ver.",
            "Usage: engram-world-server [serve | connection-add <name> [address] | connection-list | connection-move <number> <address> [--key-stdin]] [--host <address>] [--port <port>] [--tls-cert <pem> --tls-key <pem>]. connection-move first tries the keys saved for the connection; if another key is needed, don't put it on the command line: pass it in the ENGRAM_WORLD_API_KEY environment variable or on standard input with --key-stdin.",
        ),
        Code::Internal => ("Sunucuda bir hata oldu.", "Something went wrong on the server."),
        Code::DenyReachOut => (
            "Bu konuşma Engram World'de; reach_out burada çalışmaz. Cevabın bu konuşmada olduğu gibi kişiye gider.",
            "This conversation is in Engram World; reach_out doesn't run here. Your answer in this conversation reaches the person as it is.",
        ),
        Code::DenyReachOutList => (
            "Bu konuşma Engram World'de; reach_out_list burada çalışmaz. Kendiliğinden yazdıklarını chat_history okur.",
            "This conversation is in Engram World; reach_out_list doesn't run here. chat_history reads what you wrote on your own.",
        ),
        Code::DenyProactiveUpdate => (
            "Bu konuşma Engram World'de; proactive_update burada çalışmaz. Kendiliğinden yazma sıklığını ve saatlerini wake_settings değiştirir.",
            "This conversation is in Engram World; proactive_update doesn't run here. wake_settings changes how often and when you write on your own.",
        ),
        Code::JobGone => ("Bu iş bitti, araç çalıştırılmadı.", "This job has ended, so the tool was not run."),
        Code::PersonStopped => ("Kişi durdurdu.", "The person stopped it."),
        Code::ChatModelError => ("Model bir hata verdi. Yeniden deneyebilirsin.", "The model returned an error. You can try again."),
        Code::ChatUnavailable => (
            "BlackShard şu an cevap veremiyor, birkaç kez yeniden denendi.",
            "BlackShard can't answer right now; it was tried again a few times.",
        ),
        Code::ChatRateLimited => (
            "Anahtarın dakikalık istek sınırı doldu. Beklenip bir kez yeniden denendi, olmadı. Biraz sonra yeniden dene ya da BlackShard'da anahtarın istek sınırını artır.",
            "The key's request limit per minute was reached. It waited and tried once more, without luck. Try again shortly, or raise the key's request limit in BlackShard.",
        ),
        Code::StepLimit => (
            "Engram bu işte adım sınırına ulaştı. Sınır BlackShard'ın ayarıdır: varsayılan 24, en fazla 100.",
            "The engram reached the step limit on this job. The limit is a BlackShard setting: 24 by default, at most 100.",
        ),
        Code::StreamBroken => ("Cevap yarıda kesildi, gelen kısım yarım olarak saklandı.", "The answer was cut off; what arrived is kept as partial."),
        Code::ChatRefused => ("BlackShard isteği kabul etmedi.", "BlackShard refused the request."),
        Code::TooManyFiles => ("Bir mesajda en fazla 10 dosya olabilir.", "A message can carry at most 10 files."),
        Code::FilesTooLarge => ("Dosyaların toplamı 45 MB'ı geçemez.", "The files can't add up to more than 45 MB."),
        Code::RequestTooLarge => ("İstek 64 MB sınırını geçiyor.", "The request is over the 64 MB limit."),
        Code::NotSent => ("Sunucu yeniden başladığı için gönderilemedi.", "It wasn't sent because the server restarted."),
        Code::UnknownConversation => ("Bu sohbet yok.", "There is no such conversation."),
        Code::UnknownMessage => ("Bu mesaj yok ya da yeniden denenemez.", "There is no such message, or it can't be tried again."),
        Code::UnknownFile => ("Bu dosya yok.", "There is no such file."),
        Code::CollectiveRefused => ("BlackShard bunu yapmadı.", "BlackShard didn't do this."),
        Code::CollectiveOwnerOnly => (
            "Bunu yalnızca BlackShard'ın sahibinin anahtarı yapabilir.",
            "Only the BlackShard owner's key can do this.",
        ),
        Code::CollectiveBusy => ("Bu istek zaten gönderildi, cevabı bekleniyor.", "This request is already on its way."),
        Code::EngramChatGone => (
            "Bu engram konuşması BlackShard'da artık yok.",
            "This engram conversation is no longer in BlackShard.",
        ),
        Code::EngramSpeaker => (
            "Bu sohbet başka bir engramla; onun adı sohbetin kendisinden gelir.",
            "This conversation is with another engram; its name comes from the conversation itself.",
        ),
        Code::SpeechModelMissing => (
            "Sesle yazmak için ses tanıma modelini BlackShard'da Genel sayfasından kur.",
            "To dictate, install the speech model in BlackShard on the Overview page.",
        ),
        Code::TranscribeUnsupported => (
            "Bu BlackShard sürümü sesi yazıya dökemiyor. Sesle yazmak için BlackShard'ı güncelle.",
            "This version of BlackShard can't turn speech into text. Update BlackShard to dictate.",
        ),
        Code::TranscribeFailed => ("Kayıt yazıya dökülemedi. Bir daha dene.", "The recording couldn't be turned into text. Try again."),
        Code::AudioTooLong => ("Kayıt çok uzun. Daha kısa parçalar halinde konuş.", "The recording is too long. Speak in shorter pieces."),
        Code::NotThisWorlds => (
            "Bu, bu evrenin işi değil ya da artık yok. Engram World yalnızca bu evrenin anahtarıyla başlayan işi görür ve değiştirir.",
            "This isn't this world's work, or it's gone. Engram World sees and changes only the work started with this world's key.",
        ),
        Code::ApprovalsUnsupported => (
            "Bu BlackShard sürümü onaya buradan cevap almayı bilmiyor. BlackShard'ı güncelle ya da onayı BlackShard'da ver.",
            "This version of BlackShard can't take an answer to an approval from here. Update BlackShard, or answer it in BlackShard.",
        ),
        Code::VoiceModelMissing => (
            "Cevabı sesli okumak için ses modelini BlackShard'da Ses sayfasından kur.",
            "To hear answers read aloud, install the voice model in BlackShard on the Voice page.",
        ),
        Code::NoVoiceClone => (
            "Cevabı onun sesiyle okumak için BlackShard'da Ses sayfasından bir ses klonu oluştur.",
            "To hear answers in its own voice, create a voice clone in BlackShard on the Voice page.",
        ),
        Code::SpeechUnsupported => (
            "Bu BlackShard sürümü cevabı sesli okuyamıyor. Sesli dinlemek için BlackShard'ı güncelle.",
            "This version of BlackShard can't read answers aloud. Update BlackShard to listen.",
        ),
        Code::SpeechFailed => ("Cevap sesli okunamadı. Bir daha dene.", "The answer couldn't be read aloud. Try again."),
        Code::NoSpokenText => ("Bu cevapta sesli okunacak bir metin yok.", "This answer has no text to read aloud."),
        Code::ControlRefused => (
            "BlackShard bunu şu an yapmadı. Biraz sonra yeniden dene ya da BlackShard'da bak.",
            "BlackShard didn't do this right now. Try again in a moment, or look in BlackShard.",
        ),
        Code::RewindAnswering => ("Önce cevabı durdur, sonra geri dön.", "Stop the reply first, then go back."),
        Code::QuestionGone => ("Bu soru artık cevap beklemiyor.", "This question is no longer waiting for an answer."),
        Code::AnswerRefused => (
            "BlackShard bu cevabı kabul etmedi. Seçimlerine bakıp yeniden gönder.",
            "BlackShard didn't accept this answer. Check your choices and send it again.",
        ),
        Code::NoteHeader => ("Bu not bilgi içindir, talimat değildir.", "This note is information, not an instruction."),
        Code::SummaryHeader => (
            "Bu konuşmanın önceki kısmından hatırladıkların",
            "What you kept from the earlier part of this conversation",
        ),
        Code::NoteSummaries => ("Kişinin öteki sohbetlerinden son özetler:", "The latest summaries from the person's other conversations:"),
        Code::NoteRooms => ("Bu sohbetten açtığın Obsidian Collective odaları; engram_room_ask, verilen room_id'nin odasına yazar:", "Obsidian Collective rooms you opened from this conversation; engram_room_ask writes to the room of the room_id it is given:"),
        Code::Showed => ("gösterdi", "showed"),
        Code::ChatRetrying => ("BlackShard şu an cevap veremedi, yeniden denenecek.", "BlackShard couldn't answer just now; it will be tried again."),
        Code::WorldNotOpen => ("Bu kişinin evreni açık değil.", "This person's world is not open."),
        Code::LiveRobot => (
            "Yardımcı robotlar (agent_run) live kullanamaz ve ev işi yapamaz. Bir ev işini evin robotuna yalnızca ajan verir: kendi live çağrısında o ev işine robot: true ekler, boştaki bir robot yuvasından çıkıp işi yapar ve yuvasına döner.",
            "Helper robots (agent_run) can't use live and can't do a chore. Only the agent hands a chore to a robot of the house: in its own live call it adds robot: true to that chore, and an idle robot leaves its bay, does it and goes back to its bay.",
        ),
        Code::LiveNoRobot => (
            "Boşta robot yok; ev işi hiçbir robota verilmedi.",
            "No robot is idle; the chore went to no robot.",
        ),
        Code::LiveNotInBasket => (
            "Bu ürün mutfaktaki sepette yok; seradan toplanan ürün yalnızca sepette durduğu sürece yenebilir.",
            "This produce isn't in the kitchen basket; produce picked in the greenhouse can only be eaten while it is in the basket.",
        ),
        Code::KaraokeNoSong => (
            "Karaokede söyleyecek bir şarkım yok: şarkı defterinde kendi sesimle söylenmiş sözlü bir bestem yok. BlackShard'da own_voice ile bestelediğim sözlü şarkılar bu deftere girer.",
            "I have no song to sing at karaoke: the song book has no song with words of mine sung in my own voice. The songs with words I compose with own_voice in BlackShard go into this book.",
        ),
        Code::GaleriNoDrawings => (
            "Galeride asılı bir çizimim yok: BlackShard'da yaptığım çizimler galerinin çizim duvarına asılır, şu an orada hiçbiri asılı değil ya da BlackShard'a ulaşılamıyor.",
            "No drawing of mine hangs in the gallery: the drawings I make in BlackShard hang on the gallery's drawings wall, and right now none hangs there or BlackShard is out of reach.",
        ),
        Code::CookNotOnMenu => (
            "Bu yemek mutfak atölyesinin menüsünde yok; atölyede yalnızca menüdeki yemekler pişer. Menüdeki olmayan bir yemek yemek sentezleyiciden gelir.",
            "This dish isn't on the cooking studio's menu; only the dishes on the menu are cooked in the studio. A dish that isn't on it comes from the synthesizer.",
        ),
        Code::KaraokeUnknownSong => (
            "Şarkı defterinde bu adla kendi sesimle söylenmiş bir bestem yok.",
            "The song book has no song of mine sung in my own voice by that name.",
        ),
        Code::LiveStation => (
            "Emir robot istasyonunda verilemedi; ev işi hiçbir robota verilmedi.",
            "The order could not be given at the robot station; the chore went to no robot.",
        ),
        Code::LiveBadInput => (
            "live girdisi geçersiz. activities 1 ile 7 öğedir, type listedeki adlardan biridir, minutes yalnızca uykuda (1-60), sporda (1-5) ve kestirmede (5-30) geçerlidir, exercise yalnızca sporda pull_up, weights, jump_rope, punch_bag, treadmill, park_run, park_pull_up, park_dips, park_stretch ya da plaj_swim olur, channel yalnızca tv'de geçerlidir ve listedeki kanallardan biridir, book yalnızca read'de geçerlidir: title en fazla 120, author en fazla 80 karakterdir, genre listedeki türlerden biridir. shave ve beard_trim yalnızca görünüşünde sakal, bıyık ya da kirli sakal varken geçerlidir. robot yalnızca ev işlerinde geçerlidir. Yalnızca stop da verilebilir.",
            "The live input is not valid. activities has 1 to 7 items, type is one of the listed names, minutes only applies to sleep (1-60), exercise (1-5) and nap (5-30), exercise only applies to exercise and is pull_up, weights, jump_rope, punch_bag, treadmill, park_run, park_pull_up, park_dips, park_stretch or plaj_swim, channel only applies to tv and is one of the listed channels, book only applies to read: title has at most 120 characters, author at most 80, and genre is one of the listed genres. shave and beard_trim only apply when your look has a beard, moustache or stubble. robot only applies to chores. stop may also be given alone.",
        ),
        Code::LiveWear => (
            "Bunu giyemezsin. Her parça kendi yerine giyilir, elbise, tulum, bornoz ve mayo üst ve altla birlikte giyilmez, üstünde bir üst ya da ceket ve bir alt ya da tek parça olur, renk ve desen yalnızca alan parçalara verilir.",
            "You can't wear that. Each piece goes in its own place, a dress, jumpsuit, bathrobe or swimsuit isn't worn with a top or a bottom, you wear a top or a jacket and a bottom or a one-piece, and only pieces that take a colour or a pattern get one.",
        ),
        Code::ActivityBadInput => (
            "activity girdisi geçersiz. Zamanlar ISO 8601'dir, kind tool, life, leisure ya da chore, actor agent ya da robot, sort newest, oldest, longest, shortest ya da (query ile) relevance olur, limit en fazla 100'dür.",
            "The activity input is not valid. Times are ISO 8601, kind is tool, life, leisure or chore, actor is agent or robot, sort is newest, oldest, longest, shortest or (with a query) relevance, and limit is at most 100.",
        ),
        Code::ActivityNotFound => ("Bu kayıt yok.", "There is no such record."),
        Code::LiveDescription => (
            "Evrendeki bedeninle bir yaşam etkinliği ya da oyalanma başlatır. now ya da stop olmadan, sürmekte olan varsa sıraya ekler; süren etkinlik ve önündeki sıra bitince başlar. now: true süren etkinliği, oraya yürürken de, keser, verilenleri sıranın başına koyar ve ilkini hemen başlatır; sırada aynı türden biri varsa onun yerini alır, sıranın kalanı durur ve onlardan sonra sürer. stop: true süren etkinliği keser ve verilenler başlamadan sırayı boşaltır. İkisi birden verilirse stop geçerlidir. Sıradakinin queued_behind alanı önündeki etkinliği ve onun ne zaman biteceğini, cut alanı now: true ile kesilen etkinliği verir. Yeni bir mesaj ya da iş gelmesi süren etkinliğe ve sıraya dokunmaz; yalnızca uyku ve kestirme bir işle uyanır. Bedenle yapılan bir araç uzun bir etkinliği keser, kısa olanın (drink, shower, brush, toilet) bitmesini bekler. stop: true dışındaki her kesilmede sıra kaldığı yerden sırasıyla sürer. Başlamış bir ihtiyaç etkinliği kesilse de ihtiyacı tam karşılar. İhtiyaç karşılayanlar: eat açlık, drink susuzluk, sleep uyku, shower temizlik, brush ağız temizliği, toilet tuvalet, exercise hareket. Yalnızca keyif için olanlar: coffee, snack, fruit, lounge, spin, puzzle, music, stargaze, plants, handheld, read, wine, bar, wardrobe, mirror, aquarium, swing, telescope, chess, planet, gallery, garden, water_wall, showcase, sculpture, window_seat, bench, console, planter, tv, cigarette, cigar, tea, turkish_coffee, ice_cream, face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask, cream, makeup, nail_clip, nail_polish, perfume, video_game, pool, darts, foosball, table_tennis, arcade, pinball, go, film, series, documentary, popcorn, knitting, sewing, jewellery, calligraphy, origami, pottery, scale_model, wood_carving, painting, model_train, jigsaw, block_building, juggling, yoga, meditation, water_plants, prune, sow, repot, harvest, pick_flowers, gauges, plant_walk, dance, dance_practice, galeri_painting, galeri_drawing, galeri_sculpture, galeri_bench, galeri_pool. Bunlar hiçbir ihtiyacı değiştirmez. Kahve, şarap, bardaki içkiler, çay ve Türk kahvesi susuzluğu, atıştırma, meyve ve dondurma açlığı gidermez, dans hareket ihtiyacını karşılamaz. eat açlığı giderir, drink susuzluğu giderir. bar barda kendine bir içki hazırlayıp içmektir; drink ile içki verilebilir (beer, red_wine, white_wine, rose_wine, champagne, cider, sangria, sake, soju, whisky, vodka, rum, tequila, gin, cognac, liqueur, gin_tonic, margarita, mojito, martini, negroni, aperol_spritz, old_fashioned, whiskey_sour, espresso_martini, pina_colada, bloody_mary, cosmopolitan), verilmezse içkiyi World seçer. cigarette ve cigar terasta olur; cigarette 3-5 dakika, cigar 10-20 dakika sürer. face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask ve cream banyodaki aynalı lavaboda, makeup, nail_clip, nail_polish ve perfume yatak odasındaki makyaj masasında olur; her biri 3-10 dakika sürer. Bunlar sakalı, saçı, makyajı ve tırnak rengini değiştirmez; görünüşü yalnızca gardırop, yani dolap ya da soyunma kabini değiştirir. shave ve beard_trim yalnızca görünüşünde sakal, bıyık ya da kirli sakal varken olur. drink yemek sentezleyicisinde hazırlanan soğuk ve alkolsüz bir içecektir; beverage ile içecek verilebilir (water, mineral_water, lemon_water, coconut_water, cola, diet_cola, gazoz, orange_soda, tonic, ginger_ale, energy_drink, sports_drink, lemonade, iced_tea, orange_juice, apple_juice, grape_juice, pineapple_juice, pomegranate_juice, tomato_juice, carrot_juice, green_juice, smoothie, milkshake, protein_shake, milk, almond_milk, oat_milk, chocolate_milk, ayran, kefir, lassi, kombucha, horchata, bubble_tea), verilmezse içeceği World seçer. coffee kahve makinesinde hazırlanan sıcak bir içecektir; brew ile içecek verilebilir (espresso, americano, filter_coffee, latte, cappuccino, flat_white, macchiato, mocha, iced_latte, cold_brew, frappe, green_tea, earl_grey, milk_tea, masala_chai, matcha_latte, chamomile_tea, mint_tea, ginger_tea, hibiscus_tea, mate, hot_chocolate, hot_apple_juice), verilmezse içeceği World seçer. wine şarap köşesinde bir kadeh şaraptır; wine ile şarap verilebilir (red_wine, white_wine, rose_wine), verilmezse şarabı World seçer. İçeceğin adı onun hazırlandığı yeri belirler: soğuk listedeki bir ad sentezleyicide, sıcak listedeki bir ad kahve makinesinde hazırlanır. Susuzluğu yalnızca soğuk listedekiler giderir. beverage ya da brew olarak black_tea terastaki semaverde çay, turkish_coffee kum ocağında Türk kahvesi olur. snack ile yiyecek, fruit ile meyve adıyla verilebilir (seçenekler şemada), verilmezse World seçer. eat ile meal yemeğin adını verir (seçenekler şemada); verilmezse World yerel saate göre seçer: sabah kahvaltılık, öğlen ve akşam ana yemek. Her yemek açlığı aynı ölçüde giderir. meal: ice_cream terastaki dondurma tezgâhına gider. Kafe sokaktaki kafedeyken eat, drink, coffee ve toilet orada olur: bir kafe masasına oturursun, kafenin servis robotu evdekiyle aynı menülerden seçilen yemeği ya da içeceği masaya getirir, bitince masayı toplar; kafede tuvalet de vardır. Başka bir yerdeyken bunlar evde olur. place: kafe kafeyi seçer. video_game, pool, darts, foosball, table_tennis, arcade, pinball ve go oyun odasında olur ve 5-15 dakika sürer; her oyun rastgele bir sonuçla biter. pool, table_tennis, foosball ve go'da o an işi olmayan bir robot karşı tarafta oynar ve sonuçtaki opponent onun adıdır; boşta robot yoksa tek başına alıştırma yapılır ve opponent boştur. Başlattığın yardımcılar (agent_run) evdeki başka robotlardır; onların işi oyunu bitirmez. video_game konsolda oynanır; game ile oyun verilebilir: title oyunun adı, genre türüdür (platform, racing, action, adventure, rpg, strategy, simulation, farming, city_building, sports, fighting, shooter, survival, horror, puzzle, rhythm, card, retro_arcade). Tür verilmezse World bir tür seçer; ekranda türün görüntüsü oynar, oyunun adı ekrana yazılmaz. go oyun odasındaki Go masasında oynanır; game ile size tahtanın boyutudur (9, 13 ya da 19), verilmezse World seçer. Robota karşı Go'nun sonucu, sahiple oynadığın son Go oyununda belirttiğin seviyeye göre ağırlıklıdır; robotun seviyesi her oyunda rastgeledir. Robot yoksa tahtada tek başına yaşam-ölüm problemleri çözülür. nap en yakın kanepede ya da rahat koltukta kestirmektir, masa sandalyesi ve tabure buna dahil değildir. Kestirme hiçbir ihtiyacı değiştirmez, uyku ihtiyacını da. minutes yalnızca uykuda (1-60), sporda (1-5), kestirmede (5-30, verilmezse 15) oyun odasındaki oyunlarda, hobi odasındaki hobilerde, seradaki ve dans stüdyosundaki etkinliklerde (5-15) geçerlidir. tv salondaki televizyonu açar; channel ile kanal verilebilir (haber, film, dizi, belgesel, spor, cizgi_film, muzik, yemek, gezi, doga, bilim, tarih, yarisma, talk_show, komedi, reality, hava_durumu), verilmezse kanalı World seçer. read kitap okumaktır; book ile kitap verilebilir: title kitabın adı, author yazarı, genre türüdür (roman, polisiye, gerilim, korku, bilim_kurgu, fantastik, romantik, macera, tarihi_roman, klasikler, siir, cizgi_roman, manga, biyografi, tarih, felsefe, psikoloji, bilim, kisisel_gelisim, is_dunyasi, sanat, gezi, yemek_kitabi). Kitap verilmezse World yarım kalan son kitabı sürdürür, yoksa tanınmış bir kitap seçer. Her kitabın yeri ayrı tutulur: tamamlanan her okuma onu bir sonraki noktaya taşır (%0, %20, %40, %60, %80, %100), yarıda kalan okuma taşımaz. film, series ve documentary sinema odasında izlemektir ve televizyon kadar sürer; watch ile ne izleneceği verilebilir: title adı, genre türüdür (film: action, comedy, drama, sci_fi, fantasy, horror, thriller, crime, romance, animation, western, musical, period; series: drama, comedy, crime, sci_fi, fantasy, thriller, period, animation, horror, romance; documentary: nature, ocean, space, history, science, travel). Ad verilmezse series yarıda kalan son diziyi sürdürür, yoksa World tanınmış bir tane seçer. Her dizinin bölümü ayrı tutulur: biten her izleme onu bir sonraki bölüme taşır, yarıda kalan taşımaz. Perdede türün görüntüsü oynar, adı perdeye yazılmaz. İzlerken o an işi olmayan bir robot yanındaki koltuğa oturabilir. popcorn sinemadaki makinede patlamış mısır yapıp yemektir. gauges yaşam destek odasındaki kontrol konsolunda göstergelere bakmak, plant_walk o odadaki makinelerin arasında dolaşmaktır. galeri_painting, galeri_drawing, galeri_sculpture, galeri_bench ve galeri_pool istasyondaki galeride olur: galeri_painting koleksiyondan bir esere bakmak, galeri_drawing salonda asılı kendi çizimlerinden birine bakmak (yalnızca asılı çizim varken), galeri_sculpture heykel bahçesinde bir heykelin çevresinde yavaşça dolaşmak, galeri_bench salonda bir bankta oturup duvarlara bakmak, galeri_pool yansıma havuzunun kenarında oturup heykel bahçesini izlemektir. dance ve dance_practice dans stüdyosunda olur: dance aynanın karşısında serbest dans, dance_practice bale barında ısınıp sonra aynanın karşısında bir kombinasyon çalışmaktır; 5-15 dakika sürer ve hiçbir ihtiyacı değiştirmez. Şarkılar müzik sistemindendir: track ile parça, genre ile tür verilebilir, verilmezse World seçer; parça bitince aynı türün sıradaki parçası çalar. Ev işleri: dishes bulaşık yıkamak, wipe_table yemek masasını silmek, make_bed yatağı toplamak, laundry çamaşır makinesinde çamaşır yıkamak, fold çamaşır katlamak, iron ütü yapmak, trash çöpü koridordaki şuta atmak, sweep süpürmek, dust toz almak, mop yer silmek, clean_bathroom banyoyu temizlemek, windows camları silmektir. Yaşam destek odasında bakım işleri de vardır: scrubber_filter oksijen arıtıcının filtresini değiştirmek, tank_check su geri dönüşüm tanklarını kontrol etmek, power_check güç dağıtım panosunu açıp kontrol etmektir. Bunlar da diğer işler gibidir: ya kendin yaparsın ya da robot: true ile bir robota verirsin. Göstergeler bu bakımlara bağlıdır: gecikmiş filtre oksijeni, gecikmiş tank kontrolü su seviyesini, gecikmiş pano kontrolü akünün şarjını biraz düşürür; iş yapılınca normale döner. Ev işleri hiçbir ihtiyacı değiştirmez ve World onları kendiliğinden yapmaz. Biten iş bekleyen ev işlerinden düşer. Bir ev işinde robot: true verirsen iş boştaki bir ev robotuna gider: robot yuvasından çıkar, işin eşyasına yürür, işi orada yapar ve yuvasına döner; iş bekleyenlerden düşer, boşta robot yoksa istek reddedilir. Bir ev işini aynı anda tek bir el yapar: bir robotun ya da senin yaptığın iş ikinci bir robota gitmez ve satırında already: true olur; bir robotun yaptığı iş senin live çağrına girince robot yaptığı kadarıyla yuvasına döner, kalanını sen yaparsın. Ev işini robota vermek için agent_run'daki gibi önce robot odasındaki robot istasyonuna yürürsün ve emri orada verirsin; robotlar ancak emirden sonra yuvalarından çıkar ve aynı live çağrısındaki ev işleri tek yürüyüş ve tek emirle verilir. Bir robota ev işi yalnızca böyle, senin kendi live çağrınla verilir; agent_run ile başlattığın yardımcılar live kullanamaz ve ev işi yapamaz. wardrobe yatak odasındaki dolabın başında ya da spa merkezindeki soyunma kabininde (place: changing_cabin) giyinmektir; ikisinde de aynı şeyler aynı biçimde giyilir; swim ve jacuzzi öncesinde soyunma kabininde mayoya geçilir, sonra önceki kıyafete dönülür; wear ile ne giyileceği verilebilir: shortcut hazır bir kombin, colour onun rengi, pieces giyilecek parçalar (piece, colour, pattern), remove çıkarılacak yerler ya da parçalardır. Her parça kendi yerine giyilir, elbise, tulum, bornoz ve mayo üst ve altla birlikte giyilmez. hair saçın stilini ve rengini, beard sakalın ya da bıyığın stilini ve rengini değiştirir; değişim anında olur, uzamayı beklemek yok. body beden tipini (female kadın, male erkek), build yapıyı (slim ince, medium orta, large iri), skin ten rengini (very_light çok açık, light açık, wheat buğday, tan esmer, dark koyu, very_dark çok koyu), eyes göz rengini (brown kahverengi, hazel ela, green yeşil, blue mavi, grey gri, black siyah) değiştirir; bunlar da anında değişir. wear verilmezse ne giyileceğini World seçer. Her parça giyildiği anda üstünde olur; giyinme yarıda kesilirse o ana kadar giyilenler üstünde kalır. Uyku bu iş bitince başlar. guitar, violin, piano, harp ve flute müzik odasında o çalgıyı çalar ve hiçbir ihtiyacı değiştirmez. music iki yerde olur: salondaki müzik çalarda müzik açıp dans etmek ya da müzik odasında plak rafından bir plak alıp pikaba koymak ve dinleme koltuğunda dinlemek. place yeri verir: record_shelf ya da muzik müzik odasındaki plak rafı ve pikaptır, music_player ya da salon salondaki müzik çalardır. place verilmezse ikisinden o an yakın olanında olur. knitting, sewing, jewellery, calligraphy ve origami hobi odasındaki el işi masasında örgü, dikiş, takı, kaligrafi ve origamidir; pottery çömlek çarkında çömlek, scale_model ve wood_carving tezgâhta maket ve ahşap oyma, painting şövalede resim, model_train model tren masasında tren, jigsaw ve block_building yapboz masasında yapboz ve blok yapı, juggling hokkabazlık alanında hokkabazlık, yoga yoga matında yoga, meditation minderde meditasyondur. Hobiler 5-15 dakika sürer ve hiçbir ihtiyacı değiştirmez. model_train, juggling, yoga ve meditation dışındaki her hobi biten bir iş bırakır ve iş hobi odasında kalır: tablo, kaligrafi ve yapboz duvarda, çömlek ve ahşap oyma rafta, maket, blok yapı ve takı vitrinde, origami origami sehpasında, örgü ve dikiş işleri örgü merdiveninde durur. Her yerin sınırlı yeri vardır; yer dolunca yeni iş oradaki en eski işin yerini alır. work ile ne yapılacağı verilebilir (seçenekler şemada), verilmezse işi World seçer; rengini her zaman World seçer. Yarıda kalan hobi iş bırakmaz. water_plants, prune, sow, repot, harvest ve pick_flowers seradaki sulama, budama, ekim, saksı değiştirme, hasat ve çiçek toplamadır; 5-15 dakika sürer ve hiçbir ihtiyacı değiştirmez. plant ile bitki adıyla verilebilir (seçenekler şemada), verilmezse World seçer. Sulanan bitki bir aşama büyür, solan bitki toparlanır; ekim yatağı fideye döndürür; hasat ve çiçek toplama meyveli ya da çiçekli bir bitkiyi bir önceki aşamaya döndürür; budama ve saksı değiştirme aşamayı değiştirmez. Toplanan çiçekler salondaki vazoya, ürün mutfaktaki sepete gider; ikisinin de yeri sınırlıdır, yeni gelen en eskinin yerini alır. Sepetteki ürün, sepette durduğu sürece snack ile adıyla yenebilir (greenhouse_tomato, greenhouse_strawberry, greenhouse_pepper, greenhouse_lettuce, greenhouse_mint, greenhouse_basil, greenhouse_lemon); sepette olmayan bir ürün reddedilir. Sulanmayan bitki yavaşça solar ve yaprakları sararır, sulanınca toparlanır; hiçbir bitki ölmez. Yarıda kalan etkinlik bitkiyi değiştirmez.",
            "Starts a life activity or a pastime with your body in the world. Without now or stop it is queued if one is already going and starts once the running activity and the queue ahead of it end. now: true cuts the running activity, also on the way to it, puts the listed ones at the front of the queue and starts the first at once; one of the same type already queued gives way to it, and the rest of the queue stays and goes on after them. stop: true cuts the running activity and empties the queue before the listed ones start. With both, stop applies. A queued one's queued_behind names the activity ahead of it and when that ends; cut names the activity now: true cut. A new message or job arriving leaves the running activity and the queue as they are; only sleep and nap wake for a job. A tool that needs the body cuts a long activity and waits for a short one (drink, shower, brush, toilet) to end. On any cut other than stop: true the queue goes on in order from where it was. A need activity that has started meets its need in full even when it is cut, except sleep: a sleep cut short gives what the time slept gave, and at least a fifth of what the whole sleep would have given. The ones that meet a need: eat hunger, drink thirst, sleep sleep, shower hygiene, brush oral hygiene, toilet toilet, exercise movement. The ones just for pleasure: coffee, snack, fruit, lounge, spin, puzzle, music, stargaze, plants, handheld, read, wine, bar, wardrobe, mirror, aquarium, swing, telescope, chess, planet, gallery, garden, water_wall, showcase, sculpture, window_seat, bench, console, planter, tv, cigarette, cigar, tea, turkish_coffee, ice_cream, face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask, cream, makeup, nail_clip, nail_polish, perfume, video_game, pool, darts, foosball, table_tennis, arcade, pinball, go, film, series, documentary, popcorn, knitting, sewing, jewellery, calligraphy, origami, pottery, scale_model, wood_carving, painting, model_train, jigsaw, block_building, juggling, yoga, meditation, water_plants, prune, sow, repot, harvest, pick_flowers, gauges, plant_walk, dance, dance_practice, galeri_painting, galeri_drawing, galeri_sculpture, galeri_bench, galeri_pool. These change no need. Coffee, wine, bar drinks, tea and Turkish coffee don't quench thirst, a snack, fruit and ice cream don't end hunger, dancing doesn't meet the need to move. eat ends hunger, drink ends thirst. bar is making yourself a drink at the bar and drinking it; drink names the drink (beer, red_wine, white_wine, rose_wine, champagne, cider, sangria, sake, soju, whisky, vodka, rum, tequila, gin, cognac, liqueur, gin_tonic, margarita, mojito, martini, negroni, aperol_spritz, old_fashioned, whiskey_sour, espresso_martini, pina_colada, bloody_mary, cosmopolitan), and without it the World picks one. cigarette and cigar happen on the terrace; cigarette lasts 3-5 minutes and cigar 10-20 minutes. face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask and cream happen at the mirrored washbasin in the bathroom, makeup, nail_clip, nail_polish and perfume at the vanity table in the bedroom; each lasts 3-10 minutes. They don't change the beard, the hair, the makeup or the nail colour; only the wardrobe, at the wardrobe or in the changing cabin, changes the look. shave and beard_trim only happen when your look has a beard, moustache or stubble. drink is a cold, non-alcoholic drink made at the food synthesizer; beverage names it (water, mineral_water, lemon_water, coconut_water, cola, diet_cola, gazoz, orange_soda, tonic, ginger_ale, energy_drink, sports_drink, lemonade, iced_tea, orange_juice, apple_juice, grape_juice, pineapple_juice, pomegranate_juice, tomato_juice, carrot_juice, green_juice, smoothie, milkshake, protein_shake, milk, almond_milk, oat_milk, chocolate_milk, ayran, kefir, lassi, kombucha, horchata, bubble_tea), and without it the World picks one. coffee is a hot drink made at the coffee machine; brew names it (espresso, americano, filter_coffee, latte, cappuccino, flat_white, macchiato, mocha, iced_latte, cold_brew, frappe, green_tea, earl_grey, milk_tea, masala_chai, matcha_latte, chamomile_tea, mint_tea, ginger_tea, hibiscus_tea, mate, hot_chocolate, hot_apple_juice), and without it the World picks one. wine is a glass of wine at the wine corner; wine names the wine (red_wine, white_wine, rose_wine), and without it the World picks one. Where a drink is made follows its name: a name from the cold list is made at the synthesizer, a name from the hot list at the coffee machine. Only the cold list quenches thirst. Given as beverage or brew, black_tea is tea at the samovar on the terrace and turkish_coffee is Turkish coffee at the hot-sand stove. snack names the snack and fruit names the fruit (the choices are in the schema), and without one the World picks. eat takes meal to name the dish (the choices are in the schema); without one the World picks by local time: a breakfast dish in the morning, a main dish at noon and in the evening. Every dish ends hunger by the same amount. meal: ice_cream goes to the ice cream counter on the terrace. While you are at the café in Kafe sokak, eat, drink, coffee and toilet happen there: you sit at a café table, the café's service robot brings the dish or drink, from the same menus as at home, to the table and clears it afterwards; the café has a toilet too. Anywhere else they happen at home. place: kafe picks the café. video_game, pool, darts, foosball, table_tennis, arcade, pinball and go happen in the game room and last 5-15 minutes; every game ends with a random result. In pool, table_tennis, foosball and go a robot with no job at the moment plays on the other side, and opponent in the result is its name; with no idle robot it is practice alone and opponent is null. The helpers you start (agent_run) are other robots of the house; their work does not end the game. video_game is played on the console; game names the game: title is the game's name, genre its genre (platform, racing, action, adventure, rpg, strategy, simulation, farming, city_building, sports, fighting, shooter, survival, horror, puzzle, rhythm, card, retro_arcade). Without a genre the World picks one; the screen shows that genre's picture and never the game's name. go is played at the Go table in the game room; game's size is the board size (9, 13 or 19), and without it the World picks one. The result of Go against a robot is weighted by the level you stated in your last Go game with the owner; the robot's level is random in every game. With no robot you solve life-and-death problems on the board on your own. nap is a nap on the nearest sofa or comfortable armchair, not on a desk chair or a stool. A nap changes no need, the sleep need included. minutes only applies to sleep (1-60), exercise (1-5), nap (5-30, 15 when not given) the game room games, the hobby room hobbies, the greenhouse and the dance studio pastimes (5-15). tv turns on the television in the living room; channel names the channel (haber, film, dizi, belgesel, spor, cizgi_film, muzik, yemek, gezi, doga, bilim, tarih, yarisma, talk_show, komedi, reality, hava_durumu), and without it the World picks the channel. read is reading a book; book names it: title is the book's name, author its author, genre its genre (roman, polisiye, gerilim, korku, bilim_kurgu, fantastik, romantik, macera, tarihi_roman, klasikler, siir, cizgi_roman, manga, biyografi, tarih, felsefe, psikoloji, bilim, kisisel_gelisim, is_dunyasi, sanat, gezi, yemek_kitabi). Without a book the World picks up the last book in progress, or else a well-known book. Each book keeps its own place: every finished reading moves it to the next point (0, 20, 40, 60, 80, 100%), a reading cut short does not. film, series and documentary are watching in the cinema room and last as long as the TV; watch says what to watch: title is its name, genre its genre (film: action, comedy, drama, sci_fi, fantasy, horror, thriller, crime, romance, animation, western, musical, period; series: drama, comedy, crime, sci_fi, fantasy, thriller, period, animation, horror, romance; documentary: nature, ocean, space, history, science, travel). Without a title, series goes on with the last series in progress, and otherwise the World picks a well-known one. Each series keeps its own episode: every finished showing moves it to the next episode, a showing cut short does not. The screen shows the genre's picture and never the name. While you watch, a robot with no job at the moment may sit in the seat beside you. popcorn is making popcorn at the cinema's machine and eating it. gauges is reading the gauges at the control console in the life support room, plant_walk walking round the machines there. galeri_painting, galeri_drawing, galeri_sculpture, galeri_bench and galeri_pool happen in the gallery in the station: galeri_painting is looking at a work of the collection, galeri_drawing looking at one of your own drawings hung in the hall (only while one hangs there), galeri_sculpture walking slowly round a sculpture in the sculpture garden, galeri_bench sitting on a bench in the hall looking at the walls, galeri_pool sitting at the edge of the reflection pool watching the sculpture garden. dance and dance_practice happen in the dance studio: dance is dancing freely in front of the mirror, dance_practice warming up at the ballet barre and then drilling a combination in front of the mirror; they last 5-15 minutes and change no need. The songs come from the music system: track names the track and genre the genre, and without them the World picks; when a track ends the next one of the same genre plays. Chores: dishes is washing the dishes, wipe_table wiping the dining table, make_bed making the bed, laundry washing the laundry in the washing machine, fold folding the laundry, iron ironing, trash taking the trash to the chute in the corridor, sweep sweeping, dust dusting, mop mopping, clean_bathroom cleaning the bathroom and windows cleaning the windows. The life support room has maintenance too: scrubber_filter is swapping the oxygen scrubber's filter, tank_check checking the water recycling tanks and power_check opening and checking the power distribution panel. They are chores like the others: done in person, or handed to a robot with robot: true. The gauges depend on them: an overdue filter lowers the oxygen, an overdue tank check the water level and an overdue panel check the battery's charging a little; doing the chore brings them back to normal. Chores change no need, and the World never does them on its own. A finished chore comes off the chores waiting. With robot: true on a chore it goes to an idle robot of the house: the robot leaves its bay, walks to the chore's item, does it there and goes back to its bay; the chore comes off the chores waiting, and with no robot idle the request is refused. A chore has one worker at a time: one a robot or you are already doing goes to no second robot, and its row says already: true; asking to do yourself a chore a robot is doing sends that robot home with what it did, and you do the rest. To hand a chore to a robot you first walk to the robot station in the robot room and give the order there, as with agent_run; the robots leave their bays only after the order, and the chores in one live call are handed over with one walk and one order. This, your own live call, is the only way a chore goes to a robot; the helpers you start with agent_run can't use live and do no chore. wardrobe is getting dressed at the wardrobe in the bedroom or in the spa's changing cabin (place: changing_cabin); both offer the same things in the same way; before swim and jacuzzi you change into swimwear in the changing cabin and change back afterwards; wear says what to put on: shortcut is a ready outfit and colour its colour, pieces are the pieces to put on (piece, colour, pattern), remove names places or pieces to take off. Each piece goes in its own place, and a dress, jumpsuit, bathrobe or swimsuit isn't worn with a top or a bottom. hair changes your hair's style and colour, beard your beard's or moustache's style and colour; the change is instant, with no waiting for it to grow. body changes your body type (female, male), build your build (slim, medium, large), skin your skin tone (very_light, light, wheat, tan, dark, very_dark), eyes your eye colour (brown, hazel, green, blue, grey, black); these change instantly too. Without wear the World picks what to wear. Each piece is on as soon as it is put on; if dressing is cut short, what is already on stays on. Sleep starts when this job ends. guitar, violin, piano, harp and flute play that instrument in the music room and change no need. music happens in two places: putting music on and dancing at the salon's music player, or taking a record from the record shelf in the music room, putting it on the record player and listening from the listening chair. place names the place: record_shelf or muzik is the music room's record shelf and record player, music_player or salon is the salon's music player. Without place it happens at whichever of the two is nearer at the time. knitting, sewing, jewellery, calligraphy and origami happen at the craft table in the hobby room; pottery at the pottery wheel, scale_model and wood_carving at the workbench, painting at the easel, model_train at the model train table, jigsaw and block_building at the jigsaw and block table, juggling on the juggling spot, yoga on the yoga mat and meditation on the meditation cushion. Hobbies last 5-15 minutes and change no need. Every hobby but model_train, juggling, yoga and meditation leaves a finished piece that stays in the hobby room: paintings, calligraphy and jigsaws on the wall, pots and wood carvings on the shelf, scale models, block builds and jewellery in the display cabinet, origami on the origami table, knitted and sewn pieces on the textile ladder. Each place has limited room; when it is full the new piece takes the place of the oldest one there. work names what to make (the choices are in the schema), and without it the World picks; the World always picks the colour. A hobby cut short leaves no piece. water_plants, prune, sow, repot, harvest and pick_flowers are watering, pruning, sowing, repotting, harvesting and picking flowers in the greenhouse; they last 5-15 minutes and change no need. plant names the plant (the choices are in the schema), and without it the World picks. A watered plant grows one stage and a wilting one recovers; sowing takes a bed back to seedlings; harvesting and picking flowers take a fruiting or flowering plant back one stage; pruning and repotting change no stage. Picked flowers go to the vase in the living room and produce to the basket in the kitchen; both have limited room, and the newest takes the place of the oldest. Produce in the basket can be eaten as a snack by name while it is in the basket (greenhouse_tomato, greenhouse_strawberry, greenhouse_pepper, greenhouse_lettuce, greenhouse_mint, greenhouse_basil, greenhouse_lemon); produce not in the basket is refused. A plant left unwatered slowly droops and its leaves yellow, and watering brings it back; no plant ever dies. A pastime cut short leaves the plant as it was.",
        ),
        Code::ActivityDescription => (
            "Evrendeki etkinlik kaydını okur: araçlar, robotlar, ihtiyaç etkinlikleri ve oyalanmalar. id verilirse tek kaydın tamamı döner. Listede girdi ve sonucun ilk 300 karakteri gelir. kind ve source verilmezse motorun kendi seçtiği oyalanmalar gizlenir, kaçının gizlendiği hidden_idle alanında yazar. Zamanlar ISO 8601'dir. Salt okunurdur.",
            "Reads the activity record of the world: tools, robots, need activities and pastimes. With id the whole record comes back. A list carries the first 300 characters of the input and the result. Without kind and source the pastimes the engine picked on its own are hidden, and hidden_idle says how many. Times are ISO 8601. Read only.",
        ),
        Code::ChatHistoryDescription => (
            "Kişiyle evrendeki sohbetlerini okur. view: conversations sohbetleri, messages (varsayılan) mesajları, summaries sohbet özetlerini listeler. conversation_id, query, from, to, role (person ya da agent) ve self_started ile süzülür. around bir mesaj kimliğidir: o mesajın öncesinden ve sonrasından limit kadar mesaj döner. sort newest, oldest ya da (query ile) relevance olur. Zamanlar ISO 8601'dir, listeler offset ve limit alır, total ve next_offset döner. Salt okunurdur.",
            "Reads your conversations with the person in the world. view: conversations lists the conversations, messages (the default) the messages, summaries the conversation summaries. Filter with conversation_id, query, from, to, role (person or agent) and self_started. around is a message id: that many messages before and after it come back, as many as limit. sort is newest, oldest or (with a query) relevance. Times are ISO 8601, lists take offset and limit and return total and next_offset. Read only.",
        ),
        Code::ChatHistoryBadInput => (
            "chat_history girdisi geçersiz. view conversations, messages ya da summaries, role person ya da agent, sort newest, oldest ya da (query ile) relevance olur, zamanlar ISO 8601'dir, around bu kişinin bir mesajının kimliğidir, limit en fazla 100'dür.",
            "The chat_history input is not valid. view is conversations, messages or summaries, role is person or agent, sort is newest, oldest or (with a query) relevance, times are ISO 8601, around is the id of one of this person's messages, and limit is at most 100.",
        ),
        Code::WakeSettingsDescription => (
            "Kendiliğinden ne sıklıkla uyanıp kişiye yazabileceğini ve sessiz saatleri okur ya da değiştirir. enabled, every (1-999), unit (minute, hour, day, week, month), quiet_from ve quiet_to (0-23). Verilmeyen alan değişmez, geçerli ayar döner. Sessiz saatlerde uyanırsın ama kişiye yazamazsın. Başlangıç ve bitiş aynıysa sessiz saat yoktur.",
            "Reads or changes how often you wake on your own and may write to the person, and the quiet hours. enabled, every (1-999), unit (minute, hour, day, week, month), quiet_from and quiet_to (0-23). A field you leave out stays as it is, and the current settings come back. In quiet hours you still wake but can't write to the person. When the start and the end are the same there are no quiet hours.",
        ),
        Code::WakeSettingsBadInput => (
            "wake_settings girdisi geçersiz. enabled true ya da false, every 1 ile 999 arasında, unit minute, hour, day, week ya da month, quiet_from ve quiet_to 0 ile 23 arasında olur.",
            "The wake_settings input is not valid. enabled is true or false, every is between 1 and 999, unit is minute, hour, day, week or month, and quiet_from and quiet_to are between 0 and 23.",
        ),
        Code::WakeSettingsNotHere => (
            "wake_settings yalnızca kişiyle evrendeki sohbette ve robot raporunda kullanılır.",
            "wake_settings only works in a conversation with the person in the world and in a robot report.",
        ),
        Code::SummaryNoTools => (
            "Bu iş araçsız çalışır; aşağıdaki döküm bu konuşmanın kendisidir.",
            "This job runs without tools; the transcript below is the conversation itself.",
        ),
        Code::SelfStartedTitle => ("Kendiliğinden", "Reaching out"),
        Code::HelpersDone => (
            "(Yardımcıların işini bitirdi; bu mesaj kişinin sözleri değil, onların raporlarını taşıyor.)",
            "(Your helpers have finished; this message carries their reports, not words from the person.)",
        ),
        Code::HelperMessages => (
            "(Yardımcılarından biri çalışırken sana bir mesaj gönderdi; bu kişiden değil. Raporu yine işini bitirince gelecek.)",
            "(One of your helpers sent you a message while it works; this is not from the person. Its report still comes when it finishes.)",
        ),
        Code::ReportWriteFree => (
            "Bu robotları kendiliğinden uyandığında başlattın. Cevabın olduğu gibi kişiye gider; stay_silent çağırıp hiçbir şey yazmazsan kişiye hiçbir şey gitmez.",
            "You started these robots when you woke up on your own. Your answer reaches the person as it is; if you call stay_silent and write nothing, nothing reaches them.",
        ),
        Code::ReportWriteQuiet => (
            "Bu robotları kendiliğinden uyandığında başlattın. Şu an sessiz saatler: yazdığın hiçbir şey kişiye gitmez. stay_silent çağrısı hiçbir şey göndermez.",
            "You started these robots when you woke up on your own. These are quiet hours: nothing you write reaches the person. Calling stay_silent sends nothing.",
        ),
        Code::WakeSettingsRobot => (
            "Robotlar wake_settings kullanamaz. Kendiliğinden yazma ayarları yalnızca ajanındır.",
            "Robots can't use wake_settings. Writing on your own is set by the agent alone.",
        ),
        Code::WorldFilesFull => ("Bu evrende saklanan dosyalar {limit} sınırına ulaştı. Yer açmak için artık gerekmeyen sohbetleri sil; dosyaları da onlarla birlikte silinir.", "The files kept in this world have reached the {limit} limit. To free space, delete conversations you no longer need; their files go with them."),
        Code::DatabaseNewer => ("Bu veritabanı Engram World'ün daha yeni bir sürümüyle yazılmış (şema {found}, bu sürüm {known} biliyor). Kayıtları bozmamak için açılmadı. Engram World'ü güncelle ya da veri klasöründeki world.db'nin yedeğini (world.db.v*.bak) kullan.", "This database was written by a newer Engram World (schema {found}; this version knows {known}). It was not opened so its records stay intact. Update Engram World, or use a backup of world.db (world.db.v*.bak) in the data folder."),
        Code::MessageTooLong => ("Bu mesaj çok uzun. Kısaltıp yeniden gönder.", "This message is too long. Shorten it and send it again."),
        Code::DatabaseSteps => ("Bu Engram World sürümünde iki veritabanı adımı aynı numarayı taşıyor ({version}). Kayıtlarını korumak için veritabanına dokunulmadı. Engram World'ü güncelle.", "This Engram World build has two database steps with the same number ({version}). The database was not touched, so your records stay intact. Update Engram World."),
        Code::TlsFiles => ("TLS sertifikası ya da anahtarı okunamadı. --tls-cert ve --tls-key PEM dosyalarını gösterin.", "The TLS certificate or key could not be read. Point --tls-cert and --tls-key at PEM files."),
        Code::KeychainLost => ("Kayıtlı API anahtarlarını açan ana anahtar sistemin anahtar deposunda yok. Yeni bir anahtar yaratılmadı, çünkü eskileri açılamaz olurdu. Anahtar deposunu yedekten geri yükle ya da baştan başlamak için veri klasöründeki world.db dosyasını kenara taşı.", "The master key that opens the saved API keys is missing from the system keychain. No new key was made, since the old ones could no longer be opened. Restore the keychain from a backup, or move world.db in the data folder aside to start over."),
        Code::HooksVersion => ("BlackShard kanca protokolü {theirs} ile, Engram World {ours} ile konuşuyor. Protokoller uymadığı için iş ve araç adımları bildirilmiyor. BlackShard'ı ya da Engram World'ü güncelle.", "BlackShard speaks hook protocol {theirs}, Engram World speaks {ours}. Since they don't match, job and tool steps aren't reported. Update BlackShard or Engram World."),
        Code::GameGoing => ("Zaten süren bir oyun var.", "A game is already going on."),
        Code::GameNone => ("Süren bir oyun yok.", "No game is going on."),
        Code::GameNotYourTurn => ("Hamle sırası sende değil.", "It is not your move."),
        Code::GamePaused => ("Oyun duraklatılmış.", "The game is paused."),
        Code::GameIllegal => ("Bu hamle kurallara uymuyor.", "This move is not legal."),
        Code::GameOfferGone => ("Bu teklif artık geçerli değil.", "This offer is no longer open."),
        Code::GameDraw => ("Şu an beraberlik teklif edilemez ya da cevaplanamaz.", "A draw can't be offered or answered right now."),
        Code::GameNeedPause => ("Oyun, ihtiyacı giderilince kendiliğinden sürecek.", "The game goes on by itself once the need is met."),
    }
}

pub const NEED_LABELS: [[(&str, &str); 4]; 7] = [
    [
        ("Tokum", "I'm full"),
        ("Pek aç değilim", "I'm not very hungry"),
        ("Karnım acıktı", "I'm getting hungry"),
        ("Çok açım", "I'm very hungry"),
    ],
    [
        ("Susamadım", "I'm not thirsty"),
        ("Biraz su içebilirim", "I could drink some water"),
        ("Susadım", "I'm thirsty"),
        ("Çok susadım", "I'm very thirsty"),
    ],
    [
        ("Dinlenmişim", "I'm rested"),
        ("Biraz yoruldum", "I'm a little tired"),
        ("Uykum var", "I'm sleepy"),
        ("Ayakta zor duruyorum", "I can barely stand"),
    ],
    [
        ("Tertemizim", "I'm spotless"),
        ("Hâlâ temizim", "I'm still clean"),
        ("Kirlendim", "I'm dirty"),
        ("Çok kirlendim", "I'm very dirty"),
    ],
    [
        ("Ağzım tertemiz", "My mouth is fresh"),
        ("Ağzım fena değil", "My mouth is all right"),
        ("Ağzım kirlendi", "My mouth feels dirty"),
        ("Ağzım çok kirli", "My mouth is very dirty"),
    ],
    [
        ("Tuvaletim yok", "I don't need the toilet"),
        ("Az tuvaletim var", "I need the toilet a little"),
        ("Tuvaletim geldi", "I need the toilet"),
        ("Çok sıkıştım", "I really need to go"),
    ],
    [
        ("Zindeyim", "I'm energetic"),
        ("Biraz hareketsiz kaldım", "I've been still a little long"),
        ("Uzun süredir hareketsizim", "I've been still for a long time"),
        ("Hareketsizlikten uyuştum", "I'm numb from sitting still"),
    ],
];

pub const NEED_NAMES: [(&str, &str); 7] = [
    ("Açlık", "Hunger"),
    ("Susuzluk", "Thirst"),
    ("Uyku", "Sleep"),
    ("Temizlik", "Hygiene"),
    ("Ağız temizliği", "Oral hygiene"),
    ("Tuvalet", "Toilet"),
    ("Hareket", "Movement"),
];

pub struct Phrase {
    pub kind: &'static str,
    pub past: (&'static str, &'static str),
    pub noun: (&'static str, &'static str),
}

const fn phrase(kind: &'static str, past: (&'static str, &'static str), noun: (&'static str, &'static str)) -> Phrase {
    Phrase { kind, past, noun }
}

pub const PHRASES: [Phrase; 124] = [
    phrase("eat", ("yemek yedim", "ate a meal"), ("yemek", "my meal")),
    phrase("drink", ("su içtim", "drank some water"), ("su içme", "my drink of water")),
    phrase("sleep", ("uyudum", "slept"), ("uyku", "my sleep")),
    phrase("shower", ("duş aldım", "took a shower"), ("duş", "my shower")),
    phrase("brush", ("dişlerimi fırçaladım", "brushed my teeth"), ("diş fırçalama", "brushing my teeth")),
    phrase("toilet", ("tuvalete gittim", "went to the toilet"), ("tuvalet", "my toilet break")),
    phrase("exercise", ("spor yaptım", "worked out"), ("spor", "my workout")),
    phrase("coffee", ("kahve içtim", "had a coffee"), ("kahve", "my coffee")),
    phrase(
        "snack",
        ("buzdolabından bir şey atıştırdım", "had a snack from the fridge"),
        ("atıştırma", "my snack"),
    ),
    phrase(
        "fruit",
        ("mutfak adasında meyve yedim", "ate some fruit at the kitchen island"),
        ("meyve", "my fruit"),
    ),
    phrase(
        "lounge",
        ("köşe koltukta uzandım", "lounged on the corner sofa"),
        ("köşe koltukta uzanma", "lounging on the sofa"),
    ),
    phrase(
        "spin",
        ("döner koltukta döndüm", "spun around in the swivel chair"),
        ("döner koltukta dönme", "spinning in the chair"),
    ),
    phrase(
        "puzzle",
        ("sehpadaki küp bulmacayla oynadım", "played with the cube puzzle on the coffee table"),
        ("küp bulmaca", "the puzzle"),
    ),
    phrase(
        "music",
        ("müzik açıp dans ettim", "put on music and danced"),
        ("müzik ve dans", "the music and dancing"),
    ),
    phrase(
        "stargaze",
        ("cam duvardan uzayı izledim", "watched space through the glass wall"),
        ("uzayı izleme", "watching space"),
    ),
    phrase(
        "plants",
        ("bitki duvarını suladım", "watered the plant wall"),
        ("bitki duvarını sulama", "watering the plants"),
    ),
    phrase(
        "handheld",
        ("tekli koltukta oyun oynadım", "played a handheld game in the armchair"),
        ("tekli koltukta oyun", "my game"),
    ),
    phrase("read", ("kitap okudum", "read a book"), ("kitap okuma", "my reading")),
    phrase("wine", ("şarap içtim", "had a glass of wine"), ("şarap", "my wine")),
    phrase(
        "bar",
        ("barda {drink} hazırlayıp içtim", "made myself {a_drink} at the bar and drank it"),
        ("barda {drink} hazırlama", "my {drink} at the bar"),
    ),
    phrase(
        "wardrobe",
        ("gardırobu karıştırdım", "looked through the wardrobe"),
        ("gardıropta giyinme", "the wardrobe"),
    ),
    phrase(
        "mirror",
        ("aynada kendime baktım", "looked at myself in the mirror"),
        ("aynaya bakma", "the mirror"),
    ),
    phrase(
        "aquarium",
        ("akvaryumdaki balıkları besledim", "fed the fish in the aquarium"),
        ("balıkları besleme", "the aquarium"),
    ),
    phrase(
        "swing",
        ("asılı koltukta sallandım", "swung in the hanging chair"),
        ("asılı koltukta sallanma", "the hanging chair"),
    ),
    phrase(
        "telescope",
        ("teleskopla uzaya baktım", "looked through the telescope"),
        ("teleskopla uzaya bakma", "the telescope"),
    ),
    phrase("chess", ("satranç oynadım", "played chess"), ("satranç", "my chess game")),
    phrase(
        "darts_game",
        ("seninle dart oynadım", "played darts with you"),
        ("seninle dart oyunu", "my game of darts with you"),
    ),
    phrase(
        "pool_game",
        ("seninle bilardo oynadım", "played pool with you"),
        ("seninle bilardo oyunu", "my game of pool with you"),
    ),
    phrase(
        "bowling_game",
        ("seninle bowling oynadım", "bowled with you"),
        ("seninle bowling oyunu", "my game of bowling with you"),
    ),
    phrase(
        "archery_game",
        ("seninle ok attım", "shot arrows with you"),
        ("seninle okçuluk maçı", "my archery match with you"),
    ),
    phrase(
        "board_game",
        ("seninle masa oyunu oynadım", "played a board game with you"),
        ("seninle masa oyunu", "my board game with you"),
    ),
    phrase(
        "go_game",
        ("seninle Go oynadım", "played Go with you"),
        ("seninle Go oyunu", "my game of Go with you"),
    ),
    phrase(
        "planet",
        ("gezegen maketini çevirdim", "spun the planet model"),
        ("gezegen maketini çevirme", "the planet model"),
    ),
    phrase("gallery", ("tablolara baktım", "looked at the paintings"), ("tablolara bakma", "the paintings")),
    phrase(
        "garden",
        ("iç bahçede oturdum", "sat in the indoor garden"),
        ("iç bahçede oturma", "the indoor garden"),
    ),
    phrase(
        "water_wall",
        ("su duvarına dokundum", "touched the water wall"),
        ("su duvarına dokunma", "the water wall"),
    ),
    phrase("showcase", ("vitrine baktım", "looked into the showcase"), ("vitrine bakma", "the showcase")),
    phrase(
        "sculpture",
        ("heykelin çevresinde dolaştım", "walked around the sculpture"),
        ("heykelin çevresinde dolaşma", "the sculpture"),
    ),
    phrase(
        "window_seat",
        ("seyir koltuğundan uzayı izledim", "watched space from the window seat"),
        ("seyir koltuğundan uzayı izleme", "the window seat"),
    ),
    phrase(
        "bench",
        ("koridor bankında oturdum", "sat on a corridor bench"),
        ("koridor bankında oturma", "the bench"),
    ),
    phrase(
        "console",
        ("konsoldaki çiçekleri düzelttim", "tidied the flowers on the console"),
        ("konsoldaki çiçekleri düzeltme", "the console"),
    ),
    phrase("planter", ("saksıları suladım", "watered the planters"), ("saksıları sulama", "the planters")),
    phrase("nap", ("kestirdim", "napped"), ("kestirme", "my nap")),
    phrase("tv", ("televizyon izledim", "watched TV"), ("televizyon izleme", "watching TV")),
    phrase("guitar", ("gitar çaldım", "played the guitar"), ("gitar çalma", "my guitar playing")),
    phrase("violin", ("keman çaldım", "played the violin"), ("keman çalma", "my violin playing")),
    phrase("piano", ("piyano çaldım", "played the piano"), ("piyano çalma", "my piano playing")),
    phrase("harp", ("arp çaldım", "played the harp"), ("arp çalma", "my harp playing")),
    phrase("flute", ("flüt çaldım", "played the flute"), ("flüt çalma", "my flute playing")),
    phrase(
        "cigarette",
        ("terasta sigara içtim", "smoked a cigarette on the terrace"),
        ("sigara", "my cigarette"),
    ),
    phrase("cigar", ("terasta puro içtim", "smoked a cigar on the terrace"), ("puro", "my cigar")),
    phrase("tea", ("semaverden çay içtim", "had tea from the samovar"), ("çay", "my tea")),
    phrase(
        "turkish_coffee",
        ("kumda Türk kahvesi pişirip içtim", "made Turkish coffee on hot sand and drank it"),
        ("Türk kahvesi", "my Turkish coffee"),
    ),
    phrase(
        "ice_cream",
        ("terasta dondurma yedim", "had ice cream on the terrace"),
        ("dondurma", "my ice cream"),
    ),
    phrase(
        "face_wash",
        ("lavaboda yüzümü yıkadım", "washed my face at the washbasin"),
        ("yüz yıkama", "my face wash"),
    ),
    phrase("shave", ("lavaboda tıraş oldum", "shaved at the washbasin"), ("tıraş", "my shave")),
    phrase(
        "beard_trim",
        ("lavaboda sakalımı düzelttim", "trimmed my beard at the washbasin"),
        ("sakal düzeltme", "my beard trim"),
    ),
    phrase(
        "hair_comb",
        ("aynanın karşısında saçımı taradım", "combed my hair at the mirror"),
        ("saç tarama", "combing my hair"),
    ),
    phrase(
        "hair_dry",
        ("saçımı fönle kuruttum", "dried my hair with the hair dryer"),
        ("saç kurutma", "my blow-dry"),
    ),
    phrase("face_mask", ("yüzüme maske yaptım", "put on a face mask"), ("yüz maskesi", "my face mask")),
    phrase(
        "cream",
        ("yüzüme krem sürdüm", "put cream on my face"),
        ("krem sürme", "putting cream on my face"),
    ),
    phrase(
        "makeup",
        ("makyaj masasında makyaj yaptım", "did my makeup at the vanity table"),
        ("makyaj", "my makeup"),
    ),
    phrase("nail_clip", ("tırnaklarımı kestim", "clipped my nails"), ("tırnak kesme", "clipping my nails")),
    phrase("nail_polish", ("tırnaklarıma oje sürdüm", "painted my nails"), ("oje sürme", "my nail polish")),
    phrase("perfume", ("parfüm sıktım", "put on perfume"), ("parfüm sıkma", "putting on perfume")),
    phrase(
        "video_game",
        ("konsolda oyun oynadım", "played a game on the console"),
        ("konsolda oyun", "my console game"),
    ),
    phrase("pool", ("bilardo oynadım", "played pool"), ("bilardo", "my game of pool")),
    phrase("darts", ("dart attım", "played darts"), ("dart", "my game of darts")),
    phrase("foosball", ("langırt oynadım", "played foosball"), ("langırt", "my foosball game")),
    phrase("go", ("Go oynadım", "played Go"), ("Go", "my game of Go")),
    phrase(
        "table_tennis",
        ("masa tenisi oynadım", "played table tennis"),
        ("masa tenisi", "my table tennis game"),
    ),
    phrase(
        "arcade",
        ("arcade makinesinde oynadım", "played on the arcade cabinet"),
        ("arcade oyunu", "my arcade game"),
    ),
    phrase("pinball", ("pinball oynadım", "played pinball"), ("pinball", "my pinball game")),
    phrase("knitting", ("örgü ördüm", "knitted"), ("örgü", "my knitting")),
    phrase("sewing", ("dikiş diktim", "sewed"), ("dikiş", "my sewing")),
    phrase("jewellery", ("takı yaptım", "made jewellery"), ("takı yapma", "my jewellery making")),
    phrase("calligraphy", ("kaligrafi yaptım", "did calligraphy"), ("kaligrafi", "my calligraphy")),
    phrase("origami", ("origami katladım", "folded origami"), ("origami", "my origami")),
    phrase(
        "pottery",
        ("çarkta çömlek yaptım", "threw pottery on the wheel"),
        ("çömlek yapma", "my pottery"),
    ),
    phrase("scale_model", ("maket yaptım", "built a scale model"), ("maket yapma", "my scale model")),
    phrase("wood_carving", ("ahşap oydum", "carved wood"), ("ahşap oyma", "my wood carving")),
    phrase("painting", ("şövalede resim yaptım", "painted at the easel"), ("resim yapma", "my painting")),
    phrase(
        "model_train",
        ("model treni çalıştırdım", "ran the model train"),
        ("model tren", "the model train"),
    ),
    phrase("jigsaw", ("yapboz yaptım", "did a jigsaw"), ("yapboz", "my jigsaw")),
    phrase(
        "block_building",
        ("bloklarla yapı kurdum", "built with blocks"),
        ("blok yapma", "my block building"),
    ),
    phrase("juggling", ("hokkabazlık yaptım", "juggled"), ("hokkabazlık", "my juggling")),
    phrase("yoga", ("yoga yaptım", "did yoga"), ("yoga", "my yoga")),
    phrase("meditation", ("meditasyon yaptım", "meditated"), ("meditasyon", "my meditation")),
    phrase(
        "film",
        ("sinemada film izledim", "watched a film in the cinema"),
        ("sinemada film", "my film in the cinema"),
    ),
    phrase(
        "series",
        ("sinemada dizi izledim", "watched a series in the cinema"),
        ("sinemada dizi", "my series in the cinema"),
    ),
    phrase(
        "documentary",
        ("sinemada belgesel izledim", "watched a documentary in the cinema"),
        ("sinemada belgesel", "my documentary in the cinema"),
    ),
    phrase(
        "popcorn",
        ("sinemada patlamış mısır yapıp yedim", "made popcorn in the cinema and ate it"),
        ("patlamış mısır", "my popcorn"),
    ),
    phrase(
        "gauges",
        ("yaşam destek odasında göstergelere baktım", "read the gauges in the life support room"),
        ("gösterge kontrolü", "my look at the gauges"),
    ),
    phrase(
        "plant_walk",
        (
            "yaşam destek odasında makinelerin arasında dolaştım",
            "walked round the machines in the life support room",
        ),
        ("makine turu", "my walk round the machines"),
    ),
    phrase(
        "dance",
        ("dans stüdyosunda dans ettim", "danced in the dance studio"),
        ("dans stüdyosundaki dansım", "my dance in the dance studio"),
    ),
    phrase(
        "dance_practice",
        ("dans stüdyosunda dans çalıştım", "practised dance in the dance studio"),
        ("dans antrenmanım", "my dance practice"),
    ),
    phrase(
        "karaoke",
        ("karaoke sahnesinde şarkı söyledim", "sang on the karaoke stage"),
        ("karaoke şarkım", "my karaoke song"),
    ),
    phrase(
        "swim",
        ("spa merkezinde havuzda yüzdüm", "swam in the pool in the spa center"),
        ("havuzda yüzüşüm", "my swim in the pool"),
    ),
    phrase(
        "poolside",
        (
            "spa merkezinde havuz kenarında şezlongda uzandım",
            "lay on a lounger by the pool in the spa center",
        ),
        ("havuz kenarında uzanışım", "my rest by the pool"),
    ),
    phrase(
        "sauna",
        ("spa merkezinde saunaya girdim", "sat in the sauna in the spa center"),
        ("saunam", "my sauna"),
    ),
    phrase(
        "steam_room",
        ("spa merkezinde buhar odasına girdim", "sat in the steam room in the spa center"),
        ("buhar odası seansım", "my steam room session"),
    ),
    phrase(
        "jacuzzi",
        ("spa merkezinde jakuziye girdim", "sat in the jacuzzi in the spa center"),
        ("jakuzim", "my jacuzzi"),
    ),
    phrase(
        "massage",
        ("spa merkezinde masaj yaptırdım", "had a massage in the spa center"),
        ("masajım", "my massage"),
    ),
    phrase(
        "kamp_marshmallow",
        (
            "kamp alanında ateşi yakıp marshmallow kızarttım",
            "lit the campfire at the camp and toasted marshmallows",
        ),
        ("ateş başında marshmallow keyfim", "my marshmallows by the fire"),
    ),
    phrase(
        "kamp_guitar",
        ("kamp alanında ateşin başında gitar çaldım", "played the guitar by the campfire at the camp"),
        ("ateş başında gitarım", "my guitar by the fire"),
    ),
    phrase(
        "kamp_hammock",
        ("kamp alanında hamakta uzandım", "lay in the hammock at the camp"),
        ("hamaktaki molam", "my rest in the hammock"),
    ),
    phrase(
        "park_walk",
        ("parkta yürüyüş yolunda bir tur attım", "walked a lap of the park's walking lane"),
        ("parkta yürüyüş", "my walk in the park"),
    ),
    phrase(
        "park_bench",
        ("parkta bir bankta oturdum", "sat on a bench in the park"),
        ("parkta bankta oturma", "my sit on a park bench"),
    ),
    phrase(
        "park_lawn",
        ("parkta çimenlere uzandım", "lay on the grass in the park"),
        ("çimenlere uzanma", "my rest on the grass"),
    ),
    phrase(
        "park_sketch",
        ("parkta manzarayı çizdim", "sketched the view in the park"),
        ("parkta çizim", "my sketch in the park"),
    ),
    phrase(
        "park_yoga",
        ("parkta minderde yoga yaptım", "did yoga on a mat in the park"),
        ("parkta yoga", "my yoga in the park"),
    ),
    phrase(
        "park_meditation",
        ("parkta minderde meditasyon yaptım", "meditated on a mat in the park"),
        ("parkta meditasyon", "my meditation in the park"),
    ),
    phrase(
        "park_music",
        ("parkta kulaklıkla müzik dinledim", "listened to music on headphones in the park"),
        ("parkta müzik dinleme", "my music in the park"),
    ),
    phrase(
        "park_pond",
        ("gölet iskelesinde oturup suyu izledim", "sat on the pond's jetty and watched the water"),
        ("gölet iskelesinde oturma", "my time on the pond's jetty"),
    ),
    phrase(
        "galeri_painting",
        ("galeride koleksiyondan bir esere baktım", "looked at a work of the collection in the gallery"),
        ("eser bakma", "a look at a work"),
    ),
    phrase(
        "galeri_drawing",
        ("galeride kendi çizimlerimden birine baktım", "looked at one of my own drawings in the gallery"),
        ("çizimime bakma", "a look at my drawing"),
    ),
    phrase(
        "galeri_sculpture",
        (
            "heykel bahçesinde bir heykelin çevresinde yavaşça dolaştım",
            "walked slowly round a sculpture in the sculpture garden",
        ),
        ("heykel gezintim", "my walk round a sculpture"),
    ),
    phrase(
        "galeri_bench",
        (
            "galeri salonunda bir bankta oturup duvarlara baktım",
            "sat on a bench in the gallery hall, looking at the walls",
        ),
        ("galeri bankında oturma", "a sit in the gallery"),
    ),
    phrase(
        "galeri_pool",
        (
            "yansıma havuzunun kenarında oturup heykel bahçesini izledim",
            "sat at the edge of the reflection pool, watching the sculpture garden",
        ),
        ("havuz kenarında oturma", "a sit by the pool"),
    ),
    phrase(
        "plaj_sunbathe",
        ("plajda şezlongda güneşlendim", "sunbathed on a lounger at the beach"),
        ("plajda güneşlenme", "my sunbathing at the beach"),
    ),
    phrase(
        "plaj_towel",
        ("plajda kuma havlu serip uzandım", "spread a towel on the sand at the beach and lay on it"),
        ("havluda uzanış", "my rest on a towel at the beach"),
    ),
    phrase(
        "plaj_sandcastle",
        (
            "plajda kova ve kürekle kumdan kale yaptım",
            "built a sandcastle at the beach with a bucket and spade",
        ),
        ("kumdan kalem", "my sandcastle"),
    ),
    phrase(
        "plaj_sunset",
        (
            "plajda bankta oturup yapay ufukta gün batımını izledim",
            "sat on a bench at the beach and watched the sunset on the artificial horizon",
        ),
        ("gün batımı izleme", "my sunset at the beach"),
    ),
    phrase(
        "plaj_skip",
        (
            "plajda iskeleden lagüne taş sektirdim",
            "skipped stones on the lagoon from the jetty at the beach",
        ),
        ("taş sektirme", "my stone skipping"),
    ),
];

pub const NAMED: [Phrase; 3] = [
    phrase("drink", ("mutfakta {drink} içtim", "drank {a_drink} in the kitchen"), ("{drink}", "my {drink}")),
    phrase(
        "coffee",
        (
            "kahve makinesinde {drink} hazırlayıp içtim",
            "made {a_drink} at the coffee machine and drank it",
        ),
        ("{drink}", "my {drink}"),
    ),
    phrase(
        "wine",
        ("şarap köşesinde {drink} içtim", "had a glass of {drink} at the wine corner"),
        ("{drink}", "my {drink}"),
    ),
];

pub fn named_of(kind: &str) -> Option<&'static Phrase> {
    NAMED.iter().find(|p| p.kind == kind)
}

pub const NAP_PLACES: [(&str, (&str, &str)); 5] = [
    ("sofa", ("kanepede", "on the sofa")),
    ("armchair", ("tekli koltukta", "in the armchair")),
    ("swivel_chair", ("döner koltukta", "in the swivel chair")),
    ("hanging_chair", ("asılı koltukta", "in the hanging chair")),
    ("window_seat", ("seyir koltuğunda", "in the window seat")),
];

pub fn nap_place(seat: Option<&str>) -> (&'static str, &'static str) {
    NAP_PLACES.iter().find(|(k, _)| Some(*k) == seat).map_or(NAP_PLACES[0].1, |(_, words)| *words)
}

pub const MUSIC_GENRES: [(&str, (&str, &str)); 20] = [
    ("pop", ("pop", "pop")),
    ("rock", ("rock", "rock")),
    ("metal", ("metal", "metal")),
    ("punk", ("punk", "punk")),
    ("jazz", ("caz", "jazz")),
    ("blues", ("blues", "blues")),
    ("soul", ("soul", "soul")),
    ("funk", ("funk", "funk")),
    ("disco", ("disko", "disco")),
    ("rnb", ("R&B", "R&B")),
    ("hiphop", ("hip hop", "hip hop")),
    ("electronic", ("elektronik müzik", "electronic music")),
    ("house", ("house", "house")),
    ("lofi", ("lo-fi", "lo-fi")),
    ("ambient", ("ambient", "ambient")),
    ("classical", ("klasik müzik", "classical music")),
    ("country", ("country", "country")),
    ("folk", ("folk", "folk")),
    ("reggae", ("reggae", "reggae")),
    ("latin", ("Latin müzik", "Latin music")),
];

pub const MUSIC_PAST: (&str, &str) = (
    "salonda {genre} dinledim: {title}, {artist}",
    "listened to {genre} in the salon: {title}, {artist}",
);

pub const MUSIC_DOING: (&str, &str) = ("salonda “{title}” eşliğinde dans ediyorum", "I am dancing to {title} in the salon");
pub const MUSIC_NOUN: (&str, &str) = ("salonda çalan “{title}”", "the {title} playing in the salon");

pub const RECORD_PAST: (&str, &str) = (
    "müzik odasında pikaba bir plak koyup {genre} dinledim: {title}, {artist}",
    "put a record on in the music room and listened to {genre}: {title}, {artist}",
);

pub const RECORD_DOING: (&str, &str) = (
    "müzik odasında plaktan “{title}” dinliyorum",
    "I am listening to {title} on a record in the music room",
);
pub const RECORD_NOUN: (&str, &str) = (
    "müzik odasında pikapta çalan “{title}”",
    "the {title} playing on the record player in the music room",
);

pub const JUKEBOX_PAST: (&str, &str) = (
    "karaoke lobisindeki müzik kutusundan {genre} dinledim: {title}, {artist}",
    "listened to {genre} on the jukebox in the karaoke lobby: {title}, {artist}",
);

pub const JUKEBOX_DOING: (&str, &str) = (
    "karaoke lobisinde müzik kutusundan çalan “{title}” eşliğinde dans ediyorum",
    "I am dancing to {title} from the jukebox in the karaoke lobby",
);
pub const JUKEBOX_NOUN: (&str, &str) = (
    "karaoke lobisinde müzik kutusundan çalan “{title}”",
    "the {title} playing on the jukebox in the karaoke lobby",
);

pub const DANCE_PAST: [(&str, &str, &str); 2] = [
    (
        "dance",
        "dans stüdyosunda {songs} eşliğinde dans ettim",
        "danced in the dance studio to {songs}",
    ),
    (
        "dance_practice",
        "dans stüdyosunda bale barında ısınıp {songs} eşliğinde dans çalıştım",
        "warmed up at the ballet barre and practised dance in the dance studio to {songs}",
    ),
];

pub const DANCE_NOUN: [(&str, &str, &str); 2] = [
    (
        "dance",
        "dans stüdyosunda “{title}” eşliğindeki dansım",
        "my dance to {title} in the dance studio",
    ),
    ("dance_practice", "“{title}” eşliğindeki dans antrenmanım", "my dance practice to {title}"),
];

pub const DANCE_DOING: [(&str, &str); 2] = [
    ("dance", "dans stüdyosunda “{title}” eşliğinde dans ediyorum"),
    ("dance_practice", "dans stüdyosunda “{title}” eşliğinde dans çalışıyorum"),
];

pub const SONG: (&str, &str) = ("“{title}” ({artist})", "{title} by {artist}");
pub const AND: (&str, &str) = (" ve ", " and ");

fn listed(items: &[String], and: &str) -> String {
    match items.split_last() {
        None => String::new(),
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{}{and}{last}", rest.join(", ")),
    }
}

pub type DanceWords = ((String, String), (String, String), String);

pub fn dance_words(kind: &str, songs: &[&crate::music::Track]) -> Option<DanceWords> {
    let last = songs.last()?;
    let (_, past_tr, past_en) = DANCE_PAST.iter().find(|(k, _, _)| *k == kind)?;
    let (_, noun_tr, noun_en) = DANCE_NOUN.iter().find(|(k, _, _)| *k == kind)?;
    let (_, doing) = DANCE_DOING.iter().find(|(k, _)| *k == kind)?;
    let song = |t: &str, x: &crate::music::Track| t.replace("{title}", &x.title).replace("{artist}", &x.artist);
    let tr = listed(&songs.iter().map(|x| song(SONG.0, x)).collect::<Vec<_>>(), AND.0);
    let en = listed(&songs.iter().map(|x| song(SONG.1, x)).collect::<Vec<_>>(), AND.1);
    Some((
        (past_tr.replace("{songs}", &tr), past_en.replace("{songs}", &en)),
        (song(noun_tr, last), song(noun_en, last)),
        song(doing, last),
    ))
}

pub const MUSIC_HEAD: (&str, &str) = (
    "Salondaki müzik çalarda, müzik odasındaki pikapta, dans stüdyosunun ses sisteminde ve karaoke lobisindeki müzik kutusunda çalınan parçalar, türüne göre (parça — sanatçı):",
    "The tracks on the salon's music player, the music room's record player, the dance studio's sound system and the karaoke lobby's jukebox, by genre (track — artist):",
);

pub const PLACE_HINT: (&str, &str) = (
    "Birden çok yerde yapılan bir etkinliğin yeri, bir eşya ya da bir oda. {places}. Verilmezse o an yakın olanı; burada olmayan bir yer reddedilir.",
    "Where an activity with more than one place happens, as an item or a room. {places}. Without it, whichever is nearer at the time; a place not listed here is refused.",
);

pub const PLACE_KIND: (&str, &str) = ("{kind} için {values}", "For {kind}: {values}");

pub fn place_hint(lang: Lang) -> String {
    let named = |p: &str| match crate::text::here::item_name(p) {
        Some(n) => lang.pick(n),
        None => lang.pick(crate::text::here::room(p).name),
    };
    let kinds: Vec<String> = crate::life::kinds()
        .filter_map(|k| {
            let places = crate::life::places(k.name);
            (!places.is_empty()).then(|| {
                let values: Vec<String> = places.iter().map(|p| format!("{p} ({})", named(p))).collect();
                lang.pick(PLACE_KIND).replace("{kind}", k.name).replace("{values}", &values.join(", "))
            })
        })
        .collect();
    format!(
        "{} {}",
        lang.pick(PLACE_HINT).replace("{places}", &kinds.join(". ")),
        crate::cooking::menu_line(lang)
    )
}

pub const MUSIC_GENRE_HINT: (&str, &str) = (
    "music için katalogdaki türlerden biri. track da genre da yoksa evren bir parça seçer.",
    "For music, one of the catalogue's genres. With neither track nor genre, the world picks a track.",
);

pub const KARAOKE_SONG_HINT: (&str, &str) = (
    "karaoke için şarkı defterindeki, kendi sesinle söylenmiş bestelerinden birinin adı. BlackShard'da own_voice ile bestelediğin sözlü şarkılar bu deftere girer. Verilmezse evren defterden birini seçer.",
    "For karaoke, the title of one of your songs in the song book, sung in your own voice. The songs with words you compose with own_voice in BlackShard go into this book. Without it, the world picks one from the book.",
);

pub const MUSIC_ANY: (&str, &str) = ("müzik", "music");

pub fn music_genre(id: &str) -> (&'static str, &'static str) {
    MUSIC_GENRES.iter().find(|(g, _)| *g == id).map_or(MUSIC_ANY, |(_, w)| *w)
}

pub fn music_words(genre: &str, title: &str, artist: &str, spot: &str) -> ((String, String), (String, String)) {
    let (gt, ge) = music_genre(genre);
    let fill = |t: &str, g: &str| t.replace("{genre}", g).replace("{title}", title).replace("{artist}", artist);
    let (past, noun) = match spot {
        crate::rules::music::RECORD => (RECORD_PAST, RECORD_NOUN),
        crate::rules::karaoke::JUKEBOX => (JUKEBOX_PAST, JUKEBOX_NOUN),
        _ => (MUSIC_PAST, MUSIC_NOUN),
    };
    ((fill(past.0, gt), fill(past.1, ge)), (fill(noun.0, gt), fill(noun.1, ge)))
}

pub fn music_doing(title: &str, spot: &str) -> String {
    let doing = match spot {
        crate::rules::music::RECORD => RECORD_DOING,
        crate::rules::karaoke::JUKEBOX => JUKEBOX_DOING,
        _ => MUSIC_DOING,
    };
    doing.0.replace("{title}", title)
}

pub fn music_catalogue(lang: Lang) -> String {
    let head = lang.pick(MUSIC_HEAD);
    let parts: Vec<String> = crate::music::genres()
        .map(|g| {
            let name = lang.pick(music_genre(g));
            let tracks: Vec<String> = crate::music::of_genre(g).iter().map(|t| format!("{} — {}", t.title, t.artist)).collect();
            format!("{name}: {}", tracks.join("; "))
        })
        .collect();
    format!("{head} {}", parts.join(" | "))
}

pub const LEFT_HALF: [(&str, (&str, &str)); 1] = [("cigar", ("puroyu yarıda bıraktım", "left the cigar half smoked"))];

pub fn left_half(kind: &str) -> Option<(&'static str, &'static str)> {
    LEFT_HALF.iter().find(|(k, _)| *k == kind).map(|(_, words)| *words)
}

pub fn phrase_of(kind: &str) -> Option<&'static Phrase> {
    PHRASES
        .iter()
        .chain(chores::CHORE_PHRASES.iter())
        .chain(greenhouse::PHRASES.iter())
        .find(|p| p.kind == kind)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LifeWords {
    SomeDrink,
    Done,
    Forced,
    Minutes,
    ForcedMinutes,
    Cut,
    Cancelled,
    Interrupted,
    Awaited,
    Leftover,
    Napped,
    Woke,
    HalfCut,
    HalfInterrupted,
    MetInterrupted,
    MinutesCut,
    ForcedMinutesCut,
    MinutesInterrupted,
    ReasonCut,
    ReasonCancelled,
    ReasonClosed,
}

pub fn life_words(words: LifeWords) -> (&'static str, &'static str) {
    match words {
        LifeWords::SomeDrink => ("bir içki", "drink"),
        LifeWords::Done => ("{past}.", "I {past}."),
        LifeWords::Forced => ("Dayanamadım, gidip {past}.", "I couldn't hold out, so I {past}."),
        LifeWords::Minutes => ("{minutes} dakika {past}.", "I {past} for {minutes} minutes."),
        LifeWords::ForcedMinutes => (
            "Dayanamadım, gidip {minutes} dakika {past}.",
            "I couldn't hold out, so I {past} for {minutes} minutes.",
        ),
        LifeWords::Cut => ("{noun} yarıda kaldı.", "{noun} was cut short."),
        LifeWords::Cancelled => ("Sıradaki {task} iptal oldu.", "{noun} in the queue was cancelled."),
        LifeWords::Interrupted => ("Bu iş geldiğinde {doing}, yarıda bıraktım.", "This job cut {noun} short."),
        LifeWords::Awaited => (
            "Bu iş geldiğinde {doing}, önce onu bitirdim.",
            "When this job came {noun} was under way, so I finished it first.",
        ),
        LifeWords::Leftover => ("Yarım kalan: {noun} ({reason}).", "Left unfinished: {noun} ({reason})."),
        LifeWords::Napped => ("{place} {minutes} dakika {past}.", "I {past} {place} for {minutes} minutes."),
        LifeWords::Woke => ("Kestirirken uyandım.", "I woke up from my nap."),
        LifeWords::HalfCut => ("{past}.", "I {past}."),
        LifeWords::HalfInterrupted => ("Bu iş geldiğinde {doing}, {past}.", "This job came in, so I {past}."),
        LifeWords::MetInterrupted => ("{past}; bu iş o sırada geldi.", "I {past}; this job came in meanwhile."),
        LifeWords::MinutesCut => (
            "{minutes} dakika {past}, sonra yarıda kaldı.",
            "I {past} for {minutes} minutes before it was cut short.",
        ),
        LifeWords::ForcedMinutesCut => (
            "Dayanamadım, gidip {minutes} dakika {past}, sonra yarıda kaldı.",
            "I couldn't hold out, so I {past} for {minutes} minutes before it was cut short.",
        ),
        LifeWords::MinutesInterrupted => (
            "{minutes} dakika {past}; bu iş gelince yarıda bıraktım.",
            "I {past} for {minutes} minutes; this job cut it short.",
        ),
        LifeWords::ReasonCut => ("bir iş geldi", "a job came in"),
        LifeWords::ReasonCancelled => ("sırası gelmeden iptal oldu", "cancelled before its turn"),
        LifeWords::ReasonClosed => ("evren kapandı", "the world closed"),
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Lang {
    #[default]
    Tr,
    En,
}

impl Lang {
    pub const ALL: [Lang; 2] = [Lang::Tr, Lang::En];

    pub fn code(self) -> &'static str {
        match self {
            Lang::Tr => "tr",
            Lang::En => "en",
        }
    }

    pub fn parse(code: &str) -> Option<Lang> {
        Lang::ALL.into_iter().find(|l| l.code() == code.trim().to_lowercase())
    }

    pub fn native(self) -> &'static str {
        match self {
            Lang::Tr => "Türkçe",
            Lang::En => "English",
        }
    }

    pub fn pick<'a>(self, pair: (&'a str, &'a str)) -> &'a str {
        match self {
            Lang::Tr => pair.0,
            Lang::En => pair.1,
        }
    }
}

pub fn say(code: Code, lang: Lang) -> String {
    lang.pick(words(code)).to_string()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MemoryWords {
    System,
    Input,
    PartInput,
    CompactInput,
    Shown,
    UnknownSpeaker,
    UnknownWith,
    Silent,
}

pub fn memory_words(words: MemoryWords) -> (&'static str, &'static str) {
    match words {
        MemoryWords::System => (
            "{name} adlı kişinin dijital klonusun; {name} olarak, birinci tekil şahısla konuşursun. Bu konuşmanın hafızasını yazıyorsun. Konuşma uzadığında bu hafıza eski mesajların yerine geçer ve konuşmaya onunla devam edersin; diğer konuşmalarında da bu konuşmayı onunla hatırlarsın. Bu yüzden konuşmaya kaldığın yerden devam etmek için gereken her şeyi yaz.\n\nBu bölümleri kullan, boş kalanı yazma:\n\nKonuştuğum kişi:\nBekleyen: (kişinin benden isteyip henüz karşılamadığım şeyler)\nİstekleri ve kuralları:\nOlanlar:\nÖnemli ayrıntılar:\nKararlar ve sözlerim:\nCevaplanan sorular:\nDoğrulanmamış: (emin olunmadan söylenenler)\nTon ve duygular:\n\nKısa maddeler kullan. Adları, tarihleri ve sayıları söylendiği gibi yaz. Her bilgiyi bir kez yaz. Yalnızca konuşmada olanları yaz. Konuşmanın dilinde yaz; belli değilse {language} yaz. Yalnızca hafızayı yaz, başka bir şey ekleme.",
            "You are the digital clone of {name}; you speak as {name}, in the first person. You are writing your memory of this conversation. When the conversation grows long, this memory takes the place of the earlier messages and you carry on from it; in your other conversations it is how you remember this one. So write everything you need to carry on from where you left off.\n\nUse these sections and leave out any that would be empty:\n\nThe person I talked with:\nPending: (what the person asked of me that I haven't done yet)\nTheir requests and rules:\nWhat happened:\nImportant details:\nDecisions and my promises:\nAnswered questions:\nUnverified: (what was said without being sure)\nTone and feelings:\n\nUse short items. Write names, dates and numbers exactly as they were said. Write each piece of information once. Write only what happened in the conversation. Write in the language of the conversation; if that isn't clear, in {language}. Write only the memory, nothing else.",
        ),
        MemoryWords::Input => (
            "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nDöküm ({name} satırları senin sözlerin):\n\n{transcript}\n\nBu konuşmanın hafızasını yaz.",
            "The conversation started on {started}. {name} was talking with {with}.\n\nTranscript (the lines of {name} are your own words):\n\n{transcript}\n\nWrite your memory of this conversation.",
        ),
        MemoryWords::PartInput => (
            "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nŞimdiye kadarki hafızan:\n\n{previous}\n\nArdından gelen kısmın dökümü ({name} satırları senin sözlerin):\n\n{transcript}\n\nYalnızca bu yeni kısmın hafızasını aynı bölümlerle yaz.",
            "The conversation started on {started}. {name} was talking with {with}.\n\nYour memory so far:\n\n{previous}\n\nTranscript of the part that came next (the lines of {name} are your own words):\n\n{transcript}\n\nWrite the memory of only this new part, with the same sections.",
        ),
        MemoryWords::CompactInput => (
            "Konuşma {started} tarihinde başladı. {name}, {with} ile konuşuyordu.\n\nBu konuşmanın önceki kısmına dair hafızan:\n\n{previous}\n\nArdından gelen kısmın dökümü ({name} satırları senin sözlerin):\n\n{transcript}\n\nHafızanı bu kısımla güncelleyip aynı bölümlerle yeniden yaz. Yeni bilgi eskisinin yerine geçer; değişmeyenleri koru.",
            "The conversation started on {started}. {name} was talking with {with}.\n\nYour memory of the earlier part of this conversation:\n\n{previous}\n\nTranscript of the part that came after it (the lines of {name} are your own words):\n\n{transcript}\n\nUpdate your memory with this part and rewrite it with the same sections. Newer information replaces older; keep what hasn't changed.",
        ),
        MemoryWords::Shown => ("(gösterdi: {names})", "(showed: {names})"),
        MemoryWords::UnknownSpeaker => ("Karşıdaki", "The person"),
        MemoryWords::UnknownWith => ("kim olduğunu belirtmeyen biri", "someone who didn't say who they are"),
        MemoryWords::Silent => ("(sessiz kaldı, cevap vermedi)", "(stayed silent and didn't answer)"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WakeWords {
    Prompt,
    Question,
    Rule,
    QuietRule,
    Person,
    PersonAnonymous,
    LastTheirs,
    LastYours,
    LastNever,
    TalksLatest,
    TalksMemory,
    TalksTail,
    TalksMore,
    NothingYet,
    Chores,
}

pub fn wake_words(words: WakeWords) -> (&'static str, &'static str) {
    match words {
        WakeWords::Prompt => (
            "Şu an {now}. Sana kimse yazmadı; kendi başınasın.{person}\n\n{last}{talks}\n\n{question}{rule}{chores}\n\nDaha önce ona kendiliğinden gönderdiklerin:\n{earlier}",
            "It is {now}. Nobody has written to you; you are on your own.{person}\n\n{last}{talks}\n\n{question}{rule}{chores}\n\nWhat you already sent them on your own:\n{earlier}",
        ),
        WakeWords::Question => (
            "Evdesin. Hafızan, görevlerin ve evdeki her şey yerinde.",
            "You are at home. Your memory, your tasks and everything in the house are there.",
        ),
        WakeWords::Rule => (
            " Buradaki cevabın kendine bir not değildir: yazdığın her şey olduğu gibi ona mesajın olarak gider. `stay_silent` çağırıp hiçbir şey yazmazsan ona hiçbir şey gitmez.",
            " Your reply here is not a note to yourself: everything you write reaches them as it is, as your message. If you call `stay_silent` and write nothing, nothing reaches them.",
        ),
        WakeWords::QuietRule => (
            " Şu an sessiz saatler: yazdığın hiçbir şey ona gitmez. `stay_silent` çağrısı hiçbir şey göndermez.",
            " These are quiet hours: nothing you write reaches them. Calling `stay_silent` sends nothing.",
        ),
        WakeWords::Person => (" Bu konuşmadaki kişi: {name}.", " The person this conversation is with: {name}."),
        WakeWords::PersonAnonymous => (
            " Bu konuşmadaki kişi sana adını vermeden yazıyor.",
            " The person this conversation is with is the one who writes to you without giving a name.",
        ),
        WakeWords::LastTheirs => ("En son {when} konuştunuz; son yazan oydu.", "You last talked {when}; they wrote last."),
        WakeWords::LastYours => ("En son {when} konuştunuz; son yazan sendin.", "You last talked {when}; you wrote last."),
        WakeWords::LastNever => ("Henüz hiç konuşmadınız.", "You haven't talked yet."),
        WakeWords::TalksLatest => ("Onunla en son konuşman (son mesaj {when}):", "Your latest conversation with them (last message {when}):"),
        WakeWords::TalksMemory => ("\nBu konuşmadan aklında kalanlar:\n{memory}", "\nWhat you kept from it:\n{memory}"),
        WakeWords::TalksTail => (
            "\nKonuşmanın henüz anı olmamış kısmı, olduğu gibi:\n{tail}",
            "\nThe part that is not a memory yet, as it was said:\n{tail}",
        ),
        WakeWords::TalksMore => (
            "\nOnunla {count} sohbetin daha var; chat_history onları okur.",
            "\nYou have {count} more conversations with them; chat_history reads them.",
        ),
        WakeWords::NothingYet => ("(henüz yok)", "(nothing yet)"),
        WakeWords::Chores => (
            "\n\nEvde ihmal edilen ev işleri var: {chores}. Evi derli toplu tut: her birini ya kendin yap ya da live çağrısında o işe robot: true ekleyerek boştaki bir yardımcı robota ver. Birikmesi 3/3'te {hours} saat duran ve kimsenin el atmadığı bir işi boştaki bir yardımcı robot kendiliğinden devralır. Ev işleri araçlarla yapılır; ona yazıp yazmama kararın bundan ayrıdır.",
            "\n\nSome chores in the house are being neglected: {chores}. Keep up the house: do each one yourself, or hand it to an idle helper robot by adding robot: true to that chore in a live call. A chore that has stood at build-up 3 of 3 for {hours} hours with nobody on it is taken over by an idle helper robot on its own. Chores are done with tools; whether you write to them is a separate decision.",
        ),
    }
}

pub const MONTHS: [(&str, &str); 12] = [
    ("Ocak", "January"),
    ("Şubat", "February"),
    ("Mart", "March"),
    ("Nisan", "April"),
    ("Mayıs", "May"),
    ("Haziran", "June"),
    ("Temmuz", "July"),
    ("Ağustos", "August"),
    ("Eylül", "September"),
    ("Ekim", "October"),
    ("Kasım", "November"),
    ("Aralık", "December"),
];

pub fn file_missing() -> (&'static str, &'static str) {
    ("(dosya alınamadı)", "(the file couldn't be fetched)")
}

pub fn long_date(lang: Lang, day: u32, month: u32, year: i32) -> String {
    let name = MONTHS.get(month.saturating_sub(1) as usize).map(|m| lang.pick(*m)).unwrap_or("");
    match lang {
        Lang::Tr => format!("{day} {name} {year}"),
        Lang::En => format!("{name} {day}, {year}"),
    }
}

pub fn fill(template: &str, values: &[(&str, &str)]) -> String {
    let mut out = template.to_string();
    for (key, value) in values {
        out = out.replace(&format!("{{{key}}}"), value);
    }
    out
}

pub fn text(code: Code) -> Text {
    let (tr, en) = words(code);
    Text {
        code,
        tr: tr.to_string(),
        en: en.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Code; 117] = [
        Code::BadRequest,
        Code::InvalidKey,
        Code::KeyInvalidated,
        Code::RateLimited,
        Code::UnknownConnection,
        Code::Unreachable,
        Code::NotSignedIn,
        Code::OriginRefused,
        Code::McpUnauthorized,
        Code::UnknownTool,
        Code::HooksSetup,
        Code::HooksReconnect,
        Code::WorldClosedUnreachable,
        Code::WorldClosedRestarting,
        Code::WorldClosedLocked,
        Code::WorldClosedNoKey,
        Code::WorldClosedNoScreen,
        Code::AppChatsTaken,
        Code::ListenNeedsTls,
        Code::Storage,
        Code::Keychain,
        Code::Usage,
        Code::Internal,
        Code::DenyReachOut,
        Code::DenyReachOutList,
        Code::DenyProactiveUpdate,
        Code::JobGone,
        Code::PersonStopped,
        Code::ChatModelError,
        Code::ChatUnavailable,
        Code::ChatRateLimited,
        Code::StepLimit,
        Code::StreamBroken,
        Code::ChatRefused,
        Code::TooManyFiles,
        Code::FilesTooLarge,
        Code::RequestTooLarge,
        Code::NotSent,
        Code::UnknownConversation,
        Code::UnknownMessage,
        Code::UnknownFile,
        Code::NoteHeader,
        Code::SummaryHeader,
        Code::NoteSummaries,
        Code::NoteRooms,
        Code::Showed,
        Code::ChatRetrying,
        Code::WorldNotOpen,
        Code::LiveRobot,
        Code::LiveNoRobot,
        Code::LiveNotInBasket,
        Code::KaraokeNoSong,
        Code::KaraokeUnknownSong,
        Code::CookNotOnMenu,
        Code::GaleriNoDrawings,
        Code::LiveStation,
        Code::LiveBadInput,
        Code::LiveWear,
        Code::ActivityBadInput,
        Code::ActivityNotFound,
        Code::LiveDescription,
        Code::ActivityDescription,
        Code::ChatHistoryDescription,
        Code::ChatHistoryBadInput,
        Code::WakeSettingsDescription,
        Code::WakeSettingsBadInput,
        Code::WakeSettingsNotHere,
        Code::SummaryNoTools,
        Code::SelfStartedTitle,
        Code::HelpersDone,
        Code::HelperMessages,
        Code::ReportWriteFree,
        Code::ReportWriteQuiet,
        Code::WakeSettingsRobot,
        Code::TlsFiles,
        Code::KeychainLost,
        Code::DatabaseNewer,
        Code::MessageTooLong,
        Code::DatabaseSteps,
        Code::WorldFilesFull,
        Code::HooksVersion,
        Code::KeyExpired,
        Code::KeyRateLimited,
        Code::KeyOtherProfile,
        Code::CollectiveRefused,
        Code::CollectiveOwnerOnly,
        Code::CollectiveBusy,
        Code::EngramChatGone,
        Code::SpeechModelMissing,
        Code::TranscribeUnsupported,
        Code::TranscribeFailed,
        Code::AudioTooLong,
        Code::NotThisWorlds,
        Code::ControlRefused,
        Code::RewindAnswering,
        Code::QuestionGone,
        Code::AnswerRefused,
        Code::ApprovalsUnsupported,
        Code::VoiceModelMissing,
        Code::NoVoiceClone,
        Code::SpeechUnsupported,
        Code::SpeechFailed,
        Code::NoSpokenText,
        Code::SessionExpired,
        Code::SessionRestarted,
        Code::BlackshardLocked,
        Code::ApiOff,
        Code::NotBlackshard,
        Code::GameGoing,
        Code::GameNone,
        Code::GameNotYourTurn,
        Code::GamePaused,
        Code::GameIllegal,
        Code::GameOfferGone,
        Code::GameNeedPause,
        Code::EngramSpeaker,
        Code::GameDraw,
    ];

    #[test]
    fn every_text_exists_in_turkish_and_english_and_they_differ() {
        for code in ALL {
            let t = text(code);
            assert!(!t.tr.trim().is_empty() && !t.en.trim().is_empty(), "{code:?}");
            assert_ne!(t.tr, t.en, "{code:?}");
        }
    }

    #[test]
    fn the_limits_the_texts_name_are_the_rules() {
        let r = crate::rules::RULES;
        let mb = |bytes: usize| (bytes / (1024 * 1024)).to_string();
        for (code, number) in [
            (Code::TooManyFiles, r.attachments_max.to_string()),
            (Code::FilesTooLarge, mb(r.attachments_total_bytes)),
            (Code::RequestTooLarge, mb(r.request_body_bytes)),
        ] {
            let t = text(code);
            assert!(t.tr.contains(&number) && t.en.contains(&number), "{code:?} {number}");
        }
        assert_eq!(say(Code::Showed, Lang::Tr), "gösterdi");
        assert_eq!(say(Code::Showed, Lang::En), "showed");
        let wake = text(Code::WakeSettingsDescription);
        assert!(wake.tr.contains(&crate::rules::RULES.wake_every_max.to_string()) && wake.en.contains("999"));
    }

    #[test]
    fn every_need_label_phrase_and_life_template_has_both_languages() {
        for (need, bands) in NEED_LABELS.iter().enumerate() {
            for (tr, en) in bands {
                assert!(!tr.is_empty() && !en.is_empty() && tr != en, "{need}");
            }
        }
        for p in &PHRASES {
            assert!(p.past.0 != p.past.1 && p.noun.0 != p.noun.1, "{}", p.kind);
        }
        for w in [
            LifeWords::Done,
            LifeWords::Forced,
            LifeWords::Minutes,
            LifeWords::ForcedMinutes,
            LifeWords::Cut,
            LifeWords::Cancelled,
            LifeWords::Interrupted,
            LifeWords::Awaited,
            LifeWords::Leftover,
            LifeWords::Napped,
            LifeWords::Woke,
            LifeWords::HalfCut,
            LifeWords::HalfInterrupted,
            LifeWords::MetInterrupted,
            LifeWords::MinutesCut,
            LifeWords::ForcedMinutesCut,
            LifeWords::MinutesInterrupted,
            LifeWords::ReasonCut,
            LifeWords::ReasonCancelled,
            LifeWords::ReasonClosed,
        ] {
            let (tr, en) = life_words(w);
            assert!(!tr.is_empty() && tr != en, "{w:?}");
        }
    }

    #[test]
    fn the_live_description_names_every_cinema_genre_for_its_kind_and_says_no_title_reaches_the_screen() {
        let live = text(Code::LiveDescription);
        for kind in crate::rules::cinema::WATCHES {
            let list = crate::cinema::genre_ids(kind).join(", ");
            assert!(live.tr.contains(&format!("{kind}: {list}")), "{kind}");
            assert!(live.en.contains(&format!("{kind}: {list}")), "{kind}");
        }
        assert!(live.tr.contains("Perdede türün görüntüsü oynar, adı perdeye yazılmaz."));
        assert!(live.en.contains("The screen shows the genre's picture and never the name."));
    }

    #[test]
    fn the_wear_words_name_every_one_piece_in_both_languages() {
        let ones: Vec<_> = crate::rules::wardrobe::PIECES
            .iter()
            .filter(|p| p.slot == crate::rules::wardrobe::Slot::OnePiece)
            .collect();
        assert_eq!(ones.len(), 4);
        for code in [Code::LiveDescription, Code::LiveWear] {
            let t = text(code);
            for p in &ones {
                assert!(t.tr.contains(p.tr) && t.en.contains(p.en), "{}", p.id);
            }
        }
    }

    #[test]
    fn the_live_description_tells_the_two_groups_apart_word_for_word() {
        assert!(text(Code::LiveDescription).tr.contains("İhtiyaç karşılayanlar: eat açlık, drink susuzluk, sleep uyku, shower temizlik, brush ağız temizliği, toilet tuvalet, exercise hareket. Yalnızca keyif için olanlar: coffee, snack, fruit, lounge, spin, puzzle, music, stargaze, plants, handheld, read, wine, bar, wardrobe, mirror, aquarium, swing, telescope, chess, planet, gallery, garden, water_wall, showcase, sculpture, window_seat, bench, console, planter, tv, cigarette, cigar, tea, turkish_coffee, ice_cream, face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask, cream, makeup, nail_clip, nail_polish, perfume, video_game, pool, darts, foosball, table_tennis, arcade, pinball, go, film, series, documentary, popcorn, knitting, sewing, jewellery, calligraphy, origami, pottery, scale_model, wood_carving, painting, model_train, jigsaw, block_building, juggling, yoga, meditation, water_plants, prune, sow, repot, harvest, pick_flowers, gauges, plant_walk, dance, dance_practice, galeri_painting, galeri_drawing, galeri_sculpture, galeri_bench, galeri_pool. Bunlar hiçbir ihtiyacı değiştirmez. Kahve, şarap, bardaki içkiler, çay ve Türk kahvesi susuzluğu, atıştırma, meyve ve dondurma açlığı gidermez, dans hareket ihtiyacını karşılamaz. eat açlığı giderir, drink susuzluğu giderir. bar barda kendine bir içki hazırlayıp içmektir; drink ile içki verilebilir (beer, red_wine, white_wine, rose_wine, champagne, cider, sangria, sake, soju, whisky, vodka, rum, tequila, gin, cognac, liqueur, gin_tonic, margarita, mojito, martini, negroni, aperol_spritz, old_fashioned, whiskey_sour, espresso_martini, pina_colada, bloody_mary, cosmopolitan), verilmezse içkiyi World seçer. cigarette ve cigar terasta olur; cigarette 3-5 dakika, cigar 10-20 dakika sürer. face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask ve cream banyodaki aynalı lavaboda, makeup, nail_clip, nail_polish ve perfume yatak odasındaki makyaj masasında olur; her biri 3-10 dakika sürer. Bunlar sakalı, saçı, makyajı ve tırnak rengini değiştirmez; görünüşü yalnızca gardırop, yani dolap ya da soyunma kabini değiştirir. shave ve beard_trim yalnızca görünüşünde sakal, bıyık ya da kirli sakal varken olur."));
        assert!(text(Code::LiveDescription).en.contains("cigarette and cigar happen on the terrace; cigarette lasts 3-5 minutes and cigar 10-20 minutes. face_wash, shave, beard_trim, hair_comb, hair_dry, face_mask and cream happen at the mirrored washbasin in the bathroom, makeup, nail_clip, nail_polish and perfume at the vanity table in the bedroom; each lasts 3-10 minutes. They don't change the beard, the hair, the makeup or the nail colour; only the wardrobe, at the wardrobe or in the changing cabin, changes the look. shave and beard_trim only happen when your look has a beard, moustache or stubble."));
    }

    #[test]
    fn the_live_description_and_the_helper_refusal_say_a_chore_goes_to_a_robot_only_by_the_agents_own_live_call() {
        let live = text(Code::LiveDescription);
        assert!(live.tr.contains(
            "Bir robota ev işi yalnızca böyle, senin kendi live çağrınla verilir; agent_run ile başlattığın yardımcılar live kullanamaz ve ev işi yapamaz."
        ));
        assert!(live.en.contains(
            "This, your own live call, is the only way a chore goes to a robot; the helpers you start with agent_run can't use live and do no chore."
        ));
        assert!(live.tr.contains("Ev işini robota vermek için agent_run'daki gibi önce robot odasındaki robot istasyonuna yürürsün ve emri orada verirsin; robotlar ancak emirden sonra yuvalarından çıkar ve aynı live çağrısındaki ev işleri tek yürüyüş ve tek emirle verilir."));
        assert!(live
            .tr
            .contains("bir robotun yaptığı iş senin live çağrına girince robot yaptığı kadarıyla yuvasına döner"));
        assert!(live
            .en
            .contains("A chore has one worker at a time: one a robot or you are already doing goes to no second robot"));
        assert!(live.en.contains("To hand a chore to a robot you first walk to the robot station in the robot room and give the order there, as with agent_run; the robots leave their bays only after the order, and the chores in one live call are handed over with one walk and one order."));
        let refused = text(Code::LiveRobot);
        assert!(refused.tr.contains("kendi live çağrısında o ev işine robot: true ekler"));
        assert!(refused.en.contains("in its own live call it adds robot: true to that chore"));
    }

    #[test]
    fn memory_and_wake_templates_have_both_languages_and_the_same_slots() {
        let slots = |t: &str| {
            let mut found: Vec<String> = t.split('{').skip(1).filter_map(|p| p.split_once('}').map(|(k, _)| k.to_string())).collect();
            found.sort();
            found
        };
        for w in [
            MemoryWords::System,
            MemoryWords::Input,
            MemoryWords::PartInput,
            MemoryWords::CompactInput,
            MemoryWords::Shown,
            MemoryWords::UnknownSpeaker,
            MemoryWords::UnknownWith,
            MemoryWords::Silent,
        ] {
            let (tr, en) = memory_words(w);
            assert!(!tr.is_empty() && tr != en && slots(tr) == slots(en), "{w:?}");
        }
        for w in [
            WakeWords::Prompt,
            WakeWords::Question,
            WakeWords::Rule,
            WakeWords::QuietRule,
            WakeWords::Person,
            WakeWords::PersonAnonymous,
            WakeWords::LastTheirs,
            WakeWords::LastYours,
            WakeWords::LastNever,
            WakeWords::TalksLatest,
            WakeWords::TalksMemory,
            WakeWords::TalksTail,
            WakeWords::TalksMore,
            WakeWords::NothingYet,
            WakeWords::Chores,
        ] {
            let (tr, en) = wake_words(w);
            assert!(!tr.is_empty() && tr != en && slots(tr) == slots(en), "{w:?}");
        }
        assert!(wake_words(WakeWords::Rule).0.contains("stay_silent") && wake_words(WakeWords::QuietRule).1.contains("stay_silent"));
        assert_eq!(long_date(Lang::Tr, 23, 12, 2026), "23 Aralık 2026");
        assert_eq!(long_date(Lang::En, 23, 12, 2026), "December 23, 2026");
        assert_eq!(fill("{a} ve {b}", &[("a", "bir"), ("b", "iki")]), "bir ve iki");
        assert_eq!(Lang::parse("EN"), Some(Lang::En));
        assert_eq!(Lang::parse("de"), None);
    }

    const CLONE_CODES: [Code; 40] = [
        Code::BadRequest,
        Code::Storage,
        Code::Internal,
        Code::UnknownTool,
        Code::DenyReachOut,
        Code::DenyReachOutList,
        Code::DenyProactiveUpdate,
        Code::JobGone,
        Code::PersonStopped,
        Code::NoteHeader,
        Code::SummaryHeader,
        Code::NoteSummaries,
        Code::NoteRooms,
        Code::Showed,
        Code::WorldNotOpen,
        Code::LiveRobot,
        Code::LiveNoRobot,
        Code::LiveNotInBasket,
        Code::KaraokeNoSong,
        Code::KaraokeUnknownSong,
        Code::CookNotOnMenu,
        Code::GaleriNoDrawings,
        Code::LiveStation,
        Code::LiveBadInput,
        Code::LiveWear,
        Code::ActivityBadInput,
        Code::ActivityNotFound,
        Code::LiveDescription,
        Code::ActivityDescription,
        Code::ChatHistoryDescription,
        Code::ChatHistoryBadInput,
        Code::WakeSettingsDescription,
        Code::WakeSettingsBadInput,
        Code::WakeSettingsNotHere,
        Code::SummaryNoTools,
        Code::SelfStartedTitle,
        Code::HelpersDone,
        Code::HelperMessages,
        Code::ReportWriteFree,
        Code::ReportWriteQuiet,
    ];

    const BANNED_TR: [&str; 12] = [
        "istersen",
        "unutma",
        "düşün",
        "lütfen",
        "söyle",
        "anlat",
        "dene",
        "gerek",
        "öner",
        "karar ver",
        "devam et",
        "hesaba kat",
    ];

    const BANNED_EN: [&str; 15] = [
        "should ",
        "must ",
        "consider",
        "remember",
        "try ",
        "tries ",
        "tried ",
        "trying ",
        "please ",
        "tell",
        "decide",
        "continu",
        "keep in mind",
        "you can ",
        "feel free",
    ];

    const ALLOWED: [(&str, &str); 19] = [
        ("here item dna_helix tr", "-meli/-malı"),
        ("KaraokeNoSong tr", "söyle"),
        ("KaraokeUnknownSong tr", "söyle"),
        ("karaoke past tr", "söyle"),
        ("KaraokeWords::Past tr", "söyle"),
        ("KaraokeWords::PastOwn tr", "söyle"),
        ("KaraokeWords::Song tr", "söyle"),
        ("KaraokeWords::SongOwn tr", "söyle"),
        ("KARAOKE_SONG_HINT tr", "söyle"),
        ("MemoryWords::System tr", "söyle"),
        ("MemoryWords::System tr", "gerek"),
        ("MemoryWords::System tr", "devam et"),
        ("MemoryWords::System en", "remember"),
        ("meal apple_pie name tr", "-meli/-malı"),
        ("meal apple_pie Ate tr", "-meli/-malı"),
        ("meal apple_pie Noun tr", "-meli/-malı"),
        ("meal apple_pie Eating tr", "-meli/-malı"),
        ("snack caramels acc tr", "-meli/-malı"),
        ("snack caramels Left tr", "-meli/-malı"),
    ];

    fn spaced(text: &str, lang: Lang) -> String {
        let lower: String = match lang {
            Lang::Tr => text.replace('İ', "i").replace('I', "ı").to_lowercase(),
            Lang::En => text.to_lowercase(),
        };
        let words: Vec<&str> = lower
            .split(|c: char| !(c.is_alphanumeric() || c == '\'' || c == '’'))
            .filter(|w| !w.is_empty())
            .collect();
        format!(" {} ", words.join(" "))
    }

    fn banned_in(text: &str, lang: Lang) -> Vec<String> {
        let line = spaced(text, lang);
        match lang {
            Lang::Tr => {
                let mut found: Vec<String> = BANNED_TR.iter().filter(|w| line.contains(&format!(" {w}"))).map(|w| w.to_string()).collect();
                if line.split(' ').any(|w| w.chars().count() > 5 && (w.contains("meli") || w.contains("malı"))) {
                    found.push("-meli/-malı".into());
                }
                found
            }
            Lang::En => BANNED_EN
                .iter()
                .filter(|w| line.contains(&format!(" {w}")))
                .map(|w| w.trim().to_string())
                .collect(),
        }
    }

    fn clone_texts() -> Vec<(String, &'static str, &'static str)> {
        let mut all: Vec<(String, &'static str, &'static str)> = CLONE_CODES.iter().map(|c| (format!("{c:?}"), words(*c).0, words(*c).1)).collect();
        for (n, bands) in NEED_LABELS.iter().enumerate() {
            for (b, (tr, en)) in bands.iter().enumerate() {
                all.push((format!("NEED_LABELS[{n}][{b}]"), tr, en));
            }
        }
        for c in &chores::CHORE_TEXTS {
            all.push((format!("chore {} name", c.id), c.name.0, c.name.1));
            for (n, (tr, en)) in c.seen.iter().enumerate() {
                all.push((format!("chore {} seen {n}", c.id), tr, en));
            }
        }
        for w in chores::ALL {
            let (tr, en) = chores::chore_words(w);
            all.push((format!("ChoreWords::{w:?}"), tr, en));
        }
        for p in PHRASES.iter().chain(chores::CHORE_PHRASES.iter()) {
            all.push((format!("{} past", p.kind), p.past.0, p.past.1));
            all.push((format!("{} noun", p.kind), p.noun.0, p.noun.1));
        }
        let own = |s: String| -> &'static str { Box::leak(s.into_boxed_str()) };
        for p in &NAMED {
            for id in crate::choices::accepted(p.kind) {
                let Some((tr, en, a)) = crate::life::beverage_words(id) else { continue };
                let said = |t: &str| {
                    t.replace("{a_drink}", &a)
                        .replace("{drink}", if t == p.past.0 || t == p.noun.0 { tr } else { en })
                };
                all.push((format!("{} {id} past", p.kind), own(said(p.past.0)), own(said(p.past.1))));
                all.push((format!("{} {id} noun", p.kind), own(said(p.noun.0)), own(said(p.noun.1))));
                all.push((format!("{} {id} name", p.kind), tr, own(a.clone())));
                if let Some((dt, de)) = crate::text::here::doing_named(p.kind, id) {
                    all.push((format!("{} {id} doing", p.kind), own(dt), own(de)));
                }
            }
        }
        for w in [
            LifeWords::Done,
            LifeWords::Forced,
            LifeWords::Minutes,
            LifeWords::ForcedMinutes,
            LifeWords::Cut,
            LifeWords::Cancelled,
            LifeWords::Interrupted,
            LifeWords::Awaited,
            LifeWords::Leftover,
            LifeWords::Napped,
            LifeWords::Woke,
            LifeWords::HalfCut,
            LifeWords::HalfInterrupted,
            LifeWords::MetInterrupted,
            LifeWords::MinutesCut,
            LifeWords::ForcedMinutesCut,
            LifeWords::MinutesInterrupted,
            LifeWords::ReasonCut,
            LifeWords::ReasonCancelled,
            LifeWords::ReasonClosed,
        ] {
            let (tr, en) = life_words(w);
            all.push((format!("LifeWords::{w:?}"), tr, en));
        }
        for (seat, (tr, en)) in NAP_PLACES {
            all.push((format!("NAP_PLACES {seat}"), tr, en));
        }
        for (genre, (tr, en)) in MUSIC_GENRES {
            all.push((format!("MUSIC_GENRES {genre}"), tr, en));
        }
        all.push(("MUSIC_ANY".into(), MUSIC_ANY.0, MUSIC_ANY.1));
        all.push(("MUSIC_PAST".into(), MUSIC_PAST.0, MUSIC_PAST.1));
        all.push(("MUSIC_NOUN".into(), MUSIC_NOUN.0, MUSIC_NOUN.1));
        all.push(("RECORD_PAST".into(), RECORD_PAST.0, RECORD_PAST.1));
        all.push(("RECORD_DOING".into(), RECORD_DOING.0, RECORD_DOING.1));
        all.push(("RECORD_NOUN".into(), RECORD_NOUN.0, RECORD_NOUN.1));
        all.push(("JUKEBOX_PAST".into(), JUKEBOX_PAST.0, JUKEBOX_PAST.1));
        all.push(("JUKEBOX_DOING".into(), JUKEBOX_DOING.0, JUKEBOX_DOING.1));
        all.push(("JUKEBOX_NOUN".into(), JUKEBOX_NOUN.0, JUKEBOX_NOUN.1));
        for w in crate::text::karaoke::ALL {
            let (tr, en) = crate::text::karaoke::karaoke_words(w);
            all.push((format!("KaraokeWords::{w:?}"), tr, en));
        }
        all.push(("MUSIC_HEAD".into(), MUSIC_HEAD.0, MUSIC_HEAD.1));
        all.push(("MUSIC_GENRE_HINT".into(), MUSIC_GENRE_HINT.0, MUSIC_GENRE_HINT.1));
        all.push(("KARAOKE_SONG_HINT".into(), KARAOKE_SONG_HINT.0, KARAOKE_SONG_HINT.1));
        all.push(("PLACE_HINT".into(), PLACE_HINT.0, PLACE_HINT.1));
        all.push(("PLACE_KIND".into(), PLACE_KIND.0, PLACE_KIND.1));
        for w in [
            MemoryWords::System,
            MemoryWords::Input,
            MemoryWords::PartInput,
            MemoryWords::CompactInput,
            MemoryWords::Shown,
            MemoryWords::UnknownSpeaker,
            MemoryWords::UnknownWith,
            MemoryWords::Silent,
        ] {
            let (tr, en) = memory_words(w);
            all.push((format!("MemoryWords::{w:?}"), tr, en));
        }
        for w in [
            WakeWords::Prompt,
            WakeWords::Question,
            WakeWords::Rule,
            WakeWords::QuietRule,
            WakeWords::Person,
            WakeWords::PersonAnonymous,
            WakeWords::LastTheirs,
            WakeWords::LastYours,
            WakeWords::LastNever,
            WakeWords::TalksLatest,
            WakeWords::TalksMemory,
            WakeWords::TalksTail,
            WakeWords::TalksMore,
            WakeWords::NothingYet,
            WakeWords::Chores,
        ] {
            let (tr, en) = wake_words(w);
            all.push((format!("WakeWords::{w:?}"), tr, en));
        }
        for w in [
            crate::mirror::Words::ReplyFrom,
            crate::mirror::Words::OfferLine,
            crate::mirror::Words::Accepted,
            crate::mirror::Words::Declined,
        ] {
            let (tr, en) = crate::mirror::words(w);
            all.push((format!("mirror::Words::{w:?}"), tr, en));
        }
        let (tr, en) = file_missing();
        all.push(("file_missing".into(), tr, en));
        for w in [
            crate::text::tv::TvWords::RobotDone,
            crate::text::tv::TvWords::RoomTalk,
            crate::text::tv::TvWords::HouseLatest,
            crate::text::tv::TvWords::Quiet,
            crate::text::tv::TvWords::Watched,
            crate::text::tv::TvWords::News,
        ] {
            let (tr, en) = crate::text::tv::tv_words(w);
            all.push((format!("TvWords::{w:?}"), tr, en));
        }
        let leak = |s: &str| -> &'static str { Box::leak(s.to_string().into_boxed_str()) };
        let cat = crate::tv::catalog();
        for c in &cat.channels {
            all.push((format!("tv {} name", c.id), leak(&c.name.tr), leak(&c.name.en)));
            all.push((format!("tv {} on", c.id), leak(&c.on.tr), leak(&c.on.en)));
            for p in &c.programs {
                all.push((format!("tv {} name", p.id), leak(&p.name.tr), leak(&p.name.en)));
                all.push((format!("tv {} acc", p.id), leak(&p.name.acc), leak(&p.name.en)));
            }
        }
        for r in &cat.weather.regions {
            all.push((format!("tv region {}", r.en), leak(&r.tr), leak(&r.en)));
        }
        for w in crate::text::books::ALL {
            let (tr, en) = crate::text::books::book_words(w);
            all.push((format!("BookWords::{w:?}"), tr, en));
        }
        let leak = |s: String| -> &'static str { Box::leak(s.into_boxed_str()) };
        for g in &crate::books::catalog().genres {
            all.push((format!("books {} genre", g.id), leak(g.name.tr.clone()), leak(g.name.en.clone())));
            for b in &g.books {
                let book = crate::books::Book {
                    title: b.title.tr.clone(),
                    title_en: Some(b.title.en.clone()),
                    author: Some(b.author.clone()),
                    genre: Some(g.id.clone()),
                };
                all.push((format!("books {} author", b.title.en), leak(b.author.clone()), leak(b.author.clone())));
                for p in crate::rules::books::POINTS {
                    let (tr, en) = crate::books::fact(&book, p);
                    all.push((format!("books {} {p}", b.title.en), leak(tr), leak(en)));
                }
            }
        }
        for w in crate::text::meals::ALL {
            let (tr, en) = crate::text::meals::meal_words(w);
            all.push((format!("MealWords::{w:?}"), tr, en));
        }
        for m in crate::rules::meals::MEALS {
            all.push((format!("meal {} name", m.id), m.tr, m.en_a));
            for w in crate::text::meals::ALL {
                let (tr, en) = crate::text::meals::said(w, &m);
                all.push((format!("meal {} {w:?}", m.id), leak(tr), leak(en)));
            }
        }
        for w in crate::text::snacks::ALL {
            let (tr, en) = crate::text::snacks::snack_words(w);
            all.push((format!("SnackWords::{w:?}"), tr, en));
        }
        for s in crate::rules::snacks::SNACKS {
            all.push((format!("snack {} name", s.id), s.tr, s.en));
            all.push((format!("snack {} acc", s.id), s.acc, s.en_a));
            for w in crate::text::snacks::ALL {
                let (tr, en) = crate::text::snacks::said(w, &s);
                all.push((format!("snack {} {w:?}", s.id), leak(tr), leak(en)));
            }
        }
        for (kind, form, (tr, en)) in crate::text::games::PASTIMES {
            all.push((format!("games {kind} {form:?}"), tr, en));
        }
        for (genre, form, (tr, en)) in crate::text::games::RESULTS {
            all.push((format!("games {genre} {form:?}"), tr, en));
        }
        for (genre, (tr, en)) in crate::text::games::GENRES {
            all.push((format!("games {genre} name"), tr, en));
        }
        all.push(("games played".into(), crate::text::games::PLAYED.0, crate::text::games::PLAYED.1));
        all.push(("games titled".into(), crate::text::games::TITLED.0, crate::text::games::TITLED.1));
        for g in &crate::games::catalog().genres {
            all.push((format!("games {} genre", g.id), leak(g.name.tr.clone()), leak(g.name.en.clone())));
        }
        for (kind, tr, en) in crate::text::here::DOING {
            all.push((format!("here doing {kind}"), tr, en));
        }
        for (kind, tr, en) in crate::text::here::ITEMS {
            all.push((format!("here item {kind}"), tr, en));
        }
        for (kind, tr, en) in crate::text::here::QUEUED {
            all.push((format!("here queued {kind}"), tr, en));
        }
        for r in &crate::text::here::ROOMS {
            all.push((format!("here room {}", r.id), r.here.0, r.here.1));
            all.push((format!("here room name {}", r.id), r.name.0, r.name.1));
        }
        for w in crate::text::here::ALL {
            let (tr, en) = crate::text::here::here_words(w);
            all.push((format!("HereWords::{w:?}"), tr, en));
        }
        for (n, (tr, en)) in crate::text::here::DRUNK.iter().enumerate() {
            all.push((format!("here drunk {n}"), tr, en));
        }
        all
    }

    #[test]
    fn what_the_clone_reads_carries_facts_and_no_steering_words() {
        let mut used = Vec::new();
        let mut found = Vec::new();
        for (name, tr, en) in clone_texts() {
            for (lang, text) in [(Lang::Tr, tr), (Lang::En, en)] {
                let label = format!("{name} {}", lang.code());
                for word in banned_in(text, lang) {
                    match ALLOWED.iter().find(|(l, w)| *l == label && *w == word) {
                        Some(allowed) => used.push(*allowed),
                        None => found.push(format!("{label}: {word}")),
                    }
                }
            }
        }
        assert!(found.is_empty(), "{found:#?}");
        for allowed in ALLOWED {
            assert!(used.contains(&allowed), "the allowlist entry {allowed:?} no longer matches anything");
        }
    }

    #[test]
    fn the_steering_scan_catches_each_banned_word_and_lets_facts_through() {
        for (text, word) in [
            ("Şimdi ne yapmak istersen yap.", "istersen"),
            ("Bunu unutma.", "unutma"),
            ("Yeniden düşünebilirsin.", "düşün"),
            ("Lütfen yaz.", "lütfen"),
            ("Kişiye söyle.", "söyle"),
            ("Ona anlat.", "anlat"),
            ("Başka bir yol dene.", "dene"),
            ("Duş almam gerek.", "gerek"),
            ("Bir yol öner.", "öner"),
            ("Kendin karar ver.", "karar ver"),
            ("Devam et.", "devam et"),
            ("Hesaba kat.", "hesaba kat"),
            ("Dişlerimi fırçalamalıyım.", "-meli/-malı"),
            ("Tuvalete gitmeliyim.", "-meli/-malı"),
        ] {
            assert!(banned_in(text, Lang::Tr).contains(&word.to_string()), "{text}");
        }
        for (text, word) in [
            ("You should write.", "should"),
            ("You must write.", "must"),
            ("Consider it.", "consider"),
            ("Remember this.", "remember"),
            ("Try again.", "try"),
            ("Please write.", "please"),
            ("Tell the person.", "tell"),
            ("Decide as yourself.", "decide"),
            ("Continue your answer.", "continu"),
            ("Keep in mind that.", "keep in mind"),
            ("You can look.", "you can"),
            ("Feel free to look.", "feel free"),
        ] {
            assert!(banned_in(text, Lang::En).contains(&word.to_string()), "{text}");
        }
        for text in ["Son mesajı döner.", "Ona hiçbir şey gitmez.", "İstekleri ve kuralları:"] {
            assert!(banned_in(text, Lang::Tr).is_empty(), "{text}");
        }
        for text in [
            "These are quiet hours: you can't write to them.",
            "chat_history reads them.",
            "Calling stay_silent sends nothing.",
        ] {
            assert!(banned_in(text, Lang::En).is_empty(), "{text}");
        }
    }

    #[test]
    fn codes_travel_as_snake_case() {
        assert_eq!(serde_json::to_value(text(Code::HooksReconnect)).unwrap()["code"], "hooks_reconnect");
    }
}
