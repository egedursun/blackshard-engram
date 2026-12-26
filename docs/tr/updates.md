# Güncellemeler

Türkçe · [English](../en/updates.md)

BlackShard kendini Tauri'nin resmî güncelleyicisiyle (`tauri-plugin-updater`) günceller. Bu sayfa uygulamanın yeni sürüme ne zaman baktığını, bir paketin nasıl doğrulanıp kurulduğunu, hangi kurulumların kendini güncelleyebildiğini, kurumların güncellemeyi nasıl yönettiğini ve sürümlerin uygulamanın okuduğu dosyayı nasıl yayımladığını anlatır.

## Kullanıcının gördüğü

- Uygulama açıldıktan 1 dakika sonra, sonra açık kaldığı sürece 6 saatte bir denetler. Collective bu sürümün eski olduğunu söylediğinde ve eşleşmiş bir telefon masaüstünden daha yeni bir sürüm çalıştırdığını bildirdiğinde de hemen denetler.
- Yeni sürüm arka planda iner. Hazır olunca bir bildirim sürümü, sürüm notlarını, **Yeniden başlat ve güncelle** ve **Sonra** seçeneklerini gösterir. Sonra bildirimi gizler; paket uygulama kapanırken, uygulama başka bir yolla kapandıysa bir sonraki açılışta kurulur.
- Uzun bir iş sürerken hiçbir şey kurulmaz: Engrave, bir model ya da motor indirmesi, ses, yüz ya da beden klonu üretimi, konuşan yüz, bir içe aktarma (yaşantılar, engram, medya analizi), görsel ya da şarkı üretimi veya DNA analizi. Bildirim işi adıyla söyler ve iş bitince yeniden başlatmayı yeniden sunar. Bu işler sürerken indirme devam edebilir.
- Hakkında sekmesindeki **Güncellemeler** satırı son denetimi, indirirken bir ilerleme çubuğunu, paket hazırsa yeniden başlatma düğmesini ve **Güncellemeleri denetle** düğmesini gösterir.
- Bu bilgisayardaki veriler daha yeni bir sürümle kaydedildiğinde açılan ekrandaki **Şimdi güncelle** düğmesi akışın tamamını çalıştırır ve yeni sürümle yeniden açılır.
- Arka plandaki hatalar (çevrimdışı olmak, sunucunun yanıt vermemesi, diskte yer kalmaması, bozuk bir imza) sessiz kalır. Yalnızca kullanıcı istediğinde, Güncellemeler satırından, **Yeniden başlat ve güncelle**'den ya da **Şimdi güncelle**'den, yeniden deneme seçeneğiyle anlatılır.

## İmzalar

Her güncelleme paketi BlackShard'ın güncelleyici anahtarıyla imzalanır (`tauri signer` üzerinden minisign). Açık anahtar `src-tauri/tauri.conf.json` içinde `plugins.updater.pubkey` altındadır; gizli anahtar ve parolası `TAURI_SIGNING_PRIVATE_KEY` ve `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` depo gizli değişkenleridir.

- `requireSignedVersion` açıktır: `latest.json`'daki sürüm imzaya bağlanmış sürümle aynı olmalıdır; böylece değiştirilmiş bir dosya yeni bir sürüm numarasını eski bir paketle eşleştiremez.
- Paket indirildikten sonra, sonraya saklanmadan önce ve kurulmadan hemen önce yeniden doğrulanır. Doğrulanamayan paket silinir, hiçbir zaman kurulmaz.
- Apple ve Windows kod imzası ayrıdır; güncelleme için gerekmez.

## Hangi kurulumlar kendini günceller

| Kurulum | Kendini günceller | Onun yerine |
|---|---|---|
| macOS uygulaması (`.dmg`'den ya da zip'li `.app`'ten) | evet | |
| Windows kurulumu (NSIS `-setup.exe`) | evet, pasif kipte, sonra yeniden açılır | |
| Linux AppImage | evet, AppImage dosyası yenilenir | |
| Windows `.msi`, Windows taşınabilir zip | hayır | "Yeni sürüm var" ve sürüm sayfasını açan bir düğme |
| Linux `.deb`, `.rpm`, taşınabilir tar.gz | hayır | aynısı |

Uygulama bunları Tauri'nin her pakete yazdığı paket türünden (`tauri::utils::platform::bundle_type`), AppImage için ayrıca AppImage çalışma ortamının verdiği `APPIMAGE` değişkeninden ayırır. Taşınabilir arşivdeki çıplak programın paket türü yoktur.

## Kurumlar

Güncelleme adresi Collective adresiyle aynı sırayı izler: önce kurumun verdiği ortam değişkeni, sonra derleme varsayılanı.

| Değişken | Etkisi |
|---|---|
| `BLACKSHARD_UPDATES=off` | Güncellemeyi tamamen kapatır: denetim, indirme ve kurulum yapılmaz, önceden saklanmış bir paket silinir. Güncellemeler satırı ve güncelleme ekranları güncellemeleri kurumun yönettiğini söyler. Başka her değer güncellemeyi açık bırakır. |
| `BLACKSHARD_UPDATE_URL` | Kurumun kendi `latest.json` adresi. Buradan gelen paketler de aynı açık anahtarla doğrulanır; yani kurum BlackShard'ın imzalı paketlerini yansıtır, kendi paketini imzalayamaz. Adres `https://` olmalıdır (yerel yansılar ve testler için `http://127.0.0.1`, `localhost` ya da `[::1]` kabul edilir). Geçersiz adres Güncellemeler satırında böyle anlatılır. |
| hiçbiri | Derleme varsayılanı: derlemede verilen `BLACKSHARD_DEFAULT_UPDATE_URL`. Resmî sürümler `https://github.com/egedursun/blackshard-engram/releases/latest/download/latest.json` kullanır. Bu değer olmadan derlenenler, örneğin geliştirici sürümleri, kendini güncellemez; Güncellemeler satırı ve güncelleme ekranı derlemede güncelleme adresi olmadığını söyler. |

Adres kurumun kendi adresiyse, kendini güncelleyemeyen bir paketin "Yeni sürüm var" bildirimi BlackShard'ın sürüm sayfasını açmak yerine BT ekibine başvurmayı söyler.

## Nerede ne tutulur

Veri klasöründe `updates/` altında:

| Dosya | İçerik |
|---|---|
| `pending.bin` | Kurulmayı bekleyen, doğrulanmış paket. |
| `pending.json` | Paketin geldiği `latest.json`; bir sonraki açılışta paketi geri yüklemek ve doğrulamak için. |
| `state.json` | `lastCheck` (milisaniye) ve `lastFailure`. |

## Veritabanı göçünden önceki görüntü

Yeni sürüm ilk açılışta bir veritabanını (profil veritabanı ya da profil listesi) göç ettirmeden önce onun anlık görüntüsünü `VACUUM INTO` ile yanına alır: `blackshard.db.before-update`. Göç ya da ardından gelen veri doldurma bozulursa veritabanı bu görüntüden olduğu gibi geri konur ve uygulama hatayı gösterir; veri bir önceki sürümdeki hâlinde kalır. Yalnızca son görüntü tutulur, bir sonraki güncellemede yenisiyle değişir. Görüntü dışa aktarıma ve Cloud Sync'e girmez. Görüntü, eksik bir adım olduğu her durumda alınır; geç gelen küçük numaralı bir adım tek başına eksik olduğunda da. Yeni bir veritabanı ve bütün adımları uygulanmış bir veritabanı için görüntü alınmaz.

## Sürümler

Sürüm iş akışı (`.github/workflows/release.yml`) imza anahtarı tanımlıysa güncelleme paketlerini de üretir: derlemeye `src-tauri/tauri.updater.conf.json` (`bundle.createUpdaterArtifacts: true`) dosyasını ekler ve anahtarı `tauri build`'e verir; her paket sürümüyle birlikte imzalanır. Etiketli bir derleme anahtar yoksa durur. Gizli değişkene erişemeyen pull request derlemeleri güncelleme paketlerini atlar ve bütün kurulum dosyalarını yine üretir.

tauri-action paketleri ve `.sig` dosyalarını kurulum dosyalarıyla birlikte yükler ve `latest.json` yazar (`includeUpdaterJson`, MSI yerine NSIS). Son iş, **Assemble and check the updater manifest**, `latest.json`'ı üç platformun imzalı paketlerinden tek bir yerde yeniden yazar; böylece paralel derlemeler birbirinin satırını ezemez. Sürüm notlarını `CHANGELOG.md`'deki o sürümün bölümünden alır ve bir platform eksikse başarısız olur. Dosyada `darwin-aarch64` ve `darwin-aarch64-app`, `windows-x86_64` ve `windows-x86_64-nsis`, `linux-x86_64` ve `linux-x86_64-appimage` bulunur; hepsi etiketli sürümü gösterir. `latest/download/latest.json` ancak taslak sürüm yayımlandıktan sonra çözülür.

`scripts/release/updater-manifest.mjs` yerel bir paket klasörü için de dosya yazar (`--dir`, `--base`, `--out`); uçtan uca denetim bir sürümü eski bir derlemeye böyle sunar.

## Testler

- `src-tauri/src/updater/`: duraklatılmış saatle zamanlama (ilk denetim, düzenli denetimler, anında tetikleme), ortam değişkeni sırası, durum makinesi (indirme, hazır, ertelenmiş, bir işi beklemek, yalnızca istenince gösterilen hatalar), paket türleri ve bir test anahtarıyla yerel sunucuya karşı gerçek denetimler: imzalı paket saklanır, değiştirilmiş ya da başka bir sürümle duyurulmuş paket reddedilir, saklanan paket açılışta yalnızca imzası geçerliyse geri yüklenir.
- `src/components/update-notice.test.tsx`, `src/components/update-row.test.tsx` ve `src/app.integration.test.tsx`: her durum Türkçe ve İngilizce.
- Sürüm iş akışındaki **Updater end to end** işi (pull request'ler ve elle çalıştırmalar) tek kullanımlık bir anahtar ve bir test kimliğiyle Linux (AppImage), Windows (NSIS) ve macOS (app) için N ve N+1 sürümlerini derler, N+1'i `scripts/release/updater-e2e.mjs` ile yerel bir sunucudan sunar ve şunları denetler: değiştirilmiş paket reddedilir ve saklanmaz; N kapanırken N+1'i kurar (Linux, macOS); zorla kapatılan uygulamanın bıraktığı paket bir sonraki açılışta kurulur ve uygulama N+1 olarak yeniden açılır. Windows'ta uygulamayı ekransız ortamda düzgünce kapatmanın yolu yok (pencereyi kapatmak onu tepside bırakır); kapanırken kurma yolu orada da aynı koddur ama orada sürülmez.
