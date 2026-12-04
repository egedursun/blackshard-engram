# Çok dillilik

BlackShard tamamen iki dillidir (İngilizce ve Türkçe) ve yeni bir dil eklemek, kod değiştirmek yerine dosya eklemekten ibaret olacak şekilde tasarlanmıştır. Dil, etiketlerden çok daha fazlasını etkiler: konuşma tanıma, hafıza dizini, soru seti ve dijital klonun izlediği talimatlar da dille birlikte değişir.

## Dil nereden gelir

- **Kullanıcı başına.** Her kullanıcının `profiles.db` içinde bir `language` değeri vardır ve Hesap sayfasından değiştirilir.
- **Cihaz başına.** Karşılama ekranındaki seçici, kimse giriş yapmadan önce ve yeni kullanıcılar için kullanılan cihaz varsayılanını belirler. Web görünümünün tarayıcı deposunda saklanır.
- **Çekirdekte.** Rust tarafı tek bir etkin dil tutar: giriş yapmış kullanıcınınkini ya da girişten önce cihaz varsayılanını. Hata mesajları, model promptları ve hafıza dizini bu dili izler.

## Arayüz

```
src/i18n/
├── languages.ts          Kayıt: her dilin kodu, yerel adı ve yerel ayarı
├── runtime.ts            Etkin dil, locale() ve plural()
├── index.tsx             t, setLanguage, useLanguage, I18nRoot
├── language-select.tsx   Dil açılır menüsü
└── locales/
    ├── tr/               Ad alanı başına bir dosyadan oluşan referans sözlük
    └── en/               Diğer her dil, birebir aynı yapıda
```

- Metinler `t.<ad-alanı>.<anahtar>` biçiminde okunur; örneğin `t.chat.composer.placeholder`.
- Referans dil Türkçedir. Diğer her sözlük `Messages[ad-alanı]` tipiyle tanımlanır; böylece TypeScript eksik, fazla ya da yanlış tipli her anahtarı bildirir.
- Değer gerektiren mesajlar işlevdir; çoğullar `plural()` kullanır:

  ```ts
  count: (n: number) => plural(n, { one: "# question", other: "# questions" }),
  ```

- Tarihler, sayılar, yüzdeler ve boyutlar `locale()` ve `src/lib/format.ts` içindeki yardımcılardan geçer.

### Kurallar

1. **`t` asla modül seviyesinde okunmaz.** Dil değişince ağaç yeniden kurulur ama modül seviyesindeki sabitler yalnızca bir kez hesaplanır. Sabitlerde anahtarları tut, metni çizim sırasında çöz.
2. **Görünen her metin sözlükten geçer;** `aria-label`, `title`, yer tutucular ve hata yedekleri dahil.
3. **Dil bilgisi dile aittir.** Parçaları birleştirmek yerine bütün ifadeleri sözlükte kur; kelime sırası ve ekler diller arasında farklıdır.
4. **Sözlükler yalnızca `@/i18n/runtime` modülünden içe aktarır,** döngüsel içe aktarmaları önlemek için asla `@/i18n` modülünden değil.

## Çekirdek

```
src-tauri/
├── src/i18n.rs           Lang, etkin dil, t!() ve kataloglar
├── locales/
│   ├── tr/core.json      Arayüzde gösterilen hata, doğrulama ve durum mesajları
│   ├── tr/ai.json        Modellerin ve arama motorunun gördüğü metinler: tarihler, prompt parçaları, çözümleyiciler
│   ├── en/core.json
│   └── en/ai.json
└── prompts/
    ├── system.tr.md      Dijital klonun sistem promptu
    └── system.en.md
```

- `crate::t!("core.profile.not_found")` ya da `{name}` yer tutucularıyla `crate::t!("core.fetch.no_space", needed = a, free = b)` kullanılır.
- `i18n.rs` içindeki iki hızlı test, her dilin aynı anahtarlara ve yer tutuculara sahip olduğunu ve kaynakta kullanılan her anahtarın var olduğunu denetler.
- `ai.json` her dilin arama çözümleyicisini de (küçük harfe çevirme, durak kelimeleri, kök bulucu) tanımlar; böylece yeni bir dil, kod değişikliği olmadan düzgün bir hafıza dizinine kavuşur.

## İçerik

| İçerik | Dosyalar |
|---|---|
| Soru seti | `src/data/question_set.json` (Türkçe) ve `src/data/question_set.en.json`. Aynı kimlikler, aynı sıra; İngilizce set kelimesi kelimesine çevrilmemiş, yerelleştirilmiştir. |
| Yerleşik tanıtım, kılavuz ve SSS | Her sözlükteki `about` ad alanı. |
| Ses klonu okuma metinleri | `voice` ad alanı. |

Kullanıcının kendi içeriği (cevaplar, anılar, sohbetler) yazıldığı dilde kalır.

## Yeni bir dil eklemek

1. Dili `src/i18n/languages.ts` içindeki `LANGUAGES` listesine ekle.
2. `src/i18n/locales/en/` klasörünü `src/i18n/locales/<kod>/` olarak kopyala, çevir ve `src/i18n/index.tsx` dosyasına kaydet.
3. `src-tauri/src/i18n.rs` içindeki `Lang` türüne kodu ve yerel adıyla yeni bir değer ekle ve kataloglarını `SOURCES` listesine ekle.
4. `src-tauri/locales/en/` klasörünü `src-tauri/locales/<kod>/` olarak kopyala ve `ai.json` içindeki çözümleyici ayarları dahil çevir.
5. `src-tauri/prompts/system.en.md` dosyasını `system.<kod>.md` olarak çevir ve `system_prompt()` işlevine ekle.
6. `src/data/question_set.<kod>.json` dosyasını ekle ve `src/lib/questions.ts` ile `src-tauri/src/i18n.rs` içindeki `question_set()` işlevinde yükle.
7. Whisper'ın dili desteklediğini denetle (yaklaşık yüz dili destekler).
8. `npm run typecheck` ve `cargo test --lib` komutlarını çalıştır; her anahtar var olana kadar ikisi de başarısız olur.

Dil, ardından iki açılır menüde de kendiliğinden görünür.

## Yazım üslubu

- Doğal, sıcak ve kesin. Etiketlerde ve düğmelerde yalnızca ilk kelimenin baş harfi büyük. Kullanıcıya "sen" diye hitap edilir.
- Kelimeleri değil anlamı çevir ve her yerde aynı terimleri kullan (örneğin *dijital klon*, *engram*, *yaşantılar*).
- Marka cümlesini her dilde kararlaştırıldığı gibi koru: "BlackShard, bilincini ölümsüzleştirir." / "BlackShard makes your consciousness immortal."
