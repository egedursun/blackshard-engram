#[cfg(target_os = "macos")]
mod imp {
    use objc2::rc::Retained;
    use objc2::runtime::{NSObjectProtocol, ProtocolObject};
    use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};

    pub struct Awake(Retained<ProtocolObject<dyn NSObjectProtocol>>);

    unsafe impl Send for Awake {}
    unsafe impl Sync for Awake {}

    impl Awake {
        pub fn begin(reason: &str) -> Option<Awake> {
            let token = NSProcessInfo::processInfo()
                .beginActivityWithOptions_reason(NSActivityOptions::UserInitiatedAllowingIdleSystemSleep, &NSString::from_str(reason));
            Some(Awake(token))
        }
    }

    impl Drop for Awake {
        fn drop(&mut self) {
            unsafe { NSProcessInfo::processInfo().endActivity(&self.0) };
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    pub struct Awake;

    impl Awake {
        pub fn begin(_reason: &str) -> Option<Awake> {
            None
        }
    }
}

pub use imp::Awake;

pub const REASON: &str = "Engram World server keeps the world's clock";
