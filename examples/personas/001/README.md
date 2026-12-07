# Test persona 001 · Test personası 001

**Deniz Leyla Aksu** is a fictional Turkish architect, born on 17 November 1988 in Bursa. She exists only to test BlackShard with realistic, large amounts of content. See the [disclaimer](../DISCLAIMER_EN.md).

**Deniz Leyla Aksu**, 17 Kasım 1988'de Bursa'da doğmuş kurgusal bir mimardır. Yalnızca BlackShard'ı gerçekçi ve yüksek hacimli içerikle test etmek için vardır. Bkz. [açıklama](../DISCLAIMER_TR.md).

| File · Dosya | Content · İçerik |
|---|---|
| `question_answers_1-1968.txt` | Written answers to all 1,968 questions of the Turkish question set · Türkçe soru setindeki 1.968 sorunun tamamına yazılı cevaplar |
| `memories_1-1000.txt` | 1,000 memories between 1993 and 2026. Most are dated to a day; some, mostly older ones, only to a month, season, year, age or span of years · 1993 ile 2026 arasında 1.000 anı. Çoğunun günü belli; bir kısmının, çoğu eski olanların, yalnızca ayı, mevsimi, yılı, yaşı ya da yıl aralığı belli |
| `people.json` | 15 people from her life (family, friends, former partners, colleagues) and 47 anecdotes they tell about her · Hayatından 15 kişi (aile, arkadaşlar, eski sevgililer, iş arkadaşları) ve onların onun hakkında anlattığı 47 anekdot |

## Loading · Yükleme

The persona is loaded only into the development build's own data folder, never into an installed copy of BlackShard.

Persona yalnızca geliştirme sürümünün kendi veri klasörüne yüklenir, kurulu bir BlackShard'a asla yüklenmez.

```bash
cd src-tauri && cargo test --lib persona_seed -- --ignored
cd src-tauri && cargo test --lib seed_persona_001_people -- --ignored
cd .. && npm run dev
```

| | |
|---|---|
| User · Kullanıcı | Deniz Leyla Aksu |
| Password · Şifre | `Deniz-Aksu-1988` |
| Language · Dil | Türkçe |

Running the seed again only adds the answers and memories that are missing, brings memory dates in line with the file and keeps everything else. To start over, delete the user in the app first. · Seed yeniden çalıştırıldığında yalnızca eksik cevaplar ve anılar eklenir, anı tarihleri dosyayla eşitlenir, geri kalan her şey korunur. Baştan başlamak için önce kullanıcıyı uygulamadan sil.
