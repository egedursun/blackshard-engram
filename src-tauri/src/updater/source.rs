use serde::Serialize;

pub const SWITCH_ENV: &str = "BLACKSHARD_UPDATES";
pub const URL_ENV: &str = "BLACKSHARD_UPDATE_URL";

const DEFAULT_URL: Option<&str> = option_env!("BLACKSHARD_DEFAULT_UPDATE_URL");

const TLS_ONLY: bool = !cfg!(debug_assertions);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    Off,
    Organization(String),
    Invalid,
    Default(String),
    Unconfigured,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Managed {
    Official,
    Organization,
    Off,
    Unconfigured,
}

impl Source {
    pub fn url(&self) -> Option<&str> {
        match self {
            Source::Organization(url) | Source::Default(url) => Some(url),
            _ => None,
        }
    }

    pub fn managed(&self) -> Managed {
        match self {
            Source::Off => Managed::Off,
            Source::Organization(_) | Source::Invalid => Managed::Organization,
            Source::Default(_) => Managed::Official,
            Source::Unconfigured => Managed::Unconfigured,
        }
    }

    pub fn page(&self) -> Option<String> {
        self.url().and_then(release_page)
    }
}

fn clean(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim).filter(|value| !value.is_empty()).map(str::to_string)
}

fn switched_off(raw: Option<&str>) -> bool {
    clean(raw).is_some_and(|value| value.eq_ignore_ascii_case("off"))
}

fn loopback(host: &url::Host<&str>) -> bool {
    match host {
        url::Host::Domain(name) => name.eq_ignore_ascii_case("localhost"),
        url::Host::Ipv4(ip) => ip.is_loopback(),
        url::Host::Ipv6(ip) => ip.is_loopback(),
    }
}

pub fn acceptable(raw: &str, tls_only: bool) -> bool {
    let Ok(url) = url::Url::parse(raw) else { return false };
    match url.scheme() {
        "https" => url.host().is_some(),
        "http" => url.host().is_some_and(|host| !tls_only || loopback(&host)),
        _ => false,
    }
}

pub fn resolve(switch: Option<&str>, custom: Option<&str>, default: Option<&str>, tls_only: bool) -> Source {
    if switched_off(switch) {
        return Source::Off;
    }
    if let Some(url) = clean(custom) {
        return if acceptable(&url, tls_only) { Source::Organization(url) } else { Source::Invalid };
    }
    match clean(default) {
        Some(url) if acceptable(&url, tls_only) => Source::Default(url),
        _ => Source::Unconfigured,
    }
}

pub fn current() -> Source {
    resolve(std::env::var(SWITCH_ENV).ok().as_deref(), std::env::var(URL_ENV).ok().as_deref(), DEFAULT_URL, TLS_ONLY)
}

pub fn release_page(feed: &str) -> Option<String> {
    let url = url::Url::parse(feed).ok()?;
    if url.host_str() != Some("github.com") {
        return None;
    }
    let parts: Vec<&str> = url.path_segments()?.collect();
    match parts.as_slice() {
        [owner, repo, "releases", ..] if !owner.is_empty() && !repo.is_empty() => Some(format!("https://github.com/{owner}/{repo}/releases/latest")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OFFICIAL: &str = "https://github.com/egedursun/blackshard-engram/releases/latest/download/latest.json";
    const OWN: &str = "https://updates.kurum.example/blackshard/latest.json";

    #[test]
    fn switching_updates_off_wins_over_every_address() {
        assert_eq!(resolve(Some("off"), Some(OWN), Some(OFFICIAL), true), Source::Off);
        assert_eq!(resolve(Some(" OFF "), None, Some(OFFICIAL), true), Source::Off);
        assert_eq!(resolve(Some("Off"), None, None, true).managed(), Managed::Off);
    }

    #[test]
    fn any_other_switch_value_keeps_updates_on() {
        assert_eq!(resolve(Some("on"), None, Some(OFFICIAL), true), Source::Default(OFFICIAL.into()));
        assert_eq!(resolve(Some(""), None, Some(OFFICIAL), true), Source::Default(OFFICIAL.into()));
        assert_eq!(resolve(Some("0"), None, Some(OFFICIAL), true), Source::Default(OFFICIAL.into()));
    }

    #[test]
    fn the_organization_address_wins_over_the_build_default() {
        let source = resolve(None, Some(&format!("  {OWN} ")), Some(OFFICIAL), true);
        assert_eq!(source, Source::Organization(OWN.into()));
        assert_eq!(source.managed(), Managed::Organization);
        assert_eq!(source.url(), Some(OWN));
        assert_eq!(source.page(), None);
    }

    #[test]
    fn an_empty_organization_address_falls_back_to_the_build_default() {
        let source = resolve(None, Some("   "), Some(OFFICIAL), true);
        assert_eq!(source, Source::Default(OFFICIAL.into()));
        assert_eq!(source.managed(), Managed::Official);
        assert_eq!(source.page().as_deref(), Some("https://github.com/egedursun/blackshard-engram/releases/latest"));
    }

    #[test]
    fn without_any_address_updates_are_unconfigured() {
        assert_eq!(resolve(None, None, None, true), Source::Unconfigured);
        assert_eq!(resolve(None, None, Some(" "), true).managed(), Managed::Unconfigured);
        assert_eq!(Source::Unconfigured.url(), None);
    }

    #[test]
    fn a_plain_http_organization_address_is_refused_in_release_but_loopback_is_allowed() {
        assert_eq!(resolve(None, Some("http://updates.kurum.example/latest.json"), None, true), Source::Invalid);
        assert_eq!(resolve(None, Some("http://updates.kurum.example/latest.json"), None, false), Source::Organization("http://updates.kurum.example/latest.json".into()));
        assert_eq!(resolve(None, Some("http://127.0.0.1:8123/latest.json"), None, true), Source::Organization("http://127.0.0.1:8123/latest.json".into()));
        assert_eq!(resolve(None, Some("http://localhost:8123/latest.json"), None, true), Source::Organization("http://localhost:8123/latest.json".into()));
        assert_eq!(resolve(None, Some("http://[::1]:8123/latest.json"), None, true), Source::Organization("http://[::1]:8123/latest.json".into()));
        assert_eq!(resolve(None, Some("ftp://updates.kurum.example/latest.json"), None, false), Source::Invalid);
        assert_eq!(resolve(None, Some("latest.json"), None, false), Source::Invalid);
        assert_eq!(Source::Invalid.managed(), Managed::Organization);
        assert_eq!(Source::Invalid.url(), None);
    }

    #[test]
    fn an_insecure_build_default_leaves_updates_unconfigured() {
        assert_eq!(resolve(None, None, Some("http://example.com/latest.json"), true), Source::Unconfigured);
    }

    #[test]
    fn the_release_page_comes_only_from_a_github_releases_feed() {
        assert_eq!(release_page(OFFICIAL).as_deref(), Some("https://github.com/egedursun/blackshard-engram/releases/latest"));
        assert_eq!(release_page("https://github.com/a/b/releases/download/v1.2.0/latest.json").as_deref(), Some("https://github.com/a/b/releases/latest"));
        assert_eq!(release_page("https://github.com/a/b/raw/latest.json"), None);
        assert_eq!(release_page(OWN), None);
        assert_eq!(release_page("not a url"), None);
    }

    #[test]
    fn the_environment_is_read_through_the_same_rules() {
        std::env::set_var(SWITCH_ENV, "off");
        std::env::set_var(URL_ENV, OWN);
        assert_eq!(current(), Source::Off);
        std::env::remove_var(SWITCH_ENV);
        assert_eq!(current(), Source::Organization(OWN.into()));
        std::env::remove_var(URL_ENV);
    }
}
