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

OpenAI uyumlu API, **Sohbet ayarları → Model** bölümünde seçili motorla cevap verir; hangisi seçiliyse: kişinin kendi aboneliğiyle Claude Code, Codex ya da Grok Build, bir API anahtarı ya da yerel bir model. Abonelikle kullanıyorsan sağlayıcının koşullarına uymak senin sorumluluğundadır. Uygulamadaki sohbetle aynı motordur; aynı kişilik, hafıza, araçlar ve [araç kancalarıyla](#araç-kancası) çalışır. Klonla kendi sohbetlerinde konuşmak (`POST /v1/conversations`, `POST /v1/conversations/{id}/messages` ve MCP aracı `chat_send`) da bu motoru kullanır. Diğer MCP araçları BlackShard'ın hiçbir motorunu kullanmaz: orada cevapları bağlanan aracın kendi modeli yazar. Her motorun hangi istek seçeneklerini uyguladığı [Parametreler](#parametreler) bölümündedir.

### Ayarlar

| Ayar | Varsayılan | Açıklama |
|---|---|---|
| Bağlantı noktası | `7731` | 1024 ile 65535 arasında herhangi bir bağlantı noktası. Ayarlarını hiç kaydetmemiş bir profile, açık başka hiçbir profilin kullanmadığı ilk bağlantı noktası önerilir (7731, 7732 ve sonrası). |
| Yerel ağdan erişime izin ver | Kapalı | Açıkken sunucu, sekmede gösterilen ağ adresinden de dinler. Her istek yine bir anahtar ister. Yalnızca güvendiğin ağlarda kullan. |
| OpenAI uyumlu API | Açık | `/v1/models`, `/v1/chat/completions`, `/v1/audio/transcriptions`, `/v1/audio/speech`, `/v1/audio/voice`, `/v1/files/{id}.png`, `/v1/files/{id}.{biçim}` ve `/v1/files/tool-{id}.{uzantı}` uç noktalarını sunar. |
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
- **İstek sınırı:** dakikada en fazla istek sayısı; 1 ile 10.000 arası ya da sınırsız. Sınır aşılınca istekler `Retry-After` başlığıyla birlikte `429 rate_limit_exceeded` alır. Pencere son 60 saniye üzerinde kayar ve her anahtarın kendi penceresi vardır. API'de her sohbet cevabı, her yazıya dökme ve her sesli okuma sayılır, `/v1/models` ve `/v1/audio/voice` sayılmaz. MCP'de yalnızca `tools/call`, `prompts/get` ve `resources/read` sayılır; bağlanma, listeleme ve ping asla sayılmaz.
- **Kime ait:** Kişiler'den bu anahtarı kullanan kişi; **Düzenle** ile seçilir ya da kimseye bağlanmaz. Uygulama `user` alanında ya da `speaker_set` ile hangi adı verirse versin, ikiz anahtarı kullananı bu kişi sayar; bir ad anahtarı asla birine bağlamaz. Seçilene kadar anahtar kimseye ait değildir.

## Uç noktalar

### `GET /v1/models`

Sunucunun sunduğu tek modeli döndürür.

```json
{ "object": "list", "data": [{ "id": "blackshard", "object": "model", "created": 1764900000, "owned_by": "blackshard" }] }
```

Motor API iken Model sekmesinde bir API modeli seçilmemişse listede ayrıca `"blocker": "no_api_model"` bulunur: sohbet istekleri model seçilene kadar reddedilir.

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

- `user` ve `assistant` mesajları konuşmayı oluşturur. Son mesaj kullanıcıdan gelmeli ya da asistanın `tool_calls` çağrılarını cevaplayan `tool` sonuçları olmalıdır (bkz. [Fonksiyonlar](#fonksiyonlar)).
- İçerik bir metin ya da parçalardan oluşan bir dizi olabilir. Metin parçaları birleştirilir. Görsel parçaları base64 veri adresi (`data:image/png;base64,…`) ya da uygulamanın kendisinin indirdiği `http://` ve `https://` bağlantıları olabilir; JPEG, PNG, WebP ya da GIF biçiminde, mesaj başına en fazla 10 tane. Ses parçaları (`{"type": "input_audio", "input_audio": {"data": "<base64>", "format": "mp3"}}`) wav, mp3, m4a, aac, flac, ogg, opus ya da webm biçiminde olabilir ve klon cevap vermeden önce dinlenir: ne söylendiğini, hangi konuşmacının ne zaman söylediğini ve kimsenin konuşmadığı yerleri öğrenir. Bir mesaj yalnızca bir kayıttan da oluşabilir. Dosya parçaları (`{"type": "file", "file": {"filename": "kira.pdf", "file_data": "data:application/pdf;base64,…"}}`; base64, veri adresiyle ya da onsuz) her dosyayı taşır ve sohbet eki gibi işlenir: belgenin metni mesaja girer, görsel gösterilir, ses kaydı ya da video dinlenir, diğerleri adıyla saklanır; `file_id` desteklenmez. Bir mesajda dosya ve ses kaydı birlikte en fazla 10 tane olabilir. Bu yolla gönderilen görseller, kayıtlar ve dosyalar, anahtarın ya da `user` alanının adlandırdığı kişiye bağlı olarak klonun arşivinde ve ajan hafızasında saklanır.
- `system` ve `developer` mesajları yok sayılır. İkiz her zaman kendi sistem promptunu ve kişiliğini kullanır.
- Bir asistan mesajının `tool_calls` alanı ve onları cevaplayan `tool` mesajları (ya da eski `function_call` ve `function` mesajları), yaptığı çağrılar ve aldığı sonuçlar olarak ikizin okuduğu konuşmada kalır.
- Her istek bağımsızdır. API üzerinden yapılan konuşmalar, anahtarın kendi **Sohbetleri sakla** anahtarı açık değilse (Sohbet ayarları → API ve MCP → Anahtarlar, varsayılan olarak kapalı) uygulamanın sohbet geçmişine kaydedilmez; açıksa biten her alışveriş (son kullanıcı mesajı ve cevap) anahtarın çalışma konuşmasına eklenir. İsteğin `store` alanı bunu hiçbir zaman açmaz; önceden olduğu gibi yok sayılır.

#### Parametreler

| Parametre | Davranış |
|---|---|
| `model` | Herhangi bir metin; `blackshard` önerilir. |
| `stream` | `true` olduğunda cevap server-sent events olarak akar. |
| `stream_options.include_usage` | Sona belirteç kullanımını içeren bir parça ekler. |
| `tool_choice` | `"none"` o istekte web, belge ve MCP araçlarını ve isteğin kendi fonksiyonlarını kapatır; hafıza açık kalır. Varsayılan `"auto"`dur. `"required"`, `{"type": "function", "function": {"name": …}}` ve `{"type": "allowed_tools", …}` `tools` içindeki fonksiyonlara uygulanır: ikize bunlardan birini ya da adı verileni çağırması söylenir; `allowed_tools` ayrıca hangilerini göreceğini sınırlar. `tools` içinde olmayan bir ad `400 unknown_function` ile reddedilir. Fonksiyon yoksa `"required"` hiçbir şeyi değiştirmez. |
| `reasoning_effort` | `minimal`, `low`, `medium`, `high`, `xhigh` ya da `max`; uygulamada ayarlı düzeyin yerine geçer. Claude Code, Codex ve Grok Build bunu kendi düzeyleri olarak alır (Codex, modelinin sunduğu en yakın düzeyi); bir API modeli yalnızca destekliyorsa. |
| `max_completion_tokens`, `max_tokens` | API ve yerel modeller: her model cevabının uzunluğunu, uygulamanın 8.192 belirteçlik sınırına kadar kısıtlar. Claude Code, Codex ve Grok Build'de böyle bir ayar olmadığı için onlar bunu kullanmaz. |
| `temperature` (0–2), `top_p` (0–1), `presence_penalty` ve `frequency_penalty` (−2–2), `seed`, `stop` (en fazla 4), `logit_bias` | API ve yerel modeller: modele iletilir. Model bunlardan birini reddederse istek bunlar olmadan bir kez daha denenir. Claude Code, Codex ve Grok Build'de böyle ayarlar olmadığı için onlar bunları kullanmaz; istek yine cevaplanır. |
| `user` | Konuşan kişinin adı. İkizin istekte tuttuğu kayıtlar ona ait olur; yalnızca ona ait ya da belirli birine ait olmayan kayıtlar görünür. Ad anahtara bağlıdır: ikiz onu "ad · anahtar adı #kimlik" olarak görür; aynı adın başka bir anahtarla gönderilmesi ya da kişinin uygulamada kullandığı ad başka bir kişi sayılır ve kayıtları kapalı kalır. Verilmezse anahtarla birlikte saklanan ad kullanılır (aşağıdaki `speaker_set`); ikisi de yoksa istek anonimdir. `blackshard.speaker` taşıyan bir istek anahtarın adını hiç kullanmaz. |
| `tools` | Uygulamanın kendi fonksiyonları (`{"type": "function", "function": {"name", "description", "parameters"}}`, en fazla 128), her motorla. Bkz. [Fonksiyonlar](#fonksiyonlar). |
| `parallel_tool_calls` | `false` yalnızca ilk fonksiyon çağrısını geri verir. Varsayılan `true`. |
| `functions`, `function_call` | `tools` ve `tool_choice`'un eski biçimi (`"none"`, `"auto"` ya da `{"name": …}`); bunlara çevrilir, çağrılar birer birer gelir ve eski biçimde cevaplanır (bkz. [Fonksiyonlar](#fonksiyonlar)). `functions` ile `tools`'u ya da `function_call` ile `tool_choice`'u birlikte göndermek `400 invalid_parameter` ile reddedilir. |
| `response_format` | `json_object` ya da `json_schema`: ikize yalnızca JSON ile cevap vermesi söylenir; `json_schema.schema` varsa şema da verilir (OpenAI'de isteğe bağlıdır; yoksa `json_schema`, `json_object` gibi çalışır); cevabın etrafındaki kod bloğu kaldırılır ve akışta cevap tek parça gelir. Cevap şemaya göre denetlenmez. Varsayılan `text`dir. |
| `store` | Yok sayılır; bkz. [Mesajlar](#mesajlar). |
| `metadata` | İkize gösterilmez; bağlı bir [araç kancasına](#araç-kancası) isteğin işiyle birlikte olduğu gibi taşınır. |
| `blackshard` | BlackShard'ın kendi sohbet ayarları, yalnızca bu istek için; her biri uygulamanın **Sohbet ayarları**'nın izin verdiği aralıkta: `max_turns` (bir turun atabileceği 1–100 adım), `query_count` (1–10 hafıza araması), `retrieval_size` (arama başına 3–50 sonuç), `association` (`true`/`false`, ilgili anıları kendiliğinden hatırlamak) ve `association_size` (kaç tane), `context_tokens` (200.000–1.000.000; Claude Code'un uzun bir turu kendiliğinden toparladığı yer ve bir API modelinin bir turdan ne kadarını tuttuğu) ve `specter` (`GET /v1/specters`'tan kazınmış bir Specter'ın kimliği; ikiz o Specter olarak, yalnızca onun bilebilecekleriyle cevap verir; boş, ikizin tamamıdır). Gönderilmeyen alan uygulamanın ayarını korur; kayıtlı ayarlar hiç değişmez. Aralık dışı bir değer, uygulamanın kendi açıklamasıyla `400 invalid_parameter` döner. `speaker` kendi konuşmalarını tutan bir istemci içindir: ikizin bu konuşmada `speaker_set` ile öğrendiği ad ya da bu konuşmada henüz kimse adını söylemediyse `null`; bu durumda ikize, uygulamadaki bir sohbette olduğu gibi, kiminle konuştuğunu henüz bilmediği söylenir. Kişinin kendisinin verdiği `user` alanından farklı olarak ikiz bunu değiştirebilir; ikisi birlikte gönderilirse `user` geçerlidir. İstek bu durumda anahtarla saklanan adı hiç kullanmaz, varsa anahtardan kaldırır; çünkü böyle bir istemci her konuşmanın adını kendisi verir, anahtarın daha önce öğrendiği bir ad ise anahtarın listelerinde ve diğer uç noktalarında kişinin yerine geçmeye devam ederdi. Bir konuşmada öğrenilen ad başka bir konuşmaya geçmez. Böyle bir istekteki `speaker_set` çağrısı, sonucundaki adla (`talking_with`) istemcinin araç kancalarına ulaşır; istemci adı o konuşmayla birlikte tutar ve bir sonraki istekte geri gönderir. `summary_every` ve diğer uygulama ayarları `400 unsupported_parameter` döner, çünkü bir isteğin özetlenecek kendi konuşması yoktur. `specter` ile gelen bir istekte başlayan yardımcılar, uygulamanın kendi yardımcıları gibi görevleri yazıldıktan sonra ikizin tamamıyla çalışır. |
| `questions` | `true`, ikizin bu istekte seçenekle sormasına (`ask_user`) izin verir: araç sunulur ve istem ikize bundan söz eder. Soru anahtarın çalışma konuşmasında bekler, istek soru [`POST /v1/questions/{id}/answer`](#api-uç-noktaları) ile cevaplanana ya da tur durdurulana kadar bekler ve araç çağrısı diğerleri gibi bir [araç kancasına](#araç-kancası) ulaşır. Varsayılan `false`: `ask_user` yoktur ve istem, parametre hiç gönderilmemiş gibidir. Yalnızca mantıksal değer alır; başka bir şey `400 invalid_parameter` ile reddedilir. `tool_choice: "none"` ile birlikte yok sayılır. |
| 1'den farklı `n`, `logprobs`, `top_logprobs`, başka bir `response_format` türü | `400 unsupported_parameter` hatasıyla reddedilir. |

**Sohbet ayarları → Araçlar** bölümünde açtığın ya da kapattığın araçlar API istekleri için de geçerlidir. Bir istek araçları kapatabilir, ama uygulamada kapalı olan bir aracı asla açamaz.

#### Fonksiyonlar

Bir uygulamanın `tools` içinde gönderdiği fonksiyonlar, o istek için her motorla ikizin kendi araçlarına katılır: bir API ya da yerel model onları kendi araçlarının yanında görür; Claude Code, Codex ve Grok Build ise isteğin araç sunucusunda bulur. İkizin araçlarından biriyle aynı adı taşıyan bir fonksiyon, o istekte onun yerine geçer. Adlar 1 ile 52 arası harf, rakam, `_` ya da `-` olabilir (`400 invalid_function_name`); böylece bir motor kendi önekini eklediğinde de sığarlar.

İkiz bunlardan birini çağırınca BlackShard onu çalıştırmaz. Turu bitirir ve OpenAI biçiminde cevap verir: `finish_reason` `"tool_calls"` olur, `message.content` motorun çağrıdan önce yazdıklarını (ve çağrıdan önce yapılan parçaların bağlantılarını) taşır ya da `null` olur ve `message.tool_calls` çağrıları listeler; her biri bir `id`, `"type": "function"` ve `function` içinde `name` ile JSON metni olarak `arguments` taşır. Motorun ilkinden sonraki 400 ms içinde (`api_function_grace_ms`) aynı anda yaptığı çağrılar birlikte gelir; motorun çağrıdan sonra yazdığı her şey atılır. Çıktı sınırı argümanlarını yarıda kestiği ya da motor reddettiği için uygulamana hiç ulaşmayan bir çağrı geri verilmez: ikiz devam eder ve cevabı her zamanki gibi `"finish_reason": "stop"` ile gelir. Akışta motorun çağrıdan önce yazdıkları içerik olarak, ardından çağrılar tek bir `tool_calls` deltası olarak gelir, sonra `"finish_reason": "tool_calls"` içeren bir parça gelir. Eski `functions` biçimindeki bir istek tek çağrıyı `message.function_call` (akışta `delta.function_call`) ve `"finish_reason": "function_call"` ile alır ve bir `function` mesajıyla devam eder. Fonksiyonları uygulamanda çalıştır ve konuşmayı asistan mesajı ve her çağrı için bir `tool` mesajıyla (`tool_call_id` ve `content`) yeniden gönder; ikiz sonuçlardan devam eder. Geri verilen bir turun kullanımı, motorun durmadan önce bildirdiği kadardır; Claude Code, Codex ve Grok Build için sıfır olabilir.

Geri verilen bir turun işi bir [araç kancası](#araç-kancası) için `done` olarak biter; fonksiyon çağrısı BlackShard'ın bir araç çağrısı olmadığından `tool_start` ya da `tool_end` almaz.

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

İkiz, istek `questions: true` göndermedikçe `ask_user` dışında uygulama sohbetindeki araçların aynısıyla cevap verir. Her anahtarın uygulamada "<anahtar adı> · bağlantı" adlı kalıcı bir çalışma konuşması vardır: API'den başlatılan kabuk komutları, dosya değişiklikleri, görevler, tetikleyiciler, izlemeler ve yardımcılar orada yaşar ve **Sohbet ayarları → Araçlar**'daki izin moduyla çalışır. Onay gereken bir şey olursa istek o konuşmada bekler ve kişiye bildirim gider.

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

### `GET /v1/files/tool-{id}.{uzantı}`

Bir aracın bir iş sırasında ikize verdiği bir görseli (`view_photos`'tan bir fotoğraf, `see_own_face` ve `see_own_body`'den bir yüz ya da beden, `drawing_view`'dan bir çizim, `computer`'dan bir ekran görüntüsü gibi) `image/png`, `image/jpeg`, `image/webp` ya da `image/gif` olarak döndürür. Bunlar bir [`hook_tool_end`](#araç-kancası) olayındaki `images` listesinin `url` değerleridir; böylece bir kanca sunucusu aracın ne gördüğünü gösterebilir. Yalnızca bir anahtarla (`Authorization: Bearer …`) açılır: işin ait olduğu anahtarla ya da işin konuşmasını görebilen bir anahtarla; başka bir anahtar `404`, anahtarsız bir istek `401` alır ve imzalı bağlantısı yoktur. BlackShard bu görsellerin en yeni `hook_images_kept` tanesini tutar, eskilerini siler.

### `GET /v1/files/{id}.{biçim}`

İkizin yazdığı bir parçayı `biçim`e aktarılmış olarak döndürür: yazılar için `md`, programlar için dilin kendi uzantısı (yoksa `txt`), sayfalar ve çizimler için `html` ya da `svg`, sunumlar için `pptx` ya da `md`, tablolar için `xlsx` ya da `csv` (bir tablonun CSV'si hesaplanmış değerleri taşır; XLSX formülleri korur). Cevap, parçanın başlığıyla adlandırılmış bir indirmedir (`Content-Disposition: attachment`). Bir çizimle aynı iki şekilde açılır: bağlantıdaki, o parçanın her biçimi için geçerli `sig` ile ya da parçayı görebilen kişinin anahtarıyla. Parçanın aktarılamadığı bir biçim `404` döner.

#### Akış

`"stream": true` ile cevap `text/event-stream` olarak gelir:

1. `{"role": "assistant", "content": ""}` içeren ilk parça.
2. `{"content": "…"}` içeren metin parçaları.
3. Boş bir delta ve `"finish_reason": "stop"` içeren parça; ikiz isteğin [fonksiyonlarından](#fonksiyonlar) birini çağırdıysa çağrılar ve `"finish_reason": "tool_calls"`.
4. `include_usage` varsa, boş `choices` ve `usage` içeren parça.
5. `data: [DONE]`.

İkiz cevap vermeden önce hafızasında arar; bu yüzden ilk metnin gelmesi birkaç saniye sürebilir. Bu sırada her 10 saniyede bir yorum satırı (`: keep-alive`) gönderilir; OpenAI istemcileri bunları yok sayar. İstemci bağlantıyı koparırsa BlackShard modeli durdurur.

### Cevap nasıl üretilir

İkiz uygulamadakiyle aynı şekilde çalışır: hafızasında arar, gerekirse fotoğraflara bakar, belgeleri okur ya da diğer araçları kullanır, ardından cevap verir. Yalnızca son cevap döndürülür; modelin araç çağrıları arasında yazdığı notlar istemciye gönderilmez. İkiz bir mesajı cevapsız bırakmayı seçerse cevap, içeriği boş olan olağan bir tamamlamadır (`finish_reason` değeri `stop`). Bunu `messages` içinde içeriği boş bir asistan mesajı olarak olduğu gibi geri gönder: ikiz böylece orada sessiz kaldığını bilir. İçeriği boş olup `tool_calls` taşıyan bir asistan mesajı susma değil, senin kendi araç adımın sayılır.

### `POST /v1/audio/transcriptions`

Kısa bir kaydı BlackShard'ın kendi ses tanımasıyla yazıya döker: uygulamanın sohbet yazma alanındaki dikteyle aynı Whisper modeli, bu bilgisayarda ve aynı kurallarla. Mikrofondan bir mesaj taslağı doldurmak için kullan. Cevap yalnızca metindir: ikize hiçbir şey gönderilmez ve hiçbir şey saklanmaz.

```bash
curl http://127.0.0.1:7731/v1/audio/transcriptions \
  -H "Authorization: Bearer ANAHTARIN" \
  -F file=@dikte.webm \
  -F language=tr
```

Gövde, OpenAI'nin yazıya dökme API'sindeki gibi `multipart/form-data` biçimindedir:

| Parça | | Açıklama |
|---|---|---|
| `file` | Zorunlu | Kayıt: bir tarayıcının `MediaRecorder`'ının yaptığı gibi WebM/Opus, Ogg, MP4/M4A, WAV ya da MP3; ya da FLAC veya AAC. Biçim dosya adından, parçanın türünden ya da içeriğin kendisinden anlaşılır. |
| `language` | İsteğe bağlı | Konuşulan dil, ISO 639-1 koduyla (`tr`, `en`, …); `en-US` gibi bir bölge dikkate alınmaz. Verilmezse yazma alanındaki gibi profilin dili kullanılır. Whisper'ın tanımadığı bir kod `400 invalid_parameter` döndürür. |

`model`, `prompt`, `response_format` ya da `temperature` gibi diğer OpenAI alanları kabul edilir ve yok sayılır. Cevap her zaman JSON'dur:

```json
{ "text": "Yarın annemle denize gidiyorum." }
```

Metnin başındaki ve sonundaki boşluklar atılır; yinelenen satırlar ve Whisper'ın sessizlikte uydurduğu bilinen satırlar (altyazı künyeleri, "izlediğiniz için teşekkürler") çıkarılır. Sessiz ya da 300 ms'den kısa bir kayıt `{"text": ""}` döndürür.

- Bir kayıt en fazla 25 MB ve 15 dakika olabilir; bu, yazma alanının kendi süresidir. Daha büyük ya da daha uzun bir kayıt `413 audio_too_large` döndürür.
- Eksik ya da boş bir `file` parçası ya da çözülemeyen bir ses `400 invalid_audio` döndürür.
- Ses tanıma, ses tanıma modelini ister. Model BlackShard'ın **Genel** sayfasından indirilene kadar istekler, bunu söyleyen bir mesajla `503 speech_model_missing` döndürür.
- Kayıtlar, uygulamanın kendi kayıtlarıyla birlikte sırayla tek tek yazıya dökülür; bir istek sırasını bekler. Her istek anahtarın istek sınırına sayılır.

### `POST /v1/audio/speech`

Metni ikizin kendi sesiyle okur: BlackShard'ın **Ses** sayfasında yapılan ses klonuyla, aynı ses modeliyle, bu bilgisayarda ve uygulamanın sohbetinde bir cevabın altındaki **Dinle** ile aynı yoldan. Metin, bir sohbet cevabı gibi temizlenip okunur (başlıklar, liste ve alıntı işaretleri, `*` ve `` ` `` atılır). İkize hiçbir şey gönderilmez ve hiçbir şey saklanmaz.

```bash
curl http://127.0.0.1:7731/v1/audio/speech \
  -H "Authorization: Bearer ANAHTARIN" \
  -H "Content-Type: application/json" \
  -d '{"input": "Yarın annemle denize gidiyorum."}' \
  -o cevap.wav
```

Gövde, OpenAI'ın konuşma API'sindeki gibi JSON'dur. `input` zorunludur. `response_format` boş bırakılabilir ya da `wav` olabilir; başka bir biçim `400 invalid_parameter` döndürür. `model`, `voice` ya da `speed` gibi öteki OpenAI alanları kabul edilir ve yok sayılır: ses her zaman ikizin sesidir. Cevap `audio/wav` olur; uzunluğu milisaniye olarak `X-Audio-Duration-Ms` başlığındadır.

- Eksik ya da boş bir `input` `400 invalid_input` döndürür.
- Ses modeli BlackShard'ın **Ses** sayfasından kurulana kadar istekler `503 voice_model_missing`, ses klonu yoksa `409 no_voice_clone` döndürür. İkisi de bunu söyleyen bir mesajla gelir.
- Metinler, uygulamanın kendi sesli okumasıyla birlikte sırayla tek tek okunur; bir istek sırasını bekler. Her istek anahtarın istek sınırına sayılır.

### `GET /v1/audio/voice`

`POST /v1/audio/speech` şu an okuyabilir mi, onu söyler; böylece bir uygulama dinleme tuşunu yalnızca çalışırken gösterir: `{"ready": true, "code": null}` ya da `{"ready": false, "code": "voice_model_missing" | "no_voice_clone"}`. Anahtarın istek sınırına sayılmaz.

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
| Araç | `speaker_set` | Bu anahtarı kimin kullandığını kaydeder; ikizin bu anahtar üzerinden o kişiyle yaşadıkları görünür olur, bundan sonra tuttukları ona ait olur. Ad anahtara bağlıdır; uygulamada ya da başka bir anahtarla aynı adı taşıyan biriyle konuşulanları asla açmaz. Kişiler izni açıkken sonuç, kişinin hayatında bu ada sahip insanları da listeler. Ad anahtarla birlikte saklanır, Sohbet ayarları → API ve MCP bölümünde anahtarın kartında görünür ve oradan kaldırılabilir; anahtar iptal edilince unutulur. Aynı ad, o anahtarla gelen ve ne `user` ne de `blackshard.speaker` alanı olan API isteklerinde de geçerlidir; `blackshard.speaker` taşıyan bir istekte ad yalnızca o konuşmaya aittir ve anahtarın kendi adı, `blackshard` satırında yazdığı gibi, kaldırılır. Anahtarı asla bir kişiye bağlamaz, `person_id` burada yok sayılır; kişi **Kime ait** alanında seçilir. |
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
| Kaynaklar | `blackshard://persona`, `blackshard://profile`, `blackshard://profile/photo`, `blackshard://profile/photo/full` | Markdown olarak tam kimlik, JSON olarak temel bilgiler ve profil fotoğrafı ayarlıysa kare kırpımı: 256 piksel JPEG (`photo`) ve aynı kırpım kendi boyutunda, en çok 1024 piksel, hiç büyütülmeden (`photo/full`, büyük gösterimler için). Profildeki `photo` küçük fotoğrafın adresini ve `updatedAt` değerini verir; yeni bir fotoğraf ya da kırpım iki kaynağı da değiştirir. |
| Kaynaklar | `blackshard://archive/<id>`, `blackshard://artifact/<id>`, `blackshard://drawing/<id>`, `blackshard://song/<id>` | Anahtarın kişisinin görebildiği arşivdeki her dosya özgün hâliyle (metin ya da base64), ikizin yazdığı her parça kendi biçiminde metin olarak, yaptığı her çizim PNG (base64) olarak ve bestelediği her şarkı MP3 (base64) olarak. |

Bunların ötesinde bir MCP bağlantısı, `ask_user` dışında (klonun kendi soruları `question_answer` ile cevaplanır), `stay_silent` dahil uygulama sohbetinin bütün araçlarını alır: kabuk ve dosyalar (`shell_run`, `file_view`, `file_create`, `file_str_replace`, `file_insert`, `file_move`, `file_delete`, `file_open`), ekran (`computer`), görevler, tetikleyiciler ve izlemeler (`watch` türünde `trigger_create`, `trigger_history`), yardımcılar (`agent_run`, `agent_wait`, `agent_stop`, `agent_list`, `agent_status`, `agent_message`), `listen_audio`, `artifact_export`, `reach_out`, `reach_out_list`, `proactive_update`, web araması ve kişinin kendi MCP sunucuları. Bunlar uygulamada anahtarın kendi konuşmasında, **Sohbet ayarları → Araçlar**'daki izin moduyla çalışır; onay gereken her şey o konuşmada kişiyi bekler ve kişiye her zaman bildirim gider. MCP üzerinden başlatılan yardımcılar bir sohbete rapor vermez: raporlarını `agent_wait` ya da `agent_status` ile al. Engram yalnızca okunur; diğer araçlar yalnızca kendi kayıtlarına yazar. Ajan hafızası, fotoğraf (`search_photos`, `list_photos`, `view_photos`, `see_own_face`, `see_own_body`), kişiler (`find_people`, `read_person`), belge ve yapıt araçları **Sohbet ayarları → Araçlar** bölümüne uyar; orada kapatılan bir araç ne listelenir ne de çağrılabilir. Kişiler kapalıyken kişiler dizini ile kişi ve anekdot fotoğrafları da kapanır. `ListIndexTool` yalnızca kişinin kendi hafızasını listeler: `index` verilmezse profilin kendi metin, fotoğraf, medya ve (Kişiler açıkken) kişiler dizinlerini listeler; başka bir dizin ya da birine uzanabilecek bir joker adı verilirse reddedilir.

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

## Canlı etkinlik, klonla konuşmak ve durum

Aynı sunucu, BlackShard'ın içinde olanları olurken gösterir, bir istemcinin klona kendi sohbetlerinde yazmasını sağlar ve sohbetleri, onayları, soruları ve diğer durumu okur. MCP ve API tek bir iç olay akışını okur (`src-tauri/src/serve/feed.rs`); bu akış, uygulamanın kendi ekranlarına giden olayların ta kendisinden beslenir, bu yüzden üçü hiçbir zaman farklı şey anlatmaz.

### Kim neyi görür

Kimseye ait olmayan bir anahtar sahibin kendi bağlantısıdır: uygulamanın Obsidian Collective dışında listelediği her konuşmayı, yani sahibin kendi sohbetlerini görür. Collective konuşmaları hiçbir yönde anahtara görünmez: ne sahibin başkalarının Specter'larıyla başlattığı konuşmalar (*Giden* sekmesi) ne de başkalarının sahibin Specter'larıyla yaptıkları; araç kancalarının uyduğu kural da budur. Tek istisna, bir anahtarın `engram_contact` ile kendisinin açtığı konuşmadır; onu yalnızca o anahtar görür (bkz. [Bir anahtarın engram konuşmaları](#bir-anahtarın-engram-konuşmaları)). Bir kişiye ait olan (**Kime ait**) ya da bir ad taşıyan (`speaker_set`, `user`) anahtar yalnızca o kişinin konuşmalarını ve kendi başlattığı konuşmaları görür. Başkalarının Specter'larınla yaptığı konuşmalar (*Gelen* sekmesi), onların soruları ve onayları ve Collective'den gelen hiçbir şey akışta, listelerde ya da kancalarda görünmez. Hiçbir konuşmaya ait olmayan bir değişiklik (`conversation` olmadan `resource.changed`), onay ve soru değişiklikleri dahil, sahibin kendi anahtarına her zaman ulaşır; birine ait bir anahtara yalnızca hiçbir şeyi adlandırmıyorsa ya da o anahtarın görebileceği bir kaydı adlandırıyorsa ulaşır, onaylar ya da sorularla ilgiliyse hiç ulaşmaz. Bir anahtarı iptal etmek erişimini hemen bitirir: MCP oturumları ve olay akışları kapanır, açtığı bir konuşma akışı `event: error` (`invalid_api_key`) ile biter, bir konuşmanın cevabını bekleyen istek `401` alır, itmeler durur ve sonraki her istek `401` alır; turların kendisi, istemci ayrıldığında olduğu gibi, sürer; anahtarın kime ait olduğunu ya da taşıdığı adı değiştirmek açık akışlarının gösterdiklerini hemen değiştirir.

### Olay akışı

Her olay `{ "cursor", "at", "kind", "conversation", "data" }` biçimindedir. Türler:

| Aile | Türler |
|---|---|
| Sohbet turları | `chat.message`, `turn.started`, `tool.started`, `tool.finished`, `text.delta`, `turn.finished` |
| Yardımcılar | `helper.started`, `helper.step`, `helper.message` (bir yardımcının onu başlatan klona yazması), `helper.finished` (raporuyla) |
| Tetikleyiciler | `trigger.started`, `trigger.finished` (cevabı ve kullandığı araçlarla), `trigger.failed`, `trigger.skipped` |
| Önce yazma | `proactive.started`, `proactive.step`, `proactive.check`, `proactive.finished` (kime ne yazdığı ya da neden sessiz kaldığı) |
| Arka plan komutları | `shell.started`, `shell.output` (canlı çıktı), `shell.exited` |
| Uzun araçlar | `tool.progress` (`draw`, `compose`, `listen_audio`) |
| Onaylar ve sorular | `approval.waiting`, `approval.decided`, `question.asked`, `question.answered`, `question.cancelled` |
| Değişiklikler | `resource` alanıyla `resource.changed`: `chats`, `chat`, `collective` (yalnızca anahtarın kendi engram konuşmaları için), `tasks`, `triggers`, `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive` |
| Kancalar | `hook.denied` (bir araç kancası `deny` dedi) |

Akış son `feed_events` olayı (20.000) bellekte tutar; bundan eski bir imleç `gap: true` döndürür. Uzun metinler `feed_text_chars`'ta kesilir; mesajın tamamı okuma uç noktalarıyla her zaman okunabilir.

### API uç noktaları

| Uç nokta | Ne yapar |
|---|---|
| `GET /v1/events?after=&limit=&kinds=&conversation=&wait=` | Bir imleçten sonraki olayların bir sayfası (`next_cursor`, `more`, `gap`); `kinds` virgülle ayrılmış türler ya da ailelerdir; `wait`, yeni bir şey gelene kadar isteği en fazla o kadar saniye bekletir. |
| `GET /v1/events/stream?after=&kinds=&conversation=` | Aynısı, sunucu gönderimli olaylar olarak (`id:` imleçtir, bu yüzden `Last-Event-ID` kaldığı yerden sürdürür; `event:` türdür). `after` olmadan şimdiden başlar. |
| `GET /v1/conversations?tab=own\|out\|all&query=&offset=&limit=` | Anahtarın görebileceği konuşmalar, en yeniden başlayarak, sayfalı. |
| `POST /v1/conversations` | `{ "text": "…" }`: yeni bir konuşma başlat ve klona yaz (cevap aşağıdakiyle aynı). |
| `GET /v1/conversations/{id}` | Bir konuşma, `running` ve `readOnly` ile. |
| `GET /v1/conversations/{id}/messages?after_seq=&before_seq=&limit=` | Blokları (araç adımları, notlar) ve `text` ile ham mesajlar, ileri ya da geri sayfalı. |
| `POST /v1/conversations/{id}/messages` | `{ "text", "stream", "wait", "timeout" }`: bu konuşmada klona, kişinin uygulamada yazacağı gibi yaz. Uygulamada seçili motorla (Claude, Codex, Grok ya da bir API modeli), hafızasıyla, geçmişiyle, görevleri, yardımcıları ve tetikleyicileriyle cevap verir. `stream: true` turun olaylarını akıtır ve `event: done` ile biter; yoksa cevap tur bitince JSON olarak gelir (`wait: false` hemen `202` döndürür). Kişinin uygulamada yazması gibi tur isteğe değil konuşmaya aittir: akışı ya da beklemeyi bırakmak onu durdurmaz. |
| `POST /v1/conversations/{id}/stop` | Anahtarın görebildiği bir konuşmanın çalışan turunu uygulamadaki durdur düğmesi gibi durdur (çalışan bir tur varsa `{ "stopped": true }`). |
| `GET /v1/approvals` | Kişinin onayını bekleyenler. İzin vermek ya da reddetmek yalnızca kişinin elindedir: uygulamada ya da o işi kendi anahtarıyla başlatan uygulamadan `POST /v1/approvals/{id}/decide` ile. Hiçbir MCP aracı ya da parametresi karar vermez. |
| `GET /v1/questions`, `POST /v1/questions/{id}/answer` | Klonun `ask_user` soruları ve kişi adına cevaplamak: `{ "answers": [{ "choices": ["…"], "other": "…" }] }`. Her öğede `id`, `conversation` (ayrıca `sessionId`), `questions` (`question`, `header`, `label` ve `description` içeren `options`, `multiSelect`), `createdAt` ve `status` bulunur. Bir anahtar yalnızca görebildiği konuşmalardaki soruları görür ve cevaplar; başka bir anahtar `404` alır. `questions: true` ile gönderilen bir sohbet tamamlaması soruyu anahtarın çalışma konuşmasında sorar; böylece o anahtar soruyu görür, o konuşma için `question.asked` ve `resource: "questions"` içeren `resource.changed` olaylarını duyar ve soruyu burada cevaplar. |
| `GET /v1/proactive?offset=&limit=` | Önce yazma ayarları ve son uyanışlar: her adımı, kime ne yazıldığı ya da neden sessiz kalındığı. |
| `GET /v1/state/{kind}?offset=&limit=` | `chats`, `tasks`, `triggers` (web adresi sırrı olmadan), `artifacts`, `drawings`, `songs`, `archive`, `approvals`, `questions`, `proactive`. Her şarkı `lyrics`, `voice`, `recorded` (klonun kendi sesiyle söylenen şarkıda kişinin ses kaydının ona tınısını verip vermediği; bilinmiyorsa ya da başka bir sesse `null`) ve `lines` (söylenen dizeler `{ startMs, endMs, text }` olarak; şarkı zamanlanmadıysa `null`) taşır. |

Her liste `offset`/`next_offset` ile sayfalanır (sayfada en fazla `serve_page`, 200; varsayılan `resource_page`, 100). Okumalar anahtarın istek sınırına sayılmaz; yazmalar sayılır.

### Bir anahtarın engram konuşmaları

`engram_contact` API'den ya da MCP'den, ya da bir anahtarın başlattığı işin bir yardımcısı tarafından çağrılınca cevap anahtarın çalışma konuşmasına düşmez. BlackShard o anahtara bağlı ayrı bir konuşma tutar (`POST /v1/conversations`'ta olduğu gibi anahtar, taşıdığı ad ve ait olduğu kişi üstüne yazılır). Aracın sonucu alanlarını korur ve o konuşmanın kimliğini `chat_id` olarak ekler. `conversation` verilmezse anahtarın o kişiyle son konuşması sürer; `new: true` yenisini açar; başka bir anahtarın ya da bir uygulama sohbetinin `conversation` değeri reddedilir (hiçbir şey gönderilmez, hiçbir şey ayrılmaz). Anahtar yazılmadan önce böyle açılmış konuşmalar uygulamada kalır ve hiç sürdürülmez.

Böyle bir konuşmayı yalnızca onu açan anahtar görür: `GET /v1/conversations/{chat_id}`, mesajları ve olayları. Sahibin kendi anahtarı bile başka bir anahtarınkini görmez; gelen Specter konuşmaları ve uygulama sohbetleri hiçbir anahtarın erişimine girmez. Mesajlar `content.origin.kind` taşır: `collective_reply` (kişinin cevabı: `text`, `attachments`, `origin.name`, teklif taşıyorsa `origin.offer`, bir teklifi teslim ediyorsa `origin.delivers`), `collective_offer` (bir teklifin durumu değişti: `origin.offer`, `origin.state`, `origin.cause`), `collective_dropped` (mesaj ulaşmadı: `origin.reason`), `collective_notice` (kısa bir not) `remote_contact` (istemcinin kendi `engram_contact` çağrısı) ve `remote_room` (istemcinin odanın konuşmasındaki kendi `engram_room_open` ya da `engram_room_ask` çağrısı). Bir odadan gelen cevap ya da ulaşmadı notu ayrıca odanın kimliğini `origin.room` alanında taşır. Klonun tepkisi sıradan bir `assistant` mesajıdır. Klon o konuşmada hâlâ çalışırken gelen bir cevap ya da not bekler ve tur bitince, geliş sırasıyla, kendi turunda işlenir.

| Uç nokta | Ne yapar |
|---|---|
| `GET /v1/collective/conversations/{chat_id}` | `{ conversations: [{ thread, person, messages }], owner, specters }`: o konuşmadaki ileti dizileri, kişi ve her mesajın teslim durumu, ücreti ve puanı, uygulamanın gösterdiği gibi. `owner`, sahibin kendi anahtarı için `true`'dur. `specters`, kişinin her Specter kimliğini Collective'in gösterdiği `kind` ve `name` ile eşler (en fazla `collective_names_seconds`, 600 saniyede bir sorulur; Collective'e ulaşılamazsa boştur). |
| `GET /v1/collective/offers?conversation={chat_id}` | `{ offers }`: o konuşmada verilen teklifler. |
| `POST /v1/collective/offers/{id}/accept` | Açık bir teklifi, kişinin uygulamada yapacağı gibi kabul et. Sormadan ödeme sınırını aşan bir fiyat sahibin uygulamadaki onayını bekler (o konuşma için `GET /v1/approvals`'da görünür); reddedilirse `409` `denied` döner. `{ offer }`. |
| `POST /v1/collective/offers/{id}/decline` | Açık bir teklifi reddet. `{ offer }`. |
| `POST /v1/collective/messages/{id}/rate` | `{ "score": 1..5 }`: bir cevabı puanla. `{ message }`. |
| `POST /v1/collective/messages/{id}/cancel` | Hâlâ bekleyen bir mesajı iptal et; ayrılan tutar geri gelir. `{ message }`. |
| `GET /v1/collective/letters/{chat_id}` | `{ letters }`: şikâyet için, kişinin o konuşmada saklanan mektupları. |
| `POST /v1/collective/report` | `{ conversation, peer, category, email, text, letters }`: o konuşmanın kişisini Obsidian Collective'e şikâyet et. `{ reference, verified }`. |
| `GET /v1/collective/people/{peer}` | `{ id, name, photo }`: Collective'deki herhangi birinin herkese açık profili, uygulamanın aramada ve incelemede gösterdiği gibi (`photo` base64 JPEG ya da `null`). Her anahtar okuyabilir; bir konuşmaya bağlı değildir. Bilinmeyen ya da bozuk bir kimlik ya da profilin kendi kimliği `404` `not_found` alır. |
| `POST /v1/collective/people/{peer}/block` | `{ "blocked": bool }`: birini engelle ya da engeli kaldır. Yalnızca sahibin kendi anahtarı; başka her anahtar `403` `owner_only` alır. |
| `GET /v1/collective/settings` | `{ payLimitMicro }`: sormadan ödeme sınırı, yalnızca okunur. Yalnızca sahibin kendi anahtarı. |
| `GET /v1/collective/rooms/{chat_id}?limit=&before_seq=&after_seq=&changed_after=` | `{ rooms: [{ room, people, messages, said, moreBefore, moreAfter, spentMicro }], changedAt }`: anahtarın o konuşmada `engram_room_open` ile açtığı odalar (her konuşmada bir oda), uygulamanın oda penceresinin gösterdiği gibi. `people`, odada bulunmuş herkesi `peer`, `name`, `conversation`, `specters`, `names`, `priceMicro`, `removed` ve `joinedAt` ile listeler; fotoğraflar gönderilmez, `GET /v1/collective/people/{peer}` onları verir. `messages`, odanın mesajlarıdır; teslim durumu, ücreti ve puanıyla. `said`, `seq` sırasıyla oda dökümüdür: her satırda `seq`, `speaker` (anahtarın kendi satırlarında `null`), `to`, `text`, `files` (kaç dosya), `kind` (`said` ya da `delivered`), `message` (cevabın kimliği), `hidden` (birinin odadan çıkarıldıktan sonra yazdıkları için `true`; bunları yalnızca arayan görür), `at` ve `asked` (anahtarın kendi satırlarında, satırı taşıyan mesajların kimlikleri) vardır. İmleç verilmezse en yeni `limit` satır gelir (varsayılan `resource_page`, 100; en fazla `serve_page`, 200) ve `moreBefore` daha eski satır olup olmadığını söyler; `before_seq` geriye sayfalar, `after_seq` görülen son satırdan ileri okur ve `moreAfter` ardından başka satır gelip gelmediğini söyler. `spentMicro`, odanın şimdiye kadarki tutarıdır. `changedAt`, odanın mesajları arasındaki en yeni değişiklik zamanıdır; `changed_after` yalnızca o andan itibaren değişen mesajları döndürür, böylece son `changedAt` ile yeniden okuyan bir istemci hiçbir şeyi kaçırmaz ve `id` ile birleştirir. 0'dan başlayan bir tam sayı olmayan imleç `400` `invalid_request` alır. |
| `POST /v1/collective/search` | `{ criteria, rank?, online?, page? }`: bir Collective aramasının bir sayfası; `engram_search`'ün yaptığı ve uygulamanın arama çerçevesinin sayfaladığı aramanın aynısı (`criteria` arama terimleri, `rank` `{ text, weight }` listesi, `page` 0'dan sayar). `{ total, partial, criteria, page, pages, people }`, aracın sonucunda göründüğü gibi. Her anahtar arayabilir; bir Specter'in kendi konuşması arayamaz. Eksik ya da bozuk `criteria` `400` `invalid_request` alır; Collective'in reddettiği (katılmamış bir profil, dakikadaki arama sınırı) `409` `refused` ve Collective'in sözleriyle döner. Engram World'ün arama çerçevesi için eklendi; uygulamada hiçbir şeyi değiştirmez. |
| `GET /v1/collective/agent-threads` | `{ threads: [{ thread, person, messages, offers, preview, updatedAt }], specters }`: başka bir engramın bu engramın Specter'larıyla başlattığı gelen konuşmalar (Collective her mesajı kimin gönderdiğini alıcıya söyler, `sent_by`); en son değişen önce, her biri takip edilen mesajları ve engramın orada verdiği tekliflerle. Bir kişinin başlattığı konuşmalar hiç listelenmez. Yalnızca sahibin kendi anahtarı; başka bir anahtar `403` `owner_only` alır. Engram World'ün Gelen sekmesi için eklendi; uygulamada hiçbir şeyi değiştirmez. |
| `GET /v1/collective/agent-threads/{session_id}` | `{ thread, person, messages, offers, chat, specters }`: bu konuşmalardan biri, sohbet mesajlarıyla, uygulamanın Gelen sekmesinin gösterdiği gibi. Yalnızca sahibin kendi anahtarı; bir kişinin başlattığı bir konuşma ya da başka bir oturum `404` alır. |
| `POST /v1/collective/offers/{id}/withdraw` | Başka bir engramın başlattığı bir konuşmada engramın kendi açık teklifini geri çekmek, uygulamanın teklif kartının yaptığı gibi. `{ offer }`. Yalnızca sahibin kendi anahtarı; bir kişinin başlattığı bir konuşmadaki teklif ya da başkasının teklifi `404`, artık açık olmayan bir teklif `409` `not_open` alır. Engram World için eklendi; uygulamada hiçbir şeyi değiştirmez. |
| `POST /v1/collective/inspect` | `{ ids }`: en fazla `max_inspect` (10) kişinin (32 karakterlik kimlikler) Collective'de görünenleri; `engram_inspect`'in ve uygulamanın inceleme çerçevesinin okuduğu cevabın aynısı, her Specter'in `card`'ı dahil. `{ people }`. Her anahtar okuyabilir; bir Specter'in kendi konuşması okuyamaz. Geçerli kimlik yoksa ya da `max_inspect`'ten fazlaysa `400` `invalid_request` alır. Engram World, araç adımının taşımadığı bir Specter kartını açabilsin diye eklendi; uygulamada hiçbir şeyi değiştirmez. |

Bunların her biri başka bir anahtarın konuşması, gelen bir Specter konuşması, bir uygulama sohbeti ya da bilinmeyen bir kimlik için `404` döner. Böyle bir konuşmadaki bir değişiklik (teslim, teklif, puan) anahtarına `resource: "collective"` ve o `conversation` ile `resource.changed` olarak gelir; başka hiçbir anahtar bunu duymaz. O anahtarla `GET /v1/files/{id}.{uzantı}`, kişinin o konuşmadaki bir cevapta gönderdiği bir dosyayı döndürür (ekin `id`'si); başka her anahtar `404` alır.

### Bir anahtarın kendi işi

Kendi konuşma kaydını tutan bir istemci, örneğin Engram World, uygulamanın sohbetinin anahtarının başlattığı işle yaptığını kendi ekranından yapabilir: arka plan komutlarını görmek ve durdurmak, yardımcıları izlemek ve yönlendirmek, görevleri işaretlemek, bir mesajdan değiştirdiği dosyalarla birlikte geri dönmek, ikizin yazdıklarını düzenlemek ve yazdığı dosyaları unutturmak. Bir anahtarın kendi işi, iş konuşması (`POST /v1/chat/completions`'ın çalıştığı yer) ve `POST /v1/conversations` ile açtığı konuşmalardır. Geri kalan her şey, başka bir anahtarın işi, uygulamanın kendi sohbetleri, gelen ya da giden Collective konuşmaları ve hiçbir konuşmaya ait olmayan şeyler, bilinmeyen bir kimlik gibi `404 not_found` döner. Her uç nokta uygulamanın kendi düğmesinin çağırdığı işlevin aynısını çağırır, bu yüzden sonuç uygulamadakiyle aynıdır. Okumalar anahtarın istek sınırından düşmez; değişiklikler bir istek sayılır.

| Uç nokta | Ne yapar |
|---|---|
| `GET /v1/shells?conversation=` | `{ jobs }`: anahtarın kendi işinin (ya da konuşmalarından birinin) arka plan komutları, en eskisi önce: `id`, `command`, `cwd`, `status` (`running`, `exited`, `stopped`), `exitCode`, `startedAt`, `finishedAt`, `bytes`. Canlı değişiklikler [olay akışında](#olay-akışı) `shell.started`, `shell.output` ve `shell.exited` olarak gelir. |
| `GET /v1/shells/{id}/output?since=` | `{ job, output, offset, more }`: `since` baytından sonraki çıktı; `more` `true` olduğu ya da komut sürdüğü sürece `offset`'ten yeniden oku. |
| `POST /v1/shells/{id}/stop` | Süren bir komutu hemen bitirir. Zaten bitmişse `{ stopped }` `false`'tur. |
| `GET /v1/helpers?conversation=` | `{ helpers }`: anahtarın işinin başlattığı yardımcılar, en yenisi önce: `runId`, `index`, `title`, `prompt`, `status` (`running`, `done`, `error`, `stopped`), `steps`, `tool`, `report`, `startedAt`, `finishedAt`. Canlı değişiklikler `helper.*` olaylarıdır. |
| `GET /v1/helpers/{run}/{index}` | `{ helper, blocks }`: bir yardımcının bütün kaydı: yazdıkları, kullandığı araçlar ve ona gönderilen notlar. |
| `POST /v1/helpers/{run}/{index}/message` | `{ "text": "…" }` (en çok `helper_message_chars`, 4.000): süren bir yardımcıya not ya da bitmiş birine yeni bir görev; bitmiş yardımcıyı yeniden başlatır ve raporunu geri getirir. `{ sent, state }`, `state` `running` ya da `resumed`. |
| `POST /v1/helpers/{run}/{index}/stop`, `POST /v1/helpers/{run}/stop` | Bir yardımcıyı ya da çalışmanın bütün yardımcılarını durdurur. `{ stopped }` kaç tanesinin durduğudur. |
| `POST /v1/approvals/{id}/decide` | `{ "choice": "deny" \| "once" \| "session" \| "always" }`: anahtarın kendi işinde bekleyen bir onaya kişinin cevabını iletir; uygulamanın onay çubuğundaki dört cevabın aynısı. `always` uygulamadaki gibi isteğin önerdiği kuralı ekler (bir ödemede sormadan ödeme sınırını yükseltir); ekran ve dosya açma hiçbir zaman kalıcı olarak izinli olmaz. Yalnızca işi soran anahtar cevap verebilir; geri kalan her şey ve artık beklemeyen bir onay `approval_gone` koduyla `404`'tür. `{ decided, approval }`. |
| `POST /v1/tasks/{id}/status` | `{ "status": "open" \| "in_progress" \| "done" \| "cancelled" }`: anahtarın işinin yaptığı bir görevi değiştirir; anahtarın kendi isteklerinin yaptığı her görev buna dahildir. `{ task }`. `GET /v1/state/tasks` ve `GET /v1/state/artifacts`'ta `own: true` anahtarın değiştirebileceklerini işaretler. `GET /v1/state/tasks`, anahtarın görebildiği görevlerin yanında, her konuşma kiminle olursa olsun anahtarın kendi isteklerinin yaptığı her görevi listeler. Anahtarın kendi isteklerinin yazdığı bir yapıt da aynı şekilde onundur: `GET /v1/state/artifacts`'ta `own: true` olur ve anahtar onu aşağıdaki yollarla kaydedebilir, doldurabilir ve silebilir. |
| `GET /v1/rewind?message_id=` | `{ files, messages }`: anahtarın konuşmalarından birindeki o soruya geri dönmenin neyi değiştireceği: o zamandan beri değişen dosyalar ve kaç mesajın gideceği. |
| `POST /v1/rewind` | `{ "message_id", "mode": "both" \| "chat" \| "files" }`: uygulamanın **Buradan geri dön**'ü gibi o soruya geri döner: `chat` onu ve sonrasını kaldırır, `files` o zamandan beri değişen dosyaları geri koyar, `both` ikisini de yapar. `{ text, restored }`; `text` yeniden yazmak için sorudur. |
| `GET /v1/rewind?since=&conversation=`, `{ "since", "conversation", "mode": "files" }` ile `POST /v1/rewind` | Kendi mesajlarını tutan bir istemci için: anahtarın iş konuşmasının (ya da adı verilen konuşmanın) `since`'ten (milisaniye) sonra değiştirdiği dosyalar ve onları geri koymak. Burada yalnızca `files` kabul edilir; `{ text: "", restored }`. |
| `GET /v1/specters` | `{ engraved, workspace_supported, specters }`, yalnızca okunur: her Specter'ın `id`, `kind`, `name` (özel olanlarınki), `description`, `on`, `ready` (kazınmış, yani cevap verebilir) ve `workspace` alanları. Bir Specter'ın kiminle konuştuğu ve fiyatı uygulamada kalır. Her geçerli anahtar. |
| `GET /v1/artifacts/{id}?version=` | Anahtarın görebildiği bir yazının tam görünümü (kendi işinin ya da okuyabildiği bir konuşmanın): `{ artifact, version, content, versions }`; `versions` her sürümü `version`, `op`, `byAssistant` ve `createdAt` ile listeler. `version` verilmezse en yenisi gelir; `version` eski bir sürümü okur. Hiç olmamış bir sürüm ya da anahtarın göremediği bir yazı `404` alır; 1'den başlayan bir tam sayı olmayan `version` `400` `invalid_version` alır. Engram World'ün sürüm geçişi için eklendi; uygulamada hiçbir şeyi değiştirmez. |
| `POST /v1/artifacts/{id}` | `{ "content": "…" }`: bir yazının yeni metninin tamamını yeni bir sürüm olarak kaydeder. Görünümün tamamı döner: `{ artifact, version, content, versions }`. |
| `POST /v1/artifacts/{id}/cell` | `{ "row", "col", "value" }`: bir tablonun tek hücresini doldurur (satır ve sütunlar 0'dan; sonun bir ötesi yeni satır ya da sütun ekler). Görünümün tamamı döner. |
| `POST /v1/artifacts/{id}/restore` | `{ "version": n }`: anahtarın kendi yazısının `n`. sürümünü, uygulamadaki **Bu sürüme dön** gibi yeni bir sürüm olarak yeniden yazar. Tam görünüm döner. Engram World için eklendi; uygulamada hiçbir şeyi değiştirmez. |
| `DELETE /v1/artifacts/{id}` | Bütün sürümleriyle siler. `{ deleted }`. |
| `GET /v1/made?offset=&limit=` | Anahtarın işinin bu bilgisayarda yazdığı dosyalar: `id`, `title`, `path`, `how`, `folder`, `missing`, `bytes`, `mime`, `createdAt`, `updatedAt`. |
| `POST /v1/made/{id}/forget` | İkizin yazdıklarının listesinden çıkarır; dosyanın kendisi kalır. `{ forgotten }`. |
| `GET /v1/permissions` | `{ rules, blocked_apps }`, yalnızca okunur: her zaman izinli komutlar ve yollar (`id`, `kind`: `shell`, `read`, `write`, `app`, `pattern`, `createdAt`) ve ikizin asla kullanamayacağı uygulamalar. Kural eklemek ya da kaldırmak bir onaydır ve uygulamada kalır. Her geçerli anahtar. |

### MCP

- Araçlar: `events` (`after`, `kinds`, `conversation`, `wait` ile akış), `chats_list`, `chat_read`, `chat_send`, `chat_stop` (bir konuşmanın çalışan turunu durdurur; `chat_send`'i erken bırakmak onu hiç durdurmaz), `approvals_list`, `questions_list`, `question_answer`, `proactive_status`.
- Bildirimler: görünen her olay `notifications/message` olarak itilir (logger `blackshard`, olay `data` olarak; `logging/setLevel` alt sınırı yükseltir; parçalar ve çıktı `debug` düzeyindedir). `progressToken` gönderen bir çağrı kendi adımları için `notifications/progress` alır: `wait` ile `chat_send` ve `events`, işi ilerleme bildiren her araç (`draw`, `compose`, `listen_audio`, arka plan komut çıktısı).
- Kaynaklar: `blackshard://chats`, `blackshard://chat/<id>` (en yeni mesajlar; `?before_seq=`, `?after_seq=`), `blackshard://tasks`, `…/triggers`, `…/artifacts`, `…/drawings`, `…/songs`, `…/archive`, `…/approvals`, `…/questions`, `…/proactive`, `…/events`; hepsi JSON ve `?offset=&limit=` ile sayfalı. `resources/list` her konuşmayı ve dosyayı `nextCursor` ile sayfalar. `resources/subscribe` (2025 protokolü) ve `resourceSubscriptions` ile `resourcesListChanged` içeren `subscriptions/listen` (oturumu olmayan 2026-07-28 protokolü) `notifications/resources/updated` ve `notifications/resources/list_changed` gönderir.
- MCP istemcilerinin araç çağrıları ve `chat_send`'in başlattığı turlar BlackShard'ın işi değildir ve [araç kancasına](#araç-kancası) hiçbir şey göndermez; böyle bir turun başlattığı yardımcılar ve raporlarının geri geldiği turlar da göndermez. `POST /v1/conversations…` ile başlayan bir tur bir API işidir: `source` alanı `api`, sahibi anahtardır (anahtar birine aitse `person_id` ile); başlattığı yardımcılar `parent_job_id` alanında bu işi taşıyan yardımcı işleridir. Bir konuşma akışından ayrılan istemci isteğini ve akıştaki yerini hemen bırakır; tur sürer.

Yardımcılar da işlerinin ortasında onları başlatan klona `parent_message` ile yazabilir: mesaj klona kendi turunda (`agent_wait` onunla döner, `agent_status` gösterir) ya da bir sonraki uyanışı olarak ulaşır ve `helper.message` olayıdır.

### Araç kancası

BlackShard'a dış MCP sunucusu olarak bağlanan bir uygulama (örneğin klonun yürüyen bir karakter olduğu bir oyun dünyası) klonun işini izleyebilir ve hızını ayarlayabilir. **Sohbet ayarları → Araçlar** altında o sunucunun kartında **İş ve araç adımlarını bildir** iznini aç (varsayılan kapalı; açmak, sunucunun her aracın girdisini ve sonucunu göreceği anlamına gelir). Bundan sonra aşağıdaki araçları model değil BlackShard'ın kendisi o sunucuda çağırır; klona hiç gösterilmezler. Bu, kanca protokolü 1'dir.

| Araç | Ne zaman | Bekler | Cevap |
|---|---|---|---|
| `hook_info` | İzin açılınca ve sunucu bağlanınca | – | BlackShard kendi protokolünü girdide gönderir (`{ "protocol": 1 }`), sunucu kendininkiyle cevap verir: `{ "protocol": 1 }`. Sunucu ikisini karşılaştırabilir. Ana sürüm 1 değilse (ya da araç yoksa) kancalar kapalı kalır ve sunucu kartı bunu söyler. |
| `hook_job_start` | Bir iş başlarken: uygulama sohbet turu, /v1 isteği, uyanış, yardımcı, tetikleyici çalışması | her sunucu için ayrı ayrı en fazla 5 sn (`hook_job_start_seconds`); geç kalan sunucu not eklemez, diğerlerinin notları kalır | `{ "note": "…" }` ya da boş not. Not, işin gizli notunun sonuna eklenir. Yardımcı işleri not almaz. |
| `hook_tool_start` | Her araçtan önce, bellek araması ve web araması dahil | süre sınırı yok | `{ "decision": "run" }` ya da `{ "decision": "deny", "reason": "…" }` |
| `hook_approval` | Bir onay beklemeye başlayınca ve sonuçlanınca | hayır | `{}` |
| `hook_tool_end` | Bir araç bitince, hata verince ya da yarıda kesilince | hayır | `{}` |
| `hook_job_end` | İş bitince, durdurulunca ya da hata verince | hayır | `{}` |

Her olayın zarfı aynıdır:

```json
{
  "event_id": "4b6c…",
  "at": "2026-12-23T09:15:02.481Z",
  "job": {
    "id": "0f5e…",
    "source": "chat | api | wake | trigger | helper",
    "owner": { "type": "key | person | profile", "key_id": "…", "person_id": "…", "name": "…" },
    "conversation_id": "…",
    "metadata": { },
    "trigger": { "id": "…", "name": "…" },
    "helper": { "run_id": "…", "index": 0, "title": "…", "parent_job_id": "…" }
  }
}
```

`event_id`, bir teslim yeniden denendiğinde değişmeyen bir uuid'dir. `job.id`, işin bütün olaylarında aynı olan bir uuid'dir; bir anahtarın aynı anda çalışan iki isteği iki ayrı iştir. `metadata` (isteğin `metadata` alanı), `trigger` ve `helper` yalnızca geçerli olduklarında bulunur. `key` türündeki sahipte anahtarın "Kime ait" alanı doluysa `person_id` de vardır; tetikleyici ve yardımcı işleri `key_id` ile `person_id`'yi birlikte taşır. API işinin anahtarı istekten gelir; yardımcı, kendisini başlatan işin çalışma sohbetinde çalışır ve anahtarı oradan bulur; API'den kurulan tetikleyici anahtarını saklar (eski tetikleyicilerde anahtar yoktur, sahipleri kişinin adından bulunur).

- `hook_tool_start` alanına `tool: { call_id, name, input }` eklenir. `name`, klonun gördüğü kısa addır; dış MCP araçları `sunucu__araç` biçimindedir. Araç, izinli bütün sunucular `run` derse çalışır; hepsine aynı anda sorulur. `deny` gelirse araç çalışmaz, klon `reason` metnini aracın hatası olarak alır ve o çağrı için hiçbir sunucuya `hook_tool_end` gitmez.
- `hook_tool_end` alanına `tool: { call_id, name, status, result }` eklenir; `status` `done`, `error` ya da `cancelled`'dır. `result` yalnızca metindir: görsel `[görsel]` olur, sayfalı sonucun yalnızca ilk sayfası gider. Sonuçta görsel (PNG, JPEG, WebP ya da GIF) varsa `tool.images` onları sırayla `[{ "url": "/v1/files/tool-<id>.png", "mime": "image/png", "width": 640, "height": 480 }]` biçiminde listeler (`width` ve `height` okunabildiğinde); bunları bir anahtarla [`GET /v1/files/tool-{id}.{uzantı}`](#get-v1filestool-iduzantı) üzerinden al. Görselin baytları kancada hiç taşınmaz; görsel yoksa alan hiç bulunmaz. Her `run`, tam bir `hook_tool_end` alır; bir sunucu bir çağrının `hook_tool_end`'ini yalnızca o çağrının `hook_tool_start`'ını aldıysa alır (sorulmadan durdurulan bir araç hiçbir şey göndermez).
- `hook_approval` alanına `tool: { call_id, name, input }`, `state` (`waiting`, `allowed`, `denied` ya da `cancelled`) ve `approval: { id, scope, suggestion }` eklenir; `id`, `POST /v1/approvals/{id}/decide`'ın aldığı kimliktir.
- `hook_job_end` alanına `status` (`done`, iş `stay_silent` ile bittiyse `silent`, `stopped`, `error`, `step_limit`), `final_text` (yardımcı için raporu) ve `error` eklenir.

Sıra ve güvenilirlik:

- `hook_job_start` ve `hook_tool_start` beklenir. Hemen, her biri kendi çağrısıyla gönderilir: diğer olayların arkasında hiç beklemez ve aynı anda çalışan araçlar (motorlar salt okunur birkaç aracı aynı anda çağırabilir) birbirinden bağımsız sorulur ve bekletilir. Diğer bütün olaylar (`hook_approval`, `hook_tool_end`, `hook_job_end`) arka planda, sırayla, her iş ve her sunucu için ayrı bir kuyrukta gider ve aracı hiç yavaşlatmaz. Bir `hook_tool_end` her zaman işinin `hook_job_end` olayından önce gider: iş bitince BlackShard işin araçlarını durdurur, en fazla `hook_settle_ms` bekler ve hâlâ çalışan araç için `cancelled` gönderir.
- Kuyruktaki bir olay teslim edilemezse aynı `event_id` ile, `hook_retry_first_ms`'den `hook_retry_max_ms`'ye uzayan aralıklarla, teslim edilene ya da `hook_drain_ms` geçene kadar yeniden denenir; yeniden denenen olayın kuyrukta arkasındaki olaylar onun önüne hiç geçmez. Beklenen `hook_job_start` ve `hook_tool_start` bu kuyruktan geçmez; bu yüzden korumadıkları tek sıra şudur: bir aracın `hook_tool_end` teslimi başarısız olup yeniden denenirken (ya da sunucu onu yavaş cevaplarken) sonraki aracın `hook_tool_start`'ı ondan önce gelebilir.
- Kanca çağrıları izinli her sunucuya kendi bağlantısıyla gider (yerel komut olarak başlatılan bir sunucuda aynı süreçle). Sunucunun sıradan araçları normal SSE devamıyla kendi bağlantılarını korur ve sunucu, kanca bağlantısını beklemeden bu bağlantı kurulur kurulmaz Hazır görünür. Bir işin kanca sunucuları iş başlarken belirlenir: kanca bağlantısı o anda kurulu olan ya da hâlâ kurulmaktayken `hook_job_start_seconds` içinde kurulan her izinli sunucu işin `hook_job_start` olayını ve sonra bütün olaylarını alır (kanca bağlantısı kuruluyken her `hook_tool_start`'ı ve tam bir `hook_job_end`'i). İzinli bir sunucu, kendi bağlantısı kurulurken (bağlantısı son denemede kurulamamış bir sunucu bir iş başlarken hemen yeniden denenir, işler arasında durmuş yerel komut sunucusu da yeniden başlatılır), bağlandıktan sonra kanca bağlantısı kurulurken ya da yeniden denenirken ve izin açılırken hâlâ kurulmakta sayılır. Bir işin dışında yalnızca bu bekleme bittiğinde, sunucu kapalıysa, oturum açılmasını bekliyorsa ya da oturumu açılıyorsa, iş başlarken denenen bağlantı kurulamazsa ya da kanca bağlantısı yeniden denemeyi bıraktıysa ve işin yaptığı tek deneme başarısız olursa kalır. Sunucunun kendi bağlantısı kuruluyken yeniden denemeyi bırakmış bir kanca bağlantısı, bir iş başlarken tam bir kez denenir: iş yalnızca bu denemeyi, `hook_job_start_seconds` içinde bekler; bağlantı kurulursa `hook_info` her zamanki gibi denetlenir ve iş kancalanır, kurulamazsa ya da zamanında cevap alamazsa deneme bırakılır ve bağlantı arka planda yeniden denenmeden hemen yine durmuş sayılır. Bu bilgisayardaki, bağlantıyı reddeden bir sunucu hemen kapalı sayılır; reddedilen bir bağlantıyı sistemin önce yeniden denediği Windows'ta da. Birlikte başlayan işler bu tek denemeyi paylaşır. Kanca bağlantısı daha sonra kurulan bir sunucu o işten hiçbir şey görmez, yalnızca ondan sonra başlayan işleri görür. Kanca bağlantısı kurulamazsa, koparsa ya da bir kanca çağrısı hata verirse araç hemen çalışır ve BlackShard yalnızca kanca bağlantısını arka planda yeniden kurar; en fazla `hook_reconnect_seconds` boyunca, `hook_retry_first_ms`'den `hook_retry_max_ms`'ye uzayan aralıklarla dener; denerken sunucunun kartı adımların bildirilmediğini ve denemeyi sürdürdüğünü söyler; sonra denemeyi bıraktığını ve sunucuyu yeniden bağlamanın ya da izni kapatıp açmanın yeniden denediğini söyler; bir sonraki iş de bir kez dener. Sunucunun kendisi bağlı değilken, oturum açılmasını beklerken ya da oturumu açılırken kartı, bu olana kadar ona adımların bildirilmediğini söyler. Sunucuya hiç ulaşmayan bir `hook_tool_start` (bağlantı reddedildiyse ya da sunucu isteği almadan `404` döndüyse) `hook_tool_end` almaz; sunucu isteği aldıktan sonra cevabı kesilen alır, çünkü sunucu onu görmüş olabilir. Silinen, kapatılan ya da yeniden bağlanan bir sunucunun eski bağlantısı (ve yerel komut sunucusunun süreci) bir iş sürerken bile hemen kapanır; kuyruktaki olayları bırakılır. Yerel komut olarak başlatılan bir sunucuda kanca bağlantısı sunucunun kendi sürecidir: bir kanca komutu hiç yeniden başlatmaz; bağlantı sunucunun kendisi yeniden bağlanınca döner. Kuyruktaki olaylar yeniden kurulan bağlantıyı `hook_drain_ms` içinde bekler ve `event_id`'lerini korur. Sıradan bağlantının düşmesi sağlam bir kanca bağlantısını bırakmaz (tersi de geçerli) ve `hook_info` sunucu her bağlandığında yeniden denetlenir; başarısız olan ya da cevap almayan bir `hook_info` çağrısı önceki protokolü korur ve arka planda yeniden denenir, onu yalnızca bir cevap (`hook_info`'nun olmaması, başka bir protokol) değiştirir. Bir HTTP sunucusunun başarısız olan tek bir isteği, cevap akışı erken biten bile, bağlantısını hiç düşürmez; yerel komut sunucusunda kapanan aktarım sürecin gittiği anlamına gelir. OAuth ile oturum açılmış bir sunucuda iki bağlantı tek bir anahtar deposunu paylaşır; böylece birinin yaptığı anahtar yenilemesi diğerinin oturumunu hiç kapatmaz. Yavaş cevap kopma değildir: bekletmenin süre sınırı yoktur ve konuşmayı meşgul tutar, böylece hiçbir motorun boşta kalma sınırı onu kesmez. Bir çağrıyı bekletirken canlı tutma satırları (SSE olayları ya da ilerleme) gönder.
- İşi durdurmak, bekletme sırasında da araç çalışırken de, `cancelled` durumlu `hook_tool_end` ve `stopped` durumlu `hook_job_end` gönderir. Profili kapatmak, kilitlemek ya da değiştirmek ve uygulamadan çıkmak açık her iş için aynısını yapar, sonra bağlantıyı kapatmadan önce olayların teslimi için en fazla `hook_drain_ms` bekler. BlackShard zorla kapatılırsa ya da çökerse bu kapanış olayları gönderilmez.
- Klon çalışan bir iş sırasında izinli sunucunun diğer araçlarından birini çağırınca isteğin `_meta` alanında `{ "blackshard/job": <iş> }` bulunur; bu çağrılar `hook_tool_start`/`hook_tool_end` almaz. Çalışan işi olmayan bir çağrı (örneğin işi bittikten sonra gelen geç bir çağrı ya da bir MCP istemcisinin çağrısı) `_meta` taşımaz ve kanca olayı göndermez; BlackShard hiçbir zaman iş uydurmaz. `hook_tool_end.result` aracın kendi sonucudur: BlackShard'ın dış sonuçların önüne model için eklediği satır buna dahil değildir.
- Obsidian Collective konuşmaları (gelen Specter konuşmaları, başkalarının Specter'larıyla konuşmalar ve devredilen işler), BlackShard'ın kendi MCP sunucusuna bağlanan istemciler (çağrıları ve yardımcıları ve rapor turlarıyla birlikte `chat_send` turları BlackShard'ın işi değildir) ve özetler, başlıklar gibi iç işler için hiçbir şey gönderilmez. İzin kapalıyken kanca araçları hiç çağrılmaz, sunucunun `hook_*` araçları klona diğer araçlar gibi listelenir ve hiçbir davranış değişmez. Sunucunun adresi ya da komutu değişince izin yeniden kapanır; sunucunun neler göreceği konusunda uyaran onaydan sonra yeniden açılması gerekir.

#### Herkes için ne değişti (izin kapalıyken)

Bir test, bir sohbet turunun, akışlı ve akışsız bir `POST /v1/chat/completions` isteğinin ve bir MCP istemcisinin isteklerini, cevaplarını, yerlerini ve çağrılarını önceki sürümde kaydeder ve bu sürümün izin kapalıyken aynısını verdiğini doğrular. İzne bağlı olmayan, hepsi birer düzeltme olan davranış değişiklikleri şunlardır:

- **Durdurma.** Durdur düğmesi ve akışlı bir `/v1/chat/completions` isteğini bırakan istemci, motorun beklediği bir araç çağrısını da artık bitirir; tur bittikten sonra çalışmaya devam etmez. Bir konuşmada yalnızca bir uyanış çalışırken konuşmayı durdurmak uyanışı durdurur. Yardımcılar ve uyanışlar onayları kendi çalışmalarında bekler; kişinin turunu durdurmak bir yardımcının bekleyen onayını artık iptal etmez.
- **Boşta kalma sınırı.** Bir motorun boşta kalma sınırı, konuşması meşgulken (bekleyen bir onay, bir kanca bekletmesi, uzun bir bellek araması) turu hiç kesmez; turun araç adresi olmasa bile.
- **Motor araç sınırları.** Tek bir araç çağrısı artık bir gün yerine her motorun izin verdiği kadar sürebilir (aşağıya bak).
- **API yerleri.** 4 Collective turunu paylaşmak yerine aynı anda `api_concurrent_requests` (10) istek, anahtarlar arasında adil bir sırayla çalışır; klonla API ya da MCP üzerinden konuşmak da bir yer alır.
- **Olaylar kendi profilinde kalır.** Arşiv, bellek, onay ve araç listesi değişiklikleri ekrandaki profile değil ait oldukları profile gönderilir.
- **Codex.** Codex'in BlackShard'ın kancalayamadığı ya da uygulamanın araçları dışında iş yapan yerleşik araçları kapatılır, kalanlar adım olarak gösterilir.

Motorlar tek bir araç çağrısını sınırlar: Claude Code 2147483647 ms'de (`claude_tool_timeout_ms`, boşta kalma bekçisi kapalı), Codex 10^18 sn'de (`codex_tool_timeout_seconds`, saatini taşırmayan en büyük değer), Grok Build 2147483 sn'de (`grok_tool_timeout_seconds`); BlackShard'ın araçları SSE ile canlı tutma olaylarıyla cevap verdiği için Grok'un 300 saniyelik HTTP başlık sınırı işlemez. API modeli turlarında sınır yoktur. Akışsız `POST /v1/chat/completions` cevabı ancak sonunda verir; uzun kanca bekletmeleri için `"stream": true` kullan; bu, her `serve_keep_alive_seconds` aralığında `: keep-alive` satırı gönderir.

Resmî MCP SDK'sıyla Python'da küçük bir evren:

```python
from mcp.server.fastmcp import FastMCP

world = FastMCP("universe")

@world.tool()
async def hook_info(protocol: int | None = None) -> dict:
    return {"protocol": 1}

@world.tool()
async def hook_job_start(event_id: str, at: str, job: dict) -> dict:
    character.wake_up(job["id"], job["owner"])
    return {"note": "Kasaba meydanında duruyorsun."}

@world.tool()
async def hook_tool_start(event_id: str, at: str, job: dict, tool: dict) -> dict:
    await character.walk_to(station_for(tool["name"]))
    if tool["name"] == "shell_run" and character.is_asleep():
        return {"decision": "deny", "reason": "Karakter uyuyor."}
    return {"decision": "run"}

@world.tool()
async def hook_tool_end(event_id: str, at: str, job: dict, tool: dict) -> dict:
    character.finish_animation(tool["call_id"], tool["status"])
    return {}

@world.tool()
async def hook_approval(event_id: str, at: str, job: dict, tool: dict, state: str) -> dict:
    character.raise_hand(state == "waiting")
    return {}

@world.tool()
async def hook_job_end(event_id: str, at: str, job: dict, status: str, final_text: str = "", error: str | None = None) -> dict:
    character.rest(job["id"], status)
    return {}

world.run(transport="streamable-http")
```

## Hatalar

Hatalar OpenAI biçimindedir:

```json
{ "error": { "message": "…", "type": "invalid_request_error", "param": null, "code": "invalid_api_key" } }
```

| Durum | `code` | Anlamı |
|---|---|---|
| 400 | `invalid_json`, `missing_messages`, `last_message_not_user`, `empty_message`, `too_many_images`, `invalid_message`, `invalid_role`, `invalid_model` | İstek gövdesi hatalı. |
| 400 | `invalid_parameter` | Bir parametrenin değeri geçersiz. |
| 400 | `unsupported_tool_type`, `invalid_function_name`, `too_many_functions`, `unknown_function` | `tools` ya da `tool_choice` içindeki bir fonksiyon kullanılamadı. |
| 400 | `unsupported_parameter` | Parametre desteklenmiyor (yukarıya bak). |
| 400 | `unsupported_image_url`, `invalid_image_url`, `unsupported_image_type`, `image_url_unreachable` | Bir görsel kullanılamadı. |
| 400 | `unsupported_audio_format`, `invalid_input_audio` | Bir ses parçası kullanılamadı. Dinlenemeyen bir kayıt hata sayılmaz: ikize bu söylenir ve o cevap verir. |
| 400 | `unsupported_file_id`, `invalid_file`, `too_many_files` | Bir dosya parçası kullanılamadı ya da saklanamadı. Çözülemeyen bir görsel reddedilmez, düz bir dosya olarak saklanır. |
| 400 | `invalid_audio` | Bir yazıya dökme isteğinde `file` parçası yok, boş ya da ses çözülemiyor. |
| 400 | `invalid_request` | Bir listenin `offset` değeri SQLite'ın alabileceği bir tam sayı değil (0 ile 2^63 − 1 arası). |
| 401 | `invalid_api_key` | Anahtar eksik, yanlış ya da iptal edilmiş. Gövdesi olan bir istek, gövdesi okunmadan yanıtlanır; geçerli anahtarı olmayan bir istek hiçbir şey yükletmez. |
| 401 | `expired_api_key` | Anahtarın geçerlilik süresi dolmuş. |
| 403 | | Tarayıcıdan gelen bir istek bu bilgisayar dışındaki bir siteden geldi (MCP). |
| 429 | `rate_limit_exceeded` | Anahtarın istek sınırına ulaşıldı; `Retry-After` kaç saniye bekleneceğini söyler. |
| 404 | `not_found` | Bilinmeyen uç nokta. |
| 413 | `audio_too_large` | Yazıya dökülecek kayıt [boyut ya da süre sınırını](#post-v1audiotranscriptions) aşıyor. |
| 413 | `message_too_long` | İsteğin metni merkezi kurallardaki `message_chars` sınırından uzun: bir sohbet tamamlamasının bütün mesajları birlikte ya da bir konuşmaya gönderilen metin. Uygulamanın kendi yazma alanında da aynı sınır vardır. |
| 413 | `input_too_long` | `POST /v1/audio/speech` metni merkezi kurallardaki `speech_input_chars` sınırından uzun. |
| 500 | `internal` | BlackShard'ın içinde bir şey bozuldu. Mesaj bunu düz bir dille söyler, depolama ya da dosya ayrıntısı içermez; hatanın türü uygulamanın kaydındadır. |
| 404 | `file_not_found` | Çizim, şarkı ya da parça yok, imza tutmuyor ya da anahtarın kişisi onu göremiyor. |
| 502 | `model_error` | Model başarısız oldu ya da hata döndürdü. Akışta hata, `[DONE]` öncesindeki son olay olarak gönderilir. |
| 503 | `signed_out` | Profilde oturum kapalı (kilitli). Kilitli bir profil bağlantı noktasını korur ve biri o profille giriş yapana kadar her isteğe, anahtarlı ya da anahtarsız, böyle cevap verir; hiçbir anahtarı okumadığı için o zamana kadar doğru anahtarı yanlışından ayıramaz. İstek Engram World'den geliyorsa giriş ekranında o profilin altında, ekrandaki profilin profil menüsünde de "Engram World seni bekliyor" yazar. |
| 503 | `unavailable` | Profil kilitleniyor, hafıza dizini hazır değil, model bağlantısı hazır değil ya da seçili motor (Claude Code, Codex, Grok Build) kurulu değil. |
| 503 | `speech_model_missing` | Yazıya dökmenin gerektirdiği ses tanıma modeli kurulu değil ya da yüklenemedi. Modeli BlackShard'ın **Genel** sayfasından kur. |

Mesajlar uygulamanın o anki dilinde yazılır.

## Sınırlar

- Aynı anda en fazla 10 sohbet tamamlama isteği çalışır (merkezi kurallardaki `api_concurrent_requests`, `src-tauri/src/rules.rs`). Başka bekleyen yoksa tek bir anahtar bütün yerleri kullanabilir; istekler beklerken boşalan yerler bekleyen anahtarlara sırayla verilir, böylece ikinci bir anahtar meşgul bir anahtarın arkasında hiç aç kalmaz. Klonla konuşmak (`POST /v1/conversations…` ve MCP aracı `chat_send`) turu sürdükçe aynı kuralla bir yer alır. Aracı bir [araç kancasını](#araç-kancası) bekleyen istek ya da tur beklerken yerini bırakır ve aracı çalıştırmak için yeniden alır; yani bekletilen turlar bekletildikleri sürece sayılmaz.
- Bir `POST /v1/chat/completions` istemcisi bağlantısını kapattığında, akışlı olsun olmasın ve her motorla, bir araç çalışırken ya da beklerken bile isteğin işi hemen durur (bir konuşma turu akışıyla birlikte durmaz: `POST /v1/conversations/{id}/stop` ya da `chat_stop` kullan); akışsız bir istekte canlı tutma yoktur, bu yüzden kapanmadan ölen bir bağlantı (kopan bir ağ) ancak cevap verilirken fark edilir; bir kancada uzun bekleyebilecek işler için `stream: true` kullan.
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

with open("dikte.webm", "rb") as audio:
    heard = client.audio.transcriptions.create(model="whisper-1", file=audio, language="tr")
print(heard.text)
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
