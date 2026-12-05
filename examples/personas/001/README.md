# Test persona 001 · Test personası 001

**Deniz Leyla Aksu** is a fictional Turkish architect, born on 17 November 1988 in Bursa. She exists only to test BlackShard with realistic, large amounts of content. See the [disclaimer](../DISCLAIMER_EN.md).

**Deniz Leyla Aksu**, 17 Kasım 1988'de Bursa'da doğmuş kurgusal bir mimardır. Yalnızca BlackShard'ı gerçekçi ve yüksek hacimli içerikle test etmek için vardır. Bkz. [açıklama](../DISCLAIMER_TR.md).

| File · Dosya | Content · İçerik |
|---|---|
| `question_answers_1-1968.txt` | Written answers to all 1,968 questions of the Turkish question set · Türkçe soru setindeki 1.968 sorunun tamamına yazılı cevaplar |
| `memories_1-1000.txt` | 1,000 diary entries, each on its own day between 1993 and 2026 · 1993 ile 2026 arasında, her biri ayrı bir güne ait 1.000 anı |

## Loading · Yükleme

The persona is loaded only into the development build's own data folder, never into an installed copy of BlackShard.

Persona yalnızca geliştirme sürümünün kendi veri klasörüne yüklenir, kurulu bir BlackShard'a asla yüklenmez.

```bash
cd src-tauri && cargo test --lib persona_seed -- --ignored
cd .. && npm run dev
```

| | |
|---|---|
| User · Kullanıcı | Deniz Leyla Aksu |
| Password · Şifre | `Deniz-Aksu-1988` |
| Language · Dil | Türkçe |

Running the seed again only adds the answers and memories that are missing and keeps everything else. To start over, delete the user in the app first. · Seed yeniden çalıştırıldığında yalnızca eksik cevaplar ve anılar eklenir, geri kalan her şey korunur. Baştan başlamak için önce kullanıcıyı uygulamadan sil.
