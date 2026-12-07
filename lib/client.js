window.__ModuleLoader__.load({
	id: "@copylee/dsh-computer-use",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		//#region \0rolldown/runtime.js
		var __create = Object.create;
		var __defProp = Object.defineProperty;
		var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
		var __getOwnPropNames = Object.getOwnPropertyNames;
		var __getProtoOf = Object.getPrototypeOf;
		var __hasOwnProp = Object.prototype.hasOwnProperty;
		var __copyProps = (to, from, except, desc) => {
			if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
				key = keys[i];
				if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
					get: ((k) => from[k]).bind(null, key),
					enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
				});
			}
			return to;
		};
		var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
			value: mod,
			enumerable: true
		}) : target, mod));
		//#endregion
		let react = require("react");
		react = __toESM(react, 1);
		//#region lib/types/coords.js
		/** Output size together with which limit (`longEdge`, `pixels`, or neither) actually constrained it. */
		function describeScreenshotSize(display, limits) {
			const { width, height } = display;
			const edgeScale = limits.maxLongEdge / Math.max(width, height);
			const pixelScale = Math.sqrt(limits.maxPixels / (width * height));
			const scale = Math.min(1, edgeScale, pixelScale);
			const limitedBy = scale >= 1 ? "none" : pixelScale < edgeScale ? "pixels" : "longEdge";
			const outWidth = Math.max(1, Math.round(width * scale));
			const outHeight = Math.max(1, Math.round(height * scale));
			return {
				width: outWidth,
				height: outHeight,
				megapixels: Math.round(outWidth * outHeight / 1e4) / 100,
				limitedBy
			};
		}
		/** Lower-cost screenshot budget for quick confirmation shots (~30–40% fewer bytes). */
		function compactLimits(budget) {
			return {
				maxLongEdge: Math.max(640, Math.min(budget.maxLongEdge, Math.round(budget.maxLongEdge * .78))),
				maxPixels: Math.max(3e5, Math.min(budget.maxPixels, Math.round(budget.maxPixels * .58))),
				jpegQuality: Math.max(45, Math.min(budget.jpegQuality, budget.jpegQuality - 8))
			};
		}
		//#endregion
		//#region lib/types/browser-host.js
		function httpOrigin(value) {
			try {
				const url = new URL(value);
				if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
			} catch {}
		}
		//#endregion
		//#region lib/types/settings.js
		/** The Loader entry id (settings namespace); see cordis.patch.yml. */
		const ENTRY_ID = "copylee-computer-use";
		/**
		* The progress card's style. `petStyle` replaced `petSize` when the top bar became the default:
		* the old default ("standard") moves to the bar once; a compact or detailed card someone chose stays.
		* A standard card chosen since then is stored as petStyle "card".
		*/
		function petStyleOf(style, legacy) {
			if (style === "card") return "standard";
			if (style === "bar" || style === "compact" || style === "detailed") return style;
			if (legacy === "compact" || legacy === "detailed") return legacy;
			return "bar";
		}
		const DEFAULTS = {
			accessMode: "per-app",
			sessionMode: "off",
			defaultSessionEnabled: false,
			overlay: true,
			overlayLabel: "DeepSeek Harness",
			hostWindow: "keep",
			petSize: "bar",
			cardOpacity: 80,
			autoScreenshot: true,
			autoScreenshotDetail: "standard",
			settleMs: 400,
			maxLongEdge: 1366,
			maxPixels: 115e4,
			jpegQuality: 70,
			keepScreenshots: 2,
			blockedApps: [],
			pauseOnUserInput: true,
			reportUserActions: true,
			userIdleMs: 1500,
			typingMode: "stream",
			quickSteps: false,
			nativeHelper: true,
			uiaPointClick: false,
			restorePointer: false,
			protectPasswords: true,
			windowChangeGuard: true,
			handOff: true,
			workMode: "efficient",
			browserLane: "off",
			agentBrowser: "auto",
			cdpEnabled: false,
			cdpPort: 0
		};
		/** Unwrap `.volatile()` refs (`{ get() }`) and fall back to defaults for bad values. */
		function resolveConfig(raw) {
			const out = {};
			if (raw !== null && typeof raw === "object") for (const [key, value] of Object.entries(raw)) out[key] = value !== null && typeof value === "object" && typeof value.get === "function" ? value.get() : value;
			const num = (key, min, max) => {
				const value = out[key];
				return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : DEFAULTS[key];
			};
			const bool = (key) => typeof out[key] === "boolean" ? out[key] : DEFAULTS[key];
			const cdpPort = num("cdpPort", 0, 65535);
			const cdpEnabled = typeof out.cdpEnabled === "boolean" ? out.cdpEnabled : cdpPort > 0;
			const sessionMode = out.sessionMode === "off" || out.sessionMode === "on" || out.sessionMode === "always" ? out.sessionMode : out.defaultSessionEnabled === true ? "on" : DEFAULTS.sessionMode;
			return {
				harnessUrl: typeof out.harnessUrl === "string" ? httpOrigin(out.harnessUrl.trim()) : void 0,
				accessMode: out.accessMode === "allow-all" || out.accessMode === "per-app" ? out.accessMode : DEFAULTS.accessMode,
				sessionMode,
				defaultSessionEnabled: sessionMode !== "off",
				overlay: bool("overlay"),
				overlayLabel: typeof out.overlayLabel === "string" && out.overlayLabel.trim() !== "" ? out.overlayLabel.trim().slice(0, 40) : DEFAULTS.overlayLabel,
				hostWindow: out.hostWindow === "pet" || out.hostWindow === "card" || out.hostWindow === "minimize" || out.hostWindow === "keep" ? out.hostWindow : out.minimizeHostWindow === true ? "minimize" : DEFAULTS.hostWindow,
				petSize: petStyleOf(out.petStyle, out.petSize),
				cardOpacity: num("cardOpacity", 30, 100),
				autoScreenshot: bool("autoScreenshot"),
				autoScreenshotDetail: out.autoScreenshotDetail === "compact" || out.autoScreenshotDetail === "standard" ? out.autoScreenshotDetail : DEFAULTS.autoScreenshotDetail,
				settleMs: num("settleMs", 0, 5e3),
				maxLongEdge: num("maxLongEdge", 640, 3840),
				maxPixels: num("maxPixels", 3e5, 8e6),
				jpegQuality: num("jpegQuality", 30, 100),
				keepScreenshots: num("keepScreenshots", 0, 20),
				pauseOnUserInput: bool("pauseOnUserInput"),
				reportUserActions: bool("reportUserActions"),
				userIdleMs: num("userIdleMs", 300, 1e4),
				quickSteps: bool("quickSteps"),
				nativeHelper: bool("nativeHelper"),
				uiaPointClick: bool("uiaPointClick"),
				restorePointer: bool("restorePointer"),
				protectPasswords: bool("protectPasswords"),
				windowChangeGuard: bool("windowChangeGuard"),
				handOff: bool("handOff"),
				browserLane: out.browserLane === "auto" || out.browserLane === "agent" || out.browserLane === "extension" || out.browserLane === "off" ? out.browserLane : DEFAULTS.browserLane,
				agentBrowser: out.agentBrowser === "auto" || out.agentBrowser === "chrome" || out.agentBrowser === "edge" ? out.agentBrowser : DEFAULTS.agentBrowser,
				workMode: out.workMode === "collab" || out.workMode === "efficient" || out.workMode === "quiet" || out.workMode === "background" ? out.workMode : DEFAULTS.workMode,
				cdpEnabled,
				cdpPort,
				typingMode: out.typingMode === "stream" || out.typingMode === "type" || out.typingMode === "paste" ? out.typingMode : DEFAULTS.typingMode,
				blockedApps: Array.isArray(out.blockedApps) ? out.blockedApps.filter((item) => typeof item === "string" && item.trim() !== "") : []
			};
		}
		//#endregion
		//#region lib/types/client/accent.js
		/**
		* This plugin's own accent colour (settings page, composer pill).
		*
		* One choice — black by default, terracotta orange or blue — is kept in the
		* browser under a key only this plugin reads, and painted as two CSS
		* variables on `<body>` that only this plugin's styles use
		* (`var(--dshcu-accent)` / `var(--dshcu-accent-ink)`). Changing it here does
		* not recolour the other copylee plugins, and theirs does not recolour this one.
		*/
		const ACCENTS = {
			black: {
				name: "黑色",
				accent: "var(--dsw-alias-label-primary, #1F1E1D)",
				ink: "var(--dsw-alias-bg-base, #FFFFFF)"
			},
			orange: {
				name: "陶土橙",
				accent: "#D97757",
				ink: "#FFFFFF"
			},
			blue: {
				name: "蓝色",
				accent: "#3D63E6",
				ink: "#FFFFFF"
			}
		};
		const ACCENT_IDS = Object.keys(ACCENTS);
		const DEFAULT_ACCENT = "black";
		/** Use these in styles; the fallbacks cover the moment before the first paint. */
		const ACCENT = `var(--dshcu-accent, ${ACCENTS[DEFAULT_ACCENT].accent})`;
		const ACCENT_INK = `var(--dshcu-accent-ink, ${ACCENTS[DEFAULT_ACCENT].ink})`;
		const KEY = "copylee.dsh.computer-use.accent";
		const EVENT = "dsh-computer-use-accent";
		function isAccent(value) {
			return typeof value === "string" && Object.hasOwn(ACCENTS, value);
		}
		/** The choice made in this browser, or null while none has been made. */
		function storedAccent() {
			try {
				const stored = localStorage.getItem(KEY);
				return isAccent(stored) ? stored : null;
			} catch {
				return null;
			}
		}
		function readAccent() {
			return storedAccent() ?? "black";
		}
		function paint() {
			const colors = ACCENTS[readAccent()];
			document.body?.style.setProperty("--dshcu-accent", colors.accent);
			document.body?.style.setProperty("--dshcu-accent-ink", colors.ink);
		}
		/** Choose this plugin's accent. */
		function writeAccent(accent) {
			try {
				localStorage.setItem(KEY, accent);
			} catch {}
			paint();
			window.dispatchEvent(new Event(EVENT));
		}
		/** Paint the current accent and keep it current. Returns the undo for plugin disposal. */
		function installAccent() {
			if (typeof document === "undefined") return () => {};
			paint();
			if (document.body === null) document.addEventListener("DOMContentLoaded", paint, { once: true });
			const onStorage = (event) => {
				if (event.key === null || event.key === KEY) paint();
			};
			window.addEventListener(EVENT, paint);
			window.addEventListener("storage", onStorage);
			return () => {
				document.body?.style.removeProperty("--dshcu-accent");
				document.body?.style.removeProperty("--dshcu-accent-ink");
				window.removeEventListener(EVENT, paint);
				window.removeEventListener("storage", onStorage);
			};
		}
		function useAccent() {
			const [accent, setAccent] = react.useState(readAccent);
			react.useEffect(() => {
				const sync = () => setAccent(readAccent());
				window.addEventListener(EVENT, sync);
				window.addEventListener("storage", sync);
				return () => {
					window.removeEventListener(EVENT, sync);
					window.removeEventListener("storage", sync);
				};
			}, []);
			return [accent, writeAccent];
		}
		/** A row of round swatches: one of them is always chosen. */
		function AccentPicker({ label = "强调色", hint = "", names }) {
			const [accent, choose] = useAccent();
			const h = react.createElement;
			const name = (id) => names?.[id] ?? ACCENTS[id].name;
			return h("div", { style: {
				display: "flex",
				alignItems: "center",
				gap: 10,
				fontSize: 13,
				flexWrap: "wrap"
			} }, h("span", { style: { fontWeight: 500 } }, label), h("span", {
				role: "radiogroup",
				"aria-label": label,
				style: {
					display: "inline-flex",
					gap: 8
				}
			}, ...ACCENT_IDS.map((id) => h("button", {
				key: id,
				type: "button",
				role: "radio",
				"aria-checked": accent === id,
				"aria-label": name(id),
				title: name(id),
				onClick: () => choose(id),
				style: {
					width: 18,
					height: 18,
					padding: 0,
					borderRadius: "50%",
					cursor: "pointer",
					background: ACCENTS[id].accent,
					border: "2px solid var(--dsw-alias-bg-base, #fff)",
					boxShadow: accent === id ? "0 0 0 2px var(--dsw-alias-label-primary, #1F1E1D)" : "0 0 0 1px var(--dsw-alias-border-l2, rgba(127,127,127,.35))"
				}
			}))), h("span", { style: {
				fontSize: 12,
				color: "var(--dsw-alias-label-tertiary, #888)"
			} }, hint ? `${name(accent)} · ${hint}` : name(accent)));
		}
		//#endregion
		//#region lib/types/client/composer-pill.js
		/**
		* Per-session computer-use toggle pill rendered in the conversation composer's
		* left tool row (`conversation.input.left`). Clicking turns computer-use tools
		* and system-prompt guidance on or off for the current session without restart.
		*/
		const SESSION_ROUTE = "/api/dsh-computer-use/session";
		const STYLE_ID = "copylee-computer-use-composer-pill";
		const h$3 = react.createElement;
		/** Client-side cache so switching between sessions does not flash stale state. */
		const cache = /* @__PURE__ */ new Map();
		/** Remember whether Settings hides the pill ("总是开启" mode) so remounts do not flash it. */
		let cachedHidden;
		const PILL_CSS = `
.cl-cu-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, .28));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #666);
  font-size: 12px;
  line-height: 1;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background-color .12s, border-color .12s, color .12s, opacity .12s;
}
.cl-cu-pill:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .08));
  color: var(--dsw-alias-label-primary, inherit);
}
.cl-cu-pill[data-active="true"] {
  border-color: color-mix(in srgb, ${ACCENT} 55%, transparent);
  background: color-mix(in srgb, ${ACCENT} 12%, transparent);
  color: ${ACCENT};
}
.cl-cu-pill[data-active="true"]:hover:not(:disabled) {
  background: color-mix(in srgb, ${ACCENT} 18%, transparent);
}
.cl-cu-pill:focus-visible {
  outline: 2px solid ${ACCENT};
  outline-offset: 2px;
}
.cl-cu-pill:disabled {
  opacity: .55;
  cursor: default;
}
.cl-cu-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex: none;
}
`;
		function ensureStyle() {
			if (typeof document === "undefined") return;
			if (document.getElementById(STYLE_ID)) return;
			const style = document.createElement("style");
			style.id = STYLE_ID;
			style.textContent = PILL_CSS;
			document.head.appendChild(style);
		}
		function isZh$1() {
			if (typeof document === "undefined") return true;
			return (document.documentElement.lang || navigator.language || "zh").toLowerCase().startsWith("zh");
		}
		function MonitorIcon() {
			return h$3("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.4,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true"
			}, h$3("rect", {
				x: 1.75,
				y: 2.5,
				width: 12.5,
				height: 8.5,
				rx: 1.5
			}), h$3("path", { d: "M5.5 13.5h5M8 11v2.5" }));
		}
		function createComposerPill(subscribeSettings) {
			return function ComposerPill(props) {
				const sessionId = typeof props?.sessionId === "string" && props.sessionId.trim() !== "" ? props.sessionId : void 0;
				const [enabled, setEnabled] = react.useState(() => sessionId ? cache.get(sessionId) ?? false : false);
				const [hidden, setHidden] = react.useState(() => cachedHidden === true);
				const [ready, setReady] = react.useState(() => sessionId ? cache.has(sessionId) && cachedHidden !== void 0 : false);
				const [busy, setBusy] = react.useState(false);
				react.useEffect(() => {
					ensureStyle();
				}, []);
				const fetchState = react.useCallback(async (id, cancelled) => {
					try {
						const res = await fetch(`${SESSION_ROUTE}?sessionId=${encodeURIComponent(id)}`, {
							credentials: "same-origin",
							cache: "no-store"
						});
						if (!res.ok) return;
						const body = await res.json();
						if (cancelled.current) return;
						const value = body.enabled === true;
						const hidePill = body.alwaysOn === true || body.showPill === false;
						cache.set(id, value);
						cachedHidden = hidePill;
						setEnabled(value);
						setHidden(hidePill);
						setReady(true);
					} catch {
						if (!cancelled.current) setReady(true);
					}
				}, []);
				react.useEffect(() => {
					if (!sessionId) return;
					const cancelled = { current: false };
					if (cache.has(sessionId) && cachedHidden !== void 0) {
						setEnabled(cache.get(sessionId));
						setHidden(cachedHidden);
						setReady(true);
					} else {
						setEnabled(false);
						setReady(false);
					}
					fetchState(sessionId, cancelled);
					const unsub = subscribeSettings?.(() => {
						fetchState(sessionId, cancelled);
					});
					return () => {
						cancelled.current = true;
						unsub?.();
					};
				}, [sessionId, fetchState]);
				if (!sessionId || hidden || !ready && cachedHidden !== false) return null;
				const zh = isZh$1();
				const label = zh ? "电脑控制" : "Computer";
				const title = enabled ? zh ? "当前会话已开启电脑控制，点击关闭" : "Computer use is enabled for this session (click to disable)" : zh ? "当前会话未开启电脑控制，点击开启" : "Computer use is disabled for this session (click to enable)";
				const toggle = async () => {
					if (busy) return;
					const next = !enabled;
					setBusy(true);
					setEnabled(next);
					cache.set(sessionId, next);
					try {
						const res = await fetch(SESSION_ROUTE, {
							method: "POST",
							credentials: "same-origin",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({
								sessionId,
								enabled: next
							})
						});
						if (!res.ok) throw new Error("toggle failed");
						const settled = (await res.json()).enabled === true;
						cache.set(sessionId, settled);
						setEnabled(settled);
					} catch {
						cache.set(sessionId, !next);
						setEnabled(!next);
					} finally {
						setBusy(false);
					}
				};
				return h$3("button", {
					type: "button",
					className: "cl-cu-pill",
					"data-active": enabled ? "true" : "false",
					"aria-pressed": enabled,
					"aria-label": title,
					title,
					disabled: busy || !ready,
					onClick: () => {
						toggle();
					}
				}, h$3(MonitorIcon, null), h$3("span", null, label), enabled ? h$3("span", {
					className: "cl-cu-pill-dot",
					"aria-hidden": "true"
				}) : null);
			};
		}
		//#endregion
		//#region lib/types/client/nav-icon.js
		/**
		* Give the "电脑控制" row in the DSH settings navigation a mouse-pointer icon
		* instead of the shell's fallback gear.
		*
		* `settings.section` registrations only carry `id`, `order` and `label`; the
		* shell picks icons for built-in ids only. So, like dsh-better-sidebar, we mark
		* our own row by its label and let CSS swap the glyph (Lucide mouse-pointer-2,
		* drawn as a currentColor mask so hover / active colors still apply).
		*/
		const MARKER = "data-dsh-computer-use-settings-nav";
		const POINTER_SVG = "%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z'/%3E%3C/svg%3E";
		const navIconCss = `
/* Older shells render the SVG directly; newer shells wrap it in a decorative span. */
[${MARKER}] > svg:first-child,
[${MARKER}] > span[aria-hidden="true"]:first-child { display: none; }
[${MARKER}]::before {
  content: '';
  flex: none;
  width: 16px;
  height: 16px;
  background: currentColor;
  -webkit-mask: url("data:image/svg+xml,${POINTER_SVG}") center / contain no-repeat;
  mask: url("data:image/svg+xml,${POINTER_SVG}") center / contain no-repeat;
}
`;
		/** Keep the marker on the settings-nav button labelled `label`; returns a disposer. */
		function registerNavIcon(label) {
			const style = document.createElement("style");
			style.setAttribute("data-dsh-computer-use", "nav-icon");
			style.textContent = navIconCss;
			document.head.appendChild(style);
			let disposed = false;
			let frame = 0;
			const sync = () => {
				frame = 0;
				if (disposed) return;
				const dialogs = document.querySelectorAll("[role=\"dialog\"]");
				if (dialogs.length === 0) return;
				for (const dialog of dialogs) for (const button of dialog.querySelectorAll("nav button")) {
					const mine = button.textContent?.trim() === label;
					if (mine && !button.hasAttribute(MARKER)) button.setAttribute(MARKER, "");
					else if (!mine && button.hasAttribute(MARKER)) button.removeAttribute(MARKER);
				}
			};
			sync();
			const observer = new MutationObserver(() => {
				if (frame === 0) frame = requestAnimationFrame(sync);
			});
			observer.observe(document.body, {
				childList: true,
				subtree: true
			});
			return () => {
				disposed = true;
				if (frame !== 0) cancelAnimationFrame(frame);
				observer.disconnect();
				style.remove();
				document.querySelectorAll(`[${MARKER}]`).forEach((element) => element.removeAttribute(MARKER));
			};
		}
		//#endregion
		//#region lib/types/client/select.js
		const h$2 = react.createElement;
		/** Menu appearance and fixed-position behavior follow dsh-free-search / dsh-proxy. */
		const selectCss = `
@keyframes dshcu-menu-in{from{opacity:0;transform:translateY(-4px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
.dshcu-select{box-sizing:border-box;width:100%;height:36px;padding:0 12px;display:flex;align-items:center;gap:8px;text-align:left;border:1px solid var(--dsw-alias-border-l4,rgba(127,127,127,.28));border-radius:var(--dsw-radius-md,9px);background:var(--dsw-alias-bg-layer-3,transparent);color:inherit;font:inherit;font-size:13px;cursor:pointer;transition:border-color .16s ease,background-color .16s ease,box-shadow .16s ease}
.dshcu-select:hover:not(:disabled){border-color:color-mix(in srgb,var(--dshcu-accent,#1F1E1D) 55%,var(--dsw-alias-border-l3,#888));background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.05))}
.dshcu-select:focus-visible,.dshcu-select[aria-expanded=true]{outline:none;border-color:var(--dshcu-accent,#1F1E1D);box-shadow:0 0 0 3px color-mix(in srgb,var(--dshcu-accent,#1F1E1D) 20%,transparent)}
.dshcu-select:disabled{opacity:.48;cursor:default}
.dshcu-select svg{flex:none;transition:transform .2s cubic-bezier(.22,1,.36,1)}
.dshcu-menu{position:fixed;z-index:1100;box-sizing:border-box;padding:5px;overflow-y:auto;overscroll-behavior:contain;border-radius:var(--dsw-radius-lg,12px);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18));background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-1,#fff));color:var(--dsw-alias-label-primary,#222);backdrop-filter:var(--dsw-menu-backdrop-filter,none);box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(0,0,0,.16),0 2px 6px rgba(0,0,0,.06));animation:dshcu-menu-in .14s cubic-bezier(.22,1,.36,1)}
.dshcu-option{display:flex;align-items:center;gap:8px;min-height:34px;padding:6px 10px;box-sizing:border-box;border-radius:var(--dsw-radius-md,8px);font-size:13px;line-height:20px;cursor:pointer;user-select:none;transition:background-color .12s ease,color .12s ease}
.dshcu-option[data-active=true]{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.11))}
.dshcu-option[aria-selected=true]{font-weight:500;color:var(--dshcu-accent,#1F1E1D)}
`;
		function Select({ options, value, disabled, label, onChange }) {
			const id = react.useId();
			const trigger = react.useRef(null);
			const list = react.useRef(null);
			const [open, setOpen] = react.useState(false);
			const [active, setActive] = react.useState(0);
			const [pos, setPos] = react.useState({});
			const selected = options.findIndex((option) => option.value === value);
			const place = react.useCallback(() => {
				const r = trigger.current?.getBoundingClientRect();
				if (!r) return;
				const below = window.innerHeight - r.bottom - 12;
				const above = r.top - 12;
				const up = below < Math.min(options.length * 34 + 8, 220) && above > below;
				const width = Math.min(Math.max(r.width, 180), 440, window.innerWidth - 16);
				setPos({
					left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
					width,
					maxHeight: Math.max(0, Math.min(360, (up ? above : below) - 4)),
					...up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }
				});
			}, [options.length]);
			const close = (refocus = false) => {
				setOpen(false);
				if (refocus) trigger.current?.focus();
			};
			const choose = (index) => {
				if (!disabled && options[index]) onChange(options[index].value);
				close(true);
			};
			const show = () => {
				if (!disabled) {
					place();
					setActive(Math.max(0, selected));
					setOpen(true);
				}
			};
			react.useEffect(() => {
				if (disabled) setOpen(false);
			}, [disabled]);
			react.useEffect(() => {
				if (!open) return;
				const pointer = (e) => {
					if (!list.current?.contains(e.target) && !trigger.current?.contains(e.target)) setOpen(false);
				};
				const scroll = (e) => {
					if (!list.current?.contains(e.target)) place();
				};
				document.addEventListener("pointerdown", pointer, true);
				window.addEventListener("scroll", scroll, true);
				window.addEventListener("resize", place);
				return () => {
					document.removeEventListener("pointerdown", pointer, true);
					window.removeEventListener("scroll", scroll, true);
					window.removeEventListener("resize", place);
				};
			}, [open, place]);
			react.useEffect(() => {
				list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
			}, [active, open]);
			return h$2("div", { style: { minWidth: 0 } }, h$2("button", {
				ref: trigger,
				type: "button",
				className: "dshcu-select",
				disabled,
				role: "combobox",
				"aria-label": label,
				"aria-haspopup": "listbox",
				"aria-expanded": open,
				"aria-controls": open ? `${id}-list` : void 0,
				"aria-activedescendant": open ? `${id}-${active}` : void 0,
				onBlur: () => close(),
				onClick: () => open ? close() : show(),
				onKeyDown: (e) => {
					if (disabled) return;
					if (!open) {
						if ([
							"ArrowDown",
							"ArrowUp",
							"Enter",
							" "
						].includes(e.key)) {
							e.preventDefault();
							show();
						}
					} else if (e.key === "Escape") {
						e.preventDefault();
						close(true);
					} else if (e.key === "Tab") close();
					else if ([
						"ArrowDown",
						"ArrowUp",
						"Home",
						"End"
					].includes(e.key)) {
						e.preventDefault();
						setActive((i) => e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
					} else if (["Enter", " "].includes(e.key)) {
						e.preventDefault();
						choose(active);
					}
				}
			}, h$2("span", { style: {
				flex: 1,
				minWidth: 0,
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap"
			} }, options[selected]?.label), h$2("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				"aria-hidden": true,
				style: { transform: open ? "rotate(180deg)" : void 0 }
			}, h$2("path", {
				d: "M4 6l4 4 4-4",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.6
			}))), open ? h$2("div", {
				ref: list,
				id: `${id}-list`,
				role: "listbox",
				"aria-label": label,
				className: "dshcu-menu",
				style: pos
			}, ...options.map((option, i) => h$2("div", {
				key: option.value,
				id: `${id}-${i}`,
				role: "option",
				"aria-selected": i === selected,
				"data-index": i,
				"data-active": i === active,
				className: "dshcu-option",
				onPointerMove: () => setActive(i),
				onPointerDown: (e) => e.preventDefault(),
				onClick: () => choose(i)
			}, h$2("span", { style: { flex: 1 } }, option.label), h$2("span", { style: { width: 14 } }, i === selected ? h$2("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				"aria-hidden": true
			}, h$2("path", {
				d: "M3.5 8.5 6.5 11.5 12.5 4.5",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round"
			})) : null)))) : null);
		}
		//#endregion
		//#region lib/types/client/skills-card.js
		/**
		* "应用技能" card: per-app notes the agent keeps (see ../skills.ts).
		* Compact collapsible list with live search & source filter, plus a centered
		* modal dialog for viewing, editing, and creating skills.
		*/
		const SKILLS_ROUTE = "/api/dsh-computer-use/skills";
		const MAX_CHARS = 4e3;
		const h$1 = react.createElement;
		const modalCss = `
@keyframes dshcu-backdrop-in{from{opacity:0}to{opacity:1}}
@keyframes dshcu-modal-in{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
.dshcu-skill-list{max-height:300px;overflow-y:auto;padding-right:2px;display:grid;gap:2px}
.dshcu-skill-row{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:10px;border:1px solid transparent;transition:background .15s ease,border-color .15s ease}
.dshcu-skill-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.07));border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.18))}
.dshcu-chip-tab{padding:4px 10px;border-radius:999px;font-size:12px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:transparent;color:var(--dsw-alias-label-secondary,#666);transition:background .15s ease,color .15s ease,border-color .15s ease}
.dshcu-chip-tab:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08))}
.dshcu-chip-tab[data-active="true"]{background:color-mix(in srgb,var(--dshcu-accent,#1F1E1D) 12%,transparent);color:var(--dshcu-accent,#1F1E1D);border-color:var(--dshcu-accent,#1F1E1D);font-weight:600}
.dshcu-modal-backdrop{position:fixed;inset:0;z-index:9999;background:rgba(15,15,18,.48);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:20px;animation:dshcu-backdrop-in .16s ease}
.dshcu-modal{width:min(640px,100%);max-height:min(86vh,720px);display:flex;flex-direction:column;border-radius:16px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,inherit);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));box-shadow:0 24px 64px rgba(0,0,0,.28);overflow:hidden;animation:dshcu-modal-in .18s cubic-bezier(.16,1,.3,1)}
`;
		function SkillsCard({ S }) {
			const [skills, setSkills] = react.useState(null);
			const [dir, setDir] = react.useState("");
			const [draft, setDraft] = react.useState(null);
			const [busy, setBusy] = react.useState(false);
			const [expanded, setExpanded] = react.useState(false);
			const [query, setQuery] = react.useState("");
			const [filter, setFilter] = react.useState("all");
			const [note, setNote] = react.useState(null);
			const call = react.useCallback(async (body) => {
				setBusy(true);
				try {
					const result = await (await fetch(SKILLS_ROUTE, body ? {
						method: "POST",
						credentials: "same-origin",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(body)
					} : { credentials: "same-origin" })).json();
					if (!result.ok) throw new Error(result.error ?? "请求失败");
					setSkills(result.skills ?? []);
					setDir(result.dir ?? "");
					return true;
				} catch (error) {
					setNote({
						kind: "error",
						text: error.message
					});
					return false;
				} finally {
					setBusy(false);
				}
			}, []);
			react.useEffect(() => {
				call();
			}, [call]);
			react.useEffect(() => {
				if (!draft) return;
				const onKey = (e) => {
					if (e.key === "Escape" && !busy) setDraft(null);
				};
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [draft, busy]);
			const edit = (skill) => {
				setNote(null);
				setDraft({
					id: skill.id,
					app: skill.app,
					match: skill.match.join(", "),
					summary: skill.summary,
					content: skill.content,
					isNew: false,
					source: skill.source,
					overrides: skill.overrides
				});
			};
			const openNew = () => {
				setNote(null);
				setDraft({
					id: "",
					app: "",
					match: "",
					summary: "",
					content: "",
					isNew: true
				});
			};
			const save = async () => {
				if (!draft) return;
				setNote(null);
				if (await call({
					op: "save",
					id: draft.isNew ? "" : draft.id,
					app: draft.app,
					match: draft.match,
					summary: draft.summary,
					content: draft.content
				})) {
					setDraft(null);
					setNote({
						kind: "ok",
						text: "已保存"
					});
				}
			};
			const remove = async (skill) => {
				setNote(null);
				if (await call({
					op: "delete",
					id: skill.id
				})) {
					if (draft?.id === skill.id) setDraft(null);
					setNote({
						kind: "ok",
						text: `已删除“${skill.app}”`
					});
				}
			};
			const reset = async (id, app) => {
				setNote(null);
				if (await call({
					op: "reset",
					id
				})) {
					if (draft?.id === id) setDraft(null);
					setNote({
						kind: "ok",
						text: `已恢复“${app}”的内置版本`
					});
				}
			};
			const allSkills = skills ?? [];
			const userCount = allSkills.filter((s) => s.source !== "builtin").length;
			const builtinCount = allSkills.length - userCount;
			const q = query.trim().toLowerCase();
			const showList = expanded || q.length > 0;
			const filtered = allSkills.filter((skill) => {
				if (filter === "user" && skill.source === "builtin") return false;
				if (filter === "builtin" && skill.source !== "builtin") return false;
				if (!q) return true;
				return skill.app.toLowerCase().includes(q) || skill.summary.toLowerCase().includes(q) || skill.match.some((m) => m.toLowerCase().includes(q));
			});
			const small = {
				...S.secondary,
				padding: "4px 10px",
				fontSize: 12
			};
			const tag = {
				fontSize: 11,
				padding: "1px 7px",
				borderRadius: 999,
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))",
				color: "var(--dsw-alias-label-tertiary, #888)",
				whiteSpace: "nowrap"
			};
			const invalid = draft !== null && (draft.app.trim() === "" || draft.content.trim() === "" || draft.content.length > MAX_CHARS);
			return h$1("section", {
				className: "dshcu-card",
				style: S.card
			}, h$1("style", null, modalCss), h$1("div", { style: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 10,
				flexWrap: "wrap"
			} }, h$1("div", { style: {
				display: "flex",
				alignItems: "center",
				gap: 8,
				flexWrap: "wrap"
			} }, h$1("h3", { style: S.cardTitle }, "应用技能"), skills !== null ? h$1("span", {
				className: "dshcu-badge",
				style: tag
			}, `共 ${allSkills.length} 项 · ${userCount} 自定义 / ${builtinCount} 内置`) : null), h$1("div", { style: {
				display: "flex",
				gap: 8,
				alignItems: "center"
			} }, h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: openNew
			}, "+ 新建技能"), h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: () => setExpanded((prev) => !prev)
			}, showList && !q ? "收起列表 ▴" : `展开列表 (${allSkills.length}) ▾`))), h$1("p", { style: S.hint }, "AI 对各个应用的操作笔记：打开应用时自动读取，不占用常规系统提示。支持实时搜索，点击「查看 / 编辑」在弹窗中修改。"), h$1("div", { style: {
				display: "flex",
				gap: 8,
				alignItems: "center",
				flexWrap: "wrap"
			} }, h$1("div", { style: {
				position: "relative",
				flex: "1 1 220px",
				minWidth: 180
			} }, h$1("input", {
				style: {
					...S.input,
					width: "100%",
					boxSizing: "border-box",
					paddingRight: q ? 30 : 12
				},
				value: query,
				placeholder: "搜索应用名、进程名或摘要（输入即可过滤）…",
				onChange: (e) => setQuery(e.target.value)
			}), q ? h$1("button", {
				type: "button",
				"aria-label": "清空搜索",
				onClick: () => setQuery(""),
				style: {
					position: "absolute",
					right: 8,
					top: "50%",
					transform: "translateY(-50%)",
					border: "none",
					background: "transparent",
					color: "var(--dsw-alias-label-tertiary, #888)",
					cursor: "pointer",
					fontSize: 15,
					lineHeight: 1,
					padding: "2px 4px"
				}
			}, "×") : null), showList ? h$1("div", { style: {
				display: "flex",
				gap: 6,
				alignItems: "center"
			} }, h$1("button", {
				type: "button",
				className: "dshcu-chip-tab",
				"data-active": String(filter === "all"),
				onClick: () => setFilter("all")
			}, `全部 (${allSkills.length})`), h$1("button", {
				type: "button",
				className: "dshcu-chip-tab",
				"data-active": String(filter === "user"),
				onClick: () => setFilter("user")
			}, `自定义 (${userCount})`), h$1("button", {
				type: "button",
				className: "dshcu-chip-tab",
				"data-active": String(filter === "builtin"),
				onClick: () => setFilter("builtin")
			}, `内置 (${builtinCount})`), h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: () => {
					call();
				}
			}, "刷新")) : null), skills === null ? h$1("p", { style: S.hint }, busy ? "正在读取…" : "无法读取应用技能。") : !showList ? null : filtered.length === 0 ? h$1("p", { style: S.hint }, q ? `未找到包含「${query}」的应用技能。` : "当前分类下还没有应用技能。") : h$1("div", { className: "dshcu-skill-list" }, ...filtered.map((skill) => h$1("div", {
				key: skill.id,
				className: "dshcu-skill-row"
			}, h$1("div", { style: {
				flex: 1,
				minWidth: 0
			} }, h$1("div", { style: {
				fontSize: 13,
				fontWeight: 600,
				display: "flex",
				gap: 8,
				alignItems: "center"
			} }, skill.app, h$1("span", { style: tag }, skill.source === "builtin" ? "内置" : skill.overrides ? "已修改" : "AI / 自定义")), h$1("div", { style: {
				...S.hint,
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap"
			} }, `${skill.summary || "（无摘要）"} · ${skill.content.length} 字`)), h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: () => edit(skill)
			}, "查看 / 编辑"), skill.overrides ? h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: () => {
					reset(skill.id, skill.app);
				}
			}, "恢复内置") : null, h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: small,
				disabled: busy,
				onClick: () => {
					remove(skill);
				}
			}, "删除")))), note !== null ? h$1("div", { style: {
				fontSize: 12,
				color: (note.kind === "ok" ? S.ok : S.error)?.color
			} }, note.text) : null, showList && dir ? h$1("p", { style: S.hint }, `保存位置：${dir}（每个应用一个 .md 文件，也可直接编辑）。删除内置技能后，新建同名技能即可重新启用。`) : null, draft === null ? null : h$1("div", {
				className: "dshcu-modal-backdrop",
				onClick: (e) => {
					if (e.target === e.currentTarget && !busy) setDraft(null);
				}
			}, h$1("div", {
				className: "dshcu-modal",
				role: "dialog",
				"aria-modal": "true",
				"aria-label": draft.isNew ? "新建应用技能" : `编辑应用技能 ${draft.app}`
			}, h$1("div", { style: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 10,
				padding: "16px 20px",
				borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18))"
			} }, h$1("div", { style: {
				display: "flex",
				alignItems: "center",
				gap: 8
			} }, h$1("strong", { style: { fontSize: 15 } }, draft.isNew ? "新建应用技能" : `编辑技能 · ${draft.app}`), !draft.isNew ? h$1("span", { style: tag }, draft.source === "builtin" ? "内置" : draft.overrides ? "已修改" : "AI / 自定义") : null), h$1("button", {
				type: "button",
				"aria-label": "关闭",
				disabled: busy,
				onClick: () => setDraft(null),
				style: {
					border: "none",
					background: "transparent",
					color: "var(--dsw-alias-label-secondary, #666)",
					cursor: "pointer",
					fontSize: 20,
					lineHeight: 1,
					padding: "2px 6px",
					borderRadius: 6
				}
			}, "×")), h$1("div", { style: {
				padding: "16px 20px",
				overflowY: "auto",
				display: "grid",
				gap: 12
			} }, h$1("div", { style: S.grid2 }, h$1("label", { style: S.label }, "应用名称", h$1("input", {
				style: S.input,
				value: draft.app,
				disabled: !draft.isNew,
				maxLength: 60,
				placeholder: "如 Obsidian",
				onChange: (e) => setDraft({
					...draft,
					app: e.target.value
				})
			})), h$1("label", { style: S.label }, "匹配的程序（逗号分隔）", h$1("input", {
				style: S.input,
				value: draft.match,
				maxLength: 200,
				placeholder: "如 Obsidian, obsidian.exe",
				onChange: (e) => setDraft({
					...draft,
					match: e.target.value
				})
			}))), h$1("label", { style: S.label }, "摘要", h$1("input", {
				style: S.input,
				value: draft.summary,
				maxLength: 80,
				placeholder: "几个词说明这份技能讲什么",
				onChange: (e) => setDraft({
					...draft,
					summary: e.target.value
				})
			})), h$1("label", { style: S.label }, `内容（${draft.content.length} / ${MAX_CHARS} 字）`, h$1("textarea", {
				style: {
					...S.input,
					minHeight: 240,
					resize: "vertical",
					fontFamily: "inherit",
					lineHeight: 1.55
				},
				value: draft.content,
				placeholder: "- 一条一条写操作规律：入口在哪、快捷键、容易踩的坑",
				onChange: (e) => setDraft({
					...draft,
					content: e.target.value
				})
			})), draft.content.length > MAX_CHARS ? h$1("span", { style: S.error }, "内容过长，请精简至 4000 字以内") : null), h$1("div", { style: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 10,
				padding: "14px 20px",
				borderTop: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18))"
			} }, h$1("div", { style: {
				display: "flex",
				gap: 8
			} }, !draft.isNew && draft.overrides ? h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: S.secondary,
				disabled: busy,
				onClick: () => {
					reset(draft.id, draft.app);
				}
			}, "恢复内置版本") : null), h$1("div", { style: {
				display: "flex",
				gap: 8
			} }, h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: S.secondary,
				disabled: busy,
				onClick: () => setDraft(null)
			}, "取消"), h$1("button", {
				type: "button",
				className: "dshcu-btn",
				style: {
					...S.primary,
					opacity: busy || invalid ? .5 : 1
				},
				disabled: busy || invalid,
				onClick: () => {
					save();
				}
			}, "保存技能"))))));
		}
		//#endregion
		//#region lib/types/client/window-refs.js
		/**
		* Composer `@` reference source for running Windows application windows.
		* Uses DSH's optional `inputTriggers` service (`ctx.inject(['inputTriggers'])`)
		* and queries the passive read-only `/api/dsh-computer-use/windows` endpoint
		* without ever lighting up the overlay or focusing any window.
		*/
		const WINDOWS_ROUTE = "/api/dsh-computer-use/windows";
		const SOURCE_NAME = "copylee-computer-use:windows";
		const REF_PREFIX = "cu-window:";
		function isZh() {
			if (typeof document === "undefined") return true;
			return (document.documentElement.lang || navigator.language || "zh").toLowerCase().startsWith("zh");
		}
		function formatRefText(win) {
			return `[窗口: ${win.title.replace(/[\r\n\]]+/g, " ").trim().slice(0, 80)} | exe=${win.exe} | hwnd=${win.hwnd} | pid=${win.pid}]`;
		}
		function parseWindowRef(ref) {
			if (!ref.startsWith(REF_PREFIX)) return void 0;
			const parts = ref.slice(10).split("|");
			const hwnd = Number.parseInt(parts[0] ?? "", 10);
			const pid = Number.parseInt(parts[1] ?? "", 10);
			if (!Number.isFinite(hwnd) || !Number.isFinite(pid)) return void 0;
			return {
				hwnd,
				pid,
				exe: decodeURIComponent(parts[2] ?? ""),
				title: decodeURIComponent(parts[3] ?? "")
			};
		}
		function registerWindowReferenceSource(scope) {
			const triggers = scope.inputTriggers;
			if (typeof triggers?.registerSource !== "function") return;
			const zh = isZh();
			const section = zh ? "运行中的窗口" : "Running windows";
			scope.effect(() => triggers.registerSource({
				trigger: "@",
				name: SOURCE_NAME,
				showGroupTitle: false,
				lexicon: () => [],
				subscribeLexicon: () => () => {},
				async candidates(_session, request) {
					if (request?.quoted || request?.drilled) return [];
					const narrowed = (request?.query ?? "").trim().replace(/^(窗口|应用|win|window|app)\s*[:：]\s*/i, "");
					try {
						const res = await fetch(`${WINDOWS_ROUTE}?q=${encodeURIComponent(narrowed)}`, {
							credentials: "same-origin",
							cache: "no-store",
							...request?.signal ? { signal: request.signal } : {}
						});
						if (!res.ok) return [];
						const body = await res.json();
						return (Array.isArray(body.windows) ? body.windows : []).map((win) => {
							const shortTitle = win.title.slice(0, 48);
							const ref = `${REF_PREFIX}${win.hwnd}|${win.pid}|${encodeURIComponent(win.exe)}|${encodeURIComponent(shortTitle)}`;
							return {
								name: shortTitle,
								label: `${shortTitle}`,
								description: `${win.exe}${win.minimized ? zh ? " · 已最小化" : " · minimized" : ""}`,
								icon: "window",
								section,
								value: {
									kind: "cu-window",
									ref,
									win
								}
							};
						});
					} catch {
						return [];
					}
				},
				onPick(pick) {
					const value = pick?.candidate?.value;
					if (value?.kind !== "cu-window" || !value.ref || !value.win) return { text: "" };
					const label = value.win.title.slice(0, 32) || value.win.exe;
					return { insert: {
						source: SOURCE_NAME,
						ref: value.ref,
						label,
						appearance: "file",
						clipboardText: formatRefText(value.win)
					} };
				},
				codec: {
					clipboardText: (ref) => {
						const parsed = parseWindowRef(ref);
						return parsed ? formatRefText(parsed) : ref;
					},
					async serialize(ref, signal) {
						const parsed = parseWindowRef(ref);
						if (!parsed) return ref;
						try {
							const res = await fetch(WINDOWS_ROUTE, {
								credentials: "same-origin",
								cache: "no-store",
								...signal ? { signal } : {}
							});
							if (res.ok) {
								const live = (await res.json()).windows?.find((w) => w.hwnd === parsed.hwnd && w.pid === parsed.pid);
								if (live) return formatRefText(live);
							}
						} catch {}
						return formatRefText(parsed);
					}
				}
			}), "computer-use: @window reference source");
		}
		//#endregion
		//#region lib/types/client/index.js
		/**
		* Browser half: the "电脑控制" (Computer use) section in Settings. It reads the
		* plugin's own Loader entry through `remote.settings.describe()` and writes
		* with `remote.settings.mutate()`; every field is volatile, so a save reaches
		* the next action without a restart. Live status and the overlay preview come
		* from the host routes in ../routes.ts.
		*/
		const STATUS_ROUTE = "/api/dsh-computer-use/status";
		const SCREENSHOTS_ROUTE = "/api/dsh-computer-use/screenshots";
		const SCREENSHOTS_CLEAN_ROUTE = "/api/dsh-computer-use/screenshots/clean";
		const DIAGNOSTICS_ROUTE = "/api/dsh-computer-use/diagnostics";
		const UPDATE_ROUTE = "/api/dsh-computer-use/update";
		const EXTENSION_ROUTE = "/api/dsh-computer-use/browser-extension";
		const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
		const PREVIEW_ROUTE = "/api/dsh-computer-use/preview";
		/** Set while DSH provides uiWorkspace (older builds do not). */
		let uiWorkspace;
		/** The prompt for a new session that finishes the extension install in the browser itself. */
		function extensionInstallPrompt(browser, folder) {
			const name = browser === "edge" ? "Microsoft Edge" : "Google Chrome";
			const page = browser === "edge" ? "edge://extensions" : "chrome://extensions";
			const toggle = browser === "edge" ? "左侧栏底部" : "右上角";
			const load = browser === "edge" ? "「加载解压缩的扩展」（英文界面叫 Load unpacked）" : "「加载未打包的扩展程序」（英文界面叫 Load unpacked）";
			return [
				`请用电脑控制帮我在 ${name} 里装好「DeepSeek Harness 电脑控制」浏览器扩展。本机组件已经由插件装好，扩展文件夹是：`,
				folder,
				"",
				"步骤：",
				`1. 用 open_application 把 ${name} 调到前台（没开就启动它），按 ctrl+t 新建标签页，输入 ${page} 并回车。`,
				`2. 打开扩展程序页${toggle}的「开发者模式」开关（已打开就跳过）。页面上的控件用 ui_elements 就能找到，开关的 automationId 是 devMode，加载按钮是 loadUnpacked，用 ui_action 操作最快。`,
				`3. 点${load}，在弹出的选择文件夹对话框里把上面的完整路径填进「文件夹」框（ui_action set_value，目标 id:1152），然后直接点「选择文件夹」，不要按回车：回车会先进入这个文件夹，再点按钮就会提示路径不存在。如果已经进入了 browser-extension 文件夹，「文件夹」框清空后直接点「选择文件夹」即可。`,
				"4. 确认扩展列表里出现「DeepSeek Harness 电脑控制」；列表里已有同名扩展时，点它的「重新加载」即可，不要重复加载。",
				"5. 用 browser 工具以 lane: \"user\" 打开 https://example.com，能读到页面就说明扩展已连上（刚装好时可能要等几秒再试一次），然后关掉这个标签页，告诉我结果。",
				"",
				"只用电脑控制和 browser 工具操作，不要用命令行脚本模拟按键或改扩展文件。步骤走不通时停下来告诉我卡在哪；浏览器要求我确认或输入密码时，也交给我处理。"
			].join("\n");
		}
		const h = react.createElement;
		function draftFrom(value) {
			const s = resolveConfig(value);
			return {
				accessMode: s.accessMode,
				sessionMode: s.sessionMode,
				blockedApps: s.blockedApps.join("\n"),
				overlay: s.overlay,
				overlayLabel: s.overlayLabel,
				hostWindow: s.hostWindow,
				petSize: s.petSize,
				cardOpacity: s.cardOpacity,
				typingMode: s.typingMode,
				quickSteps: s.quickSteps,
				pauseOnUserInput: s.pauseOnUserInput,
				reportUserActions: s.reportUserActions,
				userIdleMs: String(s.userIdleMs),
				autoScreenshot: s.autoScreenshot,
				autoScreenshotDetail: s.autoScreenshotDetail,
				settleMs: String(s.settleMs),
				maxLongEdge: String(s.maxLongEdge),
				maxMegapixels: String(Math.round(s.maxPixels / 1e4) / 100),
				jpegQuality: String(s.jpegQuality),
				keepScreenshots: String(s.keepScreenshots),
				uiaPointClick: s.uiaPointClick,
				restorePointer: s.restorePointer,
				protectPasswords: s.protectPasswords,
				windowChangeGuard: s.windowChangeGuard,
				handOff: s.handOff !== false,
				workMode: s.workMode,
				browserLane: s.browserLane,
				agentBrowser: s.agentBrowser,
				cdpEnabled: s.cdpEnabled,
				cdpPort: String(s.cdpPort)
			};
		}
		/** Range-checked numbers; returns field errors keyed by Draft field. */
		function validate(d) {
			const errors = {};
			const check = (key, min, max) => {
				const n = Number(d[key]);
				if (String(d[key]).trim() === "" || !Number.isFinite(n) || n < min || n > max) errors[key] = `${min} – ${max}`;
			};
			check("userIdleMs", 300, 1e4);
			check("settleMs", 0, 5e3);
			check("maxLongEdge", 640, 3840);
			check("maxMegapixels", .3, 8);
			check("jpegQuality", 30, 100);
			check("keepScreenshots", 0, 20);
			check("cdpPort", 0, 65535);
			return errors;
		}
		function valuesFrom(d) {
			return {
				accessMode: d.accessMode,
				sessionMode: d.sessionMode,
				defaultSessionEnabled: d.sessionMode !== "off",
				blockedApps: d.blockedApps.split(/[\n,，]/).map((item) => item.trim()).filter(Boolean),
				overlay: d.overlay,
				overlayLabel: d.overlayLabel.trim() || DEFAULTS.overlayLabel,
				hostWindow: d.hostWindow,
				petStyle: d.petSize === "standard" ? "card" : d.petSize,
				cardOpacity: d.cardOpacity,
				typingMode: d.typingMode,
				quickSteps: d.quickSteps,
				pauseOnUserInput: d.pauseOnUserInput,
				reportUserActions: d.reportUserActions,
				userIdleMs: Math.round(Number(d.userIdleMs)),
				autoScreenshot: d.autoScreenshot,
				autoScreenshotDetail: d.autoScreenshotDetail,
				settleMs: Math.round(Number(d.settleMs)),
				maxLongEdge: Math.round(Number(d.maxLongEdge)),
				maxPixels: Math.round(Number(d.maxMegapixels) * 1e6),
				jpegQuality: Math.round(Number(d.jpegQuality)),
				keepScreenshots: Math.round(Number(d.keepScreenshots)),
				uiaPointClick: d.uiaPointClick,
				restorePointer: d.restorePointer,
				protectPasswords: d.protectPasswords,
				windowChangeGuard: d.windowChangeGuard,
				handOff: d.handOff,
				workMode: d.workMode,
				browserLane: d.browserLane,
				agentBrowser: d.agentBrowser,
				cdpEnabled: d.cdpEnabled,
				cdpPort: Math.round(Number(d.cdpPort))
			};
		}
		const settingsCss = `
@keyframes dshcu-fade-in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}
.dshcu-card{display:grid;gap:14px;padding:18px 20px;border-radius:var(--dsw-radius-lg,14px);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.025));transition:border-color .18s ease,box-shadow .18s ease}
.dshcu-card:hover{border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.3))}
.dshcu-row{display:flex;gap:16px;align-items:center;justify-content:space-between;padding:8px 10px;margin:0 -10px;border-radius:10px;transition:background-color .14s ease}
.dshcu-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.055))}
.dshcu-divider{height:1px;background:var(--dsw-alias-border-l2,rgba(127,127,127,.14));margin:2px 0}
.dshcu-switch{position:relative;flex:0 0 auto;width:42px;height:24px;border-radius:999px;border:none;padding:2px;cursor:pointer;background:var(--dsw-alias-border-l3,rgba(127,127,127,.35));transition:background-color .2s cubic-bezier(.22,1,.36,1),box-shadow .18s ease,opacity .15s}
.dshcu-switch[aria-checked=true]{background:${ACCENT}}
.dshcu-switch:hover:not(:disabled){box-shadow:0 0 0 3px color-mix(in srgb,${ACCENT} 16%,transparent)}
.dshcu-switch:focus-visible{outline:none;box-shadow:0 0 0 3px color-mix(in srgb,${ACCENT} 34%,transparent)}
.dshcu-switch:disabled{opacity:.45;cursor:default}
.dshcu-switch-thumb{display:block;width:20px;height:20px;border-radius:999px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.22);transform:translateX(0);transition:transform .24s cubic-bezier(.34,1.56,.64,1),width .14s ease,margin-left .14s ease}
.dshcu-switch[aria-checked=true] .dshcu-switch-thumb{background:${ACCENT_INK};transform:translateX(18px)}
.dshcu-switch:active:not(:disabled) .dshcu-switch-thumb{width:24px}
.dshcu-switch[aria-checked=true]:active:not(:disabled) .dshcu-switch-thumb{margin-left:-4px}
.dshcu-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 14px;font-size:13px;font-weight:500;border-radius:var(--dsw-radius-md,9px);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-3,transparent);color:inherit;cursor:pointer;transition:background-color .15s ease,border-color .15s ease,transform .12s cubic-bezier(.22,1,.36,1),box-shadow .15s ease,opacity .15s}
.dshcu-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.09));border-color:color-mix(in srgb,${ACCENT} 45%,var(--dsw-alias-border-l3,rgba(127,127,127,.4)));transform:translateY(-0.5px)}
.dshcu-btn:active:not(:disabled){transform:translateY(0) scale(.975)}
.dshcu-btn:focus-visible{outline:none;box-shadow:0 0 0 3px color-mix(in srgb,${ACCENT} 25%,transparent)}
.dshcu-btn:disabled{opacity:.48;cursor:default}
.dshcu-btn-primary{border-color:${ACCENT};background:${ACCENT};color:${ACCENT_INK}}
.dshcu-btn-primary:hover:not(:disabled){background:color-mix(in srgb,${ACCENT} 88%,#fff);border-color:${ACCENT};box-shadow:0 3px 10px color-mix(in srgb,${ACCENT} 28%,transparent)}
.dshcu-input{box-sizing:border-box;width:100%;padding:8px 11px;font-size:13px;border-radius:var(--dsw-radius-md,9px);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-3,transparent);color:inherit;transition:border-color .16s ease,box-shadow .16s ease,background-color .16s ease}
.dshcu-input:hover:not(:disabled){border-color:var(--dsw-alias-border-l3,rgba(127,127,127,.45))}
.dshcu-input:focus{outline:none;border-color:${ACCENT};box-shadow:0 0 0 3px color-mix(in srgb,${ACCENT} 18%,transparent)}
.dshcu-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;font-size:12px;font-weight:500;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.22));background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.06));color:var(--dsw-alias-label-secondary,#666)}
.dshcu-metric-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,${ACCENT} 6%,transparent);border:1px solid color-mix(in srgb,${ACCENT} 18%,transparent);font-size:12px;line-height:1.5}
.dshcu-toast{animation:dshcu-fade-in .18s ease}
.dshcu-modes{position:relative;display:grid;grid-template-columns:repeat(4,1fr);padding:4px;border-radius:13px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.07));border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18))}
.dshcu-modes:focus-within{box-shadow:0 0 0 3px color-mix(in srgb,${ACCENT} 18%,transparent)}
.dshcu-mode-thumb{position:absolute;top:4px;bottom:4px;left:4px;width:calc((100% - 8px) / 4);border-radius:10px;background:${ACCENT};box-shadow:0 2px 8px color-mix(in srgb,${ACCENT} 30%,transparent);transition:transform .3s cubic-bezier(.22,1,.36,1)}
.dshcu-mode{position:relative;z-index:1;display:grid;gap:2px;justify-items:center;padding:9px 4px;border:none;border-radius:10px;background:transparent;color:inherit;font:inherit;cursor:pointer;transition:color .2s ease}
.dshcu-mode:focus-visible{outline:none}
.dshcu-mode:disabled{cursor:default;opacity:.55}
.dshcu-mode-name{font-size:13.5px;font-weight:600}
.dshcu-mode-sub{font-size:11px;opacity:.7}
.dshcu-mode[aria-checked=true]{color:${ACCENT_INK}}
.dshcu-mode-scale{display:flex;justify-content:space-between;font-size:11px;color:var(--dsw-alias-label-tertiary,#888);padding:0 6px}
`;
		const WORK_MODES = [
			{
				id: "collab",
				name: "协作",
				sub: "看得见 · 能插手",
				hint: "每一步都在你眼前做。遇到多个候选、关键或不可撤销的步骤，会圈出来等你点选或确认。"
			},
			{
				id: "efficient",
				name: "效率",
				sub: "最快 · 默认",
				hint: "自动挑最快的路线：能在后台点的控件直接后台点，需要时直接用鼠标键盘。你动鼠标或打字时 AI 会暂停让你。"
			},
			{
				id: "quiet",
				name: "静默",
				sub: "少打扰",
				hint: "你照常用电脑。AI 在自己的工作窗口里后台点击、输入、滚动，窗口被挡住也没关系；实在没有后台办法的步骤，才等你停手的间隙借用前台一瞬间，用完立刻把窗口和鼠标还给你。"
			},
			{
				id: "background",
				name: "后台",
				sub: "不抢焦点",
				hint: "绝不抢你的前台窗口、鼠标和键盘。只能前台完成的步骤会在 DeepSeek Harness 里弹出请求，你同意后本轮临时切到协作模式。"
			}
		];
		/** Background web pages: which browser, and the one-click extension install. */
		function BrowserCard({ draft, disabled, edit }) {
			const [ext, setExt] = react.useState(null);
			const [busy, setBusy] = react.useState(false);
			const [note, setNote] = react.useState(null);
			const refresh = react.useCallback(async () => {
				try {
					const response = await fetch(EXTENSION_ROUTE, {
						credentials: "same-origin",
						cache: "no-store"
					});
					setExt(await response.json());
				} catch {
					setExt(null);
				}
			}, []);
			react.useEffect(() => {
				refresh();
				const timer = setInterval(() => {
					refresh();
				}, 5e3);
				return () => clearInterval(timer);
			}, [refresh]);
			const run = async (op, browser) => {
				setBusy(true);
				setNote(null);
				const workspace = op === "install" ? uiWorkspace : void 0;
				try {
					const result = await (await fetch(EXTENSION_ROUTE, {
						method: "POST",
						credentials: "same-origin",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							op,
							browser,
							open: workspace === void 0
						})
					})).json();
					setExt(result);
					if (!result.ok) setNote({
						kind: "error",
						text: result.error ?? "操作失败"
					});
					else if (workspace) {
						workspace.startSession(void 0, {
							prompt: extensionInstallPrompt(browser ?? "chrome", result.extensionDir),
							whenDraftExists: "replace"
						});
						setNote({
							kind: "ok",
							text: "本机组件已装好，并在新会话里填好了安装提示词：按回车发送，AI 会替你在浏览器里完成剩下的步骤。"
						});
					} else if (op === "install") setNote({
						kind: "ok",
						text: "已就绪：在打开的扩展程序页开启「开发者模式」，点「加载未打包的扩展程序」（Edge 叫「加载解压缩的扩展」），选中刚打开的文件夹。"
					});
					else if (op === "uninstall") setNote({
						kind: "ok",
						text: "已移除本机组件；再在浏览器扩展程序页删除扩展即可。"
					});
				} catch (error) {
					setNote({
						kind: "error",
						text: error.message
					});
				} finally {
					setBusy(false);
				}
			};
			const copyPath = async () => {
				if (!ext) return;
				try {
					await navigator.clipboard.writeText(ext.extensionDir);
					setNote({
						kind: "ok",
						text: "已复制扩展文件夹路径"
					});
				} catch {
					setNote({
						kind: "error",
						text: ext.extensionDir
					});
				}
			};
			const off = draft.browserLane === "off";
			const status = ext === null ? "无法获取扩展状态" : ext.connected ? `扩展已连接：${ext.product ?? "浏览器"}` : ext.installed ? "扩展组件已安装，等待浏览器里的扩展连接（浏览器需开着）" : "未安装浏览器扩展";
			const which = ext?.browsers?.edge && !ext.browsers.chrome ? "edge" : draft.agentBrowser === "edge" ? "edge" : "chrome";
			return h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "浏览器")), h("p", { style: S.hint }, "网页任务走后台标签页：通过开发者协议直接操作页面，不动你的鼠标、键盘和前台窗口。可以用 AI 自己的浏览器（独立资料、屏幕外运行），也可以装扩展后用你自己的浏览器（带你的登录状态，AI 只碰它自己开的标签页和你共享的标签页）。"), h("div", { style: S.grid2 }, h("div", { style: S.label }, "后台网页通道", h(Select, {
				label: "后台网页通道",
				disabled,
				value: draft.browserLane,
				options: [
					{
						value: "auto",
						label: "自动（扩展已连接就用你的浏览器）"
					},
					{
						value: "agent",
						label: "AI 自己的浏览器"
					},
					{
						value: "extension",
						label: "你的浏览器（需扩展）"
					},
					{
						value: "off",
						label: "关闭"
					}
				],
				onChange: (value) => edit("browserLane", value)
			})), h("div", { style: S.label }, "AI 自己的浏览器", h(Select, {
				label: "AI 自己的浏览器",
				disabled: disabled || off,
				value: draft.agentBrowser,
				options: [
					{
						value: "auto",
						label: "自动（Chrome 优先，没有就用 Edge）"
					},
					{
						value: "chrome",
						label: "Google Chrome"
					},
					{
						value: "edge",
						label: "Microsoft Edge"
					}
				],
				onChange: (value) => edit("agentBrowser", value)
			}))), off ? null : h("div", { style: S.statusLine }, h("span", { style: {
				...S.dot,
				background: ext?.connected ? "#22c55e" : ext?.installed ? "#f59e0b" : "#999"
			} }), status), off ? null : h("div", { style: S.actions }, h("button", {
				type: "button",
				className: "dshcu-btn dshcu-btn-primary",
				disabled: busy,
				onClick: () => {
					run("install", which);
				}
			}, busy ? "处理中…" : ext?.installed ? "重新安装浏览器扩展" : "一键安装浏览器扩展"), ext?.installed ? h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled: busy,
				onClick: () => {
					run("open", which);
				}
			}, "打开扩展程序页") : null, ext?.installed ? h("button", {
				type: "button",
				className: "dshcu-btn",
				onClick: () => {
					copyPath();
				}
			}, "复制扩展文件夹路径") : null, ext?.installed ? h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled: busy,
				onClick: () => {
					run("uninstall");
				}
			}, "移除") : null), note ? h("p", {
				className: "dshcu-toast",
				style: note.kind === "error" ? S.error : S.ok
			}, note.text) : null, off || ext?.connected ? null : h("p", { style: S.hint }, uiWorkspace ? "点「一键安装」：插件写好本机组件，再开一个新会话并填好安装提示词，你按回车发送，AI 就会在浏览器里打开开发者模式、加载扩展并验证连接。也可以点「打开扩展程序页」自己装：打开「开发者模式」，点「加载未打包的扩展程序」（Edge 叫「加载解压缩的扩展」），选中扩展文件夹。Chrome 和 Edge 都支持。" : "安装步骤：① 点「一键安装」，插件写好本机组件并打开浏览器的扩展程序页和扩展文件夹；② 打开右上角「开发者模式」；③ 点「加载未打包的扩展程序」（Edge 叫「加载解压缩的扩展」），选中打开的文件夹。Chrome 和 Edge 都支持。"));
		}
		function WorkModeSlider({ value, disabled, onChange }) {
			const index = Math.max(0, WORK_MODES.findIndex((mode) => mode.id === value));
			const current = WORK_MODES[index];
			const step = (delta) => {
				const next = WORK_MODES[Math.min(WORK_MODES.length - 1, Math.max(0, index + delta))];
				if (next.id !== value) onChange(next.id);
			};
			return h("div", { style: {
				display: "grid",
				gap: 8
			} }, h("div", {
				className: "dshcu-modes",
				role: "radiogroup",
				"aria-label": "工作模式",
				onKeyDown: (e) => {
					if (disabled) return;
					if (e.key === "ArrowRight" || e.key === "ArrowDown") {
						e.preventDefault();
						step(1);
					}
					if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
						e.preventDefault();
						step(-1);
					}
				}
			}, h("span", {
				className: "dshcu-mode-thumb",
				style: { transform: `translateX(${index * 100}%)` }
			}), ...WORK_MODES.map((mode) => h("button", {
				key: mode.id,
				type: "button",
				role: "radio",
				className: "dshcu-mode",
				disabled,
				"aria-checked": mode.id === current.id,
				tabIndex: mode.id === current.id ? 0 : -1,
				onClick: () => {
					if (mode.id !== value) onChange(mode.id);
				}
			}, h("span", { className: "dshcu-mode-name" }, mode.name), h("span", { className: "dshcu-mode-sub" }, mode.sub)))), h("div", { className: "dshcu-mode-scale" }, h("span", null, "← 更直观"), h("span", null, "更少打扰 →")), h("p", {
				key: current.id,
				className: "dshcu-toast",
				style: {
					...S.hint,
					fontSize: 12.5
				}
			}, current.hint));
		}
		const S = {
			page: {
				display: "grid",
				gap: 18,
				maxWidth: 880,
				paddingBottom: 40,
				color: "var(--dsw-alias-label-primary, inherit)"
			},
			title: {
				margin: 0,
				fontSize: 21,
				fontWeight: 650,
				letterSpacing: "-0.01em"
			},
			subtitle: {
				margin: "6px 0 0",
				fontSize: 13,
				lineHeight: 1.65,
				color: "var(--dsw-alias-label-secondary, #666)"
			},
			card: {
				display: "grid",
				gap: 14,
				padding: "18px 20px",
				borderRadius: "var(--dsw-radius-lg, 14px)",
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2))"
			},
			cardHeader: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 10
			},
			cardTitle: {
				margin: 0,
				fontSize: 15,
				fontWeight: 600,
				letterSpacing: "-0.01em"
			},
			hint: {
				margin: 0,
				fontSize: 12,
				lineHeight: 1.55,
				color: "var(--dsw-alias-label-tertiary, #888)"
			},
			label: {
				display: "grid",
				gap: 6,
				fontSize: 13,
				fontWeight: 500,
				alignContent: "start"
			},
			grid2: {
				display: "grid",
				gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
				gap: 14
			},
			input: {
				boxSizing: "border-box",
				width: "100%",
				padding: "8px 11px",
				fontSize: 13,
				borderRadius: "var(--dsw-radius-md, 9px)",
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.28))",
				background: "transparent",
				color: "inherit"
			},
			toggleRow: {
				display: "flex",
				gap: 16,
				alignItems: "center",
				justifyContent: "space-between"
			},
			toggleText: {
				display: "grid",
				gap: 3,
				fontSize: 13,
				fontWeight: 500
			},
			error: {
				fontSize: 12,
				color: "var(--dsw-alias-state-error-primary, #d33)"
			},
			ok: {
				fontSize: 12,
				color: "var(--dsw-alias-state-success-primary, #2a2)"
			},
			actions: {
				display: "flex",
				gap: 8,
				alignItems: "center",
				flexWrap: "wrap"
			},
			primary: {
				padding: "7px 16px",
				fontSize: 13,
				borderRadius: "var(--dsw-radius-md, 9px)",
				border: `1px solid ${ACCENT}`,
				background: ACCENT,
				color: ACCENT_INK,
				cursor: "pointer"
			},
			secondary: {
				padding: "7px 14px",
				fontSize: 13,
				borderRadius: "var(--dsw-radius-md, 9px)",
				border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.28))",
				background: "transparent",
				color: "inherit",
				cursor: "pointer"
			},
			statusLine: {
				display: "flex",
				gap: 8,
				alignItems: "center",
				flexWrap: "wrap",
				fontSize: 13,
				fontWeight: 500
			},
			dot: {
				width: 8,
				height: 8,
				borderRadius: 4,
				flex: "0 0 auto"
			}
		};
		function Switch({ checked, disabled, label, onChange }) {
			return h("button", {
				type: "button",
				role: "switch",
				className: "dshcu-switch",
				"aria-checked": checked,
				"aria-label": label,
				disabled,
				onClick: () => onChange(!checked)
			}, h("span", { className: "dshcu-switch-thumb" }));
		}
		function ToggleRow({ title, hint, checked, disabled, onChange }) {
			return h("div", { className: "dshcu-row" }, h("div", { style: S.toggleText }, title, h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, hint)), h(Switch, {
				checked,
				disabled,
				label: title,
				onChange
			}));
		}
		function NumberField({ label, unit, value, error, disabled, onChange }) {
			return h("label", { style: S.label }, label, h("div", { style: {
				display: "flex",
				gap: 8,
				alignItems: "center"
			} }, h("input", {
				className: "dshcu-input",
				inputMode: "decimal",
				value,
				disabled,
				onChange: (e) => onChange(e.target.value)
			}), h("span", { style: {
				...S.hint,
				whiteSpace: "nowrap"
			} }, unit)), error === void 0 ? null : h("span", { style: S.error }, `范围 ${error}`));
		}
		function ComputerUseSection({ ctx }) {
			const [loaded, setLoaded] = react.useState(false);
			const [writable, setWritable] = react.useState(false);
			const [view, setView] = react.useState(void 0);
			const [draft, setDraft] = react.useState(() => draftFrom(void 0));
			const [dirty, setDirty] = react.useState(false);
			const dirtyRef = react.useRef(false);
			dirtyRef.current = dirty;
			const draftRef = react.useRef(draft);
			draftRef.current = draft;
			const [saving, setSaving] = react.useState(false);
			/** The draft whose save failed: not retried until it is edited again. */
			const [failed, setFailed] = react.useState(null);
			const [message, setMessage] = react.useState(null);
			const [status, setStatus] = react.useState(null);
			const [cache, setCache] = react.useState(null);
			const [cacheBusy, setCacheBusy] = react.useState(false);
			const [cacheNote, setCacheNote] = react.useState(null);
			const [updateBusy, setUpdateBusy] = react.useState(false);
			const [updateInfo, setUpdateInfo] = react.useState(null);
			const load = react.useCallback(async (reset) => {
				try {
					const result = await ctx.remote.settings.describe();
					if (!result.ok) throw new Error(result.error.message);
					const found = result.value.namespaces.find((item) => item.ns === ENTRY_ID);
					setWritable(result.value.writable);
					setView(found);
					if (reset || !dirtyRef.current) {
						const stored = draftFrom(found?.value);
						if (reset || JSON.stringify(valuesFrom(stored)) !== JSON.stringify(valuesFrom(draftRef.current))) setDraft(stored);
						setDirty(false);
					}
				} catch (error) {
					setMessage({
						kind: "error",
						text: `读取设置失败：${error.message}`
					});
				} finally {
					setLoaded(true);
				}
			}, [ctx]);
			const refreshStatus = react.useCallback(async () => {
				try {
					const response = await fetch(STATUS_ROUTE, { credentials: "same-origin" });
					setStatus(await response.json());
				} catch {
					setStatus(null);
				}
			}, []);
			const refreshCache = react.useCallback(async () => {
				setCacheBusy(true);
				try {
					const response = await fetch(SCREENSHOTS_ROUTE, { credentials: "same-origin" });
					setCache(await response.json());
				} catch {
					setCache(null);
				} finally {
					setCacheBusy(false);
				}
			}, []);
			const cleanCache = async () => {
				setCacheBusy(true);
				setCacheNote(null);
				try {
					const result = await (await fetch(SCREENSHOTS_CLEAN_ROUTE, {
						method: "POST",
						credentials: "same-origin"
					})).json();
					if (!result.ok) throw new Error(result.error ?? "清理失败");
					setCacheNote({
						kind: "ok",
						text: result.removed ? `已清理 ${result.removed} 张截图` : "没有可清理的截图"
					});
					await refreshCache();
				} catch (error) {
					setCacheNote({
						kind: "error",
						text: `清理失败：${error.message}`
					});
				} finally {
					setCacheBusy(false);
				}
			};
			react.useEffect(() => {
				load(true);
				refreshStatus();
				refreshCache();
				return ctx.remote.$on?.("settings/document-updated", (ns) => {
					if (ns === "copylee-computer-use") {
						load(false);
						refreshStatus();
					}
				}) ?? void 0;
			}, [
				ctx,
				load,
				refreshStatus
			]);
			const edit = (key, value) => {
				setDraft((previous) => ({
					...previous,
					[key]: value
				}));
				setDirty(true);
				setMessage(null);
			};
			const errors = validate(draft);
			const invalid = Object.keys(errors).length > 0;
			const disabled = !writable || view === void 0;
			const save = async () => {
				if (view === void 0 || invalid) return;
				setSaving(true);
				const saved = draft;
				try {
					const values = valuesFrom(saved);
					const result = await ctx.remote.settings.mutate(ENTRY_ID, Object.entries(values).map(([key, value]) => ({
						op: "set",
						path: [key],
						value
					})), view.revision);
					if (!result.ok) throw new Error(result.error.message);
					setMessage({
						kind: "ok",
						text: "已自动保存，下一步操作即生效"
					});
					if (draftRef.current === saved) {
						dirtyRef.current = false;
						setDirty(false);
					}
					await load(false);
					refreshStatus();
				} catch (error) {
					setFailed(saved);
					setMessage({
						kind: "error",
						text: `保存失败：${error.message}`
					});
				} finally {
					setSaving(false);
				}
			};
			react.useEffect(() => {
				if (!dirty || invalid || disabled || saving || failed === draft) return;
				const timer = setTimeout(() => {
					save();
				}, 500);
				return () => clearTimeout(timer);
			}, [
				draft,
				dirty,
				invalid,
				disabled,
				saving,
				failed
			]);
			const preview = async () => {
				try {
					const response = await fetch(PREVIEW_ROUTE, {
						method: "POST",
						credentials: "same-origin"
					});
					if (response.status === 409) setMessage({
						kind: "error",
						text: "AI 正在操控电脑，暂时不能预览"
					});
					else if (!response.ok) setMessage({
						kind: "error",
						text: "预览失败"
					});
				} catch {
					setMessage({
						kind: "error",
						text: "预览失败"
					});
				}
			};
			const exportDiagnostics = async () => {
				try {
					const response = await fetch(DIAGNOSTICS_ROUTE, {
						credentials: "same-origin",
						cache: "no-store"
					});
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					const text = await response.text();
					const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
					const url = URL.createObjectURL(blob);
					const a = document.createElement("a");
					a.href = url;
					a.download = `dsh-computer-use-diagnostics-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.txt`;
					document.body.appendChild(a);
					a.click();
					a.remove();
					URL.revokeObjectURL(url);
					setMessage({
						kind: "ok",
						text: "已导出脱敏诊断报告（不含输入文本、剪贴板和截图）"
					});
				} catch (error) {
					setMessage({
						kind: "error",
						text: `导出诊断失败：${error.message}`
					});
				}
			};
			const checkUpdate = async () => {
				setUpdateBusy(true);
				try {
					const response = await fetch(UPDATE_ROUTE, {
						credentials: "same-origin",
						cache: "no-store"
					});
					setUpdateInfo(await response.json());
				} catch (error) {
					setUpdateInfo({
						current: status?.version ?? "0.0.0",
						hasUpdate: false,
						error: error.message
					});
				} finally {
					setUpdateBusy(false);
				}
			};
			if (!loaded) return h("div", { style: S.page }, "加载中…");
			const primary = status?.displays.find((d) => d.primary) ?? status?.displays[0];
			const helperOk = status?.helper === "ready";
			const limitLabel = (by) => by === "pixels" ? "受限于总像素上限" : by === "longEdge" ? "受限于最长边" : "未缩放";
			const draftMaxEdge = Number(draft.maxLongEdge);
			const draftMaxPixels = Number(draft.maxMegapixels) * 1e6;
			const draftQuality = Number(draft.jpegQuality);
			const liveShot = primary && Number.isFinite(draftMaxEdge) && draftMaxEdge >= 640 && Number.isFinite(draftMaxPixels) && draftMaxPixels >= 3e5 ? describeScreenshotSize(primary, {
				maxLongEdge: Math.round(draftMaxEdge),
				maxPixels: Math.round(draftMaxPixels)
			}) : primary?.shot;
			const liveCompactShot = primary && Number.isFinite(draftMaxEdge) && draftMaxEdge >= 640 && Number.isFinite(draftMaxPixels) && draftMaxPixels >= 3e5 ? describeScreenshotSize(primary, compactLimits({
				maxLongEdge: Math.round(draftMaxEdge),
				maxPixels: Math.round(draftMaxPixels),
				jpegQuality: Number.isFinite(draftQuality) ? Math.round(draftQuality) : DEFAULTS.jpegQuality
			})) : primary?.compactShot;
			return h("div", { style: S.page }, h("style", null, selectCss + settingsCss), h("div", null, h("h2", { style: S.title }, "电脑控制"), h("p", { style: S.subtitle }, "让 AI 看屏幕、点鼠标、敲键盘操控这台 Windows 电脑。操控时屏幕四周泛起橙色光晕；按 Esc 暂停 / 继续，随时点击鼠标或打字接管。")), view === void 0 ? h("div", { style: S.error }, "没有找到本插件的设置项（插件可能未启用）。") : null, view !== void 0 && !writable ? h("div", { style: S.error }, "当前设置为只读。") : null, h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "工作模式")), h(WorkModeSlider, {
				value: draft.workMode,
				disabled,
				onChange: (value) => edit("workMode", value)
			})), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("div", { style: S.statusLine }, h("span", { style: {
				...S.dot,
				background: status === null ? "#999" : helperOk ? "#22c55e" : "#ef4444",
				boxShadow: helperOk ? "0 0 0 3px rgba(34,197,94,.2)" : void 0
			} }), status === null ? "无法获取状态" : helperOk ? status.controlling ? "正在操控电脑" : "控制引擎就绪" : `控制组件不可用：${status.error ?? ""}`, status?.version ? h("span", { className: "dshcu-badge" }, `v${status.version}`) : null, primary ? h("span", { className: "dshcu-badge" }, `${primary.width}×${primary.height} · ${Math.round(primary.dpi / 96 * 100)}%`) : null, status && status.displays.length > 1 ? h("span", { className: "dshcu-badge" }, `${status.displays.length} 块显示器`) : null)), updateInfo ? h("p", {
				className: "dshcu-toast",
				style: updateInfo.error ? S.error : updateInfo.hasUpdate ? S.ok : S.hint
			}, updateInfo.error ? `检查更新失败：${updateInfo.error}` : updateInfo.hasUpdate ? `发现新版本 v${updateInfo.latest}（当前 v${updateInfo.current}，来源 ${updateInfo.source}），可在「插件」页更新。` : `已是最新版本 v${updateInfo.current}（${updateInfo.source ?? "npm"}）。`) : null, h("div", { style: S.actions }, h("button", {
				type: "button",
				className: "dshcu-btn dshcu-btn-primary",
				onClick: () => {
					preview();
				}
			}, "预览浮层效果"), h("button", {
				type: "button",
				className: "dshcu-btn",
				onClick: () => {
					refreshStatus();
				}
			}, "刷新状态"), h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled: updateBusy,
				onClick: () => {
					checkUpdate();
				}
			}, updateBusy ? "检查中…" : "检查更新"), h("button", {
				type: "button",
				className: "dshcu-btn",
				onClick: () => {
					exportDiagnostics();
				}
			}, "导出诊断报告")), h("p", { style: S.hint }, "预览 4 秒：按已保存的设置显示光晕、进度卡片尺寸与按钮悬停效果；诊断报告已脱敏，不含输入文本与截图。")), h(BrowserCard, {
				draft,
				disabled,
				edit
			}), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "会话与安全护栏")), h("div", { style: S.grid2 }, h("div", { style: S.label }, "会话启用方式", h(Select, {
				label: "会话启用方式",
				disabled,
				value: draft.sessionMode,
				options: [
					{
						value: "off",
						label: "按会话开启（默认关闭，推荐）"
					},
					{
						value: "on",
						label: "新会话默认开启（保留输入框开关）"
					},
					{
						value: "always",
						label: "总是开启（隐藏输入框开关）"
					}
				],
				onChange: (value) => edit("sessionMode", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, draft.sessionMode === "always" ? "所有会话始终开启，隐藏输入框左下角「电脑控制」胶囊按钮。" : draft.sessionMode === "on" ? "新会话默认开启，保留输入框胶囊并支持 /cu 随时关闭。" : "普通对话不加载桌面工具；通过输入框胶囊或 /cu on 按需开启。")), h("div", { style: S.label }, "授权方式", h(Select, {
				label: "授权方式",
				disabled,
				value: draft.accessMode,
				options: [{
					value: "per-app",
					label: "按应用授权（每会话批准）"
				}, {
					value: "allow-all",
					label: "全部允许（不弹审批）"
				}],
				onChange: (value) => edit("accessMode", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, "完全权限或自动审查模式自动批准；DSH 自身窗口永远受保护。"))), h("div", { className: "dshcu-divider" }), h(ToggleRow, {
				title: "密码框硬保护",
				hint: "检测 UIA IsPassword 与 Win32 ES_PASSWORD 结构位：脱敏内容为 [password]，拒绝自动输入密码。",
				checked: draft.protectPasswords,
				disabled,
				onChange: (value) => edit("protectPasswords", value)
			}), h(ToggleRow, {
				title: "窗口位移 / 遮挡防误点",
				hint: "坐标点击前核对前台窗口自上次截图后是否移动/缩放或被新弹窗遮挡，发生变化时阻止盲点。",
				checked: draft.windowChangeGuard,
				disabled,
				onChange: (value) => edit("windowChangeGuard", value)
			}), h(ToggleRow, {
				title: "需要你动手时暂停等待",
				hint: "AI 圈出密码框、列出候选项时暂停，等你在这台电脑上操作后点 ▶ 继续。用远程控制、无法亲自点击时请关闭：AI 只圈出位置，改在对话里问你。",
				checked: draft.handOff,
				disabled,
				onChange: (value) => edit("handOff", value)
			}), h("div", { className: "dshcu-divider" }), h("label", { style: S.label }, "禁止操控的应用", h("textarea", {
				className: "dshcu-input",
				style: {
					minHeight: 68,
					resize: "vertical"
				},
				value: draft.blockedApps,
				disabled,
				spellCheck: false,
				placeholder: "每行一个，名称或 exe，例如：\nalipay\n网银助手",
				onChange: (e) => edit("blockedApps", e.target.value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, "1Password、Bitwarden、KeePass 等密码管理器始终内置禁止；命令解释器无法通过 open_application 启动。"))), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "操控外观与进度卡片")), h(ToggleRow, {
				title: "橙色光晕与协作光标",
				hint: "屏幕边缘光晕与 Codex 风格滑行光标；点击落点后短暂可进截图供模型核对。",
				checked: draft.overlay,
				disabled,
				onChange: (value) => edit("overlay", value)
			}), h("div", { style: S.grid2 }, h("label", { style: S.label }, "提示条名称", h("input", {
				className: "dshcu-input",
				value: draft.overlayLabel,
				disabled,
				maxLength: 40,
				onChange: (e) => edit("overlayLabel", e.target.value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, `显示为“${draft.overlayLabel.trim() || DEFAULTS.overlayLabel} 正在操控”`)), h("div", { style: S.label }, "DeepSeek Harness 窗口", h(Select, {
				label: "DeepSeek Harness 窗口",
				disabled,
				value: draft.hostWindow,
				options: [
					{
						value: "keep",
						label: "保持不变（默认）"
					},
					{
						value: "pet",
						label: "迷你进度卡片"
					},
					{
						value: "card",
						label: "缩成右下角置顶悬浮卡片"
					},
					{
						value: "minimize",
						label: "最小化"
					}
				],
				onChange: (value) => edit("hostWindow", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, draft.hostWindow === "keep" ? "开始、回复和结束时都保持当前窗口和标签页，不自动切回对话。" : "回复和结束时恢复已缩小的 DSH 窗口，不切换浏览器标签页。")), h("div", { style: S.label }, "迷你进度卡片样式", h(Select, {
				label: "迷你进度卡片样式",
				disabled: disabled || draft.hostWindow !== "pet",
				value: draft.petSize,
				options: [
					{
						value: "bar",
						label: "顶部胶囊（一行思考 + 最近两步，推荐）"
					},
					{
						value: "compact",
						label: "紧凑小卡片（最省视野 · 单行动作）"
					},
					{
						value: "standard",
						label: "标准卡片（单行思考 + 操作进度）"
					},
					{
						value: "detailed",
						label: "详情大卡片（双行思考 + 3 步时间线）"
					}
				],
				onChange: (value) => edit("petSize", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, draft.petSize === "bar" ? "屏幕顶部居中的胶囊：思考时图标上出现 … 气泡；点右侧步骤可展开完整思考与步骤；⋯ 菜单里有暂停、跳过等待、输入新指令；橙色按钮停止控制。可拖动。" : draft.petSize === "compact" ? "约 320px 宽，只展示当前动作与控制按钮；点展开可临时看详情。" : draft.petSize === "detailed" ? "约 484px 宽，默认展示双行思考与最近 3 步时间线（展开可达 8 步）。" : "约 420px 宽，平衡视野与信息量，展开可查看多行思考与 5 步时间线。")), h("div", { style: S.label }, "悬浮卡片透明度", h(Select, {
				label: "悬浮卡片透明度",
				disabled: disabled || draft.hostWindow !== "card" && draft.hostWindow !== "pet",
				value: String(draft.cardOpacity),
				options: [
					{
						value: "100",
						label: "不透明"
					},
					{
						value: "90",
						label: "90%"
					},
					{
						value: "80",
						label: "80%（默认）"
					},
					{
						value: "70",
						label: "70%"
					},
					{
						value: "60",
						label: "60%"
					},
					{
						value: "50",
						label: "50%：最通透"
					}
				],
				onChange: (value) => edit("cardOpacity", Number(value))
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, "鼠标停在卡片上会自动变不透明，方便阅读和点击；AI 截图永远看不到卡片。")), h("div", { style: S.label }, "文字输入方式", h(Select, {
				label: "文字输入方式",
				disabled,
				value: draft.typingMode,
				options: [
					{
						value: "stream",
						label: "流式：长文本逐段出现（推荐）"
					},
					{
						value: "type",
						label: "逐字输入：像人打字，最慢"
					},
					{
						value: "paste",
						label: "一次粘贴：最快"
					}
				],
				onChange: (value) => edit("typingMode", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, "短文字逐字打出；长文本流式按段落粘贴，防止编辑器自动补全打乱排版。")))), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "交互接管与操控体验")), h(ToggleRow, {
				title: "检测到你在操作时暂停",
				hint: "你打字、点击鼠标或滚动滚轮时 AI 等你停手；你切换了窗口时 AI 先重新看屏幕。纯鼠标移动不会误触。",
				checked: draft.pauseOnUserInput,
				disabled,
				onChange: (value) => edit("pauseOnUserInput", value)
			}), h(ToggleRow, {
				title: "向 AI 反馈我的接管操作",
				hint: "将你接管时点击的控件名称、坐标与窗口（脱敏，绝不记录输入明文与密码）告诉 AI，让它理解你的意图而不是覆盖你的操作。",
				checked: draft.reportUserActions,
				disabled: disabled || !draft.pauseOnUserInput,
				onChange: (value) => edit("reportUserActions", value)
			}), h(ToggleRow, {
				title: "坐标点击优先后台控件触发",
				hint: "默认关闭：坐标点击按截图位置真实点击，最可靠。打开后，坐标左键点击命中原生按钮、复选框或标签页时先尝试后台 UIA 触发（不移动鼠标），但部分应用（如 QQ、微信等 Electron/Qt 界面）里会变慢或点了没反应。",
				checked: draft.uiaPointClick,
				disabled,
				onChange: (value) => edit("uiaPointClick", value)
			}), h(ToggleRow, {
				title: "物理点击后还原鼠标位置",
				hint: "需要真实物理点击时，点击完成后立即把你的鼠标指针还原到原来的位置。",
				checked: draft.restorePointer,
				disabled,
				onChange: (value) => edit("restorePointer", value)
			}), h(ToggleRow, {
				title: "操作时不深度思考（Beta）",
				hint: "试验功能：开始操作电脑后降低本轮思考强度（每步快约 1 秒），目前仅在 DeepSeek 官方模型生效。",
				checked: draft.quickSteps,
				disabled,
				onChange: (value) => edit("quickSteps", value)
			}), h(ToggleRow, {
				title: "启用本机 Chromium CDP 快车道",
				hint: "仅在主动开启或填写非 0 端口时连接 127.0.0.1 浏览器调试端口；严格按当前窗口标签匹配，失败自动回退 UIA/OCR，绝不误读其他标签页。",
				checked: draft.cdpEnabled,
				disabled,
				onChange: (value) => edit("cdpEnabled", value)
			}), h("div", { className: "dshcu-divider" }), h("div", { style: S.grid2 }, h(NumberField, {
				label: "停手多久后继续",
				unit: "毫秒",
				value: draft.userIdleMs,
				error: errors.userIdleMs,
				disabled: disabled || !draft.pauseOnUserInput,
				onChange: (value) => edit("userIdleMs", value)
			}), h(NumberField, {
				label: "Chromium CDP 端口（0=默认 9222）",
				unit: "端口",
				value: draft.cdpPort,
				error: errors.cdpPort,
				disabled: disabled || !draft.cdpEnabled,
				onChange: (value) => edit("cdpPort", value)
			}))), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "截图与清晰度")), h(ToggleRow, {
				title: "操作后自动回传截图",
				hint: "省去模型再截一次图的一轮调用；关闭可省 token。画面未变化时自动跳过重复图片。",
				checked: draft.autoScreenshot,
				disabled,
				onChange: (value) => edit("autoScreenshot", value)
			}), h("div", { style: S.label }, "自动回传截图清晰度", h(Select, {
				label: "自动回传截图清晰度",
				disabled: disabled || !draft.autoScreenshot,
				value: draft.autoScreenshotDetail,
				options: [{
					value: "standard",
					label: "标准（与下方分辨率一致）"
				}, {
					value: "compact",
					label: "紧凑（自动降一档，省约 30%–40% 字节）"
				}],
				onChange: (value) => edit("autoScreenshotDetail", value)
			}), h("span", { style: {
				...S.hint,
				fontWeight: 400
			} }, "紧凑档只降低操作后的自动确认截图；模型显式调用 screenshot / zoom 时仍保持标准清晰度。")), h("div", { style: S.grid2 }, h(NumberField, {
				label: "操作后至少等待（画面静止即截图）",
				unit: "毫秒",
				value: draft.settleMs,
				error: errors.settleMs,
				disabled,
				onChange: (value) => edit("settleMs", value)
			}), h(NumberField, {
				label: "截图最长边",
				unit: "像素",
				value: draft.maxLongEdge,
				error: errors.maxLongEdge,
				disabled,
				onChange: (value) => edit("maxLongEdge", value)
			}), h(NumberField, {
				label: "截图总像素上限",
				unit: "百万像素",
				value: draft.maxMegapixels,
				error: errors.maxMegapixels,
				disabled,
				onChange: (value) => edit("maxMegapixels", value)
			}), h(NumberField, {
				label: "JPEG 质量",
				unit: "30–100",
				value: draft.jpegQuality,
				error: errors.jpegQuality,
				disabled,
				onChange: (value) => edit("jpegQuality", value)
			})), liveShot ? h("div", { className: "dshcu-metric-bar" }, h("strong", null, `主屏实际输出 ${liveShot.width}×${liveShot.height}`), h("span", { style: S.hint }, `${liveShot.megapixels} MP · ${limitLabel(liveShot.limitedBy)}${liveCompactShot ? `  |  紧凑档 ${liveCompactShot.width}×${liveCompactShot.height}（${liveCompactShot.megapixels} MP）` : ""}`)) : h("p", { style: S.hint }, "截图越大越清晰、点得越准，但每张图消耗的 token 也越多。最长边与总像素上限同时生效，取更紧的一项。")), h(SkillsCard, { S }), h("section", { className: "dshcu-card" }, h("div", { style: S.cardHeader }, h("h3", { style: S.cardTitle }, "截图缓存")), h("p", { style: S.hint }, cache === null ? cacheBusy ? "正在统计…" : "无法统计截图缓存。" : !cache.ok ? `统计失败：${cache.error ?? ""}` : `本插件的截图共 ${cache.count} 张，占用 ${mb(cache.bytes)}；其中 ${cache.orphans} 张（${mb(cache.orphanBytes)}）已不再需要（已被新截图替换或所属会话已删除），可以安全清理。`), h("div", { style: S.grid2 }, h(NumberField, {
				label: "对话里保留的截图",
				unit: "张（0 = 全部保留）",
				value: draft.keepScreenshots,
				error: errors.keepScreenshots,
				disabled,
				onChange: (value) => edit("keepScreenshots", value)
			})), h("p", { style: S.hint }, "模型每次请求都会重发对话里所有截图。这里只保留最近几张，更早的换成一行文字占位（省 token），文件在几分钟后自动删除；已删除会话的截图在启动后及每 12 小时清理。"), h("div", { style: S.actions }, h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled: cacheBusy || !cache?.orphans,
				onClick: () => {
					cleanCache();
				}
			}, "立即清理不再需要的截图"), h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled: cacheBusy,
				onClick: () => {
					refreshCache();
				}
			}, cacheBusy ? "统计中…" : "重新统计"), cacheNote === null ? null : h("span", {
				className: "dshcu-toast",
				style: cacheNote.kind === "ok" ? S.ok : S.error
			}, cacheNote.text))), h("div", { style: S.actions }, h("button", {
				type: "button",
				className: "dshcu-btn",
				disabled,
				onClick: () => {
					setDraft(draftFrom({}));
					setDirty(true);
					setMessage(null);
				}
			}, "恢复默认"), saving ? h("span", { style: S.hint }, "保存中…") : dirty && invalid ? h("span", { style: S.error }, "有数值超出范围，改好后自动保存") : failed === draft && dirty ? h("button", {
				type: "button",
				className: "dshcu-btn",
				onClick: () => {
					setFailed(null);
				}
			}, "重试保存") : null, message === null || dirty && invalid ? null : h("span", {
				className: "dshcu-toast",
				style: message.kind === "ok" ? S.ok : S.error
			}, message.text)), h(AccentPicker, null));
		}
		const inject = [
			"slots",
			"remote",
			"remote.settings"
		];
		function apply(ctx) {
			ctx.effect(() => installAccent(), "computer-use: accent colour");
			ctx.effect(() => registerNavIcon("电脑控制"), "computer-use: settings nav icon");
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: ENTRY_ID,
				order: 61,
				label: () => "电脑控制"
			}, () => h(ComputerUseSection, { ctx })));
			const ComposerPill = createComposerPill((listener) => ctx.remote.$on?.("settings/document-updated", (ns) => {
				if (ns === "copylee-computer-use") listener();
			}));
			ctx.slots.inject("conversation.input.left", () => ctx.slots.register({
				name: "conversation.input.left",
				id: ENTRY_ID,
				order: 40
			}, (props) => h(ComposerPill, props)));
			ctx.inject?.(["inputTriggers"], (scope) => {
				registerWindowReferenceSource(scope);
			});
			ctx.inject?.(["uiWorkspace"], (scope) => {
				scope.effect(() => {
					uiWorkspace = scope.uiWorkspace;
					return () => {
						uiWorkspace = void 0;
					};
				}, "computer-use: workspace navigation");
			});
		}
		//#endregion
		exports.apply = apply;
		exports.extensionInstallPrompt = extensionInstallPrompt;
		exports.inject = inject;
		return module.exports;
	}
});
