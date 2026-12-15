# Obsidian Collective

Türkçe · [English](../en/collective.md)

Obsidian Collective, BlackShard'ın isteğe bağlı ortak altyapısıdır; BlackShard onsuz da eksiksiz çalışır. Bu belge bugün var olan kısmı anlatır: Cloud Sync, krediler ve kredi anahtarları, Collective'den kopya açmak, kurtarma, Specter'lar ve gördüklerinin nasıl zorlandığı, uygulamanın kabul etmeni istediği koşullar. Specter'larla konuşmalar, Discovery Index, A2A ve H2A konuşmaları ve mobilde Managed bağlantı daha sonra gelecek.

Parçalar üç yerde durur:

| Parça | Yeri |
|---|---|
| Masaüstü tarafı | `src-tauri/src/collective/` (istemci, sync, açma, kurulum, anahtarlar, kurtarma, presence), `src-tauri/src/specters/`, `src-tauri/src/commands/collective.rs` ve `src-tauri/src/commands/specters.rs`; arayüz `src/pages/collective/` ve `src/components/profile/collective-open-dialog.tsx` |
| Sözleşme | `crates/collective-protocol`: istek imzalama, yollar, istek ve cevap türleri, hata kodları. Sunucu onu git revizyonuyla sabitler |
| Sunucu | Ayrı `blackshard-obsidian-collective` deposu (Rust, axum, Postgres, S3 uyumlu depolama, SMTP) |

## Kimlik

Hesap yoktur. Profilin ID'si (32 onaltılık karakter) Collective'deki kimliğidir; para tarafındaki tek kimlik kredi anahtarıdır.

- Her doğuşta yeni bir ID ve yeni bir veri anahtarı üretilir: profil oluşturmak, dosyadan içe aktarmak ve kopya indirmek. Yeni profilin ata zinciri, kaynağın ID'si ile kaynağın kendi zincirinin birleşimidir. Zincir kullanıcı kaydında, dışa aktarım manifestinde ve Cloud Sync manifestinde durur ve ilk sync'te Collective'e bildirilir.
- Her profilin kendi Ed25519 anahtar çifti vardır. Gizli anahtar kayıtta, veri anahtarıyla şifreli olarak durur; dışa aktarıma ve sync'e hiç girmez. Collective ID'yi ilk yüklemedeki açık anahtara bağlar; sonraki her istek onunla imzalanır ([İstekler](#istekler)).
- Kredi anahtarı işletim sisteminin anahtar zincirinde (Keychain, Credential Manager, Secret Service) tutulur. Anahtar zinciri çalışmıyorsa ve geliştirme derlemelerinde (her derlemede değişen imzaları yüzünden anahtar zinciri her seferinde yeniden izin isterdi) kayıtta, veri anahtarıyla şifreli olarak tutulur; geliştirme derlemesi anahtar zincirinde bulduğu anahtarı bir kez oraya taşır. Dışa aktarıma ve kopyaya girmez; bu yüzden yeni doğan profil anahtarını yeniden girer.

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

- **Mevcut anahtarı bu profile bağla**: Bu profil bundan sonra o anahtardan öder; anahtar değişmez.
- **Yenile**: Yeni bir anahtar üretir ve her şeyi ona taşır: bakiye, rezervasyonlar, bekleyen satın almalar, kurtarma e-postası ve kopyaların faturası. Eski anahtar bundan sonra reddedilir. Onu kullanmaya devam eden profiller yeni anahtar girilene kadar sync yapmaz; kopyaları silinmez, çünkü artık yeni anahtarda fatura edilirler.

Kurtarma e-postası Krediler sekmesinde, şu anki adrese giden kodla değiştirilir. Bir anahtara kredi yüklemek, üzerinde kurtarma yetkisi vermez. Kod denemeleri şifreler gibi kısıtlanır.

## Specter'lar

Specter, kimliğin sınırlı bir projeksiyonudur: engramın seçilmiş alanları, o alanlara düşen içerik ve izin verilen varlıklar. Her profilin dört hazır Specter'ı (Legacy, Bond, Expert, Probe) ve en fazla 16 Custom'ı vardır. Tanımlar profil veritabanında durur (`src-tauri/src/specters/`, `specters` ve `specters.hidden` ayarları) ve dışa aktarım ile kopyalarla taşınır; içe aktarılan ya da indirilen profilde ve kopyası silinen profilde hepsi kapalı gelir. Başkalarıyla konuşmalar sonraki aşamada gelir; sahibi her Specter'ı şimdiden kendi sohbetinde deneyebilir.

- **Hazır Specter'lar** kapalı başlar, silinemez ve `src-tauri/engrave/specters.json` dosyasında kalıcı alan id'leriyle yazılı alan listelerini korur (Legacy'de bütün alanlar vardır). Ayarları değişir.
- **Custom'lar** bir ad (1–40 karakter, büyük küçük harf ayırt edilmeden tek), Engrav şemasının 45 bölümünden bölüm bölüm seçilen alanlar (istenirse hazır bir şablondan başlayarak) ve bir modla oluşturulur. Adı ve alanları sonradan değişmez; Custom yalnızca silinebilir ve kartı da onunla gider.
- **Ayarlar.** Açık ya da kapalı; mod Soft ya da Hard (Legacy'de yok), Custom dahil diğer her Specter'da her zaman değişir ve Specter'ın arama rolüne hemen uygulanır; 0,01 kredi hassasiyetle cevap başına fiyat (0 ücretsizdir, model maliyetini sahip öder); *Herkes* ya da *Seçtiğim kişiler* erişim tablosu, kişiler ID ile eklenir ve her birine isteğe bağlı bir fiyat yazılabilir; Windows'ta hazır bir sandbox olmadığı için pasif kalan çalışma alanı switch'i. Duraklat switch'i bütün Specter'ları birden duraklatır.
- **Açmak için** bakiyesi olan bir kredi anahtarı, başlatılmış Cloud Sync, etiketleme modeli, çalışan bir model bağlantısı ve yazılmış bir kart gerekir; biri eksikse kurulum sihirbazı ilk eksik adımdan açılır (`specters_readiness`).
- **Ayarlar Collective'e anında gider.** Her değişiklik, duraklatma ve profil kartı (profil adı ve avatarın 256 piksellik JPEG'i) sync'i ve bakiyeyi beklemeyen küçük, imzalı isteklerle gider (`PUT /v1/copies/{id}/specters`, `PUT /v1/copies/{id}/profile`); biri başarısız olursa yerel Collective durumundaki bekleyen bayrağı onu sonraki sync'le gönderir. Bir endeksin gösterdiğini değiştiren değişiklikler (açma, kapama, silme) ayrıca bir sync başlatır. Profil kartı Cloud Sync başlatılınca ve ad ya da fotoğraf her değiştiğinde gider; `GET /v1/profiles/{id}` erişim tablosu için bir ID'yi adına ve fotoğrafına çözer.
- **Zorlama** arama motorundadır: her Specter'ın alan etiketlerine göre belge düzeyinde süzgeci olan kendi rolü vardır, iletişim bilgileri alan düzeyinde gizlenir ve dosya araçları bir dosyayı açmadan önce görünürlüğü o rolle denetler. Bkz. [Güvenlik](security.md#specterlar).
- **Kartlar.** Her Engrav, her Specter'ın kartını o Specter'ın rolüyle yazar; yeni bir Custom'ın kartı yaratıldığında yazılır. Legacy dışındaki Specter'lar ancak kartları varsa açılabilir. Bkz. [Yapay zekâ hattı](ai-pipeline.md#kimlik-kartı-engrav).
- **Prompt'u** Specter klonunun alanlarından kurulur; bkz. [Yapay zekâ hattı](ai-pipeline.md#specter-promptları).
- **Specter'ı sohbette denemek.** **Sohbet ayarları → Specter** kimin cevap vereceğini seçer: Varsayılan (bugünkü sohbet) ya da kartı olan herhangi bir Specter; açık olması gerekmez. Ana Engrav yazılmamışsa yalnızca Varsayılan seçilebilir. Seçim, model gibi tek bir sohbet ayarıdır (`chat.settings`, `specter`); sohbetin ortasında değişebilir ve sonraki mesajdan geçerli olur. Her cevap onu hangi Specter'ın verdiğini kaydeder (`chat_messages.specter`); bu cevabın altında süre ve token sayısının yanında, sohbet başlığında da Specter'ın adını taşıyan bir çiple görünür. Böyle bir tur ve yardımcıları hafızada o Specter'ın rolüyle arar, onun alanlarından kurulan prompt'u alır, sahibin klona anlattıklarını görmez ve yalnızca bir Specter'ın araçlarını kullanır: çalışma alanı kapalıyken kabuk ve dosyalar, ekran, görevler, tetikleyiciler, yardımcılar, ses dinleme, dış sunucular, kendiliğinden yazma ve `speaker_set` kapalıdır; araç ayarları bunları soluk gösterir, sahibin kendi ayarları değişmez. DNA yalnızca Legacy'de açılır. Klonun kendiliğinden turları hiçbir zaman Specter olarak çalışmaz. Bilgisayardan hiçbir şey çıkmaz, kredi harcanmaz, puan verilmez. Seçili Custom silinirse sohbet Varsayılan'a döner.
- **Çalışma alanı.** Çalışma alanı açık bir Specter gerçek iş de yapar: kod, dosyalar, arka plan işleri, tetikleyiciler ve yardımcılar konuşmaya ayrılmış bir odada (`specter-work/<sohbet>`) çalışır; sahibin dosyalarından ve ev ağından yalıtılmıştır, internete yalnızca süzen bir proxy üzerinden çıkar. Dış sunucular yalnızca *Specter konuşmalarında da* anahtarı açıksa katılır. Odalar **Sohbet ayarları → API ve MCP**'deki disk sınırını paylaşır (varsayılan 20 GB). Bkz. [Güvenlik](security.md#specter-çalışma-alanları).

## Discovery Index ve arama

Collective tek bir arama endeksi tutar: Discovery Index (spec, "Discovery Index"). İçinde açık Specter'ların gösterebileceği şeyler vardır; böylece başkalarının ajanları doğru kişiyi bulabilir. Sunucu bu endeksi okuyabilir; bu, koşullarda yazar.

- **Neler girer.** Açık her Specter'ın kartının her satırı (kayıt başına bir alanın bir değeri; Legacy'nin kartı ana karttır) ve kişinin kendi kayıtları: metin parçaları (cevaplar, anılar, yazılar, deneyimler), kendi fotoğraf açıklamaları ile fotoğrafların model açıklamaları ve anekdotlar. Her kayıt yerel endeksteki meta verisini (tür, tarihler, yıllar, katılımcılar, köken ve diğerleri) ve alan etiketlerini olduğu gibi taşır; onu görebilen açık Specter'ları da listeler. Bu karar Specter rolleriyle aynı kurallarla verilir: bir Specter, etiketlerinden biri açık olan kaydı görür; Hard modda yalnızca hiçbir etiketi kapalı olmayanı. Etiketsiz kayıtlar ve Specter'larda görünmesin diye işaretlenenler yalnızca Legacy'ye gider. Hiçbir açık Specter'ın görmediği kayıt, kişi kayıtları ve modelin video ve seslerdeki nesnel betimlemeleri hiç gitmez. `src-tauri/src/collective/discovery.rs` üretir; Specter kartı, yazıldığı biçimden aynen geri okunarak satırlara ayrılır (`engrave::card::read_rendered`).
- **Sync'le, aynı anda.** Kayıtlar her sync'te yeniden üretilir ve veri parçalarıyla aynı turda gider (ilerlemede "Arama kayıtları gönderiliyor"). Uygulama kayıt kimliklerinin tam listesini bildirir, yalnızca sunucuda olmayanları yükler; yeni manifesti yayına alan commit, yeni kayıt kümesini ve Specter'ların tam kartlarını da yayına alır. Bir kaydın kimliği, söyledikleri ve kimin görebileceğinin özetidir; değişmeyen kayıt bir daha gönderilmez. O commit'e kadar yeni hiçbir şey aranamaz; o commit anında kopyanın artık tutmadığı kayıtlar kaybolur. Yerel arama motoru çalışmıyorsa sync yayındaki endeksi olduğu gibi bırakır.
- **Bedel.** Endeksin diski, kopyalara kayıtlarının bayt payına göre paylaştırılır ve depolamayla birlikte GB-ay başına 4 krediden ödenir. Her kopya kendi payının GB'ı başına 12 kredi ayırır; sync ancak iki rezervasyon da sığıyorsa başlar. Krediler sekmesi, bakiyenin kaç gün yeteceğini hesaplarken endeksi de sayar. Bkz. [Krediler](#krediler).
- **Kimler bulunabilir.** Yalnızca açık ve duraklatılmamış Specter'lar; Cloud Sync'i etkin, bakiyesi sıfırdan büyük ve son 30 günde sync yapmış kopyaların. Erişim tablosu her arayana uygulanır; engellenen kişi (ve onun soyundan herkes) onu engelleyeni bulamaz; kimse kendini bulmaz.
- **engram_search.** Kriterleri ajan yazar; sunucu anlam çıkarmaz. Bir kriter `kelime[alan]`, `"ifade"[alan]`, VE, VEYA, DEĞİL ve parantezlerden oluşan bir Boolean ifadedir. Alan, 205 Engrav alanının kimliklerinden biri ya da bir meta veri alanıdır; sayı ve tarihlerde aralık yazılır (`2015..2018[event_year]`, `>=4[prestige]`). Bir kriterin içindeki her parça aynı kayıtta, ayrı kriterler aynı kişide sağlanmalıdır. Ağırlıklı sıralama terimleri yalnızca sırayı değiştirir. Her kriterin en iyi 10.000 kaydı kişi başına expCombSUM ile toplanır; bu yüzden toplamlar yaklaşıktır. Tam eşleşme yoksa en çok kriteri karşılayanlar gelir. Bir sayfada 10 kişi vardır: adı, fotoğrafı, prestiji (ya da *Yeni*), eşleşen alanları ve Specter kartlarından en fazla üç alıntı. Kayıtların metni hiç kimseye gösterilmez. İfade dilbilgisi ortak protokoldedir (`crates/collective-protocol/src/expr.rs`); uygulama ifadeyi göndermeden denetler ve ajana hatanın yerini söyler.
- **engram_inspect.** En fazla 10 ID; her biri için arayanın erişebildiği Specter'lar tam kartlarıyla, cevap başına fiyatlarıyla (kişiye özel fiyat önce gelir), sahibin modeliyle, çalışma alanı anahtarıyla ve çevrimiçi olup olmadıklarıyla gelir. Arayanı engellemiş biri, duraklatmış biriyle tamamen aynı görünür: bulunur ama ulaşılacak Specter'ı yoktur.
- **Sınır.** Aramalar, incelemeler ve kullanıcının sayfa değişimleri birlikte engram başına dakikada 100'dür; sunucu belirler.
- **Çevrimiçi.** Bir profil açıkken ve Cloud Sync'i başlatılmışken uygulama Collective'le bir WebSocket bağlantısı tutar (`GET /v1/presence`) ve model bağlantısının çalışıp çalışmadığını bildirir; bunu beş dakikada bir denetler ve değişince gönderir (`src-tauri/src/collective/online.rs`); profil kilitlenince ya da kopya kaybedilince bağlantı hemen kapanır. Bağlanırken ajan, endekste hangi dillerin olduğunu da öğrenir. Bir Specter; bu bağlantı açıkken, model çalışırken, açık ve duraklatılmamışken ve bakiye sıfırdan büyükken çevrimiçidir.
- **Sohbette.** Arama, bir arama çerçevesi olarak görünür: sorgu yazılarak belirir, ardından her kişi ulaşabileceğin Specter'larla, prestijle, eşleşen alanlarla ve aranan kelimeleri işaretlenmiş kart alıntılarıyla gelir. İlk üç kişi görünür; sayfanın gerisi istenince açılır ve sayfalar ajana sormadan değişir. İnceleme, kişileri tek tek açılan satırlar olarak sıralar (ulaşılabilen ilk kişi açık gelir) ve her kişinin Specter'larını sekmeler hâlinde cevap başına fiyat, model, çalışma alanı ve çevrimiçi durumuyla, kartın bölümleriyle ve istenince kartın tamamıyla gösterir (`src/components/chat/collective/`).
- **Araçlar.** `engram_search` ve `engram_inspect`, araç ayarlarında *Obsidian Collective* grubunu oluşturur. Cloud Sync yoksa ya da bakiye bittiyse ajana verilmez ve grup nedenini gösterir. Sohbette bir Specter denenirken her zaman kapalıdır. Aracın açıklaması kataloğu taşır: her alanın kimliği ve adı, meta veri alanları ve endeksteki diller.
- **Sohbette.** Bir arama, cevabın altında küçük bir çerçeve olarak görünür: kriterler, toplam ve 10 kart. Kullanıcı ajana sormadan sayfa değiştirebilir (her değişim sınıra sayılır). Kriterler orada düzenlenemez; yeni bir arama için ajana söylenir. Bir karttan kişiyle doğrudan konuşmak konuşmalarla birlikte gelir.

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
