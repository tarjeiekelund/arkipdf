//! Flytter innstillingene fra da app-ID-en var `no.blad.pdf`.
//!
//! Windows legger nettleserdataene (innstillinger, «Nylig åpnet» og signaturen)
//! i `%LOCALAPPDATA%\<app-ID>`. Mappa flyttes før det første vinduet lages.
//! Bruker bare standardbiblioteket, så testene kan kjøres for seg:
//! `rustc --edition 2021 --test src-tauri/src/migrate.rs`
use std::fs;
use std::path::Path;
use std::time::Duration;

const OLD_ID: &str = "no.blad.pdf";

/// Flytter mappa til den gamle ID-en under `base`. Finnes den nye fra før,
/// røres ingenting. Prøver noen ganger, for rett etter en oppdatering kan den
/// gamle versjonen fortsatt holde på filene. True hvis mappa ble flyttet.
pub fn move_data(base: &Path, new_id: &str, attempts: u32, wait: Duration) -> bool {
    let old = base.join(OLD_ID);
    let new = base.join(new_id);
    for i in 0..attempts {
        if !old.is_dir() || new.exists() {
            return false;
        }
        if fs::rename(&old, &new).is_ok() {
            return true;
        }
        if i + 1 < attempts {
            std::thread::sleep(wait);
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const NEW_ID: &str = "no.arkipdf";

    fn base(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("arkipdf-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn run(dir: &Path) -> bool {
        move_data(dir, NEW_ID, 2, Duration::from_millis(1))
    }

    #[test]
    fn moves_old_data_once() {
        let dir = base("flytt");
        fs::create_dir_all(dir.join(OLD_ID).join("EBWebView")).unwrap();
        fs::write(dir.join(OLD_ID).join("EBWebView").join("data"), "signatur").unwrap();
        assert!(run(&dir));
        assert_eq!(fs::read_to_string(dir.join(NEW_ID).join("EBWebView").join("data")).unwrap(), "signatur");
        assert!(!dir.join(OLD_ID).exists());
        assert!(!run(&dir));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn keeps_new_data() {
        let dir = base("behold");
        for (id, text) in [(OLD_ID, "gammel"), (NEW_ID, "ny")] {
            fs::create_dir_all(dir.join(id)).unwrap();
            fs::write(dir.join(id).join("data"), text).unwrap();
        }
        assert!(!run(&dir));
        assert_eq!(fs::read_to_string(dir.join(NEW_ID).join("data")).unwrap(), "ny");
        assert_eq!(fs::read_to_string(dir.join(OLD_ID).join("data")).unwrap(), "gammel");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn nothing_to_move() {
        let dir = base("tom");
        assert!(!run(&dir));
        assert!(!dir.join(NEW_ID).exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
