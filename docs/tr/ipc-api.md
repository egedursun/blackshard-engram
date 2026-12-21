# IPC API

BlackShard'ın HTTP ya da ağ üzerinden bir API'si yoktur. Arayüz ile Rust çekirdeği [Tauri IPC](https://v2.tauri.app/develop/calling-rust/) ile konuşur: arayüz **komut çağırır**, çekirdek **olay yayar**. Her komutun, olayın ve veri tipinin eksiksiz, makinece okunabilir tanımı OpenAPI 3.1 belgesi [`docs/api/openapi.yaml`](../api/openapi.yaml) dosyasındadır.

## Şartnameyi okumak

- Her komut, `ipc://localhost` sunucusunda bir `POST /<komut>` işlemidir. Bu, Tauri'nin bir `invoke` çağrısını taşıma biçimini birebir yansıtır: argümanlar gövdede olacak şekilde `ipc://localhost/<komut>` adresine bir istek.
- Olaylar `webhooks` altında, olay adına göre (örneğin `chat://message`) yük şemalarıyla listelenir.
- Ortak tipler `components/schemas` altındadır. Adları `src/lib/api` içindeki TypeScript arayüzleriyle aynıdır.
- `x-client-method` alanı, tipli istemcideki karşılık gelen yöntemi gösterir; örneğin `api.createProfile`.

Dosyayı Swagger Editor, Redocly ya da düzenleyicinizdeki OpenAPI eklentisi gibi herhangi bir OpenAPI 3.1 görüntüleyicisiyle açabilirsiniz.

## Çağrı kuralları

```ts
import { api } from "@/lib/api";

const profile = await api.signIn(profileId, password);
const answers = await api.listAnswers();
```

- **Argümanlar** camelCase anahtarlı bir JSON nesnesidir. Tauri bunları Rust işlevinin snake_case parametrelerine çevirir.
- **Sonuçlar** JSON'dur. Değer döndürmeyen komutlar `null` ile sonuçlanır.
- **İkili yüklemeler** (kayıtlar, fotoğraflar, içe aktarılan dosyalar) ham baytları istek gövdesinde, ek bilgileri `x-…` başlıklarında gönderir. Kayıtlar, 16 kHz tek kanallı, little-endian 32 bit kayan noktalı PCM verisidir. Şartnamede bu işlemler `application/octet-stream` kullanır.
- **Diskteki dosyalar** mutlak yol olarak döner ve yalnızca kullanıcılar klasörüyle ve klonun çalışma klasöründe oluşturduğu dosyalarla sınırlı olan Tauri varlık protokolüyle (`convertFileSrc`) gösterilir.

## Hatalar

Başarısız bir komut `AppError` ile reddedilir:

```json
{ "code": "validation", "message": "Bu isimde bir kullanıcı zaten var." }
```

| Kod | Anlamı |
|---|---|
| `validation` | Girdi reddedildi; mesaj nedenini açıklar ve kullanıcıya gösterilebilir. |
| `model` | Bir model veya motor eksik, başarısız ya da kullanılamaz çıktı üretti. |
| `transcription` | Konuşma tanıma başarısız oldu. |
| `network` | Bir indirme veya uzak çağrı başarısız oldu. |
| `io` | Bir dosya işlemi başarısız oldu. |
| `db` | Bir veritabanı işlemi başarısız oldu. |
| `cancelled` | İşlemi kullanıcı durdurdu (örneğin duraklatılan bir indirme). Gösterilecek bir hata değildir. |
| `internal` | Beklenmeyen bir hata. |

Mesajlar Rust tarafında etkin dile çevrilir. İstemci her reddi `code` ve `message` içeren bir `BackendError` nesnesine dönüştürür (`src/lib/api/core.ts`).

## Olaylar

| Olay | Yük | Ne zaman |
|---|---|---|
| `updates://status` | `UpdateStatus` | Güncelleyicinin durumu değişti: denetleniyor, iniyor (ilerlemeyle), hazır, bir işi bekliyor, kuruluyor, ertelendi ya da başarısız. Bkz. [Güncellemeler](updates.md). |
| `model://download-progress` | `DownloadProgress` | Konuşma tanıma ve konuşmacı modelleri iniyor. |
| `voice://install-progress` | `VoiceInstallProgress` | Ses motoru kuruluyor: önce model indirilir, sonra Python bileşenleri kurulur. |
| `face://install-progress` | `FaceInstallProgress` | Yüz motoru iniyor ya da kuruluyor. |
| `transcription://progress` | `TranscriptionProgress` | Bir cevap metne dönüştürülüyor. |
| `memory://progress` | `{ memoryId, percent }` | Bir anı metne dönüştürülüyor. |
| `experience://progress` | `ExperienceProgress` | Bir konuşma işleniyor. |
| `experience://changed` | yaşantı kimliği | Bir konuşma eklendi, değişti ya da işlenmesi bitti. |
| `voice://synthesis-progress` | `SynthesisSegment` | Uzun bir metnin bir bölümü seslendirildi. |
| `face://progress` | `FaceJobProgress` | Bir yüz klonu işi ilerledi. |
| `chat://talk-part` | `TalkPart` | Bir yanıtın bir parçası konuşan yüz videosu olarak hazırlandı. |
| `body://install-progress` | `BodyInstallProgress` | Beden motoru indiriliyor ya da kuruluyor. |
| `body://progress` | `BodyJobProgress` | Bir beden klonu işi ilerledi. |
| `dna://install-progress` | `DnaInstallProgress` | DNA veri paketi iniyor, açılıyor ya da Python ortamı kuruluyor. |
| `dna://analysis` | `DnaAnalysisEvent` | Bir DNA dosyasının incelemesi başladı, bir aşamaya geçti, bitti ya da başarısız oldu; genotipler tamamlanırken ya da haplotipler ayrılırken `part` ve `parts` kromozomu verir. |
| `image://install-progress` | `ImageInstallProgress` | Çizim modeli iniyor ya da çizim motoru kuruluyor. |
| `image://progress` | `DrawProgress` | Bir çizim yapılıyor: motorun yüklenmesi, çizimin adımları ve kaydedilmesi. |
| `generation://changed` | `GenerationStatus` | Görsel ya da müzik üretimi açıldı, kapandı, kuruldu ya da kaldırıldı. |
| `drawing://changed` | `DrawingChange` | Bir çizim yapıldı ya da silindi. |
| `music://install-progress` | `MusicInstallProgress` | Müzik modeli iniyor ya da müzik motoru kuruluyor. |
| `music://progress` | `ComposeProgress` | Bir şarkı besteleniyor: motorun yüklenmesi, planlama, söyleme, karıştırma ve kaydetme. |
| `song://changed` | `DrawingChange` | Bir şarkı bestelendi ya da silindi. |
| `perception://install-progress` | `PerceptionInstallProgress` | Algı modelleri iniyor ya da algı motoru kuruluyor. |
| `perception://changed` | `PerceptionStatus` | Görüntü ve ses algısı açıldı ya da kapandı, kuruldu ya da kaldırıldı. Endeksleme ilerlemesi `SearchStatus.media` içindedir (`search://status`). |
| `made-file://changed` | yok | Klon çalışma klasöründe bir dosya oluşturdu, taşıdı ya da düzenledi, ya da biri listeden kaldırıldı. |
| `account://signed-in` | `Profile` | Yalnızca geliştirme sürümünde: uygulama `src-tauri/.dev-signin.json` ile kendiliğinden giriş yaptı. |
| `anecdote://progress` | `{ memoryId, percent }` | Bir anekdotun ses kaydı yazıya dökülüyor. |
| `vision://download-progress` | `DownloadProgress` | Fotoğraf analizi modelleri iniyor. |
| `chat://session` | `ChatSession` | Bir sohbet oturumu oluşturuldu ya da adı değişti. |
| `chat://message` | `ChatMessage` | Bir sohbet mesajı oluşturuldu ya da akış sırasında güncellendi. |
| `search://status` | `SearchStatus` | Hafıza dizininin durumu değişti ya da eşitleme bitti. |
| `tools://changed` | yok | Araç sunucularının durumu değişti. |
| `brain://changed` | yok | Beyin istatistiklerini etkileyen bir şey değişti. |
| `data://external` | yok | Başka bir süreç, örneğin bir geliştirme seed'i, giriş yapmış kullanıcının veritabanına yazdı; arayüz verilerini yeniden yükler. |
| `engram://progress` | `EngramProgress` | Bir engram dışa ya da içe aktarımı ilerledi. |
| `post://changed` | yok | Klondan sonraki bir kayıt klon ya da sahip tarafından eklendi, değiştirildi ya da unutuldu. |
| `engrave://status` | `EngraveStatus` | Engrav başladı, ilerledi, duraklatıldı, bitti ya da iptal edildi. |

İstemcinin `on…` yöntemleriyle abone olunur; bu yöntemler aboneliği bitiren bir işlev döndürür:

```ts
const stop = await api.onChatMessage((message) => render(message));
stop();
```

## Yeni bir komut eklemek

1. Komutu `src-tauri/src/commands/` altındaki doğru modüle (ya da özelliğin kendi `commands.rs` dosyasına) yaz. Komutu `async` yaz ve `AppResult<T>` döndür, her argümanı doğrula ve engelleyici işleri `blocking(...)` ile çalıştır. Senkron bir komut ana iş parçacığında çalışır ve oradaki her bekleme bütün pencereyi dondurur; bu yüzden hiç senkron komut yoktur.
2. Kullanıcının göreceği mesajları her dil için `src-tauri/locales/<dil>/core.json` dosyasına ekle ve `crate::t!(...)` ile kullan.
3. Komutu `src-tauri/src/lib.rs` içindeki `tauri::generate_handler!` listesine kaydet.
4. `src/lib/api/` altındaki ilgili modüle tipli bir yöntem ekle; tarayıcı önizlemesinin ihtiyacı varsa `src/lib/preview.ts` dosyasına bir örnek cevap yaz.
5. Şartnameyi yeniden üret:

   ```bash
   npm run docs:api
   ```

   Üreteç tipli istemciyi TypeScript derleyicisiyle okur, `docs/api/openapi.yaml` dosyasını yazar ve istemcinin `lib.rs` dosyasında kayıtlı olmayan bir komutu çağırması durumunda hata verir.

## İlgili belgeler

- [Mimari](architecture.md)
- [Veri modeli](data-model.md)
- [Güvenlik](security.md#ipc-yüzeyi)
