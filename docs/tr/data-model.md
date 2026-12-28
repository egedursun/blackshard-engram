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
├── terms.json                 Koşulları kabul edilen uygulama sürümü
├── users/
│   └── <kullanıcı-kimliği>/   Her kullanıcı için bir klasör (32 onaltılık karakter)
│       ├── blackshard.db      Kullanıcının veritabanı
│       ├── recordings/        Sesli cevaplar, anılar ve içe aktarılan konuşmalar (WAV ve özgün dosyalar)
│       ├── photos/            Rastgele adlarla saklanan fotoğraflar
│       ├── media/             Olduğu gibi kopyalanıp rastgele adlarla saklanan video ve ses ekleri
│       ├── media-features/    media/ içindeki videoların ve kayıtların Lighthouse arama öznitelikleri (safetensors)
│       ├── voice/             Ses örneği ve üretilen klipler (voice/samples)
│       ├── face/              Yüz klonu paketi
│       ├── body/              Beden klonu: sekiz orijinal fotoğraf (body/photos) ve iskeletli model (body/model)
│       ├── dna/               DNA dosyaları: her dosya genotip diziniyle birlikte (dna/files/<id>) ve bir dosya incelenirken çalışma klasörü (dna/work)
│       ├── profile/           Profil fotoğrafı (profile/photo.jpg) ve konuşan yüzün canlandırdığı kırpılmış yüz (profile/talk)
│       ├── chat/              Klona gönderilen bütün dosyalar ve belgelerle görsellerin özgünleri dahil ajan hafızası dosyaları (chat/memory), gerçek dosya olarak her yapıt (chat/artifacts), PNG olarak her çizim (chat/drawings), MP3 olarak her şarkı (chat/songs), insanların gönderdiği kayıtların Lighthouse arama öznitelikleri (chat/memory-features), henüz gönderilmemiş ekler (chat/staging) ve abonelik sağlayıcılarının çalışma klasörleri
│       ├── sync/              Bu kullanıcının Cloud Sync durumu (bkz. Cloud Sync dosyaları)
│       ├── specter-work/      Çalışma alanı açık bir Specter'la her konuşmaya bir oda: files/ ve tmp/; hiç eşitlenmez ve dışa aktarılmaz, konuşmayla silinir
│       ├── engines/           Bu kullanıcının kendi Claude Code, Codex ve Grok Build klasörleri (engines/claude, engines/codex, engines/grok) ve oturumları; dışa aktarılmaz
│       └── bifrost/           Bu kullanıcı için API ağ geçidi yapılandırması
├── models/                    İndirilen modeller ve çalışma ortamları; tüm kullanıcılar için ortak
│   ├── ggml-large-v3-turbo-q5_0.bin   Konuşma tanıma
│   ├── voice/                 Ses motoru modeli (VoxCPM2) ve Python ortamı
│   ├── face/                  Yüz motoru modelleri ve Python ortamı
│   ├── talk/                  Konuşan yüz modelleri (ampixa-talkinghead, duygu sınıflandırıcı), Python ortamı ve hız testi sonucu
│   ├── body/                  Beden motoru modelleri ve Python ortamı
│   ├── dna/                   DNA veri paketi (başvuru panelleri, genetik haritalar, Haplogrep, tablolar) ve DNA motorunun Python ortamı
│   ├── speech/                Konuşma algılama ve konuşmacı tanıma
│   ├── tagging/               Alan etiketleme modeli (multilingual-e5-small) ve her dilin soru vektörleri
│   ├── vision/                Fotoğraf açıklama ve görüntü gömme modelleri
│   ├── perception/            Görüntü ve ses algısı modelleri ve algı motorunun Python ortamı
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
| `gender` | `male`, `female` ya da `other`; kullanıcı oluşturulurken seçilir, Hesap sayfasından değiştirilebilir. Klon kendini buna göre tanır. |
| `created_at`, `last_signed_in_at` | Milisaniye cinsinden Unix zamanı. |
| `kdf`, `kdf_salt`, `key_nonce`, `wrapped_key` | Kullanıcının, şifresinden türetilen bir anahtarla sarılmış veri anahtarı. Bkz. [Güvenlik](security.md#kullanıcılar-ve-şifreler). |
| `password_change_required` | Şifreler eklenmeden önce oluşturulmuş kullanıcılar için işaretlenir. |
| `failed_attempts`, `locked_until` | Art arda yanlış şifre girildiğinde girişi yavaşlatma. |
| `ancestors` | Profilin soyundan geldiği kimliklerin JSON dizisi; doğrudan ebeveyn ilk sırada. Bu bilgisayarda oluşturulan profilde boştur. Arayüzde gösterilmez. |
| `identity_public`, `identity_nonce`, `identity_secret` | Profilin Ed25519 kimlik anahtar çifti: açık anahtar ve veri anahtarıyla şifrelenmiş gizli anahtar. Bkz. [Güvenlik](security.md#kullanıcılar-ve-şifreler). |
| `credit_key_nonce`, `credit_key_secret` | Profilin veri anahtarıyla şifrelenmiş kredi anahtarı; yalnızca sistemin anahtar zinciri çalışmadığında kullanılır. Diğer durumlarda boştur. |
| `mobile_nonce`, `mobile_secret` | Profilin veri anahtarıyla şifrelenmiş telefon bağlantısı (anahtarı ve sertifikası, portu, modu ve eşleşmiş cihazlar); yalnızca sistemin anahtar zinciri çalışmadığında kullanılır. Diğer durumlarda boştur. |

## Kullanıcının veritabanı (`blackshard.db`)

WAL günlüklü, `synchronous=FULL`, yabancı anahtarları açık ve `trusted_schema` kapalı bir SQLite veritabanı. Tüm zaman damgaları milisaniye cinsinden Unix zamanı, tarihler `YYYY-AA-GG` biçiminde metindir.

### Girişler

| Tablo | İçerik |
|---|---|
| `answers` | Cevaplanan her soru için bir satır (`C01-001` gibi bir `question_id`): `audio_file`, `duration_ms`, `raw_text` (döküm), `edited_text` (kullanıcının düzeltmesi), `transcribed_at`, `edited_at`, `transcription_ms`, `word_count`. |
| `memories` | Her anı için bir satır (`id`); cevaplarla aynı ses ve metin sütunları. Ne zaman olduğu `date_spec` içindedir: bir gün (`2003-03-14`), bir ay (`2003-03`), bir mevsim (`2003-summer`; `2004-winter` Aralık 2003'ten Şubat 2004'e kadardır), bir yıl (`2003`), bir yaş (`age:8` ya da `age:7-8`) veya bir yıl aralığı (`1995..1998`). `date_from` ve `date_to` anının kapsayabileceği günleri tutar; doğum tarihi ve bugünle kırpılır, doğum tarihi değişince yeniden hesaplanır. Bir güne istenildiği kadar anı eklenebilir. |
| `writings` | `id`, `category` (`eser`, `mesaj`, `mektup`, `sosyal`, `belge`, `gorus`, `not`, `diger`), `title`, `platform`, `written_on`, `body`, `word_count`, kaynak dosyanın `source_name`, `source_kind`, `source_format` bilgileri ve Diğer için üslup kanalı ile hedefi (`style_channel` `chat`/`long`, `style_target` `self`/`public`/`recipient`, `style_by` `engrave`/`owner`; sahibin seçimi hiç değiştirilmez). |
| `writing_links` | Bir yazıta eklenen bağlantılar, sırasıyla. |
| `writing_recipients` | Bir Mesaj'ın ya da Mektup'un (ya da birine yazılmış bir Diğer yazısının) yazıldığı kişiler: `writing_id`, `person_id`, `position`. Yazı ya da kişi silinince giderler. |
| `anecdotes` | Her anekdot için bir satır: başka birinin kullanıcı hakkında hatırladığı, kendi sözleriyle anlattığı bir şey. `memories` ile aynı ses, metin ve tarih sütunları; doğum tarihi değişince onlarla birlikte yeniden hesaplanır. Anekdotlar anılardan ayrı tutulur; böylece ikiz başkasının anısını hiçbir zaman kendi anısı sanmaz. |
| `anecdote_tellers` | Her anekdotu kimin anlattığı: `person_id` ve adının bir kopyası (`name`). Kişi silinirse `person_id` boşalır, ad kalır. |
| `photos` | `id`, `owner_kind` (`answer`, `memory`, `writing`, `experience`, `standalone`, `person`, `anecdote`), `owner_key`, `file_name`, `mime`, `byte_size`, `caption`, `position`, `taken_on`. Bir kişinin en fazla bir fotoğrafı olur. |
| `media` | Video ve ses ekleri: `id`, `kind` (`video`, `audio`), `owner_kind` (`answer`, `memory`, `anecdote`, `writing`, `experience`, `standalone`), `owner_key`, `file_name`, `original_name`, `mime`, `byte_size`, isteğe bağlı `caption`, `position` ve tek başına video ve sesli anılar için `taken_on`. Metne dönüştürülmezler; görüntü ve ses algısı açıkken ne gösterdikleri ve nasıl duyuldukları açıklanır ve dizinlenir (aşağıya bak). Bir kayıtta en fazla beş video ve beş ses kaydı olur ve kayıtla birlikte silinirler. |

Kullanıcının gördüğü metin, varsa `edited_text`, yoksa `raw_text` olur. Arayüzdeki durum sütunlardan çıkar: ne ses ne metin varsa "Cevapsız", metinsiz ses varsa "Kayıt yapıldı", herhangi bir metin varsa "Kaydedildi" gösterilir.

### Üslup

| Tablo | İçerik |
|---|---|
| `style_labels` | Bir önce kaydının etiketlenen her paragrafı için bir satır: `record_key`, `ord` (kayıttaki yeri), `hash` (metninin SHA-256'sı), `form` (`chat:<rol>-<yakinlik>`, `long:<rol>-<yakinlik>`, `long:self`, `long:public`; kişileri farklı hücrelerdeyse boş), `options` (seçenek ID'lerinin JSON listesi; paragraf atlandıysa boş), `schema_version`, `model`, `created_at`. Paragraf metni saklanmaz. |
| `style_profiles` | Form ve seçenek başına `k` (seçeneğin görüldüğü paragraf sayısı), `n` (formdaki etiketli paragraf sayısı) ve `rate` (k/n). Etiketler ya da formlar değişince etiketlerden yeniden kurulur. |

Üslup şemasının kendisi `src-tauri/style/schema.json` dosyasıdır; bkz. [Yapay zekâ hattı](ai-pipeline.md#üslup). İki tablo da dizinlenmez ve hiçbir araçtan okunamaz.

### Yaşantılar

| Tablo | İçerik |
|---|---|
| `experiences` | İçe aktarılmış bir konuşma: `occurred_on`, `start_time`, `source` (`audio` ya da `text`), `source_name`, `audio_file`, `duration_ms`, işleme `status` değeri (`queued`, `processing`, `ready`, `failed`), `stage`, `processed_ms`, `error`, `word_count`. |
| `experience_segments` | Konuşmanın satırları: `seq`, `start_ms`, `end_ms`, `speaker`, `text` ve o satırın konuşmacı gömmesi. |
| `experience_speakers` | Bir konuşmadaki konuşmacılar: `speaker` anahtarı, `label`, `person_id`, `is_self`, `automatic` ve konuşmacının ses merkezi (centroid). |
| `people` | Kullanıcının hayatındaki herkes, tek tabloda: rehber dosyasından (vCard) aktarılan, elle eklenen ya da bir konuşmada konuşmacı olarak adlandırılan kişiler (`source`: `vcard`, `manual`, `speaker`). Sütunlar: `name` (adların benzersiz olması gerekmez), `nickname`, `relation` (kullanıcı için kim olduğu, kendi sözleriyle), `title`, `organization`, `description` ve sonraki konuşmalarda tanınmasını sağlayan `voiceprint`. |
| `person_dates` | Kişinin önemli günleri: serbest bir `label` (doğum günü, yıl dönümü gibi), `month`, `day` ve isteğe bağlı `year`. |
| `person_contacts` | Kişinin telefonları, e-posta ve posta adresleri (`kind`), her biri isteğe bağlı bir `label` ile. |
| `self_voice` | Kullanıcının kendisine ait olarak işaretlediği kayıtlardan oluşturulan kendi ses izi. |

Kullanıcının kendi konuşmacısı bir kelimeyle değil, `is_self = 1` ile saklanır. "Ben" ya da "Konuşmacı 2" gibi etiketler, konuşma okunurken etkin dilde üretilir; böylece dil değişince mevcut veriler geçerliliğini korur.

### Ses ve yüz

| Tablo | İçerik |
|---|---|
| `voice_clone` | Ses örneği: `reference_text`, `duration_ms` ve kaynağı (`source_kind`, `source_key`, `clip_start_ms`, `source_duration_ms`). |
| `voice_samples` | Üretilen klipler: `text`, `file_name`, `duration_ms`. |
| `face_clone` | Yüz klonu: `source_kind` (kamera, yükleme ya da profil fotoğrafı), `generation_ms`. |
| `body_clone` | Beden klonu: `height_cm`, isteğe bağlı `weight_kg` (yalnızca bilgi), dokunun fotoğraflardan gelen oranı (`coverage`) ve `generation_ms`. |
| `dna_files` | Ham DNA dosyaları: `name`, `bytes`, `sha256` (tekil), `status` (`pending`, `running`, `done`, `failed`), dosyanın ne olduğu (`kind`: `chip` ya da `wgs`, `vendor`, `build`, `sex`, `genotypes`), başarısız bir incelemenin `error` metni, incelendiği veri paketi sürümü (`pack`) ve süresi (`seconds`). |
| `dna_results` | Her dosyanın inceleme sonuçları, `section` bazında (`source`, `markers`, `clinvar`, `notable_variants`, `mtdna`, `y`, `homozygosity`, `continental_ancestry`, `regional_ancestry`, `neanderthal`, `polygenic_scores`, `drug_response`), JSON olarak. |

### Sohbet

| Tablo | İçerik |
|---|---|
| `chat_sessions` | `id`, `title`, zaman damgaları ve `speaker` ile `speaker_source`: klonun kiminle konuştuğu; kişinin kendisi girdiyse `user`, klon konuşmadan çıkardıysa `agent`; bilinmiyorsa boş. `read_at`, kişinin sohbete en son baktığı an; ondan sonra klonun yazdığı bir mesaj varsa sohbet okunmamış görünür. |
| `chat_messages` | `session_id`, `seq`, `role` (`user` ya da `assistant`), `content` (JSON: kullanıcının metni ve ekleri ya da asistanın metin, not ve araç blokları), `status` (`streaming`, `done`, `error`, `stopped`), `error`, `model`, `provider`, `usage`, `audio_file`, `specter` (cevabı veren Specter; Varsayılan'da boş) ve bir konuşmayı sürdürmek için kullanılan sağlayıcı oturum kimlikleri. |

### Klondan sonraki hayat

Kişi klonlandıktan sonra klonun yaşadıkları; engram türlerinin aynası olan tablolarda tutulur ve engram tablolarına asla yazılmaz. Her satır nereden geldiğini saklar: `session_id` (sohbet silinse de kalır, yabancı anahtar yok), `message_seq`, `speaker` ve sadeleştirilmiş `speaker_key` (belirli birine ait değilse boş), `source` (`chat`, `api`, `mcp`, `collective`, `auto`, `migration` ya da `owner`), `actor` (`clone`, `subagent:<hat>`, `proactive`, `engrave`, `auto` ya da `owner`) ve `owner_edited_at` (kişi düzenlediğinde ya da eklediğinde dolar; klon böyle bir satırı asla ezmez).

| Tablo | İçerik |
|---|---|
| `post_memories` | Klonun tuttuğu bir anı: `date_spec`, `date_from`, `date_to` (engram anılarıyla aynı biçimler), `body`, `word_count`. |
| `post_writings` | Bir yazı: bir not (`category` `not`, `title`, `body`) ya da klonun yazdığı bir parça (`artifact_id`; metni yapıttan okunur; `category` `not` dışındaki Yazıtlar kategorilerinden biri, klon ya da Engrave seçene kadar boş). |
| `post_anecdotes` | Birinin klona kişiyle ilgili anlattığı: tarihler, `body`, `teller_person_id` (bir engram kişisi), `teller_post_id`, `teller_name`. |
| `post_people` | Birinde değişen: `person_id` engram kişisini salt okunur gösterir (adın bir kopyasıyla) ya da klondan sonra tanışılan biri için boştur; `relation`, `rol`, `yakinlik`, `title`, `organization`, `note`. Kişi ve konuşmacı başına bir satır; anlatan için engram değerlerinin yerine bu satır, sonra konuşmacısız satırlar kullanılır. |
| `post_experiences` | Konuşma başına bir: `occurred_on`, `start_time`, `title`, `summary` (parça parça yazılır), `summary_covered_seq`, `captured_seq`, `message_count`, `word_count`, `last_message_at`. Sohbeti silmek yaşantısını da siler. |
| `post_experience_segments` | Konuşma satır satır: `seq`, `at_ms`, `is_self` (klonun kendi sözleri), `label`, `text`. Sohbeti geri sarmak geri alınan satırları kaldırır. |
| `post_forgotten` | Klonun ya da kişinin unuttuğu: `record_key`, kısa bir `summary`, `session_id`, `speaker`, `actor`, `forgotten_at`. |
| `post_text_index_state`, `post_people_index_state` | Metin ve kişiler dizinlerindeki her kaydın içerik özeti ve parça sayısı. |

Engram kişilerinde ayrıca `rol` (`partner`, `ust`, `esit`, `alt`) ve `yakinlik` (`yakin`, `uzak`, `hasim`) vardır: saklanır, boşsa Engrave doldurur, uygulamada görünür ve düzenlenir; prompt'a konmaz.

### Ajan hafızası

İnsanların klona gönderdikleri ve klonun kendi üretimleri; yukarıdaki engram kayıtlarından ayrı tutulur ve onları asla değiştirmez.

| Tablo | İçerik |
|---|---|
| `agent_memory` | Her kayıt için bir satır: `kind` (`summary`: bir konuşmanın otomatik özeti, oturum başına bir tane ve salt okunur; `note`: klonun kaydetmeye karar verdiği bir anı; `document`, `image`, `audio`, `video`, `package` ve `file`: sohbette ya da API üzerinden ona gönderilenler, sohbet silinince de kalır), `session_id`, `speaker` ve harfleri katlanmış `speaker_key` (anonim kayıtlarda boş), `source` (`auto`, `chat`, `api` ya da `mcp`), `title`, `content`, `file_name` (gönderilen her dosya `chat/memory` içinde durur), `mime`, `byte_size`, `chars`; özetlerde ayrıca `message_count`, `covered_seq`, `started_at` ve `last_message_at`; ses kayıtları ve videolarda `heard` (`pending`, `ready` ya da `failed`) ve `duration_ms`; belgelerde ve görsellerde `original_name`, yani çıkarılmış metnin ya da küçültülmüş görselin yanında saklanan özgün dosya. Bunların `content` alanı duyulanlardır, bir paketinki adı ve içindeki dosyalardır. |
| `agent_image_ai` | Her sohbet görseli için görüntü gömmesi, üretilen açıklama, bunları üreten modeller ve hata sayıları (`photo_ai` ile aynı sütunlar). |
| `agent_index_state` | Her ajan hafızası kaydının ve yapıtın dizinlerdeki içerik özeti ve parça sayısı. |
| `artifacts` | Klonun yazdığı her yapıt için bir satır: `kind` (`document`, `code`, `html`, `svg`, Markdown deste için `slides`, formüllü CSV tablosu için `sheet`), `language` (kod için), `title`, güncel `version` ile `chars` ve `lines`, `session_id` (sohbet silinince boşaltılır), `speaker` ve `speaker_key`, `source` (`chat`, `api` ya da `mcp`) ve `key_id` (onu yazan isteğin API anahtarı varsa; o anahtar onu değiştirebilir). |
| `drawings` | Klonun yaptığı her çizim için bir satır: `title`, İngilizce `prompt`, `depicts`, `seed`, `model` ve `revision`, `width`, `height`, `steps`, `reason` (`request` ya da `proactive`), `chat/drawings` içindeki `file_name`, `byte_size`, `session_id` ve `message_id`, `speaker` ve `speaker_key`, `source` (`chat`, `api` ya da `mcp`). |
| `agent_made_files` | Klonun çalışma klasöründe oluşturduğu her dosya ya da klasör için bir satır: `file_create` ile, bir kabuk komutuyla (yeni bir klasör tek satırdır) ya da bir yapıtı dışa aktararak (`how`: `file`, `shell` ya da `export`). Klon dosyayı taşıdığında `path` onu izler; var olan bir dosyayı düzenlemek yalnızca klonun yaptığı bir dosyanın `updated_at` değerini günceller, başka yerlerdeki dosyalar hiç eklenmez. `session_id` (sohbet silinince boşalır), `speaker` ve `source` (`chat`, `api` ya da `mcp`). Bir satırı listeden kaldırmak dosyaya dokunmaz. |
| `drawing_ai` | Her çizimin SigLIP 2 vektörü (`agent_image_ai` ile aynı sütunlar). |
| `drawing_index_state` | Çizimler dizininde zaten bulunanlar. |
| `songs` | Klonun bestelediği her şarkı için bir satır: `title`, İngilizce `style`, `lyrics` (enstrümantalde boş), `language`, `voice` (klon kendisi söylediyse `own`, `other` ya da enstrümantal için `none`), `recorded` (kendi sesiyle söylenen şarkıda: kişinin ses kaydı şarkıcıya tınısını verdiyse 1, ses yalnızca tarif edildiyse 0; eski şarkılarda ve diğer seslerde boş), `lines` (söylenen dizeler, milisaniye cinsinden başlangıç ve bitiş zamanlarıyla, JSON olarak; model zamanlayabildiyse), `about`, `bpm`, `keyscale`, `timesignature`, `duration_ms`, `seed`, `model` ve `revision`, `reason` (`request` ya da `proactive`), `chat/songs` içindeki `file_name`, `byte_size`, `session_id` ve `message_id`, `speaker` ve `speaker_key`, `source` (`chat`, `api` ya da `mcp`). |
| `song_index_state` | Şarkılar dizininde zaten bulunanlar. |
| `artifact_versions` | Her yapıtın her sürümü: zstd ile sıkıştırılmış `content`, onu oluşturan işlem (`create`, `rewrite`, `replace`, `insert`, kişinin yaptığı `edit`, `restore`) ve onu yazan asistan mesajının `message_id` değeri; yeniden üretilen bir cevabın sürümlerini geri almak için kullanılır. |

Bir kişiye bağlı kayıt yalnızca klon o kişiyle konuşurken görünür; anonim kayıtlar herkese görünür. Bir sohbet silinince özeti, belgeleri ve görselleri de silinir; klonun o sohbette kaydettiği anılar ve yazdığı yapıtlar kalır.

### Görevler ve tetikleyiciler

| Tablo | İçerik |
|---|---|
| `agent_tasks` | Klonun tuttuğu görevler: `title`, `details`, `status` (`open`, `in_progress`, `done`, `cancelled`), `due` (bir gün ya da yerel bir saat), `session_id`, `speaker` ve `speaker_key`, `source`. |
| `agent_task_notes` | Bir görevin geçmişi: klonun ilerledikçe eklediği numaralı notlar. |
| `agent_triggers` | Kendiliğinden bir konuşma başlatan işler: `name`, `kind` (`at`, `cron`, `webhook`, `folder`, `watch`), `spec` (zamanı, düzeni ya da klasörü; izlemede izlenen `command` ya da WebSocket `url`), `prompt`, `enabled`, `token` (web adresinin gizli kısmı), çalışmaların gittiği konuşma, `specters` (varsa kurulduğu Specter'lar; o zaman kurulduğu konuşmaya düşer), `next_run_at`, `last_run_at`, `last_status`, `last_error`, `runs` ve `key_id` (onu kuran API anahtarı varsa; çalışmaları o sahibi korur). |
| `agent_trigger_runs` | Bir tetikleyicinin her çalışması: neden başladığı (`schedule`, `missed`, `manual`, `webhook`, `folder`, `watch`), `status` (`running`, `done`, `error`, `skipped`), hata, taşıdığı `event` (örneğin bir izlemenin yazdığı satırlar), konuşması, ne zaman yapılması gerektiği, başlama ve bitiş zamanı. Tetikleyici başına son 200 çalışma tutulur. |
| `agent_helper_runs` | `agent_run` ile başlatılan yardımcılar: çalışma ve sıra numarası, konuşma, başlık, verilen görev, `status` (`running`, `done`, `error`, `stopped`), adım sayısı, o anki araç, kaydedilen adımlar (`blocks`, JSON), rapor ve raporun konuşmaya teslim edilip edilmediği. Konuşmasıyla birlikte silinir. |
| `agent_helper_messages` | Bir yardımcının çalışırken onu başlatan ajana `parent_message` ile gönderdiği mesajlar: çalışma, sıra, konuşma, metin, zaman ve teslim edilip edilmediği. Çalışmayı kimin başlattığı `agent_helper_runs.parent` sütunundadır (`chat`, `api`, `mcp`). Konuşmasıyla birlikte silinir. Yardımcı çalışmaları (`agent_helper_runs`), görevler (`agent_tasks`) ve tetikleyiciler (`agent_triggers`) nereden geldiklerini de saklar: `key_id` (API anahtarı), `origin_source` (`chat`, `api`, `mcp`, `wake`, `trigger`, `helper`), `parent_job` (onları yapan kancalı iş) ve `origin_metadata` (o işin istek metadata'sı, JSON). |
| `agent_proactive_runs` | Önce yazmanın son 500 uyanışı: başlangıç ve bitiş, sonuç (`running`, `spoke`, `silent`, `error`) ve her kontrol: kişisi, konuşması, adımları (JSON), ne yazdığı ya da neden sessiz kaldığı. |
| `agent_file_checkpoints` | Dosya araçlarının değiştirdiği dosyaların önceki içeriği, konuşma ve zamana göre; geri dönerken geri konabilsin diye (20 MB'tan büyük dosyalar tutulmaz), bir de `file_move` ve `file_delete`'in yaptığı taşımalar (`moved_to`; silinen bir şey, hiçbir kayıt noktası ona ihtiyaç duymayana kadar `chat/deleted` içinde kenarda durur). Konuşmasıyla birlikte silinir. |

### Ayarlar, gizli bilgiler ve dizin durumu

| Tablo | İçerik |
|---|---|
| `settings` | Sohbet ayarları, araç sunucuları ve API sunucusu gibi anahtar-değer ayarları (`computer`: kabuk ve dosya araçlarının çalışma klasörü, izin modu ve ağ erişimi; `computer.rules`: komutlar, dosya yolları ve uygulamalar için kalıcı izin kuralları; `computer.apps`: ekran kontrolünde engellenen uygulamalar; `proactive`: klonun önce yazıp yazmayacağı, ne sıklıkla düşüneceği (bir sayı ve birimi: dakika, saat, gün, hafta ya da ay), sessiz saatleri, kendiliğinden yazdığı konuşmalar (anonim kullanıcı için bir tane, her kişi için ayrı bir tane) ve kontrollerinin durumu; `proactive_inner`: operatörün kendiliğinden uyanışa (tekrarlı olanları sohbetlere de) koyduğu iç hal öğeleri (tür, metin, tek sefer ya da tekrarlı); `notifications`: kişinin hangi bildirimleri istediği; `serve.config`: açık mı, bağlantı noktası, yerel ağ erişimi, hangi hizmetlerin çalıştığı ve MCP modu; `serve.keys`: anahtar adları, ipuçları, SHA-256 parmak izleri, geçerlilik süreleri ve istek sınırları; anahtarların kendisi asla saklanmaz; `engrave.*`: yayımlanmış kimlik kartı, kayıt parmak izleri ve sürmekte olan bir Engrav ile tamamlanan bölümleri; `tagging.generation`: Engrav etiketleri her yeniden hesapladığında değişir; `chat.tools`: araç sunucuları, her birinde kapatılan araçlar ve dış sunucuların Specter konuşmalarına katılıp katılmadığı; `specters`: Duraklat switch'i ve her Specter'ın türü, Custom adı, alanları ve modu, açık ya da kapalı olduğu, mikro kredi cinsinden cevap başı fiyatı, erişim tablosu ve çalışma alanı switch'i; `specters.hidden`: Legacy dışındaki bütün Specter'lardan çıkarılan kayıt anahtarları; `specters.session.<oturum>`: bir konuşmanın konuştuğu Specter'lar, her sohbet turunda sohbet ayarlarının `specter` değerinden yazılır; `specters.limits`: çalışma alanı odalarının GB cinsinden toplam disk sınırı; `engrave.specter.<id>`: bir Specter'ın kartı (ana kartın biçiminde Markdown); `engrave.spectral.<id>.<bölüm>`: sürmekte olan bir Engrav'da tamamlanan bir Specter kartı bölümü; `search.tags_settled.photos` ve `search.tags_settled.media`: fotoğraf ve dosya belgelerinin en son hangi kayıt etiketlerini aldığı; `profile_photo`: profil fotoğrafının boyutu, avatar için kare kırpma alanı (fotoğrafın oranı olarak), ışık ve netlik ölçümleri, kameradan mı dosyadan mı geldiği ve son değişme zamanı). |
| `secrets` | API anahtarları ve diğer gizli bilgiler; her biri kullanıcının veri anahtarıyla şifrelenmiş (`nonce`, `ciphertext`). |
| `search_index_state` | Hafıza dizinindeki her kayıt için içerik özeti, parça sayısı ve dizinlenme zamanı. Dizinin yalnızca değişenleri eşitlemesini sağlar. |
| `people_index_state` | Aynısı, kişiler dizini için. |
| `photo_ai` | Her fotoğraf için görüntü gömmesi, üretilen açıklama, bunları üreten modeller ve hata sayıları. |

### Görüntü ve ses algısı

Aynı sütunlara sahip iki tablo takımı: engramın videoları ve kayıtları için `media_…` (üst kayıt `media.id`, sütun `media_id`), insanların klona gönderdiği kayıtlar için `agent_media_…` (üst kayıt `agent_memory.id`, sütun `memory_id`). Satırlar üst kayıtlarıyla birlikte silinir.

| Tablo | İçerik |
|---|---|
| `media_ai_segments`, `agent_media_ai_segments` | Her gözlem penceresi için bir açıklama: `modality` (`visual` ya da `audio`), dosyadaki `window_start_ms` ve `window_end_ms`, İngilizce `caption`, `language`, `model` ve `model_revision`, `source` (endeksleme aralığındakiler için `index`, bir aracın istek üzerine yaptıkları için `request`; yalnızca `index` açıklamaları dizinlenir) ve `created_at`. Dosya, kip ve pencere başına bir satır. |
| `media_ai_runs`, `agent_media_ai_runs` | Dosya ve aşama (`visual`, `audio`, `video_features`, `audio_features`) başına bir satır: `status` (`done`, dosyada o akış yoksa `absent`, `failed`), `duration_ms`, `failures` ve `last_error`; öznitelikler için ayrıca `media-features` ya da `chat/memory-features` içindeki öznitelik dosyasının `file_name`'i, kaynak dosyanın SHA-256'sı (`source_hash`), `encoder`, `fingerprint` (sabitlenmiş kodlayıcı ve bütün ön işleme ayarları), `format` (`safetensors/f32`), `clip_ms` ve `clips`. Parmak izi tuttukça öznitelikler yeniden kullanılır. |
| `media_index_state`, `agent_media_index_state` | İki medya dizininde zaten olanlar. |

`perception.enabled` ayarı kullanıcı için algının açık olup olmadığını tutar.

### Geçişler

İki veritabanı da uygulanan her geçiş adımını `schema_steps` tablosuna yazar; `PRAGMA user_version` uygulanan en yüksek adımı tutar, böylece eski sürümler de daha yeni bir veritabanını tanır. Bir veritabanı açılırken listede olup kayıtlı olmayan her adım küçükten büyüğe çalışır; her adım kendi `schema_steps` satırıyla birlikte tek bir işlem (transaction) içindedir ve işlenmeden önce yabancı anahtar denetiminden geçmesi gerekir. Daha yüksek bir adım çalıştıktan sonra gelen küçük numaralı bir adım da çalışır ve `late` olarak kayda geçer. Adım kaydından önceki bir veritabanı, `user_version` değerine kadar bütün adımları uygulanmış sayılır. Aynı numaradan iki adım içeren ya da sırası bozuk bir liste, hiçbir şey yazılmadan reddedilir. Kullanıcı şeması `src-tauri/src/db.rs`, kayıt şeması `src-tauri/src/profiles.rs` dosyasında tanımlıdır. Bu uygulamanın tanımadığı bir adımı içeren veritabanı ya da engram daha yeni sayılır ve reddedilir.

## Cloud Sync dosyaları

Her profil Cloud Sync durumunu `users/<kullanıcı-id>/sync/` içinde tutar; bu klasör dışa aktarıma ve sync'e hiç girmez:

| Dosya | Anlamı |
|---|---|
| `state.json` | Cloud Sync'in başlatılıp başlatılmadığı, son sync zamanı, nesli ve boyutu, Senkronizasyon sekmesinde gösterilen not, son hata ve yarıda kalıp profil açılınca devam etmesi gereken bir yükleme olup olmadığı. |
| `cache.json` | Her dosyanın boyutu, değişme zamanı ve parça listesi; değişmeyen dosyalar yeniden okunmaz. |
| `password.sealed` | Collective'e henüz ulaşmamış, veri anahtarıyla şifrelenmiş bir şifre değişikliği. |
| `work/` | Sync sürerken alınan veritabanı anlık görüntüsü. |

`state.json` ayrıca şunları tutar: Specter ayarları ya da profil kartı Collective'e henüz ulaşamadığında konan ve sonraki sync'le gönderilen `specters_pending` ile `profile_pending`; kopya silindiğinde konan ve profilin verisi bir sonraki açılışta bütün Specter'ları kapatan `specters_off`; Specter ayarlarıyla en son gönderilen sohbet modeli adı olan ve model değişince ayarların yeniden gönderilmesini sağlayan `model_sent`.

Discovery Index kayıtları diskte tutulmaz: her sync onları hafıza dizininden ve Specter kartlarından yeniden üretir ve yalnızca Collective'de olmayanları gönderir (bkz. [Obsidian Collective](collective.md#discovery-index-ve-arama)).

Collective'den bir indirme, profil olana kadar `users/.collective-download-<kopya-id>/` içinde çalışır: `download.json` indirmeyi ve ait olduğu kopya sürümünü adlandırır; böylece indirme ikinci kez ücretlendirilmeden devam edebilir. Veri klasöründeki `terms.json`, koşulları kabul edilen uygulama sürümünü tutar. Bkz. [Obsidian Collective](collective.md).

## Hafıza dizini

Her kullanıcının beş OpenSearch dizini vardır; kesinti olmadan yeniden kurulabilmeleri için takma adlar (alias) üzerinden kullanılırlar. İlk üçü engram'ı, diğer ikisi ajan hafızasını tutar.

| Dizin | Ad | İçerik |
|---|---|---|
| Metin | `bs-text-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-text-<kullanıcı-kimliği>` | Yaklaşık 500 belirteçlik parçalara bölünmüş cevaplar, anılar, yazıtlar ve yaşantılar. |
| Fotoğraflar | `bs-photos-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-photos-<kullanıcı-kimliği>` | Her fotoğraf için açıklamalarını ve SigLIP 2 görüntü vektörünü içeren bir belge. Kişi ve anekdot fotoğrafları burada değil, kişiler dizinindedir. |
| Kişiler | `bs-people-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-people-<kullanıcı-kimliği>` | Her kişi için bir kart ve yaklaşık 500 belirteçlik parçalara bölünmüş anekdotlar. Kişiler izni kapatıldığında tamamen kapanabilmesi için ayrı tutulur. |
| Ajan hafızası | `bs-agentmem-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-agentmem-<kullanıcı-kimliği>` | Yaklaşık 500 belirteçlik parçalara bölünmüş konuşma özetleri, kaydedilen anılar, belgeler ve yapıtlar. |
| Ajan görselleri | `bs-agentimg-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-agentimg-<kullanıcı-kimliği>` | Her sohbet görseli için açıklamasını ve SigLIP 2 görüntü vektörünü içeren bir belge. |
| Çizimler | `bs-drawings-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-drawings-<kullanıcı-kimliği>` | Klonun yaptığı her çizim için başlığını, neyi gösterdiğini, promptunu ve SigLIP 2 görüntü vektörünü içeren bir belge. Engramdan ve insanların gönderdiği görsellerden ayrı tutulur. |
| Şarkılar | `bs-songs-<kullanıcı-kimliği>-v<şema>-<dil>`, takma adı `bs-songs-<kullanıcı-kimliği>` | Klonun bestelediği her şarkı için başlığını, ne hakkında olduğunu, sözlerini, tarzını ve kimin sesi olduğunu içeren bir belge. Engramdan ve insanların gönderdiği kayıtlardan ayrı tutulur. |
| Medya | `bs-media-<kullanıcı-kimliği>-v<şema>`, takma adı `bs-media-<kullanıcı-kimliği>` | Kişinin kendi videolarının ve kayıtlarının her açıklaması için bir belge. Engramın parçasıdır. |
| Ajan medyası | `bs-agentmedia-<kullanıcı-kimliği>-v<şema>`, takma adı `bs-agentmedia-<kullanıcı-kimliği>` | İnsanların klona gönderdiği kayıtların her açıklaması için bir belge. `received_search` ile aranır. |

**Metin alanları:** `kind` (`answer`, `memory`, `writing`, `experience`), `record_id`, `record_key` (`kind:record_id`), `chunk_index`, `chunk_count`, `title`, `content` (`content.exact` ve `content.prefix` alt alanlarıyla), `section_code`, `section_title`, `question_group`, `writing_category`, `writing_platform`, `writing_source`, `event_date`, `event_end`, `event_precision`, `event_time`, `event_year`, `participants`, `origin`, `updated_at`, `tags`, `tag_vector`.

**Fotoğraf alanları:** `photo_id`, `owner_kind`, `record_key`, `user_caption`, `ai_caption`, `taken_on`, `event_year`, `mime`, `updated_at`, `embedding` (`knn_vector`), `tags`, `tag_vector`.

**Kişi alanları:** `kind` (`person`, `anecdote`), `record_id`, `record_key`, `chunk_index`, `chunk_count`, `name`, `nickname`, `relation`, `title`, `organization`, `dates`, `phones`, `emails`, `addresses`, `experience_count`, `last_talked`, `anecdote_count`, `photo_ids`, `photo_captions`, `teller_id`, `teller_name`, `event_date`, `event_end`, `event_precision`, `event_year`, `origin`, `content`, `updated_at`, `tags`, `tag_vector`.

**Klondan sonra:** metin ve kişiler belgelerinde ayrıca `kesit` (engram için `önce`, klonun klondan sonra yaşadıkları için `sonra`), `speaker`, `speaker_name`, `session_id` ve `source` vardır; metin belgelerinde `summary` (bir yaşantının özeti, ilk parçasında); kişiler belgelerinde `person_ref` (sonraki bir kaydın güncellediği engram kişisi), `rol` ve `yakinlik`. Alan eklenmeden önce dizinlenen belgeler, saklanan etiket vektörleri korunarak bir kez `önce` olarak işaretlenir. Hafıza araçlarından geçen her arama soran kişinin süzgecine sarılır; her Specter rolü `kesit: sonra`yı dışarıda bırakır, Collective'den gelen biri kendi kayıtlarını belge süzgeci engram ID'sini bir kullanıcı özniteliğinden alan bir rolle okur.

**Ajan hafızası alanları:** `kind` (`summary`, `note`, `document`, `artifact`), `record_id`, `record_key`, `chunk_index`, `chunk_count`, `offset` (parçanın belgesindeki karakter konumu), `title`, `content`, `speaker`, `speaker_name`, `session_id`, `source`, `when`, `updated_at`.

**Medya alanları:** `segment_id`, `media_id`, `record_key`, `owner_kind`, `modality`, `window_start_ms`, `window_end_ms`, `content` (İngilizce, `content.exact` ile), `name`, `path`, `event_date`, `event_end`, `model`, `model_revision`, `tags`, `tag_vector`.

**Ajan medyası alanları:** `segment_id`, `record_id`, `kind` (`audio`, `video`), `modality`, `window_start_ms`, `window_end_ms`, `title`, `content`, `speaker`, `speaker_name`, `path`, `when`, `model`, `model_revision`.

**Ajan görseli alanları:** `image_id`, `name`, `ai_caption`, `speaker`, `speaker_name`, `session_id`, `when`, `embedding` (`knn_vector`).

Engram dizinlerinde `tags`, bir belgenin ait olduğu Engrav alanlarının id'lerini, `tag_vector` da bunların bulunduğu vektörü tutar: saklanan ama `_source` dışında bırakılan ikili bir alan (base64'te 384 little-endian float); bu yüzden arama sonuçlarına hiç girmez (bkz. [Yapay zekâ hattı](ai-pipeline.md#alan-etiketleme)). Her metin, kişi, fotoğraf ve medya belgesinde ayrıca bir `hidden` mantıksal alanı vardır; kaydı (fotoğraf ve dosyalarda bağlı oldukları kayıt) Specter'lardan çıkarılmışsa doğrudur ve Specter rolleri buna göre süzer (bkz. [Güvenlik](security.md#specterlar)).

Engram'ın arama araçları yalnızca kendi dizinlerinde, kişiler dizininde de yalnızca Kişiler izni açıkken çalışır; insanların klona gönderdiklerine `received_search`, `received_list` ve `received_read` ile ulaşılır.

Metin alanları dile özgü bir çözümleyici kullanır: Türkçe ya da İngilizce kök bulma ve durak kelimeleri ile aksan katlama. Dil dizin adının bir parçasıdır; bu yüzden kullanıcının dili değişince yeni bir dizin kurulur ve eskisi silinir. Her dizin, eşleme `_meta` alanında her alanı sohbet modeline açıklayan bir kılavuz taşır.

## İlgili belgeler

- Dışa aktarım dosyası için [Engram formatı](engram-format.md)
- Şifrelerin ve gizli bilgilerin nasıl korunduğu için [Güvenlik](security.md)
- Dizinin nasıl kurulduğu ve arandığı için [Yapay zekâ hattı](ai-pipeline.md)
