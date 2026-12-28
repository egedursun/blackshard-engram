pub mod awake;
pub mod bridge;
pub mod devices;
pub mod front;
pub mod human;
pub mod launch;
pub mod links;
pub mod logs;
pub mod menu;
pub mod notices;
pub mod pack;
pub mod plain;
pub mod rules;
pub mod screen;
pub mod server;
pub mod shell;
pub mod status;
pub mod stuck;
pub mod updater;
pub mod words;

#[cfg(feature = "probe")]
mod probe;

pub fn run() {
    shell::run()
}
