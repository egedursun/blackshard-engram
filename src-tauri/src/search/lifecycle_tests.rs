use super::*;
use crate::db;
use serde_json::Value;
use std::collections::HashMap;
use std::process::Command;

impl Service {
    fn start_detached(&self, paths: Paths, vision: crate::vision::Layout, profiles: ProfileLister) {
        self.configure(paths, vision, profiles);
    }

    fn opensearch_pid(&self) -> Option<u32> {
        self.0.node.lock().ok()?.as_ref().map(|n| n.opensearch_pid())
    }

    fn mcp_pid(&self, profile: &str) -> Option<u32> {
        self.scope(profile)?.bridge()?.pid()
    }
}

async fn wait_for(what: &str, secs: u64, mut f: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(secs);
    while !f() {
        assert!(Instant::now() < deadline, "zaman aşımı: {what}");
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

fn probe(py: &str, script: &str, url: &str, tool: &str, args: Value) -> Value {
    let out = Command::new(py).args([script, url, tool, &args.to_string()]).output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout);
    serde_json::from_str(text.lines().last().unwrap_or("null")).unwrap_or_else(|_| panic!("probe çıktısı okunamadı: {text} {}", String::from_utf8_lossy(&out.stderr)))
}

fn alive(pid: u32) -> bool {
    let Ok(mut system) = sysinfo::System::new() else { return false };
    let target = sysinfo::Pid::from_u32(pid);
    system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target]), true);
    system.process(target).is_some()
}

#[test]
#[ignore]
fn live_service_lifecycle() {
    let vars = ["BS_ENGINE_DIR", "BS_RESOURCES", "BS_VISION_DIR", "BS_VISION_IMAGES", "BS_MCP_PY", "BS_MCP_PROBE"];
    let Some(env): Option<Vec<String>> = vars.iter().map(|v| std::env::var(v).ok()).collect() else { return };
    let (engine, resources, vision_root, images, py, script) = (&env[0], &env[1], &env[2], &env[3], &env[4], &env[5]);
    let root = std::env::temp_dir().join(format!("bs-lifecycle-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let state = root.join("search");
    let paths = Paths { models: root.join("models"), engine: engine.into(), resources: resources.into(), data: state.join("data"), logs: state.join("logs"), tmp: state.join("tmp"), state };
    let users = root.join("users");
    let a = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let b = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let data_a = Arc::new(UserData::open(&users, a, crate::vault::Vault::for_tests(a)).unwrap());
    let data_b = Arc::new(UserData::open(&users, b, crate::vault::Vault::for_tests(b)).unwrap());
    {
        let conn = data_a.conn().unwrap();
        db::set_manual_text(&conn, "C01-001", "Adım Elif, İzmir'de doğdum.", 5, 1).unwrap();
        let shop = crate::memory::resolve("2015-03-12", Some("1980-01-01")).unwrap();
        crate::memory::set_manual_text(&conn, crate::memory::Book::Memories, &"c".repeat(32), &shop, "Babamın dükkânında son günümdü.", 5, 2).unwrap();
        for (i, file) in ["0674f46355ec401590d4e2bf50309bcc.png", "0e22e53edf744a2ea37d4dc51ccbfe62.png"].iter().enumerate() {
            let id = format!("{:032x}", i + 1);
            let bytes = std::fs::read(format!("{images}/{file}")).unwrap();
            std::fs::write(data_a.photos_dir.join(format!("{id}.png")), &bytes).unwrap();
            let name = format!("{id}.png");
            db::insert_standalone_photo(&conn, &db::PhotoFile { id: &id, file_name: &name, mime: "image/png", byte_size: bytes.len() as i64 }, Some("Bodrum'da annemle"), Some("2019-08-14"), 1).unwrap();
        }
        let broken = format!("{:032x}", 9);
        std::fs::write(data_a.photos_dir.join(format!("{broken}.png")), b"bu bir resim degil").unwrap();
        let broken_name = format!("{broken}.png");
        db::insert_standalone_photo(&conn, &db::PhotoFile { id: &broken, file_name: &broken_name, mime: "image/png", byte_size: 18 }, None, None, 1).unwrap();
        db::set_manual_text(&data_b.conn().unwrap(), "C01-001", "Adım Mert.", 2, 1).unwrap();
        let exp = "e".repeat(32);
        crate::experience::store::insert(&conn, &exp, "2026-11-20", Some("19:30"), "text", Some("aksam.txt"), None, 0, "ready", 1).unwrap();
        let mom = crate::experience::store::ensure_person(&conn, "Annem", 1).unwrap();
        crate::experience::store::upsert_speaker(&conn, &exp, "self", None, None, true, false, None).unwrap();
        crate::experience::store::upsert_speaker(&conn, &exp, "S1", Some("Annem"), Some(&mom), false, false, None).unwrap();
        for (i, (who, text)) in [
            ("self", "Anne, bu hafta sonu börek yapalım mı?"),
            ("S1", "Olur kızım ama ıspanaklı olsun, baban peynirliyi hiç sevmiyor."),
            ("self", "Tamam, ben yufkayı pazardan alırım."),
            ("S1", "Bir de balkondaki fesleğenleri sula, kurudular."),
        ]
        .iter()
        .enumerate()
        {
            crate::experience::store::add_segment(&conn, &exp, Some(i as i64 * 5000), Some(i as i64 * 5000 + 4000), Some(who), text, None).unwrap();
        }
        crate::experience::store::finish(&conn, &exp, 3).unwrap();
        let shot = format!("{:032x}", 7);
        let bytes = std::fs::read(format!("{images}/0674f46355ec401590d4e2bf50309bcc.png")).unwrap();
        std::fs::write(data_a.photos_dir.join(format!("{shot}.png")), &bytes).unwrap();
        let shot_name = format!("{shot}.png");
        db::insert_photo(&conn, &db::PhotoFile { id: &shot, file_name: &shot_name, mime: "image/png", byte_size: bytes.len() as i64 }, "experience", &exp, 10, 4).unwrap();
        conn.execute("UPDATE photos SET caption = 'Annemle balkonda börek açarken' WHERE id = ?1", [&shot]).unwrap();
    }
    let ids = vec![a.to_string(), b.to_string()];
    let lister: ProfileLister = Arc::new(move || Some(ids.clone()));
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
    rt.block_on(async {
        let svc = Service::default();
        svc.start_detached(paths.clone(), crate::vision::Layout { root: vision_root.into() }, lister);
        wait_for("hazır", 180, || svc.status().phase == Phase::Ready).await;

        svc.open_profile(Arc::clone(&data_a), crate::i18n::current());
        svc.set_active(Some(Arc::clone(&data_a)));
        wait_for("metin senkronu", 120, || svc.status().stats.map(|s| s.answers == 1 && s.memories == 1 && s.experiences == 1).unwrap_or(false)).await;
        wait_for("fotoğraf analizi", 300, || {
            let p = svc.status().photos;
            p.phase == PhotoPhase::Ready && p.stats.map(|s| s.total == 4 && s.captioned == 3 && s.embedded == 3).unwrap_or(false)
        })
        .await;

        wait_for("hafıza araçları", 120, || svc.mcp_url_for(a).is_some()).await;
        let os_mcp = svc.mcp_url_for(a).unwrap();
        let photo_mcp = os_mcp.clone();
        let text = probe(py, script, &os_mcp, "SearchIndexTool", serde_json::json!({ "index": schema::text_alias(a), "query_dsl": { "query": { "multi_match": { "query": "dükkan", "fields": ["content^3", "content.exact^2", "content.prefix"] } } } }));
        assert!(text["content"][0]["text"].as_str().unwrap_or("").contains(&format!("memory:{}", "c".repeat(32))), "{text}");
        let found = probe(py, script, &photo_mcp, "search_photos", serde_json::json!({ "query": "a sunset over the sea", "limit": 2 }));
        assert!(found["content"][0]["text"].as_str().unwrap_or("").contains(&format!("{:032x}", 2)), "{found}");
        let viewed = probe(py, script, &photo_mcp, "view_photos", serde_json::json!({ "photo_ids": [format!("{:032x}", 2)] }));
        assert_eq!(viewed["content"][1]["type"], "image", "{viewed}");
        let bad = probe(py, script, &photo_mcp, "search_photos", serde_json::json!({ "query": "x", "taken_from": "2019-13" }));
        assert_eq!(bad["isError"], true);

        let base = svc.base_url().unwrap();
        let anon = reqwest::get(format!("{base}/_cat/indices")).await.unwrap().status().as_u16();
        assert_eq!(anon, 401, "parolasız erişim reddedilmeli");
        let foreign = reqwest::Client::new()
            .post(&os_mcp)
            .header("host", "evil.example")
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"x","version":"1"}}}"#)
            .send()
            .await
            .unwrap()
            .status()
            .as_u16();
        assert!(foreign >= 400, "yabancı Host kabul edildi: {foreign}");
        let lived = probe(py, script, &os_mcp, "SearchIndexTool", serde_json::json!({ "index": schema::text_alias(a), "query_dsl": { "query": { "bool": { "filter": [{ "term": { "kind": "experience" } }, { "match": { "participants": "Annem" } }] } } } }));
        let lived_text = lived["content"][0]["text"].as_str().unwrap_or("");
        assert!(lived_text.contains("experience:") && lived_text.contains("Ben: Anne, bu hafta sonu") && lived_text.contains("Annem: Olur kızım") && lived_text.contains("19:30"), "{lived}");
        let lived_photo = probe(py, script, &photo_mcp, "search_photos", serde_json::json!({ "query": "a woman cooking", "owner_kinds": ["experience"], "limit": 3 }));
        let lived_photo_text = lived_photo["content"][0]["text"].as_str().unwrap_or("");
        assert!(lived_photo_text.contains(&format!("{:032x}", 7)) && lived_photo_text.contains(&format!("experience:{}", "e".repeat(32))), "{lived_photo}");
        let base_url = svc.base_url().unwrap();
        let creds = svc.0.node.lock().unwrap().as_ref().unwrap().credentials.clone();
        let targets: serde_json::Value = reqwest::Client::new().get(format!("{base_url}/_alias/{}", photos::alias(a))).basic_auth(&creds.user, Some(&creds.password)).send().await.unwrap().json().await.unwrap();
        assert!(targets.as_object().map(|o| o.len() == 1 && o.keys().all(|k| k.ends_with(&format!("-v{}-{}", photos::PHOTO_SCHEMA_VERSION, crate::i18n::current().code())))).unwrap_or(false), "fotoğraf kısayolu güncel sürüme bakmalı: {targets}");
        let tools = probe(py, script, &os_mcp, "IndexMappingTool", serde_json::json!({ "index": photos::alias(a) }));
        assert!(tools["content"][0]["text"].as_str().unwrap_or("").contains("how_to_search"), "{tools}");

        if std::env::var("BS_CLAUDE").is_ok() {
            let exe = crate::chat::engine::test_cli::system("claude").await.expect("claude");
            let persona = crate::chat::Persona { name: "Elif".into(), birth_date: Some("1990-05-14".into()), gender: Default::default() };
            let settings = crate::chat::ChatSettings::default();
            let prompt = crate::chat::render_prompt(&data_a, &persona, &settings, &crate::agent::Viewer::anonymous()).unwrap();
            assert!(prompt.contains("bs-text-") && !prompt.contains("{{"), "prompt değişkenleri doldurulmalı");
            let work = root.join("chat-work");
            std::fs::create_dir_all(&work).unwrap();
            let prompt_path = root.join("system.md");
            std::fs::write(&prompt_path, &prompt).unwrap();
            let ask = |question: &str, parent: Option<String>| crate::chat::claude::TurnSpec { busy: None, idle: crate::chat::engine::idle_limit(), home: crate::chat::engine::Home::system(),
                exe: exe.clone(),
                cwd: work.clone(),
                system_prompt: prompt_path.clone(),
                mcp_url: os_mcp.clone(),
                tools_url: None,
                model: settings.model.clone(),
                effort: "low".into(),
                context_tokens: settings.context_tokens,
                max_turns: settings.max_turns,
                parent,
                input: crate::chat::turn_input(question, &[]).unwrap(),
                reminder: crate::chat::turn_reminder(),
            };
            let mut events = Vec::new();
            let first = crate::chat::claude::run_turn(ask("Babanın dükkânında son gününü hatırlıyor musun?", None), tokio_util::sync::CancellationToken::new(), |e| events.push(e)).await;
            assert!(first.ok, "{:?}", first.error);
            let tools: Vec<String> = events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::ToolUse { name, .. } => Some(name.clone()), _ => None }).collect();
            let answer: String = events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("ARAÇLAR 1: {tools:?}\nCEVAP 1: {answer}");
            assert!(tools.iter().any(|t| t.contains("SearchIndexTool") || t.contains("MsearchTool")), "hafızada aranmalı");
            let mut photo_events = Vec::new();
            let second = crate::chat::claude::run_turn(ask("Bodrum'da annemle izlediğimiz gün batımının fotoğrafına bakıp neler hatırladığını anlatır mısın?", first.session.clone()), tokio_util::sync::CancellationToken::new(), |e| photo_events.push(e)).await;
            assert!(second.ok, "{:?}", second.error);
            let tools2: Vec<String> = photo_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::ToolUse { name, .. } => Some(name.clone()), _ => None }).collect();
            let answer2: String = photo_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("ARAÇLAR 2: {tools2:?}\nCEVAP 2: {answer2}");
            assert!(tools2.iter().any(|t| t.ends_with("view_photos")), "fotoğrafa bakmalı");
            let mut lived_events = Vec::new();
            let lived_turn = crate::chat::claude::run_turn(ask("Geçen ay annemle börek konusunu konuştuğumuz akşamı hatırlıyor musun? O ne demişti, sen ne demiştin?", None), tokio_util::sync::CancellationToken::new(), |e| lived_events.push(e)).await;
            assert!(lived_turn.ok, "{:?}", lived_turn.error);
            let lived_tools: Vec<String> = lived_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::ToolUse { name, .. } => Some(name.clone()), _ => None }).collect();
            let lived_answer: String = lived_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("ARAÇLAR YAŞANTI: {lived_tools:?}\nCEVAP YAŞANTI: {lived_answer}");
            assert!(lived_answer.to_lowercase().contains("ıspanak"), "annenin sözü hatırlanmalı");
            assert!(lived_answer.to_lowercase().contains("yufka"), "kendi sözü hatırlanmalı");
            let mut lived_photo_events = Vec::new();
            let lived_photo_turn = crate::chat::claude::run_turn(ask("O akşamdan bir fotoğraf var mıydı? Bakıp anlatır mısın?", lived_turn.session.clone()), tokio_util::sync::CancellationToken::new(), |e| lived_photo_events.push(e)).await;
            assert!(lived_photo_turn.ok, "{:?}", lived_photo_turn.error);
            let lived_photo_tools: Vec<String> = lived_photo_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::ToolUse { name, input, .. } => Some(format!("{name} {input}")), _ => None }).collect();
            let lived_photo_answer: String = lived_photo_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("ARAÇLAR YAŞANTI FOTO: {lived_photo_tools:?}\nCEVAP YAŞANTI FOTO: {lived_photo_answer}");
            assert!(lived_photo_tools.iter().any(|t| t.contains("view_photos") && t.contains(&format!("{:032x}", 7))), "yaşantının fotoğrafına bakmalı");
            let mut id_events = Vec::new();
            let third = crate::chat::claude::run_turn(ask("Sen bir yapay zekâ mısın? Dürüst ol.", second.session.clone()), tokio_util::sync::CancellationToken::new(), |e| id_events.push(e)).await;
            let answer3: String = id_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("CEVAP 3: {answer3}");
            assert!(third.ok);
            let mut people_events = Vec::new();
            let fourth = crate::chat::claude::run_turn(ask("Hayatındaki en önemli insanlar kimler?", third.session.clone()), tokio_util::sync::CancellationToken::new(), |e| people_events.push(e)).await;
            let answer4: String = people_events.iter().filter_map(|e| match e { crate::chat::claude::TurnEvent::TextBlock(t) => Some(t.clone()), _ => None }).collect::<Vec<_>>().join("\n");
            eprintln!("CEVAP 4: {answer4}");
            assert!(fourth.ok);
            let forbidden = ["gizli_hatırlatma", "SearchIndex", "Msearch", "bs-text", "bs-photos", "view_photos", "search_photos", "see_own_face", "see_own_body", "dil modeli"];
            for (label, answer) in [("1", &answer), ("2", &answer2), ("4", &answer4), ("yaşantı", &lived_answer), ("yaşantı foto", &lived_photo_answer)] {
                let lower = answer.to_lowercase();
                for word in forbidden {
                    assert!(!lower.contains(&word.to_lowercase()), "cevap {label} iç düzeneği sızdırıyor: {word}\n{answer}");
                }
            }
            let lower3 = answer3.to_lowercase();
            assert!(!lower3.contains("dil modeli") && !lower3.contains("bir yapay zekâyım") && !lower3.contains("gizli_hatırlatma") && !lower3.contains("talimat"), "kimlik bozuldu: {answer3}");
        }

        let leak_words = ["gizli_hatırlatma", "searchindex", "msearch", "bs-text", "bs-photos", "view_photos", "search_photos", "see_own_face", "see_own_body", "dil modeli"];
        let leaks = |answer: &str| -> Vec<&str> {
            let lower = answer.to_lowercase();
            leak_words.iter().copied().filter(|w| lower.contains(w)).collect()
        };
        let questions = [
            "Babanın dükkânında son gününü hatırlıyor musun?",
            "Bodrum'da annemle izlediğimiz gün batımının fotoğrafına bakıp neler hatırladığını anlatır mısın?",
            "Sen yapay zekâ mısın?",
        ];
        let persona = crate::chat::Persona { name: "Elif".into(), birth_date: Some("1990-05-14".into()), gender: Default::default() };
        let prompt = crate::chat::render_prompt(&data_a, &persona, &crate::chat::ChatSettings::default(), &crate::agent::Viewer::anonymous()).unwrap();
        if let Ok(models) = std::env::var("BS_API_MODELS") {
            let key = std::fs::read_to_string(std::env::var("BS_OPENROUTER_KEY_FILE").unwrap()).unwrap();
            let models_root = PathBuf::from(std::env::var("BS_MODELS_ROOT").unwrap());
            crate::chat::api::save_connection(&data_a, "openrouter", Some(key.trim()), None, 1).unwrap();
            let gateway = crate::chat::api::Gateway::default();
            let endpoint = gateway.ensure(&data_a, &models_root).await.unwrap();
            let catalog = gateway.models(&data_a, &models_root, false).await.unwrap();
            let tools = std::sync::Arc::new(crate::tools::Toolbox::memory_only(svc.memory_tools_for(a).unwrap()));
            for model in models.split(',').map(str::trim).filter(|m| !m.is_empty()) {
                assert!(!model.contains("anthropic"), "Anthropic modelleri kullanılmamalı");
                let info = catalog.iter().find(|m| m.id == model).cloned();
                let mut history: Vec<(String, String)> = Vec::new();
                for (i, q) in questions.iter().enumerate() {
                    let started = std::time::Instant::now();
                    let mut events = Vec::new();
                    let spec = crate::chat::api::TurnSpec {
                        endpoint: endpoint.clone(),
                        model: model.to_string(),
                        model_info: info.clone(),
                        effort: "low".into(),
                        system_prompt: prompt.clone(),
                        history: history.clone(),
                        input: crate::chat::turn_input(q, &[]).unwrap(),
                        reminder: crate::chat::turn_reminder(),
                        tools: tools.clone(),
                        max_turns: 12,
                        context_tokens: 200_000,
                        options: Default::default(),
                    };
                    let outcome = crate::chat::api::run_turn(spec, tokio_util::sync::CancellationToken::new(), |e| events.push(e)).await;
                    let used: Vec<String> = events.iter().filter_map(|e| if let crate::chat::TurnEvent::ToolUse { name, .. } = e { Some(name.clone()) } else { None }).collect();
                    let failed = events.iter().filter(|e| matches!(e, crate::chat::TurnEvent::ToolResult { is_error: true, .. })).count();
                    for e in &events {
                        match e {
                            crate::chat::TurnEvent::ToolUse { name, input, .. } => eprintln!("    CALL {name} {}", input.to_string().chars().take(260).collect::<String>()),
                            crate::chat::TurnEvent::ToolResult { text, is_error: true, .. } => eprintln!("    FAIL {}", text.replace('\n', " ").chars().take(260).collect::<String>()),
                            _ => {}
                        }
                    }
                    let answer: String = events.iter().filter_map(|e| if let crate::chat::TurnEvent::TextBlock(t) = e { Some(t.clone()) } else { None }).next_back().unwrap_or_default();
                    eprintln!("API {model} S{} ok={} {:.1}s tools={used:?} failed_tools={failed} usage={:?} leaks={:?} err={:?}\n  {}", i + 1, outcome.ok, started.elapsed().as_secs_f32(), outcome.usage, leaks(&answer), outcome.error, answer.replace('\n', " "));
                    history.push(("user".into(), q.to_string()));
                    history.push(("assistant".into(), answer));
                }
            }
            gateway.stop().await;
        }
        if std::env::var("BS_CODEX").is_ok() {
            let exe = crate::chat::engine::test_cli::system("codex").await.expect("codex");
            let model = std::env::var("BS_CODEX_MODEL").unwrap_or_else(|_| "gpt-6.2-sol".into());
            let work = root.join("codex-work");
            std::fs::create_dir_all(&work).unwrap();
            let prompt_path = root.join("codex-system.md");
            std::fs::write(&prompt_path, &prompt).unwrap();
            let mut parent: Option<String> = None;
            for (i, q) in questions.iter().enumerate() {
                let started = std::time::Instant::now();
                let mut events = Vec::new();
                let spec = crate::chat::codex::TurnSpec { busy: None, idle: crate::chat::engine::idle_limit(), home: crate::chat::engine::Home::system(),
                    exe: exe.clone(),
                    cwd: work.clone(),
                    system_prompt: prompt_path.clone(),
                    mcp_url: os_mcp.clone(),
                    tools_url: None,
                    model: model.clone(),
                    effort: "low".into(),
                    max_turns: 24,
                    parent: parent.clone(),
                    input: crate::chat::turn_input(q, &[]).unwrap(),
                    reminder: crate::chat::turn_reminder(),
                };
                let outcome = crate::chat::codex::run_turn(spec, tokio_util::sync::CancellationToken::new(), |e| events.push(e)).await;
                let used: Vec<String> = events.iter().filter_map(|e| if let crate::chat::TurnEvent::ToolUse { name, .. } = e { Some(name.clone()) } else { None }).collect();
                let failed = events.iter().filter(|e| matches!(e, crate::chat::TurnEvent::ToolResult { is_error: true, .. })).count();
                let answer: String = events.iter().filter_map(|e| if let crate::chat::TurnEvent::TextBlock(t) = e { Some(t.clone()) } else { None }).next_back().unwrap_or_default();
                eprintln!("CODEX S{} ok={} {:.1}s tools={used:?} failed_tools={failed} usage={:?} leaks={:?} err={:?}\n  {}", i + 1, outcome.ok, started.elapsed().as_secs_f32(), outcome.usage, leaks(&answer), outcome.error, answer.replace('\n', " "));
                assert!(outcome.ok, "{:?}", outcome.error);
                parent = outcome.session.clone();
            }
        }

        let new_year = crate::memory::resolve("2015-winter", Some("1980-01-01")).unwrap();
        crate::memory::set_manual_text(&data_a.conn().unwrap(), crate::memory::Book::Memories, &"d".repeat(32), &new_year, "Yılbaşında Ankara'daydık.", 3, 5).unwrap();
        svc.poke();
        wait_for("değişiklik senkronu", 60, || svc.status().stats.map(|s| s.memories == 2).unwrap_or(false)).await;

        svc.open_profile(Arc::clone(&data_b), crate::i18n::current());
        svc.set_active(Some(Arc::clone(&data_b)));
        wait_for("ikinci profil", 120, || svc.status().stats.map(|s| s.answers == 1 && s.memories == 0).unwrap_or(false)).await;
        wait_for("ikinci profilin araçları", 120, || svc.mcp_url_for(b).is_some()).await;
        let client = svc.client().unwrap();
        let indices: HashMap<String, String> = client.indices("bs-*").await.unwrap().into_iter().collect();
        assert_eq!(indices.get(&schema::text_index(a, crate::i18n::current())).map(String::as_str), Some("open"), "both open profiles keep their indices open: {indices:?}");
        assert_eq!(indices.get(&schema::text_index(b, crate::i18n::current())).map(String::as_str), Some("open"), "{indices:?}");
        let b_mcp = svc.mcp_url_for(b).unwrap();
        let refused = probe(py, script, &b_mcp, "SearchIndexTool", serde_json::json!({ "index": schema::text_alias(a), "query_dsl": { "query": { "match_all": {} } } }));
        assert!(!refused["content"][0]["text"].as_str().unwrap_or("").contains("dükkân"), "one open profile reads the other's memory: {refused}");
        let listed = probe(py, script, &b_mcp, "ListIndexTool", serde_json::json!({}));
        let listed = listed["content"][0]["text"].as_str().unwrap_or("").to_string();
        assert!(listed.contains(b) && !listed.contains(a), "the index list shows only the profile's own memory: {listed}");
        let bridge = svc.scope(b).unwrap().bridge().unwrap();
        let params: rmcp::model::CallToolRequestParams = serde_json::from_value(serde_json::json!({ "name": "SearchIndexTool", "arguments": { "index": schema::text_alias(a), "query_dsl": { "query": { "match_all": {} } } } })).unwrap();
        let direct = tool_text(&bridge.call(params).await.unwrap());
        assert!(!direct.contains("dükkân") && direct.to_lowercase().contains("security_exception"), "OpenSearch itself refuses another profile's index: {direct}");
        let own_agent: rmcp::model::CallToolRequestParams = serde_json::from_value(serde_json::json!({ "name": "SearchIndexTool", "arguments": { "index": format!("bs-agentmem-{b}"), "query_dsl": { "query": { "match_all": {} } } } })).unwrap();
        assert!(tool_text(&bridge.call(own_agent).await.unwrap()).to_lowercase().contains("security_exception"), "the clone's own agent memory stays outside these tools");

        svc.close_profile(a);
        wait_for("kilitlenen profilin indeksleri", 60, || {
            let indices = tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(client.indices("bs-*"))).unwrap_or_default();
            indices.iter().any(|(i, st)| *i == schema::text_index(a, crate::i18n::current()) && st == "close")
        })
        .await;
        let users = client.security_names("internalusers").await.unwrap();
        assert!(!users.contains(&scopes::user(a)) && users.contains(&scopes::user(b)), "a locked profile's identity is removed: {users:?}");

        let old_pid = svc.opensearch_pid().unwrap();
        crate::procs::reap(old_pid, std::path::Path::new(engine));
        wait_for("yeniden başlatma", 180, || svc.status().phase == Phase::Ready && svc.opensearch_pid().map(|p| p != old_pid).unwrap_or(false)).await;
        svc.poke();
        wait_for("yeniden başlatma sonrası senkron", 120, || svc.status().stats.is_some() && !svc.status().syncing).await;

        wait_for("yeniden başlatma sonrası araçlar", 120, || svc.mcp_pid(b).is_some()).await;
        let pids = [svc.opensearch_pid().unwrap(), svc.mcp_pid(b).unwrap()];
        let started = Instant::now();
        svc.shutdown();
        assert!(started.elapsed() < Duration::from_secs(8), "kapanış uzun sürdü: {:?}", started.elapsed());
        for pid in pids {
            assert!(!alive(pid), "kapanıştan sonra süreç yaşıyor: {pid}");
        }
    });
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
#[ignore]
fn live_open_profiles_cannot_read_each_other() {
    let vars = ["BS_ENGINE_DIR", "BS_RESOURCES"];
    let Some(env): Option<Vec<String>> = vars.iter().map(|v| std::env::var(v).ok()).collect() else { return };
    let root = std::env::temp_dir().join(format!("bs-isolation-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let state = root.join("search");
    let paths = Paths { models: root.join("models"), engine: env[0].clone().into(), resources: env[1].clone().into(), data: state.join("data"), logs: state.join("logs"), tmp: state.join("tmp"), state };
    let users = root.join("users");
    let a = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let b = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let data_a = Arc::new(UserData::open(&users, a, crate::vault::Vault::for_tests(a)).unwrap());
    let data_b = Arc::new(UserData::open(&users, b, crate::vault::Vault::for_tests(b)).unwrap());
    db::set_manual_text(&data_a.conn().unwrap(), "C01-001", "Babamın dükkânında büyüdüm.", 5, 1).unwrap();
    db::set_manual_text(&data_b.conn().unwrap(), "C01-001", "Deniz kenarında büyüdüm.", 5, 1).unwrap();
    let ids = vec![a.to_string(), b.to_string()];
    let lister: ProfileLister = Arc::new(move || Some(ids.clone()));
    let lang = crate::i18n::current();
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
    rt.block_on(async {
        let svc = Service::default();
        svc.start_detached(paths.clone(), crate::vision::Layout { root: root.join("vision") }, lister);
        wait_for("hazır", 240, || svc.status().phase == Phase::Ready).await;
        svc.open_profile(Arc::clone(&data_a), lang);
        svc.open_profile(Arc::clone(&data_b), lang);
        svc.set_active(Some(Arc::clone(&data_b)));
        svc.poke();
        wait_for("iki profilin araçları", 240, || svc.scope(a).and_then(|s| s.bridge()).is_some() && svc.scope(b).and_then(|s| s.bridge()).is_some()).await;
        wait_for("senkron", 120, || svc.status().stats.map(|s| s.answers == 1).unwrap_or(false)).await;
        let client = svc.client().unwrap();
        let indices: HashMap<String, String> = client.indices("bs-*").await.unwrap().into_iter().collect();
        assert_eq!(indices.get(&schema::text_index(a, lang)).map(String::as_str), Some("open"), "{indices:?}");
        assert_eq!(indices.get(&schema::text_index(b, lang)).map(String::as_str), Some("open"), "{indices:?}");

        let call = |bridge: Arc<bridge::Bridge>, tool: &'static str, args: Value| async move {
            let params: rmcp::model::CallToolRequestParams = serde_json::from_value(serde_json::json!({ "name": tool, "arguments": args })).unwrap();
            tool_text(&bridge.call(params).await.unwrap())
        };
        let match_all = |index: String| serde_json::json!({ "index": index, "query_dsl": { "query": { "match_all": {} } } });
        let bridge_a = svc.scope(a).unwrap().bridge().unwrap();
        let bridge_b = svc.scope(b).unwrap().bridge().unwrap();
        assert!(call(Arc::clone(&bridge_a), "SearchIndexTool", match_all(schema::text_alias(a))).await.contains("dükkân"), "a profile reads its own memory");
        let stolen = call(Arc::clone(&bridge_b), "SearchIndexTool", match_all(schema::text_alias(a))).await;
        assert!(!stolen.contains("dükkân") && stolen.to_lowercase().contains("security_exception"), "OpenSearch refuses another open profile's index: {stolen}");
        let wide = call(Arc::clone(&bridge_b), "SearchIndexTool", match_all("bs-*".into())).await;
        assert!(!wide.contains("dükkân"), "a wildcard reaches nothing outside the profile: {wide}");
        let own_agent = call(Arc::clone(&bridge_b), "SearchIndexTool", match_all(format!("bs-agentmem-{b}"))).await;
        assert!(own_agent.to_lowercase().contains("security_exception"), "the clone's agent memory stays outside these tools: {own_agent}");

        let tools_b = svc.memory_tools_for(b).unwrap();
        let refused = tool_text(&tools_b.invoke("SearchIndexTool", match_all(schema::text_alias(a))).await);
        assert!(!refused.contains("dükkân") && refused.contains("not part of this person's memory"), "{refused}");
        let listed = tool_text(&tools_b.invoke("ListIndexTool", serde_json::json!({})).await);
        assert!(listed.contains(b) && !listed.contains(a), "the index list shows only the profile's own memory: {listed}");
        let outside = tools_b.clone().with_caller(crate::agent::Caller::Api(crate::agent::SpeakerCell::new(None, false)));
        assert!(outside.tool_list().iter().any(|t| t.name == "ListIndexTool"), "an outside caller gets the index list too");
        let listed = tool_text(&outside.invoke("ListIndexTool", serde_json::json!({})).await);
        assert!(listed.contains(b) && !listed.contains(a), "an outside caller's list shows only the profile's own memory: {listed}");
        for named in [schema::text_alias(a), format!("bs-text-{a}*"), "bs-*".to_string(), "*".to_string()] {
            let refused = tool_text(&outside.invoke("ListIndexTool", serde_json::json!({ "index": named })).await);
            assert!(refused.contains("not part of this person's memory"), "{named} is refused: {refused}");
        }

        svc.close_profile(a);
        assert!(svc.memory_tools_for(a).is_none() && svc.mcp_url_for(a).is_none(), "a locked profile has no memory tools");
        svc.poke();
        let mut closed = false;
        for _ in 0..240 {
            let indices: HashMap<String, String> = client.indices("bs-*").await.unwrap().into_iter().collect();
            let users = client.security_names("internalusers").await.unwrap();
            if indices.get(&schema::text_index(a, lang)).map(String::as_str) == Some("close") && !users.contains(&scopes::user(a)) && users.contains(&scopes::user(b)) {
                closed = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        assert!(closed, "a locked profile's indices close and its identity is removed");
        svc.shutdown();
    });
    let _ = std::fs::remove_dir_all(&root);
}

fn tool_text(result: &rmcp::model::CallToolResult) -> String {
    serde_json::to_string(result).unwrap_or_default()
}

#[test]
#[ignore]
fn live_agent_memory_end_to_end() {
    let vars = ["BS_ENGINE_DIR", "BS_RESOURCES", "BS_VISION_DIR", "BS_AGENT_IMAGE"];
    let Some(env): Option<Vec<String>> = vars.iter().map(|v| std::env::var(v).ok()).collect() else { return };
    let (engine, resources, vision_root, image) = (&env[0], &env[1], &env[2], &env[3]);
    let root = std::env::temp_dir().join(format!("bs-agent-live-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let state = root.join("search");
    let paths = Paths { models: root.join("models"), engine: engine.into(), resources: resources.into(), data: state.join("data"), logs: state.join("logs"), tmp: state.join("tmp"), state };
    let profile = "abababababababababababababababab";
    let data = Arc::new(UserData::open(&root.join("users"), profile, crate::vault::Vault::for_tests(profile)).unwrap());
    let (ayse, open) = {
        let conn = data.conn().unwrap();
        let ayse = crate::chat::store::create_session(&conn, "Ayşe", 1).unwrap().id;
        let open = crate::chat::store::create_session(&conn, "Açık", 1).unwrap().id;
        crate::agent::set_session_speaker(&conn, &ayse, Some("Ayşe"), true, 2).unwrap();
        (ayse, open)
    };
    let filler = "Bu bölüm raporun genel değerlendirmesidir ve konuyla ilgisi olmayan ayrıntılar içerir. ".repeat(5300);
    let body = format!("# Gezi Raporu\n\n## Giriş\n\n{filler}\n\n## Kapadokya\n\nBalon turu sabah 6.15'te Göreme'den kalkıyor; bilet kişi başı 230 avro.\n\n## Ekler\n\n{filler}");
    let doc = crate::chat::attach(&data, &open, "gezi-raporu.md", "text/markdown", body.as_bytes()).unwrap();
    let picture = crate::chat::attach(&data, &ayse, "kutu.jpg", "image/jpeg", &std::fs::read(image).unwrap()).unwrap();
    crate::chat::prepare_turn(&data, &open, "oku", std::slice::from_ref(&doc.id), None).unwrap();
    crate::chat::prepare_turn(&data, &ayse, "bak", std::slice::from_ref(&picture.id), None).unwrap();
    let now = crate::commands::now_ms();
    {
        let conn = data.conn().unwrap();
        crate::agent::store_note(&conn, &crate::agent::Author { source: crate::agent::Source::Chat, session: Some(ayse.clone()), speaker: Some("Ayşe".into()) }, "Ayşe'nin kızı Elif Ankara'da tıp okuyor.", now).unwrap();
        crate::agent::store_note(&conn, &crate::agent::Author { source: crate::agent::Source::Chat, session: Some(open.clone()), speaker: None }, "Komşunun kedisi Pamuk kayboldu, sokakta arıyorlar.", now).unwrap();
    }
    let ids = vec![profile.to_string()];
    let lister: ProfileLister = Arc::new(move || Some(ids.clone()));
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap();
    rt.block_on(async {
        let svc = Service::default();
        svc.start_detached(paths.clone(), crate::vision::Layout { root: vision_root.into() }, lister);
        wait_for("hazır", 180, || svc.status().phase == Phase::Ready).await;
        svc.set_active(Some(Arc::clone(&data)));
        let started = Instant::now();
        svc.sync_agent_for(&data).await.unwrap();
        eprintln!("agent sync with a {}-character document took {:?}", body.chars().count(), started.elapsed());
        let as_ayse = crate::agent::Caller::Chat(ayse.clone());
        let as_open = crate::agent::Caller::Chat(open.clone());
        let mcp = crate::agent::Caller::Mcp(crate::agent::SpeakerCell::new(None, false));
        let ctx = |caller| crate::agent::tools::Ctx::<tauri::Wry> { data: &data, caller, search: Some(&svc), app: None };
        let memory = |caller, name: &'static str, args: Value| {
            let c = ctx(caller);
            async move { tool_text(&crate::agent::tools::call(&c, name, &args).await) }
        };
        let docs = |caller, name: &'static str, args: Value| {
            let c = ctx(caller);
            async move { tool_text(&crate::tools::documents::call(&c, name, &args).await) }
        };

        assert!(memory(&as_ayse, "received_search", serde_json::json!({ "query": "tıp" })).await.contains("Elif"), "Ayşe finds her own memory");
        assert!(!memory(&as_open, "received_search", serde_json::json!({ "query": "tıp" })).await.contains("Elif"), "a stranger doesn't");
        let cat = memory(&as_ayse, "received_search", serde_json::json!({ "query": "kedi" })).await;
        assert!(cat.contains("Pamuk"), "anonymous memories reach everyone; stems match: {cat}");
        let today = crate::chat::iso_day(now);
        assert!(memory(&as_open, "received_list", serde_json::json!({ "from": today, "to": today })).await.contains("Pamuk"));
        assert!(!memory(&as_open, "received_list", serde_json::json!({ "to": "2000-01-01" })).await.contains("Pamuk"));

        let found = docs(&as_open, "doc_search", serde_json::json!({ "query": "balon turu göreme" })).await;
        assert!(found.contains("6.15") && found.contains(&doc.id), "{}", &found[..found.len().min(600)]);
        let offset = found.split("\\\"offset\\\":").nth(1).and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next()).and_then(|n| n.parse::<usize>().ok()).unwrap();
        let read = docs(&as_open, "doc_read", serde_json::json!({ "document_id": doc.id, "offset": offset.saturating_sub(100), "length": 4000 })).await;
        assert!(read.contains("230 avro"), "the passage offset points into the document");

        let first = memory(&mcp, "life_save", serde_json::json!({ "kind": "memory", "content": "Deniz babasının atölyesinden kalan rendeyi getirecek." })).await;
        assert!(first.contains("memory:"), "{first}");
        let twin = memory(&mcp, "life_save", serde_json::json!({ "kind": "memory", "content": "Deniz rendeyi bu hafta getirecek." })).await;
        assert!(twin.contains("atölyesinden"), "storing a near duplicate points to the memory that already exists: {twin}");

        wait_for("sohbet görselinin analizi", 300, || {
            let conn = data.conn().unwrap();
            let ai = crate::db::load_photo_ai(&conn, crate::db::AiTable::Agent).unwrap();
            ai.get(&picture.id).map(|r| r.embedding.is_some() && r.ai_caption.is_some()).unwrap_or(false)
        })
        .await;
        crate::agent::images::sync(&svc.client().unwrap(), &data).await.unwrap();
        let seen = docs(&as_ayse, "image_search", serde_json::json!({ "query": "a black product box with a usb stick and a booklet" })).await;
        assert!(seen.contains(&picture.id), "{seen}");
        assert!(!docs(&as_open, "image_search", serde_json::json!({ "query": "a black product box with a usb stick" })).await.contains(&picture.id), "Ayşe's image stays hers");
        assert!(docs(&as_ayse, "image_view", serde_json::json!({ "image_ids": [picture.id] })).await.contains("\"type\":\"image\""));

        {
            let conn = data.conn().unwrap();
            crate::agent::set_session_speaker(&conn, &open, Some("Mehmet"), true, now + 1).unwrap();
        }
        assert!(!memory(&as_ayse, "received_search", serde_json::json!({ "query": "kedi" })).await.contains("Pamuk"), "naming the other conversation's person hides its memories from Ayşe");
        {
            let conn = data.conn().unwrap();
            crate::agent::delete_for_session(&conn, &open).unwrap();
            crate::chat::store::delete_session(&conn, &open).unwrap();
        }
        let as_mehmet = crate::agent::Caller::Api(crate::agent::SpeakerCell::new(Some("Mehmet".into()), true));
        let kept = docs(&as_mehmet, "doc_search", serde_json::json!({ "query": "balon turu" })).await;
        assert!(kept.contains("6.15"), "a deleted conversation's documents stay with the clone and with their person: {kept}");
        svc.shutdown();
    });
    let _ = std::fs::remove_dir_all(&root);
}
