use serde::Serialize;
use ts_rs::TS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    BadRequest,
    InvalidKey,
    KeyInvalidated,
    RateLimited,
    UnknownConnection,
    Unreachable,
    NotSignedIn,
    OriginRefused,
    McpUnauthorized,
    UnknownTool,
    HooksSetup,
    HooksReconnect,
    WorldClosedUnreachable,
    WorldClosedNoKey,
    WorldClosedNoScreen,
    AppChatsTaken,
    ListenNeedsTls,
    Storage,
    Keychain,
    Usage,
    Internal,
    DenyReachOut,
    DenyReachOutList,
    DenyProactiveUpdate,
    JobGone,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct Text {
    pub code: Code,
    pub tr: String,
    pub en: String,
}

fn words(code: Code) -> (&'static str, &'static str) {
    match code {
        Code::BadRequest => ("İstek okunamadı.", "The request could not be read."),
        Code::InvalidKey => ("Anahtar geçersiz, süresi dolmuş ya da iptal edilmiş.", "The key is invalid, expired or revoked."),
        Code::KeyInvalidated => ("Anahtar artık geçersiz. Yeni bir anahtarla girin.", "The key is no longer valid. Sign in with a new key."),
        Code::RateLimited => ("Çok fazla hatalı deneme. Biraz bekleyip yeniden deneyin.", "Too many failed attempts. Wait a moment and try again."),
        Code::UnknownConnection => ("Bu bağlantı yok.", "There is no such connection."),
        Code::Unreachable => ("BlackShard'a ulaşılamıyor. API sunucusunun açık olduğunu denetleyin.", "BlackShard can't be reached. Check that its API server is on."),
        Code::NotSignedIn => ("Oturum açık değil.", "You are not signed in."),
        Code::OriginRefused => ("Bu kaynaktan gelen isteklere izin verilmiyor.", "Requests from this origin are not allowed."),
        Code::McpUnauthorized => ("Gizli başlık yanlış.", "The secret header is wrong."),
        Code::UnknownTool => ("Bu araç yok.", "There is no such tool."),
        Code::HooksSetup => (
            "BlackShard iş ve araç adımlarını bildirmiyor. Evreni dış MCP sunucusu olarak ekleyin ve sunucu kartında \"İş ve araç adımlarını bildir\" iznini açın.",
            "BlackShard isn't reporting job and tool steps. Add the world as an outside MCP server and turn on \"Report job and tool steps\" on its card.",
        ),
        Code::HooksReconnect => (
            "BlackShard bu işi bildirmedi. BlackShard'da sunucuyu yeniden bağlayın.",
            "BlackShard didn't report this job. Reconnect the server in BlackShard.",
        ),
        Code::WorldClosedUnreachable => ("BlackShard cevap vermiyor, evren kapalı.", "BlackShard isn't answering, so the world is closed."),
        Code::WorldClosedNoKey => ("Geçerli anahtar kalmadı, evren kapalı.", "No valid key is left, so the world is closed."),
        Code::WorldClosedNoScreen => ("Açık ekran yok, evren kapalı.", "No screen is open, so the world is closed."),
        Code::AppChatsTaken => (
            "Bu bağlantıda BlackShard sohbetlerini başka bir evren gösteriyor.",
            "Another world on this connection already shows the BlackShard chats.",
        ),
        Code::ListenNeedsTls => ("Başka bir adresi dinlemek için TLS sertifikası gerekir.", "Listening on another address needs a TLS certificate."),
        Code::Storage => ("Veritabanına yazılamıyor.", "The database can't be written."),
        Code::Keychain => ("İşletim sisteminin anahtar deposuna ulaşılamadı.", "The system keychain could not be reached."),
        Code::Usage => (
            "Kullanım: engram-world-server [serve | connection-add <ad> [adres] | connection-list] [--host <adres>] [--port <port>]",
            "Usage: engram-world-server [serve | connection-add <name> [address] | connection-list] [--host <address>] [--port <port>]",
        ),
        Code::Internal => ("Sunucuda bir hata oldu.", "Something went wrong on the server."),
        Code::DenyReachOut => (
            "Bu konuşma Engram World'de. Kişiye yazmak için reach_out kullanma, cevabını yaz: cevabın olduğu gibi ona gider.",
            "This conversation is in Engram World. Don't use reach_out to write to the person; write your answer, it reaches them as it is.",
        ),
        Code::DenyReachOutList => (
            "Bu konuşma Engram World'de. Kendiliğinden yazdıklarını reach_out_list ile değil, chat_history ile bul.",
            "This conversation is in Engram World. Find what you wrote on your own with chat_history, not reach_out_list.",
        ),
        Code::DenyProactiveUpdate => (
            "Bu konuşma Engram World'de. Kendiliğinden yazma sıklığını ve saatlerini proactive_update ile değil, wake_settings ile değiştir.",
            "This conversation is in Engram World. Change how often and when you write on your own with wake_settings, not proactive_update.",
        ),
        Code::JobGone => ("Bu iş bitti, araç çalıştırılmadı.", "This job has ended, so the tool was not run."),
    }
}

pub fn text(code: Code) -> Text {
    let (tr, en) = words(code);
    Text {
        code,
        tr: tr.to_string(),
        en: en.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Code; 25] = [
        Code::BadRequest,
        Code::InvalidKey,
        Code::KeyInvalidated,
        Code::RateLimited,
        Code::UnknownConnection,
        Code::Unreachable,
        Code::NotSignedIn,
        Code::OriginRefused,
        Code::McpUnauthorized,
        Code::UnknownTool,
        Code::HooksSetup,
        Code::HooksReconnect,
        Code::WorldClosedUnreachable,
        Code::WorldClosedNoKey,
        Code::WorldClosedNoScreen,
        Code::AppChatsTaken,
        Code::ListenNeedsTls,
        Code::Storage,
        Code::Keychain,
        Code::Usage,
        Code::Internal,
        Code::DenyReachOut,
        Code::DenyReachOutList,
        Code::DenyProactiveUpdate,
        Code::JobGone,
    ];

    #[test]
    fn every_text_exists_in_turkish_and_english_and_they_differ() {
        for code in ALL {
            let t = text(code);
            assert!(!t.tr.trim().is_empty() && !t.en.trim().is_empty(), "{code:?}");
            assert_ne!(t.tr, t.en, "{code:?}");
        }
    }

    #[test]
    fn codes_travel_as_snake_case() {
        assert_eq!(serde_json::to_value(text(Code::HooksReconnect)).unwrap()["code"], "hooks_reconnect");
    }
}
