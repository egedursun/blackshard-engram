use std::ffi::c_void;
use std::path::Path;

use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Authorization::{
    GetNamedSecurityInfoW, SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W, GRANT_ACCESS, NO_MULTIPLE_TRUSTEE, REVOKE_ACCESS, SE_FILE_OBJECT, TRUSTEE_IS_SID, TRUSTEE_IS_USER, TRUSTEE_W,
};
use windows_sys::Win32::Security::{
    EqualSid, GetAce, GetSecurityDescriptorControl, InitializeSecurityDescriptor, SetFileSecurityW, SetSecurityDescriptorControl, SetSecurityDescriptorDacl, ACCESS_ALLOWED_ACE, ACE_HEADER, ACL, DACL_SECURITY_INFORMATION, NO_INHERITANCE, PSECURITY_DESCRIPTOR, SECURITY_DESCRIPTOR,
    SE_DACL_AUTO_INHERITED, SE_DACL_PROTECTED, SUB_CONTAINERS_AND_OBJECTS_INHERIT,
};

use crate::win::{last_error, status, wide_os, Sid};

pub const FULL: u32 = 0x001F_01FF;
pub const READ: u32 = 0x0012_00A9;
pub const ATTRIBUTES: u32 = 0x0010_0080;
const ACCESS_ALLOWED_ACE_TYPE: u8 = 0;
const INHERITED_ACE: u8 = 0x10;
const DESCRIPTOR_REVISION: u32 = 1;

struct Dacl {
    descriptor: PSECURITY_DESCRIPTOR,
    dacl: *mut ACL,
}

impl Drop for Dacl {
    fn drop(&mut self) {
        unsafe { LocalFree(self.descriptor as *mut c_void) };
    }
}

fn read(path: &Path) -> Result<Dacl, String> {
    let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
    let mut dacl: *mut ACL = std::ptr::null_mut();
    status("GetNamedSecurityInfo", unsafe { GetNamedSecurityInfoW(wide_os(path.as_os_str()).as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), &mut dacl, std::ptr::null_mut(), &mut descriptor) })?;
    Ok(Dacl { descriptor, dacl })
}

fn explicit_mask(dacl: *mut ACL, sid: &Sid) -> Option<u32> {
    if dacl.is_null() {
        return None;
    }
    let count = unsafe { (*dacl).AceCount };
    let mut mask = 0u32;
    let mut found = false;
    for i in 0..count as u32 {
        let mut ace: *mut c_void = std::ptr::null_mut();
        if unsafe { GetAce(dacl, i, &mut ace) } == 0 {
            continue;
        }
        let header = unsafe { &*(ace as *const ACE_HEADER) };
        if header.AceType != ACCESS_ALLOWED_ACE_TYPE || header.AceFlags & INHERITED_ACE != 0 {
            continue;
        }
        let allowed = ace as *const ACCESS_ALLOWED_ACE;
        let start = unsafe { std::ptr::addr_of!((*allowed).SidStart) } as *mut c_void;
        if unsafe { EqualSid(start, sid.ptr()) } != 0 {
            mask |= unsafe { (*allowed).Mask };
            found = true;
        }
    }
    found.then_some(mask)
}

fn write_here(path: &Path, current: &Dacl, dacl: *mut ACL) -> Result<(), String> {
    let mut control = 0u16;
    let mut revision = 0u32;
    if unsafe { GetSecurityDescriptorControl(current.descriptor, &mut control, &mut revision) } == 0 {
        return Err(last_error("GetSecurityDescriptorControl"));
    }
    let mut descriptor: SECURITY_DESCRIPTOR = unsafe { std::mem::zeroed() };
    let handle = &mut descriptor as *mut SECURITY_DESCRIPTOR as PSECURITY_DESCRIPTOR;
    if unsafe { InitializeSecurityDescriptor(handle, DESCRIPTOR_REVISION) } == 0 {
        return Err(last_error("InitializeSecurityDescriptor"));
    }
    if unsafe { SetSecurityDescriptorDacl(handle, 1, dacl, 0) } == 0 {
        return Err(last_error("SetSecurityDescriptorDacl"));
    }
    let kept = SE_DACL_AUTO_INHERITED | SE_DACL_PROTECTED;
    if unsafe { SetSecurityDescriptorControl(handle, kept, control & kept) } == 0 {
        return Err(last_error("SetSecurityDescriptorControl"));
    }
    if unsafe { SetFileSecurityW(wide_os(path.as_os_str()).as_ptr(), DACL_SECURITY_INFORMATION, handle) } == 0 {
        return Err(last_error("SetFileSecurity"));
    }
    Ok(())
}

fn apply(path: &Path, current: &Dacl, sid: &Sid, mask: u32, mode: i32, inherit: bool, propagate: bool) -> Result<(), String> {
    let entry = EXPLICIT_ACCESS_W {
        grfAccessPermissions: mask,
        grfAccessMode: mode,
        grfInheritance: if inherit { SUB_CONTAINERS_AND_OBJECTS_INHERIT } else { NO_INHERITANCE },
        Trustee: TRUSTEE_W { pMultipleTrustee: std::ptr::null_mut(), MultipleTrusteeOperation: NO_MULTIPLE_TRUSTEE, TrusteeForm: TRUSTEE_IS_SID, TrusteeType: TRUSTEE_IS_USER, ptstrName: sid.ptr() as *mut u16 },
    };
    let mut next: *mut ACL = std::ptr::null_mut();
    status("SetEntriesInAcl", unsafe { SetEntriesInAclW(1, &entry, current.dacl, &mut next) })?;
    let done = if propagate {
        status("SetNamedSecurityInfo", unsafe { SetNamedSecurityInfoW(wide_os(path.as_os_str()).as_ptr() as *mut u16, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), next, std::ptr::null_mut()) })
    } else {
        write_here(path, current, next)
    };
    unsafe { LocalFree(next as *mut c_void) };
    done
}

pub fn grant(path: &Path, sid: &str, mask: u32, inherit: bool) -> Result<(), String> {
    let sid = Sid::parse(sid)?;
    let current = read(path)?;
    if explicit_mask(current.dacl, &sid).is_some_and(|m| m & mask == mask) {
        return Ok(());
    }
    apply(path, &current, &sid, mask, GRANT_ACCESS, inherit, inherit)
}

pub fn revoke(path: &Path, sid: &str) -> Result<(), String> {
    let sid = Sid::parse(sid)?;
    let current = read(path)?;
    if explicit_mask(current.dacl, &sid).is_none() {
        return Ok(());
    }
    apply(path, &current, &sid, 0, REVOKE_ACCESS, false, true)
}
