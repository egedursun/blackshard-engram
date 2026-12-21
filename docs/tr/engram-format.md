# Engram formatı

Engram, bir kullanıcının BlackShard'a kattığı her şeyi içeren `.blackshard` uzantılı tek bir dosyadır. Dışa aktarırken belirlenen bir dosya şifresiyle şifrelenir, sıkıştırılır ve parça parça doğrulanır; böylece her yerde saklanabilir ve bilgisayarlar arasında taşınabilir. Uygulaması `src-tauri/src/engram.rs` dosyasındadır.

## Katmanlar

```
.blackshard dosyası
└── başlık (57 bayt, açık metin)
└── şifreli akış (XChaCha20-Poly1305, 1 MiB'lık parçalar)
    └── zstd akışı (seviye 3)
        └── tar arşivi
            ├── manifest.json
            ├── profile.db
            ├── files/…
            └── made/…
```

## Başlık

Tüm tamsayılar little-endian'dır.

| Konum | Boyut | Alan | Değer |
|---|---|---|---|
| 0 | 8 | Sihirli değer | ASCII olarak `BSENGRAM` |
| 8 | 2 | Format sürümü | `3` |
| 10 | 4 | Argon2id bellek maliyeti (KiB) | `262144` (256 MiB) |
| 14 | 4 | Argon2id geçiş sayısı | `3` |
| 18 | 4 | Argon2id şerit sayısı | `1` |
| 22 | 16 | Tuz | Rastgele |
| 38 | 19 | Nonce öneki | Rastgele |

## Şifreleme

- **Anahtar.** `anahtar = Argon2id(şifre, tuz, m, t, p)`, sürüm 0x13, 32 bayt; maliyet parametreleri başlıktan alınır. İçe aktarırken bu parametreler sınırlandırılır (en fazla 1 GiB bellek, 16 geçiş ve 16 şerit); böylece özel hazırlanmış bir dosya bilgisayarı tüketemez.
- **Akış.** Sıkıştırılmış arşiv 1 MiB'lık açık metin parçalarına bölünür. Her parça XChaCha20-Poly1305 ile 24 baytlık bir nonce kullanılarak mühürlenir: 19 baytlık önek, 4 baytlık big-endian parça sayacı ve son parçada `1`, diğerlerinde `0` olan bir son bayt. Mühürlenmiş her parça, şifreli metin ve ardından gelen 16 baytlık etiketten oluşur.
- **İlişkili veri.** 57 baytlık başlığın tamamı her parçayla birlikte doğrulanır; başlıktaki herhangi bir alanın değiştirilmesi şifre çözmeyi bozar.
- **Bütünlük.** Parçaların yeri değiştirilirse, parça atılırsa, dosya kesilirse ya da sonuna ekleme yapılırsa fark edilir: sayaç her parçanın yerini sabitler ve son bayrağı yalnızca son parça taşır. Yanlış şifre ilk parçada başarısız olur.

Bu yapı, çevrimiçi kimlik doğrulamalı şifreleme için STREAM kalıbını izler.

## Arşivin içeriği

| Girdi | İçerik |
|---|---|
| `manifest.json` | Her zaman ilk girdidir, en fazla 1 MiB. Engramı tanımlar (aşağıya bakın). |
| `profile.db` | Uygulama çalışmaya devam ederken `VACUUM INTO` ile alınmış, tutarlı bir veritabanı kopyası. |
| `files/<yol>` | Kullanıcı klasöründeki her şey: kayıtlar, fotoğraflar, profil fotoğrafı, ses ve yüz dosyaları, sohbet ekleri ve videoların ile kayıtların arama öznitelikleri (`media-features/`, `chat/memory-features/`). Canlı veritabanı dosyaları ve API ağ geçidi klasörü hariç tutulur. |
| `made/<kimlik>/<ad>` | Klonun çalışma klasöründe oluşturduğu ve Yapıtlar'da listelenen her dosya ya da klasör, kaydının kimliği altında. Klasörler boş alt klasörleriyle birlikte bütün olarak gelir. Dosyası artık olmayan öğeler alınmaz. |

### Manifest

```json
{
  "format": 3,
  "appVersion": "0.1.0",
  "dbVersion": 20,
  "exportedAt": 1764850000000,
  "profileId": "5f0c2a9e8b7d4c13a6e1f4b2d9c8a7e6",
  "name": "Deniz Leyla Aksu",
  "birthDate": "1988-11-17",
  "createdAt": 1764000000000,
  "language": "tr",
  "gender": "female",
  "credentials": { "kdf": "argon2id-v19-m65536-t3-p1", "salt": "…", "nonce": "…", "wrapped": "…" },
  "ancestors": ["a1b2c3d4e5f60718293a4b5c6d7e8f90"],
  "stats": { "answers": 1400, "memories": 1000, "writings": 0, "experiences": 0, "photos": 0, "chats": 0, "voice": false, "face": false, "bytes": 14680064, "files": 0 }
}
```

`credentials`, kullanıcının veri anahtarının dışa aktarırken dosya şifresiyle yeniden sarılmış hâlidir. İçe aktarma, API anahtarları gibi şifreli gizli bilgileri bununla açar; böylece yeni profil hiçbir şeyi yeniden girmeden onları korur. Ardından yeni profil kendi veri anahtarını alır ve bu anahtarı hiçbir zaman taşımaz.

`ancestors`, kaynak profilin ata zinciridir: doğrudan ebeveyninden en eski atasına kadar. İçe aktarılan profilin zinciri, kaynağın kimliği ve ardından bu listedir. Format 3'ten önceki engramlarda zincir yoktur ve boş sayılır.

Profilin kimlik anahtar çifti hiçbir zaman engrama yazılmaz.

## Dışa aktarma

1. Anlık görüntü al: kullanıcının dosyalarını geçici bir klasöre sabit bağlantıyla (ya da kopyalayarak) yerleştir ve veritabanını `VACUUM INTO` ile yaz; dışa aktarma uygulamayı asla kilitlemez.
   Kişi klondan sonrasını da dahil etmeyi seçmediyse veritabanı kopyası, kişi klonlandıktan sonra klonun yaşadığı her şeyden (sohbetler ve mesajları, klondan sonraki tablolar, gönderilenler, yapıtlar, çizimler, şarkılar, Collective konuşmaları) boşaltılır ve `chat/` klasörü dışarıda bırakılır. Üslup etiketleri ve profilleri (`style_labels`, `style_profiles`) yalnızca engramdan türediği için her durumda kalır.
2. Hesap şifresini doğrula, dosya şifresinin şifre kurallarına uyduğunu denetle ve veri anahtarını dosya şifresiyle yeniden sar.
3. Hedefte tahmini boyut ve bir pay kadar boş alan olduğunu denetle.
4. `manifest.json`, `profile.db`, `files/` ve `made/` girdilerini tar, zstd ve dosya şifresiyle anahtarlanan mühürleyiciden geçirerek hedefin yanındaki geçici bir dosyaya yaz.
5. Bitmiş dosyayı dosya şifresiyle yeniden aç ve baştan sona oku; her girdiyi ve girdi sayısını denetle. Dosya ancak bundan sonra yerine taşınır; doğrulanamayan dosya silinir.
6. Genel bakış sayfasının ve beynin gösterdiği dışa aktarma zamanını kaydet.

İlerleme `engram://progress` olayıyla bildirilir ve dışa aktarma her an iptal edilebilir.

## İçe aktarma

1. Dosya şifresiyle şifreyi çöz ve `manifest.json` dosyasını oku. Dosya engram değilse, daha yeni bir format ya da veritabanı sürümüyle oluşturulduysa veya kimliği, ata kimlikleri, adı ya da tarihleri geçersizse reddet.
2. `credentials` içindeki sarılmış veri anahtarını aynı şifreyle aç. Engram her zaman yeni bir profil olarak eklendiği için seçilecek bir şey yoktur; bu bilgisayarda kaynak profil varsa olduğu gibi kalır.
3. Geçici bir klasöre çıkar. Yalnızca `files/` altındaki normal dosyalar, `made/<kimlik>/` altındaki dosya ve klasörler, `profile.db` ve manifest kabul edilir; mutlak yollar, `..` bileşenleri, bağlantılar ve yinelenen girdiler reddedilir; toplam boyut ve dosya sayısı, manifestte bildirilenden bir payı aşamaz ve her klasör girdisi de bu paydan düşer. Dışa aktarmanın bilgisayarda bıraktığı klasörlerin (`engines`, `bifrost`, `sync`, `specter-work`, `dna/work`, `dna/incoming`) girdileri, harf büyüklüğü ne olursa olsun atlanır.
4. Veritabanını denetle: `PRAGMA integrity_check` başarılı olmalı, tetikleyici ya da görünüm içermemeli ve şema sürümü uygulamanınkinden yeni olmamalıdır. Ardından güncel sürüme geçir.
5. Klonun oluşturduklarını geri koy. Kayıtlı dosyası hâlâ yerinde ve içeriği aynı olan öğeye (aynı bilgisayar) dokunulmaz. Diğerleri, engramın kendi ayarlarında yazan klasöre değil varsayılan çalışma klasörüne (`Belgeler/BlackShard`), ad doluysa boş bir adla konur ve kaydı yeni yere güncellenir. Öğesi gelmeyen kayıtlar silinir.
6. Bu bilgisayarda bir şey çalıştırabilecek ya da onu başkalarına açabilecek her şeyi, Specter'ların kapalı gelmesi gibi kapat: API ve MCP sunucusu ile yerel ağ erişimi, her API anahtarı (süresi dolmuş sayılır), bilgisayar araçları (kabuk, dosyalar ve ekran kapanır, izin modu her adımda sormaya döner, korumalı alandaki ağ kapanır ve çalışma klasörü `Belgeler/BlackShard` olur), kişinin eklediği her MCP sunucusu ve her tetikleyici (duraklatılır). Kalıcı izinler korunur ama sayılır. Neyin kapatıldığı ilk girişten sonra bir kez, her birinin nereden yeniden açılacağıyla birlikte gösterilir.
7. Yeni profile yeni bir kimlik, yeni bir veri anahtarı ve yeni bir kimlik anahtar çifti ver; her gizli bilgiyi yeni veri anahtarıyla yeniden şifrele ve anahtarı, yeni profilin şifresi olan dosya şifresiyle sar. Ata zinciri, kaynağın kimliği ve ardından manifestteki `ancestors` listesidir. Ad doluysa sonuna ` (2)` eklenir. Profili kaydet ve klasörü yerine taşı.

Yarıda kalan bir dışa ya da içe aktarımdan kalan geçici klasörler bir sonraki açılışta silinir.

## Uyumluluk

Format sürümü yalnızca yukarıdaki düzen değiştiğinde değişir. Format 2 `made/` girdilerini ekledi. Format 3 dosyayı kendi dosya şifresiyle kilitler ve `ancestors` alanını ekler; eski engramlarda dosya şifresi, dışa aktarıldığı günkü hesap şifresidir. Yeni uygulamalar eski engramları içe aktarır; eski uygulamalar ise daha yeni bir format ya da veritabanı sürümüyle oluşturulmuş engramları tahmin yürütmek yerine reddeder.
