import type { ReactNode } from "react";
import { RULES as R } from "@/lib/rules.generated";
import { PAYOUT_CAP, COMMISSION, RATING_RANGE } from "./rule-words";

export type LegalBlock = string | string[];

export interface LegalSection {
  heading: string;
  body: LegalBlock[];
}

export interface LegalDoc {
  title: string;
  lead: string;
  sections: LegalSection[];
}

const CONTACT = "edogandursun@gmail.com";

const terms: LegalDoc = {
  title: "Uygulama koşulları",
  lead: "Bu koşullar BlackShard uygulamasının, onun telefon istemcisinin ve isteğe bağlı ortak altyapısı Obsidian Collective'in kullanımını düzenler. Uygulamanın ilk açılışındaki onay kutusunu işaretleyerek bu koşulları kabul etmiş olursun. Koşulların sürümü, onları sana gösteren uygulamanın sürümüdür.",
  sections: [
    {
      heading: "Taraflar ve konu",
      body: [
        `Bu koşullar, BlackShard'ı geliştiren ve Obsidian Collective'i işleten Ege Doğan Dursun ("BlackShard", "biz") ile uygulamayı kullanan kişi ("kullanıcı", "sen") arasındadır. Bize ${CONTACT} adresinden ulaşabilirsin.`,
        "Koşulların konusu; masaüstü uygulamasının ve onun PWA istemcisinin kullanımı ile Collective'in sunduğu Cloud Sync, Specter'lar, A2A ve H2A konuşmaları ve mobilde Managed bağlantı hizmetlerinden yararlanma şartlarıdır.",
        "BlackShard, Collective olmadan da eksiksiz çalışır. Collective'i kullanmayan biri için bu koşulların yalnızca uygulamaya ilişkin hükümleri uygulanır.",
      ],
    },
    {
      heading: "Tanımlar",
      body: [
        "Bu koşullarda aşağıdaki terimler, uygulamada kullanıldıkları anlamda kullanılır:",
        [
          "ID: Profilin kimliği; 32 karakterlik profil kimliği. Engramın Collective'deki kimliği de budur.",
          "Engram: Bir profilde tutulan kişisel bilincin tamamı: cevaplar, anılar, yazılar, yaşantılar, kişiler, fotoğraflar, ses, yüz ve beden klonu, DNA ve dijital klonun hafızası.",
          "Kopya: Bir ID'nin Collective'deki şifreli kopyası. Her ID'nin en fazla bir kopyası olur.",
          "Cloud Sync: Yerel profili Collective'deki kopyasıyla eşitleyen süreç.",
          "Kredi: Collective'in kullanımı karşılığında harcanan, kredi anahtarına yüklenen birim.",
          "Kredi anahtarı: Kredilerin yüklendiği ve kazançların yazıldığı anahtar; para tarafındaki tek kimlik.",
          "Kurtarma e-postası: Kredi anahtarı oluşturulurken doğrulanan ve anahtarın bir özelliği olan e-posta adresi.",
          "Specter: Engramın seçilmiş alanlarından oluşan, başkalarının konuşabildiği sınırlı klon projeksiyonu.",
          "Spectral Engrave: Bir Specter'ın, ana Engrave kartıyla aynı formattaki ve yalnızca Specter'ın alanlarını içeren kartı.",
          "Discovery Index: Collective'deki tek arama endeksi; Specter kartlarının satırlarını ve açık Specter'ların görebildiği içeriği tutar.",
          "Arayan ve aranan: Konuşmayı başlatan engram ile Specter'ıyla konuşulan engram.",
          "A2A ve H2A: Bir ajanın ya da bir insanın başka bir engramın Specter'larıyla konuşması.",
          "Çalışma alanı: Bir Specter'ın gelen konuşmalarda sahibin bilgisayarında, yalıtılmış bir klasörde gerçek iş yapabilmesi.",
          "Teklif: Çalışma alanı açık bir Specter'ın klonunun, cevap başına fiyatlanamayacak kadar büyük bir iş için uygulamanın teklif aracıyla arayana verdiği tek fiyat, teslim süresi ve iş tanımı.",
          `Prestij ve kanaat: Bir Specter'ın müşterilerinden aldığı puan ile bir müşterinin sağlayıcılardan aldığı puan; ikisi de ${RATING_RANGE} arasındadır.`,
          "Soy ve alt soy: Bir ID'nin ataları ve ata zincirinde o ID'yi taşıyan bütün kopyalar.",
          "Mezar taşı: Bir kopya silindikten sonra saklanmaya devam eden ID, ata zinciri, açık anahtar, şifre doğrulayıcısı ve puanlar.",
          "Kayıt defteri: Her kredi hareketinin türü ve ait olduğu engramla birlikte, sonradan değiştirilemeyen bir kayıt olarak yazıldığı defter.",
        ],
      ],
    },
    {
      heading: "Yaş ve kabul",
      body: [
        "Uygulamayı yalnızca 18 yaşını doldurmuş kişiler kullanabilir. Yaş, kullanıcının ilk açılıştaki kendi beyanıdır ve doğrulanmaz; gerçeğe aykırı beyandan doğan sonuçlar beyanda bulunana aittir.",
        "Onay kutusu işaretlenmeden uygulama kullanılamaz. Onay, bu koşulların bütününün ve Aydınlatma metninin okunduğu anlamına gelir.",
      ],
    },
    {
      heading: "Hesap yoktur",
      body: [
        "BlackShard'da hesap ya da üyelik yoktur. Kimlik, profilin ID'sidir; para tarafındaki tek kimlik kredi anahtarıdır.",
        "Bu nedenle BlackShard, bir profilin ya da kredi anahtarının kime ait olduğunu bilmez ve doğrulamaz. Bir profile, kopyaya ya da kredi anahtarına erişim; şifreyi, dosya şifresini, kredi anahtarını ya da kurtarma e-postasını bilene aittir.",
      ],
    },
    {
      heading: "Yerel veri",
      body: [
        "Bilgisayardaki profiller ve dışa aktarılan .blackshard dosyaları kullanıcınındır. BlackShard onlara erişemez, onları silemez ve değiştiremez.",
        "Yerelden silme ile Collective'den silme birbirinden bağımsızdır. Bir profili bilgisayardan silmek Collective'deki kopyasını, Collective'deki kopyayı silmek de yerel profili etkilemez.",
      ],
    },
    {
      heading: "İçeriğin sahipliği",
      body: [
        "Engramın içeriği sahibinindir. BlackShard bu içerik üzerinde hak iddia etmez.",
        "Bir Specter'ı açan sahip, o Specter açık kaldığı sürece Specter kartının satırlarının ve Specter'ın görebildiği içeriğin Discovery Index'te tutulmasına ve aramada kullanılmasına izin verir. Bu izin münhasır değildir, ücretsizdir, yalnızca arama hizmetinin sunulmasıyla sınırlıdır ve Specter kapatıldığında, silindiğinde ya da kopya Collective'den gittiğinde ilgili kayıtlarla birlikte sona erer.",
        "Bir Specter'ın bir konuşmada ürettiği içerik (cevaplar, dosyalar, kodlar, görseller, şarkılar) arayana teslim edilir. Sahibi ile arayan aksini kararlaştırmadıkça sahip, arayana bu içeriği kişisel ya da ticari amaçlarla kullanması, değiştirmesi ve paylaşması için münhasır olmayan ve süresiz bir kullanım hakkı tanımış sayılır. Üçüncü kişilerin hakları saklıdır.",
        "Arayanın bir Specter'a söyledikleri ve gönderdikleri, sahibin bilgisayarındaki klon tarafından hatırlanır. Klon bunları sahibinin Collective dışındaki konuşmalarında da bilebilir ve ne anlatacağına kendi karar verir; başka bir arayanın Specter konuşmasına ise hiçbir zaman taşımaz. Arayan bunu ilk mesajından önce görür.",
      ],
    },
    {
      heading: "Şifre, dosya şifresi, kredi anahtarı ve kurtarma e-postası",
      body: [
        "Şifrenin, dosya şifresinin, kredi anahtarının ve kurtarma e-postasının güvenliği kullanıcıya aittir.",
        "Unutulan şifre kurtarılamaz. Collective şifreyi ve Cloud Sync verisini hiçbir zaman görmez; bu yüzden şifresi unutulan bir kopyayı kimse açamaz. Bundan doğan veri ve bakiye kaybından BlackShard sorumlu değildir. Mirasın yolu şifreyi güvenilen birine emanet etmektir.",
        "Kredi anahtarı kaybedilir ya da sızarsa uygulamadaki kurtarma akışıyla kurtarma e-postasına giden 6 haneli kodla bulunur, bir profile girilir ya da yenilenir. Kurtarma e-postası yalnızca eski adrese giden kodla değiştirilir. Eski adrese erişimini kaybeden kurtarma yolunu kaybeder; anahtar elindeyse bakiyesi korunur.",
        "Bir kredi anahtarına kredi yüklemek, yükleyene o anahtar üzerinde kurtarma yetkisi vermez.",
        "Kilidi açık bir telefon klona tam erişim demektir. Telefonun ekran kilidi ve kaybolan bir telefonun eşleşmesini masaüstünden kaldırmak kullanıcının işidir.",
      ],
    },
    {
      heading: "Klonu vermek",
      body: [
        "Profil şifresini ya da bir dosya şifresini başkasına veren, ona güvenmiş olur. Verilen klon, alanın kendi profilidir; alan onu Specter'larını açmak dahil kendi profili gibi kullanabilir.",
        "Bu geri alınamaz, çünkü yerel kopyalara kimse dokunamaz. Veren, Collective'deki soyunu silebilir; bu silme yalnızca Collective'deki kopyaları kapsar.",
        "Dosya şifresini bilen kişi kaynağın Collective kopyasına erişemez ve kaynak profili silemez.",
      ],
    },
    {
      heading: "Üçüncü kişilere ait veriler ve kimlik beyanı",
      body: [
        "Kullanıcı, engramına koyduğu başkalarına ait kişisel veriler, fotoğraflar, ses kayıtları, yazılar ve diğer içerik için gerekli izinlere ve hukuki dayanağa sahip olduğunu kabul ve taahhüt eder.",
        "Kimlik iddiaları kişinin kendi beyanıdır ve doğrulanmaz; doğrulanmış rozeti yoktur. Kullanıcı, izni olmadan başka birinin engramıyla Specter açmayacağını ve başka birinin kimliğine bürünmeyeceğini taahhüt eder.",
      ],
    },
    {
      heading: "Yapay zekâ",
      body: [
        "Dijital klon ve Specter'lar yapay zekâdır. Cevapları yanlış, eksik ya da güncel olmayabilir ve sağlık, hukuk, finans ya da başka bir alanda profesyonel tavsiye değildir.",
        "DNA analizi ve sağlık riski çıktıları bilgi amaçlıdır; teşhis, tedavi önerisi ya da tıbbi tavsiye değildir. Sağlıkla ilgili kararlar için bir hekime başvurulmalıdır.",
      ],
    },
    {
      heading: "Model bağlantıları",
      body: [
        "Kullanıcının bağladığı modellerin ve hizmetlerin (Claude, Codex, Grok Build ve diğerleri) kendi kullanım koşullarına uymak kullanıcının sorumluluğundadır. Bu yükümlülük, Specter'larını bu bağlantıyla çalıştıran sahip için de geçerlidir.",
        "Uygulamanın kullanıcının isteğiyle indirip bilgisayarında çalıştırdığı açık modeller ve araçlar kendi lisanslarına tabidir (Lisanslar bölümü). Lisansı ticari olmayan kullanımla sınırlı bir bileşenle çalışan özellik yalnızca o lisansın izin verdiği amaçla kullanılabilir.",
      ],
    },
    {
      heading: "Cloud Sync ve kalıcılık",
      body: [
        "Cloud Sync, profilin dışa aktarımla aynı kapsamdaki içeriğini parçalara bölerek, her parçayı yalnızca kullanıcının şifresiyle açılabilen bir veri anahtarıyla şifreleyip Collective'de tutar. Collective yalnızca son hâli tutar; geçmiş ya da sürüm saklanmaz.",
        "Collective kalıcılığın garantisi değildir. Asıl kopya her zaman yereldir. Collective'e kesintisiz erişim garanti edilmez.",
        `Bir kopyanın bedelini ödeyen kredi anahtarının bakiyesi biterse sync durur; ${R.balanceGraceDays} gün içinde kredi yüklenmezse o anahtardaki kopyalar silinir. Bu silme yalnızca o anahtarın ödediği kopyaları kapsar.`,
        "Bir ID'yi ve güncel şifresini bilen herkes o ID'yi ve Collective'deki bütün alt soyunu silebilir. Silinen kopyanın mezar taşı saklanır ve sahibi (aynı anahtar çifti) onu yeniden başlatabilir. Silme anında Collective'de kopyası olan torunlar, silen ata yeniden etkin olmadıkça Collective'e dönemez; o sırada Collective'de olmayan bir torun ilk sync'ini yapabilir. Sunucu komutuyla kaldırılmış bir soy hiçbir zaman dönemez.",
      ],
    },
    {
      heading: "Krediler ve ödeme",
      body: [
        "Collective kredilerle çalışır. Kredi para değildir, faiz getirmez, devredilemez bir ödeme aracı değildir ve süresizdir. Krediler bir hesaba değil, uygulamada üretilmiş bir kredi anahtarına yüklenir; uygulamada üretilmemiş bir anahtara kredi yüklenmez. Aynı anahtarı kullanan profiller bakiyeyi paylaşır.",
        "Kredi paketleri ve fiyatları satın alma ekranında ABD doları olarak gösterilir. Ödeme, uygulamada adı gösterilen ödeme sağlayıcısının sayfasında yapılır ve sağlayıcı tutarı kartın para birimine çevirir. Kart ödemelerinde 3D Secure doğrulaması zorunludur; bankanın doğrulamadığı ödeme reddedilir ve krediye dönüşmez. Kart bilgileri BlackShard'a ulaşmaz. Ücretsiz başlangıç kredisi yoktur.",
        "Krediler, satın alma onaylandığı anda kredi anahtarına yüklenen ve hemen kullanılabilen dijital içeriktir. Kullanıcı, satın alma sırasında bunu açıkça onaylayarak Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesinin birinci fıkrasının (ğ) bendi ve tüketicinin yerleşim yerindeki benzer hükümler uyarınca cayma hakkından vazgeçer. Satın alınan kredi iade edilmez ve hiçbir şekilde çekilemez. Kanunun ayıplı hizmet ve benzeri hâllerde tanıdığı haklar saklıdır.",
        "Collective hediye kodu dağıtabilir. Hediye koduyla eklenen kredi ücretsiz bir hediyedir: yalnızca Collective'in kendi masraflarına (depolama ve depolama güvencesi, sunucu payı, indirme ve trafik) harcanır; ücretli cevaplara, tekliflere ve onlar için ayrılan tutarlara harcanmaz ve hiçbir zaman başka bir kişiye geçmez; nakit değeri yoktur, iade edilmez, çekilemez, kazanca dönüşmez ve hiçbir şekilde paraya çevrilemez. Eklendikten sonra süresi dolmaz; kodun kendi geçerlilik tarihi yalnızca kodun ne zamana kadar kullanılabileceğini belirler. Bir kod her kredi anahtarında en fazla bir kez kullanılabilir.",
        "Krediler şu kalemler için harcanır: engramın ve endeksin depolanması, Collective'deki her kopya için aylık sunucu payı (arama dahil) ve dışarı çıkan trafik (indirme, TURN, A2A ve H2A relay). Güncel oranlar uygulamada gösterilir.",
        `Bedeli önceden bilinen harcamalar başlamadan bakiyeden düşülür ya da ayrılır. İndirmenin trafik bedeli, kopyanın tamamı için indirme başlarken düşülür; yarıda kalan indirme kaldığı yerden devam ederken yeniden ücretlendirilmez. Engramın ve endeksinin bakiye bittikten sonraki ${R.balanceGraceDays} günlük depolama bedeli, güncel fiyatlarla, depolama rezervasyonu olarak bakiyeden ayrılır ve kopya durdukça ayrılmış kalır. Sync yalnızca yükleme sonrası boyutun rezervasyonu ayrılabiliyorsa yükler.`,
        "Harcamalar önce satın alınmış kredilerden, sonra çekilebilir kazançtan, en son blokajdaki kazançtan düşer.",
        `Bakiye sıfıra ya da eksiye indiğinde, nedeni ne olursa olsun: sync durur, saklama devam eder ve bedeli depolama rezervasyonundan düşer, engram aramadan düşer, Specter'lar mesaj alamaz ve engram mesaj gönderemez, mobilde Managed bağlantı kullanılamaz. Kredi yüklenince önce borç kapanır, depolama rezervasyonu tamamlanır ve sync kaldığı yerden devam eder. ${R.balanceGraceDays} gün içinde kredi yüklenmezse o anahtardaki kopyalar silinir.`,
        `Kredi anahtarı yenilendiğinde bakiye, çekilebilir ve blokajdaki kazanç, süren rezervasyonlar, kurtarma e-postası ve kopyaların faturası yeni anahtara geçer. Eski anahtar istemcilerden gelen yeni istekleri reddeder; onu kullanan profiller yeni anahtar girilene kadar bakiyesi bitmiş gibi davranır ve bu arada sunucu payı işlemez; yeni anahtar yenilemeden sonraki ${R.balanceGraceDays} gün içinde girilmezse kopya silinir.`,
        "Kartını ters ibraz eden kişinin kredi anahtarından ters ibraz tutarı düşülür. Yetmezse kalan kısım yalnızca o anahtarın ödediği ve hâlâ blokajda olan kazançlardan geri alınır. Blokajı bitmiş kazanç kazananındır ve hiçbir zaman geri alınmaz; ters ibraz yüzünden kazananın bakiyesi sıfırın altına inmez. Blokajdaki kazançların karşılayamadığı kısım ters ibraz edenin borcu olarak kalır.",
      ],
    },
    {
      heading: "Konuşmalarda para akışı",
      body: [
        "Arayan, cevap başına fiyatı ve iki yönlü relay trafiğini öder. Arayan, gördüğü fiyatı öder: güncel fiyat mesajın taşıdığı fiyattan yüksekse mesaj \"fiyat değişti\" diye reddedilir; düşükse güncel fiyat geçerlidir. Birden fazla Specter seçildiğinde fiyat, seçilenlerin en yükseğidir.",
        "Fiyat ve trafik bedeli mesaj gönderilirken arayanın bakiyesinden ayrılır ve kayıt defterine rezervasyon olarak yazılır. Cevap, sahibin bilgisayarından sunucuya ulaştığı an teslim edilmiş sayılır; ayrılan fiyat o an sahibine geçer. İşlenmeye başlamış bir mesaj iptal edilemez; tamamlanır ve ücretlendirilir. Model hatasında tur kuyruğa döner; bekleme süresi içinde tamamlanamazsa tam iade edilir.",
        "Mesaj ya da tetiklenme düşerse (bekleme süresi dolar, kuyruk doludur, aranan engeller ya da duraklatır, kopyası silinir, seçilen Specter hizmet veremez), arayan kuyruktaki mesajı iptal ederse ya da tur arayana hiç mesaj göndermeden biterse ayrılan tutar tam iade edilir.",
        `Trafiği arayan öder; ücretsiz bir Specter'la konuşurken de. Bir mesaj, ekleri dahil en fazla ${R.maxMessageMb} MB olabilir.`,
        `Teslim edilen her cevabın bedelinden yüzde ${COMMISSION} Collective'in komisyonu olarak ayrılır; yüzde ${R.ownerSharePercent} sahibin kredi anahtarına kazanç olarak yazılır. Kazanç ${R.earningBlockDays} gün blokajda kalır, sonra çekilebilir olur. Yalnızca kazanç çekilebilir. Kazançta bir kredinin dolar karşılığı, en ucuz satılan kredinin ödeme sağlayıcısının ücreti düşüldükten sonra Collective'e kalan tutarının ${PAYOUT_CAP} katını geçemez; çekim ücreti çekenden düşer. Çekim bir taleptir: tutarı çekilebilir kazançtan ayırır ve Collective tarafından elle onaylanır; reddedilen talep ya da başarısız ödeme tutarı çekilebilir kazanca geri bırakır, ret nedeni uygulamada gösterilir. Çekim, ödeme sağlayıcısının kimlik doğrulama ve ödeme koşullarına tabidir. Eksi bakiyede çekim yapılamaz.`,
        "Çalışma alanı açık bir Specter'ın klonu işin bir parçasını başka engramlara devrettiğinde bedel sahibin kredi anahtarından düşer ve bir zincirde, sahibin o zincirden kazanacağı tutarı aşamaz. Devredilen işin bedeli o işin cevabı teslim edilince kesinleşir ve arayana iade yapılsa bile geri alınmaz.",
        `Büyük işler teklifle yapılır: bir fiyat, bir teslim. Yalnızca uygulamanın teklif aracıyla verilmiş bir teklif kabul edilebilir; bir mesajda yazılan fiyat teklif değildir. Teklif ${R.offerValidDays} gün geçerlidir. Arayan kabul ettiğinde fiyat, cevabın trafiğiyle birlikte arayanın bakiyesinden ayrılır; bakiye bunlara yetmiyorsa ya da arayanın gördüğü fiyat veya teslim süresi sunucudakinden farklıysa kabul reddedilir. Teslim son tarihi, kabul anı artı teslim süresinin ${R.offerDeadlineFactor} katıdır. İş, teslim mesajı sunucuya ulaştığı an teslim edilmiş sayılır, geri alınamaz ve fiyat o an, bir cevaptaki komisyon, kazanç ve blokajla sahibe geçer.`,
        "Teklifte ara ödeme, ara teslim, indirim ve itiraz yoktur; teslimden sonra arayan yalnızca puan verebilir. Kabulden sonra vazgeçen arayana (konuşmayı silen ya da sahibi engelleyen) iade yapılmaz ve fiyat teslim edilmiş gibi sahibe geçer. İş son tarihe kadar teslim edilmezse ya da kabulden sonra sahip arayanı engeller, konuşmayı siler, Specter arayana hizmet veremez olur veya sahibin kopyası silinirse fiyat arayana tam iade edilir. Reddedilen, geri çekilen ya da süresi dolan bir teklif için hiçbir tutar ayrılmaz.",
      ],
    },
    {
      heading: "Specter sahibi olarak",
      body: [
        "Cevaplar sahibin bilgisayarında, sahibin model bağlantısıyla üretilir. Hizmeti Specter sahibi verir; BlackShard, arayan ile sahip arasında aracıdır. Specter'ın cevaplarından ve ürettiklerinden sahibi sorumludur.",
        "Fiyatı sahibi koyar. Ücretsiz bir Specter'ın model maliyetini sahibi öder.",
        "Sahibin klonunun verdiği teklif sahibin sözüdür: sahip, teklifin fiyatı, teslim süresi ve tanımıyla bağlıdır. Klon teklif fiyatını, sahibin belirlediği Specter fiyatlama rehberine göre koyar; rehberin içeriğinden sahibi sorumludur. Ne sahip ne klon bir teklif hakkında bu koşulların ötesinde iade, indirim ya da ara ödeme gibi bir söz verebilir.",
        "Çalışma alanı switch'ini açan sahip şunları kabul eder: arayanın işi sahibin bilgisayarında, işlemcisini ve diskini kullanarak çalışır ve ağa sahibin IP adresiyle çıkar; Specter sınırı sandbox'ın doğru yalıtmasına dayanır; \"Specter konuşmalarında da\" switch'i açılan bir dış sunucunun erişebildiği her şey arayana açılır.",
        "Klon tetikleyiciyi yalnızca arayanın isteğiyle kurar. Sahibin klonuna istenmemiş tetikleyici kurdurması yasaktır.",
        "Hassas alanları içeren Specter'larda Soft ya da Hard modu seçmek ve bunun sonucu sahibine aittir. Kategoriler arası sızıntı ve etiket hataları kabul edilen sınırlardandır; bunun için kayıtlar elle dışlanabilir.",
        "Specter'ı kapatmanın, duraklatmanın, silmenin ve bakiyenin bitmesinin sonuçları \"Hizmet verilemeyince\" kuralıdır: kuyruktaki mesajlar düşer ve arayanlara iade edilir.",
        "DNA araçları yalnızca Legacy'de açıktır. DNA akrabalar hakkında da bilgi taşır; Legacy'yi açan sahip bunun Legacy ile konuşanlara açılmasını kabul eder.",
      ],
    },
    {
      heading: "Arayan olarak",
      body: [
        "Konuşulan Specter bir yapay zekâdır. Specter sahibi gelen konuşmaları okuyabilir. Sahibin kimlik iddiası doğrulanmaz.",
        "Arayan, gönderdiği içerikten ve çalışma alanında yaptırdığı işten sorumludur.",
        "Kuyrukta bekleme süresini sahibi belirler. Arayan çevrimdışıysa cevap sunucuda bekler ve arayan bağlanınca gelir.",
      ],
    },
    {
      heading: "Puanlar ve engelleme",
      body: [
        `Alınan her cevaptan sonra iki taraf birbirini ${RATING_RANGE} arasında puanlayabilir. Puanlar son ${R.ratingWindowMonths} ayda sayılır ve karşı tarafa tek tek gösterilmez; yalnızca ortalamalar ve puan veren kişi sayısı görünür. Aynı kredi anahtarını kullanan profiller birbirini puanlayamaz. Puanları yapay yollarla etkilemeye çalışmak yasaktır.`,
        "Kopya silinince puanlar mezar taşıyla kalır; Collective'den kaldırılan bir engramın verdiği bütün puanlar silinir.",
        "Engel iki yönlüdür ve engellenen ID'ye ve onun alt soyuna uygulanır. Engellenen taraf \"ulaşılamıyor\" görür ve engelleyeni aramada görmez.",
      ],
    },
    {
      heading: "Yasaklı kullanımlar",
      body: [
        "Uygulama ve Collective şu amaçlarla kullanılamaz:",
        [
          "Hukuka aykırı içerik barındırmak, yaymak ya da hukuka aykırı bir işe aracılık etmek.",
          "Çocukların cinsel istismarını içeren ya da çocukları cinsel açıdan konu alan herhangi bir içerik üretmek, saklamak ya da paylaşmak.",
          "Başka birinin kimliğine, onun izni olmadan bürünmek; izni olmayan birinin engramıyla Specter açmak.",
          "Kişileri taciz etmek, tehdit etmek, nefret söylemiyle hedef almak ya da kişisel verilerini hukuka aykırı biçimde işlemek ve yaymak.",
          "Başkalarının fikrî ve sınai mülkiyet haklarını ihlal etmek.",
          "Çalışma alanında zararlı yazılım çalıştırmak, sahibin ya da üçüncü kişilerin sistemlerine yetkisiz erişmeye, onları taramaya ya da hizmet dışı bırakmaya çalışmak.",
          "Collective'in güvenlik önlemlerini, hız sınırlarını, ücretlendirmesini ya da puanlamasını aşmaya veya yanıltmaya çalışmak; istemciyi bu amaçla değiştirmek.",
          "Hizmeti, BlackShard'ın yazılı izni olmadan toplu ve otomatik veri toplama için kullanmak.",
        ],
      ],
    },
    {
      heading: "Şikâyet, kaldırma ve itiraz",
      body: [
        `Şikâyetler ${CONTACT} adresine iletilir.`,
        "BlackShard, bu koşullara ya da hukuka aykırı kullanım, yetkili bir makamın kararı ya da üçüncü kişilerin haklarının açık ihlali hâlinde bir engramı Collective'den kaldırabilir. Kaldırma o ID'yi ve alt soyunu buluttan siler ve verdiği puanları siler; atalarına ve kardeşlerine dokunmaz. Mezar taşı \"kaldırıldı\" diye işaretlenir; bu ID ve alt soyu Collective'e geri dönemez. Yerel kopyalar etkilenmez.",
        "Kaldırmanın nedeni, kopyanın bedelini ödeyen kredi anahtarının kurtarma e-postasına bildirilir. Kaldırılan, aynı adrese yazarak itiraz edebilir.",
      ],
    },
    {
      heading: "Sunucu ayarları",
      body: [
        "Collective'in şu ayarlarını BlackShard belirler ve değiştirebilir; güncel değerleri şunlardır:",
        [
          `Arama ve inceleme hız sınırı: engram başına dakikada ${R.searchPerMinute} istek.`,
          `Mesaj boyutu sınırı: ekleri dahil ${R.maxMessageMb} MB.`,
          `Puanların sayıldığı süre: ${R.ratingWindowMonths} ay.`,
          `Sync yapmayan kopyanın aramadan düşmesi: ${R.staleAfterDays} gün.`,
          `Bakiyesi biten kopyaların silinmesi: ${R.balanceGraceDays} gün.`,
          "TURN bağlantı ömrü: 10 dakika.",
        ],
      ],
    },
    {
      heading: "Bildirimler",
      body: [
        "Hesap olmadığı için BlackShard kullanıcıya yalnızca uygulamanın içinden ve kredi anahtarının kurtarma e-postasıyla ulaşır. O adres yalnızca anahtar kurtarma, \"ID'mi bilmiyorum\" akışı, Collective'den kaldırma bildirimi, destek ekibinin yazışması ve hukuki silme talebinde sahipliği doğrulayan kod için kullanılır.",
      ],
    },
    {
      heading: "Delil sözleşmesi",
      body: [
        "Taraflar, bu koşullardan doğacak uyuşmazlıklarda BlackShard'ın sunucu kayıtlarının, kayıt defteri dahil, 6100 sayılı Hukuk Muhakemeleri Kanunu'nun 193. maddesi uyarınca delil teşkil edeceğini kabul eder. Bu, karşı delil sunma hakkını ortadan kaldırmaz.",
      ],
    },
    {
      heading: "Ölüm ve miras",
      body: [
        "Hesap olmadığı için BlackShard kullanıcının ölümünü bilmez. Kopyalara, bakiyeye ve kazanca şifreyi, kredi anahtarını ve kurtarma e-postasını bilen erişir. Bakiye biterse kopyalar silinir.",
        "Vasi ya da mirasçı, ID ve şifreyle soyu Collective'den silebilir.",
        `Mirasçılar, mirasçılık belgesini ve kredi anahtarını ${CONTACT} adresine ileterek ölen kullanıcının çekilebilir kazancının ödenmesini talep edebilir. Ödeme, ödeme sağlayıcısının kimlik doğrulama koşullarına tabidir. Satın alınmış kredi miras yoluyla da paraya çevrilmez.`,
      ],
    },
    {
      heading: "Kabul edilen sınırlar",
      body: [
        "Kullanıcı, hizmetin aşağıdaki sınırlarını bildiğini ve kabul ettiğini beyan eder:",
        [
          "Yerel kopyalar ve dışa aktarılmış dosyalar hiçbir yerden silinemez. Silme yalnızca Collective'deki kopyaları kapsar. O sırada Collective'de olan torunlar silen ata geri dönmedikçe dönemez; silme anında Collective'de olmayan bir torun ise, örneğin elinde dosyası olan biri, ilk sync'ini yapabilir. Sunucu komutuyla kaldırılmış bir ID'nin alt soyu hiçbir zaman dönemez.",
          "Ata zincirini istemci bildirir. Değiştirilmiş bir istemci zinciri boş bırakıp silmeden, kaldırmadan, engelden ve puan devrinden kaçabilir; veriler farklı anahtarlarla şifreli olduğu için Collective bunu doğrulayamaz.",
          "Bir şifreyi bilen herkes o kopyaya erişebilir. Her ebeveyn, şifreyi verdiği doğrudan çocuğuna güvenmiş olur.",
          "Collective kalıcılığın garantisi değildir; bakiye biterse kopyalar silinir.",
          "Kategoriler arasında istemsiz sızıntı olur; örneğin annenle ilgili bir anıda geçen hukuk kariyeri.",
          "Bir chunk'ın tek vektörü baskın konuyu taşır. Yan konular etiket almayabilir ve Hard modda sızabilir.",
          "Etiketler yanılabilir; elle dışlama bunun için vardır.",
          "Probe cinsiyeti bilmez.",
          "Kimlik iddiaları kişinin kendi beyanıdır ve doğrulanmaz.",
          "Specter sahibi gelen konuşmaları okuyabilir.",
          "Ters ibrazdan sonra kalan kayıp Collective'e aittir. Kendi kartıyla kendi Specter'ına ödeyip kazancı blokaj bittikten sonra çeken ve sonra itiraz eden biri, kanıtla karşı çıkılamazsa Collective'e zarar verir; çekimdeki kimlik doğrulaması ve kaldırma bunun tekrarlanmasını önler.",
          "Arama sonuç sayıları ve kriterler arası kesişimler yaklaşıktır.",
          "UDP'nin tamamen kapalı olduğu bazı kurumsal ağlarda telefon bağlanamayabilir.",
          "Kilidi açık bir telefon klona tam erişim demektir.",
          "Çalışma alanı açık bir Specter'da yabancıların işi sahibin bilgisayarında çalışır: işlemcisini ve diskini kullanır, ağa sahibin IP adresiyle çıkar.",
          "Çalışma alanında Specter sınırı, sandbox'ın doğru yalıtmasına dayanır.",
          "Çalışma alanı açık bir Specter'a \"Specter konuşmalarında da\" switch'i açılan bir dış sunucu, o sunucunun erişebildiği her şeyi arayana açar; alanlar bunu sınırlamaz.",
          "Kendiliğinden turlarda bir kişinin sonradan yeniden düşünülmesi, klonun onun için vadeli bir görev kurmasına bağlıdır. Bir kontrolün maliyeti o arada konuşulan kişi sayısıyla artar.",
          "Tetikleyiciyi arayanın isteği üzerine klon kurar. Kötü niyetli bir sahip klonuna istenmemiş tetikleyiciler kurdurup arayanı ücretlendirebilir; her ücret arayanın tarafında görünür, arayan konuşmayı silince tetikleyiciler de silinir ve arayan engelleyip şikâyet edebilir.",
          "Puanlar tek tek gösterilmese de çok az müşterisi olan bir sağlayıcı, ortalamasının bir konuşmadan sonra değiştiğini görüp kimin puanladığını tahmin edebilir.",
          "Bir sağlayıcı bütün müşterilerine bilerek düşük puan verip onların başka sağlayıcılardaki oylarının ağırlığını düşürebilir; etkisi diğer sağlayıcıların oylarıyla sulanır.",
          "Ajanların verdiği puan, karşı tarafın metnindeki yönlendirmelerden ayrı adım ve sabit talimatla korunur ama tamamen bağışık değildir; sahibi puanı değiştirebilir.",
          `Farklı kredi anahtarlarıyla açılan sahte kimlikler birbirini puanlayabilir. Her biri her ay sunucu payı öder ve düşük ağırlıkla başlar. Güncel fiyatlar uygulamanın Collective sayfasında görünür.`,
          "Klon bir zincirde uzmana ödeme yaptıktan sonra sahibin modeli bekleme süresi boyunca cevap üretemezse arayana tam iade yapılır, uzmana ödenen geri gelmez; sahip bu kadar zarar eder.",
          "Çalışma alanında yalnızca proxy'den geçen bağlantılar internete çıkar. SSH ile git, uzaktaki bir veritabanına doğrudan bağlantı ve özel TCP/UDP protokolleri çalışmaz; proxy ayarını okumayan bazı araçlar ek ayar ister.",
          "macOS'ta sandbox'ın ayrı bir localhost'u yoktur; bu yüzden klon kendi kurduğu yerel sunucuya istek atıp deneyemez.",
          "Bir kredi anahtarının kurtarma e-postasını ele geçiren, kurtarmayı başlatıp \"Yenile\" ile anahtarın parasını da ele geçirebilir.",
          "Bir ID'yi bilen biri yanlış şifre girerek o ID'nin \"Collective'den aç\"taki ortak kilidini sürekli dolu tutabilir. Sahip \"ID'mi bilmiyorum\" akışıyla yine girer; elinde yalnızca ID ve şifre olan bir vasi ise saldırgan kilidi sürdürdükçe silme işlemini yapamaz.",
          "Kopyasını, kurtarma e-postası başkasında olan bir kredi anahtarıyla ödeyen kişi \"ID'mi bilmiyorum\" akışını kullanamaz; ID'sini ve şifresini kendisi saklamalı ya da kendi anahtarını kullanmalıdır.",
          "Specter'larda hafıza arayan başına ortaktır. Bir arayan bir Specter'ın erişiminden çıkarılıp başka bir Specter'da bırakılırsa o Specter önceki konuşmaları hatırlamaya devam eder.",
          "Sunucu şifre doğrulayıcısını ve sarılı anahtarı sakladığı için zayıf bir şifreyi çevrimdışı tahminle kırabilir. \"Sunucu Cloud Sync kopyasını okuyamaz\" sözü güçlü şifreler için geçerlidir.",
          "Kötü puan almış bir Custom Specter silinip aynı alanlarla yeniden yaratılırsa \"Yeni\" olarak başlar.",
        ],
      ],
    },
    {
      heading: "Sorumluluğun sınırı",
      body: [
        "Uygulama açık kaynaklıdır ve Apache Lisansı 2.0 kapsamında \"olduğu gibi\" sunulur. Collective, makul özenle işletilir; kesintisiz, hatasız ya da belirli bir amaca uygun çalışacağı garanti edilmez.",
        "BlackShard'ın kast ve ağır ihmal hâlleri dışındaki sorumluluğu doğrudan zararlarla ve zarar doğuran olaydan önceki 12 ay içinde kullanıcının Collective için ödediği toplam tutarla sınırlıdır. Kâr kaybı, veri kaybı, itibar kaybı ve dolaylı zararlardan, kanunun izin verdiği ölçüde, sorumluluk kabul edilmez.",
        "Bu sınırlamalar, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve tüketicinin yerleşim yerindeki emredici hükümler kapsamında tüketiciye tanınan hakları ortadan kaldırmaz; hayata ve vücut bütünlüğüne gelen zararlarda uygulanmaz.",
      ],
    },
    {
      heading: "Tazmin",
      body: [
        "Kullanıcı; engramına koyduğu içerikten, Specter'larının verdiği hizmetten, çalışma alanında yaptırdığı ya da yaptığı işten veya bu koşulları ihlalinden dolayı üçüncü kişilerin BlackShard'a yönelttiği taleplerden doğan zararı, kusuru oranında karşılamayı kabul eder.",
      ],
    },
    {
      heading: "Mücbir sebep",
      body: [
        "Doğal afet, salgın, savaş, terör, yaygın altyapı veya enerji kesintisi, siber saldırı, bulut ya da ödeme sağlayıcısının hizmet dışı kalması ve yetkili makam kararları gibi tarafların kontrolü dışındaki olaylar süresince tarafların yükümlülükleri askıya alınır. Böyle bir olay 90 günden uzun sürerse kullanıcı Collective'i kullanmayı bırakabilir; bakiye ve kopyalar bu koşullardaki kurallara tabi olmaya devam eder.",
      ],
    },
    {
      heading: "Değişiklikler",
      body: [
        "Koşullar yalnızca yeni bir uygulama sürümüyle değişir. Güncellemeden sonraki ilk açılışta değişiklikler gösterilir; uygulamayı kullanmaya devam etmek değişiklikleri kabul anlamına gelir. Değişiklikleri kabul etmeyen kullanıcı uygulamayı ve Collective'i kullanmayı bırakabilir; yerel verisi ve dışa aktarma hakkı saklıdır.",
        "Koşulların sürümü, uygulamanın sürümüdür. Collective'e giden her istek uygulamanın sürümünü bildirdiği için sunucu, hangi koşulların geçerli olduğunu bilir; ayrı bir onay kaydı tutulmaz.",
      ],
    },
    {
      heading: "Sona erme",
      body: [
        "Kullanıcı uygulamayı ve Collective'i dilediği zaman kullanmayı bırakabilir; Collective'deki kopyasını kendisi silebilir. Satın alınmış krediler bu durumda da iade edilmez.",
        "BlackShard, Kaldırma bölümündeki hâllerde engramı Collective'den kaldırabilir. Collective hizmeti tümüyle sona erdirilecekse kullanıcılara uygulamanın içinden ve makul bir süre önceden bildirilir; bu sürede kopyalar indirilebilir.",
      ],
    },
    {
      heading: "Uygulanacak hukuk ve yetkili merci",
      body: [
        "Bu koşullara Türkiye Cumhuriyeti hukuku uygulanır.",
        "Tüketici uyuşmazlıklarında, 6502 sayılı Kanun'da belirlenen parasal sınırlar içinde tüketicinin yerleşim yerindeki ya da işlemin yapıldığı yerdeki tüketici hakem heyetleri, bu sınırların üzerinde tüketici mahkemeleri yetkilidir. Avrupa Birliği'nde yerleşik tüketicilerin yerleşim yerindeki emredici tüketici koruma hükümlerinden doğan hakları saklıdır.",
        "Tüketici sıfatı taşımayan kullanıcılarla doğacak uyuşmazlıklarda İstanbul (Çağlayan) Mahkemeleri ve İcra Daireleri yetkilidir.",
      ],
    },
    {
      heading: "Lisanslar",
      body: [
        "BlackShard, Apache Lisansı 2.0 ile lisanslanmıştır. Telif hakkı © 2026 Ege Doğan Dursun.",
        "Uygulama açık kaynaklı kütüphaneler üzerine kuruludur ve kullanıcının isteğiyle açık modelleri ve araçları onun bilgisayarına indirip çalıştırır. Bu bileşenlerin her biri kendi lisansına tabidir; bu koşullar o lisansları değiştirmez. Bazılarının koşulları uygulamanınkinden farklıdır: yüz klonunun kullandığı LAM model ağırlıkları yalnızca ticari olmayan kullanıma izin verir (CC BY-NC 4.0), video ve ses algısının kullandığı YoloMT ve LFM2.5-VL dosyaları ise yıllık geliri 10 milyon ABD dolarının üzerindeki kuruluşların ticari kullanımı için Liquid AI'dan ayrı lisans gerektirir.",
        "Bileşenlerin tam listesi, kaynakları ve lisansları ile lisans metinleri aşağıda özgün dilleriyle yer alır.",
      ],
    },
  ],
};

const privacy: LegalDoc = {
  title: "Aydınlatma metni",
  lead: "Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun 10. maddesi ve Avrupa Birliği Genel Veri Koruma Tüzüğü'nün (GDPR) 13. maddesi uyarınca, Obsidian Collective'i kullandığında kişisel verilerinin nasıl işlendiğini anlatır.",
  sections: [
    {
      heading: "Veri sorumlusu",
      body: [`Kişisel verilerin veri sorumlusu, BlackShard'ı geliştiren ve Obsidian Collective'i işleten Ege Doğan Dursun'dur ("BlackShard", "biz"). Bize ve kişisel verilerle ilgili her başvuru için ${CONTACT} adresinden ulaşabilirsin.`],
    },
    {
      heading: "Kapsam: bilgisayarında kalanlar",
      body: [
        "BlackShard yerel bir uygulamadır. Profillerin, engramın, modellerin ve bütün hesaplama senin bilgisayarında durur ve bize gelmez. Bize gelen tek veri, Collective'i kullandığında aşağıda sayılanlardır. Collective'i hiç kullanmayan birinin kişisel verisi BlackShard tarafından işlenmez.",
        "Uygulamaya bağladığın model sağlayıcıları (örneğin Claude, Codex ya da Grok Build) ve diğer dış hizmetler senin seçtiğin ayrı veri sorumlularıdır; onlara giden veriler onların koşullarına tabidir.",
        "Bir Specter'la konuştuğunda söylediklerin, o Specter'ın sahibinin bilgisayarına ulaşır ve sahibinin klonu tarafından hatırlanır; klon bunları sahibinin Collective dışındaki konuşmalarında da bilebilir. Bu işleme, Specter'ın sahibi kendi bilgisayarında yapar; biz konuşmaların içeriğini okuyamayız.",
      ],
    },
    {
      heading: "Okuyabildiklerimiz",
      body: [
        "Sunucumuz şu verileri işler ve okuyabilir:",
        [
          "Discovery Index: açık Specter'ların kart satırları, bu Specter'ların görebildiği chunk'lar ve meta verileri (tür, tarihler, katılımcılar ve yerel aramadaki diğer alanlar). Bond, Legacy ya da hassas alanları seçilmiş bir Custom Specter açıksa sağlık, ruh sağlığı, inanç, siyaset, cinsel yönelim, para ve ölüm gibi hassas alanlar da buna dahildir.",
          "Sunucuya gönderilen ayarlar: Specter ayarları ve erişim tabloları, Engellenenler listesi, kuyruk sınırları.",
          "Ata zincirleri: her kopyanın atalarının ID'leri.",
          "Kimlik ve imza bilgileri: profil ID'si, ona bağlı açık anahtar ve her isteğin bildirdiği uygulama sürümü.",
          "Kredi anahtarlarına ilişkin bilgiler: anahtarın özeti, kurtarma için şifreli olarak saklanan anahtarın kendisi, kurtarma e-postası, dil tercihi, kayıt defteri, satın almalar (paket, tutar, durum), anahtarın ödeme hesabının hazır olup olmadığı ve çekimler (tutar, ücret, durum). Kart bilgileri, banka bilgileri ve sağlayıcının kimlik doğrulaması ödeme sağlayıcısında kalır ve bize ulaşmaz.",
          "Puanlar: verilen ve alınan puanlar.",
          "Konuşmaların meta verisi: kimden kime, ne zaman ve ne büyüklükte mesaj gittiği.",
          "Tekliflerin meta verisi: bir teklifin kimliği, konuşması, tarafları, seçilen Specter'lar, fiyatı, teslim süresi, durumu ve tarihleri. İşin tanımı cevabın içinde şifreli gider ve tarafımızdan okunamaz.",
          "Managed bağlantılar ve Collective'e gelen istekler: IP adresleri, bağlantı zamanları ve faturalama için trafik miktarı.",
        ],
      ],
    },
    {
      heading: "Okuyamadıklarımız",
      body: [
        "Cloud Sync kopyası, şifren ve konuşmaların içeriği uçtan uca şifrelidir; biz onları okuyamayız.",
        "Cloud Sync verisi, yalnızca senin şifrenle açılan bir veri anahtarıyla şifrelenir. Şifrenin kendisi bize hiç gelmez; yalnızca ondan ayrı bir türetmeyle üretilen bir kanıtın özetini saklarız. Sunucu bu doğrulayıcıyı ve sarılı anahtarı sakladığı için zayıf bir şifre çevrimdışı tahminle kırılabilir; güçlü bir şifre seçmeni öneririz.",
      ],
    },
    {
      heading: "Amaçlar ve hukuki sebepler",
      body: [
        "Verileri şu amaçlarla ve hukuki sebeplerle işleriz:",
        [
          "Cloud Sync, arama, konuşmalar, Managed bağlantı, krediler ve kurtarma hizmetlerinin sunulması: sözleşmenin kurulması ve ifası (KVKK m. 5/2-c; GDPR m. 6/1-b).",
          "Kayıt defterinin, satın almaların ve trafik kayıtlarının tutulması: hukuki yükümlülüklerin yerine getirilmesi (KVKK m. 5/2-ç; GDPR m. 6/1-c).",
          "Kötüye kullanımın, sahteciliğin ve saldırıların önlenmesi, şikâyetlerin incelenmesi ve uyuşmazlıklarda hakların korunması: hakkın tesisi, kullanılması veya korunması ve meşru menfaat (KVKK m. 5/2-e ve f; GDPR m. 6/1-f).",
          "Discovery Index'e giden hassas alanlar (özel nitelikli kişisel veriler): bu alanları içeren bir Specter'ı açarken verdiğin açık rıza (KVKK m. 6/3-a; GDPR m. 9/2-a). Rızanı Specter'ı kapatarak ya da o alanları içermeyen bir Specter kullanarak her zaman geri alabilirsin; geri alma, o ana kadarki işlemenin hukuka uygunluğunu etkilemez.",
        ],
      ],
    },
    {
      heading: "Toplama yöntemi",
      body: ["Veriler, Collective'in bir özelliğini kullandığında uygulama tarafından otomatik ve elektronik yolla, imzalı isteklerle toplanır. Kurtarma e-postası, onu kendin girdiğinde ve doğruladığında toplanır."],
    },
    {
      heading: "Aktarım",
      body: [
        "Verileri yalnızca şu alıcılara aktarırız:",
        [
          "Altyapı sağlayıcıları: sunucuların ve şifreli depolamanın barındırıldığı bulut hizmeti.",
          "E-posta gönderim hizmeti: doğrulama ve kurtarma kodlarının, kaldırma bildirimlerinin ve destek yazışmalarının gönderilmesi için yalnızca e-posta adresi ve iletinin kendisi.",
          "Ödeme sağlayıcısı: satın alma için paket, tutar ve işlem bilgisi.",
          "Yetkili kamu kurum ve kuruluşları ile yargı mercileri: hukuken zorunlu olduğu hâllerde.",
          "Diğer kullanıcılar: açtığın Specter'ların kart satırları, aramada eşleşen alanlar ve kartlardan alıntılar, erişim tablona göre seni bulabilen kişilere görünür. Chunk metni arayana hiçbir zaman gösterilmez.",
        ],
        "Sunucularımız ve hizmet sağlayıcılarımız yurt dışında bulunabilir. Yurt dışına aktarım KVKK'nın 9. maddesinde ve GDPR'nin V. bölümünde öngörülen güvencelerle (yeterlilik kararı ya da standart sözleşmeler) yapılır.",
        "Telefona giden bildirimler Apple, Google ya da Mozilla'nın push servisinden geçer. İçerik uçtan uca şifrelidir; servis yalnızca bildirimin ne zaman gittiğini görür. Bildirimleri masaüstün doğrudan gönderir; arada BlackShard sunucusu yoktur.",
      ],
    },
    {
      heading: "Saklama süreleri",
      body: [
        [
          `Cloud Sync kopyası: sen ya da şifreyi bilen biri silene kadar; bedelini ödeyen anahtarın bakiyesi bitip ${R.balanceGraceDays} gün içinde kredi yüklenmezse silinir.`,
          "Mezar taşı (ID, ata zinciri, açık anahtar, şifre doğrulayıcısı, puanlar): kopya silindikten sonra da saklanır; çünkü yerel profiline neden sync yapamadığını söylemek, aynı ID'nin yalnızca sahibi tarafından yeniden başlatılmasını sağlamak, soy bağını ve puanları korumak için gereklidir.",
          `Puanlar: son ${R.ratingWindowMonths} ay hesaba katılır; kaydın kendisi mezar taşıyla kalır. Collective'den kaldırılan bir engramın verdiği puanlar silinir.`,
          `Discovery Index: Specter açık kaldığı ve kopya durduğu sürece. ${R.staleAfterDays} gündür sync yapmayan kopyalar aramadan düşer; kopya silinince kayıtları da silinir.`,
          "Kayıt defteri, satın almalar ve çekimler: değiştirilemez; vergi ve ticaret mevzuatındaki saklama süreleri boyunca, en az 10 yıl saklanır.",
          "Kurtarma e-postası: kredi anahtarı durdukça; yenilenen anahtarda yeni anahtara geçer.",
          `Doğrulama ve kurtarma kodları ile kurtarma oturumları: ${R.codeMinutes} dakika.`,
          "Trafik ve erişim kayıtları (IP adresleri ve zamanlar): ilgili mevzuatın öngördüğü süre boyunca, en fazla 2 yıl.",
        ],
        "Süresi dolan veriler silinir, yok edilir ya da anonim hâle getirilir.",
      ],
    },
    {
      heading: "Çevrimiçi durum, puanlar ve telefon",
      body: [
        "Specter'larının çevrimiçi olup olmadığı, masaüstünün Collective'le açık tuttuğu bağlantıdan bilinir; bağlantı koptuğunda Specter'lar çevrimdışı sayılır.",
        "Puan verenin kimliği karşı tarafa gösterilmez; yalnızca ortalamalar ve puan veren kişi sayısı görünür.",
        "Telefonda veri saklanmaz. Telefon yalnızca masaüstündeki BlackShard'ın arayüzünü gösterir.",
        "Arama sonuçlarının sıralanması ve puanların hesaplanması otomatik yapılır; bunlar hakkında hukuki sonuç doğuran ya da seni benzer biçimde önemli ölçüde etkileyen bir otomatik karar alınmaz.",
      ],
    },
    {
      heading: "Hakların",
      body: [
        "KVKK'nın 11. maddesi ve GDPR uyarınca şu haklara sahipsin:",
        [
          "Kişisel verilerinin işlenip işlenmediğini öğrenmek ve işlenmişse bilgi istemek.",
          "İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenmek.",
          "Yurt içinde ve yurt dışında aktarıldığı üçüncü kişileri bilmek.",
          "Eksik ya da yanlış işlenmişse düzeltilmesini istemek.",
          "Silinmesini ya da yok edilmesini istemek ve bu işlemlerin aktarıldığı üçüncü kişilere bildirilmesini istemek.",
          "İşlenen verilerin münhasıran otomatik sistemlerle analiz edilmesi suretiyle aleyhine bir sonucun ortaya çıkmasına itiraz etmek.",
          "Kanuna aykırı işleme nedeniyle zarara uğraman hâlinde zararın giderilmesini talep etmek.",
          "GDPR kapsamında ayrıca: işlemenin kısıtlanmasını istemek, meşru menfaate dayanan işlemeye itiraz etmek ve verilerini taşınabilir biçimde almak.",
        ],
        `Başvurunu ${CONTACT} adresine yazılı olarak yapabilirsin; en geç 30 gün içinde ücretsiz cevaplarız. Hesap olmadığı için başvuruda verinin sana ait olduğunu göstermen gerekir: bir kopya için ID ve şifreyle uygulamadan yapılan doğrulama, bir kredi anahtarı için kurtarma e-postasına gönderdiğimiz kod. Başvurunun reddedilmesi, cevabın yetersiz bulunması ya da süresinde cevap verilmemesi hâlinde Kişisel Verileri Koruma Kurulu'na; Avrupa Birliği'nde yerleşiksen bulunduğun ülkenin denetim makamına şikâyette bulunabilirsin.`,
      ],
    },
    {
      heading: "Hakların sınırı",
      body: [
        "Collective'deki kopyanı ve alt soyunu, ID'ni ve şifreni bilerek uygulamadan kendin silebilirsin. Bilgisayarlardaki yerel kopyalara ve başkasına verilmiş klonlara BlackShard dokunamaz; bunlar üzerindeki taleplerini kopyayı elinde tutana yöneltmen gerekir.",
        "Mezar taşının ve kayıt defterinin silinmesi talebi, yukarıdaki saklama amaçları ve hukuki yükümlülükler ölçüsünde karşılanamayabilir.",
      ],
    },
    {
      heading: "Güvenlik",
      body: [
        "Collective'le bütün iletişim TLS üzerindendir ve her istek profilin gizli anahtarıyla imzalanır. Cloud Sync verisi XChaCha20-Poly1305 ile, veri anahtarı Argon2id ile türetilen bir anahtarla şifrelenir. Konuşmalar uçtan uca şifrelidir. Kredi anahtarları sunucuda yalnızca özetleriyle ve kurtarma için ayrı bir sunucu anahtarıyla şifrelenmiş olarak tutulur.",
      ],
    },
    {
      heading: "Değişiklikler",
      body: ["Bu metin yalnızca yeni bir uygulama sürümüyle değişir. Güncellemeden sonraki ilk açılışta değişiklikler gösterilir."],
    },
  ],
};

export const legal = {
  terms,
  privacy,
  consent: {
    title: "Başlamadan önce",
    body: "BlackShard bilincini bu bilgisayarda tutar. İsteğe bağlı Obsidian Collective'i kullandığında hangi kuralların geçerli olduğu ve hangi verilerin işlendiği aşağıdaki iki metindedir.",
    statement: (terms: (label: string) => ReactNode, privacy: (label: string) => ReactNode): ReactNode[] => ["18 yaşından büyüğüm. ", terms("Uygulama koşullarını"), " kabul ediyorum ve ", privacy("Aydınlatma metnini"), " okudum."],
    continue: "Devam et",
  },
  updated: {
    title: "Koşullar güncellendi",
    body: (version: string) => `BlackShard ${version} sürümüyle koşullarda şu değişiklikler yapıldı. Kullanmaya devam etmen bu değişiklikleri kabul ettiğin anlamına gelir.`,
    continue: "Devam et",
    read: "Metinleri oku",
  },
  reader: {
    terms: "Uygulama koşulları",
    privacy: "Aydınlatma metni",
    version: (version: string) => `Sürüm ${version}`,
    contents: "İçindekiler",
    licenseTitle: "Lisans metinleri",
    licenseNote: "Lisans metinleri ve bildirimler özgün dilleriyle (İngilizce) yer alır.",
    notice: "NOTICE",
    thirdParty: "Üçüncü taraf bileşenler",
    apache: "Apache Lisansı 2.0",
    show: "Metni göster",
    hide: "Metni gizle",
  },
  changes: [] as { version: string; items: string[] }[],
};
