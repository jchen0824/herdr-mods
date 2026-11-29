#![cfg(unix)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU32, Ordering};

const SCRIPT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/install.sh");
const PROGRAM: &str = "herdr-artifact";
const VERSION: &str = "0.1.0";
const LINUX_X86_64: (&str, &str, &str) = ("Linux", "x86_64", "x86_64-unknown-linux-musl");
const FAKE_BINARY: &str = "#!/bin/sh\necho herdr-artifact 0.1.0\n";

static NEXT: AtomicU32 = AtomicU32::new(0);

struct Release(PathBuf);

impl Drop for Release {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn write_executable(path: &Path, content: &str) {
    fs::write(path, content).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

fn sh(script: &str, dir: &Path) -> String {
    let out = Command::new("sh").arg("-c").arg(script).current_dir(dir).output().unwrap();
    assert!(out.status.success(), "{script}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

impl Release {
    fn new(os: &str, arch: &str) -> Self {
        let dir = PathBuf::from("/var/tmp").join(format!(
            "herdr-artifact-install-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        for sub in ["fakebin", "build", "home"] {
            fs::create_dir_all(dir.join(sub)).unwrap();
        }
        write_executable(
            &dir.join("fakebin/uname"),
            &format!("#!/bin/sh\ncase \"$1\" in -s) echo {os} ;; -m) echo {arch} ;; *) echo {os} ;; esac\n"),
        );
        Self(dir)
    }

    fn publish(&self, target: &str, checksum: Option<&str>) {
        let tag_dir = self.0.join("download").join(format!("{PROGRAM}-v{VERSION}"));
        fs::create_dir_all(&tag_dir).unwrap();
        write_executable(&self.0.join("build").join(PROGRAM), FAKE_BINARY);
        let asset = format!("{PROGRAM}-{VERSION}-{target}.tar.gz");
        sh(&format!("tar -czf '{}' -C build {PROGRAM}", tag_dir.join(&asset).display()), &self.0);
        let sums = sh(
            &format!("cd '{}' && (sha256sum {asset} 2>/dev/null || shasum -a 256 {asset})", tag_dir.display()),
            &self.0,
        );
        let sums = match checksum {
            Some(wrong) => format!("{wrong}  {asset}\n"),
            None => sums,
        };
        fs::write(tag_dir.join("SHA256SUMS"), sums).unwrap();
        let listing = format!(
            "[\n  {{\n    \"tag_name\": \"kube-v9.9.9\"\n  }},\n  {{\n    \"tag_name\": \"{PROGRAM}-v{VERSION}\"\n  }}\n]\n"
        );
        fs::write(self.0.join("releases.json"), listing).unwrap();
    }

    fn install_dir(&self) -> PathBuf {
        self.0.join("home/.local/bin")
    }

    fn installed(&self) -> PathBuf {
        self.install_dir().join(PROGRAM)
    }

    fn run(&self, args: &[&str], extra_path: Option<&Path>) -> Output {
        let mut path = format!("{}:{}", self.0.join("fakebin").display(), std::env::var("PATH").unwrap());
        if let Some(dir) = extra_path {
            path = format!("{}:{path}", dir.display());
        }
        Command::new("sh")
            .arg(SCRIPT)
            .args(args)
            .env("PATH", path)
            .env("HOME", self.0.join("home"))
            .env_remove("HERDR_ARTIFACT_VERSION")
            .env_remove("HERDR_ARTIFACT_INSTALL_DIR")
            .env("HERDR_ARTIFACT_DOWNLOAD_URL", format!("file://{}", self.0.join("download").display()))
            .env("HERDR_ARTIFACT_RELEASES_API", format!("file://{}", self.0.join("releases.json").display()))
            .output()
            .unwrap()
    }
}

fn text(out: &Output) -> String {
    format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr))
}

#[test]
fn installs_the_latest_release_for_this_platform_and_says_where() {
    let (os, arch, target) = LINUX_X86_64;
    let r = Release::new(os, arch);
    r.publish(target, None);
    let out = r.run(&[], None);
    assert!(out.status.success(), "{}", text(&out));
    assert_eq!(fs::read_to_string(r.installed()).unwrap(), FAKE_BINARY);
    assert_eq!(fs::metadata(r.installed()).unwrap().permissions().mode() & 0o777, 0o755);
    let said = text(&out);
    assert!(said.contains(&format!("{PROGRAM} {VERSION} installed into {}", r.installed().display())), "{said}");
    assert!(said.contains("is not on your PATH"), "{said}");
    assert!(!r.install_dir().join(format!("{PROGRAM}.new")).exists());
}

#[test]
fn installs_a_named_version_and_notices_the_folder_is_on_path() {
    let r = Release::new("Darwin", "arm64");
    r.publish("aarch64-apple-darwin", None);
    let out = r.run(&[&format!("v{VERSION}")], Some(&r.install_dir()));
    assert!(out.status.success(), "{}", text(&out));
    assert!(text(&out).contains("is on your PATH"), "{}", text(&out));
    assert_eq!(fs::read_to_string(r.installed()).unwrap(), FAKE_BINARY);
}

#[test]
fn a_checksum_mismatch_installs_nothing() {
    let (os, arch, target) = LINUX_X86_64;
    let r = Release::new(os, arch);
    r.publish(target, Some(&"0".repeat(64)));
    let out = r.run(&[], None);
    assert!(!out.status.success());
    assert!(text(&out).contains("checksum mismatch"), "{}", text(&out));
    assert!(!r.installed().exists(), "nothing installed");
}

#[test]
fn an_unsupported_platform_installs_nothing() {
    let r = Release::new("FreeBSD", "amd64");
    r.publish(LINUX_X86_64.2, None);
    let out = r.run(&[], None);
    assert!(!out.status.success());
    assert!(text(&out).contains("no release build for FreeBSD on amd64"), "{}", text(&out));
    assert!(!r.installed().exists(), "nothing installed");
}

#[test]
fn a_missing_asset_installs_nothing() {
    let r = Release::new("Linux", "aarch64");
    r.publish(LINUX_X86_64.2, None);
    let out = r.run(&[], None);
    assert!(!out.status.success());
    assert!(
        text(&out).contains(&format!("no {PROGRAM}-{VERSION}-aarch64-unknown-linux-musl.tar.gz")),
        "{}",
        text(&out)
    );
    assert!(!r.installed().exists(), "nothing installed");
}
