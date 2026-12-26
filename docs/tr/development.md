# Geliştirme

Bu kılavuz BlackShard üzerinde çalışmayı anlatır: kurulum, çalıştırma, tarayıcı önizlemesi, kurallar, denetimler ve sürüm yayınlama. Derleme önkoşullarının kurulumu için README'deki [Building from source](../../README.md#building-from-source) bölümüne bakın.

## İlk çalıştırma

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram
bash scripts/build-voice-engine.sh
bash scripts/build-talk-engine.sh
bash scripts/build-face-engine.sh
bash scripts/build-ffmpeg.sh
bash scripts/build-body-engine.sh
bash scripts/build-dna-engine.sh
npm install
npm run dev
```

`npm run dev`, Vite'ı `http://localhost:1420` adresinde ve Tauri uygulamasını onun üzerinde başlatır. Arayüz değişiklikleri anında yüklenir; Rust değişiklikleri uygulamayı yeniden derleyip başlatır.

| Betik | Ne yapar |
|---|---|
| `npm run dev` | Masaüstü uygulamasını geliştirme kipinde çalıştırır. |
| `npm run web:dev` | Yalnızca arayüzü, örnek verilerle tarayıcıda çalıştırır. |
| `npm run build` | Geçerli platform için kurulum dosyalarını üretir. |
| `npm run typecheck` | Arayüzün tip denetimini yapar. |
| `npm run docs:api` | `docs/api/openapi.yaml` dosyasını tipli istemciden yeniden üretir. |

Yardımcı süreç betikleri sabitlenmiş kaynakları indirir, derler ve sonuçları Git'in yok saydığı `src-tauri/binaries/` ve `src-tauri/resources/face-engine/`, `src-tauri/resources/body-engine/`, `src-tauri/resources/voice-engine/`, `src-tauri/resources/talk-engine/` ve `src-tauri/resources/dna-engine/` klasörlerine koyar. Başka bir Rust hedef üçlüsü için derlemek üzere `FACE_TARGET` değişkenini ayarlayın.

## Tarayıcı önizlemesi

`npm run web:dev`, arayüzü Rust çekirdeği olmadan sunar. Her komutu `src/lib/preview.ts` gerçekçi örnek verilerle cevaplar; bu, yerleşim çalışmalarını ve ekran görüntüsü almayı hızlandırır. Durumu sorgu parametreleri belirler:

| Parametre | Etkisi |
|---|---|
| `user` | Giriş yapmış olarak başlar. |
| `page=<sayfa>` | Bir sayfayı açar: `overview`, `chat`, `questions`, `memories`, `experiences`, `writings`, `gallery`, `voice`, `face`, `account`, `about`. |
| `lang=en` | Giriş yapan kullanıcı için İngilizceyi kullanır. |
| `voice` | Ses klonu hazır olarak başlar. |
| `voicemodel=missing`, `face=missing` | İndirme kartlarını gösterir (indirmeler duraklatılıp sürdürülebilir). |
| `space=low` | Ses indirme kartında düşük disk alanını taklit eder. |
| `search=<durum>` | Hafıza dizini durumları: `installing`, `runtime`, `starting`, `failed`, `photos-installing`, `photos-captioning`, `photos-failed`. |
| `claude=missing`, `claude=logout`, `codex=…`, `grok=…` | Sohbet ayarlarındaki abonelik bağlantısı durumları. |
| `api=none`, `experiences=none` | Boş durumlar. |
| `remote` | Arayüzü telefon uygulamasının gösterdiği gibi, telefonun yerleşim kurallarıyla gösterir. `npm run test:e2e` bununla her telefon ekranını 320–430 px genişlikte Chromium (Android) ve WebKit (iPhone) üzerinde denetler: hiçbir şey yana kaymamalı, ekran iki uçtan da öteye çekildiğinde üst çubuk ve sekme çubuğu yerinden oynamamalı. |

Örnek: `http://localhost:1420/?user=1&lang=en&page=chat`.

Önizleme ve örnek verileri yalnızca geliştirme kipinde bulunur; üretim derlemelerinde bunlardan hiçbiri yoktur.

## Geliştirme tüneliyle telefon

Geliştirme derlemeleri telefonu yerel bir WebSocket üzerinden de dinler ve `cloudflared` kuruluysa ona bir Cloudflare quick tunnel açar; böylece UDP engelli olsa bile telefon bilgisayara her ağdan ulaşabilir. Durumu sistemin geçici klasöründedir (`blackshard-devtunnel-<port>.json` ve `.log`). Eşleştirme kodu tünelin adresini ancak ad çözümlendikten sonra taşır. Uygulama her tüneli 20 saniyede bir denetler: Cloudflare tüneli düşürdüyse (günlükte "Tunnel not found"), adı artık çözümlenmiyorsa ya da `cloudflared` kapandıysa o `cloudflared`'ı durdurur, yeni bir tünel açar ve yeni bir kod gösterir; aynı port için fazladan çalışan `cloudflared` süreçleri ve artık hiçbir profilin kullanmadığı portların tünelleri de durdurulur. Yayın derlemelerinde tünel yoktur.

## Kurallar

- **Kodda yorum yok.** Anlamı adlar, tipler ve küçük işlevler taşır. Belgeler `docs/` klasöründedir.
- **Görünen her metin çevrilir.** Bkz. [Çok dillilik](internationalization.md).
- **Önce ortak arayüz.** Her sayfanın aynı görünüp aynı davranması için `src/components/ui` içindeki temel bileşenleri ve `src/components/layout/page.tsx` sayfa düzenini kullan.
- **Her özellik Genel bakış sayfasına yansır** ve her uzun işlem ilerlemesini gösterir.
- **Küçük dosyalar.** Yaklaşık 500 satırı aşan bileşenleri yanlarındaki tutarlı dosyalara böl.
- **Rust:** `AppResult<T>` döndür, girdileri komut sınırında doğrula, engelleyici işleri asenkron çalışma zamanının dışında yürüt, kullanıcı verisi yüzünden asla panic oluşturma ve gizli bilgileri günlüklerden ve hatalardan uzak tut. `cargo clippy --all-targets` temiz olmalı.
- **Testler hızlı kalır.** Tüm Rust test takımı saniyeler içinde biter ve yalnızca kritik değişmezleri kapsar. Model, OpenSearch ya da ağ gerektiren testler `#[ignore]` ile işaretlenir.
- **Sayılar merkezi kurallarda durur.** Her sınır, bekleme, zaman aşımı, yeniden deneme, sayfa boyu ve üst sınır `src-tauri/src/rules.rs` içindeki `LocalRules` (yalnızca BlackShard) ya da ortak `RULES` alanıdır; arayüz onları `src/lib/rules.generated.ts` üzerinden okur. Gruplar: motor çağrıları ve sınırları (`engine_*`, `claude_tool_timeout_ms`, `codex_tool_timeout_seconds`, `grok_tool_timeout_seconds`, `title_seconds`), API modeli yolu (`api_*`, `gateway_*`, `context_*_tokens`), araç sunucuları ve kancalar (`remote_*`, `tool_*`, `hook_*`), araçlar (`web_*`, `document_*`, `page_*`, `shell_*`, `screen_*`, `proxy_*`, `room_*`, `job_*`, `image_edge_px`), yardımcılar, tetikleyiciler ve uyanışlar (`helper*`, `trigger_*`, `proactive_*`, `busy_*`, `summary_*`) ve sunum yüzeyi (`serve_*`, `feed_*`, `mcp_*`). `engine_code_takes_its_numbers_from_the_rules` ve `collective_code_takes_its_numbers_from_the_rules` testleri `chat/`, `tools/`, `agent/`, `serve/` ya da Collective kodunda yazılan yeni bir sayıda başarısız olur; satır içinde yalnızca protokol, biçim ve birim sabitleri kalır, her biri nedeniyle listelenir.

## Denetimler

```bash
npm run typecheck
npx vite build
cd src-tauri
cargo clippy --all-targets
cargo test --lib
```

Uzun uçtan uca testler istendiğinde çalıştırılır; örneğin:

```bash
cargo test --lib -- --ignored search::lifecycle_tests
```

## Test verisi

`npm run dev`, uygulamayı ayrı bir kimlikle (`com.blackshard.desktop.dev`, bkz. `src-tauri/tauri.dev.conf.json`) çalıştırır. Böylece geliştirme sürümünün kendine ait bir veri klasörü olur ve kurulu bir BlackShard'a asla dokunmaz. Yayımlanan sürümler her zaman boş başlar.

Kurgusal [test personasını](../../examples/personas/001) (1.968 sorunun tamamına cevap ve 1.000 anı) geliştirme veri klasörüne yüklemek için:

```bash
cd src-tauri
cargo test --lib persona_seed -- --ignored
BS_DATA_DIR=/tmp/bs cargo test --lib persona_seed -- --ignored   # başka bir klasöre
```

Seed, hiçbir şey yazmadan önce her cevabı soru setiyle karşılaştırır; yeniden çalıştırıldığında yalnızca eksik cevapları ve anıları ekler, geri kalan her şeyi korur (baştan başlamak için kullanıcıyı uygulamadan sil). macOS ve Linux'ta geliştirme klasöründe henüz model yoksa, kurulu kopyanın modelleri yazma anında kopyalanan bir klonla aktarılır; böylece hiçbir şey iki kez indirilmez ve dosya sistemi destekliyorsa ek disk alanı kullanılmaz.

Personanın hayatındaki kişiler ve onların onun hakkında anlattığı anekdotlar (`examples/personas/001/people.json`), persona oluştuktan sonra ikinci bir seed ile yüklenir. O da yalnızca eksik olanı ekler. Çalışan uygulama yazmayı fark eder ve verilerini kendiliğinden yeniden yükler.

```bash
cargo test --lib seed_persona_001_people -- --ignored
```

## API belgeleri

IPC şartnamesi üretilir, asla elle düzenlenmez. Bir komut ekledikten ya da değiştirdikten sonra `npm run docs:api` çalıştırın ve güncellenen `docs/api/openapi.yaml` dosyasını işleyin. Bkz. [IPC API](ipc-api.md#yeni-bir-komut-eklemek).

## Sürekli entegrasyon ve sürümler

- **CI** (`.github/workflows/ci.yml`) her push ve pull request için arayüzün tip denetimini yapar ve onu derler; clippy ve testleri macOS, Linux ve Windows'ta çalıştırır.
- **Sürümler** (`.github/workflows/release.yml`) bir `v*` etiketi gönderildiğinde çalışır. Yardımcı süreçleri ve macOS (Apple Silicon), Linux (x64) ve Windows (x64) kurulum dosyalarını derler ve taslak bir sürüme ekler.
- **Güncelleme paketleri.** `TAURI_SIGNING_PRIVATE_KEY` ve `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` gizli değişkenleri varken sürüm güncelleme paketlerini de derleyip imzalar ve `latest.json` yayımlar; etiketli derleme bunlar olmadan durur. Derlemeler deponun `releases/latest/download/latest.json` adresini `BLACKSHARD_DEFAULT_UPDATE_URL` olarak taşır. Bkz. [Güncellemeler](updates.md#sürümler).
- **İmzalama.** Şu depo gizli değişkenleri tanımlandığında macOS imzalama ve onaylama (notarization) kendiliğinden açılır: `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (uygulamaya özel şifre) ve `APPLE_TEAM_ID`. Bunlar olmadan derlemeler imzasızdır.

## Sürümleme

Sürüm numarası tek bir yerde durur: `package.json` dosyasındaki `version` alanı. Diğer her şey onu buradan alır:

| Kullanan | Sürümü nasıl okur |
|---|---|
| Kurulum dosyaları ve uygulama paketi | `tauri.conf.json` içindeki `version` alanı `../package.json` dosyasını gösterir. |
| Rust çekirdeği | `build.rs`, `package.json` dosyasını okur ve sürümü `crate::VERSION` olarak sunar (engram manifestleri, MCP sunucuları, indirmelerin kullanıcı aracısı). |
| Arayüz | `src/lib/version.ts`, `package.json` dosyasını içe aktarır ve `APP_VERSION` sabitini dışa verir; sürümü gösteren her ekran onu kullanır. |
| OpenAPI şartnamesi | `scripts/generate-openapi.mjs` sürümü `info.version` alanına kopyalar. |
| Telefon uygulaması ([BlackShard Mobile](mobile.md)) | `vite.config.ts`, `package.json` dosyasını okuyup sürümü `__APP_VERSION__` olarak verir. Telefon bağlanınca bunu bilgisayara gönderir ve bilgisayarın `crate::VERSION` değeriyle karşılaştırır; service worker da önbelleğine bu sürümün ve commit'in (`__BUILD_ID__`) adını verir. |

BlackShard [Anlamsal Sürümleme](https://semver.org/lang/tr/) kurallarını izler. Ana sürüm `0` olduğu sürece Hakkında sekmesi derlemeyi erken sürüm olarak gösterir.

## Sürüm yayınlamak

1. Yeni sürümü ayarla (örneğin `npm version 0.2.0 --no-git-tag-version`) ve `npm run docs:api` çalıştır.
2. [`CHANGELOG.md`](../../CHANGELOG.md) dosyasında **Unreleased** altındaki maddeleri yeni sürümün bölümüne taşı.
3. Değişiklikleri işle (commit), ardından eşleşen bir etiket gönder: `git tag v0.2.0 && git push origin v0.2.0`. Etiket ile `package.json` uyuşmazsa iş akışı durur.
4. İş akışının bitmesini bekle, GitHub'daki taslak sürümü gözden geçir ve yayınla. Kurulu kopyalar yeni sürümü yayımlandığı anda görür, çünkü `latest/download/latest.json` en son yayımlanan sürümü izler.
