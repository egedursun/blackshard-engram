# Güncellemeler ve sürümler

Türkçe · [English](../en/updates.md)

Engram World, BlackShard'dan ayrı olarak sürümlenir, yayımlanır ve güncellenir: kendi sürüm numarası, kendi değişiklik günlüğü, kendi etiketleri, kendi imza anahtarı ve kendi güncelleme kaynağı vardır. Bu sayfa sürümlerin nasıl numaralandığını ve birbiriyle uyumlu tutulduğunu, değişiklik günlüğünü, bir sürümün nasıl yayımlandığını, uygulamanın yeni sürümü nasıl bulup kurduğunu ve onunla birlikte gelen lisansları anlatır.

> World'ün henüz herkese açık bir sürümü yok. Bugün kaynaktan derlenir (bkz. [README](../../README.md#installation)). İlk herkese açık sürüm 0.1.0 olacak.

## Sürümler

World [Anlamsal Sürümleme](https://semver.org/lang/tr/)'yi izler: `MAJOR.MINOR.PATCH`, istenirse `0.1.0-beta.1` gibi bir ön sürüm ekiyle. Ana sürüm 0 iken bir küçük sürüm davranışı değiştirebilir.

### Tek doğruluk kaynağı

Sürüm bir kez, `world/package.json`'a yazılır. Geri kalan her şey onu izler:

| Nerede | Nasıl izler |
|---|---|
| `world/desktop/tauri.conf.json` | `"version": "../package.json"`; paketler, kurulum dosyaları ve güncelleyici onu oradan okur. |
| `world/package-lock.json` | `npm version` yazar. |
| `world/server/Cargo.toml`, `world/desktop/Cargo.toml` ve iki `Cargo.lock` dosyası | `npm version`'ın `version` betiği aracılığıyla kendiliğinden çalıştırdığı `desktop/release/version.mjs sync` yazar. Sunucunun sürümü kullanıcı ajanına (`engram-world/<sürüm>`) ve MCP sunucu bilgisine girer. |
| Ekran | Engram World Hakkında, `package.json`'daki sürümü gösterir. |
| Masaüstü uygulaması | Hakkında penceresi, güncelleme teklifi ("sende … var") ve "En son sürüm sende kurulu" mesajı paketin sürümünü okur. |

Sürümü değiştirmek için `world/` içinde çalıştır:

```bash
npm version 0.1.0 --no-git-tag-version
```

`node desktop/release/version.mjs check`, `package.json`'la uyuşmayan her yeri listeler; biri bile uyuşmazsa ya da sürüm SemVer değilse başarısız olur. `npm run desktop:release` aynı denetimi çalıştırır ve uyuşmayan sürümlerden sürüm derlemesi yapmayı reddeder; `desktop/release/version.test.mjs` de depoyu uyumlu tutar.

### Etiketler

World'ün sürümleri `world-v<sürüm>` olarak etiketlenir, örneğin `world-v0.1.0`. BlackShard'ın kendi etiketleri `v<sürüm>` olduğu için ikisi hiç çakışmaz; World'ün sürümleri "latest" işareti olmadan yayımlanır, deponun en son sürümü BlackShard'ınki kalır.

## Değişiklik günlüğü

[`world/CHANGELOG.md`](../../CHANGELOG.md), [Keep a Changelog](https://keepachangelog.com/tr-TR/1.1.0/) biçimini izler. World'ü kullananlar için, sade bir dille yazılır; sürüm notları ve güncelleme teklifinin metni oradan gelir. Metin İngilizcedir.

- Bir kişinin World'de görebileceği bir şeyi (ekranı, sunucuyu, masaüstü uygulamasını, varlıkları ya da evin yerleşimini) değiştiren her pull request, **[Unreleased]** altında Added, Changed ya da Fixed başlığına bir satır ekler.
- Görünür hiçbir şeyi değiştirmeyen pull request `changelog: internal` etiketini ya da açıklamasında `Changelog: internal` satırını taşır.
- `world/` içinden çalıştırılan `node desktop/release/changelog.mjs check --base origin/main` bunu zorunlu kılar: kullanıcıya dönük dosyalar değişip **[Unreleased]** değişmediyse başarısız olur. Hangi yolların kullanıcıya dönük sayıldığı `changelog.mjs`'te listelidir; testler, sabit veri dosyaları ve uçtan uca düzenek hiçbir zaman sayılmaz. `node --test desktop/release/changelog.test.mjs` denetimi test eder.

Sürüm zamanı **[Unreleased]** yeni sürümün bölümü olur ve üstünde yeni, boş bir **[Unreleased]** açılır.

## Sürüm yayımlamak

1. Sürümü ayarla: `world/` içinde `npm version 0.1.0 --no-git-tag-version`. Bu `package.json`'u, `package-lock.json`'u ve Cargo dosyalarını yazar.
2. `CHANGELOG.md`'de **[Unreleased]**'i sürüme ve tarihine çevir, örneğin `## [0.1.0] - 2027-01-05`, ve üstüne yeni, boş bir **[Unreleased]** aç. Bölüme sürümü özetleyen bir cümleyle başla: güncelleme penceresi notların ilk 160 karakterini düz metin olarak gösterir.
3. Commit'le, sonra eşleşen bir etiket gönder: `git tag world-v0.1.0 && git push origin world-v0.1.0`.
4. `.github/workflows/world-release.yml` devralır:
   - Etiketle `world/package.json` uyuşmazsa ya da değişiklik günlüğünde sürümün bölümü yoksa durur.
   - World CI'ı çalıştırır, sonra macOS (Apple Silicon), Linux (x64) ve Windows (x64) için `npm run desktop:release` ile derler.
   - macOS uygulamasını ve disk görüntüsünü imzalar ve noter onayından geçirir, her güncelleme paketini World'ün güncelleyici anahtarıyla imzalar.
   - Yayımlamadan önce her platformda N sürümünün N+1'i yerel bir kaynaktan kurduğunu ve kurcalanmış bir paketi reddettiğini kanıtlar.
   - `world-v<sürüm>`'ü "latest" işareti olmadan, sürümün değişiklik günlüğü bölümünü sürüm notu yaparak yayımlar ve `latest.json`'u sabit `world-latest` sürümüne yükler.
   - Elle çalıştırıldığında her şeyi derler ve denetler, hiçbir şey yayımlamaz.

### Bir sürüm neler yayımlar

| Platform | Kendini günceller | Ayrıca yayımlanan |
|---|---|---|
| macOS 13.4 ya da üstü (Apple Silicon) | `.dmg` (içindeki uygulama) | |
| Windows 10 ve 11 (x64) | `-setup.exe` | `.msi` |
| Linux (x64) | `.AppImage` | `.deb`, `.rpm` |

macOS uygulaması imzalıdır ve noter onaylıdır. Windows kurulum dosyaları henüz kod imzalı değil; sürüm notları ilk açılışta SmartScreen'i nasıl geçeceğini söyler.

### Güncelleme kaynağı

`desktop/release/manifest.mjs`, imzalı paketlerden `latest.json`'u yazar: her kurulum türü için bir kayıt (`darwin-aarch64`, `linux-x86_64-appimage`, `linux-x86_64-deb`, `linux-x86_64-rpm`, `windows-x86_64-nsis`, `windows-x86_64-msi` ve düz anahtarlar); her biri etiketli sürümü gösterir, notlar sürümün değişiklik günlüğü bölümünden alınır. Gerekli bir platform eksikse başarısız olur. Dosya `world-latest` sürümünde durur; böylece kaynağın adresi hiç değişmez:

```
https://github.com/egedursun/blackshard-engram/releases/download/world-latest/latest.json
```

### Müzik

Müzik pakete gömülmez. Bir sürüm, `assets/music.json`'daki her parçayı sha256'sıyla adlandırarak (`<sha256>.opus`) `world-music` ön sürümüne bir kez yükler (`desktop/release/music.mjs`; yalnızca eksik dosyalar yüklenir). Bir checkout'tan yerelde derlenen uygulama, açılışta veri klasöründeki `music/`'i o checkout'un `assets/music` klasöründen doldurur; her sha256'yı denetler ve dosyaları olabildiğince bağlantıyla koyar, böylece ağ olmadan çalar. Yayımlanan uygulama dosyaları ilk açılışta arka planda veri klasöründeki `music/`'e indirir: yarıda kalan dosya Range ile kaldığı yerden sürer, sha256'sı tutmayan dosya atılır, çevrimdışıyken her dakika sessizce yeniden dener. Değişmeyen bir parça bir daha indirilmez. Müzik tamamlanana kadar Ayarlar'daki Müzik bölümü ilerlemeyi gösterir ve müzik sessiz kalır; geliştirme kipi doğrudan `assets/music/`'ten çalar.

### Bir kerelik kurulum

İlk sürümden önce depoda şunlar olmalıdır:

- `npx tauri signer generate -w ~/.tauri/engram-world.key` ile (deponun dışında) üretilmiş bir güncelleyici anahtar çifti;
- açık anahtarı tutan `ENGRAM_WORLD_UPDATER_PUBKEY` depo değişkeni; sürüm derlemelerine gömülür;
- `ENGRAM_WORLD_UPDATER_PRIVATE_KEY` ve `ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD` depo gizli değişkenleri;
- BlackShard'ın sürümünün zaten kullandığı Apple imza gizli değişkenleri: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` ve `APPLE_TEAM_ID`.

## Uygulama ne yapar

Masaüstü uygulaması Tauri'nin güncelleyicisini (`tauri-plugin-updater`) World'ün kendi açık anahtarı ve kaynağıyla kullanır.

- **Ne zaman.** Uygulama açıldıktan 90 saniye sonra, sonra 12 saatte bir, bir de uygulama menüsünde ya da tepsi menüsünde **Güncellemeleri denetle…**'yi seçtiğinde.
- **Hiç yolunda durmaz.** Engram çalışırken (5 dakikada bir yeniden bakar) ya da pencere kapalıyken (pencere görünene kadar bekler) asla sormaz.
- **Teklif** yeni sürümü ve sendekini söyler, hiçbir şey indirilmeden önce neler değiştiğiyle başlar; **Kur ve yeniden başlat** ile **Sonra** seçeneklerini sunar. **Kur ve yeniden başlat** paketi indirir, imzasını denetler, kurar ve uygulamayı yeniden başlatır: sunucu kısa bir süre durur, evren kapanıp yeniden açılır. **Sonra** bir sonraki denetimde yeniden sorar.
- **Hatalar** sade bir dille anlatılır: internet yok, güncelleme sunucusu, bozuk imza, disk ya da kurulumun kendisi. Senin başlattığın bir denetim bunu söyler; arka planda başarısız olan bir denetim sessiz kalır ve günlüğe yazılır.
- **Hangi paketler.** `.dmg` uygulaması, `-setup.exe` ve AppImage kendini günceller. `.deb`, `.rpm` ya da `.msi` kurulumu yalnızca kendi türündeki imzalı paketten güncellenir; böylece kuramayacağı bir paketi hiç indirmez.
- **Yalnızca World'ün kaynağı.** Uygulama, yolunda `world-` parçası olan bir `https` `.json` adresi olmayan her kaynağı reddeder; böylece BlackShard'ın kaynağını (`/releases/latest/`) asla okuyamaz.
- **İmzalar.** `requireSignedVersion` açıktır: `latest.json`'daki sürüm, paketin imzasına bağlı sürümle aynı olmalıdır. Denetimi geçemeyen paket asla kurulmaz.
- **Güncellemesiz derlemeler.** Geliştirme derlemelerinde ve yerel derlemelerde (`npm run desktop:build`) gömülü bir güncelleyici anahtarı yoktur. **Güncellemeleri denetle…** o zaman bu kopyanın güncelleme hizmeti olmadan derlendiğini söyler.

## Her sürümdeki lisanslar

World, BlackShard gibi [Apache Lisansı 2.0](../../../LICENSE) ile lisanslanmıştır. Her paket, `licenses` klasöründe şunları taşır:

| Dosya | Nedir |
|---|---|
| `LICENSE` | Apache Lisansı 2.0; deponun kökündeki `LICENSE`. |
| `NOTICE` | Masaüstü uygulamasının notu ([`world/desktop/NOTICE`](../../desktop/NOTICE)). |
| `SERVER-NOTICE` | BlackShard'dan uyarlanan parçaları sayan evren sunucusu notu ([`world/server/NOTICE`](../../server/NOTICE)). |
| `SCREEN-NOTICE` | BlackShard'ın tasarım kiti için ekranın notu ([`world/src/ui/NOTICE`](../../src/ui/NOTICE)). |
| `THIRD_PARTY_NOTICES.md` | Her Rust paketi ve JavaScript paketi sürümü ve lisansıyla, lisans metinleriyle; her müzik parçası sanatçısı, lisansı ve kaynağıyla ([`world/desktop/THIRD_PARTY_NOTICES.md`](../../desktop/THIRD_PARTY_NOTICES.md)). |

`npm run desktop:licences`, üçüncü taraf bildirimlerini `desktop/Cargo.lock`, `package-lock.json` ve `assets/music.json`'dan yeniden üretir. Paketle giden bir Rust ya da JavaScript paketi bildirimlerde yoksa `desktop/tests/licences.rs`, bir müzik parçası yoksa `desktop/release/licences.test.mjs` başarısız olur. Uygulamada Engram World Hakkında lisansı, notları ve müzik kredilerini gösterir ve tam üçüncü taraf bildirimlerine bağlantı verir; masaüstü uygulamasının Hakkında penceresi bildirimlerin uygulamayla birlikte geldiğini söyler.

## Testler

- `world/desktop/tests/release.rs`: zamanlama, engramı ve pencereyi beklemek, paket türleri ve yalnızca World'ün kaynakları. `world/desktop/tests/update_flow.rs`: teklif ve notları, iki dilde sade sözcüklerle hatalar ve açılıştaki retler (daha yeni, bozuk ya da yazılamayan bir veri klasörü, dolu bir disk).
- `world/desktop/release/*.test.mjs`: değişiklik günlüğü denetimi, kaynak ve notları, imzalar, sürüm denetimi ve üçüncü taraf bildirimleri.
- Sürüm iş akışının **Updater end to end** işi, N ve N+1 sürümlerini Linux, Windows ve macOS'ta atılabilir bir anahtarla derler, N+1'i `updater-e2e.mjs` ile yerel bir kaynaktan sunar ve N'nin onu kurduğunu ve kurcalanmış bir paketi reddettiğini denetler.
