# Mimari

Türkçe · [English](../en/architecture.md)

Engram World üç parçadan oluşur: durumu, zamanı ve kancaları tutan Rust ile yazılmış **evren sunucusu**; evi three.js ile çizen ve sohbet panelini React ile gösteren TypeScript **ekranı**; sunucuyu kendi sürecinde çalıştırıp ekranı bir pencerede açan [Tauri 2](https://tauri.app) **masaüstü uygulaması**. World, [BlackShard](../../../README.md)'ın yanında çalışan ayrı bir uygulamadır. Hiçbir model çalıştırmaz: her cevap, her uyanma ve her özet BlackShard'ın API'sine giden bir istektir.

```mermaid
flowchart LR
    subgraph BS["BlackShard (ayrı uygulama)"]
        API["OpenAI uyumlu API<br/>127.0.0.1:7731 üzerinde /v1"]
        BSMCP["BlackShard MCP sunucusu<br/>/mcp"]
        Hooks["Kanca istemcisi<br/>(İş ve araç adımlarını bildir)"]
    end
    subgraph Desktop["Engram World masaüstü uygulaması (Tauri 2)"]
        Shell["Kabuk: pencere, tepsi, menüler,<br/>güncelleyici, bildirimler, anahtar zinciri"]
        subgraph Server["Evren sunucusu (Rust, axum)"]
            HTTP["HTTP API ve WebSocket<br/>/api, /ws"]
            MCP["Evren MCP sunucusu<br/>/mcp (kancalar ve evren araçları)"]
            Sim["Bedenler, ihtiyaçlar, yaşam,<br/>takvim, oyunlar"]
            DB[("SQLite<br/>world.db")]
        end
    end
    Screen["Ekran (three.js + React)<br/>pencerede ya da bir tarayıcıda"]
    Screen -- "HTTP ve WebSocket" --> HTTP
    Shell --> Server
    Hooks -- "hook_job_start, hook_tool_start, ..." --> MCP
    Server -- "sohbet, uyanma, özet" --> API
    Server -- "profil, fotoğraf" --> BSMCP
    HTTP --> Sim
    MCP --> Sim
    Sim --> DB
```

## Süreçler

| Süreç | Ne zaman başlar | Görevi |
|---|---|---|
| Engram World (Tauri) | Açılışta, ya da oturum açılışında başlatma açıksa girişte | Pencere, tepsi ya da menü çubuğu simgesi, uygulama menüsü, güncelleyici ve bildirimler. Evren sunucusunu aynı süreçte çalıştırır, paketlenmiş ekranı, ses efektlerini ve indirilen müziği oradan sunar. |
| Evren sunucusu | Masaüstü uygulamasıyla; ya da tek başına `engram-world-server` olarak | HTTP API, WebSocket, BlackShard'ın bildirim yaptığı MCP sunucusu, evin simülasyonu ve SQLite veritabanı. Varsayılan olarak `127.0.0.1:7740`'ı dinler. |
| Ekran | Uygulamanın penceresinde ya da `http://127.0.0.1:7740`'ı açan herhangi bir tarayıcıda | Evi, karakterleri ve robotları çizer, sesi ve müziği çalar, sohbet panelini, ayarları, kurulumu ve oyun panelini gösterir. |
| BlackShard | Sen açarsın; World onu hiç başlatmaz | Sohbetlere cevap verir, araçları, robotları ve tetikleyicileri çalıştırır, her iş ve araç adımını World'e bildirir. |

macOS'ta uygulama, sunucu çalıştığı sürece bir etkinlik belirteci tutar; böylece App Nap onu yavaşlatmaz. Çıkış, sistemin kapanması ya da bir sinyal, süreç bitmeden veritabanını diske yazar.

## Bir araç adımı nasıl yürüyüşe dönüşür

1. Panelde yazarsın. Ekran WebSocket üzerinden bir `send` mesajı gönderir.
2. Sunucu bir sohbet işi başlatır ve senin anahtarınla BlackShard'ın `POST /v1/chat/completions` ucunu çağırır; cevap, `chat_delta` olaylarıyla ekrana akar.
3. BlackShard, World'ün MCP kancası `hook_job_start`'ı çağırır; World kısa bir notla cevap verir: önce engramın ne yaptığı, ne zamandan beri yaptığı ve sırada ne olduğu, sonra nerede olduğu, çevresinde ne olduğu, ne giydiği, tarih, mevsim ve günün saati, ihtiyaçları ve en sonda evin haritası. Engramın düşündüğü ya da bir şey yaptığı her iş (World sohbeti, robot raporu, World ya da BlackShard uyanması, tetikleyici, engram cevabı ve uygulama sohbeti) aynı canlı durum bilgilerini tek bir yerden alır: ne yaptığı ve sırada ne olduğu, bulunduğu oda, bekleyen ev işleri ve her birinin ne kadarının yapıldığı, robotlar, ihtiyaçlar, yarım kalanlar ve oynanan oyun. Yalnızca konuşmanın kendi bağlamı farklıdır.
4. Her araç çalışmadan önce BlackShard `hook_tool_start`'ı çağırır. World aracı bir eşyaya eşler (örneğin hafıza aramasını kütüphanedeki küre dolabına, kabuğu komuta odasındaki hacker konsoluna), en yakın boş kopyayı seçer ve bedeni oraya yürütür. Kancanın cevabı, `run` ya da `deny`, ancak beden vardığında verilir; böylece araç varışta çalışır.
5. `hook_approval`, BlackShard senin onayını beklerken eşyanın üstünde bir kilit gösterir. `hook_tool_end` animasyonu durdurur. `hook_job_end` işi bitirir.
6. Cevap, son animasyon bitince panelde görünür. Her adım etkinlik günlüğüne yazılır.

Hiçbir ekran görünmüyorsa araçlar hiç beklemez: beden doğrudan eşyaya konur. Ev işini robotlara vermek bunun istisnasıdır, çünkü emir robot emir konsolunda verilir: engram oraya yürüyüşün gerçek süresinde yürür ve emri varınca verir; bir ekranın izleyip izlemediği fark etmez. Öne getirilen bir pencere, odağı aldığı anda, hiçbir tıklama beklemeden görünür sayılır. Evren kapalıysa araçlar BlackShard'da her zamanki gibi çalışır ve yalnızca etkinlik günlüğü onları kaydeder.

**Evin dışında: tablet** (`server/src/body/tablet.rs`, `src/anim/kits/tablet.ts`). Beden hava kilidinin dış kapısından sonrayken (`here::outside`: bir mekân ya da yol, hava kilidi hiçbir zaman), `Stage::tool_step` engramın her istasyon, codex, dış hizmet ve telefon adımını bir `Target::Tablet` adımına çevirir: yürüyüş ve kopya yoktur. Adımın cevabı tablet ellerdeyken gelir. Bedeni iş başına tek bir tablet oturumu tutar:
- işin ilk tablet adımıyla, ya da kişinin sohbeti başlarken açılır (`body_took`'tan gelen bir yazma adımı);
- her araçta aynı `tablet` oyununu günceller (`AnimationStart.tablet`: araç, bekleyiş, üstünde tutulduğu oyun ve zamanı);
- iş bitince kapanır (`drop_job`).

Bedenin yaptığı şey kesilmez, bekletilir:
- Süren etkinlik duraklatılır (`Act::held`): saati durur; sürünce `Running` aralığı tabletin süresi kadar ilerler.
- Masada servis edilmiş sipariş döngüsünün dikişini bekler, böylece fincan ya da çatal bıçak masadadır.
- Ellerdeki şey bedenin yanına bırakılır ve yeniden alınır (`set_down`).
- Koşu turu durur (`standing`).
- Bardaki egzersiz bardan iner, kalan süresiyle geri çıkar.
- Yüzme, yüzme hareketinin `animations.json` içindeki `edges` tablosundan okunan en yakın kenardan çıkar.
- Çadırdaki uyku evdeki gibi uyanır ve sayılır (`life_cut_kept`); beden tulumda kalır, iş bitince çıkar.
- Yürüyüş durur, sonra yürümeye devam eder.

Sunucunun kullandığı süreler tablet hareketinin kendi `spans` değerlerinden gelir (bırakma, alma, tırmanma). `agent_run` ve `live`'daki ev işi devri uzaktan emre dönüşür: robot emrin dokunuşunda çıkar (`lever_at`); yuvadan çıkışı, yürüyüşü ve işi konsoldakiyle aynıdır (`can_hand` tabletteki emri kabul eder). Dışarıdaki masa oyunu (`board_sync`) engram oturuyor ya da uzanıyorsa yerinde tablette, ayaktaysa en yakın istasyon oturağında bir `tablet_seat.*` etkinliği olarak oynanır. Ayaktaki etkinlik kalan süresiyle oyunun arkasında bekler. Etkinlik kaydı eşya olarak `tablet` yazar. Olgular, `live` metni ve oyun aracının metni bunları yer kaydından alınan yerlerle anlatır.

BlackShard'ın `agent_run` ile başlattığı yardımcılar engramın bedeni yerine bir robot bedeni alır. Robot, robot odasındaki on bölmeden birinden çıkar ya da onu da doluysa alttaki depodan asansörle gelir; raporu yeşil bir kapsülle engrama uçar.

## Evren sunucusu

`world/server`, [axum](https://github.com/tokio-rs/axum), [tokio](https://tokio.rs), [rusqlite](https://github.com/rusqlite/rusqlite) ve [rmcp](https://github.com/modelcontextprotocol/rust-sdk) üzerine kurulu bir Rust paketidir (`engram-world-server`).

```
world/server/src/
├── main.rs, cli.rs        Komut satırı: serve, connection-add, connection-list, connection-move
├── http.rs                Yönlendirici, köken ve oturum kapıları, giriş, ayarlar, etkinlik, sağlık, TLS
├── app.rs                 Ortak durum: oturumlar, ekranlar, kökenler, giriş sınırı, yedekler
├── screen.rs              WebSocket döngüsü ve bir ekranın gönderdiği mesajlar
├── protocol.rs            Kablo türleri; ts-rs ile TypeScript'e aktarılır
├── rules.rs, rules/       Bütün sınırlar, süreler ve kataloglar tek yerde
├── setup.rs               Bağlantılar, yönetici belirteci ve kurulum denetimleri
├── worlds.rs              Giriş: her BlackShard anahtarı ya da kişi için bir evren
├── db.rs, store.rs        SQLite, geçişler, yedekler, sorgular
├── vault.rs               Ana anahtar, anahtar zinciri ve AES-256-GCM ile mühürleme
├── log.rs, metrics.rs     İçerik taşımayan günlük satırları ve bellekteki sayaçlar
├── blackshard.rs          BlackShard'ın API'si için HTTP istemcisi
├── hooks.rs               BlackShard'ın bildirim yaptığı MCP sunucusu
├── profile.rs             Engramın adı, cinsiyeti, dili ve fotoğrafı; BlackShard'ın MCP'sinden okunur
├── chat.rs, request.rs    Sohbet işleri ve BlackShard'a giden istek
├── conversations.rs, messages.rs, memory.rs   Sohbetler, ekler ve özetler
├── mirror.rs, collective.rs, controls.rs      BlackShard sohbetleri, Obsidian Collective, kabuklar, yardımcılar, onaylar ve geri dönme
├── body.rs, body/, path.rs, layout.rs         Bedenler, yürüme, evin yerleşimi
├── body/drones.rs                              Üç bakım dronu: plandan yerleşen yuvalar, turlar, uçuşlar, olgular
├── mops.rs, body/mops.rs                       Altı paspas robotu: plandan hesaplanan yuvalar, bölgeler ve şeritler, turlar, yol verme, olgular
├── needs.rs, life.rs, living.rs, drunk.rs     İhtiyaçlar, etkinlikler, oyalanmalar ve evren araçları
├── timers.rs                                  Evren kapalıyken donan yaşam zamanlayıcıları
├── calendar.rs, greenhouse.rs                 Tarih, mevsim, günün saati ve bitkiler
├── wake.rs, continuity.rs                     Kendiliğinden uyanma, sessiz saatler, saat dilimi
├── robots.rs, crew.rs                         Robot raporları ve arka plan paneli
├── books.rs, tv.rs, music.rs, games.rs, wardrobe.rs   Kataloglar
├── minigames.rs, minigames/                   Satranç, dama, tavla, Go, dart, bilardo, bowling ve okçuluk
└── tests/, testkit/                            Bütünleşik testler ve sahte bir BlackShard
```

### Yaşam döngüsü

1. **Açılış.** Sunucu veri klasörünü (`engram-world`) ve `world.db`'yi açar, bekleyen geçişleri çalıştırır ve veritabanını `PRAGMA quick_check` ile denetler. Daha yeni bir World'ün yaptığı veritabanı reddedilir ve olduğu gibi bırakılır.
2. **Dinleme.** `127.0.0.1:7740`'a bağlanır. Tek başına çalışan sunucu `--host` ve `--port` alır; geri döngü dışındaki bir adres, `--tls-cert` ve `--tls-key` verilmedikçe reddedilir.
3. **Bağlantı.** Her bağlantı için BlackShard'ı 10 saniyede bir denetler. 30 saniye cevap gelmezse o bağlantıdaki evrenler, ekran açık olsa da kapalı sayılır ve panel nedenini söyler.
4. **Giriş.** Bir ekran BlackShard API anahtarıyla girer. Sunucu anahtarı BlackShard'a sorar (`GET /v1/models`) ve o anahtara ya da anahtarın sahibi olan kişiye bağlı evreni açar.
5. **Yaşam.** Bir ekran görünür olduğu sürece evren açıktır: ihtiyaçlar azalır, engram vakit geçirir, ara sıra uyanır ve cevap verir. Son ekran kapandıktan 30 saniye sonra evren kapanır: engram kriyo kapsülüne girer, bakım dronları yuvalarına döner; ihtiyaçları, evin işleri, seradaki suyu ve sarhoşluğu donar. Bilgisayar uyurken olduğu gibi saatte 60 saniyeden uzun bir boşluk kapalı zaman sayılır. Kapalı sürenin tek bir kaynağı vardır. `Stage::freeze_to` ihtiyaçların zamanını azalma olmadan ileri alır. Sonraki ihtiyaç kaydı bu süreyi canlı zamanlayıcılara uygular (`Stage::shift_timers`: bitkilerin sulanma zamanları, sarhoşluk, hareket ve ziyaret hafızası, bakım dronlarının sıradaki turları) ve süreyi kayda taşır; kayıt da aynı işlemde saklanan zamanlayıcıları bu süre kadar kaydırır (`timers::freeze`: ev işlerinin zaman çapaları, `plants.watered_at` ve `life_timers` tablosunun her satırı). Yaşam durumuna eklenen her yeni duvar saati zamanlayıcısı da aynı noktada kaydırılmalıdır. Paspas robotları planlarını `Life` dışında tutar: kapanıştan itibaren durur, yeniden açılışta her bacak kapalı kalınan süre kadar kayar (`body::mops`); böylece ne kayarlar ne sıçrarlar. Bunu iki koruma sağlar: `timers::tests`, ne dondurulan ne de kayıt olarak listelenen bir zaman sütununda başarısız olur; `body::life::frozen` ise sınıflandırılmadan eklenen bir `Life` alanında derlenmez. Yalnızca bir şeyin ne zaman olduğunu kaydeden zamanlar (etkinlik satırları, okunan kitaplar, izlenen filmler, yapılan işler, toplananlar) olduğu gibi kalır. Yaşam destek istasyonunun okumaları saatin saf fonksiyonlarıdır ve kendi başına çalışan makineleri temsil eder; bu yüzden duvar saatinde kalır ve evren kapalıyken de çalışmaya devam eder.
6. **Bakım.** Saatte bir eski kanca cevaplarını temizler ve son günlük yedek 24 saatten eskiyse `VACUUM INTO` ile yenisini alır.

### Kalıcılık

WAL kipindeki tek bir SQLite veritabanı, `world.db`, her evreni, sohbeti, mesajı, etkinlik kaydını, ihtiyacı, oyunu ve ayarı tutar. Mesaj metinleri zstd ile sıkıştırılarak saklanır. Geçişler numaralıdır ve kaydedilir; sunucu her geçişten önce bir `VACUUM INTO` kopyası alır ve son üçünü tutar. Ekler ve üretilen konuşmalar `files/` altında, engramın fotoğrafı `engram/` altında durur.

## Ekran

`world/src`, [Vite](https://vite.dev) ile derlenen bir TypeScript uygulamasıdır.

```
world/src/
├── main.ts, world.ts, boot.ts    Açılış, sahne döngüsü, yükleme
├── house.ts, layout.ts           layout/ev-yerlesimi.json'dan kurulan ev
├── scene/                        three.js sahnesi, kamera, gün ışığı, mevsimler, GPU ısınması
├── sky/                          İstasyonun çevresindeki uzay arka planı, sahne açıldıktan sonra yüklenir
├── items/                        Mobilyalar ve araçların kullanıldığı eşyalar; items/mops/ paspas robotlarını çizer, açılıştan sonra yüklenir
├── scene/doorway.ts              Kapıları engram dışındaki aktörler için açan ortak yardımcı (paspas robotları, dronlar)
├── character/, anim/             İskelet, kıyafetler, yürüyüş, ters kinematik ve animasyon setleri
├── fx/, garden/, tv/             Aksesuarlar ve efektler, bitkiler, televizyonun kanalları ve programları
├── live/                         Canlı durum, saat, hareket ve görünürlük
├── music/, audio/, sfx/          Müzik çalar, arka plan müziği, ses motoru ve ses efektleri
├── panel/                        React paneli: sohbet, kurulum, ayarlar, Hakkında, oyun paneli
├── protocol/                     Sunucunun protocol.rs dosyasından üretilen türler
└── ui/                           Apache 2.0 ile kopyalanan BlackShard tasarım kiti
```

- **Tek doğruluk kaynağı.** Bütün durum sunucudadır. Ekran sunucunun gönderdiğini çizer ve bir olayı kaçırınca tam bir `snapshot` ister.
- **Yalnızca gerektiğinde çizim.** Pencere gizliyken ya da hiçbir şey kıpırdamazken sahne çizimi durur. Pencere arka plandayken saniyede yaklaşık 30 kare çizer. Açık bir 3B oyun paneli yanında kendi tuvaline çizer; evde bir şey kıpırdadıkça ev tam kare hızında kalır.
- **Açılış sırası.** Bir açılış bu sırayla ilerler ve ilk kareden önce hiçbir şey ağı beklemez. Süreç başlar (`main` içinde `startup::begin()`), sunucu portunu bağlar, veritabanını açıp denetler ve kasayı okur (evin yerleşimi ve yürüme ızgarası, yaklaşık yarım saniye, bu arada kendi iş parçacığında kurulur; `layout::house()`'u ilk çağıran onları bekler); ardından (masaüstü uygulamasında) pencere gizli kurulur ve sayfası yüklenince gösterilir. Sayfa açılış paketini (three.js, ev, panelin kabuğu; `vite.config.ts` içindeki `STARTUP_JS_MAX`) çözümler, sahneyi, evin duvarlarını ve eşya toplu çizimlerini kurar ve ilk karesini çizer; gölgelendirici ısınması henüz başlamamıştır. Aynı anda yüklenen panel oturumu denetler, saklı anahtarı (masaüstü uygulamasında anahtar deposundan) okur ve ev zaten ekrandayken BlackShard'a girer. Sonra geç odaların eşyaları, ardından istasyon yüklenir: canlı ekran istasyonu adım adım kurar (yerleşimi, zemini ve gövdesi, her mekân, hayalet olabilen duvarları, sonra parçaları 40'ar çeşit; `station/stepwise.ts`) ve adımlar arasında tarayıcıya sıra verir; böylece giriş, soket ve evin kareleri sürer. Parçaları gizli kalır, gölgelendiricileri `compileAsync` ile derlenir ve istasyon tek karede bütün olarak görünür; ancak o zaman duyurulur (`announceStation`), böylece hiçbir aktör henüz çizilmemiş bir istasyona yürümez. Parça eklemek her toplu çizimi çağrı başına bir kez büyütür, çünkü bir `BatchedMesh`'i büyütmek bütün tamponlarını kopyalar. Sayfa, ilk kare, geç odalar, istasyon ve giriş (ya da giriş formu) hazır olup ana iş parçacığı yarım saniye boyunca yanıt verir kaldığında etkileşime hazırdır. Gölgelendirici ısınması (aşağıda) bundan sonra çalışır. Açılış paketi yalnızca işaretleri taşır (`src/launch.ts`); ana iş parçacığı gözlemi (`src/startup.ts`) sahneden sonra yüklenir ve sayfa zaman çizelgesini bir kez `POST /api/startup` ile bildirir; sunucu kendi süreç aşamalarını ekler ve `engram-world.log` dosyasına tek bir `startup` satırı yazar (alanlar [HTTP API](http-api.md) belgesinde). `node world/scripts/startup.mjs` günlükteki açılışları açılış bütçesine göre bir aşama tablosu olarak yazar; `e2e/startup.spec.ts` yeni bir açılışı bu bütçede tutar.
- **Parça parça ısınma.** Dünya açıldıktan sonra evin gösterebileceği her gölgelendirici, kare bütçesi içinde parça parça derlenip ekran dışında bir kez çizilir. Her parça yalnızca kendi nesnelerine dokunur; ısınma birkaç saniyede biter ve ilk kullanım hiçbir kareyi durdurmaz. Gizli ısınma kümesi (yaklaşık 80.000 nesne) sahnenin her karedeki matris güncellemesinin dışında tutulur ve ilk parçadan önce bir kez yerine oturtulur; böylece sakin bir kare dizisini beklemek kare süresine mal olmaz.
- **Kare istatistikleri.** Canlı ekran çizerken kare istatistiklerini yaklaşık 30 saniyede bir `POST /api/frame-stats` ile gönderir. Sunucu bunları `engram-world.log` dosyasına bir `frame_stats` satırı olarak yazar. Alanlar için [HTTP API](http-api.md) belgesine bak.
- **Tek bir bozuk nesne sahneyi durdurmaz.** Kare döngüsü hata veren bir kareyi yakalar ve sonrakini ister. Hata her ileti için bir kez `render_error` satırı olarak bildirilir. Hata yinelenirse three.js'in ayıklayamadığı ağ, hiçbir kameranın görmediği bir katmana alınır. Çizilen bir ağın geometrisinin her değişimi, bir ağı hiçbir zaman geometrisiz ya da sınırsız bırakmayan `scene/geometry.ts` üzerinden geçer. `tests/render-bounds.test.ts` ve render smoke herhangi bir çizim hatasında başarısız olur; böylece bu ağ sahibin ekranını korur ama bir hatayı gizlemez.
- **Yeniden kurulan GPU bağlamı.** Masaüstü uygulaması World öne döndüğünde, uykudan uyanınca ve kilit açılınca WebKit'in GPU sürecini sonlandırır; her gölgelendirici, tampon ve doku onunla gider. Bağlam geri gelince sahnenin gölgelendiricileri bir sonraki çizimden önce paralel derlenir ve ısınma yeniden çalışır; böylece dönüşten sonraki ilk kareler pencereyi dondurmaz.
- **Zerrecikler.** Sınır küresinin tamamı ekranda bir CSS pikselinden küçük kalan bir ağ, görünüm onu gösterecek kadar yaklaşana dek ana çizimi de gölge çizimini de atlar. Bütün istasyon görünümünde bunlar çatal bıçak, yemekler ve dronların küçük parçalarıdır.
- **Mobilyalar zemin hücreleriyle ayıklanır.** Evin mobilya grupları (three.js BatchedMesh), istasyon yüklenince 12 m'lik zemin hücrelerine ayrılır (`station/cells.ts`, istasyonun parçasında, açılış paketinin dışında). Her çizim geçişi hücrelerin kutularını sınar ve her kamera için kendi çizim listesini ve dolaylı dokusunu tutar; liste yalnızca o kameranın gördüğü hücreler ya da bir parçanın görünürlüğü değişince yeniden kurulur. Böylece her kare, görünüm ve gölge haritası için her parçayı yeniden sınayıp listelemez.
- **Her yerde aynı yerleşim.** `world/layout/ev-yerlesimi.json`'ı hem sunucu (yollar, eşyalar, odalar) hem ekran (duvarlar, mobilyalar) okur.
- **Kafe.** Kafe sokağın kafe bölümü `world/scripts/venues/kafe.mjs` tarifinden istasyon yerleşimine üretilir (duvarlar, dekor, 18 `cafe_table` eşyası, bir `toilet` kopyası ve servis robotlarının sabit yolları). Böylece sunucu oraya yürür ve bir kafe masasındaki `eat`, `drink` ve `coffee` etkinliklerini kafe hareketlerine yönlendirir (`server/src/kafe.rs`). Konuğun hareketleri (`kafe_eat.<yemek>`, `kafe_drink.<içecek>`) evin masa oturuşunu, yemek biçimlerini ve içecek tutuşlarını yeniden kullanır (`src/anim/kits/kafe/`). Tek bir saat, `kafe/plan.ts` içindeki `SERVE`, hem konuğu hem robotu zamanlar; sipariş iki tarafta da aynı anda el değiştirir. Kafe sahnesi, modelleri ve üç servis robotu istasyon parçasıyla birlikte yüklenir (`src/station/kafe/`): her robot, evin robot iskeleti üzerinde zamanın saf bir fonksiyonudur ve kafe masasının canlı durumuyla sürülür.
- **Restoran ve bar.** Mekânın tarifi `world/scripts/venues/index.mjs` içindeki `kafeSokak`'tır: önce kafenin tarifi, ardından `restoran.mjs` ve `bar.mjs` öbür iki bölümü ekler (`part` ile işaretli duvarlar, dekor, 40 `restoran_table`, 8 `bar_stool`, 6 `bar_high_table` ve bir `bar_station` eşyası, ve robotları). Sunucuda tek bir oturma yeri tablosu, `kafe::SEATS`, her yerin neyi hangi hareket adıyla sunduğunu söyler (restoran masasında `restoran_eat.<yemek>` ve `restoran_drink.<içecek>`, `bar` türü için taburede `barsokak_drink.<içki>`, yüksek masada `barsokak_table.<içki>`); `kafe::served_seat` dördünü de kapsar, böylece kafenin yönlendirmesi, giriş farkı ve oturarak zincirleme her bölümde çalışır; zincir yalnızca o yerin sunduğu bir tür için kurulur. Bar içkileri evdeki barın olay adını ve sarhoşluk kuralını korur. Restoranın konuk hareketleri kafeninkilerdir (`anim/kits/kafe/guest.ts` içinde `servedMeals` ve `servedDrinks`, `kafe/plan.ts` içindeki `RESTORAN_SERVED` ile); mutfağı kafe mutfağının olduğu gibi taşınmış yerleşimidir ve kafenin `buildService`'i tarafından kendi adı, renkleri ve en uzun yoluyla (`reach`, dolayısıyla `timesOf(sipariş, reach)`) çalıştırılır. Barın konuk hareketleri (`anim/kits/barsokak/`) evdeki barın karelerle biner ve yudumlar; `barsokak/tender.ts` barmeni evdeki barın kendi ritüel vuruşlarıyla (`counterGeo` üzerinden istasyonda `prepBeats`) ve ardından bar hattı boyunca sabit süreli bir teslimle sürer; garson, bir `BarOrder` taşıyan kafe servis robotudur. `src/station/restoran/` ve `src/station/barsokak/` kabukları, restoranın açık mutfağını ve barın istasyonunu çizer: evdeki bar tezgâhı ve raf modelleri, sabit parçaları malzeme sınıfına göre birleştirilmiş, raftaki şişeler örneklenmiş ve barmenin elindeki aletler tezgâhta gizlenmiş olarak. İkisi de istasyon parçasıyla yüklenir.
- **Yer kaydı.** `server/src/places.rs`, engram için nerede ne olduğunun tek kaynağıdır: evin her odası, istasyonun her mekânı ve mekân bölümü, iki dilde tek bir tam konumlu adla ("Ev · Bar", "İstasyon · Kafe sokak · Bar"); her eşyanın durduğu yer ve her etkinliğin yapıldığı yer, bedenin orada ne yaptığını söyleyen tek bir satırla (`places/lines.rs`). live aracının metni her etkinliği yapıldığı her yerin altında, bu kayıttan üretilmiş olarak listeler; iki grup (ihtiyaçlar, keyif) türler tablosundan gelir; place ipucu, oyun aracının oyun listesi, mekân bilgileri ve ekranın eşya adları (`src/protocol/places.json`, `src/names.ts` okur) da buradan gelir. `place` bir değer ya da bir yeri adlandıran sözcüklerdir (`resolve`): birden çok yere uyan sözcükler engramın bulunduğu yere gider, yoksa çağrı uyduğu her yeri sayarak reddedilir (`Code::PlaceAmbiguous`). `places/tests.rs` bunu denetler: her etkinliğin iki dilde yerlerinin altında satırıyla listelenmesi, adların tekliği, birden çok yeri adlandıran her sözcük için `RESOLVE`'da bir kural (eskimiş kural olmadan), çözümleme, her dünya aracının yalnızca kayıttaki türleri ve yerleri adlandırması ve hiçbir tür kimliğinin yalnızca baktığı şeyi yapmak gibi okunmaması için bir kimlik denetimi (`ID_JUSTIFIED`).
- **Kafe sokağın kapıları ve saati.** `kafeScene` (`src/station/kafe/index.ts`), üç bölümün her `door` özelliği için sürgülü bir kapı takımı kurar (`station/venues/doors.ts`, hava kilidinin tetik ve hız kuralıyla; her mekân kanadını `glassLeaf` ya da `solidLeaf` ile bloklar olarak tanımlar ve kapılarını katmanının `sliding` alanıyla istasyona verir; istasyonun `doorLeaves`'i bütün mekânların kanatlarını malzeme başına tek bir örneklenmiş birim blokla çizer, böylece istasyonun bütün kapıları, kaç mekân ve kapı olursa olsun, malzeme başına bir çizim tutar; kanatlar kaydıkça istasyonun duvar hayaletlemesi parçalarını yeniden ölçer (`StationWalls.moved`), böylece bir kanat durduğu yerde hayaletlenir; `tests/station-doors.test.ts`) ve onu evin kapılarının kullandığı listeyle, `doorwayActors(actors)` ile açar; sokağın robotları orada `passThroughDoors("kafe-sokak", roots)` ile kayıtlıdır. Aynı katman oturma yerlerinin saatini her karede bir kez okur (`anim/kits/kafe/plan.ts` içinde `readTableClock`) ve kafenin, restoranın ve barın servislerine verir; böylece her robot konukların kendi saatiyle çalışır, hiçbir yerin yayın yapmadığı bir karede saat kare saatine son farkla devam eder. `tests/kafe/doors.test.ts` ve `tests/restoran/clock.test.ts` ikisini de denetler.
- **Plaj.** Yapay plaj `world/scripts/venues/plaj.mjs` (plan: yapay ufuk, havuz ve kulvarları, lagün ve iskele, şezlonglar, havlu yerleri, kumdan kale yeri, gün batımı bankları, iki `changing_cabin` kopyası, havlu rafı ve kova rafı), `plaj-buffet.mjs` (büfe, tezgâhı ve kitap rafı, robotun kaydı) ve `plaj-decor.mjs` (şemsiyeler, palmiyeler, kum tepesi tarhları ve fenerler) tariflerinden üretilir. `hole` türündeki özellikler suyun altında istasyonun güvertesini ve zeminini keser; lagünün kenarları `water` türünde duvarlardır. Engramın ya da bir eşyanın değdiği her yüzey tek bir tablodan gelir: `src/station/plaj/contact.ts` (su seviyeleri, havuz tabanı, basamaklar, şezlong, banklar, havlu, kalenin kumu ve iskele). Sahne (`src/station/plaj/scene.ts`: ufkun gökyüzü mekân katmanının `sky` kancasıyla World saatini izler; su ve ışık yansımaları ortaktır), stok katmanı (`stock.ts`: kitap, havlular, kova ve kürek, taşlar ve duran kale; bir el tuttuğu sürece rafındaki kopya gizlenir) ve büfe robotu (`buffet.ts`, ortak yetişme kuralıyla) istasyon parçasıyla yüklenir. Sunucuda (`server/src/plaj.rs`) engram plajdayken hareket ihtiyacı bir kulvarda `exercise` türü `plaj_swim` ile, açlık `plaj_eat.<yemek>` ve susuzluk `plaj_drink.<içecek>` ile bir şezlongda (duraklar büfe, şezlong, büfe) giderilir; oyalanmaları `plaj_sunbathe`, `plaj_lounger` yerinde `read`, `plaj_towel`, `plaj_sandcastle`, `plaj_sunset`, `plaj_skip` ve bir şezlongda `snack` ile `ice_cream`'dir. `plaj::local_spots` engram plajdayken her kopyayı ve durağı plajda, başka her yerde plajın dışında tutar (`body/life_plaj.rs` her plaj etkinliğini plajın içinden başlatıp her yürüyüşün her noktasını denetler). Yüzmek mayo ister: kulvarda yüzmeden önce engram en yakın plaj kabininde gardırobun kendi hareketiyle (`wardrobe.cabin`, `swimwear::into_swimwear`) üstünü değiştirir, plaj oyalanmalarında mayoyla kalır ve başka bir şeyden önce yine bir plaj kabininde giyinir. Kalenin iki saati etkinlik kayıtlarından gelir (`Life.castle`, bir kayıt), anlık görüntüde ve `plaj` olayında gönderilir; ekran süresi dolan bir kaleyi ancak yeri görüşten çıktıktan sonra kaldırır.
- **Park.** Park köşkü `world/scripts/venues/park.mjs` tarifinden üretilir: dikili bir dış kuşağın içinde kauçuk bir halka (dışta yürüyüş, içte koşu şeridi), dikili bir meydana çıkan bir yol haçı ve dört bahçe (gölet ve iskele, spor köşesi, piknik çimeni, kapının yanında büfe ve kitap değişim rafı); istasyonun peyzaj modelleri ve parkın kendi modelleri (`src/station/park/models.ts`, `src/station/park/dims.ts` içindeki ortak ölçülerle) kullanılır. Eşyaları park hareketlerinin (`src/anim/kits/park/`) duruş ve poz noktalarını taşır; halkaların köşe noktaları yerleşimin `service` içindeki `park_loops` kaydındadır. Sunucuda (`server/src/park.rs`) engram parktayken hareket ihtiyacı parkın aletlerinde (`exercise` türleri `park_run`, `park_pull_up`, `park_dips`, `park_stretch`), açlık piknikle (`park_picnic.<yemek>`, duraklar büfe, yer, büfe), susuzluk termosla (`park_thermos.<içecek>`, bankta) giderilir; büfenin hangi yemek ve içecekleri verdiği `assets/animations.json` dosyasından okunur ve girişin süresi, ekrandaki gibi, hareketin adımlı yürüyüş bacaklarından etkinliğin yürüme hızıyla hesaplanır (`anims::paced`). `park::local` engram parktayken her kopya seçimini parkta, başka her yerde parkın dışında tutar; `life::stop_copy` bir durağın eşyasını yerle aynı mekândan alır, asla evden almaz, böylece hiçbir park yürüyüşü ev rotasına düşmez (`body/life_park.rs` her park etkinliğini parkın içinden başlatıp her yürüyüşün her noktasını denetler). Motorun kısa çıkışları (`Recent.outing`, `rules.outing_picks`) bir mekâna gidince birkaç oyalanma orada kalır. Park sahnesi (`src/station/park/scene.ts`: zeminler ve göletin suyu) ve büfe robotu (`src/station/park/buffet.ts`) istasyon parçasıyla yüklenir.
- **Galeri.** Mekânın tarifi `world/scripts/venues/galeri.mjs`'tir. Salonun duvarlarını, kapılarını ve zeminlerini, çizim duvarının yuvalarını ve kartını, heykellerin zeminlerini ve havuzu yazar. Ayrıca 9 `galeri_artwork`, 5 `galeri_drawing`, 8 `galeri_sculpture`, 5 `galeri_bench` ve 4 `galeri_pool_seat` eşyasını, odaların ve bahçenin süslemelerini ve üç bölümü (`galeri_salon`, `galeri_havuz`, `galeri_bahce`) yazar.
  - **Sunucu.** `server/src/galeri.rs` beş oyalanmayı adlandırır. Her birinin yalnızca galerideki kopyaları vardır; bu yüzden oyalanma her zaman galeride olur, evden istendiğinde engram oraya yürür. Yaşam döngüsü engramın çizimlerini iki dakikada bir BlackShard'ın `GET /v1/state/drawings` ucundan okur (`living.rs` `drawings_due`; `made.rs` gibi yalnızca okur). Çizim duvarının bir yuvası (`galeri_drawing` eşyası) yalnızca orada çizim asılıyken önerilir; BlackShard'a ulaşılamıyorsa hiçbir çizim asılı sayılmaz; hiç çizim asılı değilken `galeri_view_own_drawing` isteyen bir live çağrısı bu gerçekle reddedilir (`Code::GaleriNoDrawings`).
  - **Neye bakıldığı.** Oyalanmaların kimlikleri bedenin ne yaptığını söyler: `galeri_view_artwork`, `galeri_view_own_drawing`, `galeri_view_sculpture`, `galeri_sit_bench`, `galeri_sit_pool` (bir şey yapmak gibi okunan `galeri_painting` ve diğerlerinden yeniden adlandırıldı; eski kimlikler live çağrısında yenisini ister, `life::RENAMED`, ve 31. göç saklı satırları taşır). Bakmak başlarken etkinlik neye baktığını varyantı olarak sabitler: eserin ya da heykelin kopyası (tarif her kopyanın tasarımını yerleşim eşyasının `variant` alanıyla sabitler; ekran onu çizer, `galeri.rs` `COLLECTION`/`SCULPTURES` onu adlandırır) ya da o an yuvada asılı çizimin kimliği (başlık, istem ve tarih BlackShard'ın listesinden tutulur). Bilgiler ve sonradan anlatılan satır onu adıyla söyler.
  - **Ekran.** `src/station/galeri/` sahneyi (evin malzeme sınıflarına göre birleştirilmiş: gölgesiyle mat, cam ve ışıklı; salonun tek sürgülü kapısı `doorwayActors` ile açılır, kanatları istasyonunkilerle birlikte çizilir) ve modelleri tutar. `drawings.ts` tembel çizim katmanıdır. İlk okuma, istasyon yüklendikten birkaç saniye sonra ya da duvar ekrana geldiğinde yapılır. En yeni beş çizim bir kez çözülür ve tek bir 1152 × 768 atlasa, her çerçevenin penceresine göre kırpılarak çizilir; çerçeveler, paspartular ve etiketler tek bir birleşik ağdadır. Çizim yoksa ya da BlackShard'a ulaşılamıyorsa "henüz eser yok" kartını gösterir. `sound.ts` havuzu, sessizliği ve kapıları tutar.
  - **Hareketler.** Hareketler `src/anim/kits/galeri.ts`'tedir. Heykel turu bir `walkOut` hareketidir; kesilirse engram halka boyunca rahat bir adımla geri döner.
- **Kablo türleri.** `world/src/protocol/*.ts`, `protocol.rs`'ten üretilir; yenilemek için `world/server`'da `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol` çalıştır.

## Parça sınırı kuralı

Her aktörün hareketi bir parça zinciridir: yürüyüşler, dönüşler ve oynanışlar (bir hareketin girişi, döngüsü ve çıkışı ya da kesilmiş çıkışı). Her parçaya sunucu karar verir; ekran onu zamanın saf bir fonksiyonu olarak çizer (`src/anim/actor.ts`). Sıçrama, kopma ya da ışınlanma yalnızca iki parçanın sınırında olur; bu yüzden tek kural her etkinliği, her aktörü ve her kesintiyi kapsar:

1. **Her parça, öncekinin bedeni bıraktığı yerden başlar.** Sunucu, yerleştirilmiş bir eşyayı adlandıran bir oynanışı yalnızca bedeni koyduğu yerde başlatır: hareketin giriş noktasında (çok duraklı harekette ilk durak, yoksa kopyanın ya da koltuğun duruş noktası). Beden başka yerdeyse önce oraya yürür; yürüyüşün süresi kendi zaman çizelgesindedir. Aynı koltukta zincirlenen sipariş oturarak devredilir: çıkış da giriş de olmaz.
2. **Bir yürüyüş, öncekinin bedeni bıraktığı yerden başlar.** Sunucunun `Stage::walk` işlevi her yolu, aktörün son planlanmış yürüyüşünün onu yürüyüşün başında bıraktığı yerle karşılaştırır; aradaki fark `REJOIN_M` değerinden büyükse eksik parçayı öne yönlendirir (henüz yoldayken geri çevrilen bir robot, gidiş bitmeden planlanan bir dönüş). Ekran her yürüyüşü bedeni gerçekte çizdiği yere bağlar; çıkış ya da kesme sırasında başlayan bir yürüyüş duvarın içinden ya da odanın karşısına düz çizgi çizmez.
3. **Ekran asla kopmaz.** Bir oynanışın ilk karesi çizilen kökten uzaktaysa ekran kısa bir mesafeyi yürüyüşün kendi hızıyla yürür (köprü yürüyüşü, en çok `BOUNDARY.walk`), uzun bir mesafeyi ışınlanma kipindeki gibi sönüp belirerek geçer ve oynanışı varınca başlatır; kökü karşıya karıştırmaz ya da dikmez.
4. **Yeniden bağlanma aynı son parçaları oynatır.** Anlık görüntü her aktörün son durdurulmuş oynanışını (`ended`) ve son yürüyüşleriyle duruşlarını (`replanned`: yeni bir yürüyüşün sürerken devraldığı yürüyüşler ve bir duruşla durdurduğu yürüyüş; bunlar bedeni ekranın duruşu çizdiği yerde tutar) şimdiki yürüyüş ve oynanışla birlikte ekrana verir ve bir robotun yerleşmesini yuvasına girişi çizilene kadar tutar; böylece bağlanan ya da öne gelen bir ekran her bedeni izleyen bir ekranın çizdiği yerde çizer.
5. **Tabletin altında tutulan oynanış yerinde devredilir.** Tabletin oynanışı altında tuttuğu oynanışı adlandırır, ekran o oynanışı altında durağan çizer; çıkış da giriş de olmaz. Oynanış sürdüğünde, sürdüğü anda kendi saatinin ne kadar ilerisinde olduğuyla gönderilir (`AnimationStart.resumed`); böylece olayları tabletinkilerden önce gelmez ve tabletin kaldırılışının bedeni bıraktığı yerden başlar.
6. **Tek sıçrama ışınlanma kipidir.** O, sönüp yeniden belirerek olur; başka hiçbir şey bir kökü en hızlı yasal yürüyüşten hızlı taşımaz.
7. **Hiçbir şey hızlanarak yetişmez** (`src/live/catchup.ts`). Ekran sunucunun gerisinde kaldığında (pencere gizli ya da arka planda, takılan bir kare, geç gelen olaylar) aradaki fark kimsenin görmediği yerde kapanır:
   - Ekranın hiç göstermediği bir ana ait olay (pencere gizliyken gelen ya da pencere geri gelmeden başlamış ve o zamandan beri kare çizilmemişken gelen) sunucu zamanlarını korur; geri dönüşteki ilk kare her aktörü şimdi olduğu yerde gösterir.
   - Ekranın gösterdiği sırada geç gelen bir yürüyüş, bir çıkış ne kadar geç biterse bitsin planlanan hızının en çok `CATCH_UP.squeeze` katıyla ve hiçbir zaman en hızlı yürüyüşten hızlı oynamaz; bunun yerine geç biter, farkı bir sonraki parçanın köprüsü kapatır.
   - Mekânların robotları ve katmanları yalnızca yerleştirilmiş eşyaların durumunu (`TABLE_STATES`, `PARK_STATES` ve saatleri) okur. Isınmanın aydınlatılmış kopyaları gibi sahne dışında çizilen bir kopya `detached` olur ve oraya hiç yazmaz (`tests/live/prime-venues.test.ts`).
   - Mekân robotları görülmeyen bir boşluktan sonra şimdiyi çizer, görünürken bir iş değişiminde yürüyüş hızıyla kayar (`glideFrom`, `glided`).
   - Çizim saati (`ServerClock.smooth`) yeni bir sunucu farkını `CLOCK.slew` hızıyla izler; daha iyi bir saat örneği hiçbir zaman bütün aktörleri birden sıçratmaz.
   - Ev işlerinin ihmali (`src/scene/neglect.ts`) aynı kurala uyar. Ekran çizerken farklı gelen bir anlık görüntüye yumuşakça geçer; pencere gizliyken (ya da ilk kareden önce) değişen şey bir sonraki karede hemen görünür. Bir işin dağınıklığından ne kadarını temizlediği, sunucunun saydığı işin (`ChoreView.done`) ve o andan beri geçen döngü süresinin saf bir fonksiyonudur; bu yüzden ortadan katılan bir ekran, baştan izleyen ekranın gösterdiğini gösterir. Bkz. [Ev işleri: evin gösterdiği](chores.md#evin-gösterdiği).

Kuralı şu denetimler tutar:

- **Sınır kapısı.** `server/src/body/boundary.rs` her yaşam türünü ve her çeşidini (yaşam kaydından okunur; yeni olanlar liste gerekmeden kapsanır) gerçek sunucuda zincirlenmiş, kesilmiş, durdurulmuş, yolda durdurulup yeniden istenmiş ve kapatılıp yeniden açılmış dizilerle (her tür ayrıca yolda başka biriyle kesilir; böylece bir duruş ve yeni bir yürüyüş eşleşmelerden bağımsız olarak her türle karşılaşır) çalıştırır; her aktörün hareket olaylarını ve her istekten sonra ve bir duruşun ya da sürmekte olan bir yürüyüşün ardından gelen her yürüyüşün başında bir anlık görüntüyü kaydeder. `tests/live/boundary.test.ts` bunları ekranın gerçek `Feed` ve `Actor` sınıflarıyla oynatır. Çizilen kökten uzakta başlayan bir oynanışta (bedeni oraya yürütmemiş bir sunucu), bir köprü yürüyüşünde, en hızlı yasal yürüyüşten hızlı bir yürüyüşte, bir karede bir adımdan fazla giden bir kökte ve kökü başka yerde çizen bir yeniden bağlanmada başarısız olur. `tests/live/fixtures/boundary/` içindeki kayıtlar sunucuyla aynı olmalıdır: `world/server` içinde `ENGRAM_WORLD_WRITE_BOUNDARY=1 cargo test boundary` ile yeniden üretin.
- **Kopma kapısı.** `tests/anim/snaps.test.ts` her hareketin girişini, döngüsünü, çıkışını ve kesilmiş çıkışlarını saniyede 60 karede kök, eklem, yön, eşya ve ayak sıçramalarına karşı oynatır. Etkinliğin yürüyüşüyle hızlanan bir hareket (`MoveDef.paced`: bir rafa, bir sehpaya ya da bir sentezleyiciye gidip gelme) her kit ailesinden biriyle en yavaş ve en hızlı yürüyüş ayarında, tam ve kesilmiş olarak da oynatılır; çünkü yürüyüş bacakları kısalıp uzarken öbür bacakları aynı kalır. Kök her aile için denetlenir; bir hızda neyin başarısız olduğuyla `PACED_OPEN` içinde listelenen aileler, tam geçene kadar yalnızca köke tutulur.
- **İhmal kapısı.** `tests/neglect-motion.test.ts` her işin dağınıklığını saniyede 60 karede örnekler. Kapsadıkları: temizden 3. birikime kadar birikme, yığınların öne çektiği bir aşama, iki aşama zamanı arasındaki yavaş artış, işin temizlemesi, yarıda kesilme, hiç iş görülmeden biten bir iş, çizerken gelen anlık görüntü, gizlenen pencere ve ortadan katılan ekran. Görünen her üçgenin alanı ile opaklığının çarpımı 10 cm'lik hücrelerde toplanır; bir karede tüm dağınıklığın %6'sından fazlasını değiştiren her karede kapı başarısız olur. Yarı saydam çizilen bir katıda ve aynı düzeyin dururkenki hâlinden farklı bir durumda da başarısız olur.
- **Yetişme kapısı.** `tests/live/catchup.test.ts` sınır kayıtlarındaki isteklerin çevresinde pencereyi 3 ve 20 saniye gizler (olaylar gizliyken gelir ya da dönüşe kadar bekletilir), kafe ve restoran servislerini de aynı biçimde çalıştırır; dönüşten sonra ya da görünürken bir iş değişiminde bir karede bir adımdan fazla giden her kökte başarısız olur.
- **Kopma günlüğü.** Sahibin makinesinde ekranın kopma dedektörü (`src/live/snaps.ts`) her kök sıçramasını ya da aşırı hızı `engram-world.log` dosyasına `snap` satırı olarak yazar (bkz. [`POST /api/snap`](http-api.md)).

### Hareketin biçimi

Hiç sıçramayan bir kök de kötü hareket edebilir: tam hızla başlayan bir yürüyüş, bir karede dönülen bir köşe, iki kare arasında 75° dönen bir bilek, oynanışı kesilince olduğu yerde duran bir beden. Ekranın aksama dedektörü (`src/live/hitch.ts`) bu biçimi her aktörde, her karede `HITCH` sınırlarıyla ölçer:

- **Başlama, durma, hız:** kökün hızı iki kare arasında `accel` (36 m/s²) değerinden hızlı değişir ya da yavaş bir beden (paspas) bir karede duruştan `lurch` ya da daha hızlıya geçip o hızı korur.
- **Köşe:** kök hareket ederken gidiş yönü `corner` (9 rad/s) değerinden hızlı döner.
- **Fırıldak, atlama:** bakış yönünün ya da iskeletteki herhangi bir kemiğin açısal hızı `pop` (700 rad/s²) değerinden hızlı değişir.
- **Kayma:** yere basan bir taban yürürken, dönerken, bir rayda ya da ayaklarını yere basan bir harekette karede `slip` değerinden fazla kayar.
- **Donma, geçiş:** bir oynanışla bir yürüyüşün devrinden sonraki `seam` süresinde kare, hareket ederken donar ya da atlar.

Ekranın günlüğü de kapılar da aynı kodu kullanır; bir kapının geçirdiği şey ekranın sessiz kaldığı şeydir. Hareket, her hareketin ya da mekânın kendisinden değil, ortak kurallardan çıkar:

- **Tek köşe kuralı** (`src/anim/corners.ts`). Her yol köşesi 3°'de bir örneklenen bir çember yayıdır: `Actor` yürüyüşleri her hızda (`ROUND.radius`; her hızda aynıdır, böylece yolda yeniden zamanlanan bir yürüyüş eğrisini korur; evin ızgarası kapalıysa küçülür), bir hareketin içindeki her yürüyüş ve her mekân robotunun rayı (`kitPath`, `KIT_CORNER`), kafe mutfağının yolları, çamaşır işleri ve paspas robotlarının bacakları (`MOP_PLAN.corner`).
- **Yumuşak yürüyüşler.** Bir kitin kendi yürüyüşü, yürüyüş yamuğu yumuşatmasından daha düşük tepe yapıyorsa (uzun bir yürüyüş ya da hızlı bir yürüyüş ayarı) onu kullanır; yürünmüş kısmın üstünden her geri dönüş (`kitWalked`) aynı eğriyi ve hızı izler. Paspas bacakları sunucunun onları zamanladığı yürüyüş yamuğunu (`rules::stride_ms`) izler, dronlar sunucunun örnekleri arasından monoton bir kübikle uçar; ikisi de bir karede başlamaz, durmaz ya da dönmez.
- **Uzanmalar duruşa karışır.** Düşük ağırlıklı bir uzanma, çözülen kolu duruşun kendi koluyla karıştırır (`solve`, `armFrom`: uzanma yolu `armShare` ile, bilek ve önkol burulması ağırlıkla); mekân robotları avucun dinlenme noktasına giden düz yolunu korur ve kendi kollarına ancak sonda geçer, böylece bir tabağı bırakan el konuğun elinin içinden geçmez; uzanması olan bir kareyle olmayan bir kare arasındaki karışım bir `arm` ağırlığı taşır; tutan ya da bırakan bir el içinde bulunduğu duruştan çıkarak hareket eder.
- **Bakış ve kavrama kanalları oynanış zamanında süzülür** (`src/anim/play.ts` içindeki `STEADY`). Bir hareketin bakış hedefi ve ağırlığı, uzanma ağırlıkları, bilek, burulma ve dirsek hedefleri ızgara örneklerinden oluşan kayan bir kutu üzerinde ortalanır; hareketin içindeki bir aşama değişimi başı ya da kolu atlatmak yerine rampa olur. Elin kendi hedefi asla ortalanmaz.
- **Çıkışlar oynanışı sürdürür.** Beden yürürken (yolda bir adım karesi) durdurulan ya da kesilen bir oynanış, donmuş bir kareden değil, sürmekte olan ve `CARRY_ON` içinde duran oynanıştan çıkışına karışır; eşyalar durduğu andaki gibi kalır. Yolda kesilen bir mekân robotu geri dönmeden önce rayı boyunca `ROBOT.brake` içinde yavaşlar.
- **Yeniden planlanan yürüyüş sürer.** Sunucunun aynı anda yeni bir yürüyüşle değiştirdiği bir duruş (yoldaki bir yürüyüşü bir duruş ve bir yürüyüş olarak yeniden planlar) bedeni asla durdurmaz.

Bunu iki denetim daha tutar:

- **Aksama kapısı.** Kopma örnekleyicisi (`tests/anim/snap.ts`) her kareyi dedektörden geçirir; kopma kapısı, yürüyüş, yeniden planlama ve yaklaşma kapıları, robot asansörü ve sahne kapıları ve istasyon yürüyüşleri aksamada da başarısız olur. Sınır kapısı gerçek sunucu kayıtlarını her sınırın çevresinde kare kare denetler (`tests/live/boundary.ts` içindeki `hitchProblems`); kafe servisi, park büfesi, paspas ve dron testleri de o bedenleri denetler. Ortak düzeltmelerin henüz ulaşmadığı şeyler (bir hareketin kendi anahtarlanmış koreografisi) `tests/fixtures/hitches.json` içinde, hareket ya da aktör başına bir grup olarak sayısı, nedeni ve gerekçesiyle listelenir (`tests/anim/hitches.ts`): bir grubun sayısı artınca ya da yeni bir grup çıkınca test başarısız olur; bir sayı düşünce de dosya ona göre küçültülene kadar başarısız olur, böylece liste yalnızca kısalır. Bir düzeltmeden sonra `HITCH_KNOWN_WRITE=1` ve `node scripts/hitches.mjs` ile yeniden yazın.
- **Aksama günlüğü.** Sahibin makinesinde bir aktörün yarım saniyeden kısa aralıklı ihlalleri tek bir bölümdür; bölüm bir kez, [`POST /api/hitch`](http-api.md) yoluyla `engram-world.log` dosyasına `hitch` satırı olarak yazılır: en kötü ihlalin türü, parçası, değeri ve sınırı, bölümdeki her tür, nerede olduğu ve çevresindeki parçalar.

## Masaüstü uygulaması

`world/desktop`, sunucu paketini içine bağlayan bir Tauri 2 uygulamasıdır (`engram-world-desktop`).

```
world/desktop/src/
├── shell.rs       Uygulama: pencereler, tepsi, olaylar, kapatma ve çıkış
├── server.rs      Gömülü sunucuyu başlatmak ve durdurmak, port ve veri klasörü
├── screen.rs      Paketlenmiş ekranı, ses efektlerini ve müziği sabit bir CSP ile sunmak
├── bridge.rs      Ekranın çağırabildiği komutlar: anahtarlar, bildirimler, yönetici belirteci, dil
├── devices.rs     macOS çıkış aygıtı değişikliklerini, uyanmayı ve kilit açılmasını duyar ve ekrana sesini yeniden kurmasını söyler
├── stuck.rs       WebKit'in ses çıkışının takıldığını fark edip adım adım kurtarır; dönüşte, uyanınca ve kilit açılınca World'ün kendi GPU sürecini yeniler
├── menu.rs        Tepsi ve uygulama menüleri
├── updater.rs     Güncelleme denetimi ve kurulumu
├── launch.rs      Oturum açılışında başlatma
├── notices.rs     Sistem bildirimleri
├── logs.rs        Dönen günlük dosyası
├── links.rs       Hangi bağlantıların uygulamada kaldığı, hangilerinin tarayıcıda açıldığı
├── status.rs      Tepsi ve çıkış için açık evrenler ve süren işler
└── words.rs       Uygulamanın kendi Türkçe ve İngilizce metinleri
```

- İkinci bir açılış yeni bir kopya başlatmaz, çalışan pencereyi öne getirir.
- Pencere ilk açılışta 1320×860'tır ve hiçbir zaman 1040×700'den küçük olmaz.
- Pencereyi kapatmak sunucuyu tepsi ya da menü çubuğu simgesinin arkasında çalışır bırakır. Kullanılabilir bir tepsi yoksa (StatusNotifierWatcher olmayan Linux'ta) pencereyi kapatmak uygulamadan çıkar.
- Uygulama, kurulum API'sinin yönetici belirtecini yalnızca kendi penceresine verir.

## İlgili belgeler

- Uç noktalar, WebSocket ve kancalar için [HTTP API ve protokol](http-api.md)
- Tehdit modeli ve korumalar için [Güvenlik](security.md)
- Çalıştırma, test ve derleme için [Geliştirme](development.md)
- Sürümler, değişiklik günlüğü ve güncelleyici için [Güncellemeler ve sürümler](updates.md)
