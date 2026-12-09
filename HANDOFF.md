# Handoff: WakaTime setup for every app on the PC (2026-12-09)

## Goal
Get WakaTime running in every app on this PC that supports it. The API key is already in `~/.wakatime.cfg`, and it matches the key the user gave. Never print the key.

## Done
- CLI: v2.28.4 at `~/.wakatime/wakatime-cli-windows-amd64.exe`, with an empty offline queue.
- Already tracking: VS Code and Cursor (`wakatime.vscode-wakatime` 30.2.1), and CLion 2026.2 (`WakaTime.jar` 15.0.4).
- Claude Code: `claude plugin marketplace add https://github.com/wakatime/claude-code-wakatime.git`, then `claude plugin install claude-code-wakatime@wakatime`. Installed at user scope. It starts working in new sessions.
- Codex 0.174: `codex plugin marketplace add wakatime/codex-cli-wakatime`, then `codex plugin add codex-cli-wakatime@wakatime`. Enabled in config.toml. It runs through Codex hooks, which are on by default, so the existing `notify` line is untouched.
- OpenCode 1.19.3: added `"plugins": ["@wakatime/opencode-wakatime"]` to `~/.config/opencode/opencode.json`. The old file is backed up as `opencode.json.pre-wakatime.bak`. **This does not work yet.** `opencode serve --print-logs` says the `plugins` key in that file is "unsupported" and leaves it out.

## Next
1. OpenCode: find out where OpenCode wants its new-style (v2) config. Try `opencode debug paths`, then try the key in `opencode.jsonc`. To check whether it loaded, run `opencode serve --port 4799 --print-logs --log-level DEBUG` and look for `~/.wakatime/opencode.log`. The official plugin only supports OpenCode's v2 plugin API. Transcripts are in the `session_v2` table of `~/.local/share/opencode/opencode.db`. If that fails, add a small local plugin, `~/.config/opencode/plugins/wakatime.js`, that runs `wakatime-cli --sync-ai-activity --plugin "opencode-cli/1.19.3 opencode-wakatime/1.0.0"` on `session.idle`. If neither works, undo the edit.
2. JetBrains: install `com.wakatime.intellij.plugin` into GoLand, IntelliJ IDEA, PyCharm, RustRover and WebStorm 2026.3. None of them is running. First try `"C:\Program Files\JetBrains\<IDE>\bin\<ide>64.exe" installPlugins com.wakatime.intellij.plugin`. If that fails, copy CLion's `WakaTime.jar` into `%APPDATA%\JetBrains\<IDE>\plugins\`.
3. Visual Studio Community 2026 (18.12): the extension is Marketplace item `WakaTime.WakaTime`. GitHub has no VSIX file, and VS 2026 isn't on its supported list. Download the VSIX from the Marketplace and install it with `VSIXInstaller.exe /q`.
4. Office (O365 x64): release 2.2.0 of wakatime/office-wakatime has `WordSetup.zip`, `ExcelSetup.zip` and `PowerPointSetup.zip`. Unzip each and run its MSI.
5. Obsidian: the vault is `C:\Users\samee\Documents\Software\Obsidian Vault`, and Obsidian is running. Put `main.js`, `manifest.json` and `styles.css` from wakatime/obsidian-wakatime 1.0.0 into `.obsidian/plugins/obsidian-wakatime/`. Add `obsidian-wakatime` to `community-plugins.json`, then restart Obsidian.
6. Vim: `git clone https://github.com/wakatime/vim-wakatime ~/vimfiles/pack/wakatime/start/vim-wakatime`.
7. Neovim: it uses lazy.nvim, with specs in `%LOCALAPPDATA%\nvim\lua\conf\plugins`. Add `{ 'wakatime/vim-wakatime', lazy = false }`, then run `nvim --headless "+Lazy! install" +qa`.
8. Emacs 31.1: it has no config yet, and HOME isn't set, so the config goes in `%APPDATA%\.emacs.d\init.el`. Add MELPA, then `(use-package wakatime-mode :ensure t :config (global-wakatime-mode 1))`.
9. Verify: run `~/.wakatime/wakatime-cli-windows-amd64.exe --today` and check the end of `~/.wakatime/wakatime.log`.

## The user has to do these
- Browser extensions: Chrome `jnbbnacmeggbgdjgaoojpmhdlkkpblgi`, Edge `cdnpfnaadjmaplhghnlonephmabegadl`, and Zen through the Firefox add-on "wakatimes". Each one needs a click on Add, then a login at wakatime.com.
- Gemini CLI has no WakaTime integration. PowerShell has only community plugins, and WakaTime recommends against them.
- Optional: the WakaTime desktop app (wakatime/desktop-wakatime v3.0.0+1, `wakatime-win32-x64.exe`) tracks any app. Ask the user first.
- WSL Ubuntu, which is stopped, has its own `~/.claude` and `~/.codex`. The CLI's access-denied errors when it reads `\wsl$` don't break anything. Setting WakaTime up inside WSL is optional.
- VS Code has 8 heartbeats rejected with "project: Field must be between 1 and 1024 characters". It's minor.
