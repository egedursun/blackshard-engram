use std::ffi::c_void;

use windows_sys::Win32::NetworkManagement::NetManagement::{
    NetLocalGroupAddMembers, NetUserAdd, NetUserDel, NetUserSetInfo, LOCALGROUP_MEMBERS_INFO_0, UF_DONT_EXPIRE_PASSWD, UF_PASSWD_CANT_CHANGE, UF_SCRIPT, USER_INFO_1, USER_INFO_1003, USER_PRIV_USER,
};
use windows_sys::Win32::Security::{LookupAccountNameW, LookupAccountSidW, SID_NAME_USE};
use windows_sys::Win32::System::Registry::{RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegSetValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_SET_VALUE, REG_DWORD, REG_OPTION_NON_VOLATILE};

use crate::win::{last_error, sid_text, status, wide, Sid};

pub const PREFIX: &str = "bs-sandbox-";
const USERS_GROUP: &str = "S-1-5-32-545";
const HIDDEN: &str = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon\\SpecialAccounts\\UserList";
const NERR_USER_EXISTS: u32 = 2224;
const ERROR_MEMBER_IN_ALIAS: u32 = 1378;

pub fn create(name: &str, password: &str) -> Result<(), String> {
    let mut wname = wide(name);
    let mut wpass = wide(password);
    let mut comment = wide("BlackShard Specter workspace");
    let info = USER_INFO_1 {
        usri1_name: wname.as_mut_ptr(),
        usri1_password: wpass.as_mut_ptr(),
        usri1_password_age: 0,
        usri1_priv: USER_PRIV_USER,
        usri1_home_dir: std::ptr::null_mut(),
        usri1_comment: comment.as_mut_ptr(),
        usri1_flags: UF_SCRIPT | UF_DONT_EXPIRE_PASSWD | UF_PASSWD_CANT_CHANGE,
        usri1_script_path: std::ptr::null_mut(),
    };
    let mut bad = 0u32;
    let code = unsafe { NetUserAdd(std::ptr::null(), 1, &info as *const USER_INFO_1 as *const u8, &mut bad) };
    if code == NERR_USER_EXISTS {
        let reset = USER_INFO_1003 { usri1003_password: wpass.as_mut_ptr() };
        status("NetUserSetInfo", unsafe { NetUserSetInfo(std::ptr::null(), wname.as_ptr(), 1003, &reset as *const USER_INFO_1003 as *const u8, &mut bad) })?;
    } else {
        status("NetUserAdd", code)?;
    }
    join_users(name)?;
    hide(name)
}

fn join_users(name: &str) -> Result<(), String> {
    let group = Sid::parse(USERS_GROUP)?;
    let group_name = account_of(group.ptr())?;
    let user = Sid::parse(&sid_of(name)?)?;
    let member = LOCALGROUP_MEMBERS_INFO_0 { lgrmi0_sid: user.ptr() };
    let code = unsafe { NetLocalGroupAddMembers(std::ptr::null(), wide(&group_name).as_ptr(), 0, &member as *const LOCALGROUP_MEMBERS_INFO_0 as *const u8, 1) };
    if code == ERROR_MEMBER_IN_ALIAS {
        return Ok(());
    }
    status("NetLocalGroupAddMembers", code)
}

fn hide(name: &str) -> Result<(), String> {
    let mut key: HKEY = std::ptr::null_mut();
    status("RegCreateKeyEx", unsafe { RegCreateKeyExW(HKEY_LOCAL_MACHINE, wide(HIDDEN).as_ptr(), 0, std::ptr::null(), REG_OPTION_NON_VOLATILE, KEY_SET_VALUE, std::ptr::null(), &mut key, std::ptr::null_mut()) })?;
    let zero: u32 = 0;
    let done = unsafe { RegSetValueExW(key, wide(name).as_ptr(), 0, REG_DWORD, &zero as *const u32 as *const u8, 4) };
    unsafe { RegCloseKey(key) };
    status("RegSetValueEx", done)
}

pub fn delete(name: &str) -> Result<(), String> {
    if let Ok(sid) = sid_of(name) {
        unsafe { windows_sys::Win32::UI::Shell::DeleteProfileW(wide(&sid).as_ptr(), std::ptr::null(), std::ptr::null()) };
    }
    let mut key: HKEY = std::ptr::null_mut();
    if unsafe { RegCreateKeyExW(HKEY_LOCAL_MACHINE, wide(HIDDEN).as_ptr(), 0, std::ptr::null(), REG_OPTION_NON_VOLATILE, KEY_SET_VALUE, std::ptr::null(), &mut key, std::ptr::null_mut()) } == 0 {
        unsafe {
            RegDeleteValueW(key, wide(name).as_ptr());
            RegCloseKey(key);
        }
    }
    status("NetUserDel", unsafe { NetUserDel(std::ptr::null(), wide(name).as_ptr()) })
}

pub fn sid_of(name: &str) -> Result<String, String> {
    let wname = wide(name);
    let mut sid_size = 0u32;
    let mut domain_size = 0u32;
    let mut kind: SID_NAME_USE = 0;
    unsafe { LookupAccountNameW(std::ptr::null(), wname.as_ptr(), std::ptr::null_mut(), &mut sid_size, std::ptr::null_mut(), &mut domain_size, &mut kind) };
    if sid_size == 0 {
        return Err(last_error(&format!("LookupAccountName {name}")));
    }
    let mut sid = vec![0u8; sid_size as usize];
    let mut domain = vec![0u16; domain_size.max(1) as usize];
    if unsafe { LookupAccountNameW(std::ptr::null(), wname.as_ptr(), sid.as_mut_ptr() as *mut c_void, &mut sid_size, domain.as_mut_ptr(), &mut domain_size, &mut kind) } == 0 {
        return Err(last_error(&format!("LookupAccountName {name}")));
    }
    sid_text(sid.as_mut_ptr() as *mut c_void)
}

fn account_of(sid: *mut c_void) -> Result<String, String> {
    let mut name_size = 0u32;
    let mut domain_size = 0u32;
    let mut kind: SID_NAME_USE = 0;
    unsafe { LookupAccountSidW(std::ptr::null(), sid, std::ptr::null_mut(), &mut name_size, std::ptr::null_mut(), &mut domain_size, &mut kind) };
    let mut name = vec![0u16; name_size.max(1) as usize];
    let mut domain = vec![0u16; domain_size.max(1) as usize];
    if unsafe { LookupAccountSidW(std::ptr::null(), sid, name.as_mut_ptr(), &mut name_size, domain.as_mut_ptr(), &mut domain_size, &mut kind) } == 0 {
        return Err(last_error("LookupAccountSid"));
    }
    Ok(String::from_utf16_lossy(&name[..name_size as usize]))
}
