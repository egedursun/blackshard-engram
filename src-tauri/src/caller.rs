use std::future::Future;

use tauri::ipc::{CommandArg, CommandItem, InvokeError};
use tauri::Runtime;

pub const HEADER: &str = "x-blackshard-caller";

tokio::task_local! {
    static CALLER: Option<String>;
}

pub struct Caller(Option<String>);

impl Caller {
    pub fn current() -> Self {
        Self(profile())
    }
}

impl<'de, R: Runtime> CommandArg<'de, R> for Caller {
    fn from_command(item: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        Ok(Self(item.message.headers().get(HEADER).and_then(|value| value.to_str().ok()).filter(|value| !value.is_empty()).map(str::to_string)))
    }
}

pub async fn scope<F: Future>(caller: Caller, work: F) -> F::Output {
    CALLER.scope(caller.0, work).await
}

pub fn sync_scope<T>(caller: Caller, work: impl FnOnce() -> T) -> T {
    CALLER.sync_scope(caller.0, work)
}

pub fn profile() -> Option<String> {
    CALLER.try_with(Clone::clone).ok().flatten()
}

pub async fn on_behalf_of<F: Future>(profile: Option<String>, work: F) -> F::Output {
    CALLER.scope(profile, work).await
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn a_command_sees_the_profile_of_whoever_called_it_and_nothing_leaks_out() {
        assert_eq!(super::profile(), None);
        let seen = super::scope(super::Caller(Some("deniz".into())), async { super::profile() }).await;
        assert_eq!(seen.as_deref(), Some("deniz"));
        let desktop = super::scope(super::Caller(None), async { super::profile() }).await;
        assert_eq!(desktop, None);
        assert_eq!(super::sync_scope(super::Caller(Some("ege".into())), super::profile).as_deref(), Some("ege"));
        assert_eq!(super::profile(), None);
        let carried = super::scope(super::Caller(Some("deniz".into())), crate::commands::blocking(|| Ok(super::profile()))).await.unwrap();
        assert_eq!(carried.as_deref(), Some("deniz"), "work moved to a blocking thread still runs for the caller");
    }
}
