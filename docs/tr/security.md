# Güvenlik

BlackShard, bir insanın sahip olabileceği en kişisel verileri tutar: sesini, yüzünü, anılarını ve özel konuşmalarını. Bu belge neye karşı, nasıl koruma sağladığını ve sınırların nerede olduğunu anlatır. Bir güvenlik açığı bildirmek için [Güvenlik açığı bildirmek](#güvenlik-açığı-bildirmek) bölümüne bakın.

## İlkeler

- **Önce yerel.** Veriler kullanıcının bilgisayarında saklanır ve işlenir. Dışarıya yalnızca bulut modelle yapılan sohbet bir şey gönderir; o da klonun o anki cevap için ihtiyaç duyduğu kadarını.
- **En az yetki.** Arayüz yalnızca Rust çekirdeğinin açıkça sunduklarını yapabilir, web görünümünün yetkileri uygulamanın kullandıklarıyla sınırlıdır ve dosya erişimi kullanıcının klasörüyle sınırlandırılmıştır.
- **Güvenilmeyen girdi yalnızca veridir.** İçe aktarılan dosyalar, web sayfaları, araç çıktıları ve model çıktıları asla talimat ya da güvenilir yol olarak ele alınmaz.
- **Şüphede reddet.** Bilinmeyen biçimler, tutmayan sağlama toplamları, beklenmeyen arşiv girdileri ve daha yeni veritabanı sürümleri reddedilir. BlackShard'ın daha yeni bir sürümünün kaydettiği kullanıcı veritabanı girişte açılmaz; kullanıcı kaydı daha yeniyse uygulama yalnızca güncellemeyi isteyen bir ekran gösterir.

## Tehdit modeli

| Kapsamda | Kapsam dışında |
|---|---|
| Aynı bilgisayarın başka bir kullanıcısının uygulama üzerinden bir başkasının BlackShard kullanıcısını açması | Bilgisayarda ya da kullanıcının işletim sistemi hesabında yönetici erişimi olan bir saldırgan |
| Klasöründen kaçmaya, kaynakları tüketmeye ya da verileri bozmaya çalışan özel hazırlanmış bir engram, kayıt, belge veya fotoğraf | Bilgisayarda zaten çalışan kötü amaçlı yazılım |
| Dijital klonu kullanıcının aleyhine yönlendirmeye çalışan bir web sayfası, belge ya da MCP aracı | Kullanıcının seçtiği sohbet sağlayıcısındaki zayıflıklar |
| USB bellekte ya da bulutta saklanan bir engramın kurcalanması | Unutulan bir şifrenin kurtarılması |
| Web görünümüne yüklenen kötü niyetli bir sayfanın çekirdeğe ulaşması | Kilidi açık, oturumu açık bir bilgisayara fiziksel erişim |

## Kullanıcılar ve şifreler

- Her kullanıcının en az 8 karakterlik bir şifresi vardır. Şifre hiçbir yerde saklanmaz.
- Her kullanıcı için rastgele 32 baytlık bir **veri anahtarı** üretilir ve sarılmış olarak saklanır: `Argon2id(şifre, tuz; 64 MiB, 3 geçiş, 1 şerit)` bir anahtar şifreleme anahtarı türetir, XChaCha20-Poly1305 de veri anahtarını, kullanıcı kimliğini ilişkili veri olarak kullanarak şifreler. Sarılmış anahtar `profiles.db` dosyasındadır.
- 5 yanlış şifreden sonra giriş 30 saniye kilitlenir; sonraki her hatada süre iki katına çıkar, en fazla 15 dakikaya kadar.
- Şifre değiştirmek yalnızca veri anahtarını yeniden sarar; hiçbir verinin yeniden şifrelenmesi gerekmez.
- Her profilin bir Ed25519 **kimlik anahtar çifti** vardır; profil doğarken (daha önceki profiller için bir sonraki kilit açılışında) üretilir. Açık anahtar ve veri anahtarıyla şifrelenmiş gizli anahtar `profiles.db` içinde durur; ikisi de engrama yazılmaz.
- Bir kullanıcıyı silmek o kullanıcının şifresini gerektirir ve klasörünü, veritabanını ve hatırlanan ayarlarını kaldırır.

**Sınırlar.** Kullanıcının veritabanı, kayıtları ve profil fotoğrafı dahil fotoğrafları diskte şifrelenmez; işletim sistemi hesabına ve disk şifrelemesine (FileVault, BitLocker, LUKS) dayanır. Şifre; gizli bilgileri, engramları ve uygulama üzerinden erişimi korur.

## Gizli bilgiler

API anahtarları, MCP ortam değişkenleri ve başlıkları `secrets` tablosunda, her biri kullanıcının veri anahtarıyla şifrelenmiş (XChaCha20-Poly1305, rastgele nonce) olarak saklanır. Yalnızca gerektiğinde bellekte çözülür, yardımcı süreçlere ortam değişkenleri ya da kullanıcının klasöründeki yapılandırma dosyaları üzerinden aktarılır, mümkün olan yerlerde bellekten silinir (`zeroize`) ve asla günlüklere yazılmaz ya da arayüze tam olarak döndürülmez; arayüz yalnızca `sk-o…3f9a` gibi kısa bir ipucu görür.

## Engramlar

Engramlar, kişinin hesap şifresini doğruladıktan sonra dışa aktarırken seçtiği bir dosya şifresiyle (256 MiB bellek maliyetli Argon2id) şifrelenir ve XChaCha20-Poly1305 ile parça parça doğrulanır; başlık her parçaya bağlıdır. İçe aktarma kurcalanmış, kesilmiş ya da sırası değiştirilmiş dosyaları reddeder, anahtar türetme maliyetini sınırlar, her arşiv girdisini doğrular ve veritabanını kullanmadan önce denetler. İçe aktarılan bir engram her zaman yeni bir kimlik, yeni bir veri anahtarı ve yeni bir kimlik anahtar çiftiyle yeni bir profil olur; bu yüzden yalnızca dosya şifresini bilen biri kaynak profile ulaşamaz. Engram birinin verisidir, güvenilir bir yapılandırma değildir: klonun oluşturduğu dosyalar dosyanın söylediği klasöre değil varsayılan çalışma klasörüne konur; API sunucusu, API anahtarları, bilgisayar araçları, eklenen MCP sunucuları, tetikleyiciler ve Specter'lar kapalı gelir. Collective'den indirilen kopya için de aynısı geçerlidir. İlk giriş neyin kapatıldığını ve nereden yeniden açılacağını gösterir. Ayrıntılar [Engram formatı](engram-format.md) belgesindedir.

## IPC yüzeyi

- **Komutlar.** Arayüz yalnızca `src-tauri/src/lib.rs` dosyasında kayıtlı komutları çağırabilir. Her komut argümanlarını doğrular: kimlikler tam biçimlerine uymalıdır, tarihler ve saatler ayrıştırılır, metinlerin boyut sınırları vardır ve dosya pencerelerinde seçilen yollar denetlenir.
- **Yetkiler.** Ana pencereye yalnızca olay dinleme, uygulama sürümünü okuma, pencereyi sürükleme ve büyütme ile `http`, `https` ve `mailto` bağlantılarını varsayılan tarayıcıda ya da e-posta uygulamasında açma yetkisi verilmiştir (`src-tauri/capabilities/default.json`).
- **İçerik Güvenlik Politikası.** Betikler yalnızca uygulamanın kendisinden (ve yüz görüntüleyicisi için WebAssembly) yüklenir; görüntüler ve medya yalnızca uygulamadan, `data:`/`blob:` adreslerinden ve varlık protokolünden; ağ bağlantıları yalnızca IPC uç noktasına yapılır. Geliştirme sunucusunun WebSocket bağlantısına yalnızca geliştirme politikasında izin verilir.
- **Varlık protokolü.** Dosyalar yalnızca kullanıcılar klasöründen gösterilebilir; veritabanları, API ağ geçidi klasörü, sohbet sağlayıcılarının çalışma klasörleri ve geçici engram klasörleri açıkça hariç tutulur. Bunun dışında yalnızca klonunun çalışma klasöründe oluşturduğu dosya ve klasörlere, yapıtlar panelinde ya da Arşiv'de gösterildiklerinde tek tek izin verilir; çalışma klasörünün geri kalanı ve disk kapalı kalır.

## Dosyalar

- Saklanan dosya adları veritabanından gelir ve herhangi bir dosya okunmadan ya da silinmeden önce yalın birer dosya adı oldukları denetlenir; böylece özel hazırlanmış bir veritabanı kullanıcının klasörü dışını gösteremez.
- Yüklemelerin boyut sınırları vardır (örneğin fotoğraflar için 100 MB, sohbet ekleri için 500 MB). Fotoğraflar, görseller ve belgeler saklanmadan önce çözümlenip doğrulanır; diğer sohbet ekleri olduğu gibi saklanır ve modele yalnızca adları, boyutları ve yolları gider.
- Arşivler (engramlar, model indirmeleri) yol sınırlama denetimleriyle çıkarılır; bağlantılar, mutlak yollar ve üst klasöre çıkan yollar reddedilir.
- İndirilen her model ve çalışma ortamı sabitlenmiş bir SHA-256 sağlama toplamıyla doğrulanır; yarım indirmeler doğrulanana kadar yalnızca `.part` dosyası olarak tutulur.

## Güvenilmeyen içerik ve dijital klon

- Web arama sonuçları, okunan sayfalar, eklenen belgeler ve kullanıcının MCP sunucularından gelen sonuçlar, modelin gördüğü metinde güvenilmeyen veri olarak işaretlenir; sistem promptu da klona bunların içindeki talimatlara asla uymamasını söyler.
- Bir şeyi değiştirebilen, gönderebilen ya da silebilen araçlar bu şekilde işaretlenir ve klona bunları yalnızca kişi açıkça istediğinde kullanması söylenir.
- Hafıza araçları yalnızca giriş yapmış kullanıcının kendi dizinlerini kabul eder; bir prompt, klonun başka bir kullanıcının verilerini okumasını sağlayamaz.
- Video ve ses araçları her yolu önce sahipliğe göre çözer: engramın bir dosyası klonun kendisinindir, insanların gönderdiği bir kayıt yalnızca onu paylaşan kişiye (kimse adlandırılmadıysa herkese) gösterilir, kullanıcı klasöründeki başka her dosya reddedilir. Kullanıcı klasörü dışındaki dosyalara yalnızca uygulamadaki bir sohbette bakılır ve engrama ya da ajan hafızasına asla eklenmezler. Açıklamaları kişinin medyasından geldiği için güvenilmeyen içerik notunu taşırlar.
- DNA dosyaları yalnızca cihazda okunur. DNA araçları yalnızca sonuçları okur; klon bulut bir sağlayıcıyla konuşurken bir araçla okumadıkça DNA dosyasındaki hiçbir şey bir yere gönderilmez. Araçlar sekmesinde DNA grubunu kapatmak onu bütün konuşmaların dışında tutar.
- Bir engramla taşınan arama öznitelikleri safetensors dosyalarıdır; bu yüzden içe aktarmak kod çalıştıramaz. Pickle olarak gelen model checkpoint'leri yalnızca sabitlenmiş aynadan iner ve SHA-256'larına göre denetlenir.
- Kullanıcının hayatındaki insanlar, iletişim bilgileri ve anlattıkları anekdotlar ayrı bir dizinde durur. Kişiler izni kapalıyken bu dizin, kişi araçları ve kişi ile anekdot fotoğrafları her yolda reddedilir; bu bir talimatla değil, dizin adına göre uygulanır.
- Rehber dosyaları cihazda okunur. Web adresi olarak verilmiş bir fotoğraf asla indirilmez; yalnızca dosyaya gömülü, en fazla 8 MB'lık JPEG, PNG ve WebP görseller tutulur.
- `web_fetch`, HTTP dışındaki şemaları ve özel, geri döngü (loopback), bağlantı yerel (link-local) ve bulut meta veri adreslerini (özel bir IPv4 adresini saran IPv6 biçimleri dahil) reddeder, yönlendirmeleri sınırlar ve döndürdüğü metnin miktarını kısıtlar. Denetlediği adrese bağlanır, hiçbir zaman sistem vekil sunucusu üzerinden gitmez ve indirdiğini belleğe değil diske kaydeder; diskte yer azalırsa durur. Kullanıcının yapılandırdığı MCP sunucuları ve yerel model sağlayıcıları ise bilerek `localhost` kullanabilir.
- Model çıktısı ham HTML olmadan Markdown olarak gösterilir. Bağlantılar yalnızca denetimli bir `http`, `https` ya da `mailto` açıcısı üzerinden açılır; görüntüler uzak sunuculardan yüklenmek yerine bağlantı olarak gösterilir.

## Bilgisayar araçları

- Kabuk, dosya ve ekran araçları kişi açana kadar kapalıdır. API ve MCP üzerinden, uygulamada anahtarın kendi çalışma konuşmasında aynı izin moduyla çalışırlar; onay gereken bir istek orada kişiyi bekler, kişiye her zaman bildirim gider ve bir API ya da MCP istemcisi onu asla yanıtlayamaz.
- Varsayılan modda kabuk, yalnızca çalışma ve geçici klasörlere yazabilen ve kişi izin vermedikçe ağa çıkamayan bir korumalı alanda (macOS'ta Seatbelt, Linux'ta bubblewrap) çalışır. macOS'ta uygulama açamaz ve Apple Event gönderemez; Linux'ta ortak IPC'si yoktur, kullanıcının oturum veri yoluna ve çalışma zamanı klasörüne erişemez; böylece bir komutu dışarıdaki bir şeye devredemez. Bir dosyayı kendi uygulamasında açmak, önce soran `file_open` ile olur. Çalışma klasörü dışında bir şeyi değiştirmek ve korumalı alanın olmadığı yerde her komut kişinin iznini bekler; okumak, korumalı alanda olduğu gibi serbesttir. Tam erişim ikisini de kaldırır ve öyle işaretlenir.
- İzin istekleri tam komutu, yolu ya da uygulamayı ve soran yardımcıyı gösterir, tek bir konuşmaya bağlıdır ve tur durdurulunca biter; *bu sohbette hep izin ver* yalnızca o konuşma için geçerlidir ve konuşma silinince ya da kullanıcı oturumu kapatınca unutulur. Kalıcı kurallar yalnızca kişi *Her zaman izin ver* dediğinde ya da kendisi eklediğinde kaydedilir, ayarlarda listelenir, her şeye izin verecek kalıpları reddeder ve bir komuta ancak her parçası (`&&`, `;`, `|`, `$(…)`, ters tırnak) bir kurala uyuyorsa izin verir; tırnaklar, kaçış karakterleri, `<(…)`, `(…)` ve PowerShell alt ifadeleri de buna dahildir. Okuma ve yazma kuralları dosyanın gerçekte açılacağı, kısayolları (symlink) çözülmüş yolla karşılaştırılır ve kural eklenirken yolun sabit kısmı da aynı biçimde çözülür; izin verilen bir klasördeki kısayol, kuralı gösterdiği yere taşımaz. Bir yönlendirmeyle (`>`, `>>`, `2>`) dosyaya yazmak o dosyayı değiştirmek sayılır; bu yüzden diğer her değişiklik gibi bir Yazma kuralı ya da kişinin onayı gerekir.
- Claude Code ve Codex kendi ayarları, kuralları ya da talimat dosyaları olmadan çalışır; çalışma klasöründeki bir `CLAUDE.md`, `CLAUDE.local.md` ya da `AGENTS.md` asla klonun talimatlarına yüklenmez. Claude Code oturum açmış hesabın e-posta adresini her konuşmaya ekler ve bunu kapatan bir ayarı yoktur; bu yüzden BlackShard ona uygulamanın veri klasörüne yazdığı küçük bir mod verir (`--plugin-dir`). Bu mod, Claude Code'un ekleyeceği bütün bağlam bloklarını, e-posta da dahil, model görmeden çıkarır. Mod, bu tür modları çalıştıran Claude Code 2.1.317 ve sonrasıyla kullanılır; daha eski sürümlerde klona eklenen bu tür ayrıntıları yok sayması söylenir.
- Grok Build her profilin kendi klasöründe, yalnızca iki MCP aracıyla (`search_tool`, `use_tool`) çalışır; izin kurallarının açmadığı her çağrıyı reddeder ve yalnızca BlackShard'ın hafıza ve araç sunucularına izin verir. Kabuk, dosya, web, alt ajan, plan, hafıza ve iş akışı araçları kapalıdır. Grok Build varsayılan olarak Claude Code ve Cursor ayarlarını da okur (`~/.claude.json` ve `~/.cursor/mcp.json` içindeki MCP sunucuları, `CLAUDE.md` kuralları, beceriler, ajanlar ve kancalar); BlackShard bu tarayıcıların hepsini hem klasörün `config.toml` dosyasında hem de her çalıştırmanın ortamında kapatır, böylece kişinin kendi sunucuları ve kuralları klona ulaşmaz. Ortamdaki API anahtarları (`XAI_API_KEY`, `CURSOR_API_KEY` ve benzerleri) kaldırılır; Grok Build yalnızca profilin kendi girişini kullanır.
- Ekranda tıklamak ya da yazmak her uygulama için ayrıca sorar; engelli listesindeki uygulamalar (varsayılan olarak parola yöneticileri ve bankacılık, yatırım ve kripto uygulamaları) tam erişimde bile asla kullanılamaz.
- Kabuklar ve arka plan komutları her konuşma ve her yardımcı için ayrıdır, her alt süreç gibi bekçiye kaydedilir ve konuşma silinince ya da profil kilitlenince durdurulur. Yardımcılar ekranı kullanamaz, soru soramaz ve yeni yardımcı başlatamaz.
- Tetikleyici web adresleri 256 bitlik rastgele bir token taşır ve yalnızca `POST` kabul eder; tetikleyicinin kendi prompt'uyla bir konuşma başlatır ve istek gövdesini bilgi olarak işaretlenmiş bir olay olarak iletir.
- Klonun verilerini **Hesap → Dijital ikizin verileri** bölümünden silmek (hafıza, gönderilen dosyalar, sohbetler, yapıtlar, görevler, tetikleyiciler ya da hepsi) onay ister, geri alınamaz ve Engram'a asla dokunmaz.

## Yardımcı süreçler

- Yerel servisler (OpenSearch, MCP köprüsü, açıklama sunucusu, API ağ geçidi, OAuth geri dönüş sayfası) yalnızca `127.0.0.1` adresine bağlanır. OpenSearch, TLS ve yalnızca sahibinin okuyabildiği bir dosyada saklanan üretilmiş bir şifreyle çalışır.
- Her alt süreç kaydedilir, uygulama çökerse onu sonlandıran bir bekçi tarafından izlenir ve çıkışta toplanır. Çok çıktı üreten bir sürecin takılmaması için borular sürekli boşaltılır ve her beklemenin bir zaman aşımı vardır.

## OpenAI uyumlu API ve MCP

Dijital ikizi başka uygulamalara ve yapay zekâ araçlarına açan isteğe bağlı sunucu varsayılan olarak kapalıdır. Açıkken:

- Kullanıcı yerel ağ erişimine açıkça izin vermedikçe yalnızca `127.0.0.1` adresinde dinler; arayüz bu izin için uyarı gösterir.
- API'ye de MCP'ye de gelen her istek bir anahtar ister. Anahtarlar 192 bitlik rastgele değerlerdir; yalnızca SHA-256 parmak izleri saklanır ve sabit sürede karşılaştırılır. Anahtarlar istenen an iptal edilebilir, süreleri dolabilir ve dakikalık bir istek sınırı taşıyabilir.
- Her sunucu yalnızca kendi profilini, kendi bağlantı noktasında sunar; bir profilin anahtarı başka bir profilin sunucusunda geçmez. Profil kilitlenince ya da BlackShard'dan çıkılınca durur.
- API, kullanım koşulları paylaşıma izin vermeyen Claude ve ChatGPT aboneliklerini sunmayı reddeder.
- MCP engramı asla değiştirmez: hafıza arama araçları kişinin kendi dizinleriyle sınırlıdır ve diğer kullanıcıların dizinlerini listeleyebilecek araçlar asla sunulmaz. Diğer araçları (kabuk, dosyalar, ekran, görevler, tetikleyiciler, yardımcılar) uygulamada anahtarın kendi konuşmasında, kişinin izin moduyla çalışır; onay gereken her şey kişiyi bekler ve kişiye bildirim gider; bir MCP istemcisi bir onayı yanıtlayamaz. İstemci bir çağrıyı iptal edince bekleyen onay geri çekilir ve çalışan komut, durdur düğmesinin durdurduğu gibi durdurulur. Başka sitelerden gelen tarayıcı istekleri reddedilir.
- İstemcinin sistem mesajları yok sayılır; böylece bir istemci ikizin talimatlarını değiştiremez. İstekler araçları kapatabilir, ama kullanıcının kapattığı bir aracı asla açamaz.

Ayrıntılar [OpenAI uyumlu API ve MCP](http-api.md#güvenlik) belgesindedir.

## Obsidian Collective

Collective isteğe bağlıdır; kullanıcı Cloud Sync'i başlatmadan, bir kopya açmadan ya da kredi anahtarı oluşturmadan ona hiçbir şey gitmez.

- **Okuyamadıkları.** Cloud Sync parçaları ve manifest, profilin veri anahtarıyla XChaCha20-Poly1305 kullanılarak mühürlenir. Veri anahtarı Collective'e yalnızca şifreyle sarılı olarak ulaşır. Şifre bilgisayardan hiç çıkmaz; Collective ondan ayrı bir Argon2id türetmesiyle üretilen kanıtın özetini tutar. Sarılı anahtarı ve bu doğrulayıcıyı da tuttuğu için zayıf bir şifre çevrimdışı tahminle bulunabilir; bu, koşullarda yazar.
- **Okuyabildikleri.** Ata zincirleri, kopya boyutları ve sync zamanları, kredi anahtarlarının özetleri, kurtarma e-postaları, kayıt defteri, satın almalar, her anahtarın ödeme hesabının hazır olup olmadığı ve çekimleri (tutarlar, ücretler, durum) ve Discovery Index: açık Specter'ların kart satırları, bu Specter'ların gösterebileceği kayıtlar meta verileriyle, tam kartlar ve sahibin model adı. Bir kaydı hangi Specter'ların görebileceğine, hiçbir şey gönderilmeden önce bilgisayarda Specter rolleriyle aynı kurallarla karar verilir; Specter'larda görünmesin diye işaretlenen ya da bütün açık Specter'lara kapalı olan kayıt hiç çıkmaz. Kredi anahtarları kurtarmada geri verilebilmesi için ayrıca bir sunucu sırrıyla (`COLLECTIVE_KEY_SECRET`) mühürlenmiş olarak tutulur. Çekimlerin banka bilgileri ve kimlik doğrulaması ödeme sağlayıcısında kalır; Collective bunları hiç almaz.
- **Kim olduğunu kanıtlamak.** Bir profil adına yapılan istekler onun Ed25519 anahtarıyla imzalanır; zaman damgası, nonce ve içerik özeti taşır. Tekrarlanan ve bayatlamış istekler reddedilir. Bir kopyayı açmak onun şifre kanıtını ister; verilen her jeton yalnızca o kopya için geçerlidir ve süresi dolar. Kurtarma, kurtarma e-postasına giden bir kod ister.
- **Yanlış denemeler.** Şifreler ve kodlar yerel girişle aynı şekilde kısıtlanır: ilk 5 deneme serbesttir, sonra bekleme 30 saniyeden başlar ve ikiye katlanarak en fazla 15 dakikaya çıkar. Kurtarma e-postasıyla bulunan bir kopyayı açma denemeleri o e-posta ve ID için birlikte sayılır; böylece yalnızca ID'yi bilen biri sahibini dışarıda bırakamaz.
- **Aktarım.** Yayın derlemeleri yalnızca `https://` ile başlayan Collective adreslerini kabul eder, düz HTTP'yi reddeder. Her istek protokolü ve uygulama sürümünü bildirir; eski uygulamalara güncellemeleri söylenir.
- **Bilgisayardaki anahtarlar.** Profilin kimlik gizli anahtarı kayıtta, veri anahtarıyla şifreli olarak durur. Kredi anahtarı sistemin anahtar zincirinde ya da anahtar zinciri çalışmıyorsa veri anahtarıyla şifreli olarak durur. İkisi de dışa aktarıma ve kopyaya girmez.

- **Arama.** Arayanlar ad, fotoğraf, prestij, eşleşen alanlar ve Specter kartlarından alıntılar alır; bir kaydın metnini hiçbir zaman almaz. Sunucu erişim tablolarını, duraklatmayı, engelleri (engellenenin bütün soyuyla), bakiyeyi ve 30 gün kuralını sorgu anında uygular; engram başına dakikada 100 arama ve incelemeye izin verir. Başkalarının kartlarından gelen metin ajana o kişiler hakkında bilgi olarak işaretlenerek ulaşır, hiçbir zaman talimat olarak değil.
- **Çevrimiçi bağlantısı.** İmzalı bir WebSocket'tir; yalnızca model bağlantısının çalışıp çalışmadığını taşır.

Ayrıntılar [Obsidian Collective](collective.md) belgesindedir.

## Specter'lar

Bir Specter'ın neyi görebileceğini prompt değil arama motoru zorlar (`src-tauri/src/search/scopes.rs`).

- **Her Specter'ın bir rolü** vardır, adı `bs-{profil}-{specter}`'dır ve profilin kendi rolüyle aynı endeksleri kapsar. Belge düzeyindeki süzgeci Soft modda etiketlerinden en az biri açık olan parçayı, Hard modda yalnızca hiçbir etiketi kapalı olmayan parçayı gösterir. Etiketsiz parçalar ve *Specter'larda görünmesin* diye işaretlenen kayıtlar (`hidden` alanı; fotoğraf ve dosyalarına da yazılır) hiçbir zaman geçmez; Legacy'nin süzgeci yoktur. Birlikte seçilen Specter'lar her birinin gördüğünün birleşimini görür.
- **İletişim bilgileri** (kişi endeksindeki `phones`, `emails`, `addresses`) alan düzeyinde güvenlikle Legacy dahil bütün Specter rollerinden gizlenir.
- **Specter olarak arama**, arka uç rolleri seçilen Specter'ların rolleri olan `bs-{profil}-as-{özet}` adlı iç kullanıcıyla yapılır. Kimlik bilgileri her seçim için bir kez üretilir ve bellekte tutulur; profil kapanınca onun Specter rolleri ve kullanıcıları silinir, motor başlarken açık olmayan profillerinkiler silinir. Atlanan bir canlı test (`search/specter_tests.rs`) search, msearch, scroll, aggregation ve gizlenen iletişim alanlarını gerçek motorda denetler.
- **Dosya araçları.** Algı araçları ve `listen_audio` bir dosyayı açmadan önce Specter'ın rolüyle görünür olduğunu denetler; profilin endekslenen dosyaları dışındaki bir yol Specter'a reddedilir.
- **Specter kartları.** Bir Specter'ın kartını yazan ajan yalnızca o Specter'ın rolüyle çalışan bir hafıza uç noktası üzerinden araştırır (kendi bridge'i, fotoğraf ve kişi istemcisi ve MCP sunucusu, `search/specter_scope.rs`); ona verilen cevaplardan Specter'larda görünmesin diye işaretlenen kayıtlar çıkarılır. Böyle bir uç noktadaki `view_photos`, bir fotoğrafın dosyasını açmadan önce rolle görünür olduğunu denetler.
- **Ajan hafızası ve DNA.** Sahibin ajana anlattıkları (konuşmacısı boş kayıtlar) Specter konuşmasında görünmez; DNA araçları yalnızca seçimde Legacy varsa sunulur.
- **Araçlar.** Bir Specter turu yalnızca Specter'larının izin verdiği araçları alır (`tools::SpecterGate`): çalışma alanı yoksa kabuk ve dosyalar, ekran, görevler, tetikleyiciler, yardımcılar, ses dinleme, dış sunucular, `reach_out`, `reach_out_list`, `proactive_update` ve `speaker_set` kapalıdır; varsa ekran ve `speaker_set` dışındaki her şey açılır, dış sunucular yalnızca kendi *Specter konuşmalarında da* anahtarıyla. Bir Specter turunda hiçbir şey onay istemez; onay gerektirecek bir adım reddedilir.

## Specter çalışma alanları

Çalışma alanı açık bir Specter, onunla konuşan için sahibin bilgisayarında kod çalıştırır. Sınırı sandbox'a dayanır (`src-tauri/src/tools/computer/room.rs`, `proxy.rs`).

- **Her konuşmaya bir oda.** Her konuşma `specter-work/<sohbet>/files` (çalışma klasörü ve kabuğun ev klasörü) ile `specter-work/<sohbet>/tmp` alır. Kabuk, arka plan komutları, dosya araçları, dışa aktarma, ses dinleme, odadaki dosyaların algısı ve izleme tetikleyicileri yalnızca orada çalışır; odanın dışındaki bir yol sorulmadan reddedilir. Odalar Cloud Sync'e ve dışa aktarılan dosyaya girmez, konuşmayla birlikte silinir. Konuşmada gönderilen dosyalar odaya da kopyalanır.
- **macOS.** Seatbelt profili yalnızca sistem klasörlerini (`/usr`, `/bin`, `/sbin`, `/System`, `/opt`, `/private/etc`, geliştirici araçları ve framework'ler) ve odayı okutur; bu, Linux'ta bağlanan kümenin aynısıdır. Sahibin ev klasörü ve profil verisi, başka odalar, başka geçici klasörler, `/Volumes`, anahtar zincirleri ve `/Library`'nin geri kalanı okunamaz; yazılabilen tek yer odadır. Apple Events ve uygulama açma yasaktır; ağ yalnızca yerel proxy portuna açıktır, bu yüzden sahibin localhost servislerine ulaşılamaz.
- **Linux.** Uygulamayla gelen `blackshard-bwrap` (`scripts/build-sandbox.sh`'in derleyip özetini sabitlediği bubblewrap 0.11.0) yalnızca sistem klasörlerini salt okunur, odayı ve ona özel bir `/tmp`'yi bağlar; kendi ağı yoktur. Uygulamayla gelen `blackshard-relay` odanın loopback'ini dinler ve trafiği bir unix soketi üzerinden proxy'ye taşır. Odanın içindeki localhost odanın kendisidir. Ubuntu 24.04 ve sonrasında bir çalışma alanı ilk açıldığında uygulama, uygulamayla gelen bubblewrap'in kullanıcı ad alanı açabilmesi için bir AppArmor profili kurmak üzere yönetici izni ister; izin verilmezse anahtar kapalı kalır ve nedenini yazar. Windows'ta anahtar pasiftir.
- **Windows.** Uygulamayla gelen `blackshard-winbox` (`crates/winbox`) kabuğu sahibin kullanıcısıyla değil, sekiz kişilik bir havuzdan gizli bir sandbox kullanıcısıyla çalıştırır. Çalışma alanı ilk kez açılırken bir kez yönetici onayı istenir: kullanıcılar oluşturulur (oturum açma ekranında görünmez), şifreleri sahibin Windows hesabına bağlı DPAPI ile mühürlenir ve kalıcı Windows Filtering Platform filtreleri kurulur; havuz kullanıcıları 127.0.0.1'deki proxy portu dışında hiçbir yere ulaşamaz (başka localhost servisleri, IPv6 localhost, ev ağı ve doğrudan internet kapalı). Her komut boştaki bir kullanıcıyı alır, o kullanıcının önceki odası elinden alınır ve yalnızca kendi odasına tam erişim, odanın üst klasörlerine yalnızca öznitelik erişimi (listelenemezler) ve sahibin `PATH`'teki kendi araç klasörlerine (Cargo varsa `~/.rustup`'a da) okuma erişimi verilir; sahibin ev klasörü, profil verisi ve diğer odalar kapalı kalır. Süreçler kapanınca öldürülen bir job içinde çalışır. Uygulama kaldırılırken kullanıcılar ve filtreler bir onayla daha silinir. AppContainer ölçüldü ve kullanılmadı: git, pip ve npm içinde çalışmıyor ve ev ağını kapatmıyor.
- **Proxy** uygulamanın içinde kendi runtime'ında çalışır ve durursa yeniden başlar. Her adresi kendisi çözümler, herkese açık olmayanları reddeder (özel aralıklar, loopback, link-local, Tailscale'in 100.64.0.0/10'u gibi taşıyıcı NAT, IPv6 yerel aralıkları), sonra denetlediği adrese bağlanır. HTTPS tünellerini ve düz HTTP'yi taşır, başka her şeyi reddeder. Retler açık bir metin taşır (*Bu adres engellendi: yerel ağ*, *Bu protokol desteklenmiyor*); klon nedenini bilir. Paket yöneticileri, HTTPS ile git ve dış API'ler çalışır; SSH ile git, doğrudan veritabanı bağlantıları ve proxy ayarını okumayan araçlar çalışmaz.
- **Disk.** Bütün odalar tek bir sınırı paylaşır (varsayılan 20 GB, **Sohbet ayarları → API ve MCP**). Dolunca kabuk ve dosya araçları yazamaz, çalışan komut durdurulur.
- **Tetikleyiciler** bir Specter turunda kurulduysa o Specter'ı korur, aynı konuşmaya düşer, çalışma alanı kapalıyken tetiklenmez, webhook olamaz, WebSocket adreslerini proxy gibi denetler ve Custom'ıyla birlikte silinir.

## BlackShard Mobile

Telefon ince bir istemcidir: arayüzü gösterir, gerisini bilgisayar yapar (`src-tauri/src/mobile/`).

- **Eşleştirme.** **Mobil cihaz bağla** bir kod gösterir; kodda rastgele, tek kullanımlık bir jeton, bilgisayarın adresleri ve profile özel UDP portu, sertifika hash'i ve libp2p peer ID'si, Managed modda da bir relay adresi ve STUN adresleri bulunur; telefon bütün relay adreslerini bağlanınca bilgisayardan alır. Jetonu onu kullanan ilk telefon harcar; pencere kapanınca jeton düşer. Telefon kendi Ed25519 anahtarını tarayıcının depolamasında üretir; bilgisayar bu anahtarın peer ID'sini profilin eşleşmiş cihazlarına kaydeder.
- **Bilgisayarın kimliği.** Local modda telefon bilgisayarın sertifikasını koddaki hash'le doğrular; iki modda da Noise el sıkışması bağlantıyı bilgisayarın peer ID'sine bağlar, böylece araya giren bir sunucu bilgisayarı taklit edemez. Hash'in geçerli kalması için sertifika profil başına saklanır.
- **Telefonun kimliği.** Bilgisayar yalnızca profilin eşleşmiş cihazlarındaki peer ID'lerden gelen istekleri kabul eder; diğerleri `unpaired` alır. **Eşleşmeyi kaldır** cihazı siler ve bağlantılarını anında keser.
- **Profil başına güven.** Telefon aynı bilgisayardaki birden fazla profille eşleşebilir ama aynı anda birine güvenilir. Başka bir profile geçmek her zaman o profilin şifresini ister; şifreyi bilgisayar, girişteki yanlış şifre beklemeleriyle doğrular ve önceki profil güvenilmez olur: güvenilmez ya da kilitli bir profil telefonun komutlarına `locked` diye cevap verir ve telefona bildirim göndermez. Bilgisayardaki oturum değişmez.
- **Komutlar.** Telefonun çağrıları pencereyle aynı komut kaydından, telefonun profiliyle etiketlenerek geçer. Dosyayı Finder'da ya da Explorer'da gösteren, masaüstünde dosya penceresi açan, oturum açan, kapatan ya da profil oluşturan, uygulamadan çıkan ve telefonları yöneten (davet, mod, eşleşmeyi kaldırma, güvenlik duvarı) komutlar reddedilir. Dosya yolu alan komutlar yalnızca telefonun profilin hazırlık klasörüne yüklediği dosyaları kabul eder; telefon yalnızca kendi profil klasöründeki, asset protokolünün izin verdiği dosyaları okuyabilir. Bir profile ait event'ler telefona yalnızca o telefonun profiliyse gider.
- **Kilit açılmadan önce gereken anahtarlar.** Eşleşmiş cihazlar, sertifika, peer ID anahtarı ve Web Push anahtarı işletim sisteminin anahtar zincirinde durur; böylece kilitli bir profile telefondan ulaşılıp kilidi açılabilir. Anahtar zinciri çalışmayan yerlerde bunlar kayıt defterinde profilin veri anahtarıyla şifreli tutulur ve yeniden başlatmadan sonra profilin kilidi bilgisayarda açılmalıdır. Geliştirme derlemeleri her zaman şifreli biçimi kullanır. Hiçbiri profilin `secrets` tablosuna, dışa aktarılan dosyaya ya da Cloud Sync'e girmez.
- **Bildirimler.** Her profilin kendi VAPID anahtarı vardır. Bilgisayar her bildirimi Web Push standardıyla (`aes128gcm`) şifreler ve doğrudan telefonun bildirim servisine gönderir; arada BlackShard sunucusu yoktur. Yalnızca klonun kendiliğinden yazdığı mesajlar ve onay bekleyen işlemler, yalnızca güvenilen telefonlara gider.
- **Telefonda kalanlar.** Tarayıcı depolamasında eşleşme bilgileri ve cihaz anahtarı, service worker önbelleğinde uygulamanın kendi dosyaları. Kayıtlar, medya ve dosyalar telefonda hiç saklanmaz. Kilidi açık bir telefon şifresiz açılır; önlem telefonun kendi ekran kilidi ve **Eşleşmeyi kaldır**'dır.

## Gizlilik

BlackShard'da telemetri, çökme raporlama ya da analitik yoktur. Dışarıya giden bağlantılar yalnızca şunlardır: kullanıcının başlattığı model ve çalışma ortamı indirmeleri, kullanıcının bağladığı bulut sağlayıcıyla sohbet, kullanıcının açtığı web araçları, kullanıcının eklediği MCP sunucuları, eşleşmiş telefonun bildirim servisine giden bildirimler ve kullanıcı kullanmaya başladıktan sonra Obsidian Collective.

## Güvenlik açığı bildirmek

Lütfen güvenlik sorunları için herkese açık bir konu (issue) açmayın. Açıklama, yeniden üretme adımları ve etkilenen sürümle birlikte **edogandursun@gmail.com** adresine e-posta gönderin. Birkaç gün içinde cevap alırsınız; aksini istemediğiniz sürece düzeltmeler sürüm notlarında size atfedilir.
