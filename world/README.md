# Engram World

## Masaüstü uygulaması

`world/desktop` bir Tauri 2 uygulamasıdır. Evren sunucusunu kendi içinde çalıştırır ve ekranı bir pencerede açar. Pencere kapanınca ekran da kapanır (sayfa boşaltılır, WebSocket kopar, 30 saniye sonra evren kapanır ve ajan kriyoya girer), sunucu menü çubuğundaki simgeyle çalışmayı sürdürür. İlk kapatışta bunu bir kez anlatan bir not çıkar. Simgenin menüsünde "Engram World'ü aç", sunucunun durumu (açık evrenler ve süren işler), Hakkında, Günlükleri göster ve Çık bulunur; iş sürerken Çık önce sorar. Simge kurulamazsa ya da Linux'ta görünmeyecekse (oturumda StatusNotifierWatcher yoksa) pencereyi kapatmak uygulamadan çıkar ve uygulama menüsünde Çık bulunur. macOS menüleri ve iletişim kutularının düğmeleri Türkçe ve İngilizcedir. Pencere en az 1040×700'dür. Öteki kişiler aynı ekranı tarayıcıdan `http://127.0.0.1:7740` adresinde açar.

Uygulamanın penceresinde:

- İndirmeler İndirilenler klasörüne, var olan dosyanın ve aynı anda süren başka bir indirmenin üstüne yazmadan kaydedilir. Bitince bir bildirim çıkar, yalnızca başarısız bir indirme bir iletişim kutusu açar.
- Evrenin kendi sayfaları pencerede kalır, yeni sekmede açılanlar başlıklı ayrı bir pencerede açılır. Öteki bağlantılar sistemin tarayıcısında açılır.
- Günlük, veri klasöründeki `logs/engram-world.log` dosyasına yazılır (1 MB'ta döner, üç dosya tutulur, içerik değil yalnızca olaylar yazılır).
- Port doluysa iletişim kutusu yeniden denemeyi önerir; portta başka bir Engram World çalışıyorsa onu açmayı da önerir. 1024'ün altındaki portlar reddedilir.
- Anahtar deposu yalnızca imzalı yayın paketlerinde (`world-release.yml`, `keychain` özelliği) kullanılır ve her kayıt bir çalışmada en fazla bir kez okunur. Yerel paketler imzasız olduğundan her derleme macOS'a yeni bir uygulama gibi görünür ve anahtar deposu sürekli parola sorar; bu yüzden yerel paketler anahtar deposuna hiç dokunmaz: kasa ana anahtarı veri klasöründe `master.key` (0600) dosyasında, ekranın API anahtarları ana anahtarla mühürlenmiş olarak `screen-keys.json` (0600) dosyasında durur. Daha önce anahtar deposunda mühürlenmiş veri varsa ana anahtar bir kez okunup dosyaya yazılır ve anahtar deposu bir daha açılmaz; anahtar deposundaki eski ekran anahtarları taşınmaz, kişi bir kez yeniden giriş yapar. API anahtarı her bağlantı için (yayın paketlerinde) işletim sisteminin anahtar deposunda ("Engram World" hizmeti, veri klasörünün gerçek yoluna bağlı) saklanır, uygulama açılınca ekran sessizce giriş yapar. Sunucu anahtarı reddederse, bağlantı silinirse ya da kişi çıkış yaparsa anahtar silinir; depo anahtarı yazamazsa ekran bunu söyler. Linux'ta Secret Service yoksa anahtarlar yalnızca uygulama açıkken tutulur ve açılışta bir uyarı çıkar. Tarayıcıda anahtar yalnızca oturum boyunca (sessionStorage) tutulur.
- Bildirimler (ajanın kendiliğinden yazdığı mesaj, tetikleyici cevabı, bekleyen onay) pencere görünmüyorken düz metin olarak işletim sistemi bildirimiyle gelir; tıklayınca pencere ilgili sohbetle açılır. Pencere kapalıyken de ekranın evrenindeki kendiliğinden mesajlar, tetikleyici cevapları ve bekleyen onaylar uygulamadan bildirilir. İzin bir kez istenir, gerçek izin durumu okunur ve kapalıysa ekran söyler. Tarayıcıda `Notification` kullanılır.
- Kurulum uçlarının yönetici anahtarı veri klasöründeki `admin.token` dosyasından okunur ve yalnızca bu pencereye verilir.
- macOS'ta sunucu çalıştığı sürece App Nap kapalıdır, gizli pencerede de saat yavaşlamaz. Elle denetim: uygulamayı açıp pencereyi kapat, Etkinlik Monitörü'nde "App Nap" sütunu "Hayır" göstermelidir.

`world/` içinden:

- `npm run desktop:dev`: Vite'ı 5400 portunda ve uygulamayı geliştirme kipinde başlatır. Gömülü sunucu 7741 portunu ve ayrı bir veri klasörünü (`engram-world-dev`) kullanır.
- `npm run desktop:build`: imzasız `Engram World.app` üretir (`$CARGO_TARGET_DIR/release/bundle/macos/`, ya da `desktop/target/...`).

- `npm run desktop:release`: imzalı paketleri ve (imza anahtarı varsa) güncelleme paketlerini üretir. `world-release.yml` bunu kullanır.

Simgeler derlemede `build.rs` içinde `desktop/icons/*.svg` dosyalarından üretilir (`desktop/icons/gen`, depoya girmez), yeni bir klonda ek bir adım gerekmez. Ekranın `public/favicon.svg` dosyası küçük işaretin kopyasıdır. 32 pikselin altındaki boyutlar sade `icon-small.svg` işaretini, menü çubuğu simgesi 22 pt'lik kalıbın 1× ve 2× resmini kullanır. Sunucu portu `ENGRAM_WORLD_PORT` (geçersiz bir değer açılışta bir uyarıyla reddedilir), veri klasörü `ENGRAM_WORLD_DATA` ile değişir. Veri klasörü her kurulumda `engram-world` olarak kalır (macOS'ta `~/Library/Application Support/engram-world`): paket kimliğiyle adlandırılmış bir klasöre taşımak sahibin gerçek verisini, kasa ana anahtarını ve anahtar deposu kayıtlarını değiştireceği için yapılmadı; denetimde bu madde küçük bir not olarak değerlendirildi. Pencere ilk boyamadan sonra görünür. Bağlantılar ekrandaki kurulum bölümünden ya da `engram-world-server connection-add` ile eklenir, uygulama ve sunucu aynı veri klasörünü kullanır.

## Desktop app

`world/desktop` is a Tauri 2 app. It runs the world server in-process and opens the screen in a window. Closing the window closes the screen too (the page is unloaded, the WebSocket drops, after 30 seconds the world closes and the agent goes into cryo), while the server keeps running behind the menu bar icon. The first close explains this once. The icon's menu has "Open Engram World", the server's status (open worlds and running jobs), About, Show logs and Quit; Quit asks first while work is running. If the icon cannot be installed, or would be invisible on Linux (no StatusNotifierWatcher on the session bus), closing the window quits the app and the app menu carries Quit. The macOS menus and dialog buttons are in Turkish and English. The window is at least 1040×700. Other people open the same screen in a browser at `http://127.0.0.1:7740`.

In the app's window:

- Downloads are saved to the Downloads folder without overwriting an existing file or another download running at the same time. A finished download shows a notification; only a failed one opens a dialog.
- The world's own pages stay in the window, and the ones that open a new tab get their own titled window. Other links open in the system browser.
- The log is written to `logs/engram-world.log` in the data folder (it rotates at 1 MB and keeps three files, and records events, never content). Startup failures, updater steps and window errors are written there too. A quiet-hour wake's text stays in the database, not in the log.
- If the port is taken, the dialog offers to try again, and to open the other Engram World when one runs on that port. Ports below 1024 are refused.
- The OS keychain is used only by signed release builds (`world-release.yml`, the `keychain` feature), and each item is read at most once per run. Local builds are unsigned, so every build looks like a new app to macOS and the keychain asks for a password again and again; local builds therefore never touch the keychain: the vault master key lives in `master.key` (0600) in the data folder, and the screen's API keys are sealed with it in `screen-keys.json` (0600). Data sealed by an earlier keychain build has its master key read once and written to the file, and the keychain is never opened again; old screen keys in the keychain are not moved, so the person signs in once more. The API key is kept per connection (in the OS keychain in release builds, service "Engram World", scoped to the data folder's real path), and the screen signs in quietly when the app opens. The key is removed when the server refuses it, when the connection is deleted or when the person signs out; if the keychain cannot write it, the screen says so. On Linux without Secret Service, a release build falls back to the same files (`master.key` and `screen-keys.json`, both 0600), so it starts and keeps the key. In a browser the key is kept only for the session (sessionStorage).
- Notifications (a message the agent wrote on its own, a trigger's answer, a waiting approval) arrive as plain-text OS notifications while the window is not visible; clicking one opens the window on that conversation. With the window closed, the app itself notifies the self-started messages, trigger answers and waiting approvals of the screen's world. Closed-window notifications follow the person's notification settings for each kind, carry the engram's name as their title and name a waiting tool in words, never by its id. Permission is asked once and the real permission state is read (on Windows from the system's notification settings); the screen says when notifications are off. Clicking works on macOS, Linux and Windows. Browsers use `Notification`.
- Menus, dialogs and notifications use the screen's language once the screen has loaded.
- Like BlackShard, a release build registers itself once to start at login (a login item on macOS, the `Run` key on Windows, `~/.config/autostart` on Linux). At login it starts in the tray without opening its window. It is on by default with no in-app switch, as in BlackShard: turn it off in the system's login items and it stays off. Registration is tried once; a failure is logged with its reason (`autostart_failed`, with the system's error name and code and whether the build is signed), shown under Settings › Server › Start at login with a Try again button, and not retried at every start. Development builds never register. The uninstallers remove the entry; an update keeps it.
- The admin token for the setup API is read from `admin.token` in the data folder and handed only to this window.
- On macOS App Nap is off while the server runs, so the clock does not slow down behind a hidden window. Manual check: open the app, close the window, and Activity Monitor's "App Nap" column should read "No".

From `world/`:

- `npm run desktop:dev`: starts Vite on port 5400 and the app in dev mode. The embedded server uses port 7741 and a separate data folder (`engram-world-dev`).
- `npm run desktop:build`: produces an unsigned `Engram World.app` (in `$CARGO_TARGET_DIR/release/bundle/macos/`, or `desktop/target/...`).

- `npm run desktop:release`: builds signed bundles and, when the signing key is set, update packages. `world-release.yml` uses it.

Icons are rendered from `desktop/icons/*.svg` by `build.rs` at build time (into `desktop/icons/gen`, not committed), so a fresh clone needs no extra step. The screen's `public/favicon.svg` is a copy of the small mark. Sizes up to 32 px use the simplified `icon-small.svg` mark, and the menu bar icon has a 1× and a 2× image of a 22 pt template. `ENGRAM_WORLD_PORT` changes the server port (an invalid value is refused at start with a dialog) and `ENGRAM_WORLD_DATA` the data folder. The data folder stays `engram-world` for every install (`~/Library/Application Support/engram-world` on macOS): moving it to a folder named after the bundle id would change the owner's real data, the vault master key and the keychain entries, so it was not done; the audit rated the item a nit. The window appears after its first paint. Connections are added from the screen's setup section or with `engram-world-server connection-add`; the app and the server use the same data folder.

## Yayın

`.github/workflows/world-release.yml` bir `world-v<sürüm>` etiketinde (`world/package.json` içindeki sürüm) ya da elle (hiçbir şey yayımlamayan bir deneme) çalışır. macOS (Apple Silicon), Linux ve Windows paketlerini üretir, macOS uygulamasını ve disk görüntüsünü imzalar ve noter onayından geçirir, güncelleme paketlerini imzalar, `world-v<sürüm>` yayınını "en son" işaretlemeden yayımlar (BlackShard'ın yayınları en son kalır) ve `latest.json` dosyasını `world-latest` yayınına yükler. Uygulama güncellemelerini yalnızca `https://github.com/<repo>/releases/download/world-latest/latest.json` adresinden okur, BlackShard'ın beslemesinden asla. Yerel paketler (`npm run desktop:build`) imzasız kalır ve güncellenmez.

Yayın iş akışı önce World CI'yi (ekran, sunucu, masaüstü; macOS, Linux ve Windows) çalıştırır; gizli anahtarlar yalnızca onları kullanan adımlara verilir. Güncelleme özel anahtarının açık anahtarla eşleştiği bir deneme imzasıyla, her güncelleme paketi de yayımlanmadan önce açık anahtarla denetlenir. Sürüm notları `world/CHANGELOG.md` dosyasındaki sürüm bölümünden gelir (bölüm yoksa yayın durur). Besleme her kurulum türüne ayrı bir kayıt verir; deb, rpm ve msi kurulumları yalnızca kendi imzalı paketlerini ister, yoksa güncelleme önermez. Üçüncü taraf lisansları `npm run desktop:licences` ile `desktop/THIRD_PARTY_NOTICES.md` dosyasına üretilir ve pakete girer; bir test eksik bir bileşeni yakalar.

Uygulama bir güncelleme bulunca işler bitene kadar bekler, pencere kapalıyken soru sormaz, pencere açılınca sorar; "Sonra" denirse 12 saat sonra yeniden sorar. Windows'ta kurucu devralmadan önce sunucu düzgünce durdurulur. Güncelleme olayları günlüğe yazılır. Yayın, her platformda N sürümünden N+1'e gerçek bir güncellemeyi ve bozulmuş bir paketin reddedilmesini (`updater-e2e` işi, geçici bir anahtarla) kanıtlamadan yayımlanmaz.

İlk yayından önce sahibin oluşturacakları:

- bir güncelleme anahtar çifti: `npx tauri signer generate -w ~/.tauri/engram-world.key` (deponun dışında);
- `engram-world.key.pub` içeriğini taşıyan `ENGRAM_WORLD_UPDATER_PUBKEY` depo değişkeni;
- `ENGRAM_WORLD_UPDATER_PRIVATE_KEY` (`engram-world.key` içeriği) ve `ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD` (parolası) depo gizlileri;
- henüz yoksa BlackShard'ın yayınının kullandığı Apple gizlileri: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` ve `APPLE_TEAM_ID`.

## Release

`.github/workflows/world-release.yml` runs on a `world-v<version>` tag (the version in `world/package.json`) or by hand (a check that publishes nothing). It builds macOS (Apple Silicon), Linux and Windows, signs and notarizes the macOS app and disk image, signs the update packages, publishes the `world-v<version>` release without marking it latest (BlackShard's releases stay the latest), and uploads `latest.json` to the `world-latest` release. The app reads its updates only from `https://github.com/<repo>/releases/download/world-latest/latest.json`, never from BlackShard's feed. Local builds (`npm run desktop:build`) stay unsigned and never update.

The release workflow runs World CI first (screen, server and desktop, on macOS, Linux and Windows), and secrets reach only the steps that use them. A probe signature proves the updater private key matches the public key, and every update package is checked against the public key before it is published. Release notes come from the version's section in `world/CHANGELOG.md` (the release stops without one). The feed has an entry per installer type; deb, rpm and msi installs ask only for their own signed package and offer no update without one. Third-party licences are generated into `desktop/THIRD_PARTY_NOTICES.md` by `npm run desktop:licences` and ship in the bundle; a test catches a missing component.

When the app finds an update it waits until no job runs, never asks over a closed window, asks once the window is shown, and asks again 12 hours after "Later". On Windows the server is stopped cleanly before the installer takes over. Update events go to the log. A release is not published until it has proven a real update from N to N+1 and the refusal of a tampered package on every platform (the `updater-e2e` job, with a throwaway key).

Before the first release, the owner creates:

- an updater key pair, with `npx tauri signer generate -w ~/.tauri/engram-world.key` (outside the repository);
- the repository variable `ENGRAM_WORLD_UPDATER_PUBKEY`, holding the contents of `engram-world.key.pub`;
- the repository secrets `ENGRAM_WORLD_UPDATER_PRIVATE_KEY` (the contents of `engram-world.key`) and `ENGRAM_WORLD_UPDATER_PRIVATE_KEY_PASSWORD` (its password);
- the Apple secrets that BlackShard's release already uses, if they are not there yet: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
