# Engram World

## Masaüstü uygulaması

`world/desktop` bir Tauri 2 uygulamasıdır. Evren sunucusunu kendi içinde çalıştırır ve ekranı bir pencerede açar. Pencere kapanınca ekran da kapanır (sayfa boşaltılır, WebSocket kopar, 30 saniye sonra evren kapanır ve ajan kriyoya girer), sunucu menü çubuğundaki simgeyle çalışmayı sürdürür. Simgenin menüsündeki "Engram World'ü aç" ekranı yeniden kurar, Çık sunucuyu durdurur. Simge kurulamazsa pencereyi kapatmak uygulamadan çıkar ve uygulama menüsünde Çık bulunur. Öteki kişiler aynı ekranı tarayıcıdan `http://127.0.0.1:7740` adresinde açar.

Uygulamanın penceresinde:

- İndirmeler İndirilenler klasörüne, var olan dosyanın üstüne yazmadan kaydedilir. Bitince "Klasörde göster" düğmeli bir onay çıkar.
- Evrenin kendi sayfaları pencerede kalır. Öteki bağlantılar (yeni sekmede açılanlar da) sistemin tarayıcısında açılır.
- API anahtarı her bağlantı için işletim sisteminin anahtar deposunda ("Engram World" hizmeti) saklanır, uygulama açılınca ekran sessizce giriş yapar. Sunucu anahtarı reddederse anahtar silinir. Tarayıcıda anahtar yalnızca oturum boyunca (sessionStorage) tutulur.
- Bildirimler (ajanın kendiliğinden yazdığı mesaj, tetikleyici cevabı, bekleyen onay) pencere görünmüyorken işletim sistemi bildirimiyle gelir, izin bir kez istenir. Tarayıcıda `Notification` kullanılır.
- Kurulum uçlarının yönetici anahtarı veri klasöründeki `admin.token` dosyasından okunur ve yalnızca bu pencereye verilir.
- macOS'ta sunucu çalıştığı sürece App Nap kapalıdır, gizli pencerede de saat yavaşlamaz. Elle denetim: uygulamayı açıp pencereyi kapat, Etkinlik Monitörü'nde "App Nap" sütunu "Hayır" göstermelidir.

`world/` içinden:

- `npm run desktop:dev`: Vite'ı 5400 portunda ve uygulamayı geliştirme kipinde başlatır. Gömülü sunucu 7741 portunu ve ayrı bir veri klasörünü (`engram-world-dev`) kullanır.
- `npm run desktop:build`: imzasız `Engram World.app` üretir (`$CARGO_TARGET_DIR/release/bundle/macos/`, ya da `desktop/target/...`).

Simgeler derlemede `desktop/icons/*.svg` dosyalarından üretilir (`npm run desktop:icons`), depoya girmez. Sunucu portu `ENGRAM_WORLD_PORT` (geçersiz bir değer açılışta bir uyarıyla reddedilir), veri klasörü `ENGRAM_WORLD_DATA` ile değişir. Bağlantılar ekrandaki kurulum bölümünden ya da `engram-world-server connection-add` ile eklenir, uygulama ve sunucu aynı veri klasörünü kullanır.

## Desktop app

`world/desktop` is a Tauri 2 app. It runs the world server in-process and opens the screen in a window. Closing the window closes the screen too (the page is unloaded, the WebSocket drops, after 30 seconds the world closes and the agent goes into cryo), while the server keeps running behind the menu bar icon. "Open Engram World" in that icon's menu rebuilds the screen, Quit stops the server. If the icon cannot be installed, closing the window quits the app and the app menu carries Quit. Other people open the same screen in a browser at `http://127.0.0.1:7740`.

In the app's window:

- Downloads are saved to the Downloads folder without overwriting an existing file. When one finishes, a confirmation with "Show in folder" appears.
- The world's own pages stay in the window. Other links, including ones that open a new tab, open in the system browser.
- The API key is kept per connection in the OS keychain (service "Engram World"), and the screen signs in quietly when the app opens. If the server refuses the key, it is removed. In a browser the key is kept only for the session (sessionStorage).
- Notifications (a message the agent wrote on its own, a trigger's answer, a waiting approval) arrive as OS notifications while the window is not visible; permission is asked once. Browsers use `Notification`.
- The admin token for the setup API is read from `admin.token` in the data folder and handed only to this window.
- On macOS App Nap is off while the server runs, so the clock does not slow down behind a hidden window. Manual check: open the app, close the window, and Activity Monitor's "App Nap" column should read "No".

From `world/`:

- `npm run desktop:dev`: starts Vite on port 5400 and the app in dev mode. The embedded server uses port 7741 and a separate data folder (`engram-world-dev`).
- `npm run desktop:build`: produces an unsigned `Engram World.app` (in `$CARGO_TARGET_DIR/release/bundle/macos/`, or `desktop/target/...`).

Icons are generated from `desktop/icons/*.svg` at build time (`npm run desktop:icons`) and are not committed. `ENGRAM_WORLD_PORT` changes the server port (an invalid value is refused at start with a dialog) and `ENGRAM_WORLD_DATA` the data folder. Connections are added from the screen's setup section or with `engram-world-server connection-add`; the app and the server use the same data folder.
