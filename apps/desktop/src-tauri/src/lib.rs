mod db;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;

/// Traz a janela principal para a frente, mesmo escondida na bandeja.
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        // O Windows às vezes só pisca a barra de tarefas no set_focus.
        // Ficar por cima por um instante garante que a janela apareça.
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        let _ = w.set_always_on_top(false);
    }
}

/// Notificação do Windows. Com `summon`, a janela também abre.
#[tauri::command]
fn remind(app: AppHandle, title: String, body: String, summon: bool) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())?;
    if summon {
        show_main(&app);
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct HttpResponse {
    status: u16,
    body: String,
}

/// GET na HenrikDev API. Só aceita esse endereço: a chave nunca vai para outro lugar.
#[tauri::command]
async fn henrik_get(url: String, api_key: String) -> Result<HttpResponse, String> {
    if !url.starts_with("https://api.henrikdev.xyz/valorant/") {
        return Err("Endereço não permitido".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("HunterSystemValorant/0.2")
        .build()
        .map_err(|e| e.to_string())?;
    let res = client
        .get(&url)
        .header("Authorization", api_key)
        .send()
        .await
        .map_err(|e| format!("Sem conexão com a API: {e}"))?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(HttpResponse { status, body })
}

/// Só registra o início automático na versão instalada. Rodar pelo
/// `npm run desktop` ou direto da pasta `target` não mexe no registro.
fn is_installed_build() -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    match std::env::current_exe() {
        Ok(p) => !p.to_string_lossy().to_lowercase().contains("\\target\\"),
        Err(_) => false,
    }
}

pub fn run() {
    tauri::Builder::default()
        // Precisa ser o primeiro: abrir o app de novo só foca o que já está aberto.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // %APPDATA%\com.hunter.valorant\hunter.db
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let database = db::Db::open(&dir.join("hunter.db"))?;
            app.manage(database);

            if is_installed_build() {
                let auto = app.autolaunch();
                if !auto.is_enabled().unwrap_or(false) {
                    let _ = auto.enable();
                }
            }

            let open = MenuItem::with_id(app, "open", "Abrir Hunter System Valorant", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Sair (para de cobrar até religar o PC)", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("ícone do app"))
                .tooltip("Hunter System Valorant")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        // O X da janela esconde na bandeja. O app continua contando o prazo.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![db::db_exec, db::db_run, db::db_all, remind, henrik_get])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Hunter System Valorant");
}
