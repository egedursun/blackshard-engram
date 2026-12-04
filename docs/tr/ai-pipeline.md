# Yapay zekâ hattı

Bu belge, BlackShard'ın kayıtları, metinleri ve fotoğrafları nasıl dijital bir klona dönüştürdüğünü anlatır: hangi modelin nerede çalıştığını, hafıza dizininin nasıl kurulduğunu ve bir sohbet turunun nasıl işlediğini. Modellerin kaynakları ve lisansları [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) dosyasında listelenmiştir.

## Modellere genel bakış

| Özellik | Model | Çalıştığı yer | Donanım |
|---|---|---|---|
| Konuşma tanıma | whisper.cpp üzerinden Whisper large-v3-turbo (q5_0) | Çekirdek süreç | Apple Silicon'da Metal; diğerlerinde CPU, isteğe bağlı Vulkan ya da CUDA derlemeleri |
| Konuşma algılama | Silero VAD (ONNX) | Çekirdek süreç | CPU |
| Konuşmacı tanıma | 3D-Speaker CAM++ (ONNX) | Çekirdek süreç | CPU |
| Ses klonu | Audio8-TTS-Realistic-Air | `audio8-worker` | Apple Silicon'da Metal, diğerlerinde CPU |
| Yüz klonu | LAM-20K ve LAM Audio2Expression | Yüz motoru (Python) | Yalnızca CPU |
| Fotoğraf açıklamaları | Qwen3-VL-2B-Instruct (Q4_K_M) | `llama-server` | Varsa GPU, yoksa CPU |
| Fotoğraf araması | SigLIP 2 base (ONNX) | Çekirdek süreç | CPU |
| Sohbet | Kullanıcının bağladığı sağlayıcı | Claude Code, Codex ya da Bifrost ağ geçidi | Sağlayıcınınki |

Her model ilk kullanımda indirilir, sabitlenmiş bir sağlama toplamıyla doğrulanır ve indirme duraklatılabilir, sürdürülebilir ya da iptal edilebilir. Çok bellek kullanan motorlar boşta kalınca bellekten kaldırılır: Whisper 5, ses motoru 10 dakika sonra.

## Konuşma tanıma

Cevaplar ve anılar arayüzde 16 kHz tek kanallı PCM olarak kaydedilir, çekirdeğe ham bayt olarak gönderilir ve WAV olarak saklanır. Metne dönüştürme, Whisper'ı kullanıcının diliyle (`tr` ya da `en`) çalıştırır, sessizlikte ortaya çıkan bilinen uydurma ifadeleri ayıklar, ilerlemeyi olaylarla bildirir ve sonucu `raw_text` olarak saklar. Kullanıcının düzeltmeleri ayrıca `edited_text` olarak tutulur; böylece özgün döküme her zaman dönülebilir.

## Yaşantılar

İçe aktarılan kayıtlar, kaldığı yerden devam edebilen bir hattan geçer (`src-tauri/src/experience/worker.rs`):

1. Dosyayı (WAV, MP3, M4A, AAC, FLAC, Ogg ve diğerleri) 16 kHz tek kanala **çözümle**.
2. Silero VAD ile **konuşmayı bul** ve sessizliği atla.
3. Whisper ile yaklaşık 28 saniyelik pencereler halinde **metne dönüştür**. Her pencerenin satırları ve ilerleme işareti tek bir işlemde kaydedilir; bir çökme ya da yeniden başlatma tam kaldığı yerden devam eder.
4. Her satırın sesini CAM++ ile **gömerek** bir konuşmacı vektörü elde et.
5. Vektörleri konuşmacılara **kümele**, ardından her konuşmacıyı kullanıcının kendi ses iziyle ("Ben" olarak gösterilir) ve kullanıcının daha önce isim verdiği kişilerle **eşleştir**.

Metin dökümleri (düz metin, Markdown, SRT, WebVTT ve JSON dışa aktarımları) ses adımlarını atlar: `Ben: …` ya da `Maya: …` gibi konuşmacı etiketli satırlar, dosyada varsa zaman damgalarıyla birlikte doğrudan ayrıştırılır. Kullanıcı bir konuşmacıya isim verdiğinde ya da onu kendisi olarak işaretlediğinde ses izleri güncellenir; böylece sonraki konuşmalar kendiliğinden tanınır.

## Ses klonu

Ses örneği, kullanıcının konuşmasından 10 ila 25 saniye ve onun dökümüdür. Örnek daha uzun bir kayıttan geliyorsa en iyi pencere seçilir ve metnin sesle birebir örtüşmesi için yeniden metne dönüştürülür. `audio8-worker` sesi bu örnekten, ek eğitim olmadan (zero-shot) klonlar. Uzun metinler cümle sınırlarından bölünür ve bölüm bölüm üretilir; biten her bölüm `voice://synthesis-progress` ile duyurulur, böylece geri kalanı bitmeden dinlemeye başlanabilir. Kullanıcı sayfadan ayrılsa da üretim arka planda sürer.

## Yüz klonu

Yüz motoru, LAM ile tek bir fotoğraftan 3B bir Gauss kafası oluşturur ve LAM Audio2Expression ile konuşma sesini yüz hareketlerine dönüştürür. İkisi de uygulamanın `uv` ile kurduğu bir Python ortamında, CPU'da çalışır. Bir klon oluşturmak yaklaşık bir dakika sürer. Arayüz kafayı WebGL ile çizer ve ses klonu konuşurken ifade iziyle hareket ettirir.

## Fotoğrafları anlama

Çekirdek her fotoğraf için:

1. bir SigLIP 2 görüntü gömmesi hesaplar ve
2. Qwen3-VL'den (`127.0.0.1` üzerindeki `llama-server` aracılığıyla) kısa ve nesnel bir İngilizce açıklama ister.

İkisi de `photo_ai` tablosunda saklanır ve kullanıcının fotoğraf dizininde dizinlenir. Sohbet modeli fotoğrafları İngilizce bir sorgunun SigLIP 2 metin gömmesiyle arar (`search_photos`) ve görüntülerin kendisine bakabilir (`view_photos`).

## Hafıza dizini

Arama servisi (`src-tauri/src/search/`) her kullanıcının OpenSearch dizinlerini veritabanıyla eşit tutar:

- Cevaplar, anılar, yazıtlar ve yaşantılar metin kayıtlarına dönüştürülür ve yaklaşık 500 belirteçlik parçalara bölünür.
- Her kaydın `search_index_state` tablosunda bir içerik özeti vardır; yalnızca yeni ya da değişen kayıtlar dizinlenir, silinenler kaldırılır.
- Metinler dile özgü bir çözümleyici kullanır (Türkçe ya da İngilizce kök bulma, durak kelimeleri ve aksan katlama); adlar ve kelime başları için `.exact` ve `.prefix` alt alanları vardır.
- Her dizin, eşlemesinde her alanı açıklayan ve modele hazır sorgu kalıpları veren bir kılavuz taşır.

Durum (kuruluyor, başlıyor, eşitleniyor, hazır, başarısız) ve sayılar Genel bakış sayfasında ve gezinme çubuğunda gösterilir.

## Bir sohbet turu

```mermaid
sequenceDiagram
    participant UI as Arayüz
    participant Core as Rust çekirdeği
    participant P as Sağlayıcı (Claude Code, Codex ya da ağ geçidi)
    participant T as Araçlar (hafıza, fotoğraflar, belgeler, web, MCP)
    UI->>Core: chat_send(oturum, metin, ekler)
    Core->>Core: sistem promptunu kullanıcının dilinde oluştur
    Core->>P: turu prompt, geçmiş ve araçlarla başlat
    loop Model bir şeylere bakmak istedikçe
        P->>T: hafızada ara, fotoğraflara bak, belgeleri oku, web'de ara
        T-->>P: sonuçlar (gereken yerde güvenilmeyen veri olarak işaretli)
        Core-->>UI: chat://message (araştırma izi güncellemeleri)
    end
    P-->>Core: akan cevap
    Core-->>UI: chat://message (akış sırasında metin)
    Core->>Core: mesajı kaydet, başlığı ve kullanımı güncelle
```

- **Sistem promptu.** `src-tauri/prompts/system.<dil>.md` klonun kim olduğunu, nasıl hatırladığını (tahmin ederek değil, arayarak), bulduklarını nasıl anlatacağını ve güvenilmeyen içeriğe nasıl davranacağını tanımlar. Kullanıcının adı, doğum tarihi, yaşı, güncel tarih ve saat dilimi, hafızanın neler içerdiğinin bir özeti ve kullanıcının dizin adlarıyla doldurulur.
- **Sağlayıcılar.** Claude ve ChatGPT abonelikleri resmi Claude Code ve Codex komut satırı istemcileriyle çalışır; API anahtarları ve yerel modeller Bifrost ağ geçidinden geçer ve araç döngüsünü çekirdek yürütür. Model, akıl yürütme düzeyi, bağlam boyutu ve tur sınırını kullanıcı seçer.
- **Araçlar.** OpenSearch MCP köprüsü üzerinden hafıza araması (salt okunur, yalnızca kullanıcının kendi dizinleri), fotoğraf arama ve görüntüleme, eklenen belgeleri okuma, web araması ve sayfa okuma, kullanıcının kendi MCP sunucuları. Klonun kaç paralel sorgu yapacağı ve kaç sonuç okuyacağı ayarlanabilir.
- **Dil.** Klon kullanıcının dilinde konuşur; karşısındaki başka bir dilde yazarsa o dile geçer.
- **Seslendirme.** Sesli okuma açıkken her cevap ses klonuyla seslendirilir ve yüz klonu dudak hareketleriyle eşlik edebilir.

## İlgili belgeler

- [Mimari](architecture.md)
- [Veri modeli](data-model.md#hafıza-dizini)
- [Güvenlik](security.md#güvenilmeyen-içerik-ve-dijital-klon)
