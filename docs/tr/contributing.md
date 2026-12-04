# Katkıda bulunma

BlackShard'ı daha iyi hale getirmek istediğin için teşekkürler. Hata bildirimleri, fikirler, çeviriler, belgeler ve kod; hepsi memnuniyetle karşılanır.

## Hata ve fikir bildirmek

GitHub'da şunları içeren bir konu (issue) aç:

- ne yaptığın, ne beklediğin ve bunun yerine ne olduğu,
- işletim sistemin ve sürümü ile BlackShard sürümü (kenar çubuğunun üstündeki logoya tıklayıp Hakkında sekmesini aç),
- işe yarıyorsa ekran görüntüleri ya da günlükler. Şifre, API anahtarı ya da özel içerik asla paylaşma.

Güvenlik sorunları için konu açma; [Güvenlik açığı bildirmek](security.md#güvenlik-açığı-bildirmek) bölümündeki adımları izle.

## Kod yazmadan önce

Küçük bir düzeltmeden büyük her değişiklik için önce bir konu açıp yaklaşım üzerinde anlaşalım. BlackShard'ın gizlilik, tasarım ve kalite konusunda güçlü bir duruşu var; bitmiş bir değişikliği yeniden yazmaktansa erkenden konuşmak daha iyidir.

## Değişiklik önerileri (pull request)

1. Depoyu çatalla (fork) ve `main` dalından yeni bir dal oluştur.
2. Değişikliğini [kurallara](development.md#kurallar) uyarak yap.
3. Her dil için çevirileri ekle ya da güncelle (bkz. [Çok dillilik](internationalization.md)).
4. Bir komutu değiştirdiysen `npm run docs:api` çalıştır.
5. Şunların başarıyla geçtiğinden emin ol:

   ```bash
   npm run typecheck
   npx vite build
   cd src-tauri && cargo clippy --all-targets && cargo test --lib
   ```

6. Neyi neden değiştirdiğini anlat; görünür değişiklikler için ekran görüntüleri ekle (metin değiştiyse iki dilde).

## Çeviriler

Yeni diller özellikle memnuniyetle karşılanır. [Yeni bir dil eklemek](internationalization.md#yeni-bir-dil-eklemek) bölümünü izle. Çeviriler, ana dili o dil olan biri yazmış gibi okunmalı; soru seti de her sorunun amacını koruyarak yerelleştirilmeli.

## Davranış kuralları

Nazik ol, iyi niyet varsay ve tartışmaları işin kendisi üzerinde tut. Hiçbir türden taciz ya da ayrımcılığa tahammül edilmez.

## Lisans

Katkıda bulunarak, katkılarının projeyle aynı lisans olan [Apache Lisansı 2.0](../../LICENSE) altında lisanslandığını kabul etmiş olursun.
