//! The text every label in the native menu carries, per UI language (TASK-75).
//!
//! **The predefined items are in the table too.** muda gives them English text of
//! its own (muda-0.20.0 `src/items/predefined.rs`) and no platform translates it,
//! so an item mallow passes no text to stays English under a Japanese UI.
//!
//! **Labels are mnemonic-encoded**, which is muda's own format on every backend:
//! `&` marks the next character, AppKit strips the marker and GTK turns it into
//! its own. The English labels of the predefined items keep muda's markers, so an
//! English menu reads exactly as it did before the table existed; a Japanese
//! label carries a marker in the Windows / Linux `(&X)` form exactly where its
//! English one does, and never on macOS, where the parenthesis would be drawn.

/// The two UI languages, spelled as `lib/i18n`'s `Lang` spells them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum MenuLanguage {
    Ja,
    /// The language the menu is built in before any window has reported one —
    /// English, which is what the menu was before it followed the UI.
    #[default]
    En,
}

impl MenuLanguage {
    pub fn from_code(code: &str) -> Option<Self> {
        match code {
            "ja" => Some(Self::Ja),
            "en" => Some(Self::En),
            _ => None,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::Ja => "ja",
            Self::En => "en",
        }
    }
}

/// Every label the menu carries. The application menu's own title is not one:
/// it is the app's name on macOS, in every language.
///
/// Each platform composes only some of these (Help is not on macOS, Quit is
/// only there), and the table is written and tested whole on every platform.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Label {
    File,
    Edit,
    View,
    Window,
    Help,
    NewWindow,
    Open,
    OpenRecent,
    NoRecentFolders,
    ClearRecent,
    Print,
    ExportPdf,
    Settings,
    CloseWindow,
    Exit,
    ToggleExplorer,
    Back,
    Forward,
    Find,
    FindNext,
    FindPrevious,
    InstallCommand,
    UninstallCommand,
    About,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Quit,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
    Minimize,
    Zoom,
}

/// Whether labels follow macOS's wording rather than Windows' and Linux's.
/// `text` takes it as an argument so both answers are covered by a test on one
/// machine, as `recent_label` takes its mnemonic rule.
pub const MAC_WORDING: bool = cfg!(target_os = "macos");

/// The text `label` carries in `language`.
///
/// **macOS wording is the system's own** — Japanese macOS says ペースト, しまう and
/// mallow を終了 where Windows says 貼り付け — while 「ウィンドウ」 follows
/// `lib/i18n` rather than macOS's 「ウインドウ」, so the menu and the app's own UI
/// name one thing one way.
pub fn text(language: MenuLanguage, label: Label, mac: bool) -> &'static str {
    use Label::*;
    match language {
        MenuLanguage::En => match label {
            File => "File",
            Edit => "Edit",
            View => "View",
            Window => "Window",
            Help => "Help",
            NewWindow => "New Window",
            Open => "Open…",
            OpenRecent => "Open Recent",
            NoRecentFolders => "No Recent Folders",
            ClearRecent => "Clear Recent",
            Print => "Print…",
            ExportPdf => "Export as PDF…",
            Settings => "Settings…",
            CloseWindow => "Close Window",
            Exit => "&Exit",
            ToggleExplorer => "Toggle Explorer",
            Back => "Back",
            Forward => "Forward",
            Find => "Find…",
            FindNext => "Find Next",
            FindPrevious => "Find Previous",
            InstallCommand => "Install 'mallow' Command…",
            UninstallCommand => "Uninstall 'mallow' Command…",
            About if mac => "About mallow",
            About => "&About",
            Services => "Services",
            Hide => "Hide mallow",
            HideOthers => "Hide Others",
            ShowAll => "Show All",
            Quit => "Quit mallow",
            Undo => "Undo",
            Redo => "Redo",
            Cut => "Cu&t",
            Copy => "&Copy",
            Paste => "&Paste",
            SelectAll => "Select &All",
            Minimize => "&Minimize",
            Zoom => "Zoom",
        },
        MenuLanguage::Ja => match label {
            File => "ファイル",
            Edit => "編集",
            View => "表示",
            Window => "ウィンドウ",
            Help => "ヘルプ",
            NewWindow => "新規ウィンドウ",
            Open => "開く…",
            OpenRecent => "最近開いたフォルダ",
            NoRecentFolders => "最近開いたフォルダはありません",
            ClearRecent => "最近開いたフォルダの一覧を消去",
            Print => "印刷…",
            ExportPdf => "PDF として書き出す…",
            Settings => "設定…",
            CloseWindow => "ウィンドウを閉じる",
            Exit if mac => "終了",
            Exit => "終了(&X)",
            ToggleExplorer => "エクスプローラの表示を切り替え",
            Back => "戻る",
            Forward => "進む",
            Find => "検索…",
            FindNext => "次を検索",
            FindPrevious => "前を検索",
            InstallCommand => "mallow コマンドをインストール…",
            UninstallCommand => "mallow コマンドを削除…",
            About if mac => "mallow について",
            About => "mallow について(&A)",
            Services => "サービス",
            Hide => "mallow を隠す",
            HideOthers => "ほかを隠す",
            ShowAll => "すべてを表示",
            Quit => "mallow を終了",
            Undo if mac => "取り消す",
            Undo => "元に戻す",
            Redo => "やり直す",
            Cut if mac => "カット",
            Cut => "切り取り(&T)",
            Copy if mac => "コピー",
            Copy => "コピー(&C)",
            Paste if mac => "ペースト",
            Paste => "貼り付け(&P)",
            SelectAll if mac => "すべてを選択",
            SelectAll => "すべて選択(&A)",
            Minimize if mac => "しまう",
            Minimize => "最小化(&M)",
            Zoom => "拡大/縮小",
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Label::*;

    const ALL: [Label; 37] = [
        File,
        Edit,
        View,
        Window,
        Help,
        NewWindow,
        Open,
        OpenRecent,
        NoRecentFolders,
        ClearRecent,
        Print,
        ExportPdf,
        Settings,
        CloseWindow,
        Exit,
        ToggleExplorer,
        Back,
        Forward,
        Find,
        FindNext,
        FindPrevious,
        InstallCommand,
        UninstallCommand,
        About,
        Services,
        Hide,
        HideOthers,
        ShowAll,
        Quit,
        Undo,
        Redo,
        Cut,
        Copy,
        Paste,
        SelectAll,
        Minimize,
        Zoom,
    ];

    fn has_kana_or_kanji(s: &str) -> bool {
        s.chars()
            .any(|c| matches!(c, '\u{3040}'..='\u{30FF}' | '\u{4E00}'..='\u{9FFF}'))
    }

    /// muda's marker, as macOS draws the label: `&` dropped, `&&` kept as one.
    fn without_mnemonic(s: &str) -> String {
        s.replace("&&", "\u{0}").replace('&', "").replace('\u{0}', "&")
    }

    #[test]
    fn every_label_is_japanese_in_japanese_on_both_wordings() {
        for mac in [true, false] {
            for label in ALL {
                let ja = text(MenuLanguage::Ja, label, mac);
                assert!(has_kana_or_kanji(ja), "{label:?} (mac: {mac}) is {ja:?}");
            }
        }
    }

    #[test]
    fn every_label_is_english_in_english_on_both_wordings() {
        for mac in [true, false] {
            for label in ALL {
                let en = text(MenuLanguage::En, label, mac);
                assert!(!en.is_empty() && !has_kana_or_kanji(en), "{label:?} (mac: {mac}) is {en:?}");
            }
        }
    }

    /// The English table is the text the menu carried before it followed the UI:
    /// what mallow wrote itself, and muda's defaults for the predefined items.
    #[test]
    fn the_english_menu_reads_as_it_did_before() {
        assert_eq!(text(MenuLanguage::En, File, true), "File");
        assert_eq!(text(MenuLanguage::En, NoRecentFolders, false), "No Recent Folders");
        assert_eq!(text(MenuLanguage::En, About, true), "About mallow");
        assert_eq!(text(MenuLanguage::En, About, false), "&About");
        assert_eq!(text(MenuLanguage::En, Exit, false), "&Exit");
        assert_eq!(text(MenuLanguage::En, Copy, false), "&Copy");
        assert_eq!(without_mnemonic(text(MenuLanguage::En, Minimize, true)), "Minimize");
    }

    /// A parenthesised marker is the Windows / Linux convention and would be drawn
    /// as `(X)` on macOS, where AppKit only strips the `&`.
    #[test]
    fn no_japanese_label_carries_a_mnemonic_on_macos() {
        for label in ALL {
            let ja = text(MenuLanguage::Ja, label, true);
            assert!(!ja.contains('&') && !ja.contains('('), "{label:?} is {ja:?}");
        }
    }

    /// Keyboard access stays where it was: a Japanese label marks a mnemonic on
    /// Windows and Linux exactly when its English one does.
    #[test]
    fn a_japanese_label_has_a_mnemonic_where_the_english_one_does() {
        for label in ALL {
            let en = text(MenuLanguage::En, label, false);
            let ja = text(MenuLanguage::Ja, label, false);
            assert_eq!(en.contains('&'), ja.contains("(&"), "{label:?}: {en:?} / {ja:?}");
        }
    }

    #[test]
    fn a_language_code_reads_back_as_itself() {
        for language in [MenuLanguage::Ja, MenuLanguage::En] {
            assert_eq!(MenuLanguage::from_code(language.code()), Some(language));
        }
        assert_eq!(MenuLanguage::from_code("fr"), None);
        assert_eq!(MenuLanguage::from_code(""), None);
    }
}
