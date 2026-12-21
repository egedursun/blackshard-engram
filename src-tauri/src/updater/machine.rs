use serde::{Deserialize, Serialize};

use super::source::{Managed, Source};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    Idle,
    Off,
    Checking,
    Current,
    Available,
    Downloading,
    Ready,
    Installing,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    Offline,
    Server,
    Signature,
    Disk,
    Install,
    Address,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Job {
    Engrave,
    Download,
    Clone,
    Import,
    Generation,
    Dna,
    Sync,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub current: String,
    pub phase: Phase,
    pub managed: Managed,
    pub self_update: bool,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub page: Option<String>,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub last_check: Option<i64>,
    pub failure: Option<Failure>,
    pub asked: bool,
    pub deferred: bool,
    pub waiting: Option<Job>,
    pub install_when_ready: bool,
}

#[derive(Debug, Clone)]
pub struct Machine {
    status: Status,
    page: Option<String>,
}

impl Machine {
    pub fn new(current: &str, source: &Source, self_update: bool, last_check: Option<i64>) -> Machine {
        let (phase, failure) = match source {
            Source::Off | Source::Unconfigured => (Phase::Off, None),
            Source::Invalid => (Phase::Failed, Some(Failure::Address)),
            _ => (Phase::Idle, None),
        };
        Machine {
            status: Status {
                current: current.to_string(),
                phase,
                managed: source.managed(),
                self_update,
                version: None,
                notes: None,
                page: None,
                downloaded: 0,
                total: None,
                last_check,
                failure,
                asked: false,
                deferred: false,
                waiting: None,
                install_when_ready: false,
            },
            page: source.page(),
        }
    }

    pub fn status(&self) -> Status {
        self.status.clone()
    }

    pub fn phase(&self) -> Phase {
        self.status.phase
    }

    pub fn begin(&mut self, asked: bool) -> bool {
        let s = &mut self.status;
        match s.phase {
            Phase::Off => false,
            Phase::Failed if s.failure == Some(Failure::Address) => {
                s.asked |= asked;
                false
            }
            Phase::Checking | Phase::Downloading | Phase::Installing => {
                s.asked |= asked;
                false
            }
            Phase::Ready => {
                if asked {
                    s.deferred = false;
                }
                false
            }
            _ => {
                s.phase = Phase::Checking;
                s.asked = asked;
                s.failure = None;
                true
            }
        }
    }

    pub fn nothing_new(&mut self, at: i64) {
        let s = &mut self.status;
        s.phase = Phase::Current;
        s.last_check = Some(at);
        s.version = None;
        s.notes = None;
        s.page = None;
        s.install_when_ready = false;
    }

    pub fn found(&mut self, version: &str, notes: Option<String>, at: i64) {
        let s = &mut self.status;
        if s.version.as_deref() != Some(version) {
            s.deferred = false;
        }
        s.last_check = Some(at);
        s.version = Some(version.to_string());
        s.notes = notes.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        s.page = self.page.clone();
        s.downloaded = 0;
        s.total = None;
        s.phase = if s.self_update { Phase::Downloading } else { Phase::Available };
    }

    pub fn progress(&mut self, chunk: u64, total: Option<u64>) {
        let s = &mut self.status;
        s.downloaded = s.downloaded.saturating_add(chunk);
        s.total = total.or(s.total);
    }

    pub fn ready(&mut self) {
        let s = &mut self.status;
        s.phase = Phase::Ready;
        s.failure = None;
        if let Some(total) = s.total {
            s.downloaded = total;
        }
    }

    pub fn failed(&mut self, failure: Failure) {
        let s = &mut self.status;
        s.phase = Phase::Failed;
        s.failure = Some(failure);
    }

    pub fn defer(&mut self) {
        if matches!(self.status.phase, Phase::Ready | Phase::Available) {
            self.status.deferred = true;
            self.status.install_when_ready = false;
        }
    }

    pub fn want_install(&mut self) {
        self.status.install_when_ready = true;
        self.status.deferred = false;
    }

    pub fn wait_for(&mut self, job: Option<Job>) -> bool {
        let changed = self.status.waiting != job;
        self.status.waiting = job;
        changed
    }

    pub fn installing(&mut self) -> bool {
        if self.status.phase != Phase::Ready || self.status.waiting.is_some() {
            return false;
        }
        self.status.phase = Phase::Installing;
        self.status.deferred = false;
        self.status.failure = None;
        true
    }

    pub fn install_failed(&mut self, failure: Failure) {
        let s = &mut self.status;
        s.phase = if failure == Failure::Signature { Phase::Failed } else { Phase::Ready };
        s.failure = Some(failure);
        s.asked = true;
        s.install_when_ready = false;
    }

    pub fn install_now(&self) -> bool {
        self.status.phase == Phase::Ready && self.status.install_when_ready && self.status.waiting.is_none()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FEED: &str = "https://github.com/egedursun/blackshard-engram/releases/latest/download/latest.json";

    fn official(self_update: bool) -> Machine {
        Machine::new("0.5.0", &Source::Default(FEED.into()), self_update, None)
    }

    #[test]
    fn switched_off_and_unconfigured_builds_never_check() {
        let mut off = Machine::new("0.5.0", &Source::Off, true, None);
        assert_eq!(off.phase(), Phase::Off);
        assert_eq!(off.status().managed, Managed::Off);
        assert!(!off.begin(true));
        let mut none = Machine::new("0.5.0", &Source::Unconfigured, true, None);
        assert!(!none.begin(false));
        assert_eq!(none.status().managed, Managed::Unconfigured);
    }

    #[test]
    fn an_invalid_organization_address_is_explained_only_when_asked() {
        let mut machine = Machine::new("0.5.0", &Source::Invalid, true, None);
        assert_eq!(machine.phase(), Phase::Failed);
        assert_eq!(machine.status().failure, Some(Failure::Address));
        assert!(!machine.status().asked);
        assert!(!machine.begin(false));
        assert!(!machine.status().asked);
        assert!(!machine.begin(true));
        assert!(machine.status().asked);
        assert_eq!(machine.status().managed, Managed::Organization);
    }

    #[test]
    fn a_self_updating_install_downloads_then_becomes_ready() {
        let mut machine = official(true);
        assert!(machine.begin(false));
        assert_eq!(machine.phase(), Phase::Checking);
        assert!(!machine.begin(true), "one check at a time");
        machine.found("0.6.0", Some("  Yeni şeyler \n".into()), 1_000);
        let s = machine.status();
        assert_eq!((s.phase, s.version.as_deref(), s.notes.as_deref(), s.last_check), (Phase::Downloading, Some("0.6.0"), Some("Yeni şeyler"), Some(1_000)));
        assert_eq!(s.page.as_deref(), Some("https://github.com/egedursun/blackshard-engram/releases/latest"));
        machine.progress(400, Some(1_000));
        machine.progress(300, None);
        assert_eq!((machine.status().downloaded, machine.status().total), (700, Some(1_000)));
        assert!(!machine.begin(false), "no new check while downloading");
        machine.ready();
        assert_eq!((machine.phase(), machine.status().downloaded), (Phase::Ready, 1_000));
        assert!(!machine.begin(false), "a ready update is not checked again");
    }

    #[test]
    fn a_package_that_cannot_update_itself_only_announces_the_new_version() {
        let mut machine = official(false);
        assert!(machine.begin(false));
        machine.found("0.6.0", None, 5);
        let s = machine.status();
        assert_eq!((s.phase, s.notes, s.self_update), (Phase::Available, None, false));
        assert!(machine.begin(false), "the announcement can be checked again later");
    }

    #[test]
    fn nothing_new_records_the_check_and_clears_old_news() {
        let mut machine = official(false);
        machine.begin(false);
        machine.found("0.6.0", Some("x".into()), 5);
        machine.begin(true);
        machine.nothing_new(9);
        let s = machine.status();
        assert_eq!((s.phase, s.last_check, s.version, s.notes, s.page), (Phase::Current, Some(9), None, None, None));
    }

    #[test]
    fn background_failures_stay_quiet_and_asked_ones_are_marked() {
        let mut machine = Machine::new("0.5.0", &Source::Default(FEED.into()), true, Some(77));
        machine.begin(false);
        machine.failed(Failure::Offline);
        let s = machine.status();
        assert_eq!((s.phase, s.failure, s.asked, s.last_check), (Phase::Failed, Some(Failure::Offline), false, Some(77)));
        assert!(machine.begin(true));
        assert_eq!(machine.status().failure, None);
        machine.failed(Failure::Signature);
        assert!(machine.status().asked);
    }

    #[test]
    fn a_check_already_running_learns_that_the_user_is_waiting() {
        let mut machine = official(true);
        machine.begin(false);
        assert!(!machine.begin(true));
        machine.failed(Failure::Server);
        assert!(machine.status().asked);
    }

    #[test]
    fn deferring_hides_the_notice_until_a_newer_version_or_an_explicit_check() {
        let mut machine = official(true);
        machine.begin(false);
        machine.found("0.6.0", None, 1);
        machine.defer();
        assert!(!machine.status().deferred, "only a ready or announced update can be deferred");
        machine.ready();
        machine.defer();
        assert!(machine.status().deferred);
        assert!(!machine.begin(false));
        assert!(machine.status().deferred, "a background check keeps it deferred");
        assert!(!machine.begin(true));
        assert!(!machine.status().deferred, "asking again brings the notice back");
        machine.defer();
        let mut fresh = official(false);
        fresh.begin(false);
        fresh.found("0.6.0", None, 1);
        fresh.defer();
        fresh.begin(false);
        fresh.found("0.6.0", None, 2);
        assert!(fresh.status().deferred, "the same version stays deferred");
        fresh.begin(false);
        fresh.found("0.7.0", None, 3);
        assert!(!fresh.status().deferred, "a newer version asks again");
    }

    #[test]
    fn a_running_job_holds_the_install_back() {
        let mut machine = official(true);
        machine.begin(false);
        machine.found("0.6.0", None, 1);
        machine.ready();
        machine.want_install();
        assert!(machine.wait_for(Some(Job::Engrave)));
        assert!(!machine.wait_for(Some(Job::Engrave)), "no change, no event");
        assert!(!machine.install_now());
        assert!(!machine.installing());
        assert_eq!(machine.phase(), Phase::Ready);
        assert!(machine.wait_for(None));
        assert!(machine.install_now());
        assert!(machine.installing());
        assert_eq!(machine.phase(), Phase::Installing);
        assert!(!machine.installing(), "installing twice is refused");
    }

    #[test]
    fn an_install_only_runs_by_itself_when_it_was_asked_for() {
        let mut machine = official(true);
        machine.begin(false);
        machine.found("0.6.0", None, 1);
        machine.ready();
        assert!(!machine.install_now());
        machine.want_install();
        assert!(machine.install_now());
        machine.defer();
        assert!(!machine.install_now(), "deferring cancels the request");
    }

    #[test]
    fn a_failed_install_is_explained_and_can_be_retried_from_the_same_package() {
        let mut machine = official(true);
        machine.begin(false);
        machine.found("0.6.0", None, 1);
        machine.ready();
        machine.want_install();
        machine.installing();
        machine.install_failed(Failure::Disk);
        let s = machine.status();
        assert_eq!((s.phase, s.failure, s.asked, s.install_when_ready), (Phase::Ready, Some(Failure::Disk), true, false));
        assert!(machine.installing(), "retry installs the kept package");
        assert_eq!(machine.status().failure, None);
    }

    #[test]
    fn a_package_whose_signature_breaks_before_install_is_dropped() {
        let mut machine = official(true);
        machine.begin(false);
        machine.found("0.6.0", None, 1);
        machine.ready();
        machine.installing();
        machine.install_failed(Failure::Signature);
        let s = machine.status();
        assert_eq!((s.phase, s.failure, s.asked), (Phase::Failed, Some(Failure::Signature), true));
        assert!(machine.begin(true), "a fresh check downloads it again");
    }

    #[test]
    fn the_status_serializes_for_the_interface() {
        let mut machine = official(true);
        machine.begin(true);
        machine.found("0.6.0", Some("Notlar".into()), 3);
        machine.wait_for(Some(Job::Generation));
        let json = serde_json::to_value(machine.status()).unwrap();
        assert_eq!(json["phase"], "downloading");
        assert_eq!(json["managed"], "official");
        assert_eq!(json["selfUpdate"], true);
        assert_eq!(json["waiting"], "generation");
        assert_eq!(json["lastCheck"], 3);
        assert_eq!(json["installWhenReady"], false);
        assert_eq!(serde_json::to_value(Failure::Signature).unwrap(), "signature");
        assert_eq!(serde_json::to_value(Job::Dna).unwrap(), "dna");
        assert_eq!(serde_json::to_value(Job::Sync).unwrap(), "sync");
    }
}
