# Veri modeli

BlackShard'ın sakladığı her şey, kullanıcının bilgisayarındaki tek bir veri klasöründedir. Sunucuda hiçbir kopya yoktur.

| Platform | Veri klasörü |
|---|---|
| macOS | `~/Library/Application Support/com.blackshard.desktop/` |
| Windows | `%APPDATA%\com.blackshard.desktop\` |
| Linux | `~/.local/share/com.blackshard.desktop/` |

## Klasör düzeni

```
com.blackshard.desktop/
├── profiles.db                Kullanıcı kaydı
├── users/
│   └── <kullanıcı-kimliği>/   Her kullanıcı için bir klasör (32 onaltılık karakter)
│       ├── blackshard.db      Kullanıcının veritabanı
│       ├── recordings/        Sesli cevaplar, anılar ve içe aktarılan konuşmalar (WAV ve özgün dosyalar)
│       ├── photos/            Rastgele adlarla saklanan fotoğraflar
│       ├── voice/             Ses örneği ve üretilen klipler (voice/samples)
│       ├── face/              Yüz klonu paketi ve yüz animasyon izleri (face/expressions)
│       ├── chat/              Sohbet ekleri ve abonelik sağlayıcılarının çalışma klasörleri
│       └── bifrost/           Bu kullanıcı için API ağ geçidi yapılandırması
├── models/                    İndirilen modeller ve çalışma ortamları; tüm kullanıcılar için ortak
│   ├── ggml-large-v3-turbo-q5_0.bin   Konuşma tanıma
│   ├── audio8/                Ses klonu modeli
│   ├── face/                  Yüz motoru modelleri ve Python ortamı
│   ├── speech/                Konuşma algılama ve konuşmacı tanıma
│   ├── vision/                Fotoğraf açıklama ve görüntü gömme modelleri
│   ├── search/                OpenSearch, eklentileri, Java çalışma ortamı ve MCP köprüsü
│   └── bifrost/               API ağ geçidinin çalıştırılabilir dosyası
└── search/                    OpenSearch düğümünün verileri, yapılandırması ve sertifikaları
```

## Kullanıcı kaydı (`profiles.db`)

| Sütun | Anlamı |
|---|---|
| `id` | Kullanıcı kimliği, 32 onaltılık karakter. Kullanıcının klasörünün adıdır. |
| `display_name` | Karşılama ekranında görünen ad. Büyük-küçük harf farkı gözetmeden benzersizdir. |
| `birth_date` | `YYYY-AA-GG`. Anı takviminin sınırını ve klonun yaşını belirler. |
| `language` | `tr` ya da `en`. Kullanıcının arayüz ve model dili. |
| `created_at`, `last_signed_in_at` | Milisaniye cinsinden Unix zamanı. |
| `kdf`, `kdf_salt`, `key_nonce`, `wrapped_key` | Kullanıcının, şifresinden türetilen bir anahtarla sarılmış veri anahtarı. Bkz. [Güvenlik](security.md#kullanıcılar-ve-şifreler). |
| `password_change_required` | Şifreler eklenmeden önce oluşturulmuş kullanıcılar için işaretlenir. |
| `failed_attempts`, `locked_until` | Art arda yanlış şifre girildiğinde girişi yavaşlatma. |

## Kullanıcının veritabanı (`blackshard.db`)

WAL günlüklü, `synchronous=FULL`, yabancı anahtarları açık ve `trusted_schema` kapalı bir SQLite veritabanı. Tüm zaman damgaları milisaniye cinsinden Unix zamanı, tarihler `YYYY-AA-GG` biçiminde metindir.

### Girişler

| Tablo | İçerik |
|---|---|
| `answers` | Cevaplanan her soru için bir satır (`C01-001` gibi bir `question_id`): `audio_file`, `duration_ms`, `raw_text` (döküm), `edited_text` (kullanıcının düzeltmesi), `transcribed_at`, `edited_at`, `transcription_ms`, `word_count`. |
| `memories` | Her gün için bir satır (`memory_date`); cevaplarla aynı ses ve metin sütunları. |
| `writings` | `id`, `category` (`eser`, `mesaj`, `mektup`, `sosyal`, `belge`, `gorus`, `not`, `diger`), `title`, `platform`, `written_on`, `body`, `word_count` ve kaynak dosyanın `source_name`, `source_kind`, `source_format` bilgileri. |
| `writing_links` | Bir yazıta eklenen bağlantılar, sırasıyla. |
| `photos` | `id`, `owner_kind` (`answer`, `memory`, `writing`, `experience`, `standalone`), `owner_key`, `file_name`, `mime`, `byte_size`, `caption`, `position`, `taken_on`. |

Kullanıcının gördüğü metin, varsa `edited_text`, yoksa `raw_text` olur. Arayüzdeki durum sütunlardan çıkar: ne ses ne metin varsa "Cevapsız", metinsiz ses varsa "Kayıt yapıldı", herhangi bir metin varsa "Kaydedildi" gösterilir.

### Yaşantılar

| Tablo | İçerik |
|---|---|
| `experiences` | İçe aktarılmış bir konuşma: `occurred_on`, `start_time`, `source` (`audio` ya da `text`), `source_name`, `audio_file`, `duration_ms`, işleme `status` değeri (`queued`, `processing`, `ready`, `failed`), `stage`, `processed_ms`, `error`, `word_count`. |
| `experience_segments` | Konuşmanın satırları: `seq`, `start_ms`, `end_ms`, `speaker`, `text` ve o satırın konuşmacı gömmesi. |
| `experience_speakers` | Bir konuşmadaki konuşmacılar: `speaker` anahtarı, `label`, `person_id`, `is_self`, `automatic` ve konuşmacının ses merkezi (centroid). |
| `people` | Kullanıcının isim verdiği kişiler; sonraki konuşmalarda tanınmaları için ses izleriyle birlikte. |
| `self_voice` | Kullanıcının kendisine ait olarak işaretlediği kayıtlardan oluşturulan kendi ses izi. |

Kullanıcının kendi konuşmacısı bir kelimeyle değil, `is_self = 1` ile saklanır. "Ben" ya da "Konuşmacı 2" gibi etiketler, konuşma okunurken etkin dilde üretilir; böylece dil değişince mevcut veriler geçerliliğini korur.

### Ses ve yüz

| Tablo | İçerik |
|---|---|
| `voice_clone` | Ses örneği: `reference_text`, `duration_ms` ve kaynağı (`source_kind`, `source_key`, `clip_start_ms`, `source_duration_ms`). |
| `voice_samples` | Üretilen klipler: `text`, `file_name`, `duration_ms`. |
| `face_clone` | Yüz klonu: `source_kind` (kamera ya da yükleme), `generation_ms`. |

### Sohbet

| Tablo | İçerik |
|---|---|
| `chat_sessions` | `id`, `title`, zaman damgaları. |
| `chat_messages` | `session_id`, `seq`, `role` (`user` ya da `assistant`), `content` (JSON: kullanıcının metni ve ekleri ya da asistanın metin, not ve araç blokları), `status` (`streaming`, `done`, `error`, `stopped`), `error`, `model`, `provider`, `usage`, `audio_file` ve bir konuşmayı sürdürmek için kullanılan sağlayıcı oturum kimlikleri. |

### Ayarlar, gizli bilgiler ve dizin durumu

| Tablo | İçerik |
|---|---|
| `settings` | Sohbet ayarları, araç sunucuları ve API sunucusu gibi anahtar-değer ayarları (`serve.config`: açık mı, bağlantı noktası, yerel ağ erişimi, hangi hizmetlerin çalıştığı ve MCP modu; `serve.keys`: anahtar adları, ipuçları, SHA-256 parmak izleri, geçerlilik süreleri ve istek sınırları; anahtarların kendisi asla saklanmaz). |
| `secrets` | API anahtarları ve diğer gizli bilgiler; her biri kullanıcının veri anahtarıyla şifrelenmiş (`nonce`, `ciphertext`). |
| `search_index_state` | Hafıza dizinindeki her kayıt için içerik özeti, parça sayısı ve dizinlenme zamanı. Dizinin yalnızca değişenleri eşitlemesini sağlar. |
| `photo_ai` | Her fotoğraf için görüntü gömmesi, üretilen açıklama, bunları üreten modeller ve hata sayıları. |

### Geçişler

İki veritabanı da `PRAGMA user_version` ile sürümlenir. Bir veritabanı açılırken geçişler sırayla ve bir işlem (transaction) içinde çalışır; işlenmeden önce yabancı anahtar denetiminden geçmeleri gerekir. Kullanıcı şeması `src-tauri/src/db.rs`, kayıt şeması `src-tauri/src/profiles.rs` dosyasında tanımlıdır. Veritabanı uygulamadan daha yeni olan bir engram reddedilir.

## Hafıza dizini

Her kullanıcının iki OpenSearch dizini vardır; kesinti olmadan yeniden kurulabilmeleri için takma adlar (alias) üzerinden kullanılırlar.

| Dizin | Ad | İçerik |
|---|---|---|
| Metin | `bs-text-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-text-<kullanıcı-kimliği>` | Yaklaşık 500 belirteçlik parçalara bölünmüş cevaplar, anılar, yazıtlar ve yaşantılar. |
| Fotoğraflar | `bs-photos-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-photos-<kullanıcı-kimliği>` | Her fotoğraf için açıklamalarını ve SigLIP 2 görüntü vektörünü içeren bir belge. |

**Metin alanları:** `kind` (`answer`, `memory`, `writing`, `experience`), `record_id`, `record_key` (`kind:record_id`), `chunk_index`, `chunk_count`, `title`, `content` (`content.exact` ve `content.prefix` alt alanlarıyla), `section_code`, `section_title`, `question_group`, `writing_category`, `writing_platform`, `writing_source`, `event_date`, `event_time`, `event_year`, `participants`, `origin`, `updated_at`.

**Fotoğraf alanları:** `photo_id`, `owner_kind`, `record_key`, `user_caption`, `ai_caption`, `taken_on`, `event_year`, `mime`, `updated_at`, `embedding` (`knn_vector`).

Metin alanları dile özgü bir çözümleyici kullanır: Türkçe ya da İngilizce kök bulma ve durak kelimeleri ile aksan katlama. Dil dizin adının bir parçasıdır; bu yüzden kullanıcının dili değişince yeni bir dizin kurulur ve eskisi silinir. Her dizin, eşleme `_meta` alanında her alanı sohbet modeline açıklayan bir kılavuz taşır.

## İlgili belgeler

- Dışa aktarım dosyası için [Engram formatı](engram-format.md)
- Şifrelerin ve gizli bilgilerin nasıl korunduğu için [Güvenlik](security.md)
- Dizinin nasıl kurulduğu ve arandığı için [Yapay zekâ hattı](ai-pipeline.md)
