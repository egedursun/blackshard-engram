pub mod awake;
pub mod bridge;
pub mod links;
pub mod screen;
pub mod server;
pub mod shell;
pub mod updater;
pub mod words;

#[cfg(feature = "probe")]
mod probe;

pub fn run() {
    shell::run()
}
