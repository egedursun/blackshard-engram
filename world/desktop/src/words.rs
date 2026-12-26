use std::sync::atomic::{AtomicU8, Ordering};

use engram_world_server::rules::DAILY_BACKUP;
use engram_world_server::text::{text, Code};

use crate::server::{Failure, PORT_ENV};
use crate::updater::UpdateFailure;

static CHOSEN: AtomicU8 = AtomicU8::new(0);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    Tr,
    En,
}

impl Lang {
    pub fn of(locale: Option<&str>) -> Lang {
        match locale.map(|l| l.trim().to_ascii_lowercase()) {
            Some(l) if l == "tr" || l.starts_with("tr-") || l.starts_with("tr_") => Lang::Tr,
            _ => Lang::En,
        }
    }

    pub fn current() -> Lang {
        Lang::chosen().unwrap_or_else(Lang::system)
    }

    pub fn system() -> Lang {
        Lang::from_locales(sys_locale::get_locales().collect::<Vec<_>>().iter().map(String::as_str))
    }

    pub fn parse(value: &str) -> Option<Lang> {
        match value.trim() {
            "tr" => Some(Lang::Tr),
            "en" => Some(Lang::En),
            _ => None,
        }
    }

    pub fn chosen() -> Option<Lang> {
        match CHOSEN.load(Ordering::SeqCst) {
            1 => Some(Lang::Tr),
            2 => Some(Lang::En),
            _ => None,
        }
    }

    pub fn choose(lang: Option<Lang>) {
        let code = match lang {
            Some(Lang::Tr) => 1,
            Some(Lang::En) => 2,
            None => 0,
        };
        CHOSEN.store(code, Ordering::SeqCst);
    }

    pub fn from_locales<'a>(locales: impl IntoIterator<Item = &'a str>) -> Lang {
        for locale in locales {
            let l = locale.trim().to_ascii_lowercase();
            if l == "tr" || l.starts_with("tr-") || l.starts_with("tr_") {
                return Lang::Tr;
            }
            if l == "en" || l.starts_with("en-") || l.starts_with("en_") {
                return Lang::En;
            }
        }
        Lang::En
    }

    pub fn headline(self, failure: &Failure) -> &'static str {
        match (self, failure) {
            (Lang::Tr, Failure::Port(_)) => "Port ayarı geçersiz",
            (Lang::En, Failure::Port(_)) => "The port setting is not valid",
            (Lang::Tr, Failure::Privileged(_)) => "Bu port kullanılamaz",
            (Lang::En, Failure::Privileged(_)) => "This port cannot be used",
            (Lang::Tr, Failure::Busy(_)) => "Port kullanımda",
            (Lang::En, Failure::Busy(_)) => "The port is in use",
            (Lang::Tr, Failure::Listen(_)) => "Sunucu başlatılamadı",
            (Lang::En, Failure::Listen(_)) => "The server could not start",
            (Lang::Tr, Failure::Storage(_)) => "Veri klasörü kullanılamıyor",
            (Lang::En, Failure::Storage(_)) => "The data folder cannot be used",
            (Lang::Tr, Failure::Keychain(_)) => "Anahtar deposu açılamadı",
            (Lang::En, Failure::Keychain(_)) => "The keychain could not be opened",
            (Lang::Tr, Failure::Newer { .. }) => "Bu veriler daha yeni bir Engram World'e ait",
            (Lang::En, Failure::Newer { .. }) => "This data comes from a newer Engram World",
            (Lang::Tr, Failure::DiskFull) => "Diskte yer kalmadı",
            (Lang::En, Failure::DiskFull) => "The disk is full",
            (Lang::Tr, Failure::Denied(_)) => "Veri klasörü kullanılamıyor",
            (Lang::En, Failure::Denied(_)) => "The data folder cannot be used",
            (Lang::Tr, Failure::Damaged(_)) => "Evren veritabanı okunamıyor",
            (Lang::En, Failure::Damaged(_)) => "The world database cannot be read",
        }
    }

    pub fn refusal(self, failure: &Failure, log: &std::path::Path) -> String {
        let text = self.failure(failure);
        let lost = matches!(failure, Failure::Keychain(detail) if *detail == engram_world_server::vault::lost());
        if lost || !matches!(failure, Failure::Listen(_) | Failure::Storage(_) | Failure::Keychain(_)) {
            return text;
        }
        let log = log.display();
        match self {
            Lang::Tr => format!("{text}\nEngram World'ü yeniden açmayı dene. Sorun sürerse ayrıntılar günlük dosyasında: {log}"),
            Lang::En => format!("{text}\nTry opening Engram World again. If it keeps happening, the details are in the log file: {log}"),
        }
    }

    pub fn already_running(self, port: u16) -> String {
        match self {
            Lang::Tr => format!("Bu bilgisayarda {port} portunda zaten bir Engram World çalışıyor. Onu açabilir, kapattıktan sonra yeniden deneyebilir ya da {PORT_ENV} ile başka bir port seçebilirsin."),
            Lang::En => format!("An Engram World is already running on port {port} on this computer. You can open it, try again after closing it, or choose another port with {PORT_ENV}."),
        }
    }

    pub fn open_running(self) -> &'static str {
        match self {
            Lang::Tr => "Çalışanı aç",
            Lang::En => "Open it",
        }
    }

    pub fn retry(self) -> &'static str {
        match self {
            Lang::Tr => "Yeniden dene",
            Lang::En => "Try again",
        }
    }

    pub fn close_title(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World arka planda çalışıyor",
            Lang::En => "Engram World keeps running in the background",
        }
    }

    pub fn close_body(self, macos: bool) -> &'static str {
        match (self, macos) {
            (Lang::Tr, true) => "Pencereyi kapattın, ekran kapandı ve evren 30 saniye içinde kriyoya geçecek. Sunucu çalışmayı sürdürüyor: BlackShard'dan gelen işler kaydedilir, öteki kişiler tarayıcıdan bağlanabilir. Yeniden açmak için Dock'taki ya da menü çubuğundaki Engram World simgesini kullan; tamamen kapatmak için menü çubuğundaki simgeden Çık'ı seç.",
            (Lang::En, true) => "You closed the window: the screen is closed and the world goes into cryo within 30 seconds. The server keeps running, so work from BlackShard is recorded and other people can still connect from a browser. To open it again, use the Engram World icon in the Dock or the menu bar; to quit completely, choose Quit from the menu bar icon.",
            (Lang::Tr, false) => "Pencereyi kapattın, ekran kapandı ve evren 30 saniye içinde kriyoya geçecek. Sunucu çalışmayı sürdürüyor: BlackShard'dan gelen işler kaydedilir, öteki kişiler tarayıcıdan bağlanabilir. Yeniden açmak için sistem tepsisindeki Engram World simgesini kullan; tamamen kapatmak için oradan Çık'ı seç.",
            (Lang::En, false) => "You closed the window: the screen is closed and the world goes into cryo within 30 seconds. The server keeps running, so work from BlackShard is recorded and other people can still connect from a browser. To open it again, use the Engram World icon in the system tray; to quit completely, choose Quit there.",
        }
    }

    pub fn quit_title(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World'den çıkılsın mı?",
            Lang::En => "Quit Engram World?",
        }
    }

    pub fn quit_body(self, running: usize) -> String {
        match self {
            Lang::Tr => format!("Şu anda {running} iş sürüyor. Çıkarsan sunucu durur, bu işlerin evrendeki adımları kaydedilmez ve kimse bu bilgisayardaki evrene bağlanamaz. İşlerin kendisi BlackShard'da sürer."),
            Lang::En => format!("{running} {} running right now. If you quit, the server stops, the world no longer records their steps and nobody can connect to this computer's world. The work itself goes on in BlackShard.", if running == 1 { "job is" } else { "jobs are" }),
        }
    }

    pub fn quit_action(self) -> &'static str {
        match self {
            Lang::Tr => "Yine de çık",
            Lang::En => "Quit anyway",
        }
    }

    pub fn cancel(self) -> &'static str {
        match self {
            Lang::Tr => "Vazgeç",
            Lang::En => "Cancel",
        }
    }

    pub fn status(self, open_worlds: usize, running_jobs: usize) -> String {
        match (self, open_worlds, running_jobs) {
            (Lang::Tr, 0, 0) => "Sunucu çalışıyor, açık evren yok".into(),
            (Lang::En, 0, 0) => "Server running, no world open".into(),
            (Lang::Tr, w, 0) => format!("{w} evren açık"),
            (Lang::En, 1, 0) => "1 world open".into(),
            (Lang::En, w, 0) => format!("{w} worlds open"),
            (Lang::Tr, w, j) => format!("{w} evren açık, {j} iş sürüyor"),
            (Lang::En, w, j) => format!(
                "{w} {} open, {j} {} running",
                if w == 1 { "world" } else { "worlds" },
                if j == 1 { "job" } else { "jobs" }
            ),
        }
    }

    pub fn about(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World hakkında",
            Lang::En => "About Engram World",
        }
    }

    pub fn about_body(self, version: &str) -> String {
        match self {
            Lang::Tr => format!("Engram World {version}\nBir BlackShard engramının yaşadığı ve çalıştığı istasyon.\n\nTelif hakkı © 2026 Ege Dogan Dursun.\nApache Lisansı 2.0 ile lisanslanmıştır. Kullanılan açık kaynak bileşenlerin bildirimleri uygulamayla birlikte gelir."),
            Lang::En => format!("Engram World {version}\nThe station where a BlackShard engram lives and works.\n\nCopyright © 2026 Ege Dogan Dursun.\nLicensed under the Apache License 2.0. The notices of the open-source components it uses ship with the app."),
        }
    }

    pub fn licences(self) -> &'static str {
        match self {
            Lang::Tr => "Lisansları göster",
            Lang::En => "Show licences",
        }
    }

    pub fn open_logs(self) -> &'static str {
        match self {
            Lang::Tr => "Günlükleri göster",
            Lang::En => "Show logs",
        }
    }

    pub fn reveal(self, macos: bool) -> &'static str {
        match (self, macos) {
            (Lang::Tr, true) => "Finder'da göster",
            (Lang::En, true) => "Show in Finder",
            (Lang::Tr, false) => "Klasörde göster",
            (Lang::En, false) => "Show in folder",
        }
    }

    pub fn saved_hint(self, name: &str, macos: bool) -> String {
        match self {
            Lang::Tr => format!("{} Tıkla: {}.", self.saved(name), self.reveal(macos)),
            Lang::En => format!("{} Click: {}.", self.saved(name), self.reveal(macos)),
        }
    }

    pub fn saved_title(self) -> &'static str {
        match self {
            Lang::Tr => "İndirme tamamlandı",
            Lang::En => "Download finished",
        }
    }

    pub fn notice_title(self, engram: &str, kind: crate::notices::Kind) -> String {
        let engram = engram.trim();
        if !engram.is_empty() {
            return engram.to_string();
        }
        match (self, kind) {
            (Lang::Tr, crate::notices::Kind::Wrote) => "Ajan yazdı".into(),
            (Lang::En, crate::notices::Kind::Wrote) => "The agent wrote".into(),
            _ => crate::shell::TITLE.into(),
        }
    }

    pub fn notice_body(self, kind: crate::notices::Kind, title: Option<&str>, body: &str) -> String {
        use crate::notices::Kind;
        match (self, kind, title.map(str::trim).filter(|t| !t.is_empty())) {
            (Lang::Tr, Kind::Trigger, Some(t)) => format!("\u{201c}{t}\u{201d} tetikleyicisi: {body}"),
            (Lang::En, Kind::Trigger, Some(t)) => format!("Trigger \u{201c}{t}\u{201d}: {body}"),
            (Lang::Tr, Kind::Trigger, None) => format!("Tetikleyici: {body}"),
            (Lang::En, Kind::Trigger, None) => format!("Trigger: {body}"),
            (Lang::Tr, Kind::Robots, _) => format!("Robotlar raporladı: {body}"),
            (Lang::En, Kind::Robots, _) => format!("The robots reported: {body}"),
            _ => body.to_string(),
        }
    }

    pub fn approval_waiting(self, tool: &str) -> String {
        match self {
            Lang::Tr => format!("Onay bekliyor: {tool}"),
            Lang::En => format!("Waiting for approval: {tool}"),
        }
    }

    pub fn keychain_missing_title(self) -> &'static str {
        match self {
            Lang::Tr => "Anahtar deposu bulunamadı",
            Lang::En => "No keychain found",
        }
    }

    pub fn keychain_missing_body(self) -> &'static str {
        match self {
            Lang::Tr => "Bu bilgisayarda bir anahtar deposu (Secret Service) çalışmıyor. Engram World API anahtarlarını yalnızca uygulama açıkken tutar; her açılışta yeniden girmen gerekir. Kalıcı saklamak için GNOME Keyring ya da KWallet gibi bir anahtar deposu kur.",
            Lang::En => "No keychain (Secret Service) is running on this computer. Engram World keeps API keys only while the app is open, so you will sign in again each time. Install a keychain such as GNOME Keyring or KWallet to keep them.",
        }
    }

    pub fn menu(self) -> MenuWords {
        match self {
            Lang::Tr => MenuWords {
                services: "Servisler",
                hide: "Engram World'ü gizle",
                hide_others: "Diğerlerini gizle",
                show_all: "Tümünü göster",
                quit: "Engram World'den çık",
                edit: "Düzen",
                undo: "Geri al",
                redo: "Yinele",
                cut: "Kes",
                copy: "Kopyala",
                paste: "Yapıştır",
                select_all: "Tümünü seç",
                view: "Görünüm",
                fullscreen: "Tam ekran",
                window: "Pencere",
                minimize: "Küçült",
                zoom: "Büyüt",
                close_window: "Pencereyi kapat",
            },
            Lang::En => MenuWords {
                services: "Services",
                hide: "Hide Engram World",
                hide_others: "Hide Others",
                show_all: "Show All",
                quit: "Quit Engram World",
                edit: "Edit",
                undo: "Undo",
                redo: "Redo",
                cut: "Cut",
                copy: "Copy",
                paste: "Paste",
                select_all: "Select All",
                view: "View",
                fullscreen: "Enter Full Screen",
                window: "Window",
                minimize: "Minimize",
                zoom: "Zoom",
                close_window: "Close Window",
            },
        }
    }

    pub fn open(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World'ü aç",
            Lang::En => "Open Engram World",
        }
    }

    pub fn quit(self) -> &'static str {
        match self {
            Lang::Tr => "Çık",
            Lang::En => "Quit",
        }
    }

    pub fn update_title(self) -> &'static str {
        match self {
            Lang::Tr => "Yeni bir Engram World sürümü var",
            Lang::En => "A new version of Engram World is out",
        }
    }

    pub fn update_body(self, version: &str, current: &str, notes: Option<&str>) -> String {
        let body = match self {
            Lang::Tr => format!("Engram World {version} çıktı (sende {current} var). İndirilir ve imzası doğrulanır; kurulunca uygulama yeniden başlar: sunucu kısa bir süre durur, evren kapanıp yeniden açılır."),
            Lang::En => format!("Engram World {version} is out (you have {current}). It is downloaded and its signature checked; installing restarts the app: the server stops for a moment and the world closes and opens again."),
        };
        let notes = notes.map(crate::plain::plain).filter(|n| !n.trim().is_empty());
        match (self, notes) {
            (Lang::Tr, Some(notes)) => format!("{body}\n\nNeler değişti: {notes}"),
            (Lang::En, Some(notes)) => format!("{body}\n\nWhat's new: {notes}"),
            (_, None) => body,
        }
    }

    pub fn update_install(self) -> &'static str {
        match self {
            Lang::Tr => "Kur ve yeniden başlat",
            Lang::En => "Install and restart",
        }
    }

    pub fn update_downloading(self) -> &'static str {
        match self {
            Lang::Tr => "Güncelleme indiriliyor. İmzası doğrulanıp kurulunca Engram World yeniden başlar.",
            Lang::En => "Downloading the update. Once its signature is checked and it is installed, Engram World restarts.",
        }
    }

    pub fn update_later(self) -> &'static str {
        match self {
            Lang::Tr => "Sonra",
            Lang::En => "Later",
        }
    }

    pub fn update_check(self) -> &'static str {
        match self {
            Lang::Tr => "Güncellemeleri denetle…",
            Lang::En => "Check for Updates…",
        }
    }

    pub fn updates_title(self) -> &'static str {
        match self {
            Lang::Tr => "Güncellemeler",
            Lang::En => "Updates",
        }
    }

    pub fn update_current(self, version: &str) -> String {
        match self {
            Lang::Tr => format!("Engram World {version} güncel."),
            Lang::En => format!("Engram World {version} is up to date."),
        }
    }

    pub fn update_off(self) -> &'static str {
        match self {
            Lang::Tr => "Bu derlemede güncelleme adresi yok; geliştirici sürümleri kendiliğinden güncellenmez.",
            Lang::En => "This build has no update address; developer builds don't update themselves.",
        }
    }

    pub fn update_busy(self) -> &'static str {
        match self {
            Lang::Tr => "Bir güncelleme zaten denetleniyor ya da kuruluyor. Bitince haber verilir.",
            Lang::En => "An update is already being checked or installed. You'll be told when it's done.",
        }
    }

    pub fn update_check_failed_title(self) -> &'static str {
        match self {
            Lang::Tr => "Güncellemeler denetlenemedi",
            Lang::En => "Couldn't check for updates",
        }
    }

    pub fn update_failed_title(self) -> &'static str {
        match self {
            Lang::Tr => "Güncelleme kurulamadı",
            Lang::En => "The update couldn't be installed",
        }
    }

    pub fn update_failure(self, failure: UpdateFailure) -> &'static str {
        match (self, failure) {
            (Lang::Tr, UpdateFailure::Offline) => "Güncelleme sunucusuna ulaşılamadı. İnternet bağlantını kontrol edip yeniden dene.",
            (Lang::En, UpdateFailure::Offline) => "The update server couldn't be reached. Check your internet connection and try again.",
            (Lang::Tr, UpdateFailure::Server) => "Güncelleme bilgisi okunamadı. Sunucu şu an yanıt vermiyor olabilir; biraz sonra yeniden dene.",
            (Lang::En, UpdateFailure::Server) => {
                "The update information couldn't be read. The server may not be answering right now; try again a little later."
            }
            (Lang::Tr, UpdateFailure::Signature) => "İndirilen güncellemenin imzası doğrulanamadı, bu yüzden kurulmadı.",
            (Lang::En, UpdateFailure::Signature) => "The downloaded update's signature couldn't be verified, so it wasn't installed.",
            (Lang::Tr, UpdateFailure::Disk) => "Diskte güncelleme için yeterli yer yok. Biraz yer açıp yeniden dene.",
            (Lang::En, UpdateFailure::Disk) => "There isn't enough disk space for the update. Free up some space and try again.",
            (Lang::Tr, UpdateFailure::Install) => "Kurulum tamamlanamadı. Engram World'ü kapatıp yeniden aç; olmazsa yeni sürümü indirme sayfasından kur.",
            (Lang::En, UpdateFailure::Install) => {
                "Installing didn't finish. Quit and reopen Engram World; if that doesn't help, install the new version from the download page."
            }
        }
    }

    pub fn update_failed(self, failure: UpdateFailure) -> String {
        match self {
            Lang::Tr => format!("{} Engram World olduğu gibi çalışmaya devam ediyor.", self.update_failure(failure)),
            Lang::En => format!("{} Engram World keeps running as it is.", self.update_failure(failure)),
        }
    }

    pub fn saved(self, name: &str) -> String {
        match self {
            Lang::Tr => format!("\u{201c}{name}\u{201d} İndirilenler klasörüne kaydedildi."),
            Lang::En => format!("\u{201c}{name}\u{201d} was saved to your Downloads folder."),
        }
    }

    pub fn not_saved(self, name: &str) -> String {
        match self {
            Lang::Tr => format!("\u{201c}{name}\u{201d} indirilemedi."),
            Lang::En => format!("\u{201c}{name}\u{201d} could not be downloaded."),
        }
    }

    pub fn ok(self) -> &'static str {
        match self {
            Lang::Tr => "Tamam",
            Lang::En => "OK",
        }
    }

    pub fn failure(self, failure: &Failure) -> String {
        let pick = |code: Code| {
            let t = text(code);
            match self {
                Lang::Tr => t.tr,
                Lang::En => t.en,
            }
        };
        match (self, failure) {
            (Lang::Tr, Failure::Port(value)) => format!(
                "{PORT_ENV} değeri \u{201c}{value}\u{201d} geçerli bir port değil. 1024 ile 65535 arasında bir sayı yaz ya da değişkeni kaldır, o zaman varsayılan port kullanılır."
            ),
            (Lang::En, Failure::Port(value)) => format!(
                "{PORT_ENV} is set to \u{201c}{value}\u{201d}, which is not a valid port. Use a number from 1024 to 65535, or unset it to use the default port."
            ),
            (Lang::Tr, Failure::Privileged(port)) => format!(
                "{PORT_ENV} değeri {port}. 1024'ün altındaki portlar yönetici hakkı ister ve başka hizmetlere ayrılmıştır. 1024 ile 65535 arasında bir port seç ya da değişkeni kaldır, o zaman varsayılan port kullanılır."
            ),
            (Lang::En, Failure::Privileged(port)) => format!(
                "{PORT_ENV} is set to {port}. Ports below 1024 need administrator rights and belong to other services. Choose a port from 1024 to 65535, or unset it to use the default port."
            ),
            (Lang::Tr, Failure::Busy(port)) => format!(
                "Engram World sunucusu {port} portunu açamadı, port kullanımda. Başka bir Engram World sunucusu çalışıyorsa onu kapat ya da {PORT_ENV} ile başka bir port seç."
            ),
            (Lang::En, Failure::Busy(port)) => format!(
                "The Engram World server could not open port {port}: it is in use. If another Engram World server is running, stop it or choose another port with {PORT_ENV}."
            ),
            (_, Failure::Listen(_)) => pick(Code::Internal),
            (_, Failure::Storage(_)) => pick(Code::Storage),
            (_, Failure::Keychain(detail)) if *detail == engram_world_server::vault::lost() => format!("{}\n{}", pick(Code::Keychain), pick(Code::KeychainLost)),
            (_, Failure::Keychain(_)) => pick(Code::Keychain),
            (_, Failure::Newer { found, known }) => {
                let (found, known) = (found.to_string(), known.to_string());
                engram_world_server::text::fill(&pick(Code::DatabaseNewer), &[("found", found.as_str()), ("known", known.as_str())])
            }
            (Lang::Tr, Failure::DiskFull) => "Engram World verilerini kaydedemiyor, çünkü diskte yer kalmadı. Biraz yer açıp Engram World'ü yeniden aç; kayıtların olduğu gibi duruyor.".into(),
            (Lang::En, Failure::DiskFull) => "Engram World can't save its data because the disk is full. Free up some space and open Engram World again; your records are untouched.".into(),
            (Lang::Tr, Failure::Denied(dir)) => format!("Engram World veri klasörüne yazamıyor: {}. Klasörün senin kullanıcına ait ve yazılabilir olduğunu denetle, sonra Engram World'ü yeniden aç.", dir.display()),
            (Lang::En, Failure::Denied(dir)) => format!("Engram World can't write to its data folder: {}. Check that the folder belongs to your user and can be written to, then open Engram World again.", dir.display()),
            (Lang::Tr, Failure::Damaged(dir)) => format!("world.db bozulmuş görünüyor; üzerine yazılmasın diye açılmadı. Engram World kapalıyken veri klasöründeki world.db'yi kenara taşı ve bir yedeğini (world.db.{DAILY_BACKUP} ya da world.db.v*.bak) world.db adıyla yerine koy. Veri klasörü: {}", dir.display()),
            (Lang::En, Failure::Damaged(dir)) => format!("world.db looks damaged, so it was not opened and nothing was written over it. With Engram World closed, move world.db in the data folder aside and put one of its backups (world.db.{DAILY_BACKUP} or world.db.v*.bak) in its place under the name world.db. Data folder: {}", dir.display()),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MenuWords {
    pub services: &'static str,
    pub hide: &'static str,
    pub hide_others: &'static str,
    pub show_all: &'static str,
    pub quit: &'static str,
    pub edit: &'static str,
    pub undo: &'static str,
    pub redo: &'static str,
    pub cut: &'static str,
    pub copy: &'static str,
    pub paste: &'static str,
    pub select_all: &'static str,
    pub view: &'static str,
    pub fullscreen: &'static str,
    pub window: &'static str,
    pub minimize: &'static str,
    pub zoom: &'static str,
    pub close_window: &'static str,
}

impl MenuWords {
    pub fn all(&self) -> [&'static str; 18] {
        [
            self.services,
            self.hide,
            self.hide_others,
            self.show_all,
            self.quit,
            self.edit,
            self.undo,
            self.redo,
            self.cut,
            self.copy,
            self.paste,
            self.select_all,
            self.view,
            self.fullscreen,
            self.window,
            self.minimize,
            self.zoom,
            self.close_window,
        ]
    }
}
