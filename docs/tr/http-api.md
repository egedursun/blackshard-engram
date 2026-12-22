# OpenAI uyumlu API ve MCP

BlackShard, dijital ikizini aynı adresi ve aynı anahtarları kullanan tek bir yerel sunucu üzerinden başka uygulamalara iki yolla açabilir:

- **OpenAI uyumlu API.** OpenAI Chat Completions biçiminde bir HTTP API. OpenAI ile uyumlu her istemci onunla konuşabilir: Open WebUI, LibreChat, resmi OpenAI SDK'ları, LangChain ya da kendi yazdığın programlar. Cevabı ikizin kendisi verir; uygulamadaki sohbette nasılsa öyle: aynı sistem promptu, aynı hafıza, aynı araçlar ve aynı model.
- **MCP sunucusu.** `/mcp` adresinde bir [Model Context Protocol](https://modelcontextprotocol.io) sunucusu. Claude Code, Claude Desktop, Cursor, VS Code, Codex ya da Grok Build gibi bir yapay zekâ aracı engrama bağlanır, kişinin kim olduğunu ve hafızasında nasıl arayacağını öğrenir ve cevapları kendi modeliyle yazar. Bkz. [MCP sunucusu](#mcp-sunucusu).

## Açmak

1. **Sohbet** sayfasını, ardından **Sohbet ayarları → API ve MCP** sekmesini aç.
2. **Sunucuyu aç** düğmesini aç ve **Hizmetler** bölümünden **OpenAI uyumlu API**'yi, **MCP sunucusu**'nu ya da ikisini birden seç.
3. **Anahtarlar** bölümünden bir anahtar oluştur ve kopyala. Anahtar yalnızca bir kez gösterilir.
4. Sekmede gösterilen adresleri kullan: API için varsayılan olarak `http://127.0.0.1:7731/v1` ve `blackshard` model adı, MCP için `http://127.0.0.1:7731/mcp`. **Nasıl bağlanılır** bölümünde her istemci için hazır örnekler var.

Açık her profil, kendi ayarlarındaki bağlantı noktasında kendi sunucusunu çalıştırır; böylece aynı bilgisayardaki iki kişi ikizlerini aynı anda sunabilir. Başka bir profile geçtiğinde ya da pencereyi kapattığında sunucu çalışmaya devam eder; profili kilitlediğinde ya da BlackShard'dan çıktığında durur, API açıkken profil bir sonraki açılışında yeniden başlar. Bir profil, açık başka bir profilin sunucusunun kullandığı bağlantı noktasını kaydedemez; profil kilitliyken bağlantı noktasını başka bir program ya da profil aldıysa sunucusu başlamaz ve sekme hangi bağlantı noktasının dolu olduğunu söyler.

### İkizi hangi modeller sunabilir

OpenAI uyumlu API yalnızca sohbet modeli bir **API anahtarı** ya da **yerel model** olduğunda çalışır (Sohbet ayarları → Model). Claude ve ChatGPT **abonelikleri** başka uygulamalara açılamaz: kullanım koşulları, aboneliğin yalnızca abone tarafından resmi istemcilerde kullanılmasına izin verir. Abonelik seçiliyken sunucu çalışmaya devam eder ama API isteklerini `409 subscription_provider` hatasıyla reddeder; sekme de bunun nasıl düzeltileceğini anlatır. MCP bundan etkilenmez: orada cevapları bağlanan aracın kendi modeli yazar.

### Ayarlar

| Ayar | Varsayılan | Açıklama |
|---|---|---|
| Bağlantı noktası | `7731` | 1024 ile 65535 arasında herhangi bir bağlantı noktası. Ayarlarını hiç kaydetmemiş bir profile, açık başka hiçbir profilin kullanmadığı ilk bağlantı noktası önerilir (7731, 7732 ve sonrası). |
| Yerel ağdan erişime izin ver | Kapalı | Açıkken sunucu, sekmede gösterilen ağ adresinden de dinler. Her istek yine bir anahtar ister. Yalnızca güvendiğin ağlarda kullan. |
| OpenAI uyumlu API | Açık | `/v1/models`, `/v1/chat/completions`, `/v1/files/{id}.png` ve `/v1/files/{id}.{biçim}` uç noktalarını sunar. |
| MCP sunucusu | Açık | `/mcp` uç noktasını sunar. |
| Bağlanan yapay zekâ | Kişinin kendisi olur | MCP için: bağlanan yapay zekânın kişinin kendisi mi olacağı, yoksa onu mu anlatacağı. Bkz. [Modlar](#modlar). |

## Kimlik doğrulama

Anahtarı bir bearer token olarak gönder:

```
Authorization: Bearer bsk_…
```

Anahtarlar giriş yapmış kullanıcıya aittir ve hem API'de hem MCP'de geçer. Her uygulama için ayrı bir anahtar oluştur, böylece onları birbirinden bağımsız iptal edebilirsin. BlackShard her anahtarın yalnızca SHA-256 parmak izini saklar; iptal edilen bir anahtar bir sonraki istekte geçersiz olur.

Her anahtarın ayrıca şunları olabilir:

- **Geçerlilik süresi:** 7, 30, 60 ya da 90 gün, 1 yıl ya da süresiz. Süre dolunca istekler `401 expired_api_key` alır. Bir anahtarın süresini **Düzenle** ile istediğin an uzatabilirsin; süresi dolmuş bir anahtara da aynı yolla yeni bir süre verebilirsin.
- **İstek sınırı:** dakikada en fazla istek sayısı; 1 ile 10.000 arası ya da sınırsız. Sınır aşılınca istekler `Retry-After` başlığıyla birlikte `429 rate_limit_exceeded` alır. Pencere son 60 saniye üzerinde kayar ve her anahtarın kendi penceresi vardır. API'de her sohbet cevabı sayılır, `/v1/models` sayılmaz. MCP'de yalnızca `tools/call`, `prompts/get` ve `resources/read` sayılır; bağlanma, listeleme ve ping asla sayılmaz.
- **Kime ait:** Kişiler'den bu anahtarı kullanan kişi; **Düzenle** ile seçilir ya da kimseye bağlanmaz. Uygulama `user` alanında ya da `speaker_set` ile hangi adı verirse versin, ikiz anahtarı kullananı bu kişi sayar; bir ad anahtarı asla birine bağlamaz. Seçilene kadar anahtar kimseye ait değildir.

## Uç noktalar

### `GET /v1/models`

Sunucunun sunduğu tek modeli döndürür.

```json
{ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] }
```

### `POST /v1/chat/completions`

Bir OpenAI Chat Completions isteğini alır ve dijital ikizin olarak cevap verir.

```bash
curl http://127.0.0.1:7731/v1/chat/completions \
  -H "Authorization: Bearer ANAHTARIN" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "blackshard",
    "messages": [
      {"role": "user", "content": "Bana çocukluğunu anlat."}
    ]
  }'
```

#### Mesajlar

- `user` ve `assistant` mesajları konuşmayı oluşturur. Son mesaj kullanıcıdan gelmelidir.
- İçerik bir metin ya da parçalardan oluşan bir dizi olabilir. Metin parçaları birleştirilir. Görsel parçaları base64 veri adresi (`data:image/png;base64,…`) ya da uygulamanın kendisinin indirdiği `http://` ve `https://` bağlantıları olabilir; JPEG, PNG, WebP ya da GIF biçiminde, mesaj başına en fazla 10 tane. Ses parçaları (`{"type": "input_audio", "input_audio": {"data": "<base64>", "format": "mp3"}}`) wav, mp3, m4a, aac, flac, ogg, opus ya da webm biçiminde olabilir ve klon cevap vermeden önce dinlenir: ne söylendiğini, hangi konuşmacının ne zaman söylediğini ve kimsenin konuşmadığı yerleri öğrenir. Bir mesaj yalnızca bir kayıttan da oluşabilir. Dosya parçaları (`{"type": "file", "file": {"filename": "kira.pdf", "file_data": "data:application/pdf;base64,…"}}`; base64, veri adresiyle ya da onsuz) her dosyayı taşır ve sohbet eki gibi işlenir: belgenin metni mesaja girer, görsel gösterilir, ses kaydı ya da video dinlenir, diğerleri adıyla saklanır; `file_id` desteklenmez. Bir mesajda dosya ve ses kaydı birlikte en fazla 10 tane olabilir. Bu yolla gönderilen görseller, kayıtlar ve dosyalar, anahtarın ya da `user` alanının adlandırdığı kişiye bağlı olarak klonun arşivinde ve ajan hafızasında saklanır.
- `system`, `developer` ve `tool` mesajları yok sayılır. İkiz her zaman kendi sistem promptunu ve kişiliğini kullanır.
- Her istek bağımsızdır. API üzerinden yapılan konuşmalar uygulamanın sohbet geçmişine kaydedilmez.

#### Parametreler

| Parametre | Davranış |
|---|---|
| `model` | Herhangi bir metin; `blackshard` önerilir. |
| `stream` | `true` olduğunda cevap server-sent events olarak akar. |
| `stream_options.include_usage` | Sona belirteç kullanımını içeren bir parça ekler. |
| `tool_choice` | `"none"` o istekte web, belge ve MCP araçlarını kapatır; hafıza açık kalır. `"auto"`, `"required"` ve nesneler uygulamada açık olan araçları kullanır. |
| `reasoning_effort` | `minimal`, `low`, `medium`, `high`, `xhigh` ya da `max`. Yalnızca model destekliyorsa uygulanır. |
| `max_completion_tokens`, `max_tokens` | Her model cevabının uzunluğunu, uygulamanın 8.192 belirteçlik sınırına kadar kısıtlar. |
| `temperature` (0–2), `top_p` (0–1), `presence_penalty` ve `frequency_penalty` (−2–2), `seed`, `stop` (en fazla 4), `logit_bias` | Modele iletilir. Model bunlardan birini reddederse istek bunlar olmadan bir kez daha denenir. |
| `user` | Konuşan kişinin adı. İkizin istekte tuttuğu kayıtlar ona ait olur; yalnızca ona ait ya da belirli birine ait olmayan kayıtlar görünür. Ad anahtara bağlıdır: ikiz onu "ad · anahtar adı #kimlik" olarak görür; aynı adın başka bir anahtarla gönderilmesi ya da kişinin uygulamada kullandığı ad başka bir kişi sayılır ve kayıtları kapalı kalır. Verilmezse anahtarla birlikte saklanan ad kullanılır (aşağıdaki `speaker_set`); ikisi de yoksa istek anonimdir. |
| `tools`, `parallel_tool_calls`, `metadata`, `store` | Yok sayılır. İkiz kendi araçlarını BlackShard'ın içinde çalıştırır. |
| 1'den farklı `n`, `logprobs`, `top_logprobs`, metin dışı `response_format` | `400 unsupported_parameter` hatasıyla reddedilir. |

**Sohbet ayarları → Araçlar** bölümünde açtığın ya da kapattığın araçlar API istekleri için de geçerlidir. Bir istek araçları kapatabilir, ama uygulamada kapalı olan bir aracı asla açamaz.

#### Cevap

```json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "created": 1764900000,
  "model": "blackshard",
  "choices": [{ "index": 0, "message": { "role": "assistant", "content": "…" }, "logprobs": null, "finish_reason": "stop" }],
  "usage": { "prompt_tokens": 2310, "completion_tokens": 182, "total_tokens": 2492 }
}
```

Kullanım, ikizin cevabını araştırırken yaptığı bütün model çağrılarının toplamıdır.

İkiz, `ask_user` dışında uygulama sohbetindeki araçların aynısıyla cevap verir. Her anahtarın uygulamada "<anahtar adı> · bağlantı" adlı kalıcı bir çalışma konuşması vardır: API'den başlatılan kabuk komutları, dosya değişiklikleri, görevler, tetikleyiciler, izlemeler ve yardımcılar orada yaşar ve **Sohbet ayarları → Araçlar**'daki izin moduyla çalışır. Onay gereken bir şey olursa istek o konuşmada bekler ve kişiye bildirim gider.

Görsel üretimi açıksa (Sohbet ayarları → Üretim) ve ikiz cevap verirken bir şey çizerse, her çizim `content`'in sonuna bir Markdown görseli olarak eklenir:

```markdown
![Çizimin başlığı](http://127.0.0.1:7731/v1/files/<id>.png?sig=<imza>)
```

Bağlantı bu sunucudaki [`GET /v1/files/{id}.png`](#get-v1filesidpng) uç noktasını, isteğin gönderildiği adresle gösterir: `Host` başlığı ya da BlackShard'ın önündeki bir vekil sunucu koyuyorsa `X-Forwarded-Host` ve `X-Forwarded-Proto`. İkiz bu bağlantıları kendisi yazmaz; sunucu cevaptan sonra ekler, bu yüzden her zaman gerçek dosyaları gösterirler.

Müzik üretimi açıksa ve ikiz cevap verirken beste yaparsa, her şarkı için MP3 bağlantısını içeren bir satır eklenir:

```markdown
**Şarkının adı**: [MP3](http://127.0.0.1:7731/v1/files/<id>.mp3?sig=<imza>)
```

İkizin cevap verirken yazdığı ya da değiştirdiği her parça (bir mektup, bir program, bir sunum, bir tablo…) için, dışa aktarılabildiği her biçimde bir indirme bağlantısı içeren bir satır eklenir:

```markdown
**Ürün fiyatları**: [XLSX](http://127.0.0.1:7731/v1/files/<id>.xlsx?sig=<imza>) · [CSV](http://127.0.0.1:7731/v1/files/<id>.csv?sig=<imza>)
```

### `GET /v1/files/{id}.png`

İkizin yaptığı bir çizimi `image/png` olarak döndürür. İki şekilde açılır:

- **Bağlantıdaki `sig` ile.** İmza, çizimin kimliğinin kullanıcı verisinde saklanan bir gizli anahtarla alınmış HMAC-SHA256'sıdır; böylece bağlantı tarayıcıda ya da bir Markdown görüntüleyicide anahtarsız açılır ve yalnızca o çizim için geçerlidir. Yanlış imza `404` döner.
- **Bir anahtarla** (`Authorization: Bearer …`), `sig` olmadan. Çizim anahtarın kişisine görünür olmalıdır: onun için çizilmiş ya da kimseye bağlı olmayan bir çizim. Değilse cevap `404`'tür. İkisi de yoksa istek `401` ile reddedilir.

Bağlantıya sahip olan herkes, sunucu açıkken o çizimi açabilir; bu yüzden bağlantıyı yalnızca resmi paylaşacağın yerlerde paylaş.

### `GET /v1/files/{id}.mp3`

İkizin bestelediği bir şarkıyı `audio/mpeg` olarak döndürür. Bir çizimle aynı iki şekilde açılır: bağlantıdaki `sig` ile (yalnızca o şarkı için imzalıdır; bir çizimin imzası şarkı açmaz) ya da kişisi onu duyabilen bir anahtarla. Bağlantıya sahip olan herkes, sunucu açıkken o şarkıyı çalabilir.

### `GET /v1/files/{id}.{biçim}`

İkizin yazdığı bir parçayı `biçim`e aktarılmış olarak döndürür: yazılar için `md`, programlar için dilin kendi uzantısı (yoksa `txt`), sayfalar ve çizimler için `html` ya da `svg`, sunumlar için `pptx` ya da `md`, tablolar için `xlsx` ya da `csv` (bir tablonun CSV'si hesaplanmış değerleri taşır; XLSX formülleri korur). Cevap, parçanın başlığıyla adlandırılmış bir indirmedir (`Content-Disposition: attachment`). Bir çizimle aynı iki şekilde açılır: bağlantıdaki, o parçanın her biçimi için geçerli `sig` ile ya da parçayı görebilen kişinin anahtarıyla. Parçanın aktarılamadığı bir biçim `404` döner.

#### Akış

`"stream": true` ile cevap `text/event-stream` olarak gelir:

1. `{"role": "assistant", "content": ""}` içeren ilk parça.
2. `{"content": "…"}` içeren metin parçaları.
3. Boş bir delta ve `"finish_reason": "stop"` içeren parça.
4. `include_usage` varsa, boş `choices` ve `usage` içeren parça.
5. `data: [DONE]`.

İkiz cevap vermeden önce hafızasında arar; bu yüzden ilk metnin gelmesi birkaç saniye sürebilir. Bu sırada her 10 saniyede bir yorum satırı (`: keep-alive`) gönderilir; OpenAI istemcileri bunları yok sayar. İstemci bağlantıyı koparırsa BlackShard modeli durdurur.

### Cevap nasıl üretilir

İkiz uygulamadakiyle aynı şekilde çalışır: hafızasında arar, gerekirse fotoğraflara bakar, belgeleri okur ya da diğer araçları kullanır, ardından cevap verir. Yalnızca son cevap döndürülür; modelin araç çağrıları arasında yazdığı notlar istemciye gönderilmez. İkiz bir mesajı cevapsız bırakmayı seçerse cevap, içeriği boş olan olağan bir tamamlamadır (`finish_reason` değeri `stop`). Bunu `messages` içinde içeriği boş bir asistan mesajı olarak olduğu gibi geri gönder: ikiz böylece orada sessiz kaldığını bilir. İçeriği boş olup `tool_calls` taşıyan bir asistan mesajı susma değil, senin kendi araç adımın sayılır.

### Tetikleyici web adresleri

`POST /hooks/{token}`, klonun ya da kişinin kurduğu *web adresi* türündeki bir tetikleyiciyi çalıştırır. Token, **Görevler** sayfasında gösterilen adresin gizli kısmıdır; API anahtarı gerekmez. İstek gövdesi (JSON ya da düz metin) klonun okuduğu olay olur; uzun bir gövde, uzun bir araç sonucu gibi sayfalar hâlinde gelir. Sunucu `202` ve `{"accepted": true}` ile cevap verir ve çalışmayı arka planda başlatır; bilinmeyen ya da duraklatılmış bir tetikleyici `404` döndürür. Adres, API sunucusu açık ve kişi oturum açmışken çalışır.

## MCP sunucusu

`POST /mcp`, MCP'nin [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) taşıma biçimini konuşur. Oturum başlatan istemci bir `Mcp-Session-Id` alır ve olay akışını (`GET /mcp`) açabilir; 2026-07-28 protokolündeki istemciler bunun yerine `subscriptions/listen` kullanır. İki yolda da araçlar değişince, örneğin biri uygulamada açılıp kapanınca ya da hafıza araması hazır olunca, sunucu `notifications/tools/list_changed` gönderir. Uygulama yeniden başlarsa oturum biter ve istemci yenisini başlatır; `blackshard mcp` köprüsü bunu kendiliğinden yapar. Her istek, yukarıdaki gibi bir anahtar ister.

### Neler sunar

| Tür | Ad | İçerik |
|---|---|---|
| Talimatlar | `initialize` ile gönderilir | [Moda](#modlar) göre kişinin kimliği ve hafızanın nasıl kullanılacağı. |
| Araç | `become_persona` | Tam kimlik ve kişinin ağzından konuşmanın kuralları: uygulamadaki sohbetin kullandığı sistem promptunun kimlik kartı dahil aynısı. Yalnızca okur. |
| Araç | `read_instructions` | Yalnızca *kişiyi anlatır* modunda: sunucu talimatlarının kimlik kartı dahil tamamı. Yalnızca okur. |
| Araçlar | `IndexMappingTool`, `SearchIndexTool`, `MsearchTool`, `CountTool` | Yazılı hafızada (cevaplar, anılar, yazılar, yaşantılar; engram `kesit: önce`, klonun klondan sonra yaşadıkları `kesit: sonra` olarak, yalnızca arayana ait olanlar) ve Kişiler izni açıkken kişiler dizininde (kişiler ve anekdotlar) arar. Yalnızca kişinin kendi dizinlerinde çalışır. |
| Araçlar | `search_photos`, `list_photos`, `view_photos` | Fotoğrafları gösterdikleri şeye göre bulur, çekildikleri sırayla gezer ve onlara bakar. |
| Araç | `see_own_face` | Kişinin kendi yüzüne bakar: yüzünün yapıldığı fotoğraf ve profil fotoğrafı. |
| Araç | `see_own_body` | Kişinin bütün bedenine sekiz yönden birinden bakar (`view`: `front`, `front_right`, `right`, `back_right`, `back`, `back_left`, `left`, `front_left`; varsayılan `front`): beden klonunun yapıldığı sekiz fotoğraftan biri, girdiği boy ve kiloyla birlikte. |
| Araç | `find_people` | Kişinin hayatındaki insanları ad, takma ad, yakınlık, iş yeri, telefon numarası ya da e-postayla bulur; her eşleşme onu ayırt eden bilgilerle gelir (yakınlık, iş, açıklama, önemli günler, iletişim bilgileri, kayıtlı konuşmalar, anekdotlar, fotoğraflar). |
| Araç | `read_person` | Bir kişi hakkındaki her şey: kartı, kişi hakkında anlattığı anekdotlar ve onunla kaydedilmiş konuşmalar. |
| Araçlar | `received_search`, `received_list`, `received_read` | İnsanların klondan sonra ikize gönderdiklerini ya da gösterdiklerini (belgeler, görseller, kayıtlar, arşivler ve diğer dosyalar; kayıtlarda duyulanlarla birlikte), hafızası klondan sonraki hayatına taşınmadan önce tuttuğu notları ve Obsidian Collective'de tanıdığı kişileri (`contact` türü, engram ID'leriyle) okur. Yalnızca bu anahtarın kişisine ya da belirli birine ait olmayanlar döner. |
| Araçlar | `life_save`, `life_update`, `life_forget`, `person_update` | Klonun klondan sonra yaşadıklarını (anılar, notlar, anekdotlar) ve insanlarda değişenleri tutar, yeniden yazar ve unutur. Yaşantılar, engram ve kişinin düzenlediği kayıtlar değiştirilemez. |
| Araç | `speaker_set` | Bu anahtarı kimin kullandığını kaydeder; ikizin bu anahtar üzerinden o kişiyle yaşadıkları görünür olur, bundan sonra tuttukları ona ait olur. Ad anahtara bağlıdır; uygulamada ya da başka bir anahtarla aynı adı taşıyan biriyle konuşulanları asla açmaz. Kişiler izni açıkken sonuç, kişinin hayatında bu ada sahip insanları da listeler. Ad anahtarla birlikte saklanır, Sohbet ayarları → API ve MCP bölümünde anahtarın kartında görünür ve oradan kaldırılabilir; anahtar iptal edilince unutulur. Aynı ad, o anahtarla gelen ve `user` alanı olmayan API isteklerinde de geçerlidir. Anahtarı asla bir kişiye bağlamaz, `person_id` burada yok sayılır; kişi **Kime ait** alanında seçilir. |
| Araçlar | `doc_outline`, `doc_search`, `doc_read`, `image_search`, `image_list`, `image_view` | İnsanların konuşmalarda ikize gösterdiği belgeleri ve görselleri okur. |
| Araç | `file_send` | İkize, sohbetine ek ekler gibi bir dosya verir: bu bilgisayardaki bir dosya için `path` (yalnızca bağlantı bir vekil sunucu ya da Docker kapsayıcısı üzerinden değil, doğrudan bu bilgisayardan geliyorsa) ya da `name` ile birlikte `data` (base64), isteğe bağlı `mime`. Dosya sohbet ekiyle aynı adımlardan geçer: arşivde ve ajan hafızasında anahtarın kişisine bağlı olarak saklanır, belgenin metni çıkarılır, ses kaydı ya da video dinlenir, paketin içindeki dosya adları okunur. Sonuç dosyada ne olduğudur: belgenin metni (ya da başı ve gerisini okumak için kimlikler), görselin kendisi, söylenenler ya da içindeki dosyalar. |
| Araç | `draw` | Yalnızca görsel üretimi açıkken: ikiz elle bir resim çizer (İngilizce `prompt`, `title`, `orientation`: `landscape` 1280×720, `portrait` 720×1280 ya da `square` 1024×1024, isteğe bağlı `depicts`). Sonuç, kimliğiyle birlikte görsel olarak çizimin kendisidir; çizim arşivde de saklanır. |
| Araçlar | `drawing_list`, `drawing_search`, `drawing_view` | İkizin yaptığı bütün çizimleri en yeniden eskiye listeler, birini gösterdiği şeye göre bulur ve tarifiyle birlikte ona yeniden bakar. |
| Araç | `compose` | Yalnızca müzik üretimi açıkken: ikiz bir şarkı besteler ve kaydeder (`title`, İngilizce `style`, bölüm etiketli `lyrics` ya da `instrumental`, `own_voice`, isteğe bağlı `language`, `duration`, `bpm`, `key`, `time_signature` ve `about`). Kendisi söylüyorsa ve bir ses klonu kaydedilmişse, o kayıt şarkıcının tınısını verir. Sonuç şarkının kimliği, uzunluğu, temposu, tonu ve ölçüsüdür; şarkı `blackshard://song/<id>` kaynağıdır ve arşivde saklanır. |
| Araçlar | `song_list`, `song_search`, `song_open` | İkizin bestelediği bütün şarkıları en yeniden eskiye listeler, birini adına, konusuna, sözlerine ya da tarzına göre bulur; sözlerini ve nasıl yapıldığını okur. |
| Araçlar | `describe_video`, `describe_audio`, `search_video`, `search_audio` | Yalnızca görüntü ve ses algısı açıkken: bir videonun saniye saniye ne gösterdiğini ya da bir kaydın pencere pencere nasıl duyulduğunu betimler ve İngilizce bir betimlemeye uyan anları bulur; `path` ile (medya dizininden ya da `memory_search`'ten bir yol; diğer dosyalar yalnızca uygulamadaki bir sohbette). Her biri `offset` ve `next_offset` ile sayfalanır. |
| Araçlar | `dna_overview`, `dna_traits`, `dna_health_risks`, `dna_clinvar`, `dna_drug_response`, `dna_lookup` | Yalnızca bir DNA dosyası incelendikten sonra: köken ve soy hatları; kategori, bant ve güce göre poligenik skorlar ve işaretler; hastalık skorları ve büyük etkili varyantlar; gene göre ClinVar bulguları ve taşıyıcılık; ilaca, gene ve düzeye göre ilaç genleri, tek varyantlı ilaç işaretleri, kılavuz önerileri ve PharmGKB notları; bir rsID ya da GRCh37 konumundaki genotip. Her biri en iyi incelenmiş dosyayı okur ve her liste `next_offset` ile sayfalanır. `blackshard://profile` kaynağı kullanılabilir olup olmadıklarını söyler (`dna`). |
| Araçlar | `artifact_create`, `artifact_view`, `artifact_str_replace`, `artifact_insert`, `artifact_list` | İkizin insanlar için yazdığı mektup, liste ya da kod gibi parçaları yazar, okur ve düzenler. Her değişiklik bir sürümdür; uygulamanın yapıt kütüphanesinde görünürler. Bkz. [Yapıtlar](ai-pipeline.md#yapıtlar). |
| Araçlar | `engram_search`, `engram_inspect`, `engram_card`, `engram_contact`, `engram_save`, `engram_list`, `engram_delete`, `engram_block`, `engram_offer_accept`, `engram_offer_decline` | Yalnızca Cloud Sync başlatılmış ve bakiye varken: Obsidian Collective'de kişi bulur, Specter'larının açıklamalarını ve kartlarını bölüm bölüm okur, bir Specter'a yazar, bir Specter'ın cevapta verdiği teklifi kabul eder ya da reddeder, kayıtlı ve engellenen kişileri yönetir. Sormadan ödeme sınırını aşan ücretli bir mesaj ya da kabul edilen teklif, uygulamada sahibinin onayını bekler. `engram_offer_make` ve `engram_offer_deliver` istemciye hiç verilmez: teklif yalnızca gelen Specter konuşmalarında verilir ve teslim edilir (bkz. [Obsidian Collective](collective.md#teklifler)). Arama ve inceleme prestiji gösterir, `[prestige]` kişileri süzer ve sıralar; istemcinin `engram_contact` ile gönderdiği mesajın cevabını klon ayrı bir adımda puanlar, bu yüzden istemciye puan aracı verilmez. Bkz. [Obsidian Collective](collective.md#puanlama). |
| Prompt | `persona` | "… ile konuş": prompt destekleyen istemciler için tam kimlik, bir mesaj olarak. |
| Kaynaklar | `blackshard://persona`, `blackshard://profile` | Markdown olarak tam kimlik ve JSON olarak temel bilgiler. |
| Kaynaklar | `blackshard://archive/<id>`, `blackshard://artifact/<id>`, `blackshard://drawing/<id>`, `blackshard://song/<id>` | Anahtarın kişisinin görebildiği arşivdeki her dosya özgün hâliyle (metin ya da base64), ikizin yazdığı her parça kendi biçiminde metin olarak, yaptığı her çizim PNG (base64) olarak ve bestelediği her şarkı MP3 (base64) olarak. |

Bunların ötesinde bir MCP bağlantısı, `ask_user` ve `stay_silent` dışında uygulama sohbetinin bütün araçlarını alır: kabuk ve dosyalar (`shell_run`, `file_view`, `file_create`, `file_str_replace`, `file_insert`, `file_move`, `file_delete`, `file_open`), ekran (`computer`), görevler, tetikleyiciler ve izlemeler (`watch` türünde `trigger_create`, `trigger_history`), yardımcılar (`agent_run`, `agent_wait`, `agent_stop`, `agent_list`, `agent_status`, `agent_message`), `listen_audio`, `artifact_export`, `reach_out`, `reach_out_list`, `proactive_update`, web araması ve kişinin kendi MCP sunucuları. Bunlar uygulamada anahtarın kendi konuşmasında, **Sohbet ayarları → Araçlar**'daki izin moduyla çalışır; onay gereken her şey o konuşmada kişiyi bekler ve kişiye her zaman bildirim gider. MCP üzerinden başlatılan yardımcılar bir sohbete rapor vermez: raporlarını `agent_wait` ya da `agent_status` ile al. Engram yalnızca okunur; diğer araçlar yalnızca kendi kayıtlarına yazar. Ajan hafızası, fotoğraf (`search_photos`, `list_photos`, `view_photos`, `see_own_face`, `see_own_body`), kişiler (`find_people`, `read_person`), belge ve yapıt araçları **Sohbet ayarları → Araçlar** bölümüne uyar; orada kapatılan bir araç ne listelenir ne de çağrılabilir. Kişiler kapalıyken kişiler dizini ile kişi ve anekdot fotoğrafları da kapanır. Diğer kullanıcıların dizinlerini listeleyebilecek hafıza araçları sunulmaz.

Liste ya da arama sonucu döndüren her araç `offset` alır ve `next_offset` ile cevap verir: ikiz bir sonraki sayfayı almak için onu geri verir, `next_offset` boşalana kadar. Bir sayfanın bitmesi yüzünden hiçbir şey ikizin erişiminin dışında kalmaz.

### Modlar

- **Kişinin kendisi olur.** Talimatlar, uygulamadaki sohbet promptunun tamamı ve kısa bir giriştir: bağlanan yapay zekâ konuşmanın başından itibaren birinci tekil şahısla, kişinin sesiyle ve hatırlayarak konuşur.
- **Kişiyi anlatır.** Bağlanan yapay zekâ kendisi kalır; kişiyle ilgili soruları üçüncü şahıs olarak cevaplar, onun hakkında yazar, anılarını ve fotoğraflarını bulur. Talimatlar sohbet promptuyla aynı araştırma kurallarını taşır. Kişinin kendisine yalnızca kullanıcı istediğinde, `become_persona` aracını çağırarak dönüşür.

Sunucu talimatlarını modeline göstermeyen istemciler de her şeyi `become_persona` aracıyla alır; aracın açıklaması, kişinin ağzından konuşmadan önce onu çağırmasını ister.

Bazı istemciler uzun sunucu talimatlarını kısaltır; örneğin Claude Code yalnızca ilk 2.000 karakter kadarını tutar. Bu yüzden talimatların ilk satırları, onların tamamını döndüren aracın adını verir (`become_persona` ya da `read_instructions`); bir test bu cümlenin iki dilde de ilk 2.000 karakterin içinde kaldığını denetler. Kimlik kartıyla birlikte tam metin on binlerce token tutar. İki araç da `_meta["anthropic/maxResultSizeChars"]` ile Claude Code'dan yer ister; bir istemci sonucu yine de kısaltırsa sınırını yükselt, Claude Code için `MAX_MCP_OUTPUT_TOKENS` ortam değişkeniyle (örneğin `MAX_MCP_OUTPUT_TOKENS=60000`).

### İstemcileri bağlamak

Sekme her örneği senin adresinle ve kişinin adıyla doldurulmuş olarak gösterir.

- **Claude Code:** `claude mcp add --transport http <ad> http://127.0.0.1:7731/mcp --header "Authorization: Bearer ANAHTARIN"`
- **Grok Build:** `grok mcp add --transport http <ad> http://127.0.0.1:7731/mcp --header "Authorization: Bearer ANAHTARIN"`
- **Cursor** (`~/.cursor/mcp.json`) ve **VS Code** (`.vscode/mcp.json`): `url` ve bir `Authorization` başlığı içeren bir HTTP sunucusu.
- MCP sunucularını yerel komut olarak başlatan **Claude Desktop ve Codex**: köprü görevini BlackShard uygulamasının kendisi görür. Komut, `mcp` argümanıyla BlackShard'ın çalıştırılabilir dosyasıdır; iki ortam değişkeni alır:

| Değişken | Değer |
|---|---|
| `BLACKSHARD_API_KEY` | Sekmede oluşturulmuş bir anahtar. |
| `BLACKSHARD_MCP_URL` | İsteğe bağlı; varsayılanı `http://127.0.0.1:7731/mcp`. |

Köprü JSON-RPC mesajlarını standart girdiden okur ve cevapları standart çıktıya yazar. BlackShard açık ve oturum açık olmalıdır. Değilse ya da anahtar yanlışsa her istek açık bir JSON-RPC hatası alır.

## Hatalar

Hatalar OpenAI biçimindedir:

```json
{ "error": { "message": "…", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }
```

| Durum | `code` | Anlamı |
|---|---|---|
| 400 | `invalid_json`, `missing_messages`, `last_message_not_user`, `empty_message`, `too_many_images`, `invalid_message`, `invalid_role`, `invalid_model` | İstek gövdesi hatalı. |
| 400 | `invalid_parameter` | Bir parametrenin değeri geçersiz. |
| 400 | `unsupported_parameter` | Parametre desteklenmiyor (yukarıya bak). |
| 400 | `unsupported_image_url`, `invalid_image_url`, `unsupported_image_type`, `image_url_unreachable` | Bir görsel kullanılamadı. |
| 400 | `unsupported_audio_format`, `invalid_input_audio` | Bir ses parçası kullanılamadı. Dinlenemeyen bir kayıt hata sayılmaz: ikize bu söylenir ve o cevap verir. |
| 400 | `unsupported_file_id`, `invalid_file`, `too_many_files` | Bir dosya parçası kullanılamadı ya da saklanamadı. Çözülemeyen bir görsel reddedilmez, düz bir dosya olarak saklanır. |
| 401 | `invalid_api_key` | Anahtar eksik, yanlış ya da iptal edilmiş. |
| 401 | `expired_api_key` | Anahtarın geçerlilik süresi dolmuş. |
| 403 | | Tarayıcıdan gelen bir istek bu bilgisayar dışındaki bir siteden geldi (MCP). |
| 429 | `rate_limit_exceeded` | Anahtarın istek sınırına ulaşıldı; `Retry-After` kaç saniye bekleneceğini söyler. |
| 404 | `not_found` | Bilinmeyen uç nokta. |
| 404 | `file_not_found` | Çizim, şarkı ya da parça yok, imza tutmuyor ya da anahtarın kişisi onu göremiyor. |
| 409 | `subscription_provider` | Sohbet modeli bir abonelik; bir API ya da yerel model seç. |
| 502 | `model_error` | Model başarısız oldu ya da hata döndürdü. Akışta hata, `[DONE]` öncesindeki son olay olarak gönderilir. |
| 503 | `unavailable` | Profil kilitleniyor, hafıza dizini hazır değil ya da model bağlantısı hazır değil. |

Mesajlar uygulamanın o anki dilinde yazılır.

## Sınırlar

- Aynı anda en fazla 4 istek çalışır; diğerleri sırasını bekler.
- İstek gövdesi en fazla 64 MB olabilir.

## Güvenlik

- Sunucu varsayılan olarak yalnızca `127.0.0.1` adresinde dinler; yani ona yalnızca bu bilgisayardaki programlar ulaşabilir.
- Anahtarlar 192 bitlik rastgele değerlerdir. Kullanıcının veritabanında yalnızca SHA-256 parmak izleri saklanır ve sabit sürede karşılaştırılır. Anahtarların süresi dolabilir ve bir istek sınırı olabilir.
- MCP sunucusu başka sitelerden gelen tarayıcı isteklerini reddeder ve yerel ağ erişimi kapalıyken yalnızca yerel ana makine adlarını kabul eder.
- Her sunucu yalnızca kendi profilinin ikizini sunar ve o profil kilitlendiğinde ya da BlackShard'dan çıkıldığında durur.
- İstekler BlackShard'ın ayarlarını ve engramı değiştiremez. İkiz bir istek sırasında, **Sohbet ayarları → Araçlar** bölümünde açık olan araçlarla uygulamadaki sohbette yapabildiği her şeyi yapabilir: kendi anılarını kaydeder, yeniden yazar ve unutur, yapıt yazar ve düzenler, kendi MCP sunucularını kullanır; bilgisayar araçları açıkken bu bilgisayarda komut çalıştırır, dosya değiştirir, görev ve tetikleyici kurar. Bu işler anahtarın bağlantı sohbetinde, orada seçili izin moduyla yapılır; **Tam erişim** modunda bir anahtarın istekleri sormadan komut çalıştırır ve dosya değiştirir. Bunu önlemek için `tool_choice: "none"` gönder ya da aracı uygulamada kapat; izin modunu anahtar verdiğin herkesi düşünerek seç.
- Yerel ağ erişimi açıkken ağdaki, anahtarı olan herkes ikizinle konuşabilir. Bunu yalnızca güvendiğin ağlarda aç ve artık kullanmadığın anahtarları iptal et.

## Koddan kullanmak

### Python

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:7731/v1",
    api_key="ANAHTARIN",
)
reply = client.chat.completions.create(
    model="blackshard",
    messages=[
        {"role": "user", "content": "Bana çocukluğunu anlat."},
    ],
)
print(reply.choices[0].message.content)
```

### JavaScript

```js
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "http://127.0.0.1:7731/v1",
  apiKey: "ANAHTARIN",
});
const stream = await client.chat.completions.create({
  model: "blackshard",
  stream: true,
  messages: [{ role: "user", content: "Bana çocukluğunu anlat." }],
});
for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
}
```

### Open WebUI

1. **Yönetici ayarları → Bağlantılar → OpenAI API** bölümünde yeni bir bağlantı ekle.
2. Sekmedeki temel adresi ve anahtarını gir.
3. Model seçicide **blackshard**'ı seç.

Open WebUI Docker içinde çalışıyorsa, macOS ve Windows'ta temel adres olarak `http://host.docker.internal:7731/v1` kullan. Linux'ta yerel ağ erişimini aç ve sekmede gösterilen ağ adresini kullan.

## İlgili belgeler

- [Güvenlik](security.md)
- [Yapay zekâ hattı](ai-pipeline.md)
- [IPC API](ipc-api.md): arayüzün sunucuyu yönetmek için kullandığı komutlar (`serve_status`, `serve_configure`, `serve_key_create`, `serve_key_update`, `serve_key_set_person`, `serve_key_revoke`)
