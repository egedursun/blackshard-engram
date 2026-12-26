<div align="center">

<img src="../../design/logo/icon-1024.png" alt="BlackShard logosu" width="128" height="128" />

# BlackShard Mobile

**Telefonundaki BlackShard.**<br />
*Uygulamanın tamamı cebinde; verilerin ve bütün iş bilgisayarında kalır.*

[![Lisans: Apache 2.0](https://img.shields.io/badge/lisans-Apache%202.0-8b6cff.svg)](../../LICENSE)
[![Platformlar](https://img.shields.io/badge/platformlar-iPhone%20%7C%20iPad%20%7C%20Android%20%28PWA%29-22d3ee.svg)](#telefonuna-kurmak)
[![Kurulum](https://img.shields.io/badge/kurulum-web%20sitesinden%2C%20ma%C4%9Faza%20yok-f472b6.svg)](#nedir)
[![Bağlantı](https://img.shields.io/badge/ba%C4%9Flant%C4%B1-u%C3%A7tan%20uca%20%C5%9Fifreli-24c8db.svg)](#güvenlik)
[![Yerel öncelikli](https://img.shields.io/badge/veriler-bilgisayar%C4%B1nda%20kal%C4%B1r-34d399.svg)](#nedir)
[![Diller](https://img.shields.io/badge/diller-English%20%7C%20T%C3%BCrk%C3%A7e-a78bfa.svg)](../../README.md#languages)
[![BlackShard'ın parçası](https://img.shields.io/badge/BlackShard%27%C4%B1n-par%C3%A7as%C4%B1-5b3fd6.svg)](../../README.md)

[BlackShard](../../README.md) · [Kurulum](#telefonuna-kurmak) · [Eşleştirme](#eşleştirme) · [Güvenlik](#güvenlik) · [Sorun giderme](#sorun-giderme) · [English](../en/mobile.md)

</div>

BlackShard Mobile, telefonundaki BlackShard'dır. BlackShard arayüzünün tamamını gösteren ve her işlemi bilgisayarındaki BlackShard uygulamasına gönderen bir web uygulamasıdır (PWA). Verilerin, modeller ve bütün iş bilgisayarda kalır; telefon yalnızca sonucu gösterir. Bu sayfa kurulumu, eşleştirmeyi, telefonda neyin çalıştığını, bildirimleri, güvenliği, sürümleri ve lisansı, sınırları ve bağlanmadığında ne yapacağını anlatır.

<p align="center">
  <img src="../screenshots/mobile/tr/overview.jpg" alt="Telefonda Genel bakış sayfası" width="24%" />
  <img src="../screenshots/mobile/tr/chat.jpg" alt="Telefonda bir sohbet" width="24%" />
  <img src="../screenshots/mobile/tr/pairing.jpg" alt="Telefon uygulamasının eşleştirme kodunu okutmaya hazır ilk ekranı" width="24%" />
  <img src="../screenshots/mobile/tr/notifications.jpg" alt="Telefonda bildirim ayarları" width="24%" />
</p>

> Ekran görüntüleri, iPhone boyutunda bir ekranda kurgusal bir örnek kullanıcıyı, Elif Aksoy'u gösterir. Arayüzü telefon uygulaması gibi yerleştiren ve yerleşik örnek verilerle cevap veren geliştirme önizlemesinden alındılar; gerçek bir profil kullanılmadı. İçlerindeki her görsel BlackShard'ın kendisinden gelir.

## Nedir

- **Aynı uygulama.** Telefon `src/` içindeki arayüzü çalıştırır; arayüz telefon için ikinci kez derlenir (`mobile.html`, `vite.mobile.config.ts`, `src/mobile/`). Sayfaları, dilleri, sürüm numarası ve Apache-2.0 lisansı masaüstü uygulamasıyla aynıdır.
- **İnce istemci.** Arayüzün yaptığı her çağrı şifreli bir bağlantıyla bilgisayara gider, bilgisayar da onu pencereden gelmiş gibi çalıştırır (`src-tauri/src/mobile/`). Kayıtlar, medya ve dosyalar, bir dosyayı kendin kaydetmedikçe telefonda hiç saklanmaz.
- **Bir bilgisayar, aynı anda bir profil.** Telefon bir bilgisayardaki bir profille eşleşir. O bilgisayardaki birden fazla profille eşleşebilir ve şifreleriyle aralarında geçebilir, ama aynı anda birini kullanır.
- **Mağaza yok.** Uygulama BlackShard'ın web sitesinden, `https://egedursun.github.io/blackshard-engram/m/` adresinden yüklenir. `BLACKSHARD_MOBILE_URL` ile derlenmiş bir masaüstü, eşleştirme kodlarını bunun yerine başka bir adrese yönlendirir.

## Telefonuna kurmak

İşe bilgisayarda başlarsın: profil menüsünü (profil fotoğrafın) aç ve **Mobil cihaz bağla**'yı seç. **Yeni telefon** sekmesi bir eşleştirme kodu gösterir; yanındaki **Telefonun** seçimi adımları iPhone ile Android arasında değiştirir.

### iPhone ve iPad

iPhone ya da iPad'de BlackShard'ın ana ekrandan çalışması gerekir: eşleşme orada kalıcı olur ve bildirimler oraya gelebilir. Safari'de açılınca yalnızca ana ekrana ekleme adımlarını gösterir.

1. Kamera uygulamasını koda tut ve bağlantıya dokun. Safari BlackShard'ı açar ve **Önce ana ekrana ekle** ekranını gösterir.
2. Adres çubuğunun yanındaki **•••** düğmesine, ardından **Paylaş**'a dokun. Safari'de Paylaş düğmesi doğrudan görünüyorsa ona dokun.
3. Listeyi aşağı kaydırıp **Ana Ekrana Ekle**'ye dokun. Listede yoksa en alttaki **Eylemleri Düzenle**'den ekle.
4. **Web Uygulaması Olarak Aç** seçeneği varsa açık kalsın, sonra **Ekle**'ye dokun.
5. BlackShard'ı ana ekrandan aç, **Kodu okut**'a dokun ve bilgisayardaki kodu bir kez daha okut.

Safari'deki ilk okutma kodu harcamaz; aynı kod ana ekrandan da çalışır.

### Android

1. Kamerayı ya da Chrome'u koda tut ve bağlantıyı aç.
2. Telefon kendiliğinden eşleşir ve bağlanır.
3. İstersen Chrome menüsünden **Ana ekrana ekle**'yi seç.

## Eşleştirme

### Kod

- Kod, telefon uygulamasına giden ve eşleştirme bilgilerini `#` işaretinden sonra taşıyan bir bağlantıdır. İçinde rastgele, tek kullanımlık 128 bitlik bir jeton, bilgisayarın adresleri ve profilin UDP portu, bilgisayarın sertifika özeti ve libp2p kimliği, Managed modunda da bir aktarıcı adresi ve STUN adresleri bulunur. `#` sonrasındaki kısım telefonda kalır: tarayıcılar onu web sitesine göndermez.
- **Kod bir kez çalışır.** Onu ilk kullanan telefon eşleşir; hemen yeni bir kod çıkar. Pencereyi kapatmak kodu geçersiz kılar.
- **Bu bilgisayarda aç** bağlantıyı bu bilgisayarın tarayıcısında açar, **Bağlantıyı kopyala** da telefonuna gönderebilmen için kopyalar. Bir telefon onu kullanana kadar bağlantı kodun kendisi kadar geçerlidir; yalnızca kendine gönder.
- Telefon uygulaması kodu arka kamerayla, ekrandaki çerçevenin içinden okur; telefonda fener varsa bir ışık düğmesi çıkar. Kodu tarayıcının barkod okuyucusu varsa onunla, yoksa ZXing (WebAssembly) ile okur.
- Kod okununca telefon tarayıcının deposunda kendi Ed25519 cihaz anahtarını üretir, bilgisayar da telefonu profilin **Eşleşmiş telefonlar** listesine "iPhone · Safari" gibi bir adla ekler.

### Local ve Managed

Aynı penceredeki **Bağlantı** seçimi telefonun bilgisayara nasıl ulaşacağını belirler. Seçim profile aittir: eşleşmiş telefonlar varken değiştirmek hepsini değiştirir.

| | Local | Managed |
|---|---|---|
| Nerede çalışır | Bilgisayarla aynı ağda ya da kendi VPN'inde (Tailscale, WireGuard) | Her ağdan |
| Arada ne var | Hiçbir şey: telefon doğrudan bilgisayara bağlanır | Bağlantıyı Obsidian Collective kurar; ikisi mümkün olduğunda doğrudan, olmazsa Collective'in TURN sunucusu üzerinden konuşur |
| Ne gerekir | Hiçbir şey | Bu profilde başlatılmış Cloud Sync ve sıfırdan büyük bir kredi bakiyesi |
| Ne tutar | Hiçbir şey | Yalnızca TURN'den geçen trafik, GB başına profilin kredi anahtarından düşer |

- **Managed'in maliyeti.** Telefonla bilgisayar doğrudan bağlanamazsa trafikleri şifreli olarak TURN'den geçer ve Collective'in GB başına trafik fiyatıyla ücretlenir. **Krediler** sekmesinde **Telefon bağlantısı trafiği** olarak görünür. Güncel fiyat Collective sayfasındadır. Cloud Sync ya da bakiye yoksa Managed kartında **Kurulumu başlat** çıkar, Managed'i seçmek de bunun yerine Cloud Sync kurulumunu açar. Ayrıntılar [Obsidian Collective](collective.md#mobil-bağlantılar) belgesindedir.
- **Managed durumu.** Pencere Managed kartının altında bağlantının hazır olup olmadığını ya da neden olmadığını söyler: bakiye bitti, Cloud Sync başlatılmamış, kredi anahtarı yenilendi ve bu profil yeni anahtarı henüz almadı, Collective'e ulaşılamıyor ya da aktarıcısına bu bilgisayardan ulaşılamıyor.
- **Local her zaman denenir.** Telefon her iki modda da bilgisayarın yerel adreslerini, varsa aktarıcıyla aynı anda dener ve hangisi önce cevap verirse onu kullanır. Böylece Managed kullanılamazken aynı ağdaki bir telefon yine bağlanır.
- **Adresler.** Kod, bilgisayarın bir telefonun arayabileceği bütün adreslerini taşır (geri döngü, yerel bağlantı ve çok noktaya yayın adresleri dışarıda kalır); her bağlantı da telefona bilgisayarın güncel adreslerini ve yollarını verir, telefon bunları saklar. Telefon uzaktayken bilgisayarın adresi değişirse telefonda **Kodu yeniden okut**'a dokun ve yeni bir kod okut: eşleşme kalır, yalnızca adres güncellenir.

### Birden fazla profil

Telefon aynı anda bir profili kullanır. Telefonun profil menüsündeki ya da kilit ekranındaki **Profil değiştir**, bilgisayardaki profilleri fotoğraf ve adlarıyla listeler. Başka bir profile geçmek her zaman o profilin şifresini ister; bilgisayar şifreyi, girişteki gibi yanlış şifrelerden sonraki beklemelerle doğrular. Telefon o profille henüz eşleşmemişse bilgisayar onu kod okutmadan eşler. Ayrıldığın profil bilgisayarda açık olsa da telefonda kilitli görünür ve telefona bildirim göndermez. Bilgisayardaki oturum değişmez.

## Telefondan neler yapabilirsin

Telefonda her sayfa çalışır: Kendi, Giden ve Gelen sekmeleriyle sohbet, Engram sayfaları, Görevler, Arşiv, Collective ve Hesap. Alttaki çubukta Sohbet, Görevler, Engram sayfaları, Arşiv ve Collective bulunur; üstteki **BlackShard nedir?** tanıtımı, kılavuzu, sıkça sorulanları ve Hakkında sekmesini açar.

- **Ağır işler**, örneğin bir ses, yüz ya da beden klonu veya bir DNA analizi telefondan başlar ve bilgisayarda çalışır; telefon ilerlemelerini izler.
- **Dosyalar.** Dosya seçmek telefonun kendi seçicisiyle olur: dosya bilgisayarda profilin bir hazırlık klasörüne yüklenir ve dosya yolu alan komutlar yalnızca oradan gelen dosyaları kabul eder; hazırlanan kopyalar telefonun bağlantısı kopunca silinir. Bir dosyayı kaydetmek onu telefona indirir. Fotoğraflar, kayıtlar ve videolar açtığında bilgisayardan akar.
- **Mikrofon ve kamera.** Kayıt telefonun mikrofonunu kullanır, yüz fotoğrafı telefonun kamerasıyla çekilebilir. Tarayıcı ilk seferde izin ister.
- **Bilgisayardaki klasörler.** Masaüstünün klasör seçici açtığı yerlerde (sohbet araçlarındaki bilgisayar çalışma alanı, bir tetikleyicinin klasörü) telefon, bilgisayardaki bir yol için bir metin alanı verir.
- **Kilitleme.** Profil menüsündeki **Kilitle** profili bilgisayarda kilitler. Yeniden açmak için şifresini telefona gir; bilgisayar doğrular ve profili açar.
- **Yeniden başlattıktan sonra.** BlackShard bilgisayarına giriş yaptığında başlar ve eşleşmiş telefonu olan bir profile kilitliyken de ulaşılabilir: telefon profil şifresini ister, bilgisayar doğrular ve profili açar. Sistemin anahtar zinciri kullanılamıyorsa kilidi bunun yerine bilgisayarda açarsın; Mobil cihaz bağla penceresi bunu söyler.
- **Uyku.** Eşleşmiş bir telefon varken bilgisayar boştayken uykuya geçmez; ekran yine kapanır ve kilitlenir, kapağı kapatmak ya da uyku seçmek yine uyutur.

## Bildirimler

- **Ne zaman.** Klonun sana kendiliğinden yazdığında ve onayını beklediğinde ya da sana bir soru sorduğunda. Bunlar Hesap sayfasının **Bildirimler** bölümündeki **Kendiliğinden yazdığında** ve **Senden onay ya da cevap beklediğinde** anahtarlarına uyar. Tetikleyiciler, yardımcılar ve Gelen konuşmalar telefona bildirim göndermez.
- **Açmak.** Telefon ilk bağlandıktan sonra **Bildirimlere izin ver** ile bir kez sorar. **İzin ver** sistemin kendi sorusunu açar; **Şimdi değil** soruyu geçer. Telefonda Hesap sayfasının **Bildirimler** bölümünün başındaki **Bu telefonda** satırı bildirimlerin açık olup olmadığını gösterir. Sisteme henüz sorulmadıysa ya da soru geçildiyse satırdaki **Bildirimlere izin ver** düğmesi yeniden sorar. İzin reddedildiyse tarayıcı bir daha sormaz; satır bu yüzden nereden açacağını söyler: iPhone ya da iPad'de **Ayarlar → Bildirimler → BlackShard → Bildirimlere İzin Ver**; Android'de ana ekrandan açtıysan BlackShard simgesine basılı tut → **Uygulama bilgileri** → **Bildirimler**; Android'de Chrome'da **⋮ → Ayarlar → Site ayarları → Bildirimler**, sonra uygulamanın adresi → **İzin ver**. Bildirimlere izin verip sayfaya döndüğünde telefon bilgisayara hemen kaydolur; olmazsa satır **Yeniden dene**'yi sunar.
- **Nasıl gider.** Her profilin kendi VAPID anahtarı vardır. Bilgisayar her bildirimi Web Push standardıyla (`aes128gcm`) şifreler ve doğrudan telefonunun bildirim servisine (Apple, Google ya da Mozilla) gönderir; arada BlackShard sunucusu yoktur.
- **Ne gerekir.** Bilgisayarın açık ve internete bağlı, profilin açık olması; telefonun o profile güvenmesi (şu an kullandığı profil olması) ve iPhone ya da iPad'de BlackShard'ın ana ekrandan açılmış olması. BlackShard önünde açıkken bildirim görünmez. Bildirime dokunmak sohbeti açar.

## Güvenlik

Tam tehdit modeli [Güvenlik](security.md#blackshard-mobile) belgesindedir; kısaca:

- **Uçtan uca şifreleme.** Bağlantı her iki modda da şifrelidir. libp2p'nin Noise el sıkışması onu eşleştirme kodundaki bilgisayar kimliğine bağlar, böylece aradaki hiçbir şey bilgisayar gibi davranamaz; Local modunda telefon ayrıca bilgisayarın sertifikasını koddaki özetle karşılaştırır. Bilgisayar yalnızca profilin **Eşleşmiş telefonlar** listesindeki telefonlara cevap verir; ötekiler `unpaired` alır.
- **Managed modunda Collective'in gördüğü.** Bilgisayar Collective'den libp2p kimliği ve profilin kredi anahtarıyla bir izin ister. Collective'in aktarıcısı telefonla bilgisayar arasındaki yalnızca şifreli kurulumu taşır; veri sonra WebRTC üzerinden, doğrudan ya da TURN'den uçtan uca şifreli akar. Collective'in sunucuları IP adreslerini, bağlantı zamanlarını ve faturalama için TURN trafiğinin miktarını görür, içeriği asla görmez. Telefon bilgisayara ulaşamadığında, sebebini sana söyleyebilmek için Collective'e bu bilgisayar için Managed'in kullanılabilir olup olmadığını sorar (`GET /v1/mobile/{peer}`).
- **Başkalarının gördüğü.** Managed modunda STUN sunucuları kendilerine sorulan adresleri görür. Bildirim servisi telefona bir bildirim gittiğini, ne zaman ve ne büyüklükte olduğunu görür, içeriğini görmez. Uygulamayı sunan web sitesi telefonun uygulamanın dosyalarını yüklediğini görür; eşleştirme kodunu hiç görmez, çünkü kod `#` sonrasında kalır ve telefon eşleşince adres çubuğundan silinir. Local modunda bağlantının kendisi hiçbir sunucudan geçmez.
- **Telefonun yapamadıkları.** Telefondan gelen çağrılar pencereninkilerle aynı komut kaydından, telefonun profiliyle işaretlenerek geçer. Dosyaları Finder'da ya da Gezgin'de göstermek (arşiv öğeleri, bir engram dosyası, uygulamanın kayıtları), masaüstü dosya pencereleri, giriş, çıkış ve profil oluşturma, uygulamadan çıkmak, güncelleme kurmak ve telefonları yönetmek (kod, mod, eşleşmeyi kaldırma, güvenlik duvarı) reddedilir. Telefon yalnızca profilinin klasöründeki dosyaları okuyabilir.
- **Telefonun sakladığı.** Tarayıcı deposunda eşleşme bilgileri ve cihaz anahtarı, service worker önbelleğinde uygulamanın kendi dosyaları. Kilidi açık bir telefon BlackShard'ı şifresiz açar; telefonunun ekran kilidini kullan.
- **Kaybolan telefon.** **Eşleşmiş telefonlar** altında **Eşleşmeyi kaldır**'a bas: telefon erişimini hemen kaybeder, açık bağlantıları kopar.

## Sürümler ve güncellemeler

- **Tek sürüm.** Telefon uygulamasının sürümü `package.json` içindeki `version` alanıdır, masaüstü uygulamasının taşıdığı numarayla aynıdır. Telefondaki Hakkında sekmesi onu gösterir; profil menüsünün altı da derlemeyle birlikte gösterir.
- **Nereden gelir.** Web sitesi iş akışı (`.github/workflows/pages.yml`), uygulamadaki bir değişiklik `main`'e her ulaştığında telefon uygulamasını `vite.mobile.config.ts` ile sitenin `m/` klasörüne derler. Yani web sitesi uygulamayı her zaman `main`'den sunar ve bu, kurduğun masaüstü sürümünün önünde olabilir.
- **Telefon nasıl güncellenir.** Uygulama her açıldığında ve ekrana her döndüğünde yeni sürüme bakar. Yeni sürüm hemen kurulur ve uygulama kendiliğinden yeniden yüklenir; bir alanda gönderilmemiş yazın varsa bekler. Her sürüm dosyalarını sürümün ve commit'in adını taşıyan bir önbellekte tutar, eski önbellek silinir.
- **Sürümler farklıysa.** Telefon bağlanırken sürümünü gönderir. Bilgisayar daha yeniyse telefon **Telefondaki uygulama güncelleniyor…** ekranını gösterir, en son uygulamayı alır ve masaüstünün her sürümü için bir kez yeniden yüklenir; web sitesi o sürümü henüz sunmuyorsa telefon elindeki sürümle devam eder. Telefon daha yeniyse **Masaüstü uygulamanı güncelle** ekranını gösterir ve bilgisayar güncellemeyi hemen aramaya başlar; hazır olunca bilgisayarda **Yeniden başlat ve güncelle** çıkar; güncellemeden sonra telefonda **Yeniden dene**'ye dokun. O masaüstü sürümü yayımlanana kadar telefon bu ekranda kalır. Masaüstünü güncellemek [Güncellemeler](updates.md) belgesinde anlatılır.

## Lisans

BlackShard Mobile, BlackShard'ın bir parçasıdır ve [Apache Lisansı 2.0](../../LICENSE) ile lisanslanır. Telefondaki Hakkında sekmesi lisansı gösterir, lisans metnine ve üçüncü taraf bildirimlerine bağlantı verir. Yalnızca telefon uygulamasının taşıdığı kütüphaneler (bağlantı için js-libp2p, kodu okumak için zxing-wasm ve jsQR) [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) dosyasında listelenir.

## Sınırlar

- Bilgisayarın açık ve uyanık olması, BlackShard'ın çalışması gerekir. Telefon verilerinin bir kopyasını tutmaz; bilgisayar kapalıyken hiçbir şey gösteremez.
- Telefon aynı anda bir profili kullanır.
- Eşleştirme, modu değiştirmek, eşleşmeyi kaldırmak, güvenlik duvarı izni, giriş ve profil oluşturma, uygulamadan çıkmak ve güncelleme kurmak bilgisayarda yapılır.
- Local modunda telefonun aynı ağda ya da aynı VPN'de olması gerekir. İki mod da UDP kullanır; UDP'yi tamamen engelleyen ağlarda telefon bağlanamayabilir.
- Managed için profilin kredi anahtarında Cloud Sync ve bakiye gerekir.
- iPhone ve iPad'de uygulama yalnızca ana ekrandan çalışır.
- Tarayıcının uygulamaya ait verilerini silmek ya da uygulamayı ana ekrandan kaldırmak eşleşmesini ve cihaz anahtarını siler. Telefon o zaman yeni bir kodla yeni bir telefon olarak yeniden eşleşir; eski kaydı **Eşleşmeyi kaldır** ile sil.

## Sorun giderme

| Telefonda | Ne yapmalı |
|---|---|
| **Bilgisayarına ulaşılamıyor** | Bilgisayarın açık ve uyanık, BlackShard'ın çalışıyor olduğundan emin ol. Local modunda telefonu aynı ağa ya da VPN'e al. Bilgisayardaki güvenlik duvarı telefonu engelliyorsa Mobil cihaz bağla penceresi bunu söyler: **Bağlantılara izin ver** sistemin kendi izin penceresini, **Güvenlik duvarı ayarları** ayarları açar; bir kurum gelen bağlantıları kapattıysa pencere **Managed bağlantıya geç**'i önerir. Sonra **Yeniden dene**'ye dokun. Bilgisayarın adresi değiştiyse **Kodu yeniden okut**'a dokun. |
| **Managed kullanılamıyor: bakiye bitti** | Collective sayfasından kredi yükle. Telefon bu arada yerel adresleri denemeye devam eder. |
| **Managed kullanılamıyor: Cloud Sync başlatılmamış** | Collective sayfasından Cloud Sync'i başlat. |
| **Managed kullanılamıyor: kredi anahtarı yenilendi** | Yeni kredi anahtarını bilgisayardaki bu profile gir. |
| **Bu QR kodu kullanılmış ya da süresi geçmiş** | Bilgisayarda Mobil cihaz bağla'yı aç ve yeni kodu okut. |
| **Bu bir BlackShard eşleştirme kodu değil** | Mobil cihaz bağla penceresindeki kodu okut. |
| **Kameraya erişilemedi** | Tarayıcının ayarlarından uygulamanın sitesine kamera izni ver. |
| **Bu telefonun eşleşmesi kaldırıldı** | Telefonun eşleşmesi bilgisayarda kaldırıldı. Yeniden eşleşmek için yeni bir kod okut. |
| **… kilitli** | Profilin şifresini gir. Bilgisayar, sistemin anahtar zincirinin kullanılamadığı bir yerde yeniden başladıysa kilidi bilgisayarda aç. Profilin şifresini değiştirmesi gerekiyorsa önce bilgisayarda değiştir. |
| **Masaüstü uygulamanı güncelle** | Telefon uygulaması masaüstünden daha yeni. Bilgisayar önerdiğinde yeniden başlatıp güncelle, sonra telefonda **Yeniden dene**'ye dokun. |
| **Önce ana ekrana ekle** (iPhone, iPad) | BlackShard'ı Safari'den değil, ana ekrandan aç. |
| Bildirim gelmiyor | Hesap sayfasındaki **Bildirimler** bölümünde **Bu telefonda** satırına bak ve söylediğini yap. Ayrıca Hesap sayfasındaki iki anahtarın açık olduğunu ve profilin bilgisayarda açık ve telefonun kullandığı profil olduğunu denetle. iPhone'da BlackShard'ı ana ekrandan aç. |

Telefon uygulaması üzerinde çalışmak için (tarayıcı önizlemesi, telefon düzeni denetimleri ve geliştirme tüneli) [Geliştirme](development.md#geliştirme-tüneliyle-telefon) belgesine bak.

## İlgili belgeler

- [Güvenlik](security.md#blackshard-mobile)
- [Obsidian Collective](collective.md#mobil-bağlantılar)
- [Mimari](architecture.md)
- [Güncellemeler](updates.md)
- [Engram World](../../world/README.md), engramının evi: dijital ikizine bir beden ve bir ev ([kullanım rehberi](../../world/docs/tr/user-guide.md))
