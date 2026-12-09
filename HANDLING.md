# Hata gösterimi

Uygulamada bir işlemin başarısızlığının kullanıcıya hiç gösterilmediği yerlerin tam listesi ve nasıl gösterileceği.

Kapsam: `src/` altındaki bütün `.catch(() => …)` (120) ve `catch {}` (42) yerleri, yani 162 yer. Ayrıca arayüzün çağırdığı Tauri komutlarında yok sayılan sonuçlar. Her yer aşağıda tam olarak bir kez geçiyor: ya **gösterilmeli** listesinde ya da **bilerek sessiz** listesinde, gerekçesiyle.

## İlkeler

1. **Hata, işin yapıldığı yerde görünür.** Düğmenin, satırın ya da panelin hemen altında tek satır `text-destructive` metin. Genel açılır bildirim, toast ya da ikinci bir pencere yok.
2. **Başarıdan önce ekrandan kaldırma yok.** İzin isteği ve soru gibi bir şeyi bekleten öğeler yalnızca istek başarıyla gidince kalkar.
3. **Onay penceresinden başlayan işlemde pencere sonuç gelene kadar açık kalır.** Düğmede dönen simge görünür; hata olursa pencerenin içinde yazar.
4. **Yükleme başarısız olursa eldeki son veri kalır.** Hiç veri yoksa boş durum gösterilmez; bunun yerine o alanda tek satır "Yüklenemedi" ve **Yeniden dene** görünür. "Hiç X yok" gibi yanlış bir boş durum asla gösterilmez.
5. **Bir alanda en fazla bir hata satırı olur.** Aynı panelde birden çok istek başarısız olsa da tek satır görünür. Yeniden denendiğinde ya da ilk başarılı yanıtta kaybolur.
6. **Metin, arka ucun kullanıcı dilindeki mesajıdır** (`toBackendError(err).message`). Teknik ayrıntı gösterilmez.
7. **Tekrarlanan yoklamalar tek bir başarısızlıkta hata göstermez.** Bir sonraki turda yeniden denerler. Yoklamanın kendisi hiçbir zaman sessizce durmamalıdır.
8. **Tek uygulama yolu iki ortak parçadır:** `InlineError` (metin ve isteğe bağlı **Yeniden dene**) ile `useAction` (`run`, `busy`, `error`). Her bileşen kendi hata durumunu elle kurmaz.

## Gösterilmesi gerekenler

Durum: A1–A23 ve L1–L39 uygulandı (2026-12-09). Ortak parçalar `src/lib/use-action.ts` (`useAction`, `errorText`) ve `src/components/ui/inline-error.tsx`. Uygulama sırasında bulunan ek yer: `src-tauri/src/commands/tools.rs` `helper_message` hatayı `false`'a çevirip yutuyordu; artık hatayı döndürüyor ve A4 satırında görünüyor.

### Kullanıcı eylemleri

| # | Yer | Şu an | Nasıl gösterilmeli |
|---|---|---|---|
| A1 | `components/chat/approval-bar.tsx:37` İzin isteğine karar | İstek ekrandan hemen kalkıyor, gönderim başarısız olursa ikiz izni sonsuza dek bekliyor | Çubuk karar gidene kadar kalır; hata çubuğun içinde, düğmeler yeniden kullanılabilir |
| A2 | `components/chat/question-bar.tsx:35` Soruyu cevaplama | Düğmeler geri açılıyor, mesaj yok | Hata soru çubuğunun içinde, cevap seçimi korunur |
| A3 | `pages/chat-page.tsx:126` Yanıtı yeniden üretme | Dosya önizlemesi başarısız olursa dosyalar **sorulmadan** geri alınıyor | Geri sarmadaki gibi `fail` ile sohbetin hata satırında gösterilir; dosyalara dokunulmaz |
| A4 | `components/chat/agent-run.tsx:132` Yardımcıya mesaj | Yazı kalıyor, mesaj yok | Hata mesaj kutusunun altında |
| A5 | `components/chat/agent-run.tsx:155` Yardımcıyı durdurma (yardımcı penceresi) | Sessiz | Onay penceresi sonuca kadar açık; hata pencerede |
| A6 | `components/chat/activity-panel.tsx:172` İşi durdurma (iş penceresi) | Sessiz | Aynı (A5) |
| A7 | `components/chat/activity-panel.tsx:289` Yardımcıyı durdurma (etkinlik paneli) | Sessiz | Aynı (A5) |
| A8 | `components/chat/activity-panel.tsx:305` İşi durdurma (etkinlik paneli) | Sessiz | Aynı (A5) |
| A9 | `components/profile/engram.tsx:81` Engram dışa aktarmayı iptal | "İptal ediliyor" sonsuza dek kalıyor | İptal durumu geri alınır; hata ilerleme alanında |
| A10 | `components/profile/engram-import-dialog.tsx:142` Engram içe aktarmayı iptal | Aynı (A9) | Aynı (A9) |
| A11 | `lib/clone-jobs.ts:147` Seslendirmeyi iptal | Düğme geri açılıyor, mesaj yok | Hata iptal düğmesinin yanında |
| A12 | `lib/clone-jobs.ts:189` Yüz oluşturmayı iptal | Aynı (A11) | Aynı (A11) |
| A13 | `lib/clone-jobs.ts:231` Beden oluşturmayı iptal | Aynı (A11) | Aynı (A11) |
| A14 | `pages/face/use-face-speech.ts:150` Yüzün konuşmasını iptal | Aynı (A11) | Aynı (A11) |
| A15 | `lib/use-search-status.ts:36` Aramayı yeniden dene | Sessiz | Hata **Yeniden dene** düğmesinin yanında |
| A16 | `components/chat/settings/server-tab.tsx:581` Anahtarın konuşmacısını unut | Sessiz | Hata o anahtarın satırında |
| A17 | `components/file-explorer.tsx:406` Gezginde "Dosyayı göster" | Sessiz | Hata önizleme başlığının altında |
| A18 | `components/chat/links.ts:19` Bağlantıyı tarayıcıda açma (bütün `openSafe` çağıranlar) | Sessiz | `openSafe` başarıyı döndürür; çağıran yer kendi satırında "Bağlantı açılamadı" der. Sohbet bağlantıları için bağlantının yanında 3 saniyelik not |
| A19 | `components/chat/use-copy.ts:20` Kopyalama | Sessiz | "Kopyalandı" yerine aynı yerde 1,4 saniye "Kopyalanamadı" |
| A20 | `App.tsx:35` Arayüz dilini kaydetme | Sessiz; dil arka uçta eski kalıyor | Hata dil seçicinin altında |
| A21 | `components/profile/sign-in-dialog.tsx:38` Yenileme penceresini kapatırken oturumu kapatma | Sessiz; oturum açık kalabiliyor | Pencere kapanmaz; hata pencerede |
| A22 | `pages/body-page.tsx:194` Beden düzenlemesinden vazgeçince yeniden yükleme | Sessiz; eski değerler kalıyor | Hata beden sayfasının hata satırında |
| A23 | `src-tauri/src/commands/tools.rs:265` `computer_request_access`: Sistem Ayarları bölmesini açma | Sessiz | Komut açılamadığını döndürür; ekran izni satırında "Sistem Ayarları açılamadı; Gizlilik ve Güvenlik'ten elle aç" |

### Veri yüklemeleri

| # | Yer | Şu an | Nasıl gösterilmeli |
|---|---|---|---|
| L1 | `App.tsx:81` Açık profil | Hata "profil yok" sayılıyor; kullanıcı giriş ekranına atılıyor | Açılış ekranında hata ve **Yeniden dene** |
| L2 | `components/chat/approval-bar.tsx:20` Bekleyen izin istekleri | Görünmüyor; ikiz bekliyor | Sohbette çubuğun yerinde tek satır ve **Yeniden dene** |
| L3 | `components/chat/question-bar.tsx:19` Bekleyen sorular | Aynı (L2) | Aynı (L2) |
| L4 | `components/chat/activity-panel.tsx:44` Görevler | Panel boş görünüyor | Panelde tek satır (ilke 5) |
| L5 | `components/chat/activity-panel.tsx:55` Yardımcılar | Aynı | Aynı satır (L4 ile ortak) |
| L6 | `components/chat/activity-panel.tsx:59` İşler | Aynı | Aynı satır (L4 ile ortak) |
| L7 | `components/chat/agent-run.tsx:92` Yardımcının dökümü | Pencere sonsuza dek "Yükleniyor" | Pencerede hata ve **Yeniden dene** |
| L8 | `components/chat-overview-card.tsx:40` Sohbet özeti | Kart eksik | Kartta tek satır (L8–L13 ortak) |
| L9 | `components/chat-overview-card.tsx:41` Araç listesi | Aynı | Aynı satır |
| L10 | `components/chat-overview-card.tsx:44` Claude aboneliği | "Bağlı değil" gibi görünüyor | Aynı satır |
| L11 | `components/chat-overview-card.tsx:45` Codex aboneliği | Aynı | Aynı satır |
| L12 | `components/chat-overview-card.tsx:46` API bağlantıları | "Bağlantı yok" gibi görünüyor | Aynı satır |
| L13 | `components/chat-overview-card.tsx:47` Sohbet ayarları | Kart eksik | Aynı satır |
| L14 | `components/profile/engram.tsx:187` Engram boyut tahmini | Tahmin boş | Tahmin yerine "Hesaplanamadı" |
| L15 | `lib/experiences.ts:190` Yarım kalan dökümleri sürdürme | Dökümler "bekliyor"da kalıyor | Yaşantılar'da bekleyen öğede "Sürdürülemedi · Yeniden dene" |
| L16 | `shell/app-shell.tsx:312` Aynı (açılışta) | Aynı | Aynı (L15) |
| L17 | `lib/use-connections.ts:163` Sağlayıcı listesi | Bağlantı formu boş | Bağlantılar sayfasında tek satır (L17–L18 ortak) |
| L18 | `lib/use-connections.ts:164` API bağlantıları | Hata `[]` sayılıyor, "bağlantı yok" görünüyor | Aynı satır; boş durum gösterilmez |
| L19 | `lib/use-engrave.ts:23` Engrave durumu | Eski durum kalıyor | Engrave alanında tek satır |
| L20 | `lib/use-install-task.ts:52` İndirme durumu (model şeritleri) | Şerit eski durumda | Şeritte tek satır |
| L21 | `lib/use-search-status.ts:16` Arama durumu | Durum bilinmiyor | Durum göstergesinde "Durum alınamadı · Yeniden dene" |
| L22 | `pages/automation/cron-field.tsx:85` Zamanlama önizlemesi | Hata yokmuş gibi boş | Önizleme yerinde "Önizleme alınamadı" |
| L23 | `pages/automation/triggers-section.tsx:78` Tetikleyici geçmişi | Hata `[]`; "hiç çalışmadı" görünüyor | Geçmiş alanında tek satır ve **Yeniden dene** |
| L24 | `pages/chat/use-chat.ts:44` Çalışan sohbetler | Çalışan sohbet çalışmıyor görünüyor | Sohbet listesinin üstünde tek satır |
| L25 | `pages/chat-page.tsx:98` Konuşma tanıma modeli durumu | Mikrofon gerekçesiz kapalı | Mikrofon düğmesinin ipucu: "Model durumu alınamadı" |
| L26 | `pages/experiences-page.tsx:143` Dökümlerin içinde arama | Sessizce yalnızca başlıkta arıyor | Sayı satırında "Dökümlerin içinde aranamadı" |
| L27 | `pages/overview/agent-memory-card.tsx:30` Ajan hafızası kartı | Kart boş | Kartta tek satır (L27–L32 aynı biçim) |
| L28 | `pages/overview/archive-card.tsx:32` Arşiv kartı (gönderilenler) | Kart boş | Aynı |
| L29 | `pages/overview/archive-card.tsx:36` Arşiv kartı (üretilenler) | Kart boş | Aynı satır (L28 ile ortak) |
| L30 | `pages/overview/automation-card.tsx:28` Görevler kartı | Kart boş | Aynı |
| L31 | `pages/overview/clone-cards.tsx:108` Yüz/fotoğraf kartı | Kart boş | Aynı |
| L32 | `shell/app-shell.tsx:178` Medya listesi | Galeri boş; veri kaybolmuş gibi | Etkilenen sayfada sayfa düzeyinde tek satır ve **Yeniden dene** (L32–L39 aynı biçim) |
| L33 | `shell/app-shell.tsx:187` Kişiler ve anekdotlar | Kişiler boş | Aynı |
| L34 | `shell/app-shell.tsx:188` Fotoğraf analizi durumu | Galeri şeridi yanlış | Aynı |
| L35 | `shell/app-shell.tsx:194` Beden durumu | Beden sayfası yanlış | Aynı |
| L36 | `shell/app-shell.tsx:239` Kişiler, anekdotlar ve fotoğraflar (yenileme) | Eski veri | Aynı |
| L37 | `shell/app-shell.tsx:290` Anılar | Anılar boş | Aynı |
| L38 | `shell/app-shell.tsx:294` Anekdotlar | Anekdotlar boş | Aynı |
| L39 | `shell/app-shell.tsx:306` Yaşantı başlıkları | Bağlantılar adsız | Aynı |

### Hata göstermekle değil, düzeltmekle çözülecek

Durum: B1–B20 uygulandı (2026-12-09). Ayarlar ve listeler ortak okuyucuyla okunuyor (`src-tauri/src/lenient.rs`): ayarlarda alan alan (iç içe alanlar dahil), listelerde kayıt kayıt; yalnızca bozuk olan varsayılana döner ya da atlanır. B18 uygulanırken bir veri kaybı bulundu: bilgi dosyası okunamayan eski ekler sayılmadan eski klasör siliniyordu. Artık taşınamayan dosya varsa klasör silinmiyor ve Arşiv'de sayısı ile yeri gösteriliyor.

| # | Yer | Sorun |
|---|---|---|
| B1 | `components/chat/activity-panel.tsx:138` İş çıktısı akışı | Tek bir okuma hatasında yoklama sona eriyor, çıktı o andan sonra hiç akmıyor. Hata durumunda da bir sonraki tur planlanmalı (ilke 7) |
| B2 | `src-tauri/src/chat/mod.rs:115` Sohbet ayarlarını okuma | Kayıtlı ayarlarda tek bir değer geçersizse (örneğin güncellemede adı değişen bir sağlayıcı ya da model, sıkılaşan bir sınır) sağlayıcı, model ve araçlar dahil **bütün** sohbet ayarları sessizce varsayılana dönüyor. Bağlam boyutu için yama var, diğer alanlar için yok. Yalnızca geçersiz alan varsayılana dönmeli, diğerleri korunmalı |
| B3 | `src-tauri/src/tools/computer/mod.rs:60` ve `src-tauri/src/state.rs:296` Bilgisayar ayarlarını okuma | Aynı (B2): tek bir geçersiz değer çalışma klasörünü ve izin modunu da sıfırlıyor. Yalnızca geçersiz alan varsayılana dönmeli |
| B4 | `src-tauri/src/chat/api/mod.rs:118` ve `:136` API bağlantıları | Tek bir bozuk bağlantı kaydı **bütün** API bağlantılarını yok ediyor. Kayıtlar tek tek okunmalı; bozuk olan atlanıp diğerleri korunmalı |
| B5 | `src-tauri/src/tools/registry.rs:128` ve `:176` MCP sunucuları | Aynı (B4): tek bir bozuk sunucu kaydı kişinin bütün MCP sunucularını yok ediyor |
| B6 | `src-tauri/src/serve/store.rs:138` API ve MCP anahtarları | Aynı (B4): tek bir bozuk anahtar kaydı bütün anahtarları geçersiz kılıyor; bağlı uygulamalar erişimi kaybediyor |
| B7 | `src-tauri/src/tools/computer/rules.rs:46` "Hep izin ver" kuralları | Aynı (B4): tek bir bozuk kural bütün kuralları siliyor; her şey yeniden onay istiyor |
| B8 | `src-tauri/src/tools/computer/rules.rs:79` Ekran kontrolü için izinli uygulamalar | Aynı (B4) |
| B9 | `src-tauri/src/serve/store.rs:127` API ve MCP sunucu ayarları | Aynı (B2): tek bir geçersiz değer bütün sunucu ayarlarını sıfırlıyor |
| B10 | `src-tauri/src/agent/proactive.rs:126` Kendiliğinden yazma ayarları | Aynı (B2) |
| B11 | `src-tauri/src/alerts.rs:45` Bildirim ayarları | Aynı (B2) |
| B12 | `src-tauri/src/profile_photo.rs:83` Profil fotoğrafının kırpma bilgisi | Aynı (B2): bilgi tümden kayboluyor |
| B13 | `src-tauri/src/engrave/store.rs:54` Engrave durum kayıtları | Aynı (B2): yarım kalan bir işin kaydı okunamazsa iş sessizce unutuluyor |
| B14 | `src-tauri/src/tools/registry.rs:213` MCP sunucularının gizli değerleri (kasada) | Okunamazsa boş sayılıyor; sunucu anahtarsız bağlanmaya çalışıp başarısız oluyor, neden belli olmuyor. Okunamadığı sunucu kartında söylenmeli |
| B15 | `src-tauri/src/tools/remote.rs:85` Uzak MCP sunucularının giriş bilgileri | Okunamazsa "giriş yapılmamış" sayılıyor; kullanıcı nedenini bilmeden yeniden giriş istemiyle karşılaşıyor. Kartta "Kayıtlı giriş okunamadı, yeniden giriş yap" yazmalı |
| B16 | `src-tauri/src/agent/triggers.rs:60` Tetikleyici tanımı | Tanım okunamazsa `null` sayılıyor; tetikleyici listede duruyor ama hiç çalışmıyor. Tetikleyici kartında "Tanımı okunamadı" yazmalı |
| B17 | `src-tauri/src/agent/subagents.rs:169` ve `:293` Yardımcı dökümleri | Tek bir bozuk adım bütün dökümü boşaltıyor. Adımlar tek tek okunmalı, bozuk olan atlanmalı |
| B18 | `src-tauri/src/chat/attachments.rs:404` ve `:451` Eski eklerin arşive taşınması | Bilgi dosyası okunamayan ek sessizce atlanıyor ve arşive hiç girmiyor. Atlananlar sayılıyor ama gösterilmiyor; arşivde "x dosya taşınamadı" notu olmalı |
| B19 | `src-tauri/src/search/secure.rs:47` Arama motoru kimlik bilgisi | Okunamazsa arama verisi klasörü tümden silinip yeniden kuruluyor; bütün indeksler sessizce baştan yapılıyor ve arama bir süre eksik sonuç veriyor. Yeniden kurulduğu arama durumu göstergesinde görünmeli |
| B20 | `src-tauri/src/agent/proactive.rs:292` ve `:338` Gönderilmiş mesajların metni | Mesaj içeriği okunamazsa metin boş geçiyor; ikiz ne yazdığını boş görüyor. Okunamayan mesaj listede "okunamadı" diye geçmeli |

## İç içe katmanlar, odak ve Esc

Durum: K1 ve K2 uygulandı (2026-12-09). Tarih seçici Enter, Boşluk ve ↓ ile açılınca odak seçili güne geçiyor; açıkken alandan Tab takvime giriyor; Tab takvimin içinde dönüyor; Esc kapatıp alana dönüyor. Sayfada, pencerede ve fotoğraf görüntüleyicide denendi.

Tarama kapsamı: açılıp kapanan her öğe (`aria-expanded`, `aria-haspopup`, dışarı tıklayınca kapananlar, portallar, `fixed` paneller), her birinin kullanıldığı yer, Esc sırası, dışarı tıklama, odak, kırpılma ve üst üste binme sırası, ayrıca sayfa genelindeki klavye dinleyicileri.

| # | Yer | Sorun | Çözüm |
|---|---|---|---|
| K1 | `src/components/ui/date-field.tsx:170` Tarih seçici, her yerde | Klavyeyle kullanılamıyor. Enter ya da Boşluk ile açılınca odak takvime girmiyor; ↓ ile açılınca odak taşınmak isteniyor ama panel o anda konumu hesaplanmadığı için `visibility: hidden` ve odak sessizce boşa gidiyor. Tab takvimi atlıyor. Fare ile sorunsuz | Odak, panel göründükten sonra verilmeli; klavyeyle (Enter, Boşluk, ↓) açılınca seçili güne geçmeli |
| K2 | `src/components/photo-lightbox.tsx:225` Fotoğraf görüntüleyicide tarih seçici | Görüntüleyici tarih seçiciye kendi içinde yer vermiyor (`FloatingLayerContext` yok); seçici sayfa gövdesine yerleşiyor ve görüntüleyicinin Tab tuzağı odağı seçiciden geri çekiyor. K1 düzeltilse bile görüntüleyicide takvimin içinde Tab ile gezilemez | Görüntüleyici, pencere bileşeni gibi katman kabı sağlamalı |

Sorunsuz bulunanlar: pencere ve onay penceresi iç içe Esc sırası; pencere içindeki tarih seçicide Esc, seçim ve odak; tarih seçicinin pencere tarafından kırpılmaması; katman sıraları (pencereler 50, tarih seçici 60, beyin penceresi 70, ipuçları 200 ve 300); görüntüleyicinin satır içi silme onayı; video ve beyin pencerelerinin odak tuzağı ve Esc'si; ayarlardaki listeler ve kişi arama (açılır menü değil, sayfa içi liste); yapıt menüsü ve seçimden sorma balonu (pencere içinde açılmıyor); sayfa genelindeki klavye dinleyicileri (açık pencereyi gözetiyor ya da yalnızca kaydırmayı izliyor; hakkında ekranında pencere yok).

## İkinci taramada bulunanlar

İlk tarama yalnızca `.catch(…)` ve `catch {}` biçimlerine bakmıştı. Hatayı `.then(başarı, () => …)` ikinci argümanıyla yutan, hiç `catch` bağlanmamış ya da `try` dışında `await` kullanan yerler de tarandı.

| # | Yer | Sorun | Durum |
|---|---|---|---|
| N1 | `components/chat/artifacts/office-views.tsx` sunum ve tablo çözümleme | Çözümlenemezse sunum sonsuza dek "Yükleniyor"da kalıyordu | Hata ve **Yeniden dene** gösteriliyor |
| N2 | `lib/use-generation.ts` görsel üretimi durumu | Alınamazsa modeller kartında satır sessizce kayboluyordu | Kartta tek satır ve **Yeniden dene** |
| N3 | `pages/archive/archive-detail.tsx` metni kopyalama | Kopyalanamazsa sessiz | "Kopyalanamadı" |
| N4 | `pages/archive-page.tsx` başka sayfadan istenen öğeyi açma | Açılamazsa sessiz | Araç çubuğunun altında tek satır |
| N5 | `about/info.tsx`, `about/faq.tsx` bağlantılar (3 yer) | Açılamazsa sessiz | "Bağlantı açılamadı" |
| N6 | `src-tauri/src/commands/tools.rs` `helper_message` | Hatayı `false`'a çevirip yutuyordu | Hata döndürülüyor (A4) |

## Bilerek sessiz kalanlar

| Gerekçe | Yerler |
|---|---|
| **Olay aboneliğini kurma ve bırakma.** Kurulamazsa canlı güncelleme olmaz, ama sayfa açılırken veri zaten yüklenir ve kullanıcının yapabileceği bir şey yoktur. | `App.tsx:69`, `components/chat/activity-panel.tsx:23`, `components/chat/agent-run.tsx:111`, `components/chat/approval-bar.tsx:28`, `components/chat/artifacts/artifact-library.tsx:70`, `components/chat/artifacts/artifact-library.tsx:77`, `components/chat/artifacts/artifact-viewer.tsx:155`, `components/chat/artifacts/use-artifact-panel.ts:77`, `components/chat/computer-live.tsx:20`, `components/chat/drawing-card.tsx:43`, `components/chat/question-bar.tsx:27`, `components/entry/entry-editor.tsx:167`, `components/profile/data-panel.tsx:72`, `lib/engram.ts:41`, `lib/use-search-status.ts:25`, `lib/use-serve.ts:46`, `lib/use-tools.ts:72`, `pages/automation/proactive-section.tsx:40`, `pages/automation/use-automation.ts:33`, `pages/chat/use-chat.ts:100`, `pages/chat/use-chat.ts:116`, `pages/chat/use-chat.ts:132`, `pages/chat/use-speech.ts:200`, `pages/chat/use-speech.ts:207`, `pages/overview/agent-memory-card.tsx:37`, `pages/overview/archive-card.tsx:51`, `pages/overview/automation-card.tsx:38` |
| **Temizlik ve en iyi çaba ile yapılan geri alma.** Gönderilmemiş eki atma, vCard önizlemesini atma, oturum kapanırken işleri iptal etme, ses bağlamını kapatma, girişten vazgeçme ve sayfaları önceden yükleme. Başarısız olsa da kullanıcının gördüğü bir şey değişmez. | `components/chat/composer.tsx:26`, `components/chat/composer.tsx:170`, `components/people/vcard-import-dialog.tsx:117`, `components/people/vcard-import-dialog.tsx:130`, `lib/clone-jobs.ts:87`, `lib/clone-jobs.ts:89`, `lib/clone-jobs.ts:93`, `lib/recorder.ts:82`, `lib/recorder.ts:105`, `lib/recorder.ts:182`, `lib/use-connections.ts:105`, `lib/use-connections.ts:121`, `shell/lazy-pages.tsx:37` |
| **Hata değil, ayrıştırma ya da tarayıcı özelliği.** Geçersiz URL, JSON, tarih ya da Intl desteği; localStorage erişimi ve kayıtlı görünüm ayarı. Hepsi doğru bir varsayılana düşer. | `components/chat/links.ts:12`, `components/chat/markdown.tsx:85`, `components/chat/markdown.tsx:93`, `components/chat/tools/mcp-config.ts:90`, `components/chat/trace/tool-describe.tsx:92`, `components/chat/trace/tool-results.ts:58`, `components/chat/trace/tool-results.ts:90`, `components/chat/trace/tool-results.ts:164`, `components/chat/trace/tool-results.ts:241`, `components/chat/trace/tool-results.ts:253`, `components/chat/trace/tool-results.ts:261`, `components/endpoint.tsx:14`, `components/face-avatar.tsx:54`, `components/ui/date-field.tsx:20`, `components/writing-editor/form.ts:98`, `lib/exif-date.ts:66`, `lib/use-persistent-state.ts:12`, `lib/utils.ts:12`, `lib/utils.ts:19`, `lib/utils.ts:26`, `lib/utils.ts:33`, `pages/archive/archive-detail.tsx:92`, `pages/archive/archive-view.ts:58`, `pages/automation/panel.tsx:161`, `pages/automation/panel.tsx:168`, `pages/automation/trigger-dialog.tsx:57`, `pages/automation-page.tsx:22`, `pages/automation-page.tsx:67`, `pages/body-page.tsx:41`, `pages/chat/helpers.ts:158`, `pages/chat/use-speech.ts:23`, `pages/chat/use-speech.ts:34`, `pages/gallery/gallery-view.ts:93`, `pages/memories-page.tsx:64`, `pages/people-page.tsx:73`, `pages/writings-page.tsx:84` |
| **Zaten gösteriliyor ya da eşdeğer bir yedeğe düşüyor.** Oynatıcılar kendi hata durumunu gösteriyor; fotoğraf okunamazsa hata yazıyor; desteklenen biçimler ve sözdizimi renklendirme yedeğe düşüyor; EXIF tarihi yoksa tarih elle giriliyor; kamera listesi boş kalınca varsayılan kamera kullanılıyor; profil oluşturma hatası zaten gösterildikten sonra yapılan ikinci yenileme; atlama sonrası otomatik oynatma reddedilirse kullanıcı oynat düğmesine basar. | `brain/brain-canvas.tsx:88`, `brain/data.ts:36`, `components/add-photo-memories-dialog.tsx:90`, `components/entry/entry-editor.tsx:56`, `components/experience/player.tsx:94`, `components/experience/player.tsx:155`, `components/experience/player.tsx:163`, `components/face-photo-capture.tsx:266`, `components/recording-player.tsx:75`, `components/use-face-camera.ts:35`, `components/voice-reference-picker.tsx:150`, `components/writing-editor/form.ts:41`, `lib/highlight/index.ts:25`, `lib/highlight/worker.ts:29`, `pages/archive/archive-detail.tsx:209`, `pages/chat/use-chat-settings.ts:32`, `pages/voice/live-segments-player.tsx:48`, `pages/voice/pending-player.tsx:24`, `screens/ProfilesScreen.tsx:80`, `brain/engine.js:204` (WebGL kurulamazsa beyin "desteklenmiyor" durumunu gösterir), `pages/archive-page.tsx` açık öğeyi tazeleme (eldeki veri kalır, ilke 4), `pages/archive-page.tsx` taşınamayan ekler notu (yalnızca bilgi notu; alınamazsa not çıkmaz) |
| **Kendini tekrarlayan yoklama.** Bir sonraki turda yeniden dener (ilke 7). | `brain/brain-provider.tsx:38`, `lib/use-connections.ts:93`, `lib/use-connections.ts:169`, `lib/use-connections.ts:191`, `lib/use-install-task.ts:85` |
| **Arka uç: sonucu başka yoldan görünüyor ya da sonradan düzeliyor.** API sunucusu başlatılamazsa hata `Status.error` ile görünüyor; MCP girişi açılamazsa bağlantı düğmesi gösteriliyor; yapıt dosyası yansıtılamazsa bir sonraki değişiklikte yeniden yazılıyor; başarısız beden işinden sonraki geri alma ve görsel üretimi anahtarını kapatma, hata zaten bildirildikten sonra yapılıyor. Girişte başarısız dinlemeler yeniden kuyruğa alınıyor; kuyruğa alınamazsa bir sonraki açılışta yeniden deneniyor. Dosyanın yerinde olmaması `missing` olarak gösteriliyor. Bilgisayar ayarı okunamazsa varsayılan klasör kullanılıyor. `APP.set` yalnızca ilk çağrıda işe yarar. `kind` kullanılmayan bir değişkenin susturulması. Görüntüleme izni verilemezse görsel kırık görünür; Tauri bunu yalnızca geçersiz bir yolda reddeder ve yol kayıttan gelir. | `src-tauri/src/commands/serve.rs:20`, `src-tauri/src/commands/account.rs:55`, `src-tauri/src/commands/account.rs:59`, `src-tauri/src/commands/account.rs:103`, `src-tauri/src/commands/tools.rs:64`, `src-tauri/src/commands/tools.rs:268`, `src-tauri/src/commands/artifacts.rs:35`, `src-tauri/src/commands/chat.rs:431`, `src-tauri/src/commands/chat.rs:511`, `src-tauri/src/commands/body.rs:266`, `src-tauri/src/commands/generation.rs:33`, `src-tauri/src/commands/generation.rs:73`, `src-tauri/src/commands/archive.rs:384`, `src-tauri/src/commands/archive.rs:533`, `src-tauri/src/commands/automation.rs:110`, `src-tauri/src/commands/automation.rs:127` |

## Bekleyen tasarım işi

| # | Yer | Durum |
|---|---|---|
| U1 | Sohbet ayarları → Araçlar → bilgisayar araçlarının **İzinler** bölümü (`src/components/chat/tools/computer-settings.tsx`, `src/components/chat/tools/permission-rules.tsx`) | Kullanıcı deneyimi açısından kalabalık. Yönergeleri kullanıcı verecek; o yönergelere göre yeniden düzenlenecek. Yönergeler gelmeden dokunulmayacak |

## Bekleyen doğrulamalar

Bu maddeler bir sonraki oturumda kodu okuyarak ve gerçek uygulamada denenerek doğrulanacak; bulgular önce rapor edilecek, onaydan sonra düzeltilecek.

| # | Konu | Doğrulanacak |
|---|---|---|
| V1 | Engram dosyasının dışa ve içe aktarılması | Engramın kendisi (ikizin kimliği olan salt okunur anlık görüntü) ile dışa/içe aktarma ayrı şeylerdir. Aktarma dosyası, engramın parçası olsun olmasın uygulamadaki **her şeyi** taşımalı: cevaplar, anılar, yaşantılar, yazıtlar, fotoğraflar, videolar, ses kayıtları, kişiler ve anekdotlar, ses, yüz ve beden klonları, ajan hafızası, sohbetler, yapıtlar, çizimler, ikizin oluşturduğu dosyaların kaydı, görevler, tetikleyiciler, ayarlar. İçe aktarınca her şeyin eksiksiz geri geldiği doğrulanacak. Aktarmaya girmeyen her şey gerekçesiyle raporlanacak |
| V2 | API ve MCP ile uygulama içi sohbet arasındaki tutarlılık | OpenAI uyumlu API'nin ve MCP'nin uygulama içi sohbetin bütün araçlarıyla ve yetenekleriyle birebir aynı olduğu: aynı araç listesi, aynı açıklamalar ve parametreler, aynı ayar ve izin davranışı, aynı sayfalama, aynı ek, dosya ve görsel desteği, aynı hata davranışı. Bilerek farklı olanlar (`ask_user` gibi) gerekçesiyle listelenecek |
| V3 | Model çıktısını ya da araç sonucunu geri alınamaz biçimde kesen yollar | Kodda model çıktısını ya da modele giden bir sonucu kesen her yer bulunacak. Kesip devamını okumak için modele bir yol veren yerler (sayfalama, `result_page`, devam ofseti, arama ile erişim) sorun değil. Kesip devamına hiçbir yol bırakmayan her yer raporlanacak |
