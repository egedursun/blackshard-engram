# Güvenlik

Türkçe · [English](../en/security.md)

Engram World, BlackShard'ın engramın işleri hakkında bildirdiklerini görür: özel hafıza içerebilen araç girdileri ve sonuçları, bir de evrende yaptığın sohbetler. Bu sayfa World'ün neye karşı, nasıl koruma sağladığını ve sınırların nerede olduğunu anlatır. Bir güvenlik açığı bildirmek için [Güvenlik açığı bildirmek](#güvenlik-açığı-bildirmek) bölümüne bak.

## İlkeler

- **Bu bilgisayarda.** Sunucu varsayılan olarak `127.0.0.1`'i dinler ve yalnızca BlackShard'la konuşur. Kayıtları veri klasöründeki kendi veritabanında kalır.
- **Kendi modeli, kendi hafızası yok.** World hiçbir model çalıştırmaz, kişilik ya da asıl hafıza tutmaz. Her cevap, giriş yapan kişinin kendi anahtarıyla, o anahtarın sınırları ve BlackShard'ın izinleri altında BlackShard'a giden bir istektir.
- **Her evren kendine ait.** Kendi anahtarıyla giren herkes kendi evrenini alır. Sorgular giriş yapılan evrenle sınırlıdır; bir kişinin etkinlik günlüğü ve sohbet geçmişi asla bir başkasının kayıtlarını döndürmez.
- **Günlükte içerik yok.** Günlükler olayları, kimlikleri ve sayıları kaydeder; mesaj metnini, araç sonuçlarını ya da anahtarları asla.
- **Şüphede reddet.** Bilinmeyen bir köken, bilinmeyen bir kanca çağıranı, daha yeni bir World'ün yaptığı veritabanı, World'ün kendisine ait olmayan bir güncelleme kaynağı ve imzası tutmayan bir güncelleme reddedilir.

## Tehdit modeli

| Kapsamda | Kapsam dışında |
|---|---|
| Aynı bilgisayardaki bir tarayıcıda açık bir web sayfasının yerel sunucuyu okumaya ya da yönlendirmeye çalışması | Bilgisayarda ya da işletim sistemi hesabında yönetici erişimi olan bir saldırgan |
| Aynı bilgisayardaki başka birinin sunucu üzerinden bir başkasının evrenine ulaşması | Bilgisayarda zaten çalışan kötü amaçlı yazılım |
| Bilgisayardaki bir sürecin kendini BlackShard gibi gösterip kanca göndermesi | BlackShard'daki ya da orada seçtiğin sohbet sağlayıcısındaki zayıflıklar |
| HTTP API'ye, WebSocket'e ya da kancalara aşırı büyük, bozuk ya da yağmur gibi yağan girdiler | Kilidi açık, oturumu açık bir bilgisayara fiziksel erişim |
| Kurcalanmış bir güncelleme paketi ya da güncelleme kaynağı | BlackShard API anahtarını zaten ele geçirmiş biri |

## Giriş ve anahtarlar

- **Parola yok.** BlackShard'ın Sohbet ayarları → API ve MCP → Anahtarlar bölümünde oluşturduğun bir BlackShard API anahtarıyla girersin. BlackShard profil şifren hiç sorulmaz.
- **BlackShard denetler.** Sunucu her anahtarı girişte BlackShard'a sorar (`GET /v1/models`); World'ün o anahtarla yaptığı her istekte de BlackShard onu yeniden denetler. Süresi dolmuş, iptal edilmiş ya da taşınmış bir anahtar reddedilir ve giriş ekranı nedenini söyler.
- **Mühürlü saklanır.** Anahtarlar, hiçbir ekran açık değilken de engram uyanıp çalışabilsin diye saklanır. Her biri 32 baytlık bir ana anahtar altında AES-256-GCM ile (her mühürde 12 baytlık rastgele bir nonce) mühürlenir ve SHA-256 özetiyle bulunur.
- **Ana anahtar.** Sürüm derlemeleri onu sistem anahtar zincirinde tutar ("Engram World" hizmeti, her veri klasörü için bir kayıt). Yerel derlemeler imzasızdır ve anahtar zincirine hiç dokunmaz: onu veri klasöründeki `master.key` dosyasında (izin 0600) tutar; Secret Service olmayan Linux'taki bir sürüm derlemesi de öyle. World mühürlü verinin üstüne asla yeni bir ana anahtar üretmez; anahtar zincirindeki kayıt kaybolursa anahtarlarını sessizce kaybetmek yerine durur ve bunu söyler.
- **Ekranında.** Masaüstü uygulaması anahtarını her bağlantı için anahtar zincirinde; yerel derlemelerde ve Secret Service olmayan Linux'ta ise `screen-keys.json` dosyasında (ana anahtarla mühürlü, izin 0600) hatırlar ve bir dahaki sefere sessizce girer. Bağlantının BlackShard profilinde oturum kapalıyken anahtar silinmez: giriş ekranı bunu söyler ve profil açılınca birkaç saniye içinde kendiliğinden girer. Tarayıcı onu yalnızca oturum boyunca tutar.
- **Sınır.** Bir adresten 60 saniye içinde beş başarısız giriş `429` ile reddedilir.

## Oturumlar ve yerel sunucu

- **Çerez.** Başarılı bir giriş `engram_world` çerezini koyar: `HttpOnly`, `SameSite=Strict` ve TLS ile `Secure`. Oturumlar bellekte yaşar: yeniden başlatma hepsini bitirir; 7 gün kullanılmayan oturum biter.
- **Köken ve host denetimi.** Her `/api` yolu ve WebSocket, sunucunun kendisininki dışındaki bir `Origin`'i ve TLS yokken aynı porttaki bir geri döngü adı dışındaki bir `Host`'u reddeder. Bu, başka web sayfalarının oturumu açık tarayıcını sunucuya karşı kullanmasını engeller ve DNS yeniden bağlamayı boşa çıkarır. CORS başlığı gönderilmez.
- **Dinleme.** Masaüstü uygulaması her zaman `127.0.0.1`'e bağlanır. Tek başına çalışan sunucu başka bir adrese yalnızca bir TLS sertifikası ve anahtarıyla bağlanır (`--tls-cert`, `--tls-key`). World'e başka bir bilgisayardan ulaşmak, kendi ağın ve sertifikanla senin kuracağın bir şeydir.
- **Bağlantı sınırları.** Aynı anda en fazla 512 bağlantı; bir isteğin başlığı 15, TLS el sıkışması 10 saniye içinde gelmelidir.

## Kurulum API'si

Bağlantı eklemek, değiştirmek ya da kaldırmak aynı anda üç şey ister: bu bilgisayardan (geri döngüden) gelen bir istek, `x-engram-world-admin` başlığında yönetici belirteci ve köken denetimi. Belirteç, veri klasöründeki `admin.token` dosyasında (izin 0600) 64 onaltılık karakterdir ve sabit sürede karşılaştırılır. Masaüstü uygulaması onu yalnızca kendi penceresine verir; bir tarayıcı sekmesi onu hiç görmez.

## Kancalar

- BlackShard iş ve araç adımlarını World'ün `/mcp` ucuna, her bağlantıya özel bir gizli değerle, `Authorization: Bearer <gizli>` olarak bildirir. World yalnızca gizli değerin SHA-256 özetini tutar. Onu bilmeyen bir çağıran `401` alır ve günlüğe bir not düşer.
- `/mcp`, `Origin` başlığı taşıyan her isteği reddeder; böylece bir tarayıcı onu çağıramaz.
- Gizli değer, bağlantı oluşturulurken ya da yenilenirken bir kez gösterilir. Yenilemek eskisini hemen geçersiz kılar.
- Olaylar tekrar edilebilir: aynı kimlikle yeniden gelen bir olay iki kez iş yapmaz, saklanan cevabı alır.
- BlackShard'ı beden yürürken bekletebilen tek kanca `hook_tool_start`'tır. Diğerleri bir saniye içinde cevaplanır ya da boş cevap alır; World BlackShard'ın işlerini asla tıkayamaz.
- World'ün kendi sohbetleri, uyanmaları ve robot raporları BlackShard'ın kendiliğinden yazma araçlarını kullanamaz; robotlar uyanma ayarlarını değiştiremez.

## Girdi sınırları

| Girdi | Sınır |
|---|---|
| API istek gövdesi | 1 MiB |
| Ek | Her biri 45 MiB, mesaj başına 10 |
| Dikte kaydı | 25 MiB, 120 saniye |
| MCP isteği | 64 MiB |
| WebSocket çerçevesi | 4 MiB |
| Mesaj | 200.000 karakter |
| Sohbet adı | 200 karakter |
| Bağlantı adı | 60 karakter |
| API anahtarı | 4096 karakter |
| Engram fotoğrafı | 2 MiB; ilk baytlarına göre JPEG, PNG ya da WebP |
| Akan cevap | Satır başına 8 MiB, toplam 32 MiB; 120 saniyede akış açılmazsa ya da 60 saniye takılırsa biter |

Ekranın fotoğrafları gerektiğinde dönüştürür (HEIC, TIFF, AVIF ve BMP) ve büyükleri yüklemeden önce küçültür; sunucu da her yüklemenin türünü ilk baytlarından denetler. Evren başına saklanan dosyalar için bir üst sınır, kontrolden çıkmış kullanıma karşı korur.

## Diskteki veriler

- **Veri klasörü** (uygulama veri klasöründeki `engram-world`) yalnızca senin kullanıcın için oluşturulur (0700), dosyaları 0600'dür.
- **Veritabanı** WAL kipinde SQLite'tır. Mesaj metinleri sıkıştırılır, şifrelenmez; onları klasörün izinleri korur, BlackShard'ın kendi verilerinde olduğu gibi. API anahtarları ve gizli değerler yukarıda anlatıldığı gibi mühürlenir ya da özetlenir.
- **Yedekler.** Günde bir `VACUUM INTO` kopyası (`world.db.daily.bak`) ve her geçişten önce bir kopya (son üçü tutulur). Veritabanının yanında, aynı izinlerle dururlar.
- **Daha yeni veri.** Daha yeni bir World'ün yaptığı veritabanı reddedilir ve olduğu gibi bırakılır; böylece eski bir sürüm ona zarar veremez.
- **Silme.** Bir sohbeti silmek eklerini, cevaplarındaki dosyaları ve özetini kaldırır. Etkinlik günlüğünü temizlemek kayıtlarını kaldırır. Bunların hiçbiri BlackShard'ın hafızasına dokunmaz.

## Sunucudan ne çıkar

- **BlackShard'a:** sohbetler, uyanmalar, özetler ve robot raporları, senin anahtarınla istek olarak; bir de profilin adını, doğum tarihini, cinsiyetini, dilini ve fotoğrafını okumak.
- **Ekranına:** yalnızca kendi evrenin. Engramın fotoğrafı yalnızca o bağlantıya girmiş bir ekrana ya da güvenilir yerel bir çağırana, korumalı alan CSP'siyle gider. Doğum tarihi sunucudan hiç çıkmaz; ekranlar yalnızca yaşı alır.
- **İnternete:** sunucudan hiçbir şey. Masaüstü uygulaması sürüm derlemelerinde World'ün GitHub'daki kendi güncelleme kaynağına bakar.

## Masaüstü uygulaması

- **Sabit içerik güvenliği politikası.** Betikler yalnızca uygulamanın kendisinden, bağlantılar yalnızca uygulamaya ve yerel sunucuya. Politika `world/desktop/tauri.conf.json` dosyasındadır.
- **Bağlantılar.** Evrenin kendi sayfaları uygulamada kalır. Diğer `http`, `https` ve `mailto` bağlantıları sistem tarayıcısında açılır; başka her şema reddedilir.
- **Dar köprü.** Ekran, yalnızca uygulamanın kendi kökenlerinden, küçük bir uygulama komutu kümesini çağırabilir (anahtarlar, bildirimler, yönetici belirteci, dil, oturum açılışında başlatma, BlackShard'ı öne getirme).
- **İndirmeler** hiçbir şeyin üstüne yazmadan İndirilenler klasörüne gider.
- **Güncellemeler** World'ün kendi güncelleyici anahtarıyla imzalanır ve kurulmadan önce denetlenir; bkz. [Güncellemeler ve sürümler](updates.md).

## Güvenlik açığı bildirmek

Güvenlik sorunlarını herkese açık bir konu açarak değil, deponun [SECURITY.md](../../../SECURITY.md) dosyasında anlatıldığı gibi gizlice bildir. World sürümünü (Engram World Hakkında'da yazar), ne yaptığını ve ne olduğunu ekle.
