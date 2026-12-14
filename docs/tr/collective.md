# Obsidian Collective

Türkçe · [English](../en/collective.md)

Obsidian Collective, BlackShard'ın isteğe bağlı ortak altyapısıdır; BlackShard onsuz da eksiksiz çalışır. Bu belge bugün var olan kısmı anlatır: Cloud Sync, krediler ve kredi anahtarları, Collective'den kopya açmak, kurtarma ve uygulamanın kabul etmeni istediği koşullar. Specter'lar, Discovery Index, A2A ve H2A konuşmaları ve mobilde Managed bağlantı daha sonra gelecek.

Parçalar üç yerde durur:

| Parça | Yeri |
|---|---|
| Masaüstü tarafı | `src-tauri/src/collective/` (istemci, sync, açma, kurulum, anahtarlar, kurtarma) ve `src-tauri/src/commands/collective.rs`; arayüz `src/pages/collective/` ve `src/components/profile/collective-open-dialog.tsx` |
| Sözleşme | `crates/collective-protocol`: istek imzalama, yollar, istek ve cevap türleri, hata kodları. Sunucu onu git revizyonuyla sabitler |
| Sunucu | Ayrı `blackshard-obsidian-collective` deposu (Rust, axum, Postgres, S3 uyumlu depolama, SMTP) |

## Kimlik

Hesap yoktur. Profilin ID'si (32 onaltılık karakter) Collective'deki kimliğidir; para tarafındaki tek kimlik kredi anahtarıdır.

- Her doğuşta yeni bir ID ve yeni bir veri anahtarı üretilir: profil oluşturmak, dosyadan içe aktarmak ve kopya indirmek. Yeni profilin ata zinciri, kaynağın ID'si ile kaynağın kendi zincirinin birleşimidir. Zincir kullanıcı kaydında, dışa aktarım manifestinde ve Cloud Sync manifestinde durur ve ilk sync'te Collective'e bildirilir.
- Her profilin kendi Ed25519 anahtar çifti vardır. Gizli anahtar kayıtta, veri anahtarıyla şifreli olarak durur; dışa aktarıma ve sync'e hiç girmez. Collective ID'yi ilk yüklemedeki açık anahtara bağlar; sonraki her istek onunla imzalanır ([İstekler](#istekler)).
- Kredi anahtarı işletim sisteminin anahtar zincirinde (Keychain, Credential Manager, Secret Service) tutulur. Anahtar zinciri çalışmıyorsa kayıtta, veri anahtarıyla şifreli olarak tutulur. Dışa aktarıma ve kopyaya girmez; bu yüzden yeni doğan profil anahtarını yeniden girer.

## Cloud Sync

Cloud Sync, dışa aktarımla aynı içeriği Collective'de şifreli tutar. Neyin dışarıda kalacağına `engram::skip` karar verir: `bifrost/`, `engines/`, canlı veritabanı dosyaları, `dna/work`, `dna/incoming` ve yerel `sync/` klasörü. Veritabanı `VACUUM INTO` ile alınan anlık görüntüden gider. Collective yalnızca son hâli tutar.

1. Dosyalar içeriğe göre parçalara bölünür. Bir parçanın ID'si içeriğinin anahtarlı özetidir; değişmeyen parça aynı ID'yi korur ve yeniden yüklenmez. Dosya başına bir önbellek (`sync/cache.json`), boyutu ve değişme zamanı aynı kalan dosyaları yeniden okutmaz.
2. Hiçbir şey yüklenmeden önce istemci, yükleme sonrası boyutun rezervasyonunun ayrılabildiğine bakar: kopyanın zaten tuttuğu ile anahtarın kullanılabilir bakiyesi GB başına 3 krediyi karşılamalıdır. Karşılamıyorsa sync bir notla durur ve hiçbir şey gönderilmez.
3. Yalnızca Collective'de olmayan parçalar, dörder dörder, her biri veri anahtarıyla XChaCha20-Poly1305 kullanılarak mühürlenip yüklenir.
4. Manifest (parça listeleri, profil adı ve bilgileri, ata zinciri) aynı şekilde mühürlenir ve en son yüklenir. Commit manifesti ve bütün parçaları adlandırır; Collective onları birlikte yayına alır, yeni rezervasyonu aynı işlemde ayırır ve artık hiçbir manifestin kullanmadığı parçaları siler.

Sync profil açıkken saatte bir, kilitlerken ve çıkarken, ayrıca bakiye yüzünden durmuşsa kredi yüklenince ya da bir anahtar girilince hemen çalışır. Bir sync sürerken gelen istek, sync bitince bir kez daha çalıştırır; birden fazlası tek sync'te birleşir. Yarıda kalan bir yükleme (beklemeden kilitlemek, çıkmak, bilgisayarın kapanması) `sync/state.json`'da işaretlenir ve profil yeniden açılır açılmaz devam eder; Collective'e ulaşmış parçalar ikinci kez gönderilmez.

Kilitlerken ve çıkarken süren bir sync beklenir ve ilerlemesi gösterilir; "Beklemeden kilitle" ve "Beklemeden çık" düğmeleri de vardır.

Şifre değişikliği, yeni sarılı anahtar ve şifre doğrulayıcısıyla birlikte ayrı, küçük ve imzalı bir istekle hemen Collective'e gider; bakiyeye ve süren bir sync'e bakmaz. Bilgisayar çevrimdışıysa `sync/password.sealed` içinde şifreli bekler ve bağlantı gelince gönderilir.

Bir sync kopyasının gittiğini öğrenince Cloud Sync başlatılmamış duruma döner ve Senkronizasyon sekmesi nedenini söyler: başka bir yerden silindi, bakiye bittiği için silindi (`expired`) ya da Collective'den kaldırıldı (`removed`; yeniden başlatılamaz). Anahtarı başka bir yerden yenilenmiş kopya, yeni anahtar girilene kadar sync yapmaz (`keyRotated`).

## Kopya açmak

Profil ekranındaki **Collective'den aç** ID ve şifre ister; kredi anahtarı istemez.

- İstemci kopyanın kanıt tuzunu alır, şifreden ayrı bir Argon2id türetmesiyle (kendi tuzu ve etiketiyle) bir kanıt üretir ve gönderir. Collective bunun özetini sakladığıyla karşılaştırır. Bu geçmeden hiçbir şey (sarılı anahtar, manifest, parçalar) verilmez.
- Yanlış denemeler ID başına sayılır: ilk 5 deneme serbesttir, sonra bekleme 30 saniyeden başlar ve her seferinde ikiye katlanarak en fazla 15 dakikaya çıkar. ID paylaşılabildiği için onu bilen biri bu sayacı dolu tutabilir. **ID'mi bilmiyorum** bunu aşar: kurtarma e-postası ve 6 haneli kodla, o adrese bağlı anahtarların ödediği kopyalar listelenir (ID, boyut, son sync). Oradan seçilen kopya, o e-posta ve ID çifti için ayrı tutulan bir sayaçla açılır.
- Kartta kopyanın adı (manifestten okunur), son sync zamanı, boyutu, bakiyesi ve indirme bedeli görünür; **İndir**, **Sil** ve **Kredi yükle** düğmeleri vardır. Silinmiş bir ID'de yalnızca **Sil** vardır; Collective'de hâlâ duran soyu siler.
- **İndir** başlarken kopyanın tamamı için ücretlendirilir; bakiye yetmiyorsa başlamaz. İstemci her indirmeye bir ad verir ve bunu yarım dosyalarla birlikte `users/.collective-download-<id>/download.json` içinde saklar. Kopya yeniden açılıp indirilince aynı adla devam edilir, bu yüzden ikinci kez ücret alınmaz. Süresi dolan jeton indirme sırasında yenilenir. Kopya bu arada değiştiyse indirme baştan başlar. Aynı kopyayı başka bir yere indirmek yeniden ücretlendirilir. İndirme bitince kart açık kalır, böylece eski kopya orada silinebilir.
- **Sil** 60 saniye (geliştirme derlemelerinde 3 saniye) bekletir, şifre ister, onunla gidecek torun sayısını gösterir ve kopyayı, ata zincirinde onu taşıyan Collective'deki bütün kopyalarla birlikte siler. Atalara ve kardeşlere hiç dokunulmaz. Geriye bir mezar taşı (ID, ata zinciri, açık anahtar, şifre doğrulayıcısı) kalır; böylece o ID için Cloud Sync'i yalnızca aynı anahtar çifti yeniden başlatabilir. Silmeyle giden her torunun mezar taşına onu silen ata yazılır; torun, o ata yeniden etkin olana kadar Cloud Sync'i yeniden başlatamaz ve Senkronizasyon sekmesi atasının onu sildiğini söyler. Silme anında Collective'de olmayan bir kopya ilk sync'ini yapabilir; bu yüzden bir kopyayı indirmek, eskisini silmek ve sonra yeni profilde Cloud Sync'i başlatmak çalışır. Bakiye bittiği için yapılan silme hiçbir şeyi engellemez; sunucu komutuyla kaldırılmış bir soy ise hiçbir zaman dönemez.

## Krediler

Krediler bir hesaba değil, her zaman bir kredi anahtarına yüklenir. Aynı anahtarı giren profiller bakiyeyi paylaşır.

- **Anahtar oluşturmak**: Uygulama anahtarı üretir, bir kurtarma e-postası ister ve oraya 6 haneli bir kod gönderir. Collective anahtarın özetini, kurtarmada geri verebilmek için bir sunucu sırrıyla mühürlenmiş anahtarın kendisini, kurtarma e-postasını ve e-postaların dilini tutar. Yalnızca bu şekilde üretilip doğrulanmış anahtarlara kredi yüklenir.
- **Anahtar girmek**: "Anahtarım var" anahtarı denetler ve girer. Cloud Sync'i süren bir profil başka bir anahtar girdiğinde kopyası, rezervasyonu ve faturası yeni anahtara taşınır; ama yalnızca o anahtar rezervasyonu karşılayabiliyorsa. Karşılayamıyorsa yeni anahtar, yeterli kredi yüklenene kadar Krediler sekmesinde bekler.
- **Satın almak**: Paketler ve fiyatlar sunucudan gelir. Ödeme düğmesi, cayma hakkından vazgeçildiği onaylanmadan çalışmaz. Geliştirme sunucusunda ödeme simüle edilir; gerçek sunucuda sağlayıcının ödeme sayfası açılır ve uygulama satın almayı ödenene kadar izler.
- **Kayıt defteri**: Her hareket türüyle ve kopyasıyla birlikte değiştirilemez bir satırdır: kredi yükleme, depolama, sunucu payı, indirme, iade, rezervasyon ve anahtar aktarımı. Bakiye de rezerve edilen tutar da defterden hesaplanır: kullanılabilir = bakiye − rezerv.
- **Rezervasyonlar**: Her kopya GB başına 3 kredi, yani bakiye bittikten sonraki 90 günün depolama bedelini ayırır. Kopya küçülünce ya da silinince fazlası geri döner.
- **Bakiye bitince**: Depolama her gün, bakiye sıfırın üstündeyken sunucu payı da her gün düşülür. Sıfırda ya da altında sync durur, depolama rezervasyondan ödenir ve sunucu payı işlemez. Kredi yüklenince önce borç kapanır, sonra rezervasyonlar tamamlanır. 90 gün içinde kredi gelmezse o anahtardaki kopyalar (yalnızca onlar) silinir ve `expired` olarak işaretlenir.

### Kurtarma ve yenileme

Krediler sekmesinde **Anahtar kaybı ya da sızıntısı** bölümü vardır. Kurtarma e-postası ve kodla, o adrese bağlı anahtarlar bakiyeleriyle listelenir. Her birinin yanında iki düğme bulunur:

- **Bu profile gir**: Anahtarı bu profile girer.
- **Yenile**: Yeni bir anahtar üretir ve her şeyi ona taşır: bakiye, rezervasyonlar, bekleyen satın almalar, kurtarma e-postası ve kopyaların faturası. Eski anahtar bundan sonra reddedilir. Onu kullanmaya devam eden profiller yeni anahtar girilene kadar sync yapmaz; kopyaları silinmez, çünkü artık yeni anahtarda fatura edilirler.

Kurtarma e-postası Krediler sekmesinde, şu anki adrese giden kodla değiştirilir. Bir anahtara kredi yüklemek, üzerinde kurtarma yetkisi vermez. Kod denemeleri şifreler gibi kısıtlanır.

## İstekler

Her istek `x-blackshard-protocol` ve `x-blackshard-app-version` başlıklarını taşır. Sunucu bunlar olmadan gelen her isteğe `unsupported_protocol` ile cevap verir ve uygulama kullanıcıya güncellemesini söyler. Bir profil adına yapılan istekler ayrıca onun ID'sini, bir zaman damgasını, bir nonce'u, içerik özetini ve bunların hepsi üzerinde bir Ed25519 imzasını taşır. Kredi anahtarıyla ilgili istekler anahtarı `x-blackshard-credit-key` içinde, açılmış bir kopyadaki istekler onun jetonunu, kurtarma istekleri kurtarma jetonunu taşır.

Yayın derlemeleri Collective'le yalnızca HTTPS üzerinden konuşur ve başka bir adresi reddeder. Geliştirme derlemeleri, `BLACKSHARD_COLLECTIVE_URL` başka bir adres vermedikçe `http://127.0.0.1:7900` kullanır.

## Koşullar

Uygulama, profil ekranından önce bir kez şu beyanı ister: "18 yaşından büyüğüm. Uygulama koşullarını kabul ediyorum ve Aydınlatma metnini okudum." İki metin de uygulama içi bir okuyucuda açılır (`src/components/legal/`; metinler `src/i18n/locales/*/legal.ts`). Koşullar, `LICENSE`, `NOTICE` ve `THIRD_PARTY_NOTICES.md` dosyalarından okunan lisans bildirimlerini de içerir. Kabul, uygulama sürümüyle birlikte veri klasöründeki `terms.json` dosyasında tutulur. Güncellemeden sonra aradaki sürümler için listelenen değişiklikler bir kez gösterilir; devam etmek onları kabul etmektir. Collective'de ayrı bir kayıt tutulmaz, çünkü her istek zaten uygulamanın sürümünü bildirir.

## Yerelde çalıştırmak

1. Sunucuyu `blackshard-obsidian-collective` deposundan başlat: `docker compose up -d` ve `cargo run`. E-postalar Mailpit'e düşer: <http://localhost:8025>.
2. Uygulamayı `npm run dev` ile çalıştır. `BLACKSHARD_COLLECTIVE_URL` verilmezse geliştirme derlemesi yerel sunucuya bağlanır.
3. Tarayıcı önizlemesi (`npm run web:dev`, sonra `?user&page=collective`) bütün arayüzü `src/lib/preview-collective.ts` içindeki taklitlerle çalıştırır. `?consent` ilk açılıştaki koşullar ekranını gösterir.

`src-tauri/src/collective/tests.rs` içindeki uçtan uca test bu sunucuya ve Mailpit'e karşı çalışır: `cargo test --lib collective::tests -- --ignored`. Test bir anahtar oluşturur, sync yapar, kopyayı başka bir anahtara taşır, anahtarı ve kopyayı kurtarma e-postasıyla bulur, anahtarı yeniler, kurtarma e-postasını değiştirir, kopyayı yeni bir profil olarak indirir ve aslını siler.

## İlgili belgeler

- [Güvenlik](security.md#obsidian-collective)
- [Veri modeli](data-model.md#cloud-sync-dosyaları)
- [IPC API](ipc-api.md); Collective komutları [`openapi.yaml`](../api/openapi.yaml) içinde *Obsidian Collective* etiketinin altındadır
