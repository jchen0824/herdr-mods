use std::process::Command;

use serde::Serialize;
use serde_json::Value;

use crate::model::{Anchor, Artifact, Comment, Kind};

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(tag = "state", content = "status", rename_all = "snake_case")]
pub enum TerminalState {
    Gone,
    NoAgent,
    Agent(String),
}

fn hc() -> Command {
    Command::new(std::env::var("HERDR_ARTIFACT_HC").ok().filter(|v| !v.is_empty()).unwrap_or_else(|| "hc".into()))
}

pub fn message(a: &Artifact, c: &Comment) -> String {
    let what = if c.replies.is_empty() { "Comment" } else { "Reply in a comment thread" };
    let mut lines = vec![format!("[Herdr artifact] {what} on \"{}\" v{} ({})", a.title, c.version, a.id)];
    match &c.anchor {
        Some(Anchor::Pin { x, y, label, .. }) => lines.push(format!(
            "Pinned at {x:.3},{y:.3} of the rendered page (fractions of its width and height){}",
            label.as_ref().map(|l| format!(": {l}")).unwrap_or_default()
        )),
        Some(Anchor::Text { quote, line }) => {
            lines.push(format!("On{}: \"{quote}\"", line.map(|l| format!(" line {l}")).unwrap_or_default()));
        }
        Some(Anchor::Element { selector, label, text, x, y, .. }) => lines.push(format!(
            "Pinned on the element {}{}, {:.0}% across and {:.0}% down it (selector: {selector})",
            label.as_deref().unwrap_or("?"),
            text.as_ref().filter(|t| !t.is_empty()).map(|t| format!(" \"{t}\"")).unwrap_or_default(),
            x.get() * 100.0,
            y.get() * 100.0
        )),
        None => {}
    }
    if matches!(c.anchor, Some(Anchor::Pin { .. } | Anchor::Element { .. })) {
        lines.push(format!("Page: {}", a.page_of(c)));
    }
    lines.push(format!("\"{}\"", c.body));
    for r in &c.replies {
        lines.push(format!("  {}: \"{}\"", r.author, r.body));
    }
    lines.push(format!("Source: {}", a.source));
    let publish = if a.kind == Kind::Url { format!("--url \"{}\"", a.source) } else { format!("\"{}\"", a.source) };
    lines.push(format!(
        "Reply: herdr-artifact reply {} \"...\" | After fixing: herdr-artifact publish {publish} -m \"what changed\" --resolves {} | Manual: herdr-artifact --skill",
        c.id, c.id
    ));
    lines.join("\n")
}

pub fn type_and_submit(terminal: &str, text: &str) -> Result<(), String> {
    let out = hc().args(["send", terminal, text]).output().map_err(|e| format!("cannot run hc: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let said =
            String::from_utf8_lossy(if out.stderr.is_empty() { &out.stdout } else { &out.stderr }).trim().to_owned();
        Err(if said.is_empty() { format!("hc send to {terminal} failed") } else { said })
    }
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct RunningAgent {
    pub address: String,
    pub name: String,
    pub status: String,
}

fn terminals() -> Result<Vec<Value>, String> {
    let out = hc().args(["ls", "--json"]).output().map_err(|e| format!("cannot run hc: {e}"))?;
    if !out.status.success() {
        return Err("hc ls failed".into());
    }
    let listed: Value = serde_json::from_slice(&out.stdout).map_err(|e| format!("hc ls printed no JSON: {e}"))?;
    Ok(listed["terminals"].as_array().cloned().unwrap_or_default())
}

fn state_in(terminals: &[Value], terminal: &str) -> TerminalState {
    match terminals.iter().find(|t| t["address"] == terminal) {
        None => TerminalState::Gone,
        Some(t) => t["status"].as_str().map_or(TerminalState::NoAgent, |s| TerminalState::Agent(s.to_owned())),
    }
}

fn agents_in(terminals: &[Value]) -> Vec<RunningAgent> {
    terminals
        .iter()
        .filter_map(|t| {
            let address = t["address"].as_str()?;
            let name = ["name", "where", "agent"].iter().find_map(|key| t[key].as_str()).unwrap_or(address);
            Some(RunningAgent { address: address.into(), name: name.into(), status: t["status"].as_str()?.into() })
        })
        .collect()
}

pub fn status(terminal: &str) -> TerminalState {
    state_in(&terminals().unwrap_or_default(), terminal)
}

pub fn running() -> Result<Vec<RunningAgent>, String> {
    terminals().map(|t| agents_in(&t))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::{RunningAgent, TerminalState, agents_in, message, state_in};
    use crate::model::{Anchor, Artifact, Author, Comments, Draft, Fraction};

    #[test]
    fn the_message_names_the_element_the_comment_and_how_to_answer() {
        let a = Artifact::new("p-1".parse().unwrap(), "Pricing".into(), "/site/p.html".into(), Some("t7".into()), "t");
        let mut c = Comments::default();
        let half = Fraction::try_from(0.5).unwrap();
        let anchor = Anchor::Element {
            selector: "body > a".into(),
            label: Some("a.btn".into()),
            text: Some("Book a demo".into()),
            x: half,
            y: half,
            page: Some("plans/next.html".parse().unwrap()),
        };
        let draft = Draft { anchor: Some(anchor), body: "Open the calendar".into(), author: Author::Person };
        let comment = c.add(3, draft, &HashSet::new(), "t").clone();
        let text = message(&a, &comment);
        assert!(
            text.contains("\"Pricing\" v3 (p-1)")
                && text.contains("a.btn \"Book a demo\", 50% across and 50% down it (selector: body > a)")
        );
        assert!(text.contains("\nPage: plans/next.html\n"), "{text}");
        assert!(text.contains("\"Open the calendar\"") && text.contains(&format!("reply {}", comment.id)));
        assert!(text.contains(&format!("publish \"/site/p.html\" -m \"what changed\" --resolves {}", comment.id)));
    }

    #[test]
    fn a_pin_without_a_page_names_the_entry_page() {
        let mut a = Artifact::new("p-1".parse().unwrap(), "P".into(), "/site/p.html".into(), Some("t7".into()), "t");
        a.publish("p.html", "h", None, &[], "t");
        let half = Fraction::try_from(0.5).unwrap();
        let anchor = Anchor::Pin { x: half, y: half, label: None, page: None };
        let draft = Draft { anchor: Some(anchor), body: "x".into(), author: Author::Person };
        let comment = Comments::default().add(1, draft, &HashSet::new(), "t").clone();
        assert!(message(&a, &comment).contains("\nPage: p.html\n"));
        let plain = Draft { anchor: None, body: "x".into(), author: Author::Person };
        assert!(!message(&a, &Comments::default().add(1, plain, &HashSet::new(), "t").clone()).contains("Page:"));
    }

    #[test]
    fn a_live_page_is_published_again_by_its_url() {
        let a = Artifact::live("p-1".parse().unwrap(), "http://localhost:5173/p".into(), Some("t7".into()), "t");
        let draft = Draft { anchor: None, body: "Bigger".into(), author: Author::Person };
        let comment = Comments::default().add(1, draft, &HashSet::new(), "t").clone();
        assert!(message(&a, &comment).contains("publish --url \"http://localhost:5173/p\" -m"));
    }

    #[test]
    fn the_terminal_state_says_whether_an_agent_is_there_and_what_it_is_doing() {
        assert_eq!(
            serde_json::to_value(TerminalState::Agent("working".into())).unwrap(),
            serde_json::json!({ "state": "agent", "status": "working" })
        );
        assert_eq!(serde_json::to_value(TerminalState::NoAgent).unwrap(), serde_json::json!({ "state": "no_agent" }));
    }

    #[test]
    fn only_terminals_that_report_an_agent_status_are_running_agents() {
        let listed = [
            serde_json::json!({ "address": "t1", "agent": "zsh" }),
            serde_json::json!({ "address": "t7", "name": "pricing", "status": "idle" }),
            serde_json::json!({ "address": "t8", "where": "site / 2", "status": "working" }),
        ];
        let agent = |address: &str, name: &str, status: &str| RunningAgent {
            address: address.into(),
            name: name.into(),
            status: status.into(),
        };
        assert_eq!(agents_in(&listed), [agent("t7", "pricing", "idle"), agent("t8", "site / 2", "working")]);
        assert_eq!(state_in(&listed, "t1"), TerminalState::NoAgent);
        assert_eq!(state_in(&listed, "t9"), TerminalState::Gone);
    }
}
