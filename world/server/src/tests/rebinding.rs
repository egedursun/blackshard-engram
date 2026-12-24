use serde_json::Value;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;

use crate::rules::{COOKIE, SAME_ORIGIN, SEC_FETCH_SITE};
use crate::testkit::{eventually, start, Fake};

#[tokio::test(flavor = "multi_thread")]
async fn a_rebinding_host_gets_nothing_while_the_screens_own_hosts_still_work() {
    let w = start().await;
    let (fake, c) = w.profile("ev").await;
    fake.set_photo(Some(Fake::portrait()), 5);
    let key = fake.key("k1", Some("p1"));
    let (cookie, _) = w.signed_in(c, &key).await;
    eventually("the photo is kept", || w.app.photo(c).is_some()).await;
    let port = w.addr.port();
    let photo = format!("/api/engram/{c}/photo");
    let ask = |host: String, path: &str| {
        w.http
            .get(w.url(path))
            .header("host", host)
            .header(SEC_FETCH_SITE, SAME_ORIGIN)
            .header("cookie", format!("{COOKIE}={cookie}"))
            .send()
    };
    for host in [format!("rebind.example:{port}"), format!("127.0.0.1.nip.io:{port}"), "127.0.0.1:1".to_string()] {
        for path in ["/api/connections", photo.as_str(), "/api/session", "/api/settings"] {
            let answer = ask(host.clone(), path).await.unwrap();
            assert_eq!(answer.status(), 403, "{host} {path}");
            let body: Value = answer.json().await.unwrap();
            assert_eq!(body["error"]["code"], "origin_refused");
        }
    }
    for host in [format!("127.0.0.1:{port}"), format!("localhost:{port}"), format!("LOCALHOST:{port}")] {
        let list: Value = ask(host.clone(), "/api/connections").await.unwrap().json().await.unwrap();
        assert!(list[0]["engram"]["photo"].is_string(), "{host}: {list}");
        assert_eq!(ask(host, &photo).await.unwrap().status(), 200);
    }
    let health = w
        .http
        .get(w.url("/health"))
        .header("host", format!("rebind.example:{port}"))
        .send()
        .await
        .unwrap();
    assert_eq!(health.status(), 200, "health answers any host");
    let mut request = format!("ws://{}/ws", w.addr).into_client_request().unwrap();
    request
        .headers_mut()
        .insert("cookie", HeaderValue::from_str(&format!("{COOKIE}={cookie}")).unwrap());
    request
        .headers_mut()
        .insert("host", HeaderValue::from_str(&format!("rebind.example:{port}")).unwrap());
    assert!(tokio_tungstenite::connect_async(request).await.is_err(), "no screen for a foreign host");
    assert!(w.screen_from(&cookie, None).await.is_ok());
}
