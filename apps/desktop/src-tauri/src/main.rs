// Em release, não abre a janela de console junto com o app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    hunter_desktop_lib::run()
}
