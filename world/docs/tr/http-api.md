# HTTP API ve protokol

Türkçe · [English](../en/http-api.md)

Evren sunucusu üç tür istemciyle konuşur: HTTP ve bir WebSocket üzerinden **ekranlar** (uygulamanın penceresi ya da bir tarayıcı), bir yönetici API'si üzerinden **kurulum araçları** (kurulum ekranı, masaüstü uygulaması ve komut satırı), MCP üzerinden de **BlackShard**. Bu sayfa her yüzeyi, nasıl kimlik doğruladığını ve neyi kabul ettiğini listeler. Sunucunun kodu `world/server/src` altındadır; burada geçen sınırlar `rules.rs`'te durur.

## Temeller

| | |
|---|---|
| Adres | Varsayılan `http://127.0.0.1:7740`. Masaüstü uygulaması her zaman `127.0.0.1`'e bağlanır; portu `ENGRAM_WORLD_PORT` değiştirir (1024 ya da üstü). Tek başına çalışan sunucu `--host` ve `--port` alır; geri döngü dışındaki bir adres için `--tls-cert` ve `--tls-key` gerekir. |
| Protokol | HTTP/1.1; sertifika verilirse TLS (rustls) ile. Başlık 15 saniye içinde gelmelidir; aynı anda en fazla 512 bağlantıya hizmet verilir. |
| Gövdeler | JSON, en fazla 1 MiB; yüklemeler (45 MiB), yazıya dökme (25 MiB) ve MCP ucu (64 MiB) hariç. |
| Hatalar | Bir durum kodu ve `{ "error": { "code", "tr", "en" } }`: hata kodu ve Türkçe ile İngilizce metni. |
| CORS | Yok. Başka sitelerdeki tarayıcı sayfaları sunucuyu okuyamaz. |

### Köken kapısı

Her `/api` yolu ve `/ws` tek bir kapıdan geçer:

- `Origin` başlığı olmayan istek geçer. `Origin` taşıyan istek sunucunun kendi adresinden gelmelidir (`http://127.0.0.1:<port>` ya da `http://localhost:<port>`, TLS ile `https://`). Geliştirme derlemeleri Vite sayfasına da izin verir (tek başına sunucu için 5390, masaüstü uygulamasının geliştirme derlemesi için 5400).
- TLS yokken `Host` başlığı aynı porttaki `127.0.0.1`, `localhost` ya da başka bir geri döngü adresi olmalıdır; bu, DNS yeniden bağlama saldırılarını boşa çıkarır.
- Gerisi `403 OriginRefused` ile reddedilir.

### Oturumlar

Giriş, `engram_world` çerezini koyar: `HttpOnly`, `SameSite=Strict`, `Path=/` ve TLS ile `Secure`. Oturum yalnızca bellekte yaşar; sunucu yeniden başlarsa bütün oturumlar biter (`SessionRestarted`). 7 gün kullanılmayan oturum biter (`SessionExpired`).

## Ekran uç noktaları

Belirtilenler dışında hepsi oturum çerezi ister.

### Giriş

| Yöntem ve yol | Görevi |
|---|---|
| `GET /api/connections` | Oturum gerekmez. Bu sunucudaki bağlantılar ve her birinin engram adı. Engramın fotoğrafı yalnızca o bağlantıya girmiş bir çağırana ya da güvenilir yerel bir çağırana eklenir. |
| `POST /api/login` | Oturum gerekmez. Gövde `{ connection_id, api_key, time_zone? }`. Anahtar (en fazla 4096 karakter) BlackShard'ın `GET /v1/models` ucuyla denetlenir. Başarılı olursa o anahtara ya da anahtarın sahibi olan kişiye bağlı evren açılır ve çerez konur. Bir adresten 60 saniye içinde beş hata `429` verir. |
| `POST /api/logout` | Oturumu kapatır. |
| `GET /api/session` | Oturum gerekmez. `{ signed_in, reason? }`. |
| `GET /api/engram/{id}/photo` | Engramın fotoğrafı; yukarıdaki kuralla, `nosniff` ve korumalı alan CSP'siyle gönderilir. |

### Ayarlar ve etkinlik

| Yöntem ve yol | Görevi |
|---|---|
| `GET`, `PATCH /api/settings` | Bu kişinin ayarları: yürüme biçimi ve hızı, her eşyanın kopya sayısı (1-4), ihtiyaçlar, oyalanma, uyanma, sessiz saatler, özetler, bağlam boyutu, saat dilimi ve BlackShard sohbetlerinin evrende görünüp görünmediği. |
| `GET`, `PATCH /api/preferences` | Arayüz tercihleri: bildirim sesleri, dil, hangi bildirimlerin gösterileceği, akıl yürütme düzeyi ve cevapların sesli okunması. |
| `GET`, `PATCH /api/answering` | Bu evrende hangi Specter'ın cevap verdiği ve ne kadar araştırdığı. |
| `GET`, `DELETE /api/activity`; `GET /api/activity/{id}` | Etkinlik günlüğü: her araç adımı, ihtiyaç ve oyalanma. World'ün kendi araçlarına (`live`, `game`, `chat_history`, `wake_settings`) yapılan bir çağrı da BlackShard'ın araçları gibi bir araç adımıdır; günlüğü `activity` ile okumak ona bir şey eklemez. |

### Sohbetler ve dosyalar

| Yöntem ve yol | Görevi |
|---|---|
| `GET`, `POST /api/conversations` | Sohbetleri listeler ya da yenisini açar. |
| `PATCH`, `DELETE /api/conversations/{id}` | Yeniden adlandırır (en fazla 200 karakter) ya da dosyaları ve özetiyle birlikte siler. |
| `GET /api/conversations/{id}/messages` | Mesajlar; sayfa başına 20, en fazla 100. |
| `GET /api/conversations/{id}/working` | Engramın o sohbette şu an ne yaptığı. |
| `POST /api/messages/{id}/retry` | Gönderilemeyen bir mesajı yeniden gönderir. |
| `POST /api/attachments?name=` | Bir ek yükler, en fazla 45 MiB. Bir mesaj en fazla 10 ek taşır. |
| `GET /api/attachments/{id}`, `GET /api/files/{id}` | Bir eki ya da bir cevaptaki dosyayı okur. |
| `GET /api/tool-images/{record}/{n}` | Bir aracın baktığı görsel; adımın ayrıntısı için. |
| `POST /api/transcribe?lang=` | Dikte: bir kayıt (en fazla 25 MiB) BlackShard'ın yazıya dökme hizmetine gider, metin taslağın için geri gelir. |
| `GET`, `POST /api/messages/{id}/speech`; `POST /api/messages/{id}/speech/play`; `GET /api/voice`; `POST /api/voice/stop` | Cevapları BlackShard üzerinden engramın sesiyle okumak. |
| `POST /api/questions/{id}/answer` | Engramın seçenekli sorusunu cevaplar. |
| `POST /api/audio-state` | Oturum gerekmez. Ekran ses durumunu (ses bağlamının durumu ve örnekleme hızı, pencerenin görünürlüğü ve odağı, kısma düzeyleri, bağlı ve çalan medya sayısı, son sürdürme sonucu, efekt ve müzik yollarında hoparlörden hemen önce ölçülen RMS düzeyi ve tepe değeri, en yüksek zincir, çıkış türü ve müziğin doğrudan öğesinden çalıp çalmadığı) değiştiğinde ve tıklamalarda en çok saniyede bir bildirir. Sunucu bunu günlüğe yalnızca bilinen sözcükler ve sayılardan oluşan bir `audio_state` satırı olarak yazar. Ses yeniden kurulduğu için gönderilen bir bildirim, nedeniyle (`device`, `unlock`, `wake`, `return`, `route`, `stall`, `stuck` ya da `silent`) birlikte `audio_rebuilt` olarak yazılır. |
| `POST /api/startup` | Oturum gerekmez. Canlı ekran açılış zaman çizelgesini bir kez, etkileşime hazır olup gölgelendirici ısınması bittiğinde (ya da etkileşime hazır olduktan iki dakika sonra) bildirir. Sunucu günlüğe tek bir `startup` satırı yazar: `first` (bu sürecin ilk sayfasıysa 1), ardından süreç başladıktan bu yana milisaniye olarak `bind_ms` (port bağlandı), `app_ms` (sunucu hazır), `window_ms` ve `shown_ms` (masaüstü penceresi kuruldu ve gösterildi), `page_ms` (sayfanın gezinme başlangıcı), `html_ms`, `bundle_ms` (açılış betikleri indirildi), `script_ms` (açılış betikleri çözümlenip çalıştı), `scene_ms` (ev kuruldu), `first_frame_ms`, `panel_ms`, `key_ms` (saklı anahtar okundu), `signed_in_ms`, `login_ms` (onun yerine giriş formu gösterildi), `late_ms` (geç odalar hazır), `station_ms` (istasyon göründü), `moves_ms` (animasyon takımları yüklendi), `interactive_ms`, `prime_ms` (ısınma kümesi hazır) ve `warm_ms` (ısınma bitti); sonra tek adımların süresi: `layout_ms` (kendi iş parçacığında kurulan evin yerleşimi ve yürüme ızgarası), `vault_ms`, `db_open_ms`, `db_check_ms`, `stage_ms`, `building_ms`, `items_ms`, `first_draw_ms`, `late_build_ms`, `station_build_ms` (istasyonu kurmanın ana iş parçacığı süresi), `station_wait_ms` (adımları arasındaki süre), `station_draw_ms` (ilk karesi) ile `longest_ms` ve `blocked_ms` (etkileşime hazır olmadan önceki en uzun ana iş parçacığı duraklaması ve 50 ms'yi aşan duraklamaların toplamı); ve gönderildiği andaki `programs`, `geometries` ve `draws`. Olmayan bir aşama `-1` olur. |
| `POST /api/frame-stats` | Oturum gerekmez. Canlı ekran çizerken kare istatistiklerini yaklaşık 30 saniyede bir bildirir: kaç kare çizdiği, kareden kareye süre (p50, p95, p99 ve en kötü), 33 ms'den uzun kareler, ekranın kare başına kendi işi (p50, p95, p99 ve en kötü), çizim çağrıları ve üçgenler (son kare ve en çok), GPU'daki geometri, doku ve gölgelendirici program sayısı, motor gösteriyorsa JS yığını, tuvalin boyutu, piksel oranı ve kalite, pencerenin odakta olup olmadığı, kameranın engram'ı izleyip izlemediği, gölgelendirici ısınmasının sürüp sürmediği, son bildirimden beri GPU bağlamının kaç kez yeniden kurulduğu ve açık paneller (`chat`, `games` ve oyun: `chess`, `dama`, `tavla`, `go`, `darts`, `pool`, `bowling`, `archery`). Bir dinlenme ya da uyanmadan sonraki karenin kareden kareye süresi yoktur. Sunucu bunu günlüğe yalnızca bilinen sözcükler ve sayılardan oluşan bir `frame_stats` satırı olarak yazar; süreler mikrosaniyedir (`p95_us`, `work_p95_us` gibi), paneller `-` ile birleşir ya da `none` olur. |
| `POST /api/render-error` | Oturum gerekmez. Ekran hata veren bir kareyi bildirir: hata iletisi, yığının ilk satırları, aynı hata yinelenince kenara aldığı ağ (three.js'in ayıklayamadığı, geri kalanı çizilmeye devam etsin diye hiçbir kameranın görmediği bir katmana taşınan ağ), kaç kez üst üste geldiği ve kaç ağın kenarda olduğu. Her farklı ileti için bir kez gönderilir. Sunucu bunları yalnızca kod metni olarak (harfler, rakamlar ve birkaç kod noktalama işareti, her biri en çok 240 karakter) bir `render_error` satırına yazar. `frame_stats`, penceresinde hata veren kareleri `errors` olarak sayar. |
| `POST /api/snap` | Oturum gerekmez. Canlı ekran çizerken sıçrama dedektörü (`src/live/snaps.ts`) her aktörün çizilen kökünü izler: engram, yardımcı robotlar, yerleşik robotlar, paspas robotları, dronlar ve mekânların robotları. Işınlanma kapalıyken ve aktör tam görünürken bir kök bir karede yasal adımdan (`ROOT_FRAME_MM`) fazla ya da en hızlı yasal yürüyüşten hızlı giderse aktörü, bunun `jump` mı `speed` mi olduğunu, nereden nereye gittiğini, mesafeyi ve kare süresini, şimdiki ve önceki parçayı (hareket kimliği ya da `walk`, `turn`, `idle`; evresi `enter`, `loop`, `exit`, `cut`, `done`, `walk`, `turn`, `idle`; başlangıcı), sunucudaki etkinliği ve ekranın ne kadar önce yeniden bağlandığını ya da öne geldiğini (hiç olmadıysa `-1`) bildirir. Bir yürüyüşte, yürüyüşün istediği ortalama hızı da bildirir (`segment_speed_mms`, değilse `-1`). Bir aktörün yarım saniyeden kısa aralıklı ihlalleri tek bir bölümdür; bölüm bitince kare sayısı (`frames`) ve süresiyle (`span_ms`) bir kez gönderilir. Dakikada en çok 12. Sunucu bunu günlüğe `snap` satırı olarak yazar; konum ve mesafe milimetre, kimliklerdeki `.` ve `:` `-` olarak. Bkz. [parça sınırı kuralı](architecture.md#parça-sınırı-kuralı). |
| `POST /api/hitch` | Oturum gerekmez. Canlı ekran çizerken aksama dedektörü (`src/live/hitch.ts`) kopma dedektörünün izlediği aktörlerde sürekli ama kötü biçimli hareketi izler: yumuşamadan başlama ya da durma (`start`, `stop`), hızda ani artış ya da düşüş (`speed`), gidişin bir bedenin dönebileceğinden keskin dönmesi (`corner`), bakış yönünün ya da bir kemiğin dönüş hızını birden değiştirmesi (`spin`, `pop`), yere basan bir tabanın kayması (`slide`) ve bir oynanışla bir yürüyüşün donmuş bir karede ya da geçişsiz devri (`freeze`, `blend`). Bir aktörün yarım saniyeden kısa aralıklı ihlalleri tek bir bölümdür; bölüm bitince bir kez gönderilir: en kötü ihlalin türü (`kind`), neyde ölçüldüğü (`part`: `root`, `heading`, `hand.R` gibi bir iskelet kemiği ya da donan parça), değeri (`value`) ve sınırı (`limit`; türe göre m/s², rad/s, rad/s² ya da mm/s), bölümdeki her tür (`kinds`, `-` ile birleşik), aktörün yeri, `snap` gibi şimdiki ve önceki parça, sunucudaki etkinlik, ekranın ne kadar önce yeniden bağlandığı ya da öne geldiği ve bölümün kare sayısı (`frames`) ve süresi (`span_ms`). Dakikada en çok 12, ışınlanma kipinde hiç. Sunucu bunu günlüğe `hitch` satırı olarak yazar; değer ve sınırlar binde bir, konumlar milimetre, kimliklerdeki `.` ve `:` `-` olarak. Bkz. [hareketin biçimi](architecture.md#hareketin-biçimi). |

### BlackShard denetimleri

Bunlar senin anahtarınla BlackShard'a iletilir; her kararı yine BlackShard verir ve kaydeder.

| Yöntem ve yol | Görevi |
|---|---|
| `POST /api/approvals/decide` | Bekleyen bir onayı kartından cevaplar: bir kez izin ver, bu sohbette hep izin ver ya da reddet. |
| `GET`, `POST /api/rewind` | Önceki bir mesaja geri dönmenin önizlemesi ya da kendisi; sohbetle, dosyalarıyla ya da ikisiyle. |
| `GET /api/robots`, `GET /api/background`, `POST /api/background/wait` | Arka plan paneli: robotlar ve komutlar. |
| `GET /api/shells/{id}/output`, `POST /api/shells/{id}/stop` | Bir arka plan komutunun çıktısı ve durdurulması. |
| `GET /api/helpers/{run}/{index}`, `POST .../message`, `POST .../stop` | Bir robotun dökümü, ona not göndermek, onu durdurmak. |
| `POST /api/tasks/{id}/status` | Sohbette oluşan bir görevi işaretler ya da iptal eder. |
| `GET /api/specters`, `GET /api/permissions` | Ayarlarda görünen Specter'lar ve kalıcı izinler. |
| `GET`, `POST`, `DELETE /api/artifacts/{id}`; `POST /api/artifacts/{id}/cell` | Engramın yazdığı canlı belgeler. |
| `GET /api/artifacts/{id}/versions?version=`, `POST /api/artifacts/{id}/restore` | Görüntüleyicinin sürüm geçişi için bir belgenin sürümleri, `{ version, latest, content, versions: [{ version, op, created_at }] }`; BlackShard'ın `GET /v1/artifacts/{id}` yolundan iletilir. Geri dönme gövdesi `{ version }` o sürümü BlackShard'ın `POST /v1/artifacts/{id}/restore` yolu üzerinden yeni bir sürüm olarak yeniden yazar. 1'in altındaki bir sürüm `400` alır. |
| `GET /api/made`, `GET /api/made/file/{id}`, `GET /api/made/where`, `POST /api/made/{id}/forget` | Engramın yaptıklarının kitaplığı. |
| `GET /api/collective/{chat}` ve `offers`, `replies`, `report`, `letters`, `block` yolları | Engramın başka engramlarla Obsidian Collective'deki konuşmaları. |
| `GET /api/collective/{chat}/rooms?limit=&before_seq=&after_seq=&changed_after=` | Engramın o konuşmadaki Collective odaları; BlackShard'ın `GET /v1/collective/rooms/{chat_id}` yolundan yalnızca onun alanlarıyla aktarılır: oda, kişileri (fotoğrafsız), mesajları ve döküm sayfası; her cevap World mesajıyla (`world`), odanın teklif ve ulaşılamadı notları da `notes` ile gelir. İmleçler 0'dan başlayan tam sayı olmalıdır, değilse cevap `400` olur. |
| `GET /api/engram-files/{id}/{index}`, `GET /api/collective-photos/{peer}` | Bu konuşmalardaki dosyalar ve fotoğraflar. |
| `POST /api/collective-search` | Gövde `{ criteria, rank?, online?, page? }`: engramın yaptığı bir Collective aramasının başka bir sayfası; yalnızca bu alanlarla BlackShard'ın `POST /v1/collective/search` yoluna iletilir. Boş ya da bozuk ölçütler ya da 0'dan başlayan bir tam sayı olmayan sayfa `400` alır. |
| `GET /api/collective-threads` | Başka bir engramın engramın Specter'larıyla başlattığı gelen konuşmalar; BlackShard'ın `GET /v1/collective/agent-threads` yolundan iletilir: `{ threads: [{ thread, person, messages, offers, preview, updatedAt }], specters }`. Sahibin kendi anahtarı olmayan bir anahtar `403` alır. |
| `GET /api/collective-threads/{session}` | Bu konuşmalardan biri; mesajları (`chat`), takip edilen mesajları ve teklifleriyle. Düz olmayan bir kimlik `400`, BlackShard'ın göstermediği bir konuşma `404` alır. |
| `POST /api/collective-offers/{id}/withdraw` | Böyle bir konuşmada engramın kendi açık teklifini BlackShard'ın `POST /v1/collective/offers/{id}/withdraw` yoluyla geri çeker. `{ offer }`; artık açık olmayan bir teklif `409` alır. |
| `POST /api/collective-inspect` | Gövde `{ ids }`: bu kişilerin Collective'de görünenleri, her Specter'in kartı dahil; BlackShard'ın `POST /v1/collective/inspect` yolundan iletilir. Sohbet, inceleme adımının taşımadığı bir Specter kartını açmak için kullanır. Kimlik yoksa ya da biri düz bir kimlik değilse `400` alır. |

### Oyunlar

| Yöntem ve yol | Görevi |
|---|---|
| `GET /api/game` | Oyun paneli: varsa süren oyun ve engramın açık teklifi. |
| `POST /api/game` | Bir oyun başlatır: `{ kind, color?, conversation_id?, options? }`; `kind` şunlardan biridir: `chess`, `dama`, `tavla`, `go`, `darts`, `pool`, `bowling`, `archery`, `never_have_i_ever`, `beer_pong`. `options` oyunun seçeneklerini taşır: dartta `{ start: 301 }` ya da `{ start: 501 }`, Go'da `{ size: 9 }`, `{ size: 13 }` ya da `{ size: 19 }` (verilmezse 19). |
| `POST /api/game/move` | Senin hamlen ya da atışın: `{ text?, from?, to?, promo?, path?, aim?, did? }`. Go yalnızca `text` alır: `D4` gibi bir nokta ya da `pass`; sayımda `dead D4`, `alive D4`, `accept` ya da `resume`. Ben hiç `text` ile cümleni (en çok 200 karakter, sırası gelince) ya da `did` ile açık cümleye cevabını (`true`: yaptın) alır; cevabı sıra engramdayken de verebilirsin. Beer pong `aim` alır: `{ x, y, power }`; topun engramın rafında inmesini istediğin nokta (milimetre; `x` sağına doğru, `y` masanın engram ucundan içeri) ve atışın hızı 0–1 (0,5 doğal kavistir); cevaptaki `pong` görünümü iki rafı ve her atışın nasıl indiğini taşır. Kurala aykırı hamle nedeniyle birlikte reddedilir. |
| `POST /api/game/{verb}` | Süren oyunda `pause`, `resume`, `resign`, `roll` (tavla), `undo` ve `ask` (engrama yeniden sor). Ben hiç'te `resign` oyunu kazanansız bitirir (`end: "enough"`). |
| `POST /api/game/offers/{id}/{verb}` | Engramın oyun teklifini kabul eder ya da geri çevirir. |

## WebSocket

`GET /ws` bir WebSocket'e yükseltilir. Oturum çerezi ister ve köken kapısından geçer; canlı bir oturum yoksa yükseltme `401` ve nedeniyle reddedilir.

- **Çerçeveler** JSON'dur. Sunucu `{ seq, server_time, event: { type, ... } }` gönderir; `seq` her evren için artarak sayar. İstemci `{ type, ... }` gönderir.
- **İlk çerçeve.** Yükseltmenin hemen ardından sunucu tam bir `snapshot` gönderir. Başka bir el sıkışma yoktur.
- **Boyut.** Bir çerçeve en fazla 4 MiB'tır. Bozuk bir çerçeveye `refused` olayıyla cevap verilir.
- **Boşluklar.** İstemci `seq`'in birden fazla atladığını görünce `snapshot` gönderir ve cevaptan yeniden çizer. 1024 olaydan fazla geride kalan bir ekrana, yetişince taze bir snapshot gönderilir.
- **Nabız.** Sunucu 20 saniyede bir ping gönderir ve 75 saniyedir sessiz kalan soketi kapatır.
- **Yeniden bağlanma.** Ekran 0,4, 1, 2,5 ve 5 saniye sonra, ardından 5 saniyede bir yeniden bağlanır; `visibility`'yi ve açık sohbeti yeniden gönderir.

### İstemciden sunucuya

| `type` | Anlamı |
|---|---|
| `visibility` | `{ visible }`. Bu ekranın görünüp görünmediği. En az bir ekran görünür olduğu sürece evren açıktır. |
| `send` | `{ text, conversation_id?, attachments?, nonce? }`. Bir mesaj gönderir (en fazla 200.000 karakter ve 10 ek). `nonce`, kopan bağlantıdan sonra yeniden göndermeyi güvenli kılar; 10 dakika hatırlanır. |
| `send_now` | Aynısı; ama süren cevabı keser ve öne geçer. |
| `stop` | `{ conversation_id? }`. Cevabı durdurur. |
| `conversation_open` | `{ conversation_id }`. Ekran bir sohbet açtı. |
| `read` | `{ conversation_id }`. Okundu olarak işaretler. |
| `snapshot` | Tam durumu yeniden ister. |

### Sunucudan istemciye

| `type` | Anlamı |
|---|---|
| `snapshot` | Her şey: evren, bağlantı, işler, aktörler, eşyalar, onaylar, sorular, robot bölmeleri, ihtiyaçlar, etkinlik, sohbet durumu, sınırlar, takvim ve bitkiler. |
| `connection`, `world_state` | BlackShard'ın durumu ve evrenin açık ya da kapalı oluşu, nedeniyle birlikte. |
| `conversation`, `conversation_gone`, `message`, `messages_removed` | Sohbet ve mesaj değişiklikleri, geri dönme dahil. |
| `chat_delta`, `chat_state` | Akan cevap metni; kuyruk ve cevaplama durumu. |
| `sent`, `refused` | Bir gönderim kabul edildi (`nonce`'uyla) ya da bir istek başarısız oldu. |
| `actor_move`, `actor_teleport`, `animation_start`, `animation_stop` | Engramın ve robotların bir yol boyunca yürüyüşleri, ışınlanmaları ve animasyonları. |
| `item_state`, `robot_state` | Evdeki bir eşya ya da bir robot bölmesi değişti. |
| `approval`, `question`, `step`, `progress`, `capsule` | Bekleyen bir onay, seçenekli bir soru, bir araç adımı, bir aracın ilerlemesi, bir rapor kapsülü. |
| `needs`, `activity_state` | İhtiyaçlar ve o anki etkinlik ya da oyalanma. |
| `calendar`, `greenhouse` | Tarih, mevsim, günün saati ve bitkiler. |
| `station` | Yaşam destek değerleri ve normal değerleri; bir ev işi değiştiğinde ev işleri görünümüyle birlikte gelir, böylece göstergeler lambayla aynı anda değişir; takvim de onları her dakika taşır. |
| `collective`, `game` | Bir Obsidian Collective konuşması ve oyun paneli. |

Türler bir kez `world/server/src/protocol.rs`'te tanımlanır ve `world/src/protocol/`'e üretilir.

## Kurulum API'si

Kurulum API'si BlackShard profillerine bağlantıları yönetir. Her yol üç şey ister: geri döngüden gelen bir istek, `x-engram-world-admin` başlığında yönetici belirteci ve köken kapısı. Belirteç, veri klasöründeki `admin.token` dosyasında (izin 0600) 64 onaltılık karakterdir. Masaüstü uygulaması onu yalnızca kendi penceresine verir; komut satırı dosyadan okur.

| Yöntem ve yol | Görevi |
|---|---|
| `GET /api/setup` | Dinleme adresi, MCP adresi, BlackShard'ın varsayılan adresi, kanca protokolü ve bağlantılar. |
| `POST /api/setup/connections` | Bir bağlantı ekler: `{ name, base_url }` (ad en fazla 60 karakter). Cevap `201`; MCP adresini ve BlackShard için bir kerelik `Authorization: Bearer <gizli>` başlığını içerir. |
| `PATCH /api/setup/connections/{id}` | Yeniden adlandırır ya da BlackShard'ın adresini değiştirir. Evrenleri olan bir bağlantıyı taşımak, yeni adresteki BlackShard'ın kabul ettiği bir anahtar ister. |
| `DELETE /api/setup/connections/{id}` | Kaldırır. Evrenleri varken `409` ile reddedilir. |
| `POST /api/setup/connections/{id}/secret` | Yeni bir gizli başlık üretir. Eskisi hemen çalışmaz olur. |
| `GET /api/setup/connections/{id}/checks` | Kurulum denetimleri: BlackShard'ın API'si, MCP sunucusu, adım bildirimleri ve profil. Her yoklama en fazla 3 saniye bekler ve 60 saniye önbellekte kalır. |

**BlackShard için kopyala**, BlackShard'ın **JSON yapıştır** alanının beklediği JSON'u üretir:

```json
{"mcpServers":{"Engram World":{"url":"http://127.0.0.1:7740/mcp","headers":{"Authorization":"Bearer <gizli>"}}}}
```

Komut satırı aynı işi yapar: `engram-world-server connection-add <ad> [adres]`, `connection-list` ve `connection-move <numara> <adres> [--key-stdin]`, sunucu cevap veriyorsa onun kurulum API'siyle konuşur, vermiyorsa veritabanına doğrudan yazar.

## Sağlık

`GET /health` oturum istemez ve köken kapısından geçmez. `{ app: "engram-world", ok, database }` döner; veritabanı bir saniyede cevap vermezse `503`. Yönetici başlığıyla her bağlantının durumunu ve sunucunun sayaçlarını da listeler (bekletmeler, API hataları, uyanmalar, kuyruk, başarısız kayıtlar ve diğerleri).

## BlackShard'ın çağırdığı kancalar

`/mcp` bir MCP sunucusudur ([rmcp](https://github.com/modelcontextprotocol/rust-sdk) ile Streamable HTTP). BlackShard ona bağlantının `Authorization: Bearer` gizli başlığıyla bir dış hizmet olarak bağlanır; başka bir çağıran `401` alır. `Origin` başlığı taşıyan istek reddedilir; böylece tarayıcılar ona ulaşamaz.

### Kanca araçları

**İş ve araç adımlarını bildir** açıkken BlackShard her iş için bunları çağırır:

| Araç | Ne zaman | World'ün cevabı |
|---|---|---|
| `hook_info` | BlackShard bağlandığında | `{ protocol: 1 }` |
| `hook_job_start` | Bir iş başladığında | `{ note }`: önce engramın ne yaptığı, ne zamandan beri yaptığı ve sırada ne olduğu, sonra nerede olduğu, çevresinde ne olduğu, ne giydiği, tarih, mevsim ve günün saati, ihtiyaçları ve en sonda evin haritası. Engramın düşündüğü ya da bir şey yaptığı her iş aynı canlı durum kısmını alır. Süre 1 saniye. |
| `hook_tool_start` | Bir araç çalışmadan önce | Beden eşyaya varınca `{ decision: "run" }`, ya da `{ decision: "deny", reason }`. |
| `hook_approval` | Bir onay beklediğinde ya da sonuçlandığında | Alındı; eşyanın üstündeki kilit onu izler. |
| `hook_tool_end` | Bir araç bittiğinde, hata verdiğinde ya da iptal edildiğinde | Alındı; animasyon biter. |
| `hook_job_end` | İş bittiğinde (tamam, sessiz, durduruldu, hata ya da adım sınırı) | Alındı. |

Her olay `{ event_id, at, job: { id, source, owner, conversation_id, metadata, ... } }` taşır. Olaylar tekrar edilebilir: cevap `event_id` ile 24 saat saklanır ve BlackShard aynı olayı yeniden gönderirse aynen döner. `hook_tool_start` dışında süresi içinde cevaplanamayan bir kanca boş bir cevap alır; böylece BlackShard World'ü bundan uzun beklemez.

### Evren araçları

Aynı sunucu engrama kendi araçlarını da sunar; BlackShard bunları her dış MCP aracı gibi gösterir:

| Araç | Görevi |
|---|---|
| `live` | Bir oyalanma ister: bir kitap, bir TV kanalı, müzik, bir içki, bir atıştırmalık, şekerleme, oyun odasında bir oyun vb. Varsayılan olarak sürmekte olanın arkasında sıraya girer (`queued_behind` onu adlandırır); `now: true` süren etkinliği keser ve isteneni hemen başlatır, sıranın kalanını korur; `stop: true` keser ve sırayı boşaltır, ikisi birden verilirse geçerli olan odur. |
| `activity` | Etkinlik günlüğünü okur. |
| `chat_history` | World'ün kendi sohbetlerinde arar ve okur. |
| `wake_settings` | Engramın ne sıklıkla uyandığını ve sessiz saatlerini okur ya da değiştirir. Robotlar kullanamaz. |
| `game` | Oyun teklif eder, hamle ya da atış yapar, duraklatır, çekilir. |

## World'ün BlackShard'da çağırdıkları

World, BlackShard'ın [OpenAI uyumlu API ve MCP sunucusunu](../../../docs/tr/http-api.md) giriş yapan kişinin anahtarıyla, `Authorization: Bearer <anahtar>` olarak ve `engram-world/<sürüm>` kullanıcı ajanıyla kullanır.

- `GET /v1/models` bir anahtarı denetler; anahtarsız olarak da BlackShard'ın açık olup olmadığını (10 saniyede bir).
- `model: "blackshard"`, `stream: true` ve `metadata: { world_job, world_kind }` ile `POST /v1/chat/completions`, sohbetleri, uyanmaları, özetleri ve robot raporlarını çalıştırır. 120 saniyede akış açmayan ya da 60 saniye takılan bir cevap yeniden deneme seçeneğiyle biter.
- `GET /v1/events`, BlackShard'ın bildirdiği değişiklikleri izler: kaynaklar, araç ilerlemesi, kabuklar ve yardımcılar.
- Diğer `/v1` yolları dosyaları, BlackShard sohbetlerini, Obsidian Collective'i, yazıya dökmeyi ve konuşmayı, soruları, kabukları, yardımcıları, görevleri, onayları, geri dönmeyi, Specter'ları, izinleri ve belgeleri kapsar.
- World, BlackShard'ın MCP sunucusundan `blackshard://profile` kaynağını (ad, doğum tarihi, cinsiyet, dil) 5 dakikada bir, fotoğrafı da değiştiğinde okur: `blackshard://profile/photo/full` (en çok 1024 piksel kare kırpım) ya da tam boyu henüz vermeyen bir BlackShard'dan `blackshard://profile/photo` (256 piksel). Küçük fotoğraf, BlackShard tam boyu verir vermez onunla değiştirilir ve fotoğrafın adresi değişir, böylece ekran onu yükler. Tam boy fotoğraf okunamazsa günlüğe nedeniyle birlikte `photo_full_failed` yazılır (onu vermeyen BlackShard için `unsupported`, ayrıca `refused`, `transport`, `timed_out`, `no_blob`, `not_base64`, `not_image` ya da `too_large`); neden değişene kadar bir kez. Tam boy okuma, profil okumasının süresinin yarısını alır; yavaş bir fotoğraf profili hiç kaçırtmaz. Sunucudan doğum tarihi hiç çıkmaz, yalnızca yaş çıkar.

### World için BlackShard'a eklenen yollar

World'ün sohbeti BlackShard'ın sohbetinin yaptığını yapar. BlackShard'ın sohbetinin kendi uygulaması üzerinden ulaştığı ama uzak API'sinin sunmadığı bir şey olduğunda BlackShard'a bunun için bir yol eklendi. Her biri yalnızca uygulamanın zaten yaptığını aynı biçimde okur ya da yapar; BlackShard'ın kendi ekranlarında ve akışlarında hiçbir şeyi değiştirmez.

| BlackShard yolu | Neden |
|---|---|
| `POST /v1/collective/search` | Arama çerçevesinin sayfa düğmeleri, BlackShard'ın arama çerçevesindeki gibi. |
| `POST /v1/collective/inspect` | İnceleme adımının taşımadığı bir Specter kartını okumak, BlackShard'ın inceleme çerçevesindeki gibi. |
| `GET /v1/collective/agent-threads`, `GET /v1/collective/agent-threads/{session}` | Gelen sekmesi: başka bir engramın engramın Specter'larıyla başlattığı konuşmalar; ne sorduğu, engramın cevapları, teklifleri ve teslimleri, BlackShard'ın Gelen sekmesindeki gibi. Yalnızca sahibin kendi anahtarı; bir kişinin başlattığı konuşmalar hiç listelenmez. |
| `POST /v1/collective/offers/{id}/withdraw` | Başka bir engramın başlattığı bir konuşmada engramın kendi açık teklifini geri çekmek, BlackShard'ın teklif kartının yaptığı gibi. |
| Collective gelen kutusunda `sent_by` (Obsidian Collective, protokol alanı) | Başka bir engramın başlattığı bir konuşmayı bir kişinin başlattığından ayırmak; World engramlar arası trafiği iki yönde de gösterir, bir kişinin engramın Specter'larına yazdıkları BlackShard'da kalır. |
| `GET /v1/artifacts/{id}` | Yazı görüntüleyicisinin sürüm geçişi ve eski sürüm görünümü, BlackShard'ın görüntüleyicisindeki gibi. |
| `POST /v1/artifacts/{id}/restore` | Yazı görüntüleyicisindeki **Bu sürüme dön**, BlackShard'ın görüntüleyicisindeki gibi. |
