# Contributing to Revive

- Report bugs through the [bug form](https://github.com/dmazlum/herdr-revive/issues/new?template=bug_report.yml). For security issues, follow [SECURITY.md](SECURITY.md).
- Run `npm test` with Node.js 22 or later. For dialog changes, follow the [development notes](#development) and check the result in Herdr.
- For changes to an agent integration, name the agent version, OS, and shell tested. Check that an interrupted session returns to its original pane, a normal exit clears the record, and forking opens a separate session where supported.
- Keep pull requests focused. Describe the behavior that changed and how you verified it.

## Development

```sh
npm test    # labels, states, flags, quoting, the resume script, install and uninstall
```

On Windows, `npm test` also runs `test/windows.test.js` (the PowerShell block and resume
script, in `pwsh` and in Windows PowerShell 5.1) and skips the tests that drive a POSIX
shell or `ps`.

To test dialog changes, copy the mod from the repository root after each edit.
Herdr reloads a copied folder within a second. It skips changes inside symlinked
mod folders.

```sh
cp -R mods/revive ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/revive
```

Open the dialog and run `herdr-app shot` to inspect it. To test a restart without
affecting your own terminals, start a second herdr-core with its own `HC_SESSION`,
`XDG_STATE_HOME` and `XDG_RUNTIME_DIR`. Keep socket paths under about 100 bytes
and restart only that instance.
