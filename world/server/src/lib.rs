pub mod activity;
pub mod anims;
pub mod app;
pub mod blackshard;
pub mod body;
pub mod chat;
pub mod cli;
pub mod continuity;
pub mod conversations;
pub mod db;
#[cfg(all(feature = "e2e", not(test)))]
#[path = "testkit/fake.rs"]
pub mod fake;
pub mod history;
pub mod hooks;
pub mod http;
pub mod layout;
pub mod life;
pub mod links;
pub mod liveness;
pub mod living;
pub mod log;
pub mod mapping;
pub mod memory;
pub mod messages;
pub mod metrics;
pub mod needs;
pub mod note;
pub mod path;
pub mod prefs;
pub mod profile;
pub mod protocol;
pub mod request;
pub mod robots;
pub mod rules;
pub mod screen;
pub mod search;
pub mod setup;
pub mod store;
#[cfg(test)]
mod testkit;
#[cfg(test)]
mod tests;
pub mod text;
pub mod tools;
pub mod vault;
pub mod waiting;
pub mod wake;
pub mod worlds;
