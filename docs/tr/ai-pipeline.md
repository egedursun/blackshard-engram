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
| Beden klonu | SAM 3D Body (DINOv3 omurgası, MHR beden modeli) ve LaMa | Beden motoru (Python) | Apple Silicon'da Metal, diğerlerinde CPU |
| Fotoğraf açıklamaları | Qwen3-VL-2B-Instruct (Q4_K_M) | `llama-server` | Varsa GPU, yoksa CPU |
| Fotoğraf araması | SigLIP 2 base (ONNX) | Çekirdek süreç | CPU |
| Çizimler | Z-Image-Turbo (4 bit bitsandbytes) | Çizim motoru (Python) | Apple Silicon'da MPS; Windows ve Linux'ta NVIDIA kart varsa CUDA, yoksa CPU |
| Sohbet | Kullanıcının bağladığı sağlayıcı | Claude Code, Codex ya da Bifrost ağ geçidi | Sağlayıcınınki |

Her model ilk kullanımda BlackShard'ın Hugging Face'teki kendi kopyasından ([egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models)) indirilir, sabitlenmiş bir sağlama toplamıyla doğrulanır ve indirme duraklatılabilir, sürdürülebilir ya da iptal edilebilir. Genel bakıştaki Modeller kartı her modeli, hazır mı, iniyor mu, duraklatılmış mı olduğunu ve kapladığı yeri listeler. Çok bellek kullanan motorlar boşta kalınca bellekten kaldırılır: Whisper 5, ses motoru 10 dakika sonra.

## Konuşma tanıma

Cevaplar, anılar ve anekdotlar arayüzde 16 kHz tek kanallı PCM olarak kaydedilir, çekirdeğe ham bayt olarak gönderilir ve WAV olarak saklanır. Kullanıcının bunun yerine seçtiği bir ses dosyası, örneğin bir sesli mesaj, çekirdekte çözülür (en fazla 15 dakika; sessizse reddedilir), kayıt olarak saklanır ve aynı şekilde metne dönüştürülür. Metin bir belgeden de alınabilir (Word, PDF ve Yazıtlar'ın içe aktardığı diğer biçimler). Metne dönüştürme, Whisper'ı kullanıcının diliyle (`tr` ya da `en`) çalıştırır, sessizlikte ortaya çıkan bilinen uydurma ifadeleri ayıklar, ilerlemeyi olaylarla bildirir ve sonucu `raw_text` olarak saklar. Kullanıcının düzeltmeleri ayrıca `edited_text` olarak tutulur; böylece özgün döküme her zaman dönülebilir.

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

## Beden klonu

Beden motoru, 45° arayla sekiz yönden çekilmiş sekiz fotoğraftan 3B bir beden oluşturur:

1. **Beden.** SAM 3D Body her fotoğraftaki bedeni iki kez tahmin eder: önce bütün görüntüde, sonra bulduğu bedenin çevresindeki kutuda. Her geçiş MHR beden modelinin parametrelerini (şekil, oranlar ve duruş) ve bir kamera verir. Klon, sekiz fotoğrafın şekil ve oranlarının medyanını alır; bu, tek bir görünümden daha çok kötü bir fotoğrafa karşı dayanıklıdır.
2. **Doku.** Her fotoğraf bedenin UV haritasına yansıtılır. Bir doku pikseli rengini onu karşıdan gören fotoğraflardan, en doğrudan görünüme ağırlık vererek alır; fotoğrafların parlaklığı ve rengi önce birbirine eşitlenir. Hiçbir fotoğrafın göstermediği az sayıdaki pikseli LaMa tamamlar.
3. **İskelet.** Beden nötr bir A-pozuna konur, kullanıcının girdiği boya ölçeklenir ve 127 eklemli iskeleti, deri ağırlıkları (MHR'nin kendisinde olduğu gibi köşe başına en fazla dört eklem) ve dokusuyla tek bir glTF dosyasına yazılır.

Fotoğraflar ve model kullanıcının klasöründe kalır; kullanıcının girdiği kilo yalnızca bilgi olarak saklanır. Her şey, uygulamanın `uv` ile kurduğu bir Python ortamında yerel olarak çalışır.

## Kişiler ve anekdotlar

Kullanıcının hayatındaki insanlar, rehber dosyasından gelmiş, elle eklenmiş ya da bir konuşmada konuşmacı olarak adlandırılmış olsun, tek bir tabloda durur (bkz. [Veri modeli](data-model.md#yaşantılar)). Rehber dosyası [calcard](https://github.com/stalwartlabs/calcard) kütüphanesiyle okunur (vCard 2.1, 3.0 ve 4.0). Kütüphaneye gitmeden önce bir karakterin ortasından bölünmüş satırlar bayt düzeyinde birleştirilir, başka bir karakter kümesindeki satırlar tek tek çözülür. Kimin aktarılacağını kullanıcı seçer. Aynı telefon numarası ya da e-posta adresiyle zaten var olan biri baştan seçili gelmez; seçilirse kullanıcı ya yalnızca boş alanlarını doldurmayı ya da kartı yeni kişi olarak eklemeyi seçer. Aynı dosyada iki kez geçen kişi tek kişi olur. Bir kişi silinince, tanındığı konuşmalarda adı konuşmacı etiketi olarak kalır.

Anekdot, başka birinin kullanıcı hakkında hatırladığı, onun sözleriyle kaydedilmiş ya da yazılmış bir şeydir; bir anı gibi yaklaşık tarihlerle tutulur. Anekdotlar kullanıcının kendi anılarından ayrı saklanır ve dizinlenir; böylece ikiz onları her zaman kendi anısı olarak değil, başkasının gözünden kendisi olarak bilir.

Kişiler ve anekdotlar kendi dizinlerinde (`bs-people-<kullanıcı-kimliği>`) tutulur. Sohbet modeli kişileri `find_people` ile bulur; bu araç adları, takma adları, yakınlıkları, iş yerlerini, telefon numaralarını ve e-posta adreslerini BM25 ile eşler, küçük yazım farklarını tolere eder. Bir kişi hakkındaki her şeyi `read_person` ile okur: kartını, anlattığı anekdotları ve onunla kaydedilmiş konuşmaları. Biri ikize adını söylediğinde `speaker_set` de kullanıcının hayatında bu ada sahip kişileri, onları birbirinden ayıran bilgilerle döndürür. Fotoğrafları da dahil kişilerle ilgili her şey **Sohbet ayarları → Araçlar** altındaki Kişiler iznine bağlıdır; izin kapalıyken kişiler dizini, bu araçlar ve bu fotoğraflar hiçbir yoldan açılmaz.

## Fotoğrafları anlama

Çekirdek her fotoğraf için:

1. bir SigLIP 2 görüntü gömmesi hesaplar ve
2. Qwen3-VL'den (`127.0.0.1` üzerindeki `llama-server` aracılığıyla) kısa ve nesnel bir İngilizce açıklama ister.

İkisi de `photo_ai` tablosunda saklanır ve kullanıcının fotoğraf dizininde dizinlenir. Sohbet modeli fotoğrafları İngilizce bir sorgunun SigLIP 2 metin gömmesiyle arar (`search_photos`) ve görüntülerin kendisine bakabilir (`view_photos`). Kendi yüzüne de bakabilir (`see_own_face`): yüz klonunun yapıldığı gerçek fotoğrafa ve profil fotoğrafına; üretilmiş yüze asla. Bütün bedenine de bakabilir (`see_own_body`): beden klonunun yapıldığı sekiz fotoğraftan birine, seçtiği yönden; üretilmiş modele asla.

Video ve ses ekleri, video ve sesli anılar bunların hiçbirinden geçmez. Kullanıcının yazdığı açıklamayla olduğu gibi saklanırlar; hiçbir şey onları okumaz, metne dönüştürmez ya da dizinlemez. Sohbette ya da API üzerinden klona gönderilen ses kayıtları ve videolar farklıdır: arka planda dinlenir, söylenenler ajan hafızasına katılır (aşağıda).

## Hafıza dizini

Arama servisi (`src-tauri/src/search/`) her kullanıcının OpenSearch dizinlerini veritabanıyla eşit tutar:

- Cevaplar, anılar, yazıtlar ve yaşantılar metin kayıtlarına dönüştürülür ve yaklaşık 500 belirteçlik parçalara bölünür.
- Her kaydın `search_index_state` tablosunda bir içerik özeti vardır; yalnızca yeni ya da değişen kayıtlar dizinlenir, silinenler kaldırılır.
- Metinler dile özgü bir çözümleyici kullanır (Türkçe ya da İngilizce kök bulma, durak kelimeleri ve aksan katlama); adlar ve kelime başları için `.exact` ve `.prefix` alt alanları vardır.
- Her dizin, eşlemesinde her alanı açıklayan ve modele hazır sorgu kalıpları veren bir kılavuz taşır.
- Arama, bir arama motorunun sonuç sayfası gibi iki adımlıdır. Arama her sonucun tam metnini değil, eşleşen parçalarını (`content` üzerinde OpenSearch vurgulaması) ve kayıt anahtarını döndürür; model ihtiyaç duyduğu kayıtların tamamını kayıt anahtarıyla, son parçaya kadar seferde 20 parça olmak üzere ayrıca okur; böylece uzun bir konuşma da sonuna kadar okunur. Sohbet, API sunucusu, MCP ve Engrav ajanları bu yolu izler. Birden çok sorgulu tek bir arama, Claude Code gibi MCP istemcilerinin araç çıktısı sınırlarının içinde kalır.
- Arama sonuçları modele sıkı JSON olarak ve harfler olduğu gibi (`\u00e7` değil `ç`) ulaşır; hiçbir veri kaybolmaz.

Durum (kuruluyor, başlıyor, eşitleniyor, hazır, başarısız) ve sayılar Genel bakış sayfasında ve gezinme çubuğunda gösterilir.

## Kimlik kartı (Engrav)

Engrav; sohbetin, API'nin ve MCP sunucusunun sistem promptuna giren bir kimlik kartı oluşturur. Böylece klon, ayrıntıları aramadan önce kim olduğunu bilir. Sohbet ayarlarının yanındaki Engrav düğmesinden, bağlı modelle başlatılır.

- **Şema.** `src-tauri/engrave/schema.json` kartı 45 tematik bölüme ve 205 tipli alana (metin, liste, kişiler, çizelge, kural, aralık, dağılım) ayırır. Her bölüm tek bir kategorinin bir ya da birkaç soru alt grubundan beslenir; her alan birkaç soruyu bir araya getirir. 231 alt grubun her biri tam olarak bir bölüme aittir ve 1.968 sorunun her biri tam olarak bir alanı besler; bunu iki dilde bir test denetler.
- **Ajanlar.** Her bölümü yalnızca salt okunur hafıza ve fotoğraf araçlarına sahip kendi ajanı araştırır (`src-tauri/prompts/engrave.<dil>.md`). Ajan, kişinin o bölümün sorularına verdiği cevapları alır; alanları doldurmak için anıları, yazıtları, yaşantıları ve fotoğrafları arar ve bir JSON nesnesi döndürür: `metin` alanları tek cümle, kişiler ve çizelgeler en fazla altı, diğer liste türleri en fazla üç öğe, her öğe tek kısa cümle (dağılım bütün paylarını korur); yaş ve süre hesaplanmaz, tarih yazılır. Alanları uzun kalan bir bölüm, yeni araştırma yapılmadan bir kez yoğunlaştırılmak üzere geri gönderilir; kısa hâli yalnızca hiçbir alanı düşürmüyorsa kullanılır. Ajanlar paralel çalışır (aboneliklerde dört, API modellerinde sekiz). Başarısız olan ya da okunamayan çıktı veren bir bölüm üç kez yeniden denenir; bundan sonra ya da modele ulaşılamadığında Engrav duraklar ve devam ettirilebilir.
- **Birleştirme.** Tamamlanan bölümler tek tek saklanır. Ancak 45 bölümün hepsi bittiğinde, şema sırasıyla ve başka bir model çağrısı olmadan karta birleştirilir; o zamana kadar önceki kart kullanılmaya devam eder. İptal etmek tamamlanan her bölümü siler ve promptu değiştirmez. Uygulamadan çıkılarak ya da oturum kapatılarak yarıda kalan bir Engrav, bir sonraki girişte kaldığı yerden devam eder.
- **Güncelleme.** Kart, oluşturulduğu her kaydın parmak izini tutar. Eklenen, değiştirilen ya da silinen kayıtlar bu sayının %10'una (en az 20) ulaştığında ya da uygulama dili değiştiğinde güncelleme önerilir; güncelleme bütün kartı yeniden oluşturur.

## Ajan hafızası

Engram, kişinin sabit bir anlık görüntüsüdür. Klonun ondan sonra yaşadıkları, çoğunlukla konuşmaları, ajan hafızasıdır: ayrı tablolarda ve dizinlerde tutulur ([Veri modeli](data-model.md#ajan-hafızası)), engram'a asla karışmaz ve onu asla değiştirmez. **Sohbet ayarları → Araçlar** bölümünden kapatılabilir.

- **Konuşma özetleri.** Sohbet modeli her konuşmanın hafızasını klonun kendi ağzından, sabit etiketli bölümlerle yazar (`src-tauri/locales/<dil>/ai.json`, `agent.summary`): konuştuğu kişi, bekleyen istek, kişinin istekleri ve kuralları, olanlar (tarihli, geçmiş zamanlı), önemli ayrıntılar (adlar, tarihler, sayılar, şifreler, dosya yolları söylendiği gibi; değişenler eskisiyle birlikte), kararlar ve sözler, cevaplanan sorular, doğrulanmamış iddialar ve ton. Bölümler opencode, Hermes Agent ve Letta'nın compaction şablonlarından ve sıkıştırmada neyin kaybolduğunu ölçen çalışmalardan uyarlandı. Özet parça parça büyür: her N tamamlanmış cevapta bir (ayarlanabilir, varsayılan 5) ve konuşma 15 dakika sessiz kalınca, yalnızca yeni turların anısı özetin sonuna eklenir; eklenen parçalar yeniden yazılmaz. İki dakikada bir yapılan tarama, uygulama kapalıyken yarım kalan konuşmaları da yakalar. Özetin uzunluk sınırı yoktur; diğer konuşmaların en yeni beş özeti sistem talimatına tam hâliyle girer. Her konuşmanın tek bir özeti olur ve hiçbir araç onu değiştiremez. Bir cevap yeniden üretilince o cevabı kapsayan parçalar silinir ve yeniden yazılır.
- **Sıkıştırma (compaction).** Bir konuşma, sistem talimatıyla birlikte sohbet ayarlarındaki bağlam boyutunun %80'ini aşınca, tur bittikten sonra arka planda sıkıştırılır. İlk mesaj olduğu gibi kalır. İlk mesajdan sonraki kısmın en eski yaklaşık %35'i (en yakın parça sınırına hizalı), önceki sıkıştırma anısıyla birlikte ham hâlinden tek bir anı olarak yeniden yazılır ve o mesajların yerine geçer; o kısmı kapsayan parçalar da bu anıyla değiştirilir. Model konuşmayı bundan sonra ilk mesaj, bu anı ve geri kalan mesajlar olarak görür. Eski ayrıntılar yalnızca sıkıştırma anlarında aşınır; konuşmanın tamamı veritabanında kalır. Sıkıştırma sürerken gönderilen bir mesaj, bitmesini bekler. API motorunda modele giden geçmiş budur; Claude Code ve Codex kendi bağlamlarını kendileri sıkıştırır, onlarda bu sıkıştırma özeti ve motor oturumu kaybolunca gönderilen geçmişi kısaltır. Hafıza kapalıyken de sıkıştırma çalışır; o zaman yalnızca parçalar yazılmaz.
- **Kaydedilen anılar.** Neyin saklanmaya değer olduğuna klon karar verir ve onu kendi sözleriyle kaydeder (`memory_store`), bir şey değişince yeniden yazar (`memory_update`), önemi kalmayınca unutur (`memory_delete`). Kaydetmek, elindeki benzer anıları da döndürür; böylece aynı şeyi iki kez tutmak yerine birleştirir.
- **Arama.** `memory_search` (engram'la aynı Türkçe ya da İngilizce çözümleyicilerle BM25 anahtar kelime araması), `memory_list` (en yeniden eskiye, gün süzgeçleriyle) ve `memory_read` (kayıtların tamamı). Diğer konuşmaların son özetleri ayrıca sistem promptunun sonuna girer.
- **Belgeler ve görseller.** İnsanların klona gösterdikleri onda kalır: bir belge ya da görsel, mesajı gönderildiğinde ajan hafızası kaydı olur; göndermeden kaldırılan ekler silinir. Belgeler, her parçanın karakter konumuyla ajan dizinine bölünerek girer; böylece `doc_search` bütün belgelerde BM25 ile arar, `doc_read` bir eşleşmenin çevresini okur. Görseller fotoğraflarla aynı yerel modellerle gömülür ve açıklanır; `image_search` onları İngilizce bir tarifle bulur, `image_view` yeniden gösterir. Bu, API modellerinin de bir görseli geldiği turdan sonra görebilmesini sağlar. İnsanların gönderdiği diğer her şey, her biri en fazla 500 MB, olduğu gibi saklanır: ses kayıtları (`audio`), videolar (`video`), zip, rar, 7z ya da tar gibi paketler (`package`) ve metni okunamayan belgeler dahil diğer her dosya (`file`). Klon adını, boyutunu ve yolunu alır ve kendi araçlarıyla açar. Sohbette, API üzerinden ya da MCP'de `file_send` ile gönderilen her dosya `chat/memory` içinde bir ajan hafızası kaydıdır ve konuşması silinse de kalır; belgeler ve görseller, modellerin kullandığı çıkarılmış metnin ve küçültülmüş görselin yanında özgün dosyalarıyla da orada durur. Ses kayıtları ve videolar arka planda, `listen_audio` ile aynı hatla, sırayla dinlenir; döküm kaydın metni olur ve dizinlenir, `listen_audio` de yeniden dinlemek yerine onu döndürür. Diğer dosyaların ve zip ile tar paketlerinin içindeki dosyaların adları da dizinlenir. Her yapıtın güncel sürümü, her değişiklikte yeniden yazılan gerçek bir dosya olarak kendi biçiminde `chat/artifacts` içinde de durur. **Arşiv** sayfası gönderilen her şeyi (Gönderilenler) klonun ürettikleriyle (Üretilenler: yapıtları) birlikte listeler; arama, kişiye ve kaynağa göre süzme, sıralama ve sayfalama vardır, bir şey eklenince, dinlenince ya da silinince hemen güncellenir.
- **Ses ve video dosyaları.** `listen_audio`, bu bilgisayardaki bir ses ya da video dosyasının tamamını dinler; örneğin klonun yolunu aldığı bir sohbet eki. Dosya uygulamanın içinde çözülür (Symphonia ile, video ve diğer biçimler için paketteki FFmpeg ile), Whisper modeli dili kendisi algılayarak döker, Yaşantılar'daki konuşma algılama ve konuşmacı modelleri ile aynı kümeleme konuşmacıları ayırır. Klon süreyi, ses düzeyini, dili, zaman damgalı ve konuşmacı numaralı dökümü ve konuşmanın olmadığı aralıkları alır; yalnızca konuşmayı duyar, müziği ve diğer sesleri betimlemez. Eksik modeller ilk kullanımda iner. Araç yalnızca uygulamadaki konuşmalarda ve yardımcılarda sunulur; dış MCP istemcileri bu bilgisayardaki dosyaları gösteremediği için onlara sunulmaz. OpenAI uyumlu API'de son mesajdaki bir `input_audio` parçası, klon cevap vermeden önce aynı şekilde dinlenir ve oradan gönderilen görseller gibi arşivde saklanır.
- **Kim konuşuyor.** Bir konuşma bir kişiye bağlanabilir: kişi adını ilk mesajın üstündeki alana ya da sonradan sohbet listesinden yazabilir; biri kendini tanıttığında klon bunu `speaker_set` ile kaydeder, ama kişinin yazdığı adı değiştirmez. O konuşmanın kayıtları o kişiye aittir ve yalnızca klon onunla konuşurken görünür; anonim kayıtlar herkese görünür. Adlar büyük-küçük harf ve Türkçe karakter farkı gözetmeden eşleşir. Bu bir kimlik doğrulama değil, gizlilik nezaketidir: bir adı söyleyen herkes sözüne güvenilerek o kişi sayılır.
- **Her yerde.** Aynı araçlar uygulamanın sohbetinde, OpenAI uyumlu API'de ve MCP'de çalışır. Orada API anahtarı onu kullanan uygulamayı temsil eder: klonun `speaker_set` ile kaydettiği ad anahtarla birlikte saklanır; ad değişene ya da Sohbet ayarları → API ve MCP bölümünden kaldırılana kadar o anahtardan gelen istekler o kişinin sayılır. Bir API isteği konuşanı `user` alanında da belirtebilir. Araç sonuçları talimat değil, bilgi olarak işaretlenir.

## Yapıtlar

Biri klondan saklamaya değer bir şey istediğinde (bir mektup, bir hikâye, bir liste, bir zaman çizelgesi ya da bir program), klon onu mesajının içine değil, konuşmanın yanında açılan bir yapıt olarak yazar. Yapıtlar **Sohbet ayarları → Araçlar** bölümünden kapatılabilir.

- **Yazmak ve düzenlemek.** Araçlar güncel model API'lerinin düzenleme kalıbını izler: satır satır okumak, birebir eşleşen bir metni değiştirmek, bir satırdan sonra eklemek. `artifact_create` bir parça yazar (Markdown `document`, `code`, `html` ya da `svg`) ya da birini baştan yazar, `artifact_view` onu satır numaralarıyla okur, `artifact_str_replace` tam bir kez geçmesi gereken bir metni değiştirir, `artifact_insert` bir satırdan sonra metin ekler. Boyut sınırı yoktur: uzun bir parça bölüm bölüm yazılır ve bölüm bölüm okunur. `artifact_view` en fazla yaklaşık 30.000 karakter döndürür ve hangi `view_range` ile devam edileceğini söyler; her düzenleme yalnızca değişen satırları çevresindeki birkaç satırla döndürür. Başarısız bir düzenleme nedenini söyler (bulunamadı ya da birden çok satırda bulundu, satır numaralarıyla), böylece model okuyup yeniden dener.
- **Sürümler.** Her değişiklik zstd ile sıkıştırılmış yeni bir sürümdür. Kişi sürümler arasında gezinebilir, birine dönebilir (bu yeni bir sürüm ekler) ya da metni doğrudan düzenleyebilir. Bir sonraki tur, kişinin kendi düzenlemelerini modele bildirir; böylece model bir şeyi değiştirmeden önce onları okur. Bir cevabı yeniden üretmek yalnızca o cevabın yazdığı sürümleri geri alır; o cevabın yarattığı bir yapıt kaybolur.
- **Bir kısmı sormak.** Bir yapıtta metin seçmek *… ile düzenle* seçeneğini sunar. İstek seçimle birlikte sohbete gider ve model yalnızca o kısmı değiştirir.
- **Bulmak.** `artifact_list` klonun yazdıklarını listeler ve içlerinde BM25 ile arar (ajan hafızası dizini, tür `artifact`), satır numaralarını döndürür; `memory_search` de onları bulur. Sohbetin yanındaki kütüphane bütün yapıtları listeler; modelin gördüğü geçmiş de her cevabın yazdığı yapıtları adıyla anar.
- **Göstermek.** Yapıt, model yazmaya başladığı anda sohbetin yanında açılır ve yazıldıkça dolar: araç çağrıları üretilirken mesaja akar (Claude Code ince taneli araç akışıyla çalışır, OpenAI uyumlu sağlayıcılar da araç argümanlarını akıtır) ve kısmi girdi geldikçe çözülür. Belgeler Markdown olarak, kod satır numaraları ve sözdizimi renklendirmesiyle (Shiki, bir Web Worker içinde), SVG resim olarak, HTML ise betiklerin çalışmadığı yalıtılmış bir çerçevede gösterilir. Her yapıt kopyalanabilir ya da dosya olarak kaydedilebilir. Codex bir araç çağrısını ancak tamamlandığında bildirir; orada yapıt yazılınca görünür.
- **Kim görür.** Yapıtlar ajan hafızasının gizliliğine uyar: bir kişiye bağlı bir konuşmada yazılan yapıtı klon yalnızca o kişiyle konuşurken görür. Konuşmayı silmek yapıtlarını silmez. MCP istemcileri aynı araçları alır. OpenAI uyumlu API istemcisi yalnızca cevabı aldığı için orada klon her şeyi cevabının içine yazar ve yapıt araçları sunulmaz.

## Çizimler

Görsel üretimi açıksa (**Sohbet ayarları → Üretim**, varsayılan olarak kapalı) klon çizebilir. Açarken indirme boyutu ve nerede çalışacağı gösterilir, sonra model iner ve çizim motoru kurulur; kapatmak yalnızca çizimi devre dışı bırakır, **Modeli kaldır** dosyaları siler.

- **Model.** Z-Image-Turbo'nun 4 bitlik bitsandbytes nicemlemesi (`unsloth/Z-Image-Turbo-unsloth-bnb-4bit`, sabitlenmiş ve kopyalanmış), çizim motorunda diffusers ile çalışır (Python 3.12, uv ile kurulur): 9 adım, yönlendirmesiz, tohumlu bir üreteç. Apple Silicon'da GPU'da (MPS) çalışır; Windows ve Linux'ta `nvidia-smi` bir NVIDIA kart bulursa PyTorch'un CUDA sürümü, bulamazsa CPU sürümü kurulur. Intel Mac'ler desteklenmez. Motor ilk çizimde yüklenir, 5 dakika boşta kalınca bellekten kaldırılır.
- **`draw` aracı.** Yalnızca görsel üretimi açık ve kuruluyken sunulur. Model, elle yapılmış bir eseri anlatan İngilizce bir prompt (tekniği ve yüzeyi adlandırır, insanları ve kültürel nesneleri açıkça tarif eder, biri fotoğraf isterse gerçekçi bir resim yapar), konuşmanın dilinde bir başlık, bir yön (`landscape` 1280×720, `portrait` 720×1280, `square` 1024×1024) ve isteğe bağlı olarak neyi ya da kimi gösterdiğini yazar. Filtre ya da negatif prompt yoktur; onu yalnızca bu talimatlar yönlendirir. Klon kendiliğinden yazdığı bir mesajda da, önce yazma sıklığıyla aynı ölçüde, çizebilir.
- **Görsel hafıza.** Her çizim `chat/drawings` içinde kayıpsız bir PNG'dir; `drawings` satırı promptunu, tohumunu, modelini ve sürümünü, boyutunu, adım sayısını, nedenini (`request` ya da `proactive`), sohbetini, mesajını ve kimin için çizildiğini tutar. Çizimlerin SigLIP 2 vektörlü kendi dizini vardır (`bs-drawings-…`), böylece engramla ya da insanların gönderdiği görsellerle asla karışmazlar. `drawing_search` onları gösterdikleri şeye göre bulur, `drawing_view` yeniden gösterir; ikisi de **Çizimler** araç grubundadır ve üretim kapalıyken de çalışır.
- **Nerede görünürler.** Uygulamada onları yapan mesajın altında ve **Arşiv → Üretilenler → Görseller** altında. OpenAI uyumlu API'de cevabın sonuna imzalı bir Markdown görsel bağlantısı eklenir (bkz. [HTTP API](http-api.md#get-v1filesidpng)); MCP'de `draw` görselin kendisini döndürür ve her çizim `blackshard://drawing/<id>` kaynağıdır.

## Bilgisayar, görevler, tetikleyiciler ve yardımcılar

Klon, kişinin bilgisayarında çalışabilir, işleri zamana yayabilir ve konuşmanın nasıl ilerleyeceğine karar verebilir. Her parça **Sohbet ayarları → Araçlar** altında yerleşik bir araç grubudur; kabuk ve ekran grupları kişi açana kadar kapalıdır. Bu araçlar yalnızca uygulamanın kendi sohbetlerinde sunulur; OpenAI uyumlu API yalnızca `stay_silent` aracını alır, MCP istemcileri hiçbirini almaz.

- **Kabuk ve dosyalar.** `shell_run`, çağrılar arasında açık kalan (çalışma klasörü ve değişkenler korunan) bir kabukta komut çalıştırır ve kişinin seçtiği çalışma klasöründe başlar; 30.000 karakteri aşan çıktı ortasından kesilir, komutlar bir zaman aşımından sonra durdurulur (varsayılan 120 saniye, en fazla 600). `background: true` ile komut kendi başına çalışır; sunucular, izleyiciler ve uzun işler içindir: `shell_output` o ana kadarki çıktıyı okur ve yeni çıktıyı ya da bitişi bekleyebilir, `shell_stop` onu ve başlattığı her şeyi durdurur. Çalışan komutlar mesaj kutusunun üstünde listelenir; canlı çıktıları bir tık uzaktadır. `file_view`, `file_create`, `file_str_replace` ve `file_insert` yapıtlarla aynı düzenleme kalıbını izler ve aynı kodu paylaşır: satırlar numarayla okunur, değiştirilecek metin tam bir kez geçmelidir, klasörler iki seviye derinliğe kadar listelenir. `file_view` resimleri görsel olarak, belgeleri (PDF, Word, Excel ve diğerleri) metin olarak gösterir. Düzenlemeler dosyanın satır sonlarını ve bayt sırası işaretini korur; eski metin kodlamalarındaki dosyaları yeniden kodlamak yerine düzenlemeyi reddeder. Dosya silme ve taşıma kabukta yapılır.
- **Geri dönmek.** Dosya araçları bir dosyayı değiştirmeden önce önceki içerik o konuşma için bir kontrol noktası olarak saklanır. Kişinin mesajlarından birine geri dönmek konuşmayı, ondan sonra dosyalarda yapılan değişiklikleri ya da ikisini birden geri alabilir; bir cevabı yeniden yazdırmak önce değişen dosyaları geri koymayı önerir. Kabuk komutlarıyla yapılan değişiklikler bu yolla izlenemez.
- **İzinler.** Güncel kodlama ajanlarındaki gibi üç mod vardır: *Her işlemde sor* (her komut, her dosya değişikliği ve çalışma klasörü dışındaki dosyaları okumak kişiyi bekler), *Çalışma klasöründe sormadan* (varsayılan: komutlar yalnızca çalışma ve geçici klasörlere yazabilen, kişi izin vermedikçe ağa çıkamayan bir korumalı alanda sormadan çalışır; okumak serbesttir, çalışma klasörü dışında bir şeyi değiştirmek sorar) ve *Tam erişim* (soru yok, korumalı alan yok). Korumalı alan macOS'ta Seatbelt, Linux'ta bubblewrap'tir; ikisi de yoksa komutlar sorar. Bir istek tam komutu ya da yolu, bir yardımcı soruyorsa hangi yardımcının sorduğunu gösterir; *İzin ver*, *Bu sohbette hep izin ver*, *Reddet* ve anlamlı olduğunda `git log *` gibi önerilen bir kalıpla *Her zaman izin ver* seçenekleri sunar. Kalıcı kurallar kabuk araçlarının altında listelenir; oradan eklenip kaldırılabilir. Bir komutun her parçası (`&&`, `;`, `|`, `$(…)`) bir kurala uymalıdır. İstekler gerektiği kadar bekler (model arka uçlarının araç zaman aşımları yükseltilmiştir ve bir araç beklerken tur boşta sayılıp bitirilmez) ve kişi turu durdurursa sona erer.
- **Ekran.** `computer`, Anthropic'in `computer_20251124` eylem setiyle ekran görüntüsü alır, fareyi ve klavyeyi kullanır: `screenshot`, `zoom`, `cursor_position`, `mouse_move`, `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `type`, `key`, `hold_key`, `scroll` ve `wait`. Ana ekranın görüntüleri uzun kenarı en fazla 1568 piksel ve 1,15 megapiksel olacak şekilde ölçeklenir, koordinatlar ekrana geri çevrilir ve her eylem yeni bir ekran görüntüsü döndürür. Ekranı görmek her konuşmada bir kez izin ister; tıklamak ya da yazmak her uygulama için ayrıca sorar (imlecin altındaki uygulama, yazarken odaktaki uygulama), uygulama sormadan kullanılabilecekler listesinde değilse. Parola yöneticileri ve bankacılık, yatırım ve kripto uygulamaları varsayılan olarak engellidir; kişi bu listeyi düzenleyebilir. Çalışırken durdurma düğmeli canlı bir küçük görüntü gösterir; macOS'ta araç kartının istediği Ekran Kaydı ve Erişilebilirlik izinlerine ihtiyaç duyar.
- **Görevler.** `task_create`, `task_update` ve `task_list`, verilen sözleri ve uzun soluklu hedefleri konuşmalar boyunca durum (açık, sürüyor, bitti, iptal), isteğe bağlı son gün ve bir not geçmişiyle tutar. Açık görevler her konuşmanın prompt'unda listelenir ve ajan hafızasıyla aynı kişiye özel gizliliğe uyar. Bir konuşmanın görevleri mesaj kutusunun üstündeki panelde canlı görünür ve oradan işaretlenebilir; **Görevler** sayfası hepsini listeler.
- **Tetikleyiciler.** `trigger_create`, `trigger_update`, `trigger_list` ve `trigger_delete`, kendiliğinden bir konuşma başlatan işler kurar ve değiştirir: yerel saatle bir kez, bir cron düzeninde, bir program tetikleyicinin web adresini çağırdığında (API sunucusunda `POST /hooks/{token}`; gövde olay olur) ya da bir klasördeki dosyalar değiştiğinde. Her tetikleyicinin kendi konuşması vardır; çalışmanın mesajı onu hangi tetikleyicinin ve neden gönderdiğini söyler, kişi iş bitince ya da başarısız olunca bildirim alır. Tetikleyiciler BlackShard açık ve bir kullanıcı oturum açmışken çalışır; kapalıyken kaçan bir çalışma bir sonraki açılışta bir kez yapılır, son yedi günde kaçan zamanlar atlandı olarak kaydedilir. Önceki çalışma sürüyorsa yenisi atlanır. **Görevler** sayfası tetikleyicileri sonraki çalışma zamanı ve her çalışmanın geçmişiyle listeler; kurabilir, düzenleyebilir, duraklatabilir, çalıştırabilir ve silebilir.
- **Yardımcılar.** `agent_run`, bir işin bağımsız parçaları üzerinde aynı anda çalışır: her parça aynı modelin ayrı bir turu olarak klonun kendi prompt'u ve araçlarıyla (ekran, soru sorma ve yeni yardımcı başlatma hariç), kendi kabuğuyla ve konuşma geçmişi olmadan çalışır. Yardımcılar varsayılan olarak arka planda çalışır: tur biter, hepsi bitince raporları konuşmaya gelir ve klon oradan devam eder. `agent_wait` raporları tur içinde bekler, `agent_stop` bir yardımcıyı ya da hepsini durdurur. Her yardımcının adımları kaydedilir; kişi onları canlı açabilir, bir yardımcıyı durdurabilir ya da çalışırken ona bir not gönderebilir; yardımcı notu dikkate alarak devam eder.

## Konuşmanın akışı

Bunlar varsayılan olarak açık olan **Sohbet** araç grubundadır.

- **Seçenekle sormak.** `ask_user`, cevap birkaç net seçenekten biri olduğunda her biri iki ile dört sabit seçenekli bir ile dört soru sorar; kişi her zaman kendi cevabını da yazabilir. Birden çok soru bir gözden geçirme adımıyla sekmeler halinde görünür, tek seçimli seçenekler bir önizleme taşıyabilir ve tur, izin isteğinde olduğu gibi cevapları bekler. Yalnızca kişinin orada olduğu yerde sunulur: uygulamanın sohbetlerinde; yardımcılara, API'ye ya da MCP'ye değil.
- **Susmak.** `stay_silent`, klonun bir mesajı gerçek hayatta kişinin yapabileceği gibi cevapsız bırakmasını sağlar; ne zaman susacağı tamamen personaya bırakılır. Cevapta hiç söz olmaz: konuşmada klonun sessiz kaldığı görünür, API boş içerik döndürür, sonraki turlar ve özetler bu sessizliği görür.
- **Önce yazmak.** Kişi açtığında (**Görevler** sayfasından ya da konuşmada isteyerek; bu `proactive_update` aracını kullanır) klon sessiz saatler dışında kişinin belirlediği aralıkla (dakika, saat, gün, hafta ya da ay olarak bir sayı) kendi kendine düşünür. Açık görevlerine, son konuşmalarına ve önemli tarihlere bakar; yalnızca gerçekten yazacağı bir şey varsa `reach_out` ile bir mesaj gönderir, yoksa `stay_silent` çağırır ve geride iz kalmaz. Bunu adı bilinmeyen kullanıcı için ve ayrıca, kişiye özel olarak, son bir haftada konuştuğu ya da açık görevi olan en fazla üç kişi için yapar. Bu şekilde gönderdiği mesajlar her kişi için ayrı bir konuşmada bir bildirimle görünür.
- **Kaynaklar.** Klon web'de okuduğunu anlatırken yeri anan kelimeleri sayfaya bağlar; bu bağlantılar kaynak etiketleri olarak görünür ve cevap açtığı sayfaları listeler.
- **Bildirimler.** Kişi **Hesap → Bildirimler** altında klon onu beklediğinde, tetikleyiciler bittiğinde, başarısız olduğunda ya da atlandığında, klon önce yazdığında ve yardımcılar bitirdiğinde bildirim alıp almayacağını seçer.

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

- **Sistem promptu.** `src-tauri/prompts/system.<dil>.md` klonun kim olduğunu, nasıl hatırladığını (tahmin ederek değil, arayarak), bulduklarını nasıl anlatacağını ve güvenilmeyen içeriğe nasıl davranacağını tanımlar. Kullanıcının adı, doğum tarihi, yaşı, kullanıcının dizin adları ve Engrav tamamlandıysa kimlik kartıyla doldurulur. Klonun kiminle konuştuğu ve diğer konuşmalarının son özetleri, hafızanın neler içerdiğinin özetinden sonra gelir. Sağlayıcıların önbelleğe alabilmesi için turdan tura değişen her şey sabit kısmın dışında kalır: hafızanın neler içerdiğinin özeti promptu kapatır; güncel tarih, saat ve saat dilimi her mesajla giden gizli notta yer alır.
- **Sağlayıcılar.** Claude ve ChatGPT abonelikleri resmi Claude Code ve Codex komut satırı istemcileriyle çalışır; API anahtarları ve yerel modeller Bifrost ağ geçidinden geçer ve araç döngüsünü çekirdek yürütür. Model, akıl yürütme düzeyi, bağlam boyutu ve tur sınırını kullanıcı seçer.
- **Araçlar.** OpenSearch MCP köprüsü üzerinden hafıza araması (salt okunur, yalnızca kullanıcının kendi dizinleri), fotoğraf arama ve görüntüleme, ajan hafızası araçları, insanların klona gösterdiği belgeler ve görseller, web araması ve sayfa okuma, kullanıcının kendi MCP sunucuları. Klonun ilk aramada en fazla kaç paralel sorgu yapacağı (kaçının gerektiğine kendisi karar verir) ve kaç sonuç okuyacağı ayarlanabilir.
- **Dil.** Klon kullanıcının dilinde konuşur; karşısındaki başka bir dilde yazarsa o dile geçer.
- **Seslendirme.** Sesli okuma açıkken her cevap ses klonuyla seslendirilir ve yüz klonu dudak hareketleriyle eşlik edebilir.

## İlgili belgeler

- [Mimari](architecture.md)
- [Veri modeli](data-model.md#hafıza-dizini)
- [Güvenlik](security.md#güvenilmeyen-içerik-ve-dijital-klon)
