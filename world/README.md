# Engram World

## Masaüstü uygulaması

`world/desktop` bir Tauri 2 uygulamasıdır. Evren sunucusunu kendi içinde çalıştırır ve ekranı bir pencerede açar. Pencere kapanınca sunucu menü çubuğundaki simgeyle çalışmayı sürdürür, simgenin menüsünden Çık seçilince durur. Öteki kişiler aynı ekranı tarayıcıdan `http://127.0.0.1:7740` adresinde açar.

`world/` içinden:

- `npm run desktop:dev`: Vite'ı 5400 portunda ve uygulamayı geliştirme kipinde başlatır. Gömülü sunucu 7741 portunu ve ayrı bir veri klasörünü (`engram-world-dev`) kullanır.
- `npm run desktop:build`: imzasız `Engram World.app` üretir (`$CARGO_TARGET_DIR/release/bundle/macos/`, ya da `desktop/target/...`).

Simgeler derlemede `desktop/icons/*.svg` dosyalarından üretilir (`npm run desktop:icons`), depoya girmez. Sunucu portu `ENGRAM_WORLD_PORT`, veri klasörü `ENGRAM_WORLD_DATA` ile değişir. Bağlantılar ekrandaki kurulum bölümünden ya da `engram-world-server connection-add` ile eklenir, uygulama ve sunucu aynı veri klasörünü kullanır.

## Desktop app

`world/desktop` is a Tauri 2 app. It runs the world server in-process and opens the screen in a window. Closing the window keeps the server running behind the menu bar icon; Quit in that icon's menu stops it. Other people open the same screen in a browser at `http://127.0.0.1:7740`.

From `world/`:

- `npm run desktop:dev`: starts Vite on port 5400 and the app in dev mode. The embedded server uses port 7741 and a separate data folder (`engram-world-dev`).
- `npm run desktop:build`: produces an unsigned `Engram World.app` (in `$CARGO_TARGET_DIR/release/bundle/macos/`, or `desktop/target/...`).

Icons are generated from `desktop/icons/*.svg` at build time (`npm run desktop:icons`) and are not committed. `ENGRAM_WORLD_PORT` changes the server port and `ENGRAM_WORLD_DATA` the data folder. Connections are added from the screen's setup section or with `engram-world-server connection-add`; the app and the server use the same data folder.
