# BlackShard belgeleri

Türkçe · [English](../en/README.md)

Bu, BlackShard'ın teknik belgeleridir. Uygulamayı kurmak ve kullanmak için [README](../../README.md) dosyasından başla.

| Belge | Kapsamı |
|---|---|
| [Mimari](architecture.md) | Arayüzün, Rust çekirdeğinin ve yardımcı süreçlerin birbirine nasıl bağlandığı ve kodun nerede durduğu. |
| [IPC API](ipc-api.md) | Arayüzün çekirdeği nasıl çağırdığı, hata kodları, olaylar ve yeni bir komutun nasıl ekleneceği. Tam şartname: [`openapi.yaml`](../api/openapi.yaml). |
| [Veri modeli](data-model.md) | Veri klasörü, iki veritabanı, diskteki dosyalar ve hafıza dizini. |
| [OpenAI uyumlu API ve MCP](http-api.md) | Dijital ikizi başka uygulamalara ve yapay zekâ araçlarına açmak: uç noktalar, parametreler, MCP modları, geçerlilik süreli ve sınırlı anahtarlar, hatalar ve güvenlik. |
| [Yapay zekâ hattı](ai-pipeline.md) | Tüm modeller, yaşantı işleme hattı, hafıza dizini ve bir sohbet turunun işleyişi. |
| [Engram formatı](engram-format.md) | Şifreli `.blackshard` dışa aktarım dosyası, bayt bayt. |
| [Obsidian Collective](collective.md) | Cloud Sync, krediler ve kredi anahtarları, kazanç ve çekim, kopya açıp indirmek, kurtarma, Specter'lar, Discovery Index, konuşmalar, puanlama, telefon bağlantısı, kurumların kendi sunucuları, uygulamanın gönderdiği istekler ve kabul etmeni istediği koşullar. |
| [BlackShard Mobile](mobile.md) | Telefon uygulaması: iPhone'a ve Android'e kurmak, eşleştirmek, Local ve Managed ile Managed'in maliyeti, telefonda neyin çalıştığı, bildirimler, güvenlik, sürümler ve lisans, sınırlar ve sorun giderme. |
| [Güncellemeler](updates.md) | Uygulamanın yeni sürümü nasıl bulduğu, doğruladığı ve kurduğu, hangi kurulumların kendini güncellediği, kurum değişkenleri `BLACKSHARD_UPDATES` ve `BLACKSHARD_UPDATE_URL` ve sürümlerin `latest.json`'ı nasıl yayımladığı. |
| [Güvenlik](security.md) | Tehdit modeli, şifreler ve gizli bilgiler, IPC yüzeyi, güvenilmeyen içerik, güvenlik açığı bildirimi. |
| [Çok dillilik](internationalization.md) | Arayüzde ve çekirdekte çevirinin nasıl çalıştığı ve yeni bir dilin nasıl ekleneceği. |
| [Geliştirme](development.md) | Kurulum, tarayıcı önizlemesi, kurallar, denetimler, test verisi ve sürüm yayınlama. |
| [Katkıda bulunma](contributing.md) | Sorun bildirme ve değişiklik önerme (pull request) süreci. |

Dijital ikizinin yaşayıp çalıştığı ev olan Engram World, [`world/`](../../world/README.md) klasöründe ayrı bir uygulamadır ve kendi [belgeleri](../../world/docs/tr/README.md) vardır.
