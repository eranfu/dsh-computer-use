# Window behavior in this fork

Based on upstream `v1.0.4` (`ab3d0011bca0075a3d3716c08c115bec6560a6b9`). The original release defaults to the pet layout and requests host focus after a visible overlay ends. In this fork, leaving the layout setting unset leaves the host window alone. Explicit layout choices and legacy minimize preferences remain supported. Returning to the chat or resuming computer control does not automatically select a window or browser tab.

The bundled browser lane is off unless explicitly selected. Installations with a separate browser integration do not acquire a second provider by default.

Layout tests record helper calls without driving the desktop. They do not establish real foreground-window behavior on Windows x64 or arm64. This Windows plugin is not a native provider for macOS. This fork is distributed from source; it is not an official npm release.
