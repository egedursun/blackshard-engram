# Geliştirme

Türkçe · [English](../en/development.md)

Bu rehber Engram World üzerinde çalışmayı anlatır: kurulum, BlackShard'ın yanında çalıştırma, denetimler ve testler, kurallar ve katkıda bulunanların kullandığı iç belgeler. Sürüm yayınlamanın kendi sayfası var: [Güncellemeler ve sürümler](updates.md).

## Ön koşullar

Tüm platformlar: [Node.js](https://nodejs.org) 22 (CI'ın kullandığı), [Rust](https://rustup.rs) stable ve Git. Bağlanacak bir BlackShard: bir sürüm ya da depo kökünde `npm run dev`.

<details>
<summary><b>macOS</b></summary>

```bash
xcode-select --install
```
</details>

<details>
<summary><b>Windows</b></summary>

"Desktop development with C++" iş yüküyle Visual Studio Build Tools. WebView2, Windows 11 ve güncel Windows 10 ile gelir.
</details>

<details>
<summary><b>Linux (Debian ya da Ubuntu)</b></summary>

```bash
sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev \
  libayatana-appindicator3-dev libdbus-1-dev pkg-config
```
</details>

## İlk çalıştırma

```bash
git clone https://github.com/egedursun/blackshard-engram.git
cd blackshard-engram/world
npm ci
npm run desktop:dev
```

`npm run desktop:dev`, Vite'ı `http://127.0.0.1:5400` üzerinde ve masaüstü uygulamasını onun üstünde başlatır. Gömülü sunucusu 7741 portunu dinler ve verisini ayrı bir klasörde, `engram-world-dev`'de tutar; böylece bir geliştirme derlemesi kurulu bir World'ün verisine hiç dokunmaz. Geliştirme kimliği `com.blackshard.world.dev`'dir.

| Betik (`world/` içinde) | Ne yapar |
|---|---|
| `npm run desktop:dev` | Masaüstü uygulaması geliştirme kipinde (Vite 5400'de, sunucu 7741'de, veri `engram-world-dev`'de). |
| `npm run dev` | Yalnızca ekran, 5390 portunda. `/api` ve `/ws`'yi yalnızca `ENGRAM_WORLD_SERVER` verilmişse bir sunucuya gönderir, örneğin `ENGRAM_WORLD_SERVER=http://127.0.0.1:7741 npm run dev`. Verilmezse ekran çevrimdışı açılır ve çalışan bir evrene kendiliğinden bağlanmaz. |
| `npm run desktop:build` | Kendini hiç güncellemeyen, imzasız bir yerel derleme (macOS'ta `Engram World.app`). |
| `npm run desktop:release` | İmzalı paketler ve güncelleyici anahtarıyla güncelleme paketleri. Sürüm iş akışı bunu kullanır; sürüm numaraları uyuşmazsa derlemeyi reddeder. |
| `npm run desktop:licences` | `desktop/THIRD_PARTY_NOTICES.md`'yi kilit dosyalarından ve müzik kataloğundan yeniden üretir. |
| `npm run typecheck` | Ekranın türlerini denetler. |
| `npm test` | Ekranın birim testleri (Vitest). |
| `npm run check` | Tür denetimi, birim testleri ve ekranın üretim derlemesi. |
| `npm run e2e` | Gerçek bir sunucuya ve sahte bir BlackShard'a karşı başsız Chromium'da uçtan uca testler. |
| `npm run trace` | Şartname izlenebilirlik tablosunu denetler (bkz. [Katkıda bulunanlar için](#katkıda-bulunanlar-için)). |

Evren sunucusu masaüstü uygulaması olmadan, tek başına da çalışabilir. Ona kendi veri klasörünü ver: `ENGRAM_WORLD_DATA` olmadan kurulu bir World'le aynı `engram-world` klasörünü kullanır.

```bash
cd world/server
export ENGRAM_WORLD_DATA="$HOME/engram-world-scratch"
cargo run -- --port 7745
cargo run -- connection-add "Ev profili" --port 7745
```

`serve` (varsayılan) dinlediği adresi yazar. `connection-add` yeni bağlantıyı, MCP adresini ve gizli başlığını yazar; `connection-list` bağlantıları listeler, `connection-move <numara> <adres>` birini başka bir BlackShard'a yönlendirir (anahtar `--key-stdin`'den ya da `ENGRAM_WORLD_API_KEY`'den okunur, asla komut satırından değil). Sunucu çalışırken bu komutlar onun kurulum API'sinden geçer.

### Bir geliştirme World'ünü BlackShard'a bağlamak

[Hızlı başlangıç](../../README.md#quick-start)'taki üç aşamayı geliştirme sunucusunun adresiyle izle: BlackShard'da **BlackShard için kopyala** ile servisi ekle, **İş ve araç adımlarını bildir**'i aç, sonra World'e bir BlackShard anahtarıyla gir.

### Portlar ve klasörler

| | Sürüm | `npm run desktop:dev` |
|---|---|---|
| Evren sunucusu | 7740 | 7741 |
| Ekran | sunucu sunar | Vite, 5400 |
| Veri klasörü | `engram-world` | `engram-world-dev` |
| Uygulama kimliği | `com.blackshard.world` | `com.blackshard.world.dev` |

`npm run dev` 5390'ı kullanır. `ENGRAM_WORLD_PORT` (1024 ya da üstü) ve `ENGRAM_WORLD_DATA` masaüstü uygulamasının portunu ve veri klasörünü değiştirir.

## Denetimler

`world/` içinden:

```bash
npx tsc -b
npx vitest run
npx vite build
(cd server && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked)
(cd desktop && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked)
```

Linux'ta masaüstü testlerini bir D-Bus oturumunda çalıştır: `dbus-run-session -- cargo test --locked`.

Tam `npx vitest run`, çoğu animasyon ve çakışma taramaları olmak üzere tek işçiyle yaklaşık 30 saatlik test dosyasıdır; bu yüzden [World CI](../../../.github/workflows/world-ci.yml) onu her işletim sisteminde 16 parçada çalıştırır (`npx vitest run --shard=<i>/16`; yerelde bir parçayı aynı biçimde çalıştır). Uzun taramalar dilim dosyalarına bölünmüştür: `tests/anim/<ad>.<i>.test.ts`, `tests/anim/<ad>.ts` içindeki her n'inci hareketi aynı testlerden geçirir (`tests/anim/slice.ts`; `tests/anim/slices.test.ts` hiçbir dilimin eksik olmadığını denetler), böylece hiçbir dosya yaklaşık on dakikadan uzun sürmez. CI sunucunun testlerini [cargo-nextest](https://nexte.st) ile üç karma bölümde ve iki uzun benzetimi için bir bölümde daha çalıştırır; `cargo test --locked` aynı testleri çalıştırır.

Sürüm betiklerinin kendi testleri vardır:

```bash
cd desktop
node --test release/changelog.test.mjs release/manifest.test.mjs release/signature.test.mjs \
  release/updater-e2e.test.mjs release/version.test.mjs release/licences.test.mjs
```

### Testler

| Nerede | Ne |
|---|---|
| `world/tests/` | Ekran ve panel için Türkçe ve İngilizce Vitest birim ve arayüz testleri, axe erişilebilirlik denetimleriyle. |
| `world/server/src/**` ve `world/server/src/tests/` | Rust birim ve bütünleşik testleri. `testkit/`, testlerin ve uçtan uca programın kullandığı sahte bir BlackShard tutar (OpenAI uyumlu API, MCP ve kancalar). |
| `world/desktop/tests/` | Masaüstü uygulaması: yapılandırma, anahtar zinciri, dil, bağlantılar, günlükler, bildirimler, güncelleme akışı, tek kopya, sinyaller, kapanış ve pencere. |
| `world/e2e/` | `e2e` özelliğiyle derlenen ve kendi portlarında sahte bir BlackShard ile geçici bir veri klasörü açan `engram-world-e2e` sunucusuna karşı Playwright senaryoları. |
| `world/desktop/release/*.test.mjs` | Değişiklik günlüğü denetimi, güncelleme kaynağı, imzalar, uçtan uca güncelleyici düzeneği, sürüm denetimi ve üçüncü taraf bildirimleri. |

Uçtan uca sunucu boş portlar ve geçici bir veri klasörü seçer; çalışan bir World'e ya da BlackShard'a hiç dokunmaz.

### Render smoke

`e2e/startup.spec.ts` (`npm run e2e -- startup.spec` ile çalışır) açılış kapısıdır: saklı bir anahtarla giren yeni bir açılış, ilk karesini çizmeli, girmeli ve `scripts/startup.mjs` içindeki açılış bütçesi (boş bir makine için) içinde etkileşime hazır olmalı, `startup` satırını günlüğe yazmalı ve sonra kamera kaydırılırken kare çizmeyi sürdürmelidir. `node scripts/startup.mjs [günlük]` `engram-world.log` dosyasındaki (varsayılan olarak gerçek veri klasörününkü) `startup` satırlarını bir aşama tablosu olarak yazar ve bütçeyi aşan her aşamayı işaretler; böylece gerçek bir açılış denetlenebilir. Sıra için [mimari](architecture.md), alanlar için [HTTP API](http-api.md) belgesine bak.

`node scripts/render-smoke.mjs [dist]`, derlenmiş bir ekranın masaüstü uygulamasının web görünümündeki motorla, başsız WebKit'te çizdiğini doğrular. `dist` klasörünü (varsayılanı `world/dist`, `npx vite build` çıktısı) boş bir porttaki statik bir sunucudan, arkasında World sunucusu olmadan sunar. Ev görünümünü ve bütün istasyon görünümünü yükler. Herhangi bir sayfa hatasında, konsol hatasında, WebGL hatasında ya da `render_error` bildiriminde, veya bir görünüm kendi 5 saniyesinde 30 kareden az çizerse (toplam 10 saniyelik çizim) başarısız olur. `render-smoke: ok fps=<ev>/<istasyon>` ya da `render-smoke: FAIL <neden>` yazar, başarısızlıkta sıfırdan farklı bir çıkış koduyla biter, tarayıcısını kapatır ve 90 saniye içinde biter (`SMOKE_BUDGET_MS` bunu değiştirir). Yakalama kilidi altındaki yoğun bir makinede bu sürenin çoğunu, her gölgelendiriciyi derleyen ilk tam kare alır. Paylaşılan bir makinede yakalama kilidi altında çalıştır; böylece aynı anda yalnızca bir tarayıcı çalışır.

## Kurallar

- **Kodda yorum yok.** Anlamı adlar, türler ve küçük fonksiyonlar taşır. Belgeler `world/docs` altında durur.
- **Görünen her metin Türkçe ve İngilizce.** Ekran metinlerini onları kullanan kodun yanında tutar (`src/panel/strings.ts`, `info-copy.ts`, `controls-words.ts` ve diğerleri); sunucununkiler `text.rs`'te, masaüstü uygulamasınınkiler `words.rs`'tedir. Türkçe okura *sen* diye seslenir.
- **Tek kurallar tablosu.** Sınırlar, süreler ve kataloglar kodun içine dağılmaz; `world/server/src/rules.rs` ve `rules/` ile ekranın `rules.ts` dosyalarında durur.
- **Durum sunucunundur.** Ekran engramın ne yapacağına asla karar vermez; sunucunun gönderdiğini çizer.
- **Kablo türleri üretilir.** `protocol.rs`'i değiştirdikten sonra `world/server`'da `ENGRAM_WORLD_WRITE_PROTOCOL=1 cargo test protocol` çalıştır ve yeniden üretilen `world/src/protocol/` dosyalarını commit'le.
- **Yalnızca serbest varlıklar.** Uygulamayla giden her şey yeniden dağıtılabilir olmalıdır: buna izin veren Creative Commons lisanslı, CC0 ya da kamu malı müzik; sesler kodda üretilir. Her parça lisansı ve kaynağıyla `assets/music.json`'da listelenir ve `npm run desktop:licences` bunu üçüncü taraf bildirimlerine çevirir.
- **Parça temposu.** `assets/music.json`'daki her çalar parçası `bpm` (dakikada 72-144 vuruş aralığına katlanmış) ve `beat` (ilk vuruşun saniye cinsinden zamanı) taşır; dans stüdyosunun hareketleri bunları izler. `node scripts/tempo.mjs` bunları ffmpeg ile sesten ölçer: logaritmik spektral akı ile bir başlangıç zarfı, 120 BPM'e doğru ağırlıklı bir otokorelasyon tempo tahmini, sonra vuruş ızgarasını parçanın tamamı boyunca başlangıçların üstünde tutan ince bir tempo ve faz araması. Yeni bir parça eklendikten sonra çalıştır; `node scripts/tempo.mjs --verify [id…]` her parça için güçlü başlangıçların vuruş ızgarasına 70 ms içinde düşen payını rastlantının vereceği payın yanında ve başlangıçların vuruşta, çeyrek vuruş kayıkken olduğundan ne kadar güçlü olduğunu yazar.
- **Mutfak atölyesi spec'i.** [`docs/specs/mutfak-atolyesi.json`](../specs/mutfak-atolyesi.json), sahibin mutfak atölyesi için makine okunur spec'idir, olduğu gibi kopyalandı. `server/src/rules/cooking.rs` menüyü, sekiz yöntemin adım dizilerini ve her adımın oynattığı hareketi tutar ve bunları `src/protocol/cooking.json` dosyasına aktarır; testleri ve `tests/cooking-spec.test.ts` spec'i yükler ve bir yöntem, bir adım, ortak başlangıç ya da bitiş, menü sınırları, bir yemek modeli, eşya listesi, bulaşık sayacı ya da yöntem başına tek hareket kuralı spec'ten saparsa düşer. Her yemek hareketi ve sentezleyici yemeği `eat` de bacaklarını (her adımı, yürüyüşü ve oturuşu, istasyonu ve süresiyle) `assets/animations.json` dosyasına yazar; her yürüyüşün yumuşatılmış uzunluğu (`ease_mm`), yuvarlaması (`grain_ms`) ve en yavaş, varsayılan ve en hızlı sahne yürüme hızındaki bacak sürelerini veren bir `paced` tablosuyla. Yemek başlarken sunucu engramın yürüme hızını alır (sahne ayarı, sarhoşken yavaşlamış hâliyle), o yemek boyunca onu korur, yemeği ona göre zamanlar ve animasyon başlangıcıyla `walk_mms` olarak gönderir; istemci hareketin yalnızca yürüyüşleri bu hıza uyan bir kopyasını oynatır (`src/anim/paced.ts`). `tests/cooking-motion.test.ts` ve sunucunun bacak testleri iki tarafı da üç hızda `paced` tablosuna eşit tutar; yürüyüşlerin yürüme hızını aşmadığını, kökün sıçramadığını, çalışırken ayakların yerinde durduğunu ve engramın çalıştığı istasyona dönük, çalışan elinin onun üstünde olduğunu da denetler. `tests/cooking-quality.test.ts` atölyeyi çalışır tutar: el içerideyken buzdolabı ya da kiler kapıları açıktır, ürün altındayken musluk akar, şişe ve sürahi ağızlarından, boyunları aşağıda döker, oklava kendi eksenine dik ve düz yuvarlanır, doğranan sebze tahtanın üstünde durur, her adımda duran her eşya ve yiyecek altındakine değer, atölye kullanılmıyorken kapılar, musluk, ocaklar, fritöz ışıkları ve sepet kıpırdamaz.
- **Sohbet, BlackShard sohbeti gibi çalışır.** World'ün sohbeti aynı mesaj, araç adımı ya da dosya için BlackShard'ınkiyle tıpatıp aynı görünmeli ve davranmalıdır; başvuru BlackShard'dır ve World'e uysun diye değiştirilmez. `world/src/ui/chat` altındaki her dosya [`world/chat-copies.json`](../../chat-copies.json)'da bir kez listelenir: **kopya** olarak (BlackShard'ın dosyasıyla bayt bayt aynı; içe aktarmaları, karşılığı listelenen World dosyalarına ve World'ün yerini tuttuğu modüllere yönlenir: `ui/chat/blackshard/`, World'ün sözleriyle dolu BlackShard `t`'si ve kopyaların yaptığı birkaç BlackShard API çağrısı, her biri gerekçesiyle), **port** olarak (World'ün, BlackShard dosyalarını olduğu gibi kopyalayamadığı sürümü; iki tarafın son karşılaştırıldığı içeriğe sabitlenir) ya da **yalnızca World** olarak. `npm run chat:copies` (ve `tests/chat-copies.test.ts`) bir kopyadaki her farkta, BlackShard dosyaları ya da World dosyası o karşılaştırmadan sonra değişmiş bir portta ve hiçbir listede olmayan bir sohbet dosyasında başarısız olur. BlackShard'ın sohbeti değiştiğinde dosyalarını kopyaların üstüne yazmak için `npm run chat:sync` çalıştır; bir portta değişikliği elle taşı ve karşılaştırmayı `npm run chat:pin -- <dosya>` ile kaydet. `parity` test projesi (`tests/parity/`) BlackShard'ın gerçek bileşenlerini aynı girdiyle World'ünkilerin yanında çizer ve biçimde ya da davranışta her farkta başarısız olur; `tests/ui/chat-media-kinds.test.tsx`, BlackShard sohbetinin gösterdiği her medya türünü (BlackShard'ın kodundan okunur) World'ün sohbetinde çizer ve sahte bir sunucuya karşı çalar ya da açar.
- **Değişiklik günlüğü.** Bir kişinin görebileceği bir şeyi değiştiren pull request, [`world/CHANGELOG.md`](../../CHANGELOG.md)'de **[Unreleased]** altına bir satır ekler; bkz. [Güncellemeler ve sürümler](updates.md#değişiklik-günlüğü).

## Katkıda bulunanlar için

`world/docs/` içindeki bu iç belgeler koda dayanak olur:

| Belge | Nedir |
|---|---|
| [`spec-trace.md`](../spec-trace.md) ve [`spec-trace.json`](../spec-trace.json) | Engram World şartnamesinin her gereksinimi, onu karşılayan kod ve testlerle. `npm run trace` üretir; bir gereksinim kanıtını kaybedince `tests/trace.test.ts` ve `server/src/tests/trace.rs` başarısız olur. |
| [`manual-checks.md`](../manual-checks.md) | Hiçbir otomatik testin koruyamadığı gereksinimler ve bir sürümden önce onları denetlemenin tam adımları. |
| [`ux-audit.md`](../ux-audit.md) | Arayüz denetimi (Türkçe ve İngilizce): yöntem, bulgular ve durumları. |

Deponun [katkı rehberi](../../../CONTRIBUTING.md) World için de geçerlidir: büyük değişiklikleri önce bir konu açarak tartış, güvenlik sorunlarını [SECURITY.md](../../../SECURITY.md)'de anlatıldığı gibi gizlice bildir.

## İlgili belgeler

- [Mimari](architecture.md)
- [HTTP API ve protokol](http-api.md)
- [Güvenlik](security.md)
- [Güncellemeler ve sürümler](updates.md)
