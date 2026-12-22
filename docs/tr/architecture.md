# Mimari

BlackShard bir [Tauri 2](https://tauri.app) masaüstü uygulamasıdır. React arayüzü işletim sisteminin web görünümünde (webview) çalışır, tüm veriler ve işler Rust çekirdeğindedir, daha ağır motorları ise birkaç yardımcı süreç çalıştırır. `127.0.0.1` adresine bağlı birkaç yerel servis dışında hiçbir şey ağı dinlemez.

```mermaid
flowchart LR
    subgraph UI["Arayüz (React, webview içinde)"]
        Pages["Sayfalar ve bileşenler"]
        Client["Tipli istemci<br/>src/lib/api"]
    end
    subgraph Core["Rust çekirdeği (src-tauri)"]
        Commands["Tauri komutları<br/>src/commands"]
        State["AppState<br/>kullanıcılar, açık profiller, motorlar"]
        DB[("SQLite<br/>profiles.db ve blackshard.db")]
        Files[("Kayıtlar, fotoğraflar,<br/>ses ve yüz dosyaları")]
    end
    subgraph Helpers["Yardımcı süreçler"]
        OS["OpenSearch düğümü<br/>(hafıza dizini)"]
        MCP["OpenSearch MCP köprüsü"]
        Voice["Ses motoru<br/>(Python, VoxCPM2)"]
        Face["Yüz motoru<br/>(Python, LAM)"]
        Cap["llama-server<br/>(fotoğraf açıklamaları)"]
        GW["Bifrost ağ geçidi<br/>(API sağlayıcıları)"]
        CLI["Claude Code / Codex / Grok Build CLI"]
    end
    Pages --> Client
    Client -- "invoke(komut)" --> Commands
    Commands -- "olaylar" --> Client
    Commands --> State
    State --> DB
    State --> Files
    State --> OS
    State --> MCP
    State --> Voice
    State --> Face
    State --> Cap
    State --> GW
    State --> CLI
```

## Süreçler

| Süreç | Ne zaman başlar | Görevi |
|---|---|---|
| BlackShard (Tauri) | Açılışta | Web görünümü ve Rust çekirdeği. Çekirdek ayrıca isteğe bağlı [OpenAI uyumlu API ve MCP](http-api.md) sunucusunu barındırır; bu sunucu, kullanıcı giriş yapmışken ve onu açtıysa `127.0.0.1:7731` adresinde dinler. Aynı çalıştırılabilir dosya `blackshard mcp` olarak başlatıldığında, yalnızca yerel komut başlatabilen MCP istemcileri için bu sunucuya stdio köprüsü olur. |
| OpenSearch düğümü ve Java çalışma ortamı | Girişten sonra, hafıza dizini kuruluysa | Kullanıcının eklediği her şeyde tam metin ve vektör araması. Tek düğüm, TLS ve üretilmiş bir şifreyle tüm kullanıcılara hizmet verir; her kullanıcının kendi dizinleri vardır ve çekirdek, dijital klonun yalnızca giriş yapmış kullanıcının dizinlerinde arama yapmasına izin verir. |
| OpenSearch MCP köprüsü (Python, uv ile) | Bir sohbet turu hafızaya ihtiyaç duyduğunda | Sohbet modeline salt okunur arama araçları sunar. |
| Ses motoru (Python, uv ile) | İlk seslendirmede ya da konuşan yüz açıkken sohbet açılınca arka planda; 30 dakika kullanılmazsa kapanır | VoxCPM2 ile ses klonlama ve konuşma sentezi. Apple Silicon'da ve NVIDIA kartla GPU, diğerlerinde CPU. |
| Yüz motoru (Python, uv ile) | Yüz klonu oluşturulurken; klon biter bitmez durur | LAM ile 3B kafa oluşturma. Yalnızca CPU. |
| Konuşan yüz motoru (Python, uv ile) | Profil fotoğrafı konuşmayla canlandırılırken ya da konuşan yüz açıkken sohbet açılınca arka planda; 30 dakika kullanılmazsa durur | ampixa-talkinghead (Ditto) video üretimi ve cümle başına duygu sınıflandırıcı. Apple Silicon'da Core ML; diğerlerinde CUDA (Linux, NVIDIA), DirectML (Windows) ya da CPU üzerinden ONNX Runtime. |
| Beden motoru (Python, uv ile) | Beden klonu oluşturulurken; klon biter bitmez durur | Sekiz fotoğraftan SAM 3D Body ile beden oluşturma, doku yansıtma ve LaMa ile tamamlama, iskeletli glTF çıktısı. Apple Silicon'da Metal ile GPU, diğerlerinde CPU. |
| DNA motoru (Python, uv ile) | Bir DNA dosyası incelenmek üzere sıraya girince; sıra boşalınca durur | Ham DNA dosyalarını okur, eksik genotipleri Beagle ile tamamlar, kökeni FLARE ile hesaplar; soy hatlarını, ClinVar'ı, poligenik skorları ve ilaç yanıtını (PharmCAT) okur. Düşük öncelikle, her seferinde bir dosya çalışır. Yalnızca CPU. |
| `llama-server` | Fotoğraflar açıklanınca; 30 dakika kullanılmazsa durur | Fotoğrafları arama için açıklayan Qwen3-VL modelini çalıştırır. |
| Bifrost ağ geçidi | API anahtarı veya yerel model bağlantısı kullanıldığında | OpenRouter, OpenAI, Anthropic, Gemini, Ollama, vLLM, SGLang ve diğer sunucuların önünde tek bir OpenAI uyumlu uç nokta. |
| Claude Code, Codex veya Grok Build CLI | Abonelik sağlayıcısıyla yapılan bir sohbet turu sırasında | Turu kullanıcının kendi aboneliğiyle çalıştırır. |

Her alt süreç `procs` modülüne kaydedilir ve çıkışta, iptalde ya da çökmede toplanır. Motorlar (Python motorları ve kurucuları, fotoğraf açıklama sunucusu, OpenSearch ve köprüsü, API ağ geçidi) ayrıca uygulamanın ömrüne bağlıdır: macOS ve Linux'ta uygulama çökerse onları küçük bir bekçi süreç sonlandırır; Windows'ta bir iş nesnesine (job object) konurlar ve uygulamanın süreci bitince Windows bu nesneyi kapatıp onları sonlandırır. Whisper (konuşma tanıma) çekirdek sürecin içinde çalışır ve 30 dakika kullanılmazsa bellekten kaldırılır.

## Arayüz

```
src/
├── App.tsx               Kök: dil, oturum durumu, gerektiğinde yüklenen uygulama kabuğu
├── shell/                Uygulama kabuğu, gezinme, hata ekranı, sayfaların gerektiğinde yüklenmesi
├── screens/              Karşılama ve kullanıcılar ekranı
├── pages/                Her sayfa için bir dosya ya da klasör
├── components/           Özellik bileşenleri ve arayüz kiti (components/ui)
├── brain/                3B beyin: three.js motoru, Web Worker, küçük görünüm, tam ekran ve canlı durum
├── about/                Yerleşik tanıtım, kılavuz, SSS ve Hakkında sekmesi
├── i18n/                 Dil kaydı, çalışma zamanı ve sözlükler
├── lib/                  API istemcisi, biçimlendirme, kayıt cihazı, kancalar, arka plan iş depoları
├── mobile/               Telefon uygulaması (BlackShard Mobile): eşleştirme, bağlantı, dosya köprüsü, Web Push
├── mobile-sw/            Telefon uygulamasının service worker'ı
└── data/                 Soru setleri (Türkçe ve İngilizce)
```

- **Çekirdekle konuşma.** Tüm çağrılar `invoke` ve `listen` işlevlerini saran `src/lib/api` içindeki tipli istemciden geçer. Oradaki her modül bir özellik alanına karşılık gelir. Bkz. [IPC API](ipc-api.md).
- **Durum.** Sunucu verilerini uygulama kabuğu (`src/shell/app-shell.tsx`) yükler ve sayfalara aktarır. Bir sayfadan uzun yaşaması gereken durum, örneğin arka planda süren seslendirme ve yüz klonu oluşturma, `useSyncExternalStore` ile okunan küçük dış depolarda tutulur (`src/lib/clone-jobs.ts`, `src/brain/live.ts`).
- **Sayfalar gerektiğinde yüklenir.** Ağır sayfalar ayrı parçalara bölünür (`src/shell/lazy-pages.tsx`) ve girişten kısa süre sonra önceden yüklenir.
- **Dil.** Dil değişince tüm ağaç yeniden kurulur; bu yüzden metinler sözlükten çizim anında okunur. Bkz. [Çok dillilik](internationalization.md).
- **Önizleme kipi.** Arayüz normal bir tarayıcıda çalıştığında (`npm run web:dev`) `src/lib/preview.ts` her komuta örnek verilerle cevap verir. Bkz. [Geliştirme](development.md#tarayıcı-önizlemesi).

## Çekirdek

```
src-tauri/src/
├── lib.rs              Uygulama kurulumu, eklentiler ve komut kaydı
├── state.rs            AppState: kullanıcılar, açık profiller, ekrandaki profil, motorlar ve arka plan işçileri
├── commands/           Özelliğe göre gruplanmış Tauri komutları ve ortak yardımcılar
├── profiles.rs         Kullanıcı kaydı (profiles.db)
├── identity.rs         Her profilin Ed25519 kimlik anahtar çifti
├── vault.rs            Şifreden türetilen anahtarlar ve şifreli gizli bilgiler
├── user_data.rs        Giriş yapmış kullanıcının klasörleri ve veritabanı bağlantısı (kullanıcı başına bir tane; tutan iş parçacığı yeniden alabilir)
├── db.rs               Kullanıcı veritabanının şeması ve sorguları
├── memory.rs           Tarihli anılar ve anekdotlar (aynı kod, iki tablo)
├── people.rs           Kişiler: kartlar, önemli günler, iletişim bilgileri, anekdotu anlatanlar
├── vcard.rs            Rehber dosyalarını calcard ile okuma
├── writing.rs          Yazıtlar ve dosyalardan metin çıkarma (extract.rs)
├── photo.rs            Fotoğraf saklama ve doğrulama
├── media.rs            Video ve ses ekleri: denetleme, kopyalama ve silme
├── audio.rs, transcribe.rs, model.rs    Ses yardımcıları, Whisper ve modelinin indirilmesi
├── voice.rs, tts_engine.rs              Ses motoru kurulumu, ses örneği ve konuşma sentezi
├── face.rs             Yüz motoru kurulumu ve yüz işçisi
├── talk.rs             Konuşan yüz motoru kurulumu, hız testi ve konuşan yüz işçisi
├── body.rs             Beden motoru kurulumu, sekiz beden fotoğrafı ve beden işçisi
├── dna/                DNA veri paketi, inceleme kuyruğu, saklanan sonuçlar ve genotip dizini
├── pyengine.rs         Yüz ve beden motorlarının Python yan süreçlerini çalıştıran ortak kod
├── external.rs         Kullanıcının veritabanına başka bir sürecin, örneğin bir seed'in yazdığını fark eder
├── experience/         Konuşma içe aktarma, metne dönüştürme, konuşmacı ayrımı, kişiler
├── search/             OpenSearch kurulumu ve yaşam döngüsü, dizinleme (metin, fotoğraf, kişiler), fotoğraf ve kişi araması, MCP köprüsü
├── vision/             Fotoğraf açıklama (llama-server) ve görüntü gömmeleri (SigLIP 2)
├── chat/               Sohbet oturumları, prompt, sağlayıcılar (Claude, Codex, Grok, API) ve akış
├── tools/              Yerleşik araçlar (belgeler, web) ve kullanıcının MCP sunucuları
├── engram.rs           Şifreli dışa ve içe aktarma
├── mobile/             BlackShard Mobile: telefon dinleyicisi (libp2p WebRTC Direct, Collective üzerinden Managed), eşleştirme, komut dağıtıcı, Web Push ve kilit açılmadan önce gereken anahtarlar
├── caller.rs, alerts.rs  Bir çağrının hangi profil adına çalıştığı; eşleşmiş telefonlara da giden event'ler ve bildirimler
├── brain.rs            Beyin görselleştirmesi için istatistikler
├── fetch.rs            Duraklatılabilen, doğrulanan, disk alanı denetimli, kaldığı yerden devam eden indirmeler
├── procs.rs            Alt süreç kaydı ve bekçi
├── i18n.rs             Çekirdeğin dilleri ve mesaj katalogları
└── error.rs            AppError ve arayüze nasıl gönderildiği
```

### Yaşam döngüsü

1. **Açılış.** `AppState::open`, `profiles.db` dosyasını açar, yarım kalmış engram klasörlerini temizler ve arka plan iş parçacıklarını başlatır (arama servisi, yaşantı işçisi, Whisper'ı boşta kaldırma ve açık her profilin veritabanını 1,5 saniyede bir `PRAGMA data_version` ile denetleyen, başka bir süreç yazdığında o profilin hafıza dizinini uyandıran ve profil ekrandaysa arayüze `data://external` ile verilerini yeniden yüklemesini söyleyen bir gözcü).
2. **Giriş.** Kullanıcının şifresi kasasını açar. Profil kilitliyse bir runtime açılır: `UserData` kullanıcının klasörünü ve veritabanını açar, geçişler çalışır, sahipsiz dosyalar temizlenir, profilin kendi dili, araç merkezi, OpenSearch kimliği ve yerel sunucusu kurulur. Profil zaten arka planda açıksa aynı runtime ekrana gelir; bu da şifre ister.
3. **Çalışma.** Komutlar engelleyici işleri asenkron çalışma zamanında değil, Tauri'nin engelleyici iş havuzunda yürütür. Uzun işler ilerlemelerini olaylarla bildirir.
4. **Profil değiştirme, kilitleme ve çıkış.** Profil değiştirmek yalnızca ekrandaki profili değiştirir; önceki profilin runtime'ı arka planda çalışmaya devam eder. Kilitlemek o profilin sohbet turlarını, sunucusunu, tetikleyicilerini, yaşantı, Engram ve DNA işlerini durdurur, runtime'ı kapatır ve kasa anahtarını bellekten siler. Uygulamadan çıkmak bütün profilleri kilitler; pencereyi kapatmak çıkmak değildir.
5. **Masaüstü davranışı** (`src-tauri/src/desktop/`).
   - **Uyku.** Eşleşmiş bir telefon ya da açık profillerden birinde açık ve duraklatılmamış bir Specter varken uygulama sistemden boşta uyumamasını ister: macOS'ta `PreventUserIdleSystemSleep` türünde bir `IOPMAssertion`, Windows'ta `PowerRequestSystemRequired` güç isteği, Linux'ta masaüstü hangisini sunuyorsa askıya alma bayrağıyla `org.gnome.SessionManager.Inhibit` ya da `org.freedesktop.PowerManagement.Inhibit`. Her biri arayüz dilinde bir gerekçe taşır; `pmset -g assertions`, `powercfg /requests` ya da `gnome-session-inhibit --list` bunu gösterir. Yalnızca boşta uyku engellenir: ekran yine kapanır ve kilitlenir, kapağı kapatmak ya da uykuyu seçmek yine uyutur, logind hiç engellenmez. Koşul bir Specter açılıp kapanınca ya da duraklatılınca, bir profil açılıp kapanınca ve 30 saniyede bir yeniden denetlenir.
   - **Oturum açılınca başlama.** Yayın sürümü ilk açılışında bir kez kaydolur ve veri klasörüne `.autostart-registered` yazar, bir daha kaydolmaz (kaldırınca kayıtla birlikte bu da silinir, yeni kurulum bir kez daha kaydolur); kullanıcı sistemin giriş öğeleri ayarından kapatırsa buna uyulur. macOS'ta uygulamanın içindeki `Contents/Library/LaunchAgents/com.blackshard.desktop.autostart.plist` ajanıyla `SMAppService` kullanılır, uygulama silinince sistem bu kaydı kaldırır; Windows'ta `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` altına `BlackShard` yazılır, kaldırıcı güncelleme dışında bunu siler; Linux'ta `~/.config/autostart/BlackShard.desktop` yazılır, deb ve rpm kaldırma betikleri bunu siler; `TryExec` satırı programı gösterir, böylece program yoksa (örneğin AppImage silindiyse) masaüstü bu kaydı atlar. Kayıt uygulamayı `--autostart` ile başlatır: pencere gizli kalır ve uygulama tepside bekler, tepsi yoksa pencere açılır.
   - **Kapanış ve oturum kapatma.** Uygulama sistemin kapanmasını ya da oturumun kapanmasını hiç geciktirmez ve soru sormaz: açık profiller hemen kilitlenir, motorlar durur, yarım kalan yükleme profil bir sonraki açıldığında kaldığı yerden sürer. macOS bunu `NSWorkspaceWillPowerOffNotification`, Windows `WM_QUERYENDSESSION` ve `WM_ENDSESSION`, Linux logind'in `PrepareForShutdown` sinyali (bir gecikme engelleyicisiyle) ve `SIGTERM` ile bildirir.

### Olaylar

Çekirdek, ilerlemeyi ve değişiklikleri arayüze Tauri olaylarıyla iletir; örneğin `model://download-progress`, `experience://progress`, `chat://message` ve `brain://changed`. Yük şemalarıyla birlikte tam liste [`docs/api/openapi.yaml`](../api/openapi.yaml) dosyasında `webhooks` altındadır.

Olaylar `src-tauri/src/alerts.rs` üzerinden eşleşmiş telefonlara da gider: bir profile ait olay yalnızca o profili kullanan telefonlara gider.

### Hatalar

Her komut `Result<T, AppError>` döndürür. Hatalar arayüze `{ code, message }` olarak ulaşır; `code` şunlardan biridir: `db`, `io`, `validation`, `model`, `transcription`, `network`, `internal` veya `cancelled`. `message` ise zaten etkin dile çevrilmiştir.

## İlgili belgeler

- Komutlar ve olaylar için [IPC API](ipc-api.md)
- Veritabanları, dosyalar ve dizinler için [Veri modeli](data-model.md)
- Modeller ve dijital klonun işleyişi için [Yapay zekâ hattı](ai-pipeline.md)
- Tehdit modeli ve korumalar için [Güvenlik](security.md)
