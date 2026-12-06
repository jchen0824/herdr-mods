use std::collections::HashSet;
use std::fmt;
use std::str::FromStr;

use clap::ValueEnum;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
#[serde(rename_all = "snake_case")]
#[value(rename_all = "snake_case")]
pub enum Status {
    /// The agent is still changing it.
    Working,
    /// Published and waiting for a person.
    Ready,
    /// A person asked for changes.
    ChangesRequested,
    Approved,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Html,
    Markdown,
    Image,
    Svg,
    Pdf,
    Code,
    Url,
    Other,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(try_from = "String")]
pub struct ArtifactId(String);

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(try_from = "f64")]
pub struct Fraction(f64);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(try_from = "String")]
pub struct Page(String);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Author {
    Person,
    Terminal { address: String },
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Upstream {
    pub host: String,
    pub port: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Published {
    New(u32),
    Unchanged(u32),
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Artifact {
    pub id: ArtifactId,
    pub title: String,
    pub source: String,
    pub kind: Kind,
    pub status: Status,
    pub first_publisher: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assigned_terminal: Option<String>,
    pub created: String,
    pub updated: String,
    pub versions: Vec<Version>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Version {
    pub n: u32,
    pub at: String,
    pub file: String,
    pub hash: String,
    pub note: Option<String>,
    #[serde(default)]
    pub resolves: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Comments {
    pub comments: Vec<Comment>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Comment {
    pub id: String,
    pub version: u32,
    pub anchor: Option<Anchor>,
    pub body: String,
    pub author: Author,
    #[serde(default)]
    pub sent_to_agent: bool,
    pub at: String,
    pub open: bool,
    pub resolved_in: Option<u32>,
    #[serde(default)]
    pub replies: Vec<Reply>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Anchor {
    Pin {
        x: Fraction,
        y: Fraction,
        label: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        page: Option<Page>,
    },
    Text {
        quote: String,
        line: Option<u32>,
    },
    Element {
        selector: String,
        label: Option<String>,
        text: Option<String>,
        x: Fraction,
        y: Fraction,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        page: Option<Page>,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Reply {
    pub author: Author,
    pub body: String,
    pub at: String,
}

pub struct Draft {
    pub anchor: Option<Anchor>,
    pub body: String,
    pub author: Author,
}

impl ArtifactId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl FromStr for ArtifactId {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        let folder_safe =
            !text.is_empty() && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if folder_safe { Ok(Self(text.to_owned())) } else { Err(format!("not an artifact id: {text}")) }
    }
}

impl TryFrom<String> for ArtifactId {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        text.parse()
    }
}

impl fmt::Display for ArtifactId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

const MAX_PAGE_LENGTH: usize = 2048;
const ENCODED_DOT: &str = "%2e";

impl FromStr for Page {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        let path = text.split(['?', '#']).next().unwrap_or_default();
        let leaves = path.split('/').any(|segment| {
            let segment = segment.to_ascii_lowercase().replace(ENCODED_DOT, ".");
            segment == ".." || segment == "."
        });
        let inside = !text.is_empty()
            && text.len() <= MAX_PAGE_LENGTH
            && !text.starts_with("//")
            && !path.contains([':', '\\'])
            && !text.chars().any(char::is_control)
            && !leaves;
        if inside { Ok(Self(text.to_owned())) } else { Err(format!("not a page inside the artifact: {text}")) }
    }
}

impl TryFrom<String> for Page {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        text.parse()
    }
}

impl fmt::Display for Page {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl Anchor {
    pub fn page(&self) -> Option<&Page> {
        match self {
            Self::Pin { page, .. } | Self::Element { page, .. } => page.as_ref(),
            Self::Text { .. } => None,
        }
    }
}

impl Fraction {
    pub fn get(self) -> f64 {
        self.0
    }
}

impl TryFrom<f64> for Fraction {
    type Error = String;

    fn try_from(value: f64) -> Result<Self, String> {
        if (0.0..=1.0).contains(&value) {
            Ok(Self(value))
        } else {
            Err(format!("{value} is not a fraction from 0 to 1"))
        }
    }
}

impl fmt::Display for Fraction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(&self.0, f)
    }
}

impl FromStr for Author {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        match text {
            "person" => Ok(Self::Person),
            "" => Err("--author wants person or a terminal address".into()),
            address => Ok(Self::Terminal { address: address.into() }),
        }
    }
}

impl fmt::Display for Author {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Person => f.write_str("the person"),
            Self::Terminal { address } => f.write_str(address),
        }
    }
}

impl Published {
    pub fn version(self) -> u32 {
        match self {
            Self::New(n) | Self::Unchanged(n) => n,
        }
    }
}

pub fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3))
}

pub fn slug(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-');
    if out.is_empty() { "artifact".into() } else { out.chars().take(40).collect() }
}

pub fn artifact_id(source: &str, stem: &str) -> ArtifactId {
    ArtifactId(format!("{}-{:08x}", slug(stem).trim_end_matches('-'), fnv1a(source.as_bytes()) as u32))
}

pub fn artifact_id_for(source: &str, stem: &str, source_of: impl Fn(&ArtifactId) -> Option<String>) -> ArtifactId {
    let first = artifact_id(source, stem);
    (1u32..)
        .map(|attempt| if attempt == 1 { first.clone() } else { ArtifactId(format!("{first}-{attempt}")) })
        .find(|candidate| source_of(candidate).is_none_or(|taken_by| taken_by == source))
        .expect("an unused id exists")
}

pub fn kind_of(file_name: &str) -> Kind {
    let ext = file_name.rsplit_once('.').map_or("", |(_, e)| e).to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => Kind::Html,
        "md" | "markdown" | "mdx" => Kind::Markdown,
        "png" | "jpg" | "jpeg" | "gif" | "webp" => Kind::Image,
        "svg" => Kind::Svg,
        "pdf" => Kind::Pdf,
        "rs" | "js" | "mjs" | "ts" | "tsx" | "jsx" | "py" | "go" | "json" | "toml" | "yaml" | "yml" | "css" | "sh"
        | "sql" | "txt" => Kind::Code,
        _ => Kind::Other,
    }
}

impl Upstream {
    pub fn origin(&self) -> String {
        format!("http://{}:{}", self.host, self.port)
    }
}

const HTTP_SCHEME: &str = "http://";
const HTTP_DEFAULT_PORT: u16 = 80;

pub fn parse_url(url: &str) -> Result<(Upstream, String), String> {
    let rest =
        url.strip_prefix(HTTP_SCHEME).ok_or_else(|| format!("only http:// URLs can be reviewed live (got {url})"))?;
    let (authority, path) = rest.find('/').map_or((rest, "/"), |at| rest.split_at(at));
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host, port.parse().map_err(|_| format!("bad port in {url}"))?),
        None => (authority, HTTP_DEFAULT_PORT),
    };
    if host.is_empty() || host.contains(['@', ' ']) {
        return Err(format!("bad host in {url}"));
    }
    Ok((Upstream { host: host.to_owned(), port }, path.to_owned()))
}

pub fn live_stem(upstream: &Upstream, path: &str) -> String {
    format!("{}-{}{path}", upstream.host, upstream.port)
}

pub fn parse_pin(text: &str) -> Result<(Fraction, Fraction), String> {
    let bad = || format!("--pin wants X,Y as fractions from 0 to 1 (got {text})");
    let fraction =
        |part: &str| part.trim().parse::<f64>().ok().and_then(|v| Fraction::try_from(v).ok()).ok_or_else(bad);
    let (x, y) = text.split_once(',').ok_or_else(bad)?;
    Ok((fraction(x)?, fraction(y)?))
}

impl Artifact {
    pub fn new(id: ArtifactId, title: String, source: String, first_publisher: Option<String>, now: &str) -> Self {
        let kind = kind_of(&source);
        Self {
            id,
            title,
            source,
            kind,
            status: Status::Working,
            first_publisher,
            assigned_terminal: None,
            created: now.into(),
            updated: now.into(),
            versions: Vec::new(),
        }
    }

    pub fn live(id: ArtifactId, url: String, first_publisher: Option<String>, now: &str) -> Self {
        Self { kind: Kind::Url, ..Self::new(id, url.clone(), url, first_publisher, now) }
    }

    pub fn entry_page(&self, version: u32) -> String {
        match self.kind {
            Kind::Url => parse_url(&self.source).map(|(_, path)| path).unwrap_or_default(),
            _ => self.versions.iter().find(|v| v.n == version).map(|v| v.file.clone()).unwrap_or_default(),
        }
    }

    pub fn page_of(&self, comment: &Comment) -> String {
        comment.anchor.as_ref().and_then(Anchor::page).map_or_else(|| self.entry_page(comment.version), Page::to_string)
    }

    pub fn recipient(&self) -> Option<&str> {
        self.assigned_terminal.as_deref().or(self.first_publisher.as_deref())
    }

    pub fn assign(&mut self, terminal: Option<String>) {
        self.assigned_terminal = terminal;
    }

    pub fn latest(&self) -> u32 {
        self.versions.last().map_or(0, |v| v.n)
    }

    pub fn publish(
        &mut self,
        file: &str,
        hash: &str,
        note: Option<String>,
        resolves: &[String],
        now: &str,
    ) -> Published {
        let is_new = self.versions.last().is_none_or(|v| v.hash != hash);
        let n = self.record(is_new, file, hash, note, resolves, now);
        if is_new { Published::New(n) } else { Published::Unchanged(n) }
    }

    pub fn publish_live(&mut self, path: &str, note: Option<String>, resolves: &[String], now: &str) -> u32 {
        self.record(true, path, "", note, resolves, now)
    }

    fn record(
        &mut self,
        is_new: bool,
        file: &str,
        hash: &str,
        note: Option<String>,
        resolves: &[String],
        now: &str,
    ) -> u32 {
        self.updated = now.into();
        if is_new {
            let n = self.latest() + 1;
            self.versions.push(Version {
                n,
                at: now.into(),
                file: file.into(),
                hash: hash.into(),
                note: None,
                resolves: Vec::new(),
            });
        }
        let version = self.versions.last_mut().expect("a version exists after a publish");
        if note.is_some() {
            version.note = note;
        }
        for id in resolves {
            if !version.resolves.contains(id) {
                version.resolves.push(id.clone());
            }
        }
        version.n
    }
}

impl Comments {
    pub fn get(&mut self, id: &str) -> Option<&mut Comment> {
        self.comments.iter_mut().find(|c| c.id == id)
    }

    pub fn open(&self) -> usize {
        self.comments.iter().filter(|c| c.open).count()
    }

    pub fn add(&mut self, version: u32, draft: Draft, taken: &HashSet<String>, now: &str) -> &Comment {
        let mut seed = fnv1a(draft.body.as_bytes());
        let id = loop {
            let id = format!("c_{:06x}", seed & 0xff_ffff);
            if !taken.contains(&id) && !self.comments.iter().any(|c| c.id == id) {
                break id;
            }
            seed = seed.wrapping_add(1);
        };
        self.comments.push(Comment {
            id,
            version,
            anchor: draft.anchor,
            body: draft.body,
            author: draft.author,
            sent_to_agent: false,
            at: now.into(),
            open: true,
            resolved_in: None,
            replies: Vec::new(),
        });
        self.comments.last().expect("just pushed")
    }
}

impl Comment {
    pub fn reply(&mut self, author: Author, body: String, now: &str) {
        self.replies.push(Reply { author, body, at: now.into() });
    }

    pub fn resolve(&mut self, version: Option<u32>) {
        self.open = false;
        self.resolved_in = version;
    }

    pub fn reopen(&mut self) {
        self.open = true;
        self.resolved_in = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft(body: &str) -> Draft {
        Draft { anchor: None, body: body.into(), author: Author::Person }
    }

    #[test]
    fn the_same_source_always_gets_the_same_id_and_ids_are_folder_safe() {
        let id = artifact_id("/site/Pricing Page.html", "Pricing Page");
        assert_eq!(id, artifact_id("/site/Pricing Page.html", "Pricing Page"));
        assert!(id.as_str().starts_with("pricing-page-") && id.as_str().parse::<ArtifactId>().is_ok());
        assert_ne!(id, artifact_id("/other/Pricing Page.html", "Pricing Page"));
        assert!(artifact_id("/x/日本語.md", "日本語").as_str().parse::<ArtifactId>().is_ok());
    }

    #[test]
    fn an_invalid_artifact_id_is_refused() {
        for bad in ["../etc", "", "A", "a/b", "a.b"] {
            assert!(bad.parse::<ArtifactId>().is_err(), "{bad:?}");
            assert!(serde_json::from_value::<ArtifactId>(serde_json::json!(bad)).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn two_sources_whose_ids_collide_get_different_artifacts() {
        let (one, two) = ("/tmp/project-6fd8d800d150/index.html", "/tmp/project-2d7370373d7a/index.html");
        assert_eq!(artifact_id(one, "index"), artifact_id(two, "index"));
        let first = artifact_id_for(one, "index", |_| None);
        let held = |id: &ArtifactId| (*id == first).then(|| one.to_owned());
        let second = artifact_id_for(two, "index", held);
        assert_eq!(second.to_string(), format!("{first}-2"));
        assert_eq!(artifact_id_for(one, "index", held), first);
        let both = |id: &ArtifactId| {
            if *id == first {
                Some(one.to_owned())
            } else if *id == second {
                Some(two.to_owned())
            } else {
                None
            }
        };
        assert_eq!(artifact_id_for(two, "index", both), second);
    }

    #[test]
    fn unchanged_content_adds_no_version_but_keeps_its_note_and_resolves() {
        let mut a = Artifact::new("a-1".parse().unwrap(), "A".into(), "/a.md".into(), None, "t0");
        assert_eq!(a.publish("a.md", "h1", None, &[], "t1"), Published::New(1));
        assert_eq!(a.publish("a.md", "h1", Some("same".into()), &["c_1".into()], "t2"), Published::Unchanged(1));
        assert_eq!(a.publish("a.md", "h2", None, &["c_2".into()], "t3"), Published::New(2));
        assert_eq!(a.versions[0].note.as_deref(), Some("same"));
        assert_eq!(a.versions[0].resolves, ["c_1"]);
        assert_eq!((a.versions[1].resolves.as_slice(), a.updated.as_str()), (["c_2".to_string()].as_slice(), "t3"));
    }

    #[test]
    fn comments_get_distinct_ids_and_resolve_and_reopen() {
        let mut c = Comments::default();
        let first = c.add(1, draft("same"), &HashSet::new(), "t").id.clone();
        let second = c.add(1, draft("same"), &HashSet::new(), "t").id.clone();
        assert_ne!(first, second);
        c.get(&first).unwrap().resolve(Some(2));
        assert_eq!((c.open(), c.get(&first).unwrap().resolved_in), (1, Some(2)));
        c.get(&first).unwrap().reopen();
        assert_eq!((c.open(), c.get(&first).unwrap().resolved_in), (2, None));
    }

    #[test]
    fn kinds_come_from_the_extension() {
        assert_eq!(
            (kind_of("a.HTML"), kind_of("a.md"), kind_of("a.png"), kind_of("a")),
            (Kind::Html, Kind::Markdown, Kind::Image, Kind::Other)
        );
    }

    #[test]
    fn a_fraction_outside_0_to_1_is_refused() {
        assert_eq!(parse_pin("0.5, 0.25").map(|(x, y)| (x.get(), y.get())), Ok((0.5, 0.25)));
        assert!(parse_pin("742,404").is_err() && parse_pin("0.5,-0.1").is_err() && parse_pin("0.5").is_err());
        assert!(Fraction::try_from(1.5).is_err() && Fraction::try_from(f64::NAN).is_err());
        let stored = serde_json::json!({ "kind": "pin", "x": 2.0, "y": 0.5, "label": null });
        assert!(serde_json::from_value::<Anchor>(stored).is_err());
    }

    #[test]
    fn a_live_page_always_gets_a_new_version() {
        let url = "http://localhost:5173/pricing";
        let mut a = Artifact::live("p-1".parse().unwrap(), url.into(), None, "t0");
        assert_eq!((a.kind, a.title.as_str()), (Kind::Url, url));
        assert_eq!((a.publish_live("/pricing", None, &[], "t1"), a.publish_live("/pricing", None, &[], "t2")), (1, 2));
    }

    #[test]
    fn urls_split_into_server_and_path() {
        let local = |port| Upstream { host: "localhost".into(), port };
        assert_eq!(parse_url("http://localhost:5173/pricing?a=1"), Ok((local(5173), "/pricing?a=1".into())));
        assert_eq!(parse_url("http://localhost"), Ok((local(80), "/".into())));
        for bad in ["https://example.com", "http://:80/", "http://a:x/", "http://u@h/"] {
            assert!(parse_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_page_must_stay_inside_the_artifact() {
        for good in ["next.html", "docs/a b.html", "/pricing?plan=pro&back=http://x", "/app#/settings"] {
            assert!(good.parse::<Page>().is_ok(), "{good}");
        }
        for bad in
            ["", "//evil.example/x", "http://evil.example/", "javascript:alert(1)", "../secret.html", "a/../../b"]
        {
            assert!(bad.parse::<Page>().is_err(), "{bad}");
        }
        for bad in ["/a/%2E%2E/b", "./x", "a\\..\\b", "a\nb"] {
            assert!(bad.parse::<Page>().is_err(), "{bad}");
        }
        let stored = serde_json::json!({ "kind": "pin", "x": 0.5, "y": 0.5, "label": null, "page": "../x" });
        assert!(serde_json::from_value::<Anchor>(stored).is_err());
    }

    #[test]
    fn a_comment_without_a_page_is_on_the_entry_page() {
        let mut file = Artifact::new("a-1".parse().unwrap(), "A".into(), "/site/index.html".into(), None, "t");
        file.publish("index.html", "h", None, &[], "t");
        let half = Fraction::try_from(0.5).unwrap();
        let pin =
            |page: Option<&str>| Anchor::Pin { x: half, y: half, label: None, page: page.map(|p| p.parse().unwrap()) };
        let mut comments = Comments::default();
        let draft = |anchor| Draft { anchor: Some(anchor), body: "b".into(), author: Author::Person };
        let old = comments.add(1, draft(pin(None)), &HashSet::new(), "t").clone();
        let linked = comments.add(1, draft(pin(Some("next.html"))), &HashSet::new(), "t").clone();
        assert_eq!((file.page_of(&old), file.page_of(&linked)), ("index.html".into(), "next.html".into()));
        let live = Artifact::live("l-1".parse().unwrap(), "http://localhost:5173/app?x=1".into(), None, "t");
        assert_eq!(live.page_of(&old), "/app?x=1");
        assert!(!serde_json::to_string(&pin(None)).unwrap().contains("page"), "older readers see no new field");
    }

    #[test]
    fn comments_go_to_the_assigned_terminal_else_the_first_publisher() {
        let mut a = Artifact::new("a-1".parse().unwrap(), "A".into(), "/a.md".into(), Some("t7".into()), "t");
        assert_eq!(a.recipient(), Some("t7"));
        assert!(!serde_json::to_string(&a).unwrap().contains("assigned_terminal"), "older readers see no new field");
        a.assign(Some("t9".into()));
        assert_eq!((a.recipient(), a.first_publisher.as_deref()), (Some("t9"), Some("t7")));
        a.assign(None);
        assert_eq!(a.recipient(), Some("t7"));
        let by_person = Artifact::new("b-1".parse().unwrap(), "B".into(), "/b.md".into(), None, "t");
        assert_eq!(by_person.recipient(), None);
    }

    #[test]
    fn an_artifact_stored_before_assignment_existed_still_loads() {
        let stored = serde_json::json!({ "id": "a-1", "title": "A", "source": "/a.md", "kind": "markdown",
            "status": "ready", "first_publisher": "t7", "created": "t", "updated": "t", "versions": [] });
        let a: Artifact = serde_json::from_value(stored).unwrap();
        assert_eq!((a.assigned_terminal.as_deref(), a.recipient()), (None, Some("t7")));
    }

    #[test]
    fn an_author_flag_is_the_person_or_a_terminal_address() {
        assert_eq!("person".parse(), Ok(Author::Person));
        assert_eq!("t7".parse(), Ok(Author::Terminal { address: "t7".into() }));
        assert!("".parse::<Author>().is_err());
    }
}
