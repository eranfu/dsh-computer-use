# Window behavior in this fork

Based on the upstream default branch at package version `1.2.5` (`eeb844300d3d4964a9cf183f85932111eac6b392`). Upstream defaults to the pet layout, sweeps orphaned host layouts whenever a helper starts, and requests host focus (and the saved Web GUI tab) after a visible overlay ends or before control resumes. In this fork, leaving the layout setting unset leaves the host window alone from start to exit. Explicit `pet`, `card` and `minimize` choices and the legacy `minimizeHostWindow` opt-in remain supported; their restoration uses non-activating window placement only. Ending control, returning to the chat, or resuming computer control does not select a window or browser tab.

The bundled browser lane is off unless explicitly selected. Installations with a separate browser integration do not acquire a second provider by default.

Quiet and background work modes may still borrow the foreground for a single step that has no background route and give it back immediately; that is an action-time behavior of those modes, not an exit-time focus change.

Layout tests record helper calls without driving the desktop. They do not establish real foreground-window behavior on Windows x64 or arm64. This Windows plugin is not a native provider for macOS. This fork is distributed from source with the built `lib/` output committed; it is not an official npm release.
