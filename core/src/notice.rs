//! Messages of Windows, for tasks that start and end while nobody looks at the app.
//! The service writes the title and the text (app/bridge/tasks). A click on the message opens the page that it names.

use serde_json::Value;
use tauri::AppHandle;
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
    core::{HSTRING, IInspectable},
};

/// The installer gives the shortcut in the Start menu this name. Windows only shows messages of programs that have one.
fn own_name(app: &AppHandle) -> HSTRING {
    HSTRING::from(&app.config().identifier)
}

/// Letters that mean something else in XML. What a model wrote may have any of them.
fn safe(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control())
        .take(300)
        .fold(String::new(), |mut all, c| {
            match c {
                '&' => all.push_str("&amp;"),
                '<' => all.push_str("&lt;"),
                '>' => all.push_str("&gt;"),
                '"' => all.push_str("&quot;"),
                '\'' => all.push_str("&apos;"),
                _ => all.push(c),
            }
            all
        })
}

fn page(title: &str, text: &str) -> String {
    format!("<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual><audio silent=\"true\"/></toast>", safe(title), safe(text))
}

pub fn show(app: &AppHandle, said: &str) {
    let Ok(notice) = serde_json::from_str::<Value>(said) else { return };
    let text = |name: &str| notice[name].as_str().unwrap_or_default().to_owned();
    let (title, body, target) = (text("title"), text("text"), text("page"));
    // Without a message the page Tasks still shows everything.
    let _ = (|| -> windows::core::Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(page(&title, &body)))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        let handle = app.clone();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| {
            crate::service::tell(&handle, &format!("tray show {target}"));
            crate::show(&handle);
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&own_name(app))?.Show(&toast)
    })();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_of_a_model_cannot_change_the_message() {
        let made = page("News <b>", "Tom & Jerry</text><text>\"more\"\u{7}");
        assert!(made.contains("News &lt;b&gt;") && made.contains("Tom &amp; Jerry&lt;/text&gt;&lt;text&gt;&quot;more&quot;<"));
        let xml = XmlDocument::new().unwrap();
        xml.LoadXml(&HSTRING::from(made)).unwrap();
    }
}
